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
const memoryWarmupConfigs: any[] = [];
const memoryWarmupRules: any[] = [];
const memoryWarmupLogs: any[] = [];
const memoryWarmupTemplates: any[] = [];
const memoryWarmupPeers: any[] = [];

const rawStalwartHost = (process.env.STALWART_HOST || '').trim();
const isDisallowedInternalHost = !rawStalwartHost || /^(stalwart-mail|localhost|127\.0\.0\.1)$/i.test(rawStalwartHost);
const STALWART_HOST = isDisallowedInternalHost ? 'mail.myclass.website' : rawStalwartHost;
const rawSmtpPort = Number(process.env.STALWART_SMTP_PORT);
const smtpPortOverriddenFrom587 = rawSmtpPort === 587;
const STALWART_SMTP_PORT = rawSmtpPort && rawSmtpPort !== 587 ? rawSmtpPort : 465;
const STALWART_IMAP_PORT = Number(process.env.STALWART_IMAP_PORT) || 993;

const SMTP_SECURE = STALWART_SMTP_PORT === 465;

if (smtpPortOverriddenFrom587) {
  console.warn('[Startup] Ignored legacy STALWART_SMTP_PORT=587 and enforced port 465 (secure: true) for production delivery.');
}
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

const FREE_WEBMAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'yahoo.com', 'ymail.com', 'icloud.com', 'me.com', 'aol.com', 'mail.com', 'email.com',
  'proton.me', 'protonmail.com', 'zoho.com', 'gmx.com'
]);

function htmlToPlainText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function applyMergeTags(text: string, data: { firstName?: string; lastName?: string; company?: string; jobTitle?: string; email?: string; [key: string]: any } = {}): string {
  if (!text) return '';
  const firstName = data.firstName || data.name || 'there';
  const lastName = data.lastName || '';
  const rawCompany = String(data.company || '').trim();
  const isWebmailCompany = FREE_WEBMAIL_DOMAINS.has(rawCompany.toLowerCase());
  const company = rawCompany && !isWebmailCompany ? rawCompany : 'your team';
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
  smtpResponse?: string;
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
        messageId: result.messageId,
        smtpResponse: result.smtpResponse
      });

      if (dbConnected) {
        try {
          await pool.query(
            `INSERT INTO email_events (message_id, recipient, event_type, detail) VALUES ($1, $2, 'sent', $3)`,
            [result.messageId, leadEmail, `Campaign: ${run.title} (Step 1, Variant ${variant.label}) | SMTP: ${result.smtpResponse || '250 OK'}`]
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
      // Add +/- 30% human jitter so sends never fire on a robotic metronome interval
      const jitterFactor = 0.7 + Math.random() * 0.6;
      const actualDelayMs = Math.max(2000, Math.round(delayMs * jitterFactor));
      await new Promise((resolve) => setTimeout(resolve, actualDelayMs));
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

        CREATE TABLE IF NOT EXISTS warmup_configs (
          id SERIAL PRIMARY KEY,
          email VARCHAR(255) UNIQUE NOT NULL,
          enabled BOOLEAN DEFAULT TRUE,
          status VARCHAR(30) DEFAULT 'ramping',
          start_volume INT DEFAULT 5,
          daily_limit INT DEFAULT 40,
          daily_ramp_increment INT DEFAULT 3,
          current_daily_target INT DEFAULT 5,
          warmup_day INT DEFAULT 1,
          sent_today INT DEFAULT 0,
          received_today INT DEFAULT 0,
          replied_today INT DEFAULT 0,
          rescued_from_spam INT DEFAULT 0,
          consecutive_failures INT DEFAULT 0,
          reply_rate_pct INT DEFAULT 35,
          open_rate_pct INT DEFAULT 90,
          mark_important BOOLEAN DEFAULT TRUE,
          move_from_spam BOOLEAN DEFAULT TRUE,
          auto_archive_warmup BOOLEAN DEFAULT FALSE,
          min_delay_minutes INT DEFAULT 4,
          max_delay_minutes INT DEFAULT 12,
          send_window_start VARCHAR(10) DEFAULT '08:00',
          send_window_end VARCHAR(10) DEFAULT '18:00',
          timezone VARCHAR(64) DEFAULT 'America/New_York',
          weekdays_only BOOLEAN DEFAULT FALSE,
          warmup_tag VARCHAR(40) DEFAULT 'OSW',
          last_reset_date VARCHAR(20),
          last_run_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS warmup_rules (
          id SERIAL PRIMARY KEY,
          rule_key VARCHAR(80) UNIQUE,
          name VARCHAR(255) NOT NULL,
          description TEXT NOT NULL,
          trigger_event VARCHAR(80) NOT NULL,
          condition_label VARCHAR(255) NOT NULL,
          action_type VARCHAR(80) NOT NULL,
          threshold_value INT DEFAULT 0,
          enabled BOOLEAN DEFAULT TRUE,
          is_system BOOLEAN DEFAULT FALSE,
          times_triggered INT DEFAULT 0,
          last_triggered_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS warmup_logs (
          id SERIAL PRIMARY KEY,
          from_email VARCHAR(255) NOT NULL,
          to_email VARCHAR(255) NOT NULL,
          action_type VARCHAR(50) NOT NULL,
          subject TEXT,
          status VARCHAR(30) NOT NULL,
          folder_placement VARCHAR(40) DEFAULT 'inbox',
          message_id VARCHAR(255),
          detail TEXT,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS warmup_templates (
          id SERIAL PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          category VARCHAR(60) DEFAULT 'general',
          subject_template TEXT NOT NULL,
          body_template TEXT NOT NULL,
          reply_template TEXT NOT NULL,
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS warmup_seed_peers (
          id SERIAL PRIMARY KEY,
          email VARCHAR(255) UNIQUE NOT NULL,
          provider VARCHAR(60) DEFAULT 'Custom',
          label VARCHAR(120),
          enabled BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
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
      await seedWarmupDefaults(client);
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
    seedWarmupMemoryDefaults();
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
      ? 'ON CONFLICT (message_id) DO UPDATE SET unread = EXCLUDED.unread, folder = EXCLUDED.folder'
      : 'ON CONFLICT (message_id) DO UPDATE SET folder = EXCLUDED.folder';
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
    existing.folder = msg.folder;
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
  const text = htmlToPlainText(html);
  const senderDomain = sender.split('@')[1] || 'myclass.website';
  const generatedMessageId = `<${crypto.randomUUID()}@${senderDomain}>`;

  console.log(`[SMTP] Sending email from ${sender} to ${recipientEmail} via ${STALWART_HOST}:${STALWART_SMTP_PORT} (secure: ${SMTP_SECURE})`);

  const transporter = nodemailer.createTransport({
    host: STALWART_HOST,
    port: STALWART_SMTP_PORT,
    secure: SMTP_SECURE,
    requireTLS: !SMTP_SECURE,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    auth: { user: sender, pass },
    tls: { rejectUnauthorized: false }
  });

  await transporter.verify();

  const info = await transporter.sendMail({
    from: inbox?.sender_name ? `"${inbox.sender_name}" <${sender}>` : sender,
    replyTo: sender,
    to: recipientEmail,
    subject,
    html,
    text,
    messageId: generatedMessageId,
    envelope: {
      from: sender,
      to: recipientEmail
    },
    headers: {
      'List-Unsubscribe': `<mailto:${sender}?subject=Unsubscribe>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
    }
  });

  const accepted = Array.isArray(info.accepted) ? info.accepted.map(String) : [];
  const rejected = Array.isArray(info.rejected) ? info.rejected.map(String) : [];
  if (rejected.length > 0 && accepted.length === 0) {
    throw new Error(`Mail server rejected recipient ${recipientEmail}: ${info.response || rejected.join(', ')}`);
  }

  const messageId = info.messageId || generatedMessageId;
  const threadId = messageId;
  const smtpResponse = info.response || '250 OK';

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

  return { success: true, messageId, smtpResponse, accepted, rejected };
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

      // Identify folders (INBOX, Sent, Spam/Junk)
      let inboxPath = 'INBOX';
      let sentPath = 'Sent';
      let spamPath: string | null = null;
      for (const m of mailboxes) {
        if (m.specialUse === '\\Inbox' || /^inbox$/i.test(m.name)) inboxPath = m.path || m.name;
        if (m.specialUse === '\\Sent' || /sent/i.test(m.name)) sentPath = m.path || m.name;
        if (m.specialUse === '\\Junk' || /(junk|spam|bulk)/i.test(m.name || m.path)) spamPath = m.path || m.name;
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

      // Fetch Spam / Junk
      if (spamPath) {
        try {
          const lock = await client.getMailboxLock(spamPath);
          try {
            const mailbox = client.mailbox;
            const total = mailbox && typeof mailbox === 'object' && 'exists' in mailbox ? Number((mailbox as any).exists) || 0 : 0;
            const start = Math.max(1, total - 49);
            if (total > 0) {
              for await (const msg of client.fetch(`${start}:*`, { envelope: true, source: true, uid: true, flags: true })) {
                if (!msg.source) continue;
                const parsed: any = await simpleParser(msg.source as any);
                const msgId = parsed.messageId || `spam-${msg.uid}-${email}`;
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
                  folder: 'spam',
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
          console.warn(`[IMAP Sync Spam Warning for ${email}]:`, err.message);
        }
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

// =========================================================================
// EMAIL WARMUP ENGINE (Rules, Ramp-Up, Peer SMTP, IMAP Spam Rescue, DNS)
// =========================================================================

const DEFAULT_WARMUP_RULES = [
  {
    rule_key: 'spam_rescue',
    name: 'Automatic Spam Rescue & Mark Important',
    description: 'Scans Spam/Junk IMAP folders on connected mailboxes, moves warmup emails back to Primary INBOX, and flags them as Read + Important to build positive ISP reputation.',
    trigger_event: 'on_spam_detected',
    condition_label: 'Warmup email lands in Spam or Junk folder',
    action_type: 'rescue_from_spam',
    threshold_value: 1,
    enabled: true,
    is_system: true
  },
  {
    rule_key: 'positive_auto_reply',
    name: 'Natural Peer Auto-Reply Threads',
    description: 'Automatically sends realistic threaded replies to incoming warmup conversations based on each inbox reply rate target to signal high engagement.',
    trigger_event: 'on_receive',
    condition_label: 'Incoming warmup message received in INBOX',
    action_type: 'auto_reply',
    threshold_value: 35,
    enabled: true,
    is_system: true
  },
  {
    rule_key: 'gradual_ramp',
    name: 'Gradual Daily Volume Ramp-Up',
    description: 'Increases daily warmup target automatically every 24 hours by the inbox ramp increment until it reaches the configured daily cap.',
    trigger_event: 'on_daily_schedule',
    condition_label: 'Every 24 hours when daily target < max limit',
    action_type: 'ramp_volume',
    threshold_value: 3,
    enabled: true,
    is_system: true
  },
  {
    rule_key: 'weekend_throttle',
    name: 'Weekend Human-Pattern Throttling',
    description: 'Reduces warmup sending volume by 50% on Saturdays and Sundays to mirror realistic business email activity.',
    trigger_event: 'on_weekend',
    condition_label: 'Day is Saturday or Sunday',
    action_type: 'throttle_volume',
    threshold_value: 50,
    enabled: true,
    is_system: true
  },
  {
    rule_key: 'bounce_circuit_breaker',
    name: 'SMTP Failure & Bounce Circuit-Breaker',
    description: 'Immediately pauses warmup on an inbox if consecutive SMTP/auth failures reach the threshold to protect domain sender score.',
    trigger_event: 'on_bounce_threshold',
    condition_label: 'Consecutive send failures >= 3',
    action_type: 'pause_inbox',
    threshold_value: 3,
    enabled: true,
    is_system: true
  },
  {
    rule_key: 'warmup_header_filter',
    name: 'Warmup Identifier & Inbox Organization',
    description: 'Tags every warmup email with X-Outreach-Warmup headers and a subtle reference code so you can filter warmup mail out of primary inbox views.',
    trigger_event: 'on_send',
    condition_label: 'All outgoing peer warmup emails',
    action_type: 'tag_and_organize',
    threshold_value: 1,
    enabled: true,
    is_system: true
  }
];

const DEFAULT_WARMUP_TEMPLATES = [
  {
    name: 'Project Sync Check-In',
    category: 'operations',
    subject_template: '{Quick sync|Brief update|Checking in} on {Q3|this week|upcoming} schedule',
    body_template: '{Hi|Hello|Hey},\n\n{Hope your week is going smoothly.|Hope everything is going well on your side.} Wanted to {quickly confirm|double-check} our timeline for the {upcoming deliverables|next review session}.\n\nLet me know if {Thursday afternoon|Friday morning} still works for a quick review.\n\n{Best regards|Thanks|Best},\nTeam',
    reply_template: '{Hi|Hello},\n\n{Thanks for reaching out!|Appreciate the note.} {Thursday afternoon|Friday morning} works well on my end — I will have the notes ready beforehand.\n\n{Best|Talk soon},\nTeam'
  },
  {
    name: 'Curriculum & Resource Follow-Up',
    category: 'academic',
    subject_template: '{Updated notes|Resource link|Draft summary} for {faculty|partner} review',
    body_template: '{Hi|Good morning|Hello},\n\nI just finished organizing the {updated reference notes|summary sheet} we discussed earlier. Everything looks aligned with the {current semester goals|department roadmap}.\n\nFeel free to reply if you want me to adjust any section before we circulate it.\n\n{Warm regards|Best},\nTeam',
    reply_template: '{Thanks|Appreciate it} — I reviewed the {notes|summary} and everything looks clear and ready to share. {Great work|Looks solid}!\n\n{Best regards|Cheers},\nTeam'
  },
  {
    name: 'Meeting Recap & Next Steps',
    category: 'general',
    subject_template: '{Quick recap|Follow-up notes|Next steps} from our {earlier|recent} conversation',
    body_template: '{Hi|Hey|Hello},\n\nGreat connecting earlier. Here are the two main action items I noted down:\n1. Finalize the onboarding checklist by {Wednesday|Thursday}.\n2. Share the revised schedule with the coordinator.\n\nLet me know if I missed anything.\n\n{Thanks|Best},\nTeam',
    reply_template: '{Hi|Thanks for sending this over!}\n\nThat covers everything we discussed. I will handle the {checklist review|schedule update} and circle back tomorrow.\n\n{Best|Thanks},\nTeam'
  }
];

function createDefaultWarmupConfig(email: string, id = 1) {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id,
    email,
    enabled: true,
    status: 'ramping',
    start_volume: 5,
    daily_limit: 40,
    daily_ramp_increment: 3,
    current_daily_target: 5,
    warmup_day: 1,
    sent_today: 0,
    received_today: 0,
    replied_today: 0,
    rescued_from_spam: 0,
    consecutive_failures: 0,
    reply_rate_pct: 35,
    open_rate_pct: 90,
    mark_important: true,
    move_from_spam: true,
    auto_archive_warmup: false,
    min_delay_minutes: 4,
    max_delay_minutes: 12,
    send_window_start: '08:00',
    send_window_end: '18:00',
    timezone: 'America/New_York',
    weekdays_only: false,
    warmup_tag: 'OSW',
    last_reset_date: today,
    last_run_at: null,
    updated_at: new Date().toISOString()
  };
}

function seedWarmupMemoryDefaults() {
  if (memoryWarmupRules.length === 0) {
    DEFAULT_WARMUP_RULES.forEach((r, idx) => {
      memoryWarmupRules.push({
        id: idx + 1,
        ...r,
        times_triggered: 0,
        last_triggered_at: null,
        created_at: new Date().toISOString()
      });
    });
  }
  if (memoryWarmupTemplates.length === 0) {
    DEFAULT_WARMUP_TEMPLATES.forEach((t, idx) => {
      memoryWarmupTemplates.push({
        id: idx + 1,
        ...t,
        is_active: true,
        created_at: new Date().toISOString()
      });
    });
  }
  memoryInboxes.forEach((inbox) => {
    if (!memoryWarmupConfigs.some((c) => c.email.toLowerCase() === inbox.email.toLowerCase())) {
      memoryWarmupConfigs.push(createDefaultWarmupConfig(inbox.email, memoryWarmupConfigs.length + 1));
    }
  });
}

async function seedWarmupDefaults(client: any) {
  const today = new Date().toISOString().slice(0, 10);
  for (const r of DEFAULT_WARMUP_RULES) {
    await client.query(
      `INSERT INTO warmup_rules (rule_key, name, description, trigger_event, condition_label, action_type, threshold_value, enabled, is_system)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (rule_key) DO NOTHING`,
      [r.rule_key, r.name, r.description, r.trigger_event, r.condition_label, r.action_type, r.threshold_value, r.enabled, r.is_system]
    );
  }
  const { rows: tplCount } = await client.query('SELECT COUNT(*)::int AS cnt FROM warmup_templates');
  if ((tplCount[0]?.cnt || 0) === 0) {
    for (const t of DEFAULT_WARMUP_TEMPLATES) {
      await client.query(
        `INSERT INTO warmup_templates (name, category, subject_template, body_template, reply_template, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)`,
        [t.name, t.category, t.subject_template, t.body_template, t.reply_template]
      );
    }
  }
  const { rows: inboxes } = await client.query('SELECT email FROM sending_inboxes');
  for (const ib of inboxes) {
    await client.query(
      `INSERT INTO warmup_configs (email, last_reset_date) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING`,
      [ib.email, today]
    );
  }
}

async function ensureWarmupConfigsForInboxes(): Promise<any[]> {
  const today = new Date().toISOString().slice(0, 10);
  if (dbConnected) {
    const { rows: inboxes } = await pool.query('SELECT id, sender_name, email, host, port, imap_host, imap_port, daily_limit, sent_today, warmup_active FROM sending_inboxes ORDER BY id ASC');
    for (const ib of inboxes) {
      await pool.query(
        `INSERT INTO warmup_configs (email, enabled, last_reset_date) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING`,
        [ib.email, ib.warmup_active !== false, today]
      );
    }
    const { rows: configs } = await pool.query('SELECT * FROM warmup_configs ORDER BY id ASC');
    // Daily rollover & gradual ramp-up calculation
    for (const cfg of configs) {
      if (cfg.last_reset_date && cfg.last_reset_date !== today) {
        const nextDay = (cfg.warmup_day || 1) + 1;
        const nextTarget = Math.min(cfg.daily_limit || 40, (cfg.current_daily_target || cfg.start_volume || 5) + (cfg.daily_ramp_increment || 3));
        await pool.query(
          `UPDATE warmup_configs SET sent_today = 0, received_today = 0, replied_today = 0, warmup_day = $1, current_daily_target = $2, last_reset_date = $3, updated_at = CURRENT_TIMESTAMP WHERE email = $4`,
          [nextDay, nextTarget, today, cfg.email]
        );
        cfg.sent_today = 0;
        cfg.received_today = 0;
        cfg.replied_today = 0;
        cfg.warmup_day = nextDay;
        cfg.current_daily_target = nextTarget;
        cfg.last_reset_date = today;
      }
    }
    return configs.map((cfg) => {
      const ib = inboxes.find((i) => i.email.toLowerCase() === cfg.email.toLowerCase());
      return {
        ...cfg,
        sender_name: ib?.sender_name || cfg.email.split('@')[0],
        host: ib?.host || STALWART_HOST,
        port: ib?.port || STALWART_SMTP_PORT,
        has_credentials: Boolean(getMailPassword(cfg.email)) || Boolean(ib)
      };
    });
  }

  seedWarmupMemoryDefaults();
  memoryInboxes.forEach((ib) => {
    if (!memoryWarmupConfigs.some((c) => c.email.toLowerCase() === ib.email.toLowerCase())) {
      memoryWarmupConfigs.push(createDefaultWarmupConfig(ib.email, memoryWarmupConfigs.length + 1));
    }
  });
  return memoryWarmupConfigs.map((cfg) => {
    const ib = memoryInboxes.find((i) => i.email.toLowerCase() === cfg.email.toLowerCase());
    return {
      ...cfg,
      sender_name: ib?.sender_name || cfg.email.split('@')[0],
      host: ib?.host || STALWART_HOST,
      port: ib?.port || STALWART_SMTP_PORT,
      has_credentials: Boolean(ib?.pass_encrypted || getMailPassword(cfg.email))
    };
  });
}

async function getWarmupRules(): Promise<any[]> {
  if (dbConnected) {
    const { rows } = await pool.query('SELECT * FROM warmup_rules ORDER BY is_system DESC, id ASC');
    return rows;
  }
  seedWarmupMemoryDefaults();
  return [...memoryWarmupRules];
}

async function getWarmupTemplates(): Promise<any[]> {
  if (dbConnected) {
    const { rows } = await pool.query('SELECT * FROM warmup_templates ORDER BY id ASC');
    return rows;
  }
  seedWarmupMemoryDefaults();
  return [...memoryWarmupTemplates];
}

async function getWarmupPeers(): Promise<any[]> {
  if (dbConnected) {
    const { rows } = await pool.query('SELECT * FROM warmup_seed_peers ORDER BY id DESC');
    return rows;
  }
  return [...memoryWarmupPeers];
}

async function getWarmupLogs(limit = 150): Promise<any[]> {
  if (dbConnected) {
    const { rows } = await pool.query('SELECT * FROM warmup_logs ORDER BY created_at DESC LIMIT $1', [limit]);
    return rows;
  }
  return memoryWarmupLogs.slice(0, limit);
}

async function recordWarmupLog(entry: {
  from_email: string;
  to_email: string;
  action_type: string;
  subject: string;
  status: 'success' | 'failed' | 'skipped';
  folder_placement?: string;
  message_id?: string | null;
  detail?: string;
}) {
  const nowIso = new Date().toISOString();
  if (dbConnected) {
    try {
      const { rows } = await pool.query(
        `INSERT INTO warmup_logs (from_email, to_email, action_type, subject, status, folder_placement, message_id, detail)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [
          entry.from_email,
          entry.to_email,
          entry.action_type,
          entry.subject,
          entry.status,
          entry.folder_placement || 'inbox',
          entry.message_id || null,
          entry.detail || ''
        ]
      );
      return rows[0];
    } catch (err: any) {
      console.warn('[Warmup Log Insert Warning]:', err.message);
    }
  }
  const log = {
    id: memoryWarmupLogs.length + 1,
    ...entry,
    folder_placement: entry.folder_placement || 'inbox',
    message_id: entry.message_id || null,
    detail: entry.detail || '',
    created_at: nowIso
  };
  memoryWarmupLogs.unshift(log);
  if (memoryWarmupLogs.length > 500) memoryWarmupLogs.length = 500;
  return log;
}

async function markRuleTriggered(ruleKeyOrId: string | number) {
  if (dbConnected) {
    try {
      if (typeof ruleKeyOrId === 'number') {
        await pool.query('UPDATE warmup_rules SET times_triggered = times_triggered + 1, last_triggered_at = CURRENT_TIMESTAMP WHERE id = $1', [ruleKeyOrId]);
      } else {
        await pool.query('UPDATE warmup_rules SET times_triggered = times_triggered + 1, last_triggered_at = CURRENT_TIMESTAMP WHERE rule_key = $1', [ruleKeyOrId]);
      }
      return;
    } catch {
      // ignore
    }
  }
  const rule = memoryWarmupRules.find((r) => (typeof ruleKeyOrId === 'number' ? r.id === ruleKeyOrId : r.rule_key === ruleKeyOrId));
  if (rule) {
    rule.times_triggered = (rule.times_triggered || 0) + 1;
    rule.last_triggered_at = new Date().toISOString();
  }
}

async function resolveInboxCredentials(email: string): Promise<{ email: string; senderName: string; pass: string; host: string; port: number; imapHost: string; imapPort: number }> {
  let inbox: any = null;
  if (dbConnected) {
    const { rows } = await pool.query('SELECT * FROM sending_inboxes WHERE LOWER(email) = LOWER($1)', [email]);
    inbox = rows[0] || null;
  } else {
    inbox = memoryInboxes.find((i) => i.email.toLowerCase() === email.toLowerCase()) || null;
  }

  let pass = inbox?.pass_encrypted ? decrypt(inbox.pass_encrypted) : '';
  if (!pass) pass = getMailPassword(email);

  return {
    email: inbox?.email || email,
    senderName: inbox?.sender_name || email.split('@')[0],
    pass,
    host: STALWART_HOST,
    port: STALWART_SMTP_PORT,
    imapHost: STALWART_HOST,
    imapPort: STALWART_IMAP_PORT
  };
}

async function sendWarmupSmtpEmail(params: {
  fromEmail: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  warmupTag: string;
  inReplyTo?: string;
}) {
  const creds = await resolveInboxCredentials(params.fromEmail);
  if (!creds.pass) {
    throw new Error(`Missing mailbox password for ${creds.email}. Set MAIL_PASS_* env variable or add credentials in Inboxes.`);
  }

  const refCode = `[${params.warmupTag || 'OSW'}-${Math.random().toString(36).slice(2, 6).toUpperCase()}]`;
  const finalSubject = params.inReplyTo
    ? (params.subject.startsWith('Re:') ? params.subject : `Re: ${params.subject}`)
    : `${params.subject} ${refCode}`;
  const html = formatBodyToHtml(params.bodyText);

  const transporter = nodemailer.createTransport({
    host: creds.host,
    port: creds.port,
    secure: SMTP_SECURE,
    requireTLS: !SMTP_SECURE,
    auth: { user: creds.email, pass: creds.pass },
    tls: { rejectUnauthorized: false }
  });

  await transporter.verify();

  const headers: Record<string, string> = {
    'X-Outreach-Warmup': 'true',
    'X-Warmup-Tag': params.warmupTag || 'OSW'
  };
  if (params.inReplyTo) {
    headers['In-Reply-To'] = params.inReplyTo;
    headers['References'] = params.inReplyTo;
  }

  const info = await transporter.sendMail({
    from: `"${creds.senderName}" <${creds.email}>`,
    to: params.toEmail,
    subject: finalSubject,
    text: params.bodyText,
    html,
    headers
  });

  const messageId = info.messageId || `<warmup.${Date.now()}.${Math.random().toString(36).slice(2)}@myclass.website>`;

  // Append to IMAP Sent folder (best effort)
  try {
    const mail = new MailComposer({
      from: `"${creds.senderName}" <${creds.email}>`,
      to: params.toEmail,
      subject: finalSubject,
      text: params.bodyText,
      html,
      messageId,
      headers
    });
    const rawMessage = await new Promise<Buffer>((resolve, reject) => {
      mail.compile().build((err, msg) => (err ? reject(err) : resolve(msg)));
    });
    const imap = new ImapFlow({
      host: creds.imapHost,
      port: creds.imapPort,
      secure: true,
      auth: { user: creds.email, pass: creds.pass },
      tls: { rejectUnauthorized: false },
      logger: false
    });
    await imap.connect();
    let sentFolder = 'Sent';
    try {
      const boxes = await imap.list();
      const found = boxes.find((m: any) => m.specialUse === '\\Sent' || /sent/i.test(m.name));
      if (found) sentFolder = found.path || found.name;
    } catch {
      // default Sent
    }
    await imap.append(sentFolder, rawMessage, ['\\Seen']);
    await imap.logout();
  } catch (imapErr: any) {
    console.warn(`[Warmup IMAP Append Warning for ${creds.email}]:`, imapErr.message);
  }

  return { messageId, subject: finalSubject };
}

async function scanAndRescueSpamForInbox(email: string, warmupTag: string, markImportant: boolean): Promise<{ rescued: number; scanned: number; error?: string }> {
  const creds = await resolveInboxCredentials(email);
  if (!creds.pass) {
    return { rescued: 0, scanned: 0, error: `Missing mailbox password for ${email}` };
  }

  const client = new ImapFlow({
    host: creds.imapHost,
    port: creds.imapPort,
    secure: true,
    auth: { user: creds.email, pass: creds.pass },
    tls: { rejectUnauthorized: false },
    logger: false
  });

  let rescued = 0;
  let scanned = 0;

  try {
    await client.connect();
    const mailboxes = await client.list();
    const spamFolder = mailboxes.find(
      (m: any) => m.specialUse === '\\Junk' || /(junk|spam|bulk)/i.test(m.name || m.path)
    );

    if (!spamFolder) {
      await client.logout();
      return { rescued: 0, scanned: 0 };
    }

    const folderPath = spamFolder.path || spamFolder.name;
    const lock = await client.getMailboxLock(folderPath);
    try {
      const total = client.mailbox && typeof client.mailbox === 'object' && 'exists' in client.mailbox ? Number((client.mailbox as any).exists) || 0 : 0;
      if (total > 0) {
        const start = Math.max(1, total - 29);
        const uidsToMove: number[] = [];
        for await (const msg of client.fetch(`${start}:*`, { envelope: true, uid: true, source: true })) {
          scanned++;
          const subj = msg.envelope?.subject || '';
          const rawStr = msg.source ? msg.source.toString('utf8', 0, 2048) : '';
          const isWarmup =
            rawStr.includes('X-Outreach-Warmup: true') ||
            (warmupTag && subj.includes(`[${warmupTag}-`));
          if (isWarmup && msg.uid) {
            uidsToMove.push(msg.uid);
          }
        }

        for (const uid of uidsToMove) {
          try {
            const flags = markImportant ? ['\\Seen', '\\Flagged'] : ['\\Seen'];
            await client.messageFlagsAdd(uid, flags, { uid: true });
            await client.messageMove(uid, 'INBOX', { uid: true });
            rescued++;
            await recordWarmupLog({
              from_email: email,
              to_email: email,
              action_type: 'spam_rescue',
              subject: `Moved UID ${uid} from ${folderPath} to Primary INBOX`,
              status: 'success',
              folder_placement: 'spam_rescued',
              detail: markImportant ? 'Marked as Read & Important' : 'Marked as Read'
            });
          } catch (moveErr: any) {
            await recordWarmupLog({
              from_email: email,
              to_email: email,
              action_type: 'spam_rescue',
              subject: `Failed to rescue UID ${uid}`,
              status: 'failed',
              folder_placement: 'spam',
              detail: moveErr.message
            });
          }
        }
      }
    } finally {
      lock.release();
    }

    await client.logout();
    if (rescued > 0) {
      await markRuleTriggered('spam_rescue');
      if (dbConnected) {
        await pool.query('UPDATE warmup_configs SET rescued_from_spam = rescued_from_spam + $1, updated_at = CURRENT_TIMESTAMP WHERE email = $2', [rescued, email]);
      } else {
        const cfg = memoryWarmupConfigs.find((c) => c.email.toLowerCase() === email.toLowerCase());
        if (cfg) cfg.rescued_from_spam = (cfg.rescued_from_spam || 0) + rescued;
      }
    }
    return { rescued, scanned };
  } catch (err: any) {
    try { await client.logout(); } catch {}
    return { rescued, scanned, error: err.message };
  }
}

async function auditDomainDns(rawDomain: string) {
  const domain = rawDomain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const started = Date.now();
  const result: {
    domain: string;
    checkedAt: string;
    latencyMs: number;
    score: number;
    mx: { status: 'pass' | 'fail'; records: string[]; recommendation: string };
    spf: { status: 'pass' | 'warn' | 'fail'; record: string | null; recommendation: string };
    dmarc: { status: 'pass' | 'warn' | 'fail'; record: string | null; recommendation: string };
    dkim: { status: 'pass' | 'warn'; selectorFound: string | null; record: string | null; selectorsChecked: string[]; recommendation: string };
  } = {
    domain,
    checkedAt: new Date().toISOString(),
    latencyMs: 0,
    score: 0,
    mx: { status: 'fail', records: [], recommendation: `Add an MX record pointing to ${STALWART_HOST}` },
    spf: { status: 'fail', record: null, recommendation: `Add a TXT record: v=spf1 mx a:${STALWART_HOST} ~all` },
    dmarc: { status: 'fail', record: null, recommendation: `Add a TXT record at _dmarc.${domain}: v=DMARC1; p=quarantine; rua=mailto:dmarc@${domain}` },
    dkim: { status: 'warn', selectorFound: null, record: null, selectorsChecked: ['default', 'mail', 'stalwart', 'dkim', 's1', 's2', 'k1', 'key1', 'rsa', 'ed25519', '2025', '2026', 'google', 'selector1'], recommendation: 'Publish your Stalwart DKIM public key TXT record at <selector>._domainkey.' + domain }
  };

  let score = 0;

  // 1. MX lookup
  try {
    const mxRecords = await dns.promises.resolveMx(domain);
    if (mxRecords && mxRecords.length > 0) {
      mxRecords.sort((a, b) => a.priority - b.priority);
      result.mx = {
        status: 'pass',
        records: mxRecords.map((m) => `${m.exchange} (priority ${m.priority})`),
        recommendation: 'MX records are properly published and accepting mail.'
      };
      score += 25;
    }
  } catch {
    // remains fail
  }

  // 2. SPF TXT lookup
  try {
    const txtRecords = await dns.promises.resolveTxt(domain);
    const flat = txtRecords.map((chunks) => chunks.join(''));
    const spf = flat.find((r) => /^v=spf1\b/i.test(r.trim()));
    if (spf) {
      const strict = /[-~]all\b/i.test(spf);
      result.spf = {
        status: strict ? 'pass' : 'warn',
        record: spf,
        recommendation: strict
          ? 'SPF policy is active with an enforcement qualifier (~all or -all).'
          : 'SPF found, but consider ending with ~all or -all instead of ?all/+all.'
      };
      score += strict ? 25 : 15;
    }
  } catch {
    // remains fail
  }

  // 3. DMARC TXT lookup
  try {
    const dmarcRecords = await dns.promises.resolveTxt(`_dmarc.${domain}`);
    const flat = dmarcRecords.map((chunks) => chunks.join(''));
    const dmarc = flat.find((r) => /^v=DMARC1\b/i.test(r.trim()));
    if (dmarc) {
      const enforcing = /p=(quarantine|reject)/i.test(dmarc);
      result.dmarc = {
        status: enforcing ? 'pass' : 'warn',
        record: dmarc,
        recommendation: enforcing
          ? 'DMARC policy is active and enforcing quarantine/reject.'
          : 'DMARC record exists (p=none monitor mode). Once warmup matures, move to p=quarantine.'
      };
      score += enforcing ? 25 : 18;
    }
  } catch {
    // remains fail
  }

  // 4. DKIM selector probing
  for (const sel of result.dkim.selectorsChecked) {
    try {
      const dkimTxt = await dns.promises.resolveTxt(`${sel}._domainkey.${domain}`);
      const flat = dkimTxt.map((chunks) => chunks.join(''));
      const found = flat.find((r) => /v=DKIM1|k=rsa|p=/i.test(r));
      if (found) {
        result.dkim = {
          ...result.dkim,
          status: 'pass',
          selectorFound: sel,
          record: found.length > 140 ? `${found.slice(0, 140)}...` : found,
          recommendation: `DKIM public key verified under selector "${sel}._domainkey.${domain}".`
        };
        score += 25;
        break;
      }
    } catch {
      // try next selector
    }
  }

  result.score = score;
  result.latencyMs = Date.now() - started;
  return result;
}

// Warmup Batch Runner
let isWarmupBatchRunning = false;

async function executeWarmupBatch(options: {
  inboxEmail?: string;
  count?: number;
  includeSpamRescue?: boolean;
  includeAutoReply?: boolean;
} = {}) {
  if (isWarmupBatchRunning) {
    return { success: false, error: 'A warmup batch is already running. Please wait a moment.' };
  }
  isWarmupBatchRunning = true;

  try {
    const configs = await ensureWarmupConfigsForInboxes();
    const rules = await getWarmupRules();
    const templates = (await getWarmupTemplates()).filter((t) => t.is_active !== false);
    const seedPeers = (await getWarmupPeers()).filter((p) => p.enabled !== false);

    const isRuleEnabled = (key: string) => {
      const r = rules.find((x) => x.rule_key === key);
      return r ? Boolean(r.enabled) : true;
    };
    const circuitRule = rules.find((x) => x.rule_key === 'bounce_circuit_breaker');
    const maxFailures = Math.max(1, Number(circuitRule?.threshold_value) || 3);

    const targetConfigs = options.inboxEmail
      ? configs.filter((c) => c.email.toLowerCase() === options.inboxEmail!.toLowerCase())
      : configs.filter((c) => c.enabled);

    if (targetConfigs.length === 0) {
      return {
        success: false,
        error: options.inboxEmail
          ? `Inbox ${options.inboxEmail} not found.`
          : 'No enabled warmup inboxes. Toggle at least one inbox ON first.'
      };
    }

    // Build peer pool (all connected mailboxes + external seed peers)
    const allPeerEmails = Array.from(
      new Set([
        ...configs.map((c) => c.email.toLowerCase()),
        ...seedPeers.map((p) => p.email.toLowerCase())
      ])
    );

    const dayOfWeek = new Date().getDay(); // 0=Sun, 6=Sat
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const weekendThrottleActive = isWeekend && isRuleEnabled('weekend_throttle');
    if (weekendThrottleActive) {
      await markRuleTriggered('weekend_throttle');
    }

    const sendsPerInbox = Math.max(1, Math.min(5, Number(options.count) || 1));
    const summary = {
      sent: 0,
      replied: 0,
      rescued: 0,
      failed: 0,
      skipped: 0,
      details: [] as any[]
    };

    for (const cfg of targetConfigs) {
      if (cfg.weekdays_only && isWeekend) {
        summary.skipped++;
        await recordWarmupLog({
          from_email: cfg.email,
          to_email: '-',
          action_type: 'rule_triggered',
          subject: 'Skipped — Weekdays Only schedule active',
          status: 'skipped',
          detail: 'Inbox configured for Monday–Friday sending only.'
        });
        summary.details.push({ email: cfg.email, status: 'skipped', reason: 'Weekdays-only schedule active' });
        continue;
      }

      const effectiveTarget = weekendThrottleActive
        ? Math.max(1, Math.floor((cfg.current_daily_target || 5) * 0.5))
        : (cfg.current_daily_target || 5);

      if ((cfg.sent_today || 0) >= effectiveTarget) {
        summary.skipped++;
        await recordWarmupLog({
          from_email: cfg.email,
          to_email: '-',
          action_type: 'rule_triggered',
          subject: `Daily target reached (${cfg.sent_today}/${effectiveTarget})`,
          status: 'skipped',
          detail: 'Gradual Ramp-Up rule prevented exceeding today’s safe sending limit.'
        });
        summary.details.push({ email: cfg.email, status: 'skipped', reason: `Daily target ${effectiveTarget} reached` });
        continue;
      }

      const eligibleRecipients = allPeerEmails.filter((e) => e !== cfg.email.toLowerCase());
      if (eligibleRecipients.length === 0) {
        summary.skipped++;
        summary.details.push({ email: cfg.email, status: 'skipped', reason: 'Add at least 2 mailboxes or an external seed peer to exchange warmup mail.' });
        continue;
      }

      for (let i = 0; i < sendsPerInbox; i++) {
        const recipient = eligibleRecipients[(cfg.sent_today + i) % eligibleRecipients.length];
        const tpl = templates[Math.floor(Math.random() * templates.length)] || DEFAULT_WARMUP_TEMPLATES[0];
        const parsedSubject = parseSpintax(tpl.subject_template);
        const parsedBody = parseSpintax(tpl.body_template);

        try {
          const sentRes = await sendWarmupSmtpEmail({
            fromEmail: cfg.email,
            toEmail: recipient,
            subject: parsedSubject,
            bodyText: parsedBody,
            warmupTag: cfg.warmup_tag || 'OSW'
          });

          summary.sent++;
          cfg.sent_today = (cfg.sent_today || 0) + 1;
          cfg.consecutive_failures = 0;

          if (isRuleEnabled('warmup_header_filter')) {
            await markRuleTriggered('warmup_header_filter');
          }

          if (dbConnected) {
            await pool.query(
              `UPDATE warmup_configs SET sent_today = sent_today + 1, consecutive_failures = 0, last_run_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE email = $1`,
              [cfg.email]
            );
            await pool.query(
              `UPDATE warmup_configs SET received_today = received_today + 1 WHERE LOWER(email) = LOWER($1)`,
              [recipient]
            );
          } else {
            const memCfg = memoryWarmupConfigs.find((c) => c.email.toLowerCase() === cfg.email.toLowerCase());
            if (memCfg) {
              memCfg.sent_today = (memCfg.sent_today || 0) + 1;
              memCfg.consecutive_failures = 0;
              memCfg.last_run_at = new Date().toISOString();
            }
            const recCfg = memoryWarmupConfigs.find((c) => c.email.toLowerCase() === recipient.toLowerCase());
            if (recCfg) recCfg.received_today = (recCfg.received_today || 0) + 1;
          }

          await recordWarmupLog({
            from_email: cfg.email,
            to_email: recipient,
            action_type: 'warmup_send',
            subject: sentRes.subject,
            status: 'success',
            folder_placement: 'sent',
            message_id: sentRes.messageId,
            detail: `Sent via ${STALWART_HOST}:${STALWART_SMTP_PORT} (Tag: ${cfg.warmup_tag || 'OSW'})`
          });

          summary.details.push({ from: cfg.email, to: recipient, action: 'warmup_send', status: 'success', messageId: sentRes.messageId });

          // Optional Positive Auto-Reply from recipient if recipient is also a connected mailbox
          const shouldReply =
            options.includeAutoReply !== false &&
            isRuleEnabled('positive_auto_reply') &&
            configs.some((c) => c.email.toLowerCase() === recipient.toLowerCase()) &&
            Math.random() * 100 <= (cfg.reply_rate_pct || 35);

          if (shouldReply) {
            try {
              const replyBody = parseSpintax(tpl.reply_template);
              const replyRes = await sendWarmupSmtpEmail({
                fromEmail: recipient,
                toEmail: cfg.email,
                subject: sentRes.subject,
                bodyText: replyBody,
                warmupTag: cfg.warmup_tag || 'OSW',
                inReplyTo: sentRes.messageId
              });
              summary.replied++;
              await markRuleTriggered('positive_auto_reply');

              if (dbConnected) {
                await pool.query('UPDATE warmup_configs SET replied_today = replied_today + 1 WHERE LOWER(email) = LOWER($1)', [recipient]);
              } else {
                const recCfg = memoryWarmupConfigs.find((c) => c.email.toLowerCase() === recipient.toLowerCase());
                if (recCfg) recCfg.replied_today = (recCfg.replied_today || 0) + 1;
              }

              await recordWarmupLog({
                from_email: recipient,
                to_email: cfg.email,
                action_type: 'warmup_reply',
                subject: replyRes.subject,
                status: 'success',
                folder_placement: 'inbox',
                message_id: replyRes.messageId,
                detail: `Auto-replied (target rate ${cfg.reply_rate_pct || 35}%)`
              });
              summary.details.push({ from: recipient, to: cfg.email, action: 'warmup_reply', status: 'success', messageId: replyRes.messageId });
            } catch (repErr: any) {
              await recordWarmupLog({
                from_email: recipient,
                to_email: cfg.email,
                action_type: 'warmup_reply',
                subject: `Re: ${sentRes.subject}`,
                status: 'failed',
                detail: repErr.message
              });
            }
          }
        } catch (sendErr: any) {
          summary.failed++;
          const nextFailures = (cfg.consecutive_failures || 0) + 1;
          cfg.consecutive_failures = nextFailures;

          await recordWarmupLog({
            from_email: cfg.email,
            to_email: recipient,
            action_type: 'error',
            subject: parsedSubject,
            status: 'failed',
            folder_placement: 'failed',
            detail: sendErr.message
          });

          summary.details.push({ from: cfg.email, to: recipient, action: 'warmup_send', status: 'failed', error: sendErr.message });

          // Bounce/Failure Circuit-Breaker Rule
          if (isRuleEnabled('bounce_circuit_breaker') && nextFailures >= maxFailures) {
            await markRuleTriggered('bounce_circuit_breaker');
            if (dbConnected) {
              await pool.query(
                `UPDATE warmup_configs SET enabled = FALSE, status = 'paused', consecutive_failures = $1, updated_at = CURRENT_TIMESTAMP WHERE email = $2`,
                [nextFailures, cfg.email]
              );
            } else {
              const memCfg = memoryWarmupConfigs.find((c) => c.email.toLowerCase() === cfg.email.toLowerCase());
              if (memCfg) {
                memCfg.enabled = false;
                memCfg.status = 'paused';
                memCfg.consecutive_failures = nextFailures;
              }
            }
            await recordWarmupLog({
              from_email: cfg.email,
              to_email: '-',
              action_type: 'rule_triggered',
              subject: `Circuit-breaker paused ${cfg.email}`,
              status: 'skipped',
              detail: `Auto-paused after ${nextFailures} consecutive SMTP failure(s) to protect sender reputation.`
            });
          } else if (dbConnected) {
            await pool.query('UPDATE warmup_configs SET consecutive_failures = $1 WHERE email = $2', [nextFailures, cfg.email]);
          } else {
            const memCfg = memoryWarmupConfigs.find((c) => c.email.toLowerCase() === cfg.email.toLowerCase());
            if (memCfg) memCfg.consecutive_failures = nextFailures;
          }
        }
      }

      // Optional Spam Rescue scan on this inbox
      if (options.includeSpamRescue !== false && cfg.move_from_spam && isRuleEnabled('spam_rescue')) {
        const rescueRes = await scanAndRescueSpamForInbox(cfg.email, cfg.warmup_tag || 'OSW', Boolean(cfg.mark_important));
        summary.rescued += rescueRes.rescued;
      }
    }

    return {
      success: summary.sent > 0 || summary.rescued > 0 || summary.failed === 0,
      ...summary,
      message:
        summary.failed > 0 && summary.sent === 0
          ? `Warmup batch failed (${summary.failed} error${summary.failed > 1 ? 's' : ''}). Check activity logs for SMTP credentials or server status.`
          : `Warmup batch finished: ${summary.sent} sent, ${summary.replied} auto-replied, ${summary.rescued} rescued from spam${summary.failed > 0 ? `, ${summary.failed} failed` : ''}.`
    };
  } finally {
    isWarmupBatchRunning = false;
  }
}

// Auto-Scheduler state for background warmup
const warmupSchedulerState: {
  running: boolean;
  intervalMinutes: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  timer: ReturnType<typeof setInterval> | null;
} = {
  running: false,
  intervalMinutes: 30,
  lastRunAt: null,
  nextRunAt: null,
  timer: null
};

function startWarmupScheduler(intervalMinutes = 30) {
  if (warmupSchedulerState.timer) {
    clearInterval(warmupSchedulerState.timer);
    warmupSchedulerState.timer = null;
  }
  const safeInterval = Math.max(5, Math.min(240, Number(intervalMinutes) || 30));
  warmupSchedulerState.running = true;
  warmupSchedulerState.intervalMinutes = safeInterval;
  warmupSchedulerState.nextRunAt = new Date(Date.now() + safeInterval * 60_000).toISOString();

  warmupSchedulerState.timer = setInterval(async () => {
    warmupSchedulerState.lastRunAt = new Date().toISOString();
    warmupSchedulerState.nextRunAt = new Date(Date.now() + safeInterval * 60_000).toISOString();
    try {
      await executeWarmupBatch({ count: 1, includeSpamRescue: true, includeAutoReply: true });
    } catch (err: any) {
      console.warn('[Warmup Scheduler Warning]:', err.message);
    }
  }, safeInterval * 60_000);
}

function stopWarmupScheduler() {
  if (warmupSchedulerState.timer) {
    clearInterval(warmupSchedulerState.timer);
    warmupSchedulerState.timer = null;
  }
  warmupSchedulerState.running = false;
  warmupSchedulerState.nextRunAt = null;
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
    const secFetchSite = String(req.headers['sec-fetch-site'] || '');
    const originHeader = String(req.headers.origin || '');
    const refererHeader = String(req.headers.referer || '');
    const hostHeader = String(req.headers.host || '');
    const isAllowedOrigin = (val: string) => {
      if (!val) return false;
      try {
        const parsed = new URL(val);
        if (hostHeader && parsed.host === hostHeader) return true;
        if (allowedOrigins.includes(parsed.origin)) return true;
        if (parsed.hostname.endsWith('.run.app') || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return true;
      } catch {
        return false;
      }
      return false;
    };
    if (secFetchSite === 'same-origin' || isAllowedOrigin(originHeader) || isAllowedOrigin(refererHeader)) {
      return next();
    }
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

  app.put('/api/accounts/:id/limit', requireApiKey, async (req, res) => {
    try {
      const idOrEmail = decodeURIComponent(req.params.id).trim();
      const nextLimit = Math.max(1, Math.min(50000, Number(req.body?.dailyLimit) || 50));
      if (!dbConnected) {
        const inbox = memoryInboxes.find(
          (i) => String(i.id) === idOrEmail || i.email.toLowerCase() === idOrEmail.toLowerCase()
        );
        if (!inbox) {
          return res.status(404).json({ success: false, error: 'Sending inbox not found.' });
        }
        inbox.daily_limit = nextLimit;
        return res.json({ success: true, id: inbox.id, email: inbox.email, dailyLimit: nextLimit });
      }
      const isNumeric = /^\d+$/.test(idOrEmail);
      const { rows } = isNumeric
        ? await pool.query('UPDATE sending_inboxes SET daily_limit = $1 WHERE id = $2 RETURNING id, email, daily_limit', [nextLimit, Number(idOrEmail)])
        : await pool.query('UPDATE sending_inboxes SET daily_limit = $1 WHERE LOWER(email) = LOWER($2) RETURNING id, email, daily_limit', [nextLimit, idOrEmail]);
      if (rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Sending inbox not found.' });
      }
      res.json({ success: true, id: rows[0].id, email: rows[0].email, dailyLimit: rows[0].daily_limit });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/accounts/bulk-limit', requireApiKey, async (req, res) => {
    try {
      const nextLimit = Math.max(1, Math.min(50000, Number(req.body?.dailyLimit) || 50));
      if (!dbConnected) {
        memoryInboxes.forEach((i) => { i.daily_limit = nextLimit; });
        return res.json({ success: true, dailyLimit: nextLimit, updatedCount: memoryInboxes.length });
      }
      const result = await pool.query('UPDATE sending_inboxes SET daily_limit = $1', [nextLimit]);
      res.json({ success: true, dailyLimit: nextLimit, updatedCount: result.rowCount || 0 });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/accounts/:id/reset-today', requireApiKey, async (req, res) => {
    try {
      const idOrEmail = decodeURIComponent(req.params.id).trim();
      if (!dbConnected) {
        const inbox = memoryInboxes.find(
          (i) => String(i.id) === idOrEmail || i.email.toLowerCase() === idOrEmail.toLowerCase()
        );
        if (inbox) inbox.sent_today = 0;
        return res.json({ success: true });
      }
      const isNumeric = /^\d+$/.test(idOrEmail);
      if (isNumeric) {
        await pool.query('UPDATE sending_inboxes SET sent_today = 0 WHERE id = $1', [Number(idOrEmail)]);
      } else {
        await pool.query('UPDATE sending_inboxes SET sent_today = 0 WHERE LOWER(email) = LOWER($1)', [idOrEmail]);
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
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
        let base = [...memoryUniboxMessages];
        if (account && account !== 'All Mailboxes') {
          base = base.filter((m) => m.account_email === account);
        }
        const counts = {
          inbox: base.filter((m) => m.folder === 'inbox').length,
          sent: base.filter((m) => m.folder === 'sent').length,
          spam: base.filter((m) => m.folder === 'spam').length,
          all: base.filter((m) => m.folder !== 'spam').length
        };

        let filtered = [...base];
        if (folder === 'all') {
          filtered = filtered.filter((m) => m.folder !== 'spam');
        } else if (folder && folder !== 'replies') {
          filtered = filtered.filter((m) => m.folder === folder);
        } else if (folder === 'replies') {
          filtered = filtered.filter((m) => m.folder === 'inbox' || (m.direction === 'inbound' && m.folder !== 'spam'));
        }
        filtered.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        return res.json({ messages: filtered.slice(0, 100), counts });
      }

      let countQuery = `
        SELECT
          COUNT(*) FILTER (WHERE folder = 'inbox')::int AS inbox,
          COUNT(*) FILTER (WHERE folder = 'sent')::int AS sent,
          COUNT(*) FILTER (WHERE folder = 'spam')::int AS spam,
          COUNT(*) FILTER (WHERE folder <> 'spam')::int AS all
        FROM unibox_messages
        WHERE 1=1
      `;
      const countParams: any[] = [];
      if (account && account !== 'All Mailboxes') {
        countQuery += ` AND account_email = $1`;
        countParams.push(account);
      }
      const { rows: countRows } = await pool.query(countQuery, countParams);
      const counts = countRows[0] || { inbox: 0, sent: 0, spam: 0, all: 0 };

      let query = 'SELECT * FROM unibox_messages WHERE 1=1';
      const params: any[] = [];
      let idx = 1;

      if (folder === 'all') {
        query += ` AND folder <> 'spam'`;
      } else if (folder && folder !== 'replies') {
        query += ` AND folder = $${idx++}`;
        params.push(folder);
      } else if (folder === 'replies') {
        query += ` AND (folder = 'inbox' OR (direction = 'inbound' AND folder <> 'spam'))`;
      }

      if (account && account !== 'All Mailboxes') {
        query += ` AND account_email = $${idx++}`;
        params.push(account);
      }

      query += ' ORDER BY date DESC LIMIT 100';
      const { rows } = await pool.query(query, params);
      res.json({ messages: rows, counts });
    } catch (err: any) {
      res.status(500).json({ error: err.message, messages: [], counts: { inbox: 0, sent: 0, spam: 0, all: 0 } });
    }
  });

  app.post('/api/unibox/move', async (req, res) => {
    try {
      const { id, messageId, accountEmail, targetFolder } = req.body || {};
      if (!targetFolder || !['inbox', 'spam'].includes(targetFolder)) {
        return res.status(400).json({ success: false, error: 'targetFolder must be "inbox" or "spam".' });
      }

      let msg: any = null;
      if (dbConnected) {
        const { rows } = id
          ? await pool.query('SELECT * FROM unibox_messages WHERE id = $1', [id])
          : await pool.query('SELECT * FROM unibox_messages WHERE message_id = $1', [messageId]);
        msg = rows[0] || null;
      } else {
        msg = memoryUniboxMessages.find((m) => (id ? String(m.id) === String(id) : m.message_id === messageId)) || null;
      }

      const acct = msg?.account_email || accountEmail;
      const msgId = msg?.message_id || messageId;
      const sourceFolderKey = msg?.folder || (targetFolder === 'inbox' ? 'spam' : 'inbox');

      // Best-effort real IMAP move on Stalwart
      let imapMoved = false;
      if (acct && msgId) {
        try {
          const creds = await resolveInboxCredentials(acct);
          if (creds.pass) {
            const client = new ImapFlow({
              host: creds.imapHost,
              port: creds.imapPort,
              secure: true,
              auth: { user: creds.email, pass: creds.pass },
              tls: { rejectUnauthorized: false },
              logger: false
            });
            await client.connect();
            const boxes = await client.list();
            const inboxBox = boxes.find((m: any) => m.specialUse === '\\Inbox' || /^inbox$/i.test(m.name));
            const spamBox = boxes.find((m: any) => m.specialUse === '\\Junk' || /(junk|spam|bulk)/i.test(m.name || m.path));
            const inboxPath = inboxBox?.path || inboxBox?.name || 'INBOX';
            const spamPath = spamBox?.path || spamBox?.name || 'Junk';

            const fromPath = sourceFolderKey === 'spam' ? spamPath : inboxPath;
            const toPath = targetFolder === 'spam' ? spamPath : inboxPath;

            const lock = await client.getMailboxLock(fromPath);
            try {
              const uids = await client.search({ header: { 'message-id': msgId } }, { uid: true });
              if (Array.isArray(uids) && uids.length > 0) {
                if (targetFolder === 'inbox') {
                  await client.messageFlagsAdd(uids, ['\\Seen'], { uid: true });
                }
                await client.messageMove(uids, toPath, { uid: true });
                imapMoved = true;
              }
            } finally {
              lock.release();
            }
            await client.logout();
          }
        } catch (imapErr: any) {
          console.warn('[Unibox IMAP Move Warning]:', imapErr.message);
        }
      }

      if (dbConnected) {
        if (id) {
          await pool.query('UPDATE unibox_messages SET folder = $1 WHERE id = $2', [targetFolder, id]);
        } else if (msgId) {
          await pool.query('UPDATE unibox_messages SET folder = $1 WHERE message_id = $2', [targetFolder, msgId]);
        }
      } else if (msg) {
        msg.folder = targetFolder;
      }

      res.json({
        success: true,
        targetFolder,
        imapMoved,
        message: targetFolder === 'inbox' ? 'Message moved to Primary Inbox.' : 'Message moved to Spam.'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to move message' });
    }
  });

  app.delete('/api/unibox/messages/:id', async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (dbConnected) {
        await pool.query('DELETE FROM unibox_messages WHERE id = $1', [id]);
      } else {
        const idx = memoryUniboxMessages.findIndex((m) => Number(m.id) === id);
        if (idx >= 0) memoryUniboxMessages.splice(idx, 1);
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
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

  // Live Campaign Delivery Troubleshooter & SMTP Handshake Diagnostics
  app.post('/api/campaigns/diagnostics', async (req, res) => {
    try {
      const requestedSenders: string[] = Array.isArray(req.body?.senderEmails) && req.body.senderEmails.length > 0
        ? req.body.senderEmails
        : getDefaultEnvAccounts().map((a) => a.email);

      const probePort = (host: string, port: number): Promise<{ open: boolean; latencyMs: number; error?: string }> =>
        new Promise((resolve) => {
          const started = Date.now();
          const sock = net.createConnection({ host, port, timeout: 4000 });
          let done = false;
          const finish = (open: boolean, error?: string) => {
            if (done) return;
            done = true;
            sock.destroy();
            resolve({ open, latencyMs: Date.now() - started, error });
          };
          sock.on('connect', () => finish(true));
          sock.on('timeout', () => finish(false, `Connection to ${host}:${port} timed out after 4s`));
          sock.on('error', (err) => finish(false, err.message));
        });

      const [smtpPortProbe, imapPortProbe] = await Promise.all([
        probePort(STALWART_HOST, STALWART_SMTP_PORT),
        probePort(STALWART_HOST, STALWART_IMAP_PORT)
      ]);

      const senderChecks = [];
      for (const email of requestedSenders) {
        const creds = await resolveInboxCredentials(email);
        if (!creds.pass) {
          senderChecks.push({
            email,
            hasPassword: false,
            smtpAuthOk: false,
            error: `Missing mailbox password for ${email}. Configure MAIL_PASS_* on server or add password in Email Accounts.`
          });
          continue;
        }
        try {
          const transporter = nodemailer.createTransport({
            host: STALWART_HOST,
            port: STALWART_SMTP_PORT,
            secure: SMTP_SECURE,
            requireTLS: !SMTP_SECURE,
            connectionTimeout: 8000,
            greetingTimeout: 8000,
            auth: { user: creds.email, pass: creds.pass },
            tls: { rejectUnauthorized: false }
          });
          await transporter.verify();
          senderChecks.push({
            email,
            hasPassword: true,
            smtpAuthOk: true,
            detail: `Authenticated via ${STALWART_HOST}:${STALWART_SMTP_PORT} (SSL/TLS)`
          });
        } catch (err: any) {
          senderChecks.push({
            email,
            hasPassword: true,
            smtpAuthOk: false,
            error: err.message || 'SMTP authentication failed'
          });
        }
      }

      const primaryDomain = (requestedSenders[0] || 'myclass.website').split('@')[1] || 'myclass.website';
      const dnsAudit = await auditDomainDns(primaryDomain);

      // IP, PTR (Reverse DNS), and DNSBL Blacklist Audit for Gmail/Outlook Deliverability
      let mailServerIp: string | null = null;
      let ptrRecords: string[] = [];
      let ptrMatchesHost = false;
      const blacklists: { list: string; listed: boolean }[] = [];

      try {
        const ipv4s = await dns.promises.resolve4(STALWART_HOST);
        mailServerIp = ipv4s[0] || null;
        if (mailServerIp) {
          try {
            ptrRecords = await dns.promises.reverse(mailServerIp);
            ptrMatchesHost = ptrRecords.some((p) => p.toLowerCase() === STALWART_HOST.toLowerCase());
          } catch {
            ptrRecords = [];
          }
          const revIp = mailServerIp.split('.').reverse().join('.');
          const rblZones = ['zen.spamhaus.org', 'bl.spamcop.net', 'b.barracudacentral.org', 'cbl.abuseat.org'];
          await Promise.all(
            rblZones.map(async (zone) => {
              try {
                await dns.promises.resolve4(`${revIp}.${zone}`);
                blacklists.push({ list: zone, listed: true });
              } catch {
                blacklists.push({ list: zone, listed: false });
              }
            })
          );
        }
      } catch {
        // ignore DNS lookup error
      }

      const listedOn = blacklists.filter((b) => b.listed).map((b) => b.list);

      const issues: string[] = [];
      if (!smtpPortProbe.open) {
        issues.push(`SMTP port ${STALWART_SMTP_PORT} on ${STALWART_HOST} is unreachable: ${smtpPortProbe.error}`);
      }
      senderChecks.forEach((sc) => {
        if (!sc.hasPassword) issues.push(sc.error || `Missing password for ${sc.email}`);
        else if (!sc.smtpAuthOk) issues.push(`SMTP login failed for ${sc.email}: ${sc.error}`);
      });
      if (mailServerIp && !ptrMatchesHost) {
        issues.push(`Reverse DNS (PTR) for ${mailServerIp} does not match ${STALWART_HOST} — Gmail and Outlook reject mail without matching PTR.`);
      }
      if (listedOn.length > 0) {
        issues.push(`Mail server IP ${mailServerIp} is listed on DNSBL(s): ${listedOn.join(', ')}.`);
      }
      if (dnsAudit.dkim.status !== 'pass') {
        issues.push(`DKIM TXT record is missing for ${primaryDomain} while DMARC is set to p=quarantine — Gmail & Outlook require DKIM signing to deliver into Primary Inbox.`);
      }
      if (dnsAudit.spf.status !== 'pass') {
        issues.push(`SPF record needs attention for ${primaryDomain}.`);
      }
      if (dnsAudit.dmarc.status !== 'pass') {
        issues.push(`DMARC record needs attention for ${primaryDomain}.`);
      }

      res.json({
        success: true,
        checkedAt: new Date().toISOString(),
        transport: {
          host: STALWART_HOST,
          ip: mailServerIp,
          ptrRecords,
          ptrMatchesHost,
          blacklists,
          smtpPort: STALWART_SMTP_PORT,
          secure: SMTP_SECURE,
          overriddenFrom587: smtpPortOverriddenFrom587,
          smtpPortProbe,
          imapPort: STALWART_IMAP_PORT,
          imapPortProbe,
          databaseMode: dbConnected ? 'PostgreSQL Connected' : 'In-Memory Fallback'
        },
        senderChecks,
        dnsAudit,
        issues
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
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

  // =========================================================================
  // EMAIL WARMUP REST APIs
  // =========================================================================

  app.get('/api/warmup/overview', async (_req, res) => {
    try {
      const [inboxes, rules, templates, peers, logs] = await Promise.all([
        ensureWarmupConfigsForInboxes(),
        getWarmupRules(),
        getWarmupTemplates(),
        getWarmupPeers(),
        getWarmupLogs(150)
      ]);

      // Build 14-day chart series from real warmup_logs
      const days: { date: string; label: string; sent: number; replied: number; rescued: number; failed: number; projectedTarget: number }[] = [];
      const totalDailyTarget = inboxes.filter((i) => i.enabled).reduce((acc, i) => acc + (Number(i.current_daily_target) || 5), 0);
      const totalDailyRamp = inboxes.filter((i) => i.enabled).reduce((acc, i) => acc + (Number(i.daily_ramp_increment) || 3), 0);
      const totalDailyCap = inboxes.filter((i) => i.enabled).reduce((acc, i) => acc + (Number(i.daily_limit) || 40), 0);

      for (let d = 13; d >= 0; d--) {
        const dt = new Date();
        dt.setDate(dt.getDate() - d);
        const isoDate = dt.toISOString().slice(0, 10);
        const label = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        const dayLogs = logs.filter((l) => String(l.created_at || '').slice(0, 10) === isoDate);
        const dayIndex = 13 - d;
        const projected = Math.min(totalDailyCap || 40, Math.max(0, totalDailyTarget + Math.max(0, dayIndex - 6) * totalDailyRamp));
        days.push({
          date: isoDate,
          label,
          sent: dayLogs.filter((l) => l.action_type === 'warmup_send' && l.status === 'success').length,
          replied: dayLogs.filter((l) => l.action_type === 'warmup_reply' && l.status === 'success').length,
          rescued: dayLogs.filter((l) => l.action_type === 'spam_rescue' && l.status === 'success').length,
          failed: dayLogs.filter((l) => l.status === 'failed').length,
          projectedTarget: projected
        });
      }

      const activeInboxes = inboxes.filter((i) => i.enabled).length;
      const totalSentToday = inboxes.reduce((sum, i) => sum + (Number(i.sent_today) || 0), 0);
      const totalRepliedToday = inboxes.reduce((sum, i) => sum + (Number(i.replied_today) || 0), 0);
      const totalRescued = inboxes.reduce((sum, i) => sum + (Number(i.rescued_from_spam) || 0), 0);
      const enabledRules = rules.filter((r) => r.enabled).length;

      res.json({
        success: true,
        summary: {
          activeInboxes,
          totalInboxes: inboxes.length,
          totalSentToday,
          totalDailyTarget,
          totalRepliedToday,
          totalRescued,
          enabledRules,
          totalRules: rules.length,
          smtpHost: STALWART_HOST,
          smtpPort: STALWART_SMTP_PORT,
          imapPort: STALWART_IMAP_PORT
        },
        scheduler: {
          running: warmupSchedulerState.running,
          intervalMinutes: warmupSchedulerState.intervalMinutes,
          lastRunAt: warmupSchedulerState.lastRunAt,
          nextRunAt: warmupSchedulerState.nextRunAt
        },
        inboxes,
        rules,
        templates,
        peers,
        logs,
        dailySeries: days
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/warmup/inboxes/:email', async (req, res) => {
    try {
      const targetEmail = decodeURIComponent(req.params.email).trim().toLowerCase();
      await ensureWarmupConfigsForInboxes();
      const body = req.body || {};

      const enabled = body.enabled !== undefined ? Boolean(body.enabled) : undefined;
      const startVolume = body.start_volume !== undefined ? Math.max(1, Math.min(5000, Number(body.start_volume))) : undefined;
      const dailyLimit = body.daily_limit !== undefined ? Math.max(1, Math.min(10000, Number(body.daily_limit))) : undefined;
      const rampInc = body.daily_ramp_increment !== undefined ? Math.max(0, Math.min(1000, Number(body.daily_ramp_increment))) : undefined;
      const currentTarget = body.current_daily_target !== undefined ? Math.max(1, Math.min(10000, Number(body.current_daily_target))) : undefined;
      const replyRate = body.reply_rate_pct !== undefined ? Math.max(0, Math.min(100, Number(body.reply_rate_pct))) : undefined;
      const openRate = body.open_rate_pct !== undefined ? Math.max(0, Math.min(100, Number(body.open_rate_pct))) : undefined;
      const markImportant = body.mark_important !== undefined ? Boolean(body.mark_important) : undefined;
      const moveFromSpam = body.move_from_spam !== undefined ? Boolean(body.move_from_spam) : undefined;
      const autoArchive = body.auto_archive_warmup !== undefined ? Boolean(body.auto_archive_warmup) : undefined;
      const minDelay = body.min_delay_minutes !== undefined ? Math.max(1, Math.min(120, Number(body.min_delay_minutes))) : undefined;
      const maxDelay = body.max_delay_minutes !== undefined ? Math.max(1, Math.min(240, Number(body.max_delay_minutes))) : undefined;
      const sendWindowStart = typeof body.send_window_start === 'string' ? body.send_window_start.slice(0, 10) : undefined;
      const sendWindowEnd = typeof body.send_window_end === 'string' ? body.send_window_end.slice(0, 10) : undefined;
      const timezone = typeof body.timezone === 'string' ? body.timezone.slice(0, 64) : undefined;
      const weekdaysOnly = body.weekdays_only !== undefined ? Boolean(body.weekdays_only) : undefined;
      const warmupTag = typeof body.warmup_tag === 'string' ? body.warmup_tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20) || 'OSW' : undefined;
      const resetFailures = body.reset_failures === true;

      if (dbConnected) {
        const { rows: existingRows } = await pool.query('SELECT * FROM warmup_configs WHERE LOWER(email) = LOWER($1)', [targetEmail]);
        if (existingRows.length === 0) {
          return res.status(404).json({ success: false, error: 'Warmup inbox config not found.' });
        }
        const cur = existingRows[0];
        const nextEnabled = enabled !== undefined ? enabled : cur.enabled;
        const nextStatus = nextEnabled ? (cur.sent_today > 0 ? 'active' : 'ramping') : 'paused';
        const { rows: updated } = await pool.query(
          `UPDATE warmup_configs SET
            enabled = $1,
            status = $2,
            start_volume = $3,
            daily_limit = $4,
            daily_ramp_increment = $5,
            current_daily_target = $6,
            reply_rate_pct = $7,
            open_rate_pct = $8,
            mark_important = $9,
            move_from_spam = $10,
            auto_archive_warmup = $11,
            min_delay_minutes = $12,
            max_delay_minutes = $13,
            send_window_start = $14,
            send_window_end = $15,
            timezone = $16,
            weekdays_only = $17,
            warmup_tag = $18,
            consecutive_failures = $19,
            updated_at = CURRENT_TIMESTAMP
           WHERE LOWER(email) = LOWER($20)
           RETURNING *`,
          [
            nextEnabled,
            nextStatus,
            startVolume ?? cur.start_volume,
            dailyLimit ?? cur.daily_limit,
            rampInc ?? cur.daily_ramp_increment,
            currentTarget ?? cur.current_daily_target,
            replyRate ?? cur.reply_rate_pct,
            openRate ?? cur.open_rate_pct,
            markImportant ?? cur.mark_important,
            moveFromSpam ?? cur.move_from_spam,
            autoArchive ?? cur.auto_archive_warmup,
            minDelay ?? cur.min_delay_minutes,
            maxDelay ?? cur.max_delay_minutes,
            sendWindowStart ?? cur.send_window_start,
            sendWindowEnd ?? cur.send_window_end,
            timezone ?? cur.timezone,
            weekdaysOnly ?? cur.weekdays_only,
            warmupTag ?? cur.warmup_tag,
            resetFailures ? 0 : cur.consecutive_failures,
            targetEmail
          ]
        );
        await pool.query('UPDATE sending_inboxes SET warmup_active = $1 WHERE LOWER(email) = LOWER($2)', [nextEnabled, targetEmail]);
        return res.json({ success: true, config: updated[0] });
      }

      const cfg = memoryWarmupConfigs.find((c) => c.email.toLowerCase() === targetEmail);
      if (!cfg) {
        return res.status(404).json({ success: false, error: 'Warmup inbox config not found.' });
      }
      if (enabled !== undefined) {
        cfg.enabled = enabled;
        cfg.status = enabled ? 'ramping' : 'paused';
      }
      if (startVolume !== undefined) cfg.start_volume = startVolume;
      if (dailyLimit !== undefined) cfg.daily_limit = dailyLimit;
      if (rampInc !== undefined) cfg.daily_ramp_increment = rampInc;
      if (currentTarget !== undefined) cfg.current_daily_target = currentTarget;
      if (replyRate !== undefined) cfg.reply_rate_pct = replyRate;
      if (openRate !== undefined) cfg.open_rate_pct = openRate;
      if (markImportant !== undefined) cfg.mark_important = markImportant;
      if (moveFromSpam !== undefined) cfg.move_from_spam = moveFromSpam;
      if (autoArchive !== undefined) cfg.auto_archive_warmup = autoArchive;
      if (minDelay !== undefined) cfg.min_delay_minutes = minDelay;
      if (maxDelay !== undefined) cfg.max_delay_minutes = maxDelay;
      if (sendWindowStart !== undefined) cfg.send_window_start = sendWindowStart;
      if (sendWindowEnd !== undefined) cfg.send_window_end = sendWindowEnd;
      if (timezone !== undefined) cfg.timezone = timezone;
      if (weekdaysOnly !== undefined) cfg.weekdays_only = weekdaysOnly;
      if (warmupTag !== undefined) cfg.warmup_tag = warmupTag;
      if (resetFailures) cfg.consecutive_failures = 0;
      cfg.updated_at = new Date().toISOString();

      const memIb = memoryInboxes.find((i) => i.email.toLowerCase() === targetEmail);
      if (memIb && enabled !== undefined) memIb.warmup_active = enabled;

      res.json({ success: true, config: cfg });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/inboxes/bulk-toggle', async (req, res) => {
    try {
      const enabled = Boolean(req.body?.enabled);
      await ensureWarmupConfigsForInboxes();
      if (dbConnected) {
        await pool.query('UPDATE warmup_configs SET enabled = $1, status = $2, updated_at = CURRENT_TIMESTAMP', [enabled, enabled ? 'ramping' : 'paused']);
        await pool.query('UPDATE sending_inboxes SET warmup_active = $1', [enabled]);
      } else {
        memoryWarmupConfigs.forEach((c) => {
          c.enabled = enabled;
          c.status = enabled ? 'ramping' : 'paused';
        });
        memoryInboxes.forEach((i) => { i.warmup_active = enabled; });
      }
      res.json({ success: true, enabled });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/run-batch', async (req, res) => {
    try {
      const { inboxEmail, count, includeSpamRescue, includeAutoReply } = req.body || {};
      const result = await executeWarmupBatch({
        inboxEmail,
        count,
        includeSpamRescue,
        includeAutoReply
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/spam-rescue', async (req, res) => {
    try {
      const { inboxEmail } = req.body || {};
      const configs = await ensureWarmupConfigsForInboxes();
      const targets = inboxEmail
        ? configs.filter((c) => c.email.toLowerCase() === String(inboxEmail).toLowerCase())
        : configs.filter((c) => c.enabled && c.move_from_spam);

      const results: any[] = [];
      let totalRescued = 0;
      let totalScanned = 0;

      for (const cfg of targets) {
        const r = await scanAndRescueSpamForInbox(cfg.email, cfg.warmup_tag || 'OSW', Boolean(cfg.mark_important));
        totalRescued += r.rescued;
        totalScanned += r.scanned;
        results.push({ email: cfg.email, ...r });
      }

      const errors = results.filter((r) => r.error);
      res.json({
        success: errors.length === 0 || totalRescued > 0,
        totalScanned,
        totalRescued,
        results,
        message:
          errors.length > 0 && totalScanned === 0
            ? `Spam scan could not connect to ${errors.length} inbox(es): ${errors[0].error}`
            : `Scanned ${totalScanned} message(s) across ${targets.length} inbox(es); rescued ${totalRescued} warmup email(s) to Primary INBOX.`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/scheduler', (req, res) => {
    const { action, intervalMinutes } = req.body || {};
    if (action === 'start') {
      startWarmupScheduler(Number(intervalMinutes) || 30);
    } else {
      stopWarmupScheduler();
    }
    res.json({
      success: true,
      scheduler: {
        running: warmupSchedulerState.running,
        intervalMinutes: warmupSchedulerState.intervalMinutes,
        lastRunAt: warmupSchedulerState.lastRunAt,
        nextRunAt: warmupSchedulerState.nextRunAt
      }
    });
  });

  // Warmup Rules CRUD
  app.get('/api/warmup/rules', async (_req, res) => {
    try {
      const rules = await getWarmupRules();
      res.json({ success: true, rules });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/rules', async (req, res) => {
    try {
      const { name, description, trigger_event, condition_label, action_type, threshold_value, enabled } = req.body || {};
      if (!name || !trigger_event || !action_type) {
        return res.status(400).json({ success: false, error: 'Rule name, trigger, and action are required.' });
      }
      const ruleKey = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      if (dbConnected) {
        const { rows } = await pool.query(
          `INSERT INTO warmup_rules (rule_key, name, description, trigger_event, condition_label, action_type, threshold_value, enabled, is_system)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE) RETURNING *`,
          [
            ruleKey,
            String(name).trim().slice(0, 255),
            String(description || 'Custom deliverability automation rule').trim(),
            String(trigger_event).trim(),
            String(condition_label || 'Custom trigger condition').trim(),
            String(action_type).trim(),
            Number(threshold_value) || 0,
            enabled !== false
          ]
        );
        return res.json({ success: true, rule: rows[0] });
      }
      const rule = {
        id: memoryWarmupRules.length + 1,
        rule_key: ruleKey,
        name: String(name).trim(),
        description: String(description || 'Custom deliverability automation rule').trim(),
        trigger_event: String(trigger_event).trim(),
        condition_label: String(condition_label || 'Custom trigger condition').trim(),
        action_type: String(action_type).trim(),
        threshold_value: Number(threshold_value) || 0,
        enabled: enabled !== false,
        is_system: false,
        times_triggered: 0,
        last_triggered_at: null,
        created_at: new Date().toISOString()
      };
      memoryWarmupRules.push(rule);
      res.json({ success: true, rule });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/warmup/rules/:id', async (req, res) => {
    try {
      const id = Number(req.params.id);
      const { enabled, threshold_value, name, description, condition_label, action_type } = req.body || {};
      if (dbConnected) {
        const { rows: curRows } = await pool.query('SELECT * FROM warmup_rules WHERE id = $1', [id]);
        if (curRows.length === 0) return res.status(404).json({ success: false, error: 'Rule not found.' });
        const cur = curRows[0];
        const { rows } = await pool.query(
          `UPDATE warmup_rules SET enabled = $1, threshold_value = $2, name = $3, description = $4, condition_label = $5, action_type = $6 WHERE id = $7 RETURNING *`,
          [
            enabled !== undefined ? Boolean(enabled) : cur.enabled,
            threshold_value !== undefined ? Number(threshold_value) : cur.threshold_value,
            name !== undefined ? String(name).trim() : cur.name,
            description !== undefined ? String(description).trim() : cur.description,
            condition_label !== undefined ? String(condition_label).trim() : cur.condition_label,
            action_type !== undefined ? String(action_type).trim() : cur.action_type,
            id
          ]
        );
        return res.json({ success: true, rule: rows[0] });
      }
      const rule = memoryWarmupRules.find((r) => r.id === id);
      if (!rule) return res.status(404).json({ success: false, error: 'Rule not found.' });
      if (enabled !== undefined) rule.enabled = Boolean(enabled);
      if (threshold_value !== undefined) rule.threshold_value = Number(threshold_value);
      if (name !== undefined) rule.name = String(name).trim();
      if (description !== undefined) rule.description = String(description).trim();
      if (condition_label !== undefined) rule.condition_label = String(condition_label).trim();
      if (action_type !== undefined) rule.action_type = String(action_type).trim();
      res.json({ success: true, rule });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/warmup/rules/:id', async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (dbConnected) {
        await pool.query('DELETE FROM warmup_rules WHERE id = $1 AND is_system = FALSE', [id]);
        return res.json({ success: true });
      }
      const idx = memoryWarmupRules.findIndex((r) => r.id === id && !r.is_system);
      if (idx >= 0) memoryWarmupRules.splice(idx, 1);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Warmup Templates CRUD
  app.get('/api/warmup/templates', async (_req, res) => {
    try {
      const templates = await getWarmupTemplates();
      res.json({ success: true, templates });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/templates', async (req, res) => {
    try {
      const { name, category, subject_template, body_template, reply_template } = req.body || {};
      if (!name || !subject_template || !body_template) {
        return res.status(400).json({ success: false, error: 'Template name, subject, and body are required.' });
      }
      const safeReply = reply_template || '{Thanks for the update!|Got it, appreciate the note.} Sounds good on my end.\n\n{Best|Thanks},\nTeam';
      if (dbConnected) {
        const { rows } = await pool.query(
          `INSERT INTO warmup_templates (name, category, subject_template, body_template, reply_template, is_active)
           VALUES ($1, $2, $3, $4, $5, TRUE) RETURNING *`,
          [String(name).trim(), String(category || 'general').trim(), String(subject_template).trim(), String(body_template).trim(), String(safeReply).trim()]
        );
        return res.json({ success: true, template: rows[0] });
      }
      const tpl = {
        id: memoryWarmupTemplates.length + 1,
        name: String(name).trim(),
        category: String(category || 'general').trim(),
        subject_template: String(subject_template).trim(),
        body_template: String(body_template).trim(),
        reply_template: String(safeReply).trim(),
        is_active: true,
        created_at: new Date().toISOString()
      };
      memoryWarmupTemplates.push(tpl);
      res.json({ success: true, template: tpl });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/warmup/templates/:id', async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (dbConnected) {
        await pool.query('DELETE FROM warmup_templates WHERE id = $1', [id]);
        return res.json({ success: true });
      }
      const idx = memoryWarmupTemplates.findIndex((t) => t.id === id);
      if (idx >= 0) memoryWarmupTemplates.splice(idx, 1);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Warmup External Seed Peers CRUD
  app.get('/api/warmup/peers', async (_req, res) => {
    try {
      const peers = await getWarmupPeers();
      res.json({ success: true, peers });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/peers', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ success: false, error: 'Enter a valid peer email address.' });
      }
      const domain = email.split('@')[1] || '';
      const inferredProvider =
        req.body?.provider ||
        (/gmail|googlemail/i.test(domain) ? 'Gmail' : /outlook|hotmail|live|office365/i.test(domain) ? 'Outlook' : /yahoo/i.test(domain) ? 'Yahoo' : 'Custom SMTP');
      const label = String(req.body?.label || email.split('@')[0]).trim();

      if (dbConnected) {
        const { rows } = await pool.query(
          `INSERT INTO warmup_seed_peers (email, provider, label, enabled)
           VALUES ($1, $2, $3, TRUE)
           ON CONFLICT (email) DO UPDATE SET provider = EXCLUDED.provider, label = EXCLUDED.label, enabled = TRUE
           RETURNING *`,
          [email, inferredProvider, label]
        );
        return res.json({ success: true, peer: rows[0] });
      }
      const existing = memoryWarmupPeers.find((p) => p.email === email);
      if (existing) {
        existing.provider = inferredProvider;
        existing.label = label;
        existing.enabled = true;
        return res.json({ success: true, peer: existing });
      }
      const peer = {
        id: memoryWarmupPeers.length + 1,
        email,
        provider: inferredProvider,
        label,
        enabled: true,
        created_at: new Date().toISOString()
      };
      memoryWarmupPeers.unshift(peer);
      res.json({ success: true, peer });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/warmup/peers/:id', async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (dbConnected) {
        await pool.query('DELETE FROM warmup_seed_peers WHERE id = $1', [id]);
        return res.json({ success: true });
      }
      const idx = memoryWarmupPeers.findIndex((p) => p.id === id);
      if (idx >= 0) memoryWarmupPeers.splice(idx, 1);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Live DNS Deliverability Audit (MX / SPF / DMARC / DKIM)
  app.post('/api/warmup/dns-check', async (req, res) => {
    try {
      const raw = String(req.body?.domain || '').trim();
      const domain = raw.includes('@') ? raw.split('@')[1] : raw;
      if (!domain || !domain.includes('.')) {
        return res.status(400).json({ success: false, error: 'Provide a valid domain (e.g. myclass.website).' });
      }
      const audit = await auditDomainDns(domain);
      res.json({ success: true, audit });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/warmup/logs', async (_req, res) => {
    try {
      if (dbConnected) {
        await pool.query('DELETE FROM warmup_logs');
      }
      memoryWarmupLogs.length = 0;
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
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
