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
import dns from 'dns';
import net from 'net';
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
        ssl: false,
        connectionTimeoutMillis: 5000
      }
    : {
        host: process.env.DB_HOST || 'postgres-service',
        port: Number(process.env.DB_PORT) || 5432,
        database: process.env.DB_NAME || 'outreach_studio',
        user: process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD || 'postgres',
        ssl: false,
        connectionTimeoutMillis: 5000
      }
);

pool.on('error', (err) => {
  console.warn('[PostgreSQL Pool Warning]:', err.message);
});

let dbConnected = false;
let dbLastError: string | null = null;

// Non-production fallback stores used only when PostgreSQL is unreachable in dev/preview
const memoryInboxes: any[] = [];
const memoryUniboxMessages: any[] = [];
const memoryLeads: any[] = [];

const rawStalwartHost = (process.env.STALWART_HOST || '').trim();
const isDisallowedInternalHost = !rawStalwartHost || /^(stalwart-mail|localhost|127\.0\.0\.1)$/i.test(rawStalwartHost);
const STALWART_HOST = isDisallowedInternalHost ? 'mail.myclass.website' : rawStalwartHost;
const STALWART_SMTP_PORT = Number(process.env.STALWART_SMTP_PORT) || 465;
const STALWART_IMAP_PORT = Number(process.env.STALWART_IMAP_PORT) || 993;

const SMTP_SECURE = STALWART_SMTP_PORT === 465;

console.log(`[Startup] SMTP Transport Configured -> Host: ${STALWART_HOST}, Port: ${STALWART_SMTP_PORT}, Secure: ${SMTP_SECURE}`);

// Helper to get mailbox password from env only (no hardcoded fallback)
const getMailPassword = (email: string): string => {
  const lower = email.toLowerCase();
  if (lower.includes('edward')) return process.env.MAIL_PASS_EDWARD || process.env.MAIL_USER_EDWARD_PASS || '';
  if (lower.includes('sara')) return process.env.MAIL_PASS_SARA || process.env.MAIL_USER_SARA_PASS || '';
  if (lower.includes('daniel')) return process.env.MAIL_PASS_DANIEL || process.env.MAIL_USER_DANIEL_PASS || '';
  return process.env.MAIL_PASS_DEFAULT || '';
};

const getDefaultEnvAccounts = () => [
  { name: 'Edward - Outreach Studio', email: process.env.MAIL_USER_EDWARD || 'edward@myclass.website' },
  { name: 'Sara - Outreach Studio', email: process.env.MAIL_USER_SARA || 'sara@myclass.website' },
  { name: 'Daniel - Outreach Studio', email: process.env.MAIL_USER_DANIEL || 'daniel@myclass.website' }
];

// Spintax & Merge Tag Parsers
function parseSpintax(text: string): string {
  if (!text) return '';
  // Only expand pipe-delimited spintax groups like {Hi|Hello|Greetings} so CSS braces and merge tags remain intact
  return text.replace(/\{([^{}]+\|[^{}]+)\}/g, (_match, group) => {
    const options = group.split('|');
    return options[Math.floor(Math.random() * options.length)];
  });
}

function applyMergeTags(text: string, data: { firstName?: string; lastName?: string; company?: string; jobTitle?: string; email?: string; [key: string]: any } = {}): string {
  if (!text) return '';
  const firstName = data.firstName || data.name || 'there';
  const lastName = data.lastName || '';
  const company = data.company || 'your organization';
  const jobTitle = data.jobTitle || 'team member';
  const email = data.email || '';
  const withTags = text
    .replace(/\{\{firstName\}\}/gi, firstName)
    .replace(/\{\{first_name\}\}/gi, firstName)
    .replace(/\{\{lastName\}\}/gi, lastName)
    .replace(/\{\{last_name\}\}/gi, lastName)
    .replace(/\{\{company\}\}/gi, company)
    .replace(/\{\{jobTitle\}\}/gi, jobTitle)
    .replace(/\{\{job_title\}\}/gi, jobTitle)
    .replace(/\{\{email\}\}/gi, email);
  return parseSpintax(withTags);
}

// Active Campaign Execution Manager
interface CampaignDispatchLog {
  id: string;
  timestamp: string;
  leadEmail: string;
  leadName: string;
  senderEmail: string;
  stepNumber: number;
  variantLabel: string;
  subject: string;
  status: 'sent' | 'failed' | 'skipped';
  messageId?: string;
  error?: string;
}

interface CampaignRunState {
  campaignId: string;
  title: string;
  status: 'Active' | 'Paused' | 'Completed';
  total: number;
  sent: number;
  failed: number;
  pending: number;
  startedAt: string;
  updatedAt: string;
  leadStatuses: Record<string, { status: 'pending' | 'sending' | 'sent' | 'failed'; sender?: string; variant?: string; sentAt?: string; error?: string }>;
  logs: CampaignDispatchLog[];
  abortRequested: boolean;
  queue: any[];
  steps: any[];
  settings: any;
  cursor: number;
}

const campaignRuns = new Map<string, CampaignRunState>();

function formatBodyToHtml(body: string): string {
  if (!body) return '';
  const trimmed = body.trim();
  if (/<(html|body|div|p|table|br|h[1-6])\b/i.test(trimmed)) {
    return trimmed;
  }
  return trimmed
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');
}

async function processCampaignQueue(run: CampaignRunState) {
  const step1 = run.steps?.[0];
  if (!step1) {
    run.status = 'Completed';
    run.updatedAt = new Date().toISOString();
    return;
  }

  const enabledVariants = (step1.variants || []).filter((v: any) => v.enabled !== false && (v.subject || v.body));
  const activeVariants = enabledVariants.length > 0 ? enabledVariants : (step1.variants || []).slice(0, 1);
  const senderEmails: string[] = Array.isArray(run.settings?.senderEmails) && run.settings.senderEmails.length > 0
    ? run.settings.senderEmails
    : [process.env.MAIL_USER_EDWARD || 'edward@myclass.website'];
  const dailyLimit = Math.max(1, Number(run.settings?.dailyLimit) || 50);
  const delayMs = Math.max(1000, Math.min(60000, (Number(run.settings?.delaySeconds) || 3) * 1000));

  while (run.cursor < run.queue.length) {
    if (run.abortRequested || run.status !== 'Active') {
      return;
    }

    if (run.sent >= dailyLimit) {
      run.status = 'Paused';
      run.updatedAt = new Date().toISOString();
      run.logs.unshift({
        id: `log-${Date.now()}-limit`,
        timestamp: new Date().toISOString(),
        leadEmail: '-',
        leadName: 'System',
        senderEmail: senderEmails[0],
        stepNumber: 1,
        variantLabel: '-',
        subject: `Daily sending limit (${dailyLimit}) reached — campaign paused automatically`,
        status: 'skipped'
      });
      return;
    }

    const lead = run.queue[run.cursor];
    const leadEmail = String(lead.email || '').trim();
    const leadName = [lead.firstName, lead.lastName].filter(Boolean).join(' ') || leadEmail;
    const senderEmail = senderEmails[run.cursor % senderEmails.length];
    const variant = activeVariants[run.cursor % activeVariants.length] || { label: 'A', subject: '', body: '' };
    const subjectRaw = variant.subject || run.title || 'Hello {{firstName}}';
    const htmlRaw = formatBodyToHtml(variant.body || '');

    run.leadStatuses[leadEmail] = { status: 'sending', sender: senderEmail, variant: variant.label };
    run.updatedAt = new Date().toISOString();

    try {
      const result = await sendAndLogEmail(senderEmail, leadEmail, subjectRaw, htmlRaw, {
        firstName: lead.firstName || leadEmail.split('@')[0],
        lastName: lead.lastName || '',
        company: lead.company || '',
        jobTitle: lead.jobTitle || '',
        email: leadEmail
      });

      run.sent += 1;
      run.pending = Math.max(0, run.queue.length - (run.cursor + 1));
      const nowIso = new Date().toISOString();
      run.leadStatuses[leadEmail] = {
        status: 'sent',
        sender: senderEmail,
        variant: variant.label,
        sentAt: nowIso
      };
      run.logs.unshift({
        id: `log-${Date.now()}-${run.cursor}`,
        timestamp: nowIso,
        leadEmail,
        leadName,
        senderEmail,
        stepNumber: 1,
        variantLabel: variant.label || 'A',
        subject: applyMergeTags(subjectRaw, lead),
        status: 'sent',
        messageId: result.messageId
      });

      if (dbConnected) {
        try {
          await pool.query(
            `INSERT INTO email_events (message_id, recipient, event_type, detail) VALUES ($1, $2, 'sent', $3)`,
            [result.messageId, leadEmail, `Campaign: ${run.title} (Step 1, Variant ${variant.label})`]
          );
          await pool.query(
            `UPDATE sending_inboxes SET sent_today = sent_today + 1 WHERE email = $1`,
            [senderEmail]
          );
        } catch {
          // non-fatal analytics update
        }
      }
    } catch (err: any) {
      run.failed += 1;
      run.pending = Math.max(0, run.queue.length - (run.cursor + 1));
      const nowIso = new Date().toISOString();
      const errMsg = err?.message || 'SMTP send failed';
      run.leadStatuses[leadEmail] = {
        status: 'failed',
        sender: senderEmail,
        variant: variant.label,
        error: errMsg
      };
      run.logs.unshift({
        id: `log-${Date.now()}-${run.cursor}`,
        timestamp: nowIso,
        leadEmail,
        leadName,
        senderEmail,
        stepNumber: 1,
        variantLabel: variant.label || 'A',
        subject: applyMergeTags(subjectRaw, lead),
        status: 'failed',
        error: errMsg
      });
    }

    run.cursor += 1;
    run.updatedAt = new Date().toISOString();

    if (run.cursor < run.queue.length && !run.abortRequested && run.status === 'Active') {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  if (!run.abortRequested && run.status === 'Active') {
    run.status = 'Completed';
    run.pending = 0;
    run.updatedAt = new Date().toISOString();
    console.log(`[Campaign] '${run.title}' completed -> Sent: ${run.sent}, Failed: ${run.failed}`);
  }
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

        CREATE TABLE IF NOT EXISTS leads (
          id SERIAL PRIMARY KEY,
          email VARCHAR(320) NOT NULL,
          normalized_email VARCHAR(320) GENERATED ALWAYS AS (LOWER(TRIM(email))) STORED,
          domain VARCHAR(255) NOT NULL,
          verification_status VARCHAR(50) NOT NULL DEFAULT 'pending',
          risk_level VARCHAR(20) NOT NULL DEFAULT 'unknown',
          verification_reason TEXT,
          syntax_valid BOOLEAN NOT NULL DEFAULT FALSE,
          domain_exists BOOLEAN NOT NULL DEFAULT FALSE,
          mx_found BOOLEAN NOT NULL DEFAULT FALSE,
          is_catch_all BOOLEAN NOT NULL DEFAULT FALSE,
          last_verified_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (normalized_email)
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
      const accountsToSeed = getDefaultEnvAccounts();

      for (const acc of accountsToSeed) {
        const pass = getMailPassword(acc.email);
        const encPass = pass ? encrypt(pass) : '';
        await client.query(`
          INSERT INTO sending_inboxes (sender_name, email, host, port, user_name, pass_encrypted, imap_host, imap_port, daily_limit, sent_today, last_reset_date, warmup_active)
          VALUES ($1, $2, $3, $4, $2, $5, $3, $6, 50, 0, CURRENT_DATE, TRUE)
          ON CONFLICT (email) DO NOTHING;
        `, [acc.name, acc.email, STALWART_HOST, STALWART_SMTP_PORT, encPass, STALWART_IMAP_PORT]);
      }

      dbConnected = true;
      dbLastError = null;
      console.log('PostgreSQL database schema and sending inboxes initialized successfully.');
    } finally {
      client.release();
    }
  } catch (err: any) {
    dbConnected = false;
    dbLastError = err.message;
    if (isProduction) {
      console.error('CRITICAL: Failed to connect or initialize PostgreSQL database:', err.message);
      process.exit(1);
    }
    console.warn(`[Database] PostgreSQL unavailable in dev/preview (${err.message}). Using in-memory fallback.`);
    if (memoryInboxes.length === 0) {
      getDefaultEnvAccounts().forEach((acc, idx) => {
        const pass = getMailPassword(acc.email);
        memoryInboxes.push({
          id: idx + 1,
          sender_name: acc.name,
          email: acc.email,
          host: STALWART_HOST,
          port: STALWART_SMTP_PORT,
          user_name: acc.email,
          user: acc.email,
          pass_encrypted: pass ? encrypt(pass) : '',
          imap_host: STALWART_HOST,
          imap_port: STALWART_IMAP_PORT,
          daily_limit: 50,
          sent_today: 0,
          warmup_active: true
        });
      });
    }
  }
}

async function upsertUniboxMessage(msg: {
  message_id: string;
  thread_id: string;
  sender_email: string;
  recipient_email: string;
  subject: string;
  body_html: string;
  body_text: string;
  direction: 'inbound' | 'outbound';
  folder: string;
  account_email: string;
  date: Date;
  unread: boolean;
}, updateUnreadOnConflict: boolean) {
  if (dbConnected) {
    const conflictClause = updateUnreadOnConflict
      ? 'ON CONFLICT (message_id) DO UPDATE SET unread = EXCLUDED.unread'
      : 'ON CONFLICT (message_id) DO NOTHING';
    await pool.query(
      `INSERT INTO unibox_messages (message_id, thread_id, sender_email, recipient_email, subject, body_html, body_text, direction, folder, account_email, date, unread)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ${conflictClause}`,
      [
        msg.message_id,
        msg.thread_id,
        msg.sender_email,
        msg.recipient_email,
        msg.subject,
        msg.body_html,
        msg.body_text,
        msg.direction,
        msg.folder,
        msg.account_email,
        msg.date,
        msg.unread
      ]
    );
    return;
  }

  const existing = memoryUniboxMessages.find((m) => m.message_id === msg.message_id);
  if (existing) {
    if (updateUnreadOnConflict) existing.unread = msg.unread;
  } else {
    memoryUniboxMessages.unshift({
      id: memoryUniboxMessages.length + 1,
      ...msg,
      date: msg.date.toISOString()
    });
  }
}

async function upsertVerifiedLead(lead: {
  email: string;
  domain: string;
  verification_status: string;
  risk_level: string;
  verification_reason: string;
  syntax_valid: boolean;
  domain_exists: boolean;
  mx_found: boolean;
  is_catch_all: boolean;
}) {
  if (dbConnected) {
    await pool.query(
      `INSERT INTO leads (email, domain, verification_status, risk_level, verification_reason, syntax_valid, domain_exists, mx_found, is_catch_all, last_verified_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP)
       ON CONFLICT (normalized_email) DO UPDATE SET
         verification_status = EXCLUDED.verification_status,
         risk_level = EXCLUDED.risk_level,
         verification_reason = EXCLUDED.verification_reason,
         syntax_valid = EXCLUDED.syntax_valid,
         domain_exists = EXCLUDED.domain_exists,
         mx_found = EXCLUDED.mx_found,
         is_catch_all = EXCLUDED.is_catch_all,
         last_verified_at = CURRENT_TIMESTAMP`,
      [
        lead.email,
        lead.domain,
        lead.verification_status,
        lead.risk_level,
        lead.verification_reason,
        lead.syntax_valid,
        lead.domain_exists,
        lead.mx_found,
        lead.is_catch_all
      ]
    );
    return;
  }

  const normalized = lead.email.trim().toLowerCase();
  const idx = memoryLeads.findIndex((l) => l.normalized_email === normalized);
  const record = {
    id: idx >= 0 ? memoryLeads[idx].id : memoryLeads.length + 1,
    normalized_email: normalized,
    ...lead,
    last_verified_at: new Date().toISOString()
  };
  if (idx >= 0) memoryLeads[idx] = record;
  else memoryLeads.unshift(record);
}

// Function to send email via SMTP, append to IMAP Sent, and save to unibox_messages
async function sendAndLogEmail(senderEmail: string, recipientEmail: string, subjectRaw: string, htmlRaw: string, mergeData: any = {}) {
  let inbox: any = null;
  if (dbConnected) {
    try {
      const { rows } = await pool.query('SELECT * FROM sending_inboxes WHERE email = $1', [senderEmail]);
      inbox = rows[0];
    } catch {
      // ignore
    }
  } else {
    inbox = memoryInboxes.find((i) => i.email === senderEmail) || null;
  }

  const sender = inbox?.email || senderEmail || 'edward@myclass.website';
  let pass = '';
  if (inbox?.pass_encrypted) {
    pass = decrypt(inbox.pass_encrypted);
  }
  if (!pass) {
    pass = getMailPassword(sender);
  }

  if (!pass) {
    throw new Error(`Missing mailbox password for ${sender}. Configure the matching MAIL_PASS_* environment variable on the backend.`);
  }

  // Parse spintax and merge tags
  const subject = applyMergeTags(subjectRaw, mergeData);
  const html = applyMergeTags(htmlRaw, mergeData);
  const text = html.replace(/<[^>]*>?/gm, '');

  console.log(`[SMTP] Sending email from ${sender} to ${recipientEmail} via ${STALWART_HOST}:${STALWART_SMTP_PORT} (secure: ${SMTP_SECURE})`);

  const transporter = nodemailer.createTransport({
    host: STALWART_HOST,
    port: STALWART_SMTP_PORT,
    secure: SMTP_SECURE,
    requireTLS: !SMTP_SECURE,
    auth: { user: sender, pass },
    tls: { rejectUnauthorized: false }
  });

  await transporter.verify();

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
    console.warn(`[IMAP Append Warning]:`, imapErr.message);
  }

  // 2. Insert record into PostgreSQL unibox_messages table (or dev fallback)
  try {
    await upsertUniboxMessage({
      message_id: messageId,
      thread_id: threadId,
      sender_email: sender,
      recipient_email: recipientEmail,
      subject,
      body_html: html,
      body_text: text,
      direction: 'outbound',
      folder: 'sent',
      account_email: sender,
      date: new Date(),
      unread: false
    }, false);
  } catch (dbErr: any) {
    console.warn(`[DB Insert Warning]:`, dbErr.message);
  }

  return { success: true, messageId };
}

// IMAP Sync Function for background sync and manual /api/unibox/sync
async function syncAllInboxes() {
  let inboxes: any[] = [];

  if (dbConnected) {
    try {
      const { rows } = await pool.query('SELECT * FROM sending_inboxes');
      inboxes = rows;
    } catch (dbErr: any) {
      console.warn('[IMAP Sync DB Warning]: Unable to load sending_inboxes from PostgreSQL:', dbErr.message);
      dbConnected = false;
      dbLastError = dbErr.message;
      return { syncedAccounts: 0, skipped: true, reason: 'Database unavailable' };
    }
  } else {
    inboxes = memoryInboxes;
  }

  const configuredInboxes = inboxes.filter((inbox) => {
    const pass = (inbox.pass_encrypted ? decrypt(inbox.pass_encrypted) : '') || getMailPassword(inbox.email);
    return Boolean(pass);
  });

  if (configuredInboxes.length === 0) {
    return { syncedAccounts: 0, skipped: true, reason: 'No mailbox passwords configured' };
  }

  let syncedAccounts = 0;

  for (const inbox of configuredInboxes) {
    const email = inbox.email;
    const pass = (inbox.pass_encrypted ? decrypt(inbox.pass_encrypted) : '') || getMailPassword(email);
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

              await upsertUniboxMessage({
                message_id: msgId,
                thread_id: msgId,
                sender_email: fromEmail,
                recipient_email: toEmail,
                subject,
                body_html: bodyHtml,
                body_text: bodyText,
                direction: 'inbound',
                folder: 'inbox',
                account_email: email,
                date,
                unread
              }, true);
            }
          }
        } finally {
          lock.release();
        }
      } catch (err: any) {
        console.warn(`[IMAP Sync Inbox Warning for ${email}]:`, err.message);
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

              await upsertUniboxMessage({
                message_id: msgId,
                thread_id: msgId,
                sender_email: fromEmail,
                recipient_email: toEmail,
                subject,
                body_html: bodyHtml,
                body_text: bodyText,
                direction: 'outbound',
                folder: 'sent',
                account_email: email,
                date,
                unread: false
              }, false);
            }
          }
        } finally {
          lock.release();
        }
      } catch (err: any) {
        console.warn(`[IMAP Sync Sent Warning for ${email}]:`, err.message);
      }

      await client.logout();
      syncedAccounts++;
    } catch (accErr: any) {
      console.warn(`[IMAP Sync Account Warning for ${email}]:`, accErr.message);
    }
  }

  console.log(`[IMAP Sync] Completed sync for ${syncedAccounts} inbox(es).`);
  return { syncedAccounts, skipped: false };
}

// Background Sync Interval with Overlap Lock
let isSyncing = false;
function startBackgroundSyncWorker() {
  const hasAnyEnvPassword = getDefaultEnvAccounts().some((acc) => Boolean(getMailPassword(acc.email)));
  if (!dbConnected && !hasAnyEnvPassword) {
    console.log('[IMAP Sync] Background worker paused (PostgreSQL and mailbox credentials unavailable in preview).');
    return;
  }

  setInterval(async () => {
    if (isSyncing) return;
    isSyncing = true;
    try {
      await syncAllInboxes();
    } catch (err: any) {
      console.warn('[IMAP Background Sync Warning]:', err.message);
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
    if (!dbConnected) {
      return res.json({ status: 'ok', database: 'disconnected', mode: 'fallback', detail: dbLastError });
    }
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', database: 'connected' });
    } catch (err: any) {
      dbConnected = false;
      dbLastError = err.message;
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
    if (!dbConnected) {
      const safeAccounts = memoryInboxes.map(({ pass_encrypted, ...rest }) => rest);
      return res.json({ accounts: safeAccounts });
    }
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

      if (!dbConnected) {
        const newInbox = {
          id: memoryInboxes.length + 1,
          sender_name: senderName || 'Outreach Studio',
          email: email.trim(),
          host: sHost,
          port: sPort,
          user_name: user.trim(),
          user: user.trim(),
          pass_encrypted: encPass,
          imap_host: iHost,
          imap_port: iPort,
          daily_limit: Number(dailyLimit) || 50,
          sent_today: 0,
          warmup_active: true
        };
        memoryInboxes.push(newInbox);
        return res.json({ success: true, id: newInbox.id, email: newInbox.email });
      }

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
      if (!dbConnected) {
        const idx = memoryInboxes.findIndex((i) => String(i.id) === String(id));
        if (idx >= 0) memoryInboxes.splice(idx, 1);
        return res.json({ success: true });
      }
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

      if (!dbConnected) {
        let filtered = [...memoryUniboxMessages];
        if (folder && folder !== 'all' && folder !== 'replies') {
          filtered = filtered.filter((m) => m.folder === folder);
        } else if (folder === 'replies') {
          filtered = filtered.filter((m) => m.folder === 'inbox' || m.direction === 'inbound');
        }
        if (account && account !== 'All Mailboxes') {
          filtered = filtered.filter((m) => m.account_email === account);
        }
        filtered.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        return res.json({ messages: filtered.slice(0, 100) });
      }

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
      const result = await syncAllInboxes();
      if (result.skipped) {
        return res.json({
          success: true,
          syncedAccounts: 0,
          message: result.reason || 'Sync skipped (no configured mailboxes).'
        });
      }
      res.json({
        success: true,
        syncedAccounts: result.syncedAccounts,
        message: `Unibox synced successfully from ${result.syncedAccounts} IMAP mailbox(es).`
      });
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

  // Real Lead Verification Engine (RFC Syntax -> DNS MX -> SMTP RCPT TO + Catch-All Probe)
  const DISPOSABLE_DOMAINS = new Set([
    'mailinator.com', 'guerrillamail.com', 'tempmail.com', '10minutemail.com',
    'trashmail.com', 'yopmail.com', 'sharklasers.com', 'throwawaymail.com',
    'maildrop.cc', 'fakeinbox.com', 'getnada.com', 'dispostable.com', 'temp-mail.org'
  ]);

  const ROLE_PREFIXES = new Set([
    'info', 'admin', 'administrator', 'sales', 'support', 'contact',
    'help', 'billing', 'noreply', 'no-reply', 'postmaster', 'webmaster', 'office'
  ]);

  const catchAllCache = new Map<string, { isCatchAll: boolean; checkedAt: number }>();

  interface SmtpProbeResult {
    reachable: boolean;
    isCatchAll: boolean;
    smtpCode: number | null;
    smtpMessage: string;
  }

  function smtpProbeHost(mxHost: string, targetEmail: string, domain: string, timeoutMs = 3500): Promise<SmtpProbeResult> {
    return new Promise((resolve) => {
      let settled = false;
      const done = (result: SmtpProbeResult) => {
        if (settled) return;
        settled = true;
        try {
          socket.destroy();
        } catch {
          // ignore
        }
        resolve(result);
      };

      const cachedCatchAll = catchAllCache.get(domain);
      const hasCachedCatchAll = Boolean(cachedCatchAll && Date.now() - cachedCatchAll.checkedAt < 10 * 60 * 1000);
      let isCatchAll = hasCachedCatchAll ? Boolean(cachedCatchAll?.isCatchAll) : false;

      const socket = net.createConnection({ host: mxHost, port: 25 });
      socket.setTimeout(timeoutMs);

      let stage: 'greeting' | 'ehlo' | 'mailfrom' | 'rcpt_fake' | 'rcpt_real' | 'done' = 'greeting';
      let buffer = '';

      socket.on('timeout', () => {
        done({ reachable: false, isCatchAll: false, smtpCode: null, smtpMessage: 'SMTP port 25 connection timed out' });
      });

      socket.on('error', (err: any) => {
        done({ reachable: false, isCatchAll: false, smtpCode: null, smtpMessage: err.message || 'SMTP port 25 unreachable' });
      });

      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          // Wait for final line of multi-line SMTP response (space after 3-digit code, not hyphen)
          const match = line.match(/^(\d{3})([ -])(.*)$/);
          if (!match) continue;
          const code = Number(match[1]);
          const sep = match[2];
          if (sep === '-') continue;

          if (stage === 'greeting') {
            if (code >= 200 && code < 300) {
              stage = 'ehlo';
              socket.write(`EHLO ${STALWART_HOST}\r\n`);
            } else {
              done({ reachable: true, isCatchAll: false, smtpCode: code, smtpMessage: line });
            }
          } else if (stage === 'ehlo') {
            if (code >= 200 && code < 300) {
              stage = 'mailfrom';
              socket.write(`MAIL FROM:<verify@${STALWART_HOST}>\r\n`);
            } else {
              done({ reachable: true, isCatchAll: false, smtpCode: code, smtpMessage: line });
            }
          } else if (stage === 'mailfrom') {
            if (code >= 200 && code < 300) {
              if (hasCachedCatchAll) {
                stage = 'rcpt_real';
                socket.write(`RCPT TO:<${targetEmail}>\r\n`);
              } else {
                stage = 'rcpt_fake';
                const fakeLocal = `probe_${crypto.randomBytes(6).toString('hex')}`;
                socket.write(`RCPT TO:<${fakeLocal}@${domain}>\r\n`);
              }
            } else {
              done({ reachable: true, isCatchAll: false, smtpCode: code, smtpMessage: line });
            }
          } else if (stage === 'rcpt_fake') {
            isCatchAll = code >= 200 && code < 300;
            catchAllCache.set(domain, { isCatchAll, checkedAt: Date.now() });
            stage = 'rcpt_real';
            socket.write(`RCPT TO:<${targetEmail}>\r\n`);
          } else if (stage === 'rcpt_real') {
            stage = 'done';
            try {
              socket.write('QUIT\r\n');
            } catch {
              // ignore
            }
            done({ reachable: true, isCatchAll, smtpCode: code, smtpMessage: line });
          }
        }
      });
    });
  }

  async function verifySingleEmailAddress(rawEmail: string) {
    const trimmed = String(rawEmail || '').trim();
    const normalized = trimmed.toLowerCase();
    const syntaxValid = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(normalized);

    if (!syntaxValid) {
      return {
        email: trimmed,
        normalized_email: normalized,
        domain: normalized.includes('@') ? normalized.split('@')[1] : 'invalid',
        status: 'invalid',
        risk: 'high',
        reason: 'Invalid RFC email syntax',
        syntax_valid: false,
        domain_exists: false,
        mx_found: false,
        mx_host: null as string | null,
        smtp_code: null as number | null,
        is_catch_all: false,
        last_verified_at: new Date().toISOString()
      };
    }

    const [localPart, domain] = normalized.split('@');
    let mxFound = false;
    let domainExists = false;
    let mxHost: string | null = null;
    let isCatchAll = false;
    let smtpCode: number | null = null;
    let status = 'unknown';
    let risk = 'unknown';
    let reason = '';

    if (DISPOSABLE_DOMAINS.has(domain)) {
      status = 'invalid';
      risk = 'high';
      reason = 'Disposable email domain blocked';
    } else {
      try {
        const mxRecords = await dns.promises.resolveMx(domain);
        if (mxRecords && mxRecords.length > 0) {
          mxRecords.sort((a, b) => a.priority - b.priority);
          mxHost = mxRecords[0].exchange;
          domainExists = true;
          mxFound = true;
        } else {
          status = 'invalid';
          risk = 'high';
          reason = 'No MX record found — domain cannot receive email (please check domain)';
        }
      } catch {
        domainExists = false;
        mxFound = false;
        status = 'invalid';
        risk = 'high';
        reason = 'No MX record found — domain cannot receive email (please check domain)';
      }

      if (mxFound && mxHost) {
        const probe = await smtpProbeHost(mxHost, normalized, domain, 3500);
        smtpCode = probe.smtpCode;
        isCatchAll = probe.isCatchAll;

        if (probe.reachable && probe.smtpCode !== null) {
          if (probe.isCatchAll) {
            status = 'risky';
            risk = 'medium';
            reason = `Catch-all domain on ${mxHost} (accepts fake test address; cannot confirm individual mailbox)`;
          } else if (probe.smtpCode >= 200 && probe.smtpCode < 300) {
            if (ROLE_PREFIXES.has(localPart)) {
              status = 'risky';
              risk = 'medium';
              reason = `SMTP 250 OK on ${mxHost}, but role-based prefix (${localPart}@)`;
            } else {
              status = 'verified';
              risk = 'low';
              reason = `SMTP ${probe.smtpCode} OK — mailbox exists on ${mxHost}`;
            }
          } else if (probe.smtpCode === 550 || probe.smtpCode === 551 || probe.smtpCode === 553) {
            status = 'invalid';
            risk = 'high';
            reason = `SMTP ${probe.smtpCode} — mailbox rejected/does not exist on ${mxHost}`;
          } else {
            status = 'unknown';
            risk = 'unknown';
            reason = `SMTP ${probe.smtpCode} — inconclusive response from ${mxHost}`;
          }
        } else {
          // Outbound port 25 blocked by host firewall — rely cleanly on real DNS MX + role checks
          if (ROLE_PREFIXES.has(localPart)) {
            status = 'risky';
            risk = 'medium';
            reason = `MX verified (${mxHost}); role-based prefix (${localPart}@) — port 25 probe blocked by host network`;
          } else {
            status = 'valid';
            risk = 'low';
            reason = `MX record verified (${mxHost}); port 25 probe unavailable from host network`;
          }
        }
      }
    }

    try {
      await upsertVerifiedLead({
        email: trimmed,
        domain,
        verification_status: status,
        risk_level: risk,
        verification_reason: reason,
        syntax_valid: syntaxValid,
        domain_exists: domainExists,
        mx_found: mxFound,
        is_catch_all: isCatchAll
      });
    } catch (dbErr: any) {
      console.warn('[Lead Verify DB Insert Warning]:', dbErr.message);
    }

    return {
      email: trimmed,
      normalized_email: normalized,
      domain,
      status,
      risk,
      reason,
      syntax_valid: syntaxValid,
      domain_exists: domainExists,
      mx_found: mxFound,
      mx_host: mxHost,
      smtp_code: smtpCode,
      is_catch_all: isCatchAll,
      last_verified_at: new Date().toISOString()
    };
  }

  // Validator Endpoints
  app.get('/api/validator/leads', async (_req, res) => {
    if (!dbConnected) {
      return res.json({ leads: memoryLeads.slice(0, 500) });
    }
    try {
      const { rows } = await pool.query('SELECT * FROM leads ORDER BY last_verified_at DESC NULLS LAST, id DESC LIMIT 500');
      res.json({ leads: rows });
    } catch {
      res.json({ leads: [] });
    }
  });

  app.delete('/api/validator/leads/:id', async (req, res) => {
    const { id } = req.params;
    if (!dbConnected) {
      const idx = memoryLeads.findIndex((l) => String(l.id) === String(id) || l.email === id);
      if (idx >= 0) memoryLeads.splice(idx, 1);
      return res.json({ success: true });
    }
    try {
      await pool.query('DELETE FROM leads WHERE id::text = $1 OR normalized_email = LOWER($1)', [id]);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/validator/leads', async (_req, res) => {
    if (!dbConnected) {
      memoryLeads.length = 0;
      return res.json({ success: true });
    }
    try {
      await pool.query('TRUNCATE TABLE leads RESTART IDENTITY');
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/validator/verify', async (req, res) => {
    const { email } = req.body;
    if (!email || !String(email).trim()) {
      return res.status(400).json({ success: false, error: 'Email is required' });
    }
    const result = await verifySingleEmailAddress(String(email));
    res.json({ success: true, ...result });
  });

  app.post('/api/validator/bulk', async (req, res) => {
    const { csvText, emails } = req.body;
    let list: string[] = [];
    if (Array.isArray(emails)) {
      list = emails.map((e) => String(e || '').trim()).filter((e) => e.includes('@'));
    } else if (typeof csvText === 'string') {
      // Extract email tokens from any CSV rows, commas, semicolons, or newlines
      const matches = csvText.match(/[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+/g) || [];
      list = matches.map((s) => s.trim());
    }

    // Deduplicate normalized emails while preserving order
    const seen = new Set<string>();
    const uniqueList: string[] = [];
    for (const item of list) {
      const norm = item.toLowerCase();
      if (!seen.has(norm)) {
        seen.add(norm);
        uniqueList.push(item);
      }
    }

    if (uniqueList.length === 0) {
      return res.status(400).json({ success: false, error: 'No valid email addresses found to verify' });
    }

    // Cap single request at 250 emails for responsive execution
    const batch = uniqueList.slice(0, 250);
    const results: any[] = [];
    const concurrency = 5;
    for (let i = 0; i < batch.length; i += concurrency) {
      const chunk = batch.slice(i, i + concurrency);
      const chunkResults = await Promise.all(chunk.map((em) => verifySingleEmailAddress(em)));
      results.push(...chunkResults);
    }

    res.json({
      success: true,
      processed: results.length,
      totalFound: uniqueList.length,
      results
    });
  });

  app.get('/api/validator/diagnostics', async (_req, res) => {
    const start = Date.now();
    let dnsStatus = 'unreachable';
    let mxHost = '';
    try {
      const mx = await dns.promises.resolveMx('gmail.com');
      if (mx && mx.length > 0) {
        dnsStatus = 'healthy';
        mx.sort((a, b) => a.priority - b.priority);
        mxHost = mx[0].exchange;
      }
    } catch {
      dnsStatus = 'failed';
    }
    const latencyMs = Date.now() - start;

    let port25Status = 'blocked (cloud firewall — using MX-only fallback)';
    if (mxHost) {
      const probe = await smtpProbeHost(mxHost, 'postmaster@gmail.com', 'gmail.com', 2500);
      if (probe.reachable) {
        port25Status = `open (connected to ${mxHost}:25, code ${probe.smtpCode ?? 'OK'})`;
      } else {
        port25Status = `blocked/unreachable (${probe.smtpMessage})`;
      }
    }

    res.json({
      success: true,
      apiReachability: dnsStatus,
      latencyMs,
      port25Status,
      catchAllCacheSize: catchAllCache.size,
      databaseMode: dbConnected ? 'PostgreSQL' : 'In-Memory Fallback'
    });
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

  // Campaign Launch, Pause, Resume & Live Status API
  app.post('/api/campaigns/launch', async (req, res) => {
    try {
      const { campaignId, title, leads, steps, settings, retryFailedOnly } = req.body;
      if (!campaignId) {
        return res.status(400).json({ success: false, error: 'campaignId is required' });
      }
      if (!Array.isArray(leads) || leads.length === 0) {
        return res.status(400).json({ success: false, error: 'Add at least one lead before launching the campaign.' });
      }
      if (!Array.isArray(steps) || steps.length === 0) {
        return res.status(400).json({ success: false, error: 'Create at least one email sequence step before launching.' });
      }

      const step1 = steps[0];
      const validVariants = (step1.variants || []).filter((v: any) => v.enabled !== false && (String(v.subject || '').trim() || String(v.body || '').trim()));
      if (validVariants.length === 0) {
        return res.status(400).json({ success: false, error: 'Step 1 needs at least one enabled variant with a subject and message body.' });
      }

      const senderEmails: string[] = Array.isArray(settings?.senderEmails) && settings.senderEmails.length > 0
        ? settings.senderEmails
        : [];
      if (senderEmails.length === 0) {
        return res.status(400).json({ success: false, error: 'Select at least one sending inbox in Campaign Settings before launching.' });
      }

      const existingRun = campaignRuns.get(campaignId);
      if (existingRun) {
        existingRun.abortRequested = true;
      }

      const validLeads = leads.filter((l: any) => l && typeof l.email === 'string' && l.email.includes('@'));
      let queue = validLeads;
      if (retryFailedOnly && existingRun) {
        queue = validLeads.filter((l: any) => existingRun.leadStatuses[l.email.trim()]?.status === 'failed');
      } else if (settings?.skipAlreadySent && existingRun) {
        queue = validLeads.filter((l: any) => existingRun.leadStatuses[l.email.trim()]?.status !== 'sent');
      }

      if (queue.length === 0) {
        return res.status(400).json({ success: false, error: 'All leads in this campaign have already been contacted. Add new leads or turn off "Skip already-sent leads" in Settings.' });
      }

      const leadStatuses: CampaignRunState['leadStatuses'] = existingRun ? { ...existingRun.leadStatuses } : {};
      for (const l of queue) {
        leadStatuses[l.email.trim()] = { status: 'pending' };
      }

      const nowIso = new Date().toISOString();
      const run: CampaignRunState = {
        campaignId,
        title: title || 'Outreach Campaign',
        status: 'Active',
        total: queue.length,
        sent: 0,
        failed: 0,
        pending: queue.length,
        startedAt: nowIso,
        updatedAt: nowIso,
        leadStatuses,
        logs: existingRun ? [...existingRun.logs.slice(0, 50)] : [],
        abortRequested: false,
        queue,
        steps,
        settings,
        cursor: 0
      };

      campaignRuns.set(campaignId, run);
      console.log(`[Campaign] Launched '${run.title}' (${campaignId}) -> ${queue.length} lead(s) queued across ${senderEmails.join(', ')}`);

      // Execute dispatch asynchronously so the HTTP response returns immediately
      processCampaignQueue(run).catch((err) => {
        console.error('[Campaign Runner Error]:', err.message);
        run.status = 'Paused';
      });

      res.json({
        success: true,
        campaignId,
        status: run.status,
        totalQueued: queue.length,
        senderEmails,
        message: `Campaign launched! Dispatching to ${queue.length} lead(s).`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to launch campaign' });
    }
  });

  app.post('/api/campaigns/:id/pause', (req, res) => {
    const run = campaignRuns.get(req.params.id);
    if (!run) {
      return res.json({ success: true, status: 'Paused', message: 'Campaign paused.' });
    }
    run.abortRequested = true;
    run.status = 'Paused';
    run.updatedAt = new Date().toISOString();
    res.json({ success: true, status: 'Paused', sent: run.sent, failed: run.failed, pending: run.pending });
  });

  app.post('/api/campaigns/:id/resume', (req, res) => {
    const run = campaignRuns.get(req.params.id);
    if (!run) {
      return res.status(404).json({ success: false, error: 'No active campaign run found. Click Launch to start.' });
    }
    if (run.cursor >= run.queue.length) {
      run.status = 'Completed';
      return res.json({ success: true, status: 'Completed', message: 'All queued leads were already processed.' });
    }
    run.abortRequested = false;
    run.status = 'Active';
    run.updatedAt = new Date().toISOString();
    processCampaignQueue(run).catch((err) => {
      console.error('[Campaign Resume Error]:', err.message);
      run.status = 'Paused';
    });
    res.json({ success: true, status: 'Active', pending: run.pending });
  });

  app.get('/api/campaigns/:id/status', (req, res) => {
    const run = campaignRuns.get(req.params.id);
    if (!run) {
      return res.json({
        exists: false,
        status: 'Draft',
        total: 0,
        sent: 0,
        failed: 0,
        pending: 0,
        leadStatuses: {},
        logs: []
      });
    }
    res.json({
      exists: true,
      campaignId: run.campaignId,
      status: run.status,
      total: run.total,
      sent: run.sent,
      failed: run.failed,
      pending: run.pending,
      startedAt: run.startedAt,
      updatedAt: run.updatedAt,
      leadStatuses: run.leadStatuses,
      logs: run.logs.slice(0, 100)
    });
  });

  app.get('/api/mail/inbox', async (_req, res) => {
    if (!dbConnected) {
      return res.json({ messages: memoryUniboxMessages.slice(0, 50) });
    }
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
