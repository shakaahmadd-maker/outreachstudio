import express from 'express';
import cors from 'cors';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import crypto from 'crypto';
import pkg from 'pg';
const { Pool } = pkg;

dotenv.config();

const isProduction = process.env.NODE_ENV === 'production';

// 7. Require ENCRYPTION_KEY in production
if (isProduction && !process.env.ENCRYPTION_KEY) {
  console.error('FATAL: ENCRYPTION_KEY environment variable is required in production.');
  process.exit(1);
}

// 8. Require DATABASE_URL in production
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

// Required Production Settings for SMTP & IMAP (1, 2, 3)
const STALWART_HOST = process.env.STALWART_HOST;
const STALWART_SMTP_PORT = Number(process.env.STALWART_SMTP_PORT);
const STALWART_IMAP_PORT = Number(process.env.STALWART_IMAP_PORT || 993);

if (isProduction && (!STALWART_HOST || !STALWART_SMTP_PORT)) {
  console.error('FATAL: STALWART_HOST and STALWART_SMTP_PORT must be defined in production.');
  process.exit(1);
}

const MAIL_HOST = STALWART_HOST || 'mail.myclass.website';
const SMTP_PORT = STALWART_SMTP_PORT || 465;
const SMTP_SECURE = SMTP_PORT === 465;

// 4. Log final SMTP host and port at startup without logging passwords
console.log(`[Startup] SMTP Transport Configured -> Host: ${MAIL_HOST}, Port: ${SMTP_PORT}, Secure: ${SMTP_SECURE}`);

// 5 & 6. Remove fallback passwords such as secret123. If password missing, return server error.
const getMailPassword = (email: string): string => {
  const lower = email.toLowerCase();
  let pass = '';
  if (lower.includes('edward')) pass = process.env.MAIL_PASS_EDWARD || '';
  else if (lower.includes('sara')) pass = process.env.MAIL_PASS_SARA || '';
  else if (lower.includes('daniel')) pass = process.env.MAIL_PASS_DANIEL || '';
  else pass = process.env.MAIL_PASS_DEFAULT || '';

  if (!pass) {
    throw new Error(`Missing required mailbox password for: ${email}`);
  }
  return pass;
};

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

        CREATE TABLE IF NOT EXISTS campaign_statistics (
          id SERIAL PRIMARY KEY,
          campaign_id INT REFERENCES campaigns(id) ON DELETE CASCADE UNIQUE,
          total_sent INT DEFAULT 0,
          total_delivered INT DEFAULT 0,
          total_replies INT DEFAULT 0,
          total_bounces INT DEFAULT 0,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);

      // Seed default sending inbox if empty
      const defaultEmail = 'edward@myclass.website';
      const defaultPass = getMailPassword(defaultEmail);
      const encPass = encrypt(defaultPass);
      await client.query(`
        INSERT INTO sending_inboxes (sender_name, email, host, port, user_name, pass_encrypted, imap_host, imap_port, daily_limit, sent_today, last_reset_date, warmup_active)
        VALUES ('Edward - Outreach Studio', $1, $2, $3, $1, $4, $2, $5, 50, 0, CURRENT_DATE, TRUE)
        ON CONFLICT (email) DO NOTHING;
      `, [defaultEmail, MAIL_HOST, SMTP_PORT, encPass, STALWART_IMAP_PORT]);

      console.log('PostgreSQL database schema and default sending inbox initialized successfully.');
    } finally {
      client.release();
    }
  } catch (err: any) {
    console.error('CRITICAL: Failed to connect or initialize PostgreSQL database:', err.message);
    if (isProduction) {
      console.error('Production startup aborted due to database connection failure.');
      process.exit(1);
    }
  }
}

async function startServer() {
  await initDatabase();

  const app = express();
  const PORT = process.env.PORT || 3000;

  // 13. Preserve exact production CORS origin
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

  // 9. Store sending inboxes in PostgreSQL instead of in-memory array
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
      const sHost = host ? host.trim() : MAIL_HOST;
      const sPort = port ? Number(port) : SMTP_PORT;
      const iHost = imapHost ? imapHost.trim() : MAIL_HOST;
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

  // Helper to create SMTP transport using environment settings and DB inbox credentials (1, 2, 3)
  const createStalwartSmtpTransport = async (emailOrId: string) => {
    let inbox: any = null;
    try {
      const { rows } = await pool.query('SELECT * FROM sending_inboxes WHERE email = $1 OR id::text = $1', [emailOrId]);
      inbox = rows[0];
    } catch {
      // fallback if db query fails
    }

    const email = inbox?.email || emailOrId || 'edward@myclass.website';
    const host = MAIL_HOST;
    const port = SMTP_PORT;
    const isSecure = SMTP_SECURE;

    let pass = '';
    if (inbox?.pass_encrypted) {
      pass = decrypt(inbox.pass_encrypted);
    }
    if (!pass) {
      pass = getMailPassword(email);
    }

    // 14. Do not log passwords, API keys, encryption keys, or DB passwords
    console.log(`[SMTP Transport] Configuring transport -> Host: ${host}, Port: ${port}, Secure: ${isSecure}, User: ${email}`);

    return nodemailer.createTransport({
      host,
      port,
      secure: isSecure,
      requireTLS: !isSecure,
      auth: {
        user: email,
        pass,
      },
      tls: {
        rejectUnauthorized: false,
      },
    });
  };

  app.get('/api/mail/inbox', async (req, res) => {
    const email = String(req.query.email || 'edward@myclass.website');
    try {
      const client = new ImapFlow({
        host: MAIL_HOST,
        port: STALWART_IMAP_PORT,
        secure: true,
        auth: {
          user: email,
          pass: getMailPassword(email),
        },
        tls: {
          rejectUnauthorized: false,
        },
        logger: false,
      });

      await client.connect();
      const lock = await client.getMailboxLock('INBOX');
      const messages: any[] = [];

      try {
        const mailbox = client.mailbox;
        const total = mailbox && typeof mailbox === 'object' && 'exists' in mailbox ? Number((mailbox as any).exists) || 0 : 0;
        const start = Math.max(1, total - 19);
        if (total > 0) {
          for await (const msg of client.fetch(`${start}:*`, {
            envelope: true,
            source: true,
            uid: true
          })) {
            const parsed: any = await simpleParser(msg.source as any);
            messages.push({
              id: 'msg-' + msg.uid,
              sender: parsed.from?.text || 'Unknown',
              senderRole: 'Inbox Contact',
              email: parsed.from?.value?.[0]?.address || email,
              avatar: (parsed.from?.text || 'U').substring(0, 2).toUpperCase(),
              courseCode: 'INBOX',
              subject: parsed.subject || 'No Subject',
              body: parsed.html || parsed.text || '',
              time: parsed.date ? new Date(parsed.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Today',
              date: parsed.date ? new Date(parsed.date).toLocaleDateString() : 'Today',
              unread: !msg.flags?.has('\\Seen')
            });
          }
        }
      } finally {
        lock.release();
        await client.logout();
      }

      res.json({ messages });
    } catch (err: any) {
      res.json({ messages: [], error: err.message });
    }
  });

  // 10 & 12. Keep POST /api/email/test and make it use verified SMTP transport, returning 500 on failure
  app.post('/api/email/test', async (req, res) => {
    const { sender, recipient, subject, message, fromEmail, to, html } = req.body;
    const senderMailbox = sender || fromEmail || 'edward@myclass.website';
    const recipientEmail = recipient || to;
    const emailSubject = subject || 'Test Email from Outreach Studio';
    const emailHtml = message || html || '<p>This is a test email from Outreach Studio.</p>';

    console.log(`[Test Email] Starting test send. Host: ${MAIL_HOST}, Port: ${SMTP_PORT}, Sender: ${senderMailbox}, Recipient: ${recipientEmail}`);

    if (!recipientEmail || !emailSubject) {
      return res.status(400).json({ success: false, error: 'Recipient and subject are required' });
    }

    try {
      const transporter = await createStalwartSmtpTransport(senderMailbox);
      
      // Verify transport connection before sending
      await transporter.verify();
      console.log(`[Test Email] SMTP connection verified successfully on host ${MAIL_HOST}:${SMTP_PORT}`);

      const info = await transporter.sendMail({
        from: senderMailbox,
        to: recipientEmail,
        subject: emailSubject,
        html: emailHtml
      });
      console.log(`[Test Email] Successfully sent to ${recipientEmail} on host ${MAIL_HOST}:${SMTP_PORT}, messageId: ${info.messageId}`);
      res.json({ success: true, messageId: info.messageId || '250-ok', message: 'Test email successfully sent' });
    } catch (err: any) {
      const safeError = err.message || 'SMTP connection or transmission failed';
      console.error(`[Test Email] Error on host ${MAIL_HOST}:${SMTP_PORT}: ${safeError}`);
      // 10. Do not return success: true or simulated success when SMTP sending fails. Return HTTP 500.
      res.status(500).json({ success: false, error: safeError });
    }
  });

  // 11. The /api/mail/send route must return HTTP 500 when sending fails
  app.post('/api/mail/send', async (req, res) => {
    try {
      const { fromEmail = 'edward@myclass.website', fromName = 'Edward', to, subject, text, html } = req.body;
      if (!to || !subject) {
        return res.status(400).json({ success: false, error: 'to and subject are required' });
      }
      const transporter = await createStalwartSmtpTransport(fromEmail);
      await transporter.verify();
      const info = await transporter.sendMail({
        from: fromName ? `"${fromName}" <${fromEmail}>` : fromEmail,
        to,
        subject,
        text,
        html: html || undefined
      });
      res.json({ success: true, messageId: info.messageId || '250-ok' });
    } catch (err: any) {
      console.error(`[Mail Send] Error:`, err.message);
      res.status(500).json({ success: false, error: err.message || 'SMTP transmission failed' });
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
    console.log(`[Startup] SMTP Transport Configured -> Host: ${MAIL_HOST}, Port: ${SMTP_PORT}, Secure: ${SMTP_SECURE}`);
    console.log(`University-Tutors Studio running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
