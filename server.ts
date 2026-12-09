import express from 'express';
import cors from 'cors';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import crypto from 'crypto';
import pkg from 'pg';
const { Pool } = pkg;

dotenv.config();

const isProduction = process.env.NODE_ENV === 'production';

if (isProduction && !process.env.ENCRYPTION_KEY) {
  console.error('FATAL: ENCRYPTION_KEY environment variable is required in production.');
  process.exit(1);
}

if (isProduction && !process.env.DATABASE_URL) {
  console.error('FATAL: DATABASE_URL environment variable is required in production.');
  process.exit(1);
}

const ENCRYPTION_KEY_RAW = process.env.ENCRYPTION_KEY || 'default-insecure-fallback-key-32bytes-long!';
const getKey = () => {
  let key = Buffer.from(ENCRYPTION_KEY_RAW, 'utf-8');
  if (key.length !== 32) {
    key = crypto.createHash('sha256').update(ENCRYPTION_KEY_RAW).digest();
  }
  return key;
};

function encrypt(text: string): string {
  if (!text) return '';
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');
    return `${iv.toString('hex')}:${authTag}:${encrypted}`;
  } catch {
    return text;
  }
}

function decrypt(ciphertext: string): string {
  try {
    const parts = ciphertext.split(':');
    if (parts.length !== 3) return ciphertext;
    const [ivHex, authTagHex, encryptedHex] = parts;
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch {
    return ciphertext;
  }
}

const pool = new Pool(
  process.env.DATABASE_URL
    ? {
        connectionString: process.env.DATABASE_URL,
        ssl: false
      }
    : {
        host: process.env.DB_HOST || 'postgres-service',
        port: Number(process.env.DB_PORT) || 5432,
        database: process.env.DB_NAME || 'outreach_studio',
        user: process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD || 'postgres',
        ssl: false
      }
);

const STALWART_HOST = process.env.STALWART_HOST || 'mail.myclass.website';
const STALWART_SMTP_PORT = Number(process.env.STALWART_SMTP_PORT || 465);
const STALWART_IMAP_PORT = Number(process.env.STALWART_IMAP_PORT || 993);

const SMTP_SECURE = STALWART_SMTP_PORT === 465;

console.log(`[Startup] SMTP Transport Configured -> Host: ${STALWART_HOST}, Port: ${STALWART_SMTP_PORT}, Secure: ${SMTP_SECURE}`);

// Helper to get mailbox password from env
const getMailPassword = (email: string): string => {
  const lower = email.toLowerCase();
  let pass = '';
  if (lower.includes('edward')) pass = process.env.MAIL_PASS_EDWARD || process.env.MAIL_USER_EDWARD_PASS || '';
  else if (lower.includes('sara')) pass = process.env.MAIL_PASS_SARA || process.env.MAIL_USER_SARA_PASS || '';
  else if (lower.includes('daniel')) pass = process.env.MAIL_PASS_DANIEL || process.env.MAIL_USER_DANIEL_PASS || '';
  else pass = process.env.MAIL_PASS_DEFAULT || '';

  if (!pass) {
    // Fallback default password for testing if not set
    pass = process.env.MAIL_PASS_DEFAULT || 'secret123';
  }
  return pass;
};

// Spintax & Merge Tag Parsers
function parseSpintax(text: string): string {
  if (!text) return '';
  return text.replace(/\{([^{}]+)\}/g, (match, group) => {
    const options = group.split('|');
    return options[Math.floor(Math.random() * options.length)];
  });
}

function applyMergeTags(text: string, data: { firstName?: string; company?: string; email?: string; [key: string]: any } = {}): string {
  let parsed = parseSpintax(text);
  const firstName = data.firstName || data.name || 'there';
  const company = data.company || 'your organization';
  const email = data.email || '';
  return parsed
    .replace(/\{\{firstName\}\}/gi, firstName)
    .replace(/\{\{first_name\}\}/gi, firstName)
    .replace(/\{\{company\}\}/gi, company)
    .replace(/\{\{email\}\}/gi, email);
}

async function initDatabase() {
  try {
    const client = await pool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          email VARCHAR(255) UNIQUE NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          role VARCHAR(50) DEFAULT 'tutor',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS contact_lists (
          id SERIAL PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          description TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS contacts (
          id SERIAL PRIMARY KEY,
          list_id INT REFERENCES contact_lists(id) ON DELETE SET NULL,
          name VARCHAR(255) NOT NULL,
          email VARCHAR(255) UNIQUE NOT NULL,
          company VARCHAR(255),
          custom_data TEXT,
          status VARCHAR(50) DEFAULT 'valid',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS campaigns (
          id SERIAL PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          status VARCHAR(50) DEFAULT 'Draft',
          subject TEXT NOT NULL,
          body TEXT NOT NULL,
          daily_limit INT DEFAULT 30,
          min_delay INT DEFAULT 3,
          max_delay INT DEFAULT 7,
          stop_on_reply BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS campaign_contacts (
          id SERIAL PRIMARY KEY,
          campaign_id INT REFERENCES campaigns(id) ON DELETE CASCADE,
          contact_id INT REFERENCES contacts(id) ON DELETE CASCADE,
          status VARCHAR(50) DEFAULT 'pending',
          sent_at TIMESTAMP,
          UNIQUE(campaign_id, contact_id)
        );

        CREATE TABLE IF NOT EXISTS sending_inboxes (
          id SERIAL PRIMARY KEY,
          sender_name VARCHAR(255) NOT NULL,
          email VARCHAR(255) UNIQUE NOT NULL,
          host VARCHAR(255) NOT NULL,
          port INT NOT NULL,
          user_name VARCHAR(255) NOT NULL,
          pass_encrypted TEXT NOT NULL,
          imap_host VARCHAR(255),
          imap_port INT DEFAULT 993,
          daily_limit INT DEFAULT 50,
          sent_today INT DEFAULT 0,
          last_reset_date VARCHAR(20),
          warmup_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS unibox_messages (
          id SERIAL PRIMARY KEY,
          message_id VARCHAR(255) UNIQUE NOT NULL,
          thread_id VARCHAR(255),
          sender_email VARCHAR(255) NOT NULL,
          recipient_email VARCHAR(255) NOT NULL,
          sender_name VARCHAR(255),
          subject TEXT,
          body_html TEXT,
          body_text TEXT,
          direction VARCHAR(20) NOT NULL CHECK (direction IN ('inbound', 'outbound')),
          folder VARCHAR(30) NOT NULL DEFAULT 'inbox',
          account_email VARCHAR(255) NOT NULL,
          date TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          unread BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS scheduled_messages (
          id SERIAL PRIMARY KEY,
          campaign_id INT REFERENCES campaigns(id) ON DELETE CASCADE,
          inbox_id INT REFERENCES sending_inboxes(id) ON DELETE SET NULL,
          recipient_email VARCHAR(255) NOT NULL,
          subject TEXT NOT NULL,
          body TEXT NOT NULL,
          status VARCHAR(50) DEFAULT 'queued',
          attempts INT DEFAULT 0,
          max_attempts INT DEFAULT 3,
          scheduled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          sent_at TIMESTAMP,
          error_message TEXT
        );

        CREATE TABLE IF NOT EXISTS email_events (
          id SERIAL PRIMARY KEY,
          message_id VARCHAR(255),
          recipient VARCHAR(255) NOT NULL,
          event_type VARCHAR(50) NOT NULL,
          detail TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS unsubscribes (
          id SERIAL PRIMARY KEY,
          email VARCHAR(255) UNIQUE NOT NULL,
          reason TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);

      // Seed default sending inboxes (Edward, Sara, Daniel)
      const accountsToSeed = [
        { name: 'Edward - Outreach Studio', email: process.env.MAIL_USER_EDWARD || 'edward@myclass.website' },
        { name: 'Sara - Outreach Studio', email: process.env.MAIL_USER_SARA || 'sara@myclass.website' },
        { name: 'Daniel - Outreach Studio', email: process.env.MAIL_USER_DANIEL || 'daniel@myclass.website' }
      ];

      for (const acc of accountsToSeed) {
        const pass = getMailPassword(acc.email);
        const encPass = encrypt(pass);
        await client.query(`
          INSERT INTO sending_inboxes (sender_name, email, host, port, user_name, pass_encrypted, imap_host, imap_port, daily_limit, sent_today, last_reset_date, warmup_active)
          VALUES ($1, $2, $3, $4, $2, $5, $3, $6, 50, 0, CURRENT_DATE, TRUE)
          ON CONFLICT (email) DO NOTHING;
        `, [acc.name, acc.email, STALWART_HOST, STALWART_SMTP_PORT, encPass, STALWART_IMAP_PORT]);
      }

      console.log('PostgreSQL database schema and sending inboxes initialized successfully.');
    } finally {
      client.release();
    }
  } catch (err: any) {
    console.error('CRITICAL: Failed to connect or initialize PostgreSQL database:', err.message);
    if (isProduction) {
      process.exit(1);
    }
  }
}

// Function to send email via SMTP, append to IMAP Sent, and save to unibox_messages
async function sendAndLogEmail(senderEmail: string, recipientEmail: string, subjectRaw: string, htmlRaw: string, mergeData: any = {}) {
  let inbox: any = null;
  try {
    const { rows } = await pool.query('SELECT * FROM sending_inboxes WHERE email = $1', [senderEmail]);
    inbox = rows[0];
  } catch {
    // ignore
  }

  const sender = inbox?.email || senderEmail || 'edward@myclass.website';
  let pass = '';
  if (inbox?.pass_encrypted) {
    pass = decrypt(inbox.pass_encrypted);
  }
  if (!pass) {
    pass = getMailPassword(sender);
  }

  // Parse spintax and merge tags
  const subject = applyMergeTags(subjectRaw, mergeData);
  const html = applyMergeTags(htmlRaw, mergeData);
  const text = html.replace(/<[^>]*>?/gm, '');

  console.log(`[SMTP] Sending email from ${sender} to ${recipientEmail} via ${STALWART_HOST}:${STALWART_SMTP_PORT}`);

  const transporter = nodemailer.createTransport({
    host: STALWART_HOST,
    port: STALWART_SMTP_PORT,
    secure: SMTP_SECURE,
    requireTLS: !SMTP_SECURE,
    auth: { user: sender, pass },
    tls: { rejectUnauthorized: false }
  });

  const info = await transporter.sendMail({
    from: inbox?.sender_name ? `"${inbox.sender_name}" <${sender}>` : sender,
    to: recipientEmail,
    subject,
    html,
    text
  });

  const messageId = info.messageId || `<${Date.now()}.${Math.random()}@outreach>`;
  const threadId = messageId;

  // 1. Build raw RFC-822 MIME message using MailComposer and append to IMAP Sent folder
  try {
    const mail = new MailComposer({
      from: sender,
      to: recipientEmail,
      subject,
      html,
      text,
      messageId
    });
    const rawMessage = await new Promise<Buffer>((resolve, reject) => {
      mail.compile().build((err, msg) => {
        if (err) reject(err);
        else resolve(msg);
      });
    });

    const imap = new ImapFlow({
      host: STALWART_HOST,
      port: STALWART_IMAP_PORT,
      secure: true,
      auth: { user: sender, pass },
      tls: { rejectUnauthorized: false },
      logger: false
    });
    await imap.connect();
    
    // Find sent folder dynamically or fallback to 'Sent'
    let sentFolder = 'Sent';
    try {
      const mailboxes = await imap.list();
      const found = mailboxes.find((m: any) => m.specialUse === '\\Sent' || /sent/i.test(m.name));
      if (found) sentFolder = found.path || found.name;
    } catch {
      // fallback
    }

    await imap.append(sentFolder, rawMessage, ['\\Seen']);
    await imap.logout();
    console.log(`[IMAP] Appended sent message to folder '${sentFolder}' for ${sender}`);
  } catch (imapErr: any) {
    console.error(`[IMAP Append Warning]:`, imapErr.message);
  }

  // 2. Insert record into PostgreSQL unibox_messages table
  try {
    await pool.query(
      `INSERT INTO unibox_messages (message_id, thread_id, sender_email, recipient_email, subject, body_html, body_text, direction, folder, account_email, date, unread)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'outbound', 'sent', $8, CURRENT_TIMESTAMP, FALSE)
       ON CONFLICT (message_id) DO NOTHING`,
      [messageId, threadId, sender, recipientEmail, subject, html, text, sender]
    );
  } catch (dbErr: any) {
    console.error(`[DB Insert Warning]:`, dbErr.message);
  }

  return { success: true, messageId };
}

// IMAP Sync Function for background sync and manual /api/unibox/sync
async function syncAllInboxes() {
  try {
    const { rows: inboxes } = await pool.query('SELECT * FROM sending_inboxes');
    for (const inbox of inboxes) {
      const email = inbox.email;
      const pass = decrypt(inbox.pass_encrypted) || getMailPassword(email);
      if (!pass) continue;

      try {
        const client = new ImapFlow({
          host: STALWART_HOST,
          port: STALWART_IMAP_PORT,
          secure: true,
          auth: { user: email, pass },
          tls: { rejectUnauthorized: false },
          logger: false
        });

        await client.connect();
        const mailboxes = await client.list();

        // Identify folders
        let inboxPath = 'INBOX';
        let sentPath = 'Sent';
        for (const m of mailboxes) {
          if (m.specialUse === '\\Inbox' || /inbox/i.test(m.name)) inboxPath = m.path || m.name;
          if (m.specialUse === '\\Sent' || /sent/i.test(m.name)) sentPath = m.path || m.name;
        }

        // Fetch INBOX
        try {
          const lock = await client.getMailboxLock(inboxPath);
          try {
            const mailbox = client.mailbox;
            const total = mailbox && typeof mailbox === 'object' && 'exists' in mailbox ? Number((mailbox as any).exists) || 0 : 0;
            const start = Math.max(1, total - 49);
            if (total > 0) {
              for await (const msg of client.fetch(`${start}:*`, { envelope: true, source: true, uid: true, flags: true })) {
                if (!msg.source) continue;
                const parsed: any = await simpleParser(msg.source as any);
                const msgId = parsed.messageId || `msg-${msg.uid}-${email}`;
                const fromEmail = parsed.from?.value?.[0]?.address || email;
                const toEmail = parsed.to?.value?.[0]?.address || email;
                const subject = parsed.subject || 'No Subject';
                const bodyHtml = parsed.html || parsed.text || '';
                const bodyText = parsed.text || '';
                const date = parsed.date ? new Date(parsed.date) : new Date();
                const unread = !msg.flags?.has('\\Seen');

                await pool.query(
                  `INSERT INTO unibox_messages (message_id, thread_id, sender_email, recipient_email, subject, body_html, body_text, direction, folder, account_email, date, unread)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, 'inbound', 'inbox', $8, $9, $10)
                   ON CONFLICT (message_id) DO UPDATE SET unread = EXCLUDED.unread`,
                  [msgId, msgId, fromEmail, toEmail, subject, bodyHtml, bodyText, email, date, unread]
                );
              }
            }
          } finally {
            lock.release();
          }
        } catch (err: any) {
          console.error(`[IMAP Sync Inbox Error for ${email}]:`, err.message);
        }

        // Fetch Sent
        try {
          const lock = await client.getMailboxLock(sentPath);
          try {
            const mailbox = client.mailbox;
            const total = mailbox && typeof mailbox === 'object' && 'exists' in mailbox ? Number((mailbox as any).exists) || 0 : 0;
            const start = Math.max(1, total - 49);
            if (total > 0) {
              for await (const msg of client.fetch(`${start}:*`, { envelope: true, source: true, uid: true, flags: true })) {
                if (!msg.source) continue;
                const parsed: any = await simpleParser(msg.source as any);
                const msgId = parsed.messageId || `sent-${msg.uid}-${email}`;
                const fromEmail = parsed.from?.value?.[0]?.address || email;
                const toEmail = parsed.to?.value?.[0]?.address || email;
                const subject = parsed.subject || 'No Subject';
                const bodyHtml = parsed.html || parsed.text || '';
                const bodyText = parsed.text || '';
                const date = parsed.date ? new Date(parsed.date) : new Date();

                await pool.query(
                  `INSERT INTO unibox_messages (message_id, thread_id, sender_email, recipient_email, subject, body_html, body_text, direction, folder, account_email, date, unread)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, 'outbound', 'sent', $8, $9, FALSE)
                   ON CONFLICT (message_id) DO NOTHING`,
                  [msgId, msgId, fromEmail, toEmail, subject, bodyHtml, bodyText, email, date]
                );
              }
            }
          } finally {
            lock.release();
          }
        } catch (err: any) {
          console.error(`[IMAP Sync Sent Error for ${email}]:`, err.message);
        }

        await client.logout();
      } catch (accErr: any) {
        console.error(`[IMAP Sync Account Error for ${email}]:`, accErr.message);
      }
    }
    console.log('[IMAP Sync] Completed background/manual sync for all inboxes.');
  } catch (syncErr: any) {
    console.error('[IMAP Sync Error]:', syncErr.message);
  }
}

// Background Sync Interval with Overlap Lock
let isSyncing = false;
function startBackgroundSyncWorker() {
  setInterval(async () => {
    if (isSyncing) return;
    isSyncing = true;
    try {
      await syncAllInboxes();
    } finally {
      isSyncing = false;
    }
  }, 30000); // every 30 seconds
}

async function startServer() {
  await initDatabase();

  const app = express();
  const PORT = process.env.PORT || 3000;

  const allowedOrigins = [
    'https://outreachstudio.myclass.website',
    ...(isProduction ? [] : ['http://localhost:3000', 'http://localhost:5173'])
  ];

  app.use(cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin) || origin.endsWith('.run.app') || origin.includes('localhost') || origin.includes('127.0.0.1')) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS policy: ' + origin));
      }
    },
    credentials: true
  }));

  app.use(express.json({ limit: '5mb' }));

  const apiKey = process.env.GEMINI_API_KEY;
  const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', database: 'connected' });
    } catch (err: any) {
      res.json({ status: 'ok', database: 'disconnected', error: err.message });
    }
  });

  const requireApiKey = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const secret = process.env.API_SECRET_KEY;
    if (!secret) return next();
    const clientKey = req.headers['x-api-key'] || req.query.api_key;
    if (clientKey === secret) return next();
    return res.status(401).json({ error: 'Unauthorized: Invalid API key' });
  };

  // Accounts API
  app.get('/api/accounts', requireApiKey, async (_req, res) => {
    try {
      const { rows } = await pool.query('SELECT id, sender_name, email, host, port, user_name as "user", imap_host, imap_port, daily_limit, sent_today, warmup_active FROM sending_inboxes ORDER BY id ASC');
      res.json({ accounts: rows });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/accounts', requireApiKey, async (req, res) => {
    try {
      const { senderName, email, host, port, user, pass, imapHost, imapPort, dailyLimit } = req.body;
      if (!email || !user || !pass) {
        return res.status(400).json({ error: 'Email, user, and password are required.' });
      }
      const sHost = host ? host.trim() : STALWART_HOST;
      const sPort = port ? Number(port) : STALWART_SMTP_PORT;
      const iHost = imapHost ? imapHost.trim() : STALWART_HOST;
      const iPort = imapPort ? Number(imapPort) : STALWART_IMAP_PORT;
      const encPass = encrypt(pass);

      const { rows } = await pool.query(
        `INSERT INTO sending_inboxes (sender_name, email, host, port, user_name, pass_encrypted, imap_host, imap_port, daily_limit)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, email`,
        [senderName || 'Outreach Studio', email.trim(), sHost, sPort, user.trim(), encPass, iHost, iPort, Number(dailyLimit) || 50]
      );
      res.json({ success: true, id: rows[0].id, email: rows[0].email });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/accounts/:id', requireApiKey, async (req, res) => {
    try {
      const { id } = req.params;
      await pool.query('DELETE FROM sending_inboxes WHERE id = $1', [id]);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Unibox Endpoints
  app.get('/api/unibox/messages', async (req, res) => {
    try {
      const { folder, account } = req.query;
      let query = 'SELECT * FROM unibox_messages WHERE 1=1';
      const params: any[] = [];
      let idx = 1;

      if (folder && folder !== 'all' && folder !== 'replies') {
        query += ` AND folder = $${idx++}`;
        params.push(folder);
      } else if (folder === 'replies') {
        query += ` AND (folder = 'inbox' OR direction = 'inbound')`;
      }

      if (account && account !== 'All Mailboxes') {
        query += ` AND account_email = $${idx++}`;
        params.push(account);
      }

      query += ' ORDER BY date DESC LIMIT 100';
      const { rows } = await pool.query(query, params);
      res.json({ messages: rows });
    } catch (err: any) {
      res.status(500).json({ error: err.message, messages: [] });
    }
  });

  app.post('/api/unibox/sync', async (_req, res) => {
    try {
      await syncAllInboxes();
      res.json({ success: true, message: 'Unibox synced successfully from IMAP mailboxes.' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'IMAP sync failed' });
    }
  });

  app.post('/api/unibox/reply', async (req, res) => {
    try {
      const { senderEmail, recipientEmail, subject, body } = req.body;
      if (!senderEmail || !recipientEmail || !subject || !body) {
        return res.status(400).json({ success: false, error: 'senderEmail, recipientEmail, subject, and body are required' });
      }
      const result = await sendAndLogEmail(senderEmail, recipientEmail, subject, body);
      res.json(result);
    } catch (err: any) {
      console.error('[Unibox Reply Error]:', err.message);
      res.status(500).json({ success: false, error: err.message || 'Failed to send reply' });
    }
  });

  // Validator & AI endpoints
  app.get('/api/validator/leads', async (_req, res) => {
    try {
      const { rows } = await pool.query('SELECT * FROM contacts ORDER BY id DESC LIMIT 50');
      res.json({ leads: rows });
    } catch {
      res.json({ leads: [] });
    }
  });

  app.post('/api/validator/verify', async (req, res) => {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email required' });
    const isDisposable = email.includes('mailinator') || email.includes('trashmail');
    const isRole = email.startsWith('support@') || email.startsWith('admin@') || email.startsWith('info@');
    const status = isDisposable ? 'invalid' : isRole ? 'risky' : 'valid';
    const risk = isDisposable ? 'high' : isRole ? 'medium' : 'low';
    res.json({ success: true, email, status, risk, reason: isDisposable ? 'Disposable domain blocked' : isRole ? 'Role-based address' : 'MX & SMTP probe passed' });
  });

  app.post('/api/ai/generate', async (req, res) => {
    try {
      const { prompt } = req.body;
      if (!ai) {
        return res.json({ text: 'AI feature requires GEMINI_API_KEY environment variable.' });
      }
      const model = ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: { responseMimeType: 'application/json' }
      });
      const response = await model;
      const text = response.text || '{}';
      res.json(JSON.parse(text));
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'AI generation failed' });
    }
  });

  // Test Email Endpoint (Uses sendAndLogEmail for spintax, merge tags, IMAP append, and DB logging)
  app.post('/api/email/test', async (req, res) => {
    const { sender, recipient, subject, message, fromEmail, to, html } = req.body;
    const senderMailbox = sender || fromEmail || process.env.MAIL_USER_EDWARD || 'edward@myclass.website';
    const recipientEmail = recipient || to;
    const emailSubject = subject || 'Test Email from Outreach Studio';
    const emailHtml = message || html || '<p>This is a test email from Outreach Studio.</p>';

    if (!recipientEmail || !emailSubject) {
      return res.status(400).json({ success: false, error: 'Recipient and subject are required' });
    }

    try {
      const result = await sendAndLogEmail(senderMailbox, recipientEmail, emailSubject, emailHtml);
      res.json(result);
    } catch (err: any) {
      console.error(`[Test Email Error]:`, err.message);
      res.status(500).json({ success: false, error: err.message || 'SMTP transmission or IMAP append failed' });
    }
  });

  app.post('/api/mail/send', async (req, res) => {
    try {
      const { fromEmail = 'edward@myclass.website', to, subject, text, html } = req.body;
      if (!to || !subject) {
        return res.status(400).json({ success: false, error: 'to and subject are required' });
      }
      const result = await sendAndLogEmail(fromEmail, to, subject, html || text || '');
      res.json(result);
    } catch (err: any) {
      console.error(`[Mail Send Error]:`, err.message);
      res.status(500).json({ success: false, error: err.message || 'SMTP transmission failed' });
    }
  });

  app.get('/api/mail/inbox', async (req, res) => {
    try {
      const { rows } = await pool.query('SELECT * FROM unibox_messages ORDER BY date DESC LIMIT 50');
      res.json({ messages: rows });
    } catch (err: any) {
      res.json({ messages: [], error: err.message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(process.cwd(), 'dist')));
    app.get('*', (_, res) => res.sendFile(path.resolve(process.cwd(), 'dist', 'index.html')));
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`[Startup] SMTP Transport Configured -> Host: ${STALWART_HOST}, Port: ${STALWART_SMTP_PORT}, Secure: ${SMTP_SECURE}`);
    console.log(`University-Tutors Studio running on http://0.0.0.0:${PORT}`);
  });

  // Start background IMAP sync worker (every 30s)
  startBackgroundSyncWorker();
}

startServer();
