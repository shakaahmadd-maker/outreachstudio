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
import tls from 'tls';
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
const memoryDeletedUniboxKeys = new Set<string>();
const memoryDeletedUniboxFingerprints = new Set<string>();
const UNIBOX_TRASH_RETENTION_DAYS = Math.max(1, Math.min(365, Number(process.env.UNIBOX_TRASH_RETENTION_DAYS) || 30));
const memoryLeads: any[] = [];
const memoryWarmupConfigs: any[] = [];
const memoryWarmupRules: any[] = [];
const memoryWarmupLogs: any[] = [];
const memoryWarmupTemplates: any[] = [];
const memoryWarmupPeers: any[] = [];
const memoryWarmupDispatches: any[] = [];
const memoryPlacementTests: any[] = [];
const memoryWarmupBatches: any[] = [];
const memoryPipelineSettings = {
  id: 1,
  batch_size: 50,
  min_warmup_days: 7,
  min_gmail_inbox_pct: 90,
  max_gmail_spam_pct: 0,
  min_gmail_checks: 5,
  min_batch_pass_pct: 90,
  auto_advance_next_batch: true,
  keep_warm_daily_target: 5,
  folder_name_prefix: 'Warmed Batch',
  updated_at: new Date().toISOString()
};
const recentDomainSendTimestamps = new Map<string, number[]>();
const memoryAliases: any[] = [];
const memoryUniboxFolders: Array<{ id: number; slug: string; name: string; color: string; created_at: string }> = [];
const memoryInboxFolders: Array<{ id: number; name: string; color: string; description: string; created_at: string }> = [];
const memoryCampaigns: any[] = [];

const rawStalwartHost = (process.env.STALWART_HOST || '').trim();
const isDisallowedInternalHost = !rawStalwartHost || /^(stalwart-mail|localhost|127\.0\.0\.1)$/i.test(rawStalwartHost);
const STALWART_HOST = isDisallowedInternalHost ? 'mail.myclass.website' : rawStalwartHost;
const rawSmtpPort = Number(process.env.STALWART_SMTP_PORT);
const smtpPortOverriddenFrom465 = rawSmtpPort === 465;
const STALWART_SMTP_PORT = rawSmtpPort && rawSmtpPort !== 465 ? rawSmtpPort : 587;
const STALWART_IMAP_PORT = Number(process.env.STALWART_IMAP_PORT) || 993;

// Port 587 uses STARTTLS (SSL/TLS immediately: Off -> secure: false, requireTLS: true)
const SMTP_SECURE = STALWART_SMTP_PORT === 465;

if (smtpPortOverriddenFrom465) {
  console.warn('[Startup] Ignored legacy STALWART_SMTP_PORT=465 and enforced port 587 (STARTTLS, secure: false) for delivery.');
}
console.log(`[Startup] SMTP Transport Configured -> Host: ${STALWART_HOST}, Port: ${STALWART_SMTP_PORT}, Secure: ${SMTP_SECURE}, Security: ${SMTP_SECURE ? 'SSL/TLS' : 'STARTTLS'}`);

// Helper to get mailbox password from real env vars only (never send dummy passwords to Stalwart)
const getMailPassword = (email: string): string => {
  const lower = email.toLowerCase();
  const fallback = process.env.MAIL_PASS_DEFAULT || process.env.SMTP_PASSWORD || '';
  if (lower.includes('edward')) return process.env.MAIL_PASS_EDWARD || process.env.MAIL_USER_EDWARD_PASS || fallback;
  if (lower.includes('sara')) return process.env.MAIL_PASS_SARA || process.env.MAIL_USER_SARA_PASS || fallback;
  if (lower.includes('daniel')) return process.env.MAIL_PASS_DANIEL || process.env.MAIL_USER_DANIEL_PASS || fallback;
  return fallback;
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
  rotationIndex: number;
  isProcessing?: boolean;
  lastPauseLogKey?: string;
  exhaustedSendersNotified?: Record<string, string>;
}

interface InboxQuotaStatus {
  email: string;
  dailyLimit: number;
  sentToday: number;
  remaining: number;
  foundInStore: boolean;
}

const campaignRuns = new Map<string, CampaignRunState>();
const memoryCampaignSends: Array<{
  campaign_id: string;
  lead_email: string;
  sender_email: string;
  subject: string;
  status: string;
  message_id?: string;
  smtp_response?: string;
  error_message?: string;
  created_at: string;
}> = [];

interface CampaignUndeliveredEntry {
  id: string;
  leadEmail: string;
  leadName: string;
  senderEmail: string;
  detectedAt: string;
  sourceFolder: 'spam' | 'inbox' | 'smtp';
  bounceType: 'hard' | 'soft';
  category: string;
  smtpCode?: string;
  reason: string;
  bounceSubject: string;
  uniboxMessageId?: string;
}

function getUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function parsePositiveInt(val: any): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.max(1, Math.min(50000, Math.floor(n)));
}

function extractCampaignDailyLimit(camp: any, parsedData?: Record<string, any>): number | null {
  // Prefer the explicit settings.dailyLimit edited in Campaign Settings over legacy top-level columns
  return (
    parsePositiveInt(camp?.settings?.dailyLimit) ??
    parsePositiveInt(parsedData?.settings?.dailyLimit) ??
    parsePositiveInt(camp?.dailyLimit) ??
    parsePositiveInt(camp?.daily_limit) ??
    parsePositiveInt(parsedData?.dailyLimit) ??
    parsePositiveInt(parsedData?.daily_limit) ??
    null
  );
}

function clearCampaignPauseCaches(campaignId?: string) {
  if (campaignId) {
    const run = campaignRuns.get(campaignId);
    if (run) {
      run.lastPauseLogKey = undefined;
      run.exhaustedSendersNotified = {};
    }
    return;
  }
  for (const run of campaignRuns.values()) {
    run.lastPauseLogKey = undefined;
    run.exhaustedSendersNotified = {};
  }
}

async function resetStaleInboxDailyCounters(todayUtc: string = getUtcDateKey()): Promise<void> {
  if (!dbConnected) {
    for (const inbox of memoryInboxes) {
      if (!inbox.last_reset_date || String(inbox.last_reset_date).trim() !== todayUtc) {
        inbox.sent_today = 0;
        inbox.last_reset_date = todayUtc;
      }
    }
    return;
  }
  try {
    await pool.query(
      `UPDATE sending_inboxes
       SET sent_today = 0, last_reset_date = $1
       WHERE last_reset_date IS NULL OR TRIM(last_reset_date) <> $1`,
      [todayUtc]
    );
  } catch (err: any) {
    console.warn('[Quota] Failed to reset stale inbox daily counters:', err?.message);
  }
}

async function loadFreshInboxQuotas(
  senderEmails: string[],
  todayUtc: string = getUtcDateKey()
): Promise<{
  quotas: InboxQuotaStatus[];
  totalCombinedCapacity: number;
  totalSelectedSentToday: number;
  totalSelectedRemaining: number;
}> {
  await resetStaleInboxDailyCounters(todayUtc);

  const uniqueSenders: string[] = [];
  const seen = new Set<string>();
  for (const raw of senderEmails || []) {
    const email = String(raw || '').trim();
    if (!email) continue;
    const key = email.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueSenders.push(email);
    }
  }

  const inboxMap = new Map<string, { email: string; dailyLimit: number; sentToday: number }>();

  if (dbConnected) {
    try {
      const { rows } = await pool.query(
        `SELECT email, daily_limit, sent_today, last_reset_date FROM sending_inboxes`
      );
      for (const r of rows) {
        const key = String(r.email || '').trim().toLowerCase();
        if (!key) continue;
        const limit = parsePositiveInt(r.daily_limit) ?? 50;
        const sent = String(r.last_reset_date || '').trim() === todayUtc ? Math.max(0, Number(r.sent_today) || 0) : 0;
        inboxMap.set(key, { email: String(r.email).trim(), dailyLimit: limit, sentToday: sent });
      }
    } catch (err: any) {
      console.warn('[Quota] Failed to query sending_inboxes from PostgreSQL:', err?.message);
    }
  } else {
    for (const r of memoryInboxes) {
      const key = String(r.email || '').trim().toLowerCase();
      if (!key) continue;
      const limit = parsePositiveInt(r.daily_limit) ?? 50;
      const sent = String(r.last_reset_date || '').trim() === todayUtc ? Math.max(0, Number(r.sent_today) || 0) : 0;
      inboxMap.set(key, { email: String(r.email).trim(), dailyLimit: limit, sentToday: sent });
    }
  }

  const quotas: InboxQuotaStatus[] = uniqueSenders.map((email) => {
    const record = inboxMap.get(email.toLowerCase());
    if (!record) {
      return {
        email,
        dailyLimit: 50,
        sentToday: 0,
        remaining: 50,
        foundInStore: false
      };
    }
    return {
      email: record.email,
      dailyLimit: record.dailyLimit,
      sentToday: record.sentToday,
      remaining: Math.max(0, record.dailyLimit - record.sentToday),
      foundInStore: true
    };
  });

  const totalCombinedCapacity = quotas.reduce((sum, q) => sum + q.dailyLimit, 0);
  const totalSelectedSentToday = quotas.reduce((sum, q) => sum + q.sentToday, 0);
  const totalSelectedRemaining = quotas.reduce((sum, q) => sum + q.remaining, 0);

  return { quotas, totalCombinedCapacity, totalSelectedSentToday, totalSelectedRemaining };
}

async function loadFreshCampaignRecord(campaignId: string): Promise<any | null> {
  if (!campaignId) return null;
  if (!dbConnected) {
    return memoryCampaigns.find((c) => c.id === campaignId) || null;
  }
  try {
    const { rows } = await pool.query(
      `SELECT id, COALESCE(title, name, 'Untitled Campaign') AS title, status, subject, body, daily_limit, data, updated_at
       FROM campaigns WHERE id = $1`,
      [campaignId]
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    let parsedData: Record<string, any> = {};
    try {
      const parsed = typeof r.data === 'string' ? JSON.parse(r.data) : (r.data || {});
      if (parsed && typeof parsed === 'object') parsedData = parsed;
    } catch {
      parsedData = {};
    }
    const resolvedDailyLimit = extractCampaignDailyLimit(
      { daily_limit: r.daily_limit, settings: parsedData.settings },
      parsedData
    );
    const mergedSettings = {
      ...(parsedData.settings || {}),
      ...(resolvedDailyLimit !== null ? { dailyLimit: resolvedDailyLimit } : {})
    };
    return {
      ...parsedData,
      id: r.id,
      title: r.title,
      name: r.title,
      status: r.status || parsedData.status || 'Draft',
      subject: r.subject || parsedData.subject || '',
      body: r.body || parsedData.body || '',
      dailyLimit: resolvedDailyLimit,
      settings: mergedSettings,
      updatedAt: r.updated_at || parsedData.updatedAt
    };
  } catch (err: any) {
    console.warn(`[Campaign] Failed to load fresh campaign ${campaignId} from PostgreSQL:`, err?.message);
    return null;
  }
}

async function persistCampaignStatusOnly(campaignId: string, status: string): Promise<void> {
  if (!campaignId) return;
  if (!dbConnected) {
    const idx = memoryCampaigns.findIndex((c) => c.id === campaignId);
    if (idx >= 0) {
      memoryCampaigns[idx] = { ...memoryCampaigns[idx], status, updatedAt: new Date().toISOString() };
    }
    return;
  }
  try {
    await pool.query(
      `UPDATE campaigns SET status = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [campaignId, status]
    );
  } catch {
    // non-fatal status sync
  }
}

async function getCampaignSentTodayCount(
  campaignId: string,
  run: CampaignRunState | undefined,
  todayUtc: string = getUtcDateKey()
): Promise<number> {
  let dbCount = 0;
  if (dbConnected) {
    try {
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM campaign_sends
         WHERE campaign_id = $1
           AND LOWER(status) = 'sent'
           AND TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') = $2`,
        [campaignId, todayUtc]
      );
      dbCount = Number(rows[0]?.cnt) || 0;
    } catch {
      dbCount = 0;
    }
  } else {
    dbCount = memoryCampaignSends.filter(
      (s) => s.campaign_id === campaignId && s.status.toLowerCase() === 'sent' && String(s.created_at || '').slice(0, 10) === todayUtc
    ).length;
  }

  const runLogTodayCount = run
    ? run.logs.filter(
        (l) => l.status === 'sent' && String(l.timestamp || '').slice(0, 10) === todayUtc
      ).length
    : 0;

  return Math.max(dbCount, runLogTodayCount);
}

async function backfillLegacyCampaignSends(client: any): Promise<void> {
  try {
    const { rows: camps } = await client.query(
      `SELECT id, COALESCE(NULLIF(TRIM(title), ''), NULLIF(TRIM(name), '')) AS title FROM campaigns`
    );
    let backfilledTotal = 0;

    for (const c of camps) {
      const campId = String(c.id || '').trim();
      const campTitle = String(c.title || '').trim();
      if (!campId || !campTitle) continue;

      const prefix = `Campaign: ${campTitle} (%`;
      const { rows: legacyRows } = await client.query(
        `SELECT e.message_id,
                e.recipient,
                e.detail,
                e.created_at,
                COALESCE(u.sender_email, u.account_email, '') AS sender_email,
                COALESCE(u.subject, '') AS subject
         FROM email_events e
         LEFT JOIN unibox_messages u ON u.message_id = e.message_id
         WHERE LOWER(e.event_type) = 'sent'
           AND e.detail LIKE $1
         ORDER BY e.created_at ASC`,
        [prefix]
      );

      for (const row of legacyRows) {
        const leadEmail = String(row.recipient || '').trim();
        if (!leadEmail) continue;
        const msgId = row.message_id ? String(row.message_id).trim() : null;
        const senderEmail = String(row.sender_email || '').trim() || 'outreach@myclass.website';
        const smtpMatch = String(row.detail || '').match(/SMTP:\s*(.+)$/);
        const smtpResponse = smtpMatch ? smtpMatch[1].trim() : '250 OK';
        const subject = String(row.subject || '').trim() || campTitle;

        const existsCheck = msgId
          ? await client.query(
              `SELECT 1 FROM campaign_sends WHERE campaign_id = $1 AND message_id = $2 LIMIT 1`,
              [campId, msgId]
            )
          : await client.query(
              `SELECT 1 FROM campaign_sends WHERE campaign_id = $1 AND LOWER(lead_email) = LOWER($2) LIMIT 1`,
              [campId, leadEmail]
            );

        if (existsCheck.rows.length === 0) {
          await client.query(
            `INSERT INTO campaign_sends (campaign_id, lead_email, sender_email, subject, body, status, message_id, smtp_response, created_at)
             VALUES ($1, $2, $3, $4, '', 'sent', $5, $6, COALESCE($7::timestamptz, CURRENT_TIMESTAMP))`,
            [campId, leadEmail, senderEmail, subject, msgId, smtpResponse, row.created_at || null]
          );
          backfilledTotal += 1;
        }

        await client.query(
          `UPDATE campaign_leads
           SET status = 'sent', sent_at = COALESCE(sent_at, $3::timestamptz, CURRENT_TIMESTAMP)
           WHERE campaign_id = $1 AND LOWER(email) = LOWER($2) AND LOWER(COALESCE(status, '')) <> 'sent'`,
          [campId, leadEmail, row.created_at || null]
        );
      }
    }

    if (backfilledTotal > 0) {
      console.log(`[Migration] Preserved ${backfilledTotal} legacy campaign send record(s) into campaign_sends.`);
    }
  } catch (err: any) {
    console.warn('[Migration] Non-fatal legacy campaign sends backfill warning:', err?.message);
  }
}

async function loadPersistedCampaignHistory(
  campaignId: string,
  campaignTitle: string,
  storedLeads: any[] = []
): Promise<{
  sentEmailSet: Set<string>;
  leadStatuses: CampaignRunState['leadStatuses'];
  logs: CampaignDispatchLog[];
  lifetimeSent: number;
  pendingCount: number;
}> {
  const sentEmailSet = new Set<string>();
  const leadStatuses: CampaignRunState['leadStatuses'] = {};
  const logs: CampaignDispatchLog[] = [];
  const leadNameMap = new Map<string, string>();

  const validLeads = Array.isArray(storedLeads)
    ? storedLeads.filter((l: any) => l && typeof l.email === 'string' && l.email.includes('@'))
    : [];
  for (const l of validLeads) {
    const em = l.email.trim();
    const nm = [l.firstName || l.first_name, l.lastName || l.last_name].filter(Boolean).join(' ') || em;
    leadNameMap.set(em.toLowerCase(), nm);
    leadStatuses[em] = { status: 'pending' };
  }

  if (dbConnected) {
    try {
      const { rows: sendRows } = await pool.query(
        `SELECT id, lead_email, sender_email, subject, status, message_id, smtp_response, error_message, created_at
         FROM campaign_sends
         WHERE campaign_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT 500`,
        [campaignId]
      );

      for (const r of sendRows) {
        const em = String(r.lead_email || '').trim();
        if (!em) continue;
        const lower = em.toLowerCase();
        const st = String(r.status || 'sent').toLowerCase() as 'sent' | 'failed' | 'skipped';
        const ts = r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString();
        if (st === 'sent') {
          sentEmailSet.add(lower);
          const originalKey = validLeads.find((l) => l.email.trim().toLowerCase() === lower)?.email?.trim() || em;
          if (!leadStatuses[originalKey] || leadStatuses[originalKey].status !== 'sent') {
            leadStatuses[originalKey] = {
              status: 'sent',
              sender: r.sender_email || undefined,
              variant: 'A',
              sentAt: ts
            };
          }
        }
        logs.push({
          id: `db-send-${r.id}`,
          timestamp: ts,
          leadEmail: em,
          leadName: leadNameMap.get(lower) || em,
          senderEmail: String(r.sender_email || ''),
          stepNumber: 1,
          variantLabel: 'A',
          subject: String(r.subject || campaignTitle || ''),
          status: st === 'failed' ? 'failed' : st === 'skipped' ? 'skipped' : 'sent',
          messageId: r.message_id || undefined,
          smtpResponse: r.smtp_response || undefined,
          error: r.error_message || undefined
        });
      }

      const { rows: sentLeadRows } = await pool.query(
        `SELECT email, sent_at FROM campaign_leads WHERE campaign_id = $1 AND LOWER(status) = 'sent'`,
        [campaignId]
      );
      for (const lr of sentLeadRows) {
        const em = String(lr.email || '').trim();
        if (!em) continue;
        const lower = em.toLowerCase();
        sentEmailSet.add(lower);
        const originalKey = validLeads.find((l) => l.email.trim().toLowerCase() === lower)?.email?.trim() || em;
        if (!leadStatuses[originalKey] || leadStatuses[originalKey].status !== 'sent') {
          leadStatuses[originalKey] = {
            status: 'sent',
            sentAt: lr.sent_at ? new Date(lr.sent_at).toISOString() : undefined
          };
        }
      }

      // Also check legacy email_events if any rows weren't backfilled yet
      if (campaignTitle) {
        const { rows: evRows } = await pool.query(
          `SELECT e.id, e.message_id, e.recipient, e.detail, e.created_at,
                  COALESCE(u.sender_email, u.account_email, '') AS sender_email,
                  COALESCE(u.subject, '') AS subject
           FROM email_events e
           LEFT JOIN unibox_messages u ON u.message_id = e.message_id
           WHERE LOWER(e.event_type) = 'sent'
             AND e.detail LIKE $1
           ORDER BY e.created_at DESC`,
          [`Campaign: ${campaignTitle} (%`]
        );
        const seenMsgIds = new Set(logs.map((l) => l.messageId).filter(Boolean));
        for (const ev of evRows) {
          const em = String(ev.recipient || '').trim();
          if (!em) continue;
          const lower = em.toLowerCase();
          const ts = ev.created_at ? new Date(ev.created_at).toISOString() : new Date().toISOString();
          sentEmailSet.add(lower);
          const originalKey = validLeads.find((l) => l.email.trim().toLowerCase() === lower)?.email?.trim() || em;
          if (!leadStatuses[originalKey] || leadStatuses[originalKey].status !== 'sent') {
            leadStatuses[originalKey] = {
              status: 'sent',
              sender: ev.sender_email || undefined,
              variant: 'A',
              sentAt: ts
            };
          }
          if (ev.message_id && seenMsgIds.has(ev.message_id)) continue;
          if (ev.message_id) seenMsgIds.add(ev.message_id);
          const smtpMatch = String(ev.detail || '').match(/SMTP:\s*(.+)$/);
          logs.push({
            id: `db-ev-${ev.id}`,
            timestamp: ts,
            leadEmail: em,
            leadName: leadNameMap.get(lower) || em,
            senderEmail: String(ev.sender_email || ''),
            stepNumber: 1,
            variantLabel: 'A',
            subject: String(ev.subject || campaignTitle || ''),
            status: 'sent',
            messageId: ev.message_id || undefined,
            smtpResponse: smtpMatch ? smtpMatch[1].trim() : '250 OK'
          });
        }
      }
    } catch (err: any) {
      console.warn(`[Campaign] Failed to load persisted history for ${campaignId}:`, err?.message);
    }
  } else {
    const memSends = memoryCampaignSends.filter((s) => s.campaign_id === campaignId);
    for (let i = 0; i < memSends.length; i++) {
      const s = memSends[i];
      const em = String(s.lead_email || '').trim();
      if (!em) continue;
      const lower = em.toLowerCase();
      if (s.status.toLowerCase() === 'sent') {
        sentEmailSet.add(lower);
        const originalKey = validLeads.find((l) => l.email.trim().toLowerCase() === lower)?.email?.trim() || em;
        leadStatuses[originalKey] = {
          status: 'sent',
          sender: s.sender_email,
          variant: 'A',
          sentAt: s.created_at
        };
      }
      logs.push({
        id: `mem-send-${i}`,
        timestamp: s.created_at,
        leadEmail: em,
        leadName: leadNameMap.get(lower) || em,
        senderEmail: s.sender_email,
        stepNumber: 1,
        variantLabel: 'A',
        subject: s.subject,
        status: s.status.toLowerCase() === 'sent' ? 'sent' : 'failed',
        messageId: s.message_id,
        smtpResponse: s.smtp_response
      });
    }
  }

  logs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const pendingCount = validLeads.filter((l) => !sentEmailSet.has(l.email.trim().toLowerCase())).length;
  const lifetimeSent = Math.max(sentEmailSet.size, logs.filter((l) => l.status === 'sent').length);

  return {
    sentEmailSet,
    leadStatuses,
    logs,
    lifetimeSent,
    pendingCount
  };
}

function stripHtmlForBounce(html: string): string {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function classifyBounceReason(rawText: string, subject: string): {
  category: string;
  bounceType: 'hard' | 'soft';
  smtpCode?: string;
  reason: string;
} {
  const combined = `${subject || ''}\n${rawText || ''}`;

  // Extract explicit RFC 3464 Diagnostic-Code or SMTP 4xx/5xx line
  let extractedReason = '';
  const diagMatch = combined.match(/Diagnostic-Code:\s*(?:smtp;\s*)?([^\r\n]+(?:\r?\n[ \t]+[^\r\n]+)*)/i);
  if (diagMatch && diagMatch[1]) {
    extractedReason = diagMatch[1].replace(/\s+/g, ' ').trim();
  }

  const smtpLineMatch = combined.match(/\b([45]\d\d(?:[ -]\d\.\d\.\d+)?)\s+([^\r\n]{6,220})/);
  const statusCodeMatch = combined.match(/Status:\s*([45]\.\d\.\d+)/i);
  const smtpCode = smtpLineMatch?.[1]?.trim() || statusCodeMatch?.[1]?.trim();

  if (!extractedReason && smtpLineMatch) {
    extractedReason = `${smtpLineMatch[1]} ${smtpLineMatch[2]}`.replace(/\s+/g, ' ').trim();
  }

  if (!extractedReason) {
    const reasonLine = combined
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) =>
        l.length >= 12 &&
        l.length <= 240 &&
        /(user unknown|no such user|does not exist|address not found|couldn't be found|not found|rejected|blocked|spam|policy|dmarc|dkim|spf|quota|mailbox full|mailbox unavailable|undeliverable|delivery failed|temporary|deferred|timed out|refused|550|552|554|450|451|421)/i.test(l)
      );
    extractedReason = reasonLine || (subject || 'Message bounced / undelivered').trim();
  }

  if (extractedReason.length > 240) {
    extractedReason = `${extractedReason.slice(0, 237)}...`;
  }

  const lower = `${extractedReason} ${combined.slice(0, 1500)}`.toLowerCase();

  if (/(550[\s-]?5\.1\.1|5\.1\.1|user unknown|no such user|does not exist|address not found|couldn't be found|unknown user|invalid recipient|recipient address rejected|mailbox not found|no mailbox|account has been disabled|inactive account)/i.test(lower)) {
    return {
      category: 'Invalid / Non-existent Mailbox',
      bounceType: 'hard',
      smtpCode,
      reason: extractedReason
    };
  }
  if (/(550[\s-]?5\.7\.|554[\s-]?5\.7\.|5\.7\.\d|spam|blocked|policy|blacklist|blocklist|rbl|dmarc|dkim|spf|reputation|unsolicited|rejected due to content|security policy|access denied)/i.test(lower)) {
    return {
      category: 'Blocked / Spam Policy Rejection',
      bounceType: 'hard',
      smtpCode,
      reason: extractedReason
    };
  }
  if (/(552|452|5\.2\.2|4\.2\.2|over quota|mailbox full|insufficient storage|quota exceeded)/i.test(lower)) {
    return {
      category: 'Mailbox Full / Over Quota',
      bounceType: 'soft',
      smtpCode,
      reason: extractedReason
    };
  }
  if (/(550[\s-]?5\.1\.2|5\.1\.2|domain not found|host unknown|no mx|nxdomain|unrouteable|bad destination mailbox|couldn't connect)/i.test(lower)) {
    return {
      category: 'Domain / DNS Unreachable',
      bounceType: 'hard',
      smtpCode,
      reason: extractedReason
    };
  }
  if (/(^4\d\d|\b421\b|\b450\b|\b451\b|4\.\d\.\d|temporarily|try again later|greylist|rate limit|deferred|delivery incomplete|connection timed out)/i.test(lower)) {
    return {
      category: 'Temporary Deferral / Rate Limit',
      bounceType: 'soft',
      smtpCode,
      reason: extractedReason
    };
  }

  const isSoft = Boolean(smtpCode && /^4/.test(smtpCode));
  return {
    category: isSoft ? 'Soft Bounce (Temporary Failure)' : 'Delivery Failed (Bounce)',
    bounceType: isSoft ? 'soft' : 'hard',
    smtpCode,
    reason: extractedReason
  };
}

function isLikelyBounceMessage(msg: {
  sender_email?: string;
  subject?: string;
  body_text?: string;
  body_html?: string;
}): boolean {
  const sender = String(msg.sender_email || '').trim().toLowerCase();
  const subject = String(msg.subject || '').trim().toLowerCase();
  const textSnippet = `${String(msg.body_text || '').slice(0, 2000)}\n${stripHtmlForBounce(String(msg.body_html || '')).slice(0, 1500)}`.toLowerCase();

  // Exclude DMARC aggregate reports (not individual bounces)
  if (/dmarc report|report domain:/i.test(subject)) return false;

  const bounceSender =
    !sender ||
    sender === '<>' ||
    /(mailer-daemon|postmaster|mail-delivery|delivery-subsystem|maildaemon|bounces?@|auto-return|returned-mail)/i.test(sender);

  const bounceSubject =
    /(undelivered|undeliverable|delivery status notification|mail delivery failed|delivery failure|failure notice|returned mail|couldn't be delivered|wasn't delivered|not delivered|message blocked|delivery incomplete|permanent error|rejected|bounce)/i.test(subject);

  const bounceBody =
    /(final-recipient:|diagnostic-code:|action:\s*failed|address not found|your message wasn't delivered|the following address\(es\) failed|undelivered mail returned to sender|550[\s-]5\.\d\.\d|554[\s-]5\.\d\.\d)/i.test(textSnippet);

  return bounceSender || bounceSubject || bounceBody;
}

function extractBounceCandidateEmails(rawText: string): string[] {
  const found: string[] = [];
  const addEmail = (raw: string) => {
    const clean = raw.trim().replace(/^[<("']+|[>)"'.,;:]+$/g, '').toLowerCase();
    if (clean && clean.includes('@') && !found.includes(clean)) {
      found.push(clean);
    }
  };

  // Priority 1: Explicit RFC 3464 / failure headers
  const headerPatterns = [
    /Final-Recipient:\s*(?:rfc822;\s*)?([^\s<>,"']+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi,
    /Original-Recipient:\s*(?:rfc822;\s*)?([^\s<>,"']+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi,
    /X-Failed-Recipients:\s*([^\s<>,"']+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi
  ];
  for (const re of headerPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(rawText)) !== null) {
      if (m[1]) addEmail(m[1]);
    }
  }

  // Priority 2: All email addresses in bounce body
  const allMatches = rawText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  for (const em of allMatches) {
    addEmail(em);
  }

  return found;
}

async function detectCampaignUndelivered(
  campaignId: string,
  storedLeads: any[],
  senderEmails: string[],
  run: CampaignRunState | undefined,
  persistedSentEmails?: Set<string>
): Promise<{
  undeliveredEmails: CampaignUndeliveredEntry[];
  undeliveredByReason: Array<{ category: string; count: number; bounceType: 'hard' | 'soft' }>;
  bouncedCount: number;
  spamBounceCount: number;
  inboxBounceCount: number;
  smtpFailedCount: number;
}> {
  const leadMap = new Map<string, { email: string; name: string }>();
  for (const l of storedLeads || []) {
    const em = String(l?.email || '').trim();
    if (!em || !em.includes('@')) continue;
    const nm = [l.firstName || l.first_name, l.lastName || l.last_name].filter(Boolean).join(' ') || em;
    leadMap.set(em.toLowerCase(), { email: em, name: nm });
  }
  if (persistedSentEmails) {
    for (const em of persistedSentEmails) {
      if (!leadMap.has(em.toLowerCase())) {
        leadMap.set(em.toLowerCase(), { email: em, name: em });
      }
    }
  }

  const ownSendersLower = new Set((senderEmails || []).map((s) => String(s || '').trim().toLowerCase()).filter(Boolean));
  const byRecipient = new Map<string, CampaignUndeliveredEntry>();

  // 1. Collect immediate SMTP send failures from PostgreSQL campaign_sends + active run logs
  if (dbConnected) {
    try {
      const { rows } = await pool.query(
        `SELECT id, lead_email, sender_email, subject, error_message, created_at
         FROM campaign_sends
         WHERE campaign_id = $1 AND LOWER(status) = 'failed'
         ORDER BY created_at DESC`,
        [campaignId]
      );
      for (const r of rows) {
        const em = String(r.lead_email || '').trim();
        if (!em) continue;
        const lower = em.toLowerCase();
        const errText = String(r.error_message || 'SMTP send failed');
        const classified = classifyBounceReason(errText, String(r.subject || ''));
        const leadInfo = leadMap.get(lower);
        byRecipient.set(lower, {
          id: `smtp-fail-${r.id}`,
          leadEmail: leadInfo?.email || em,
          leadName: leadInfo?.name || em,
          senderEmail: String(r.sender_email || ''),
          detectedAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
          sourceFolder: 'smtp',
          bounceType: classified.bounceType,
          category: classified.category,
          smtpCode: classified.smtpCode,
          reason: errText,
          bounceSubject: String(r.subject || 'SMTP Rejection')
        });
      }
    } catch {
      // non-fatal
    }
  } else {
    for (let i = 0; i < memoryCampaignSends.length; i++) {
      const s = memoryCampaignSends[i];
      if (s.campaign_id !== campaignId || s.status.toLowerCase() !== 'failed') continue;
      const em = String(s.lead_email || '').trim();
      if (!em) continue;
      const lower = em.toLowerCase();
      const errText = String(s.error_message || 'SMTP send failed');
      const classified = classifyBounceReason(errText, s.subject);
      const leadInfo = leadMap.get(lower);
      byRecipient.set(lower, {
        id: `mem-fail-${i}`,
        leadEmail: leadInfo?.email || em,
        leadName: leadInfo?.name || em,
        senderEmail: s.sender_email,
        detectedAt: s.created_at,
        sourceFolder: 'smtp',
        bounceType: classified.bounceType,
        category: classified.category,
        smtpCode: classified.smtpCode,
        reason: errText,
        bounceSubject: s.subject || 'SMTP Rejection'
      });
    }
  }

  if (run) {
    for (const log of run.logs) {
      if (log.status !== 'failed') continue;
      const em = String(log.leadEmail || '').trim();
      if (!em || em === '-') continue;
      const lower = em.toLowerCase();
      if (byRecipient.has(lower)) continue;
      const errText = String(log.error || 'SMTP send failed');
      const classified = classifyBounceReason(errText, log.subject);
      const leadInfo = leadMap.get(lower);
      byRecipient.set(lower, {
        id: `run-fail-${log.id}`,
        leadEmail: leadInfo?.email || em,
        leadName: leadInfo?.name || log.leadName || em,
        senderEmail: log.senderEmail,
        detectedAt: log.timestamp,
        sourceFolder: 'smtp',
        bounceType: classified.bounceType,
        category: classified.category,
        smtpCode: classified.smtpCode,
        reason: errText,
        bounceSubject: log.subject || 'SMTP Rejection'
      });
    }
  }

  // 2. Scan inbound unibox_messages across BOTH Spam/Junk AND Inbox for asynchronous bounces / NDRs
  if (leadMap.size > 0) {
    let inboundMsgs: any[] = [];
    if (dbConnected) {
      try {
        const { rows } = await pool.query(
          `SELECT id, message_id, sender_email, recipient_email, account_email, subject, body_text, body_html, folder, date
           FROM unibox_messages
           WHERE direction = 'inbound'
             AND folder IN ('spam', 'inbox')
           ORDER BY date DESC
           LIMIT 600`
        );
        inboundMsgs = rows;
      } catch (err: any) {
        console.warn('[Bounce Scan] Failed to query unibox_messages:', err?.message);
      }
    } else {
      inboundMsgs = memoryUniboxMessages
        .filter((m) => m.direction === 'inbound' && (m.folder === 'spam' || m.folder === 'inbox'))
        .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime())
        .slice(0, 600);
    }

    for (const msg of inboundMsgs) {
      if (!isLikelyBounceMessage(msg)) continue;
      const rawBody = `${String(msg.body_text || '')}\n${stripHtmlForBounce(String(msg.body_html || ''))}`;
      const candidates = extractBounceCandidateEmails(`${String(msg.subject || '')}\n${rawBody}`);
      const accountEmail = String(msg.account_email || msg.recipient_email || '').trim();
      const accountLower = accountEmail.toLowerCase();

      // Match extracted addresses against this campaign's leads (ignoring our own sender mailboxes & daemon addresses)
      const matchedLeadLower = candidates.find(
        (em) =>
          leadMap.has(em) &&
          em !== accountLower &&
          !ownSendersLower.has(em) &&
          !/(mailer-daemon|postmaster)/i.test(em)
      );
      if (!matchedLeadLower) continue;

      const leadInfo = leadMap.get(matchedLeadLower)!;
      const classified = classifyBounceReason(rawBody, String(msg.subject || ''));
      const folder: 'spam' | 'inbox' = String(msg.folder || '').toLowerCase() === 'spam' ? 'spam' : 'inbox';

      // Prefer NDR bounce record (especially from Spam/Inbox) with full diagnostic text
      const existing = byRecipient.get(matchedLeadLower);
      if (!existing || existing.sourceFolder === 'smtp') {
        byRecipient.set(matchedLeadLower, {
          id: `bounce-${msg.id || msg.message_id || matchedLeadLower}`,
          leadEmail: leadInfo.email,
          leadName: leadInfo.name,
          senderEmail: accountEmail || String(msg.recipient_email || ''),
          detectedAt: msg.date ? new Date(msg.date).toISOString() : new Date().toISOString(),
          sourceFolder: folder,
          bounceType: classified.bounceType,
          category: classified.category,
          smtpCode: classified.smtpCode,
          reason: classified.reason,
          bounceSubject: String(msg.subject || 'Undelivered Mail Returned to Sender'),
          uniboxMessageId: msg.message_id ? String(msg.message_id) : undefined
        });
      }
    }
  }

  const undeliveredEmails = Array.from(byRecipient.values()).sort(
    (a, b) => new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime()
  );

  const reasonCounts = new Map<string, { category: string; count: number; bounceType: 'hard' | 'soft' }>();
  let bouncedCount = 0;
  let spamBounceCount = 0;
  let inboxBounceCount = 0;
  let smtpFailedCount = 0;

  for (const item of undeliveredEmails) {
    if (item.sourceFolder === 'spam') {
      bouncedCount += 1;
      spamBounceCount += 1;
    } else if (item.sourceFolder === 'inbox') {
      bouncedCount += 1;
      inboxBounceCount += 1;
    } else {
      smtpFailedCount += 1;
    }
    const existing = reasonCounts.get(item.category);
    if (existing) {
      existing.count += 1;
    } else {
      reasonCounts.set(item.category, { category: item.category, count: 1, bounceType: item.bounceType });
    }
  }

  const undeliveredByReason = Array.from(reasonCounts.values()).sort((a, b) => b.count - a.count);

  return {
    undeliveredEmails,
    undeliveredByReason,
    bouncedCount,
    spamBounceCount,
    inboxBounceCount,
    smtpFailedCount
  };
}

function recordCampaignPauseLog(
  run: CampaignRunState,
  pauseKey: string,
  senderLabel: string,
  leadNameLabel: string,
  reasonMessage: string
) {
  if (run.lastPauseLogKey === pauseKey) {
    return;
  }
  run.lastPauseLogKey = pauseKey;
  run.logs.unshift({
    id: `log-${Date.now()}-limit`,
    timestamp: new Date().toISOString(),
    leadEmail: '-',
    leadName: leadNameLabel,
    senderEmail: senderLabel,
    stepNumber: 1,
    variantLabel: '-',
    subject: reasonMessage,
    status: 'skipped'
  });
}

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
  if (run.isProcessing) {
    return;
  }
  run.isProcessing = true;

  try {
    while (run.cursor < run.queue.length) {
      if (run.abortRequested || run.status !== 'Active') {
        return;
      }

      // Reload latest campaign settings & steps fresh from PostgreSQL/store on every dispatch tick
      const freshCampaign = await loadFreshCampaignRecord(run.campaignId);
      if (freshCampaign) {
        if (freshCampaign.title) run.title = freshCampaign.title;
        if (Array.isArray(freshCampaign.steps) && freshCampaign.steps.length > 0) {
          run.steps = freshCampaign.steps;
        }
        if (freshCampaign.settings && typeof freshCampaign.settings === 'object') {
          run.settings = { ...(run.settings || {}), ...freshCampaign.settings };
        }
      }

      const step1 = run.steps?.[0];
      if (!step1) {
        run.status = 'Completed';
        run.updatedAt = new Date().toISOString();
        await persistCampaignStatusOnly(run.campaignId, 'Completed');
        return;
      }

      const enabledVariants = (step1.variants || []).filter((v: any) => v.enabled !== false && (v.subject || v.body));
      const activeVariants = enabledVariants.length > 0 ? enabledVariants : (step1.variants || []).slice(0, 1);

      const senderEmails: string[] = Array.isArray(run.settings?.senderEmails) && run.settings.senderEmails.length > 0
        ? run.settings.senderEmails
        : [process.env.MAIL_USER_EDWARD || 'edward@myclass.website'];

      const delayMs = Math.max(1000, Math.min(60000, (Number(run.settings?.delaySeconds) || 3) * 1000));
      const todayUtc = getUtcDateKey();

      // Load fresh per-mailbox daily limits and UTC-day sent counters from PostgreSQL
      const {
        quotas,
        totalCombinedCapacity,
        totalSelectedSentToday
      } = await loadFreshInboxQuotas(senderEmails, todayUtc);

      const campaignSentToday = await getCampaignSentTodayCount(run.campaignId, run, todayUtc);
      const explicitCampaignCap = extractCampaignDailyLimit({ settings: run.settings });

      // 1. Check explicit campaign-level daily cap ONLY against today's UTC sent count (never lifetime run.sent)
      if (explicitCampaignCap !== null && campaignSentToday >= explicitCampaignCap) {
        run.status = 'Paused';
        run.updatedAt = new Date().toISOString();
        await persistCampaignStatusOnly(run.campaignId, 'Paused');
        const pauseKey = `campaign-cap:${todayUtc}:${explicitCampaignCap}:${campaignSentToday}`;
        recordCampaignPauseLog(
          run,
          pauseKey,
          `Campaign Cap (${quotas.length} inboxes)`,
          'Campaign Quota',
          `Campaign daily cap reached (${campaignSentToday} / ${explicitCampaignCap} sent today UTC; combined inbox capacity: ${totalCombinedCapacity}/day) — campaign paused automatically`
        );
        return;
      }

      // 2. Rotate across selected mailboxes and pick the first mailbox that still has remaining daily quota
      // Also honor Auto-Shield: skip mailboxes paused for high spam rate if other healthy mailboxes are available
      if (!run.exhaustedSendersNotified) {
        run.exhaustedSendersNotified = {};
      }
      const skipUnhealthy = run.settings?.skipUnhealthyInboxes !== false;
      const autoShieldPausedSet = new Set<string>();
      if (skipUnhealthy) {
        try {
          if (dbConnected) {
            const { rows: shieldRows } = await pool.query(
              `SELECT LOWER(email) AS email FROM warmup_configs WHERE auto_shield_paused = TRUE`
            );
            shieldRows.forEach((r: any) => autoShieldPausedSet.add(String(r.email || '').toLowerCase()));
          } else {
            memoryWarmupConfigs.forEach((c) => {
              if (c.auto_shield_paused) autoShieldPausedSet.add(String(c.email || '').toLowerCase());
            });
          }
        } catch {
          // non-fatal
        }
      }

      const totalSenders = quotas.length;
      const startIndex = totalSenders > 0 ? (run.rotationIndex || 0) % totalSenders : 0;
      let chosenQuota: InboxQuotaStatus | null = null;
      let chosenIndex = -1;
      const skippedThisTick: InboxQuotaStatus[] = [];

      // First pass: prefer healthy (non-auto-shielded) mailboxes with remaining quota
      for (let offset = 0; offset < totalSenders; offset++) {
        const idx = (startIndex + offset) % totalSenders;
        const candidate = quotas[idx];
        const isShielded = autoShieldPausedSet.has(candidate.email.toLowerCase());
        if (candidate.remaining > 0 && !isShielded) {
          chosenQuota = candidate;
          chosenIndex = idx;
          break;
        }
        if (candidate.remaining <= 0) {
          skippedThisTick.push(candidate);
        }
      }

      // Fallback: if ALL remaining mailboxes are auto-shielded and user explicitly disabled skipUnhealthy, allow them;
      // otherwise pause safely to protect domain reputation.
      if (!chosenQuota && autoShieldPausedSet.size > 0 && quotas.some((q) => q.remaining > 0)) {
        run.status = 'Paused';
        run.updatedAt = new Date().toISOString();
        await persistCampaignStatusOnly(run.campaignId, 'Paused');
        const pauseKey = `auto-shield:${todayUtc}:${autoShieldPausedSet.size}`;
        recordCampaignPauseLog(
          run,
          pauseKey,
          `Auto-Shield Protection`,
          'Deliverability Shield',
          `All remaining selected mailboxes are flagged "Needs Recovery" by Auto-Shield (high spam placement). Campaign paused automatically to protect your domain reputation.`
        );
        return;
      }

      // 3. Only pause the campaign if ALL selected mailboxes have hit their individual daily limits
      if (!chosenQuota) {
        run.status = 'Paused';
        run.updatedAt = new Date().toISOString();
        await persistCampaignStatusOnly(run.campaignId, 'Paused');
        const pauseKey = `all-inboxes:${todayUtc}:${totalSelectedSentToday}:${totalCombinedCapacity}`;
        recordCampaignPauseLog(
          run,
          pauseKey,
          `All ${totalSenders} Selected Inboxes`,
          'Inbox Quota',
          `All ${totalSenders} selected mailboxes reached their daily limits (${totalSelectedSentToday} / ${totalCombinedCapacity} sent today UTC) — campaign paused automatically`
        );
        return;
      }

      // If one or more individual mailboxes were maxed out while another selected mailbox took over, log once per mailbox/day
      for (const maxed of skippedThisTick) {
        const notifyKey = `${todayUtc}:${maxed.dailyLimit}`;
        const emailKey = maxed.email.toLowerCase();
        if (run.exhaustedSendersNotified[emailKey] !== notifyKey) {
          run.exhaustedSendersNotified[emailKey] = notifyKey;
          run.logs.unshift({
            id: `log-${Date.now()}-skip-${emailKey}`,
            timestamp: new Date().toISOString(),
            leadEmail: '-',
            leadName: 'Mailbox Rotation',
            senderEmail: maxed.email,
            stepNumber: 1,
            variantLabel: '-',
            subject: `Mailbox daily limit reached (${maxed.sentToday} / ${maxed.dailyLimit} sent today UTC) — skipped this inbox and rotated to ${chosenQuota.email}`,
            status: 'skipped'
          });
        }
      }

      // Advance rotation pointer past the chosen mailbox and clear any stale pause dedupe key now that we are dispatching
      run.rotationIndex = (chosenIndex + 1) % totalSenders;
      run.lastPauseLogKey = undefined;

      // 4. Per-Recipient-Domain Hourly Throttling (protects .edu / corporate gateways like Proofpoint & Mimecast)
      const maxPerDomainPerHour = Math.max(0, Math.min(100, Number(run.settings?.maxPerDomainPerHour ?? 0) || 0));
      if (maxPerDomainPerHour > 0) {
        const nowTs = Date.now();
        const oneHourAgo = nowTs - 3600_000;
        const getDomainHourlyCount = async (domain: string): Promise<number> => {
          if (!domain) return 0;
          const memList = (recentDomainSendTimestamps.get(domain) || []).filter((ts) => ts >= oneHourAgo);
          recentDomainSendTimestamps.set(domain, memList);
          let count = memList.length;
          if (dbConnected) {
            try {
              const { rows: domRows } = await pool.query(
                `SELECT COUNT(*)::int AS cnt FROM campaign_sends
                 WHERE status = 'sent' AND LOWER(SPLIT_PART(lead_email, '@', 2)) = LOWER($1)
                   AND created_at >= NOW() - INTERVAL '60 minutes'`,
                [domain]
              );
              count = Math.max(count, Number(domRows[0]?.cnt) || 0);
            } catch {
              // fallback to memory count
            }
          }
          return count;
        };

        const currentLeadDomain = String(run.queue[run.cursor]?.email || '').split('@')[1]?.toLowerCase() || '';
        const currentDomainCount = await getDomainHourlyCount(currentLeadDomain);
        if (currentDomainCount >= maxPerDomainPerHour) {
          // Look ahead for a lead belonging to a different, unthrottled domain and swap it into the current slot
          let swappedIndex = -1;
          const scanLimit = Math.min(run.queue.length, run.cursor + 120);
          for (let look = run.cursor + 1; look < scanLimit; look++) {
            const candDomain = String(run.queue[look]?.email || '').split('@')[1]?.toLowerCase() || '';
            if (candDomain && candDomain !== currentLeadDomain) {
              const candCount = await getDomainHourlyCount(candDomain);
              if (candCount < maxPerDomainPerHour) {
                swappedIndex = look;
                break;
              }
            }
          }
          if (swappedIndex > run.cursor) {
            const temp = run.queue[run.cursor];
            run.queue[run.cursor] = run.queue[swappedIndex];
            run.queue[swappedIndex] = temp;
          } else {
            // All remaining leads belong to throttled domain(s); log once and pause safely to avoid tripping university spam filters
            run.status = 'Paused';
            run.updatedAt = new Date().toISOString();
            await persistCampaignStatusOnly(run.campaignId, 'Paused');
            const pauseKey = `domain-throttle:${currentLeadDomain}:${new Date().toISOString().slice(0, 13)}`;
            recordCampaignPauseLog(
              run,
              pauseKey,
              `Domain Throttle (@${currentLeadDomain})`,
              'Anti-Spam Guardrail',
              `Hourly domain cap (${maxPerDomainPerHour}/hr) reached for @${currentLeadDomain} and no other unthrottled domains remain in queue. Paused to prevent university/corporate burst filtering; resume in ~60 min.`
            );
            return;
          }
        }
      }

      const lead = run.queue[run.cursor];
      const leadEmail = String(lead.email || '').trim();
      const leadDomain = leadEmail.split('@')[1]?.toLowerCase() || '';
      const leadName = [lead.firstName, lead.lastName].filter(Boolean).join(' ') || leadEmail;
      const senderEmail = chosenQuota.email;
      const variant = activeVariants[run.cursor % activeVariants.length] || { label: 'A', subject: '', body: '' };
      const subjectRaw = variant.subject || run.title || 'Hello {{firstName}}';
      const htmlRaw = formatBodyToHtml(variant.body || '');

      run.leadStatuses[leadEmail] = { status: 'sending', sender: senderEmail, variant: variant.label };
      run.updatedAt = new Date().toISOString();

      try {
        const result = await sendAndLogEmail(
          senderEmail,
          leadEmail,
          subjectRaw,
          htmlRaw,
          {
            firstName: lead.firstName || leadEmail.split('@')[0],
            lastName: lead.lastName || '',
            company: lead.company || '',
            jobTitle: lead.jobTitle || '',
            email: leadEmail
          },
          undefined,
          {
            plainTextOnly: Boolean(run.settings?.plainTextOnly),
            trackOpens: run.settings?.trackOpens !== false
          }
        );

        if (leadDomain) {
          const list = (recentDomainSendTimestamps.get(leadDomain) || []).filter((ts) => ts >= Date.now() - 3600_000);
          list.push(Date.now());
          recentDomainSendTimestamps.set(leadDomain, list);
        }

        run.sent += 1;
        run.pending = Math.max(0, run.queue.length - (run.cursor + 1));
        const nowIso = new Date().toISOString();
        const sendDateUtc = getUtcDateKey(new Date(nowIso));
        const resolvedSubject = applyMergeTags(subjectRaw, lead);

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
          subject: resolvedSubject,
          status: 'sent',
          messageId: result.messageId,
          smtpResponse: result.smtpResponse
        });

        if (dbConnected) {
          try {
            await pool.query(
              `INSERT INTO campaign_sends (campaign_id, lead_email, sender_email, subject, body, status, message_id, smtp_response)
               VALUES ($1, $2, $3, $4, $5, 'sent', $6, $7)`,
              [run.campaignId, leadEmail, senderEmail, resolvedSubject, htmlRaw, result.messageId || null, result.smtpResponse || '250 OK']
            );
            await pool.query(
              `UPDATE campaign_leads SET status = 'sent', sent_at = CURRENT_TIMESTAMP
               WHERE campaign_id = $1 AND LOWER(email) = LOWER($2)`,
              [run.campaignId, leadEmail]
            );
            await pool.query(
              `INSERT INTO email_events (message_id, recipient, event_type, detail) VALUES ($1, $2, 'sent', $3)`,
              [result.messageId, leadEmail, `Campaign: ${run.title} (Step 1, Variant ${variant.label}) | SMTP: ${result.smtpResponse || '250 OK'}`]
            );
            await pool.query(
              `UPDATE sending_inboxes
               SET sent_today = CASE WHEN last_reset_date = $2 THEN COALESCE(sent_today, 0) + 1 ELSE 1 END,
                   last_reset_date = $2
               WHERE LOWER(email) = LOWER($1)`,
              [senderEmail, sendDateUtc]
            );
          } catch {
            // non-fatal analytics update
          }
        } else {
          memoryCampaignSends.unshift({
            campaign_id: run.campaignId,
            lead_email: leadEmail,
            sender_email: senderEmail,
            subject: resolvedSubject,
            status: 'sent',
            message_id: result.messageId,
            smtp_response: result.smtpResponse,
            created_at: nowIso
          });
          const memInbox = memoryInboxes.find((i) => i.email.toLowerCase() === senderEmail.toLowerCase());
          if (memInbox) {
            if (memInbox.last_reset_date !== sendDateUtc) {
              memInbox.sent_today = 1;
              memInbox.last_reset_date = sendDateUtc;
            } else {
              memInbox.sent_today = (Number(memInbox.sent_today) || 0) + 1;
            }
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

        const resolvedFailedSubject = applyMergeTags(subjectRaw, lead);
        if (dbConnected) {
          try {
            await pool.query(
              `INSERT INTO campaign_sends (campaign_id, lead_email, sender_email, subject, body, status, error_message)
               VALUES ($1, $2, $3, $4, $5, 'failed', $6)`,
              [run.campaignId, leadEmail, senderEmail, resolvedFailedSubject, htmlRaw, errMsg]
            );
            await pool.query(
              `UPDATE campaign_leads SET status = 'failed' WHERE campaign_id = $1 AND LOWER(email) = LOWER($2)`,
              [run.campaignId, leadEmail]
            );
          } catch {
            // non-fatal failure log update
          }
        } else {
          memoryCampaignSends.unshift({
            campaign_id: run.campaignId,
            lead_email: leadEmail,
            sender_email: senderEmail,
            subject: resolvedFailedSubject,
            status: 'failed',
            error_message: errMsg,
            created_at: nowIso
          });
        }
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
      await persistCampaignStatusOnly(run.campaignId, 'Completed');
      console.log(`[Campaign] '${run.title}' completed -> Sent: ${run.sent}, Failed: ${run.failed}`);
    }
  } finally {
    run.isProcessing = false;
  }
}

async function initDatabase() {
  const maxAttempts = isProduction ? 5 : 1;
  let lastErr: any = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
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
            id VARCHAR(255) PRIMARY KEY,
            title VARCHAR(255),
            name VARCHAR(255),
            subject TEXT,
            body TEXT,
            status VARCHAR(50) DEFAULT 'Draft',
            daily_limit INT DEFAULT 50,
            data TEXT,
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
          );

          ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS title VARCHAR(255);
          ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS name VARCHAR(255);
          ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS subject TEXT;
          ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS body TEXT;
          ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS daily_limit INT DEFAULT 50;
          ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Draft';
          ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS data TEXT;
          ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;
          ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;

          CREATE TABLE IF NOT EXISTS campaign_leads (
            id SERIAL PRIMARY KEY,
            campaign_id VARCHAR(255),
            email VARCHAR(320) NOT NULL,
            first_name VARCHAR(255),
            last_name VARCHAR(255),
            company VARCHAR(255),
            job_title VARCHAR(255),
            status VARCHAR(50) DEFAULT 'pending',
            sent_at TIMESTAMPTZ,
            UNIQUE(campaign_id, email)
          );

          CREATE TABLE IF NOT EXISTS campaign_sends (
            id SERIAL PRIMARY KEY,
            campaign_id VARCHAR(255),
            lead_email VARCHAR(320) NOT NULL,
            sender_email VARCHAR(255) NOT NULL,
            subject TEXT,
            body TEXT,
            status VARCHAR(50) DEFAULT 'sent',
            message_id VARCHAR(255),
            smtp_response TEXT,
            error_message TEXT,
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
          );

          CREATE TABLE IF NOT EXISTS campaign_events (
            id SERIAL PRIMARY KEY,
            campaign_id VARCHAR(255),
            email VARCHAR(320) NOT NULL,
            event_type VARCHAR(50) NOT NULL,
            detail TEXT,
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
          );

          CREATE TABLE IF NOT EXISTS campaign_contacts (
            id SERIAL PRIMARY KEY,
            campaign_id VARCHAR(255),
            contact_id INT REFERENCES contacts(id) ON DELETE SET NULL,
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
            campaign_id VARCHAR(255),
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

          DO $$
          DECLARE
            camp_id_type text;
            child_col_type text;
            fk RECORD;
            child_tbl text;
            fk_name text;
          BEGIN
            -- Relax legacy NOT NULL constraints on campaigns so upserts never fail
            BEGIN ALTER TABLE campaigns ALTER COLUMN name DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END;
            BEGIN ALTER TABLE campaigns ALTER COLUMN title DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END;
            BEGIN ALTER TABLE campaigns ALTER COLUMN subject DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END;
            BEGIN ALTER TABLE campaigns ALTER COLUMN body DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END;

            -- Inspect live campaigns.id data_type; safely convert legacy INTEGER/SERIAL to VARCHAR(255) without data loss
            SELECT data_type INTO camp_id_type
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'campaigns' AND column_name = 'id';

            IF camp_id_type IS NOT NULL AND camp_id_type NOT IN ('character varying', 'text') THEN
              -- Drop any foreign key constraints referencing campaigns(id) before changing column type
              FOR fk IN
                SELECT conrelid::regclass::text AS tbl_name, conname
                FROM pg_constraint
                WHERE contype = 'f'
                  AND confrelid = 'public.campaigns'::regclass
              LOOP
                EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', fk.tbl_name, fk.conname);
              END LOOP;

              ALTER TABLE campaigns ALTER COLUMN id DROP DEFAULT;
              ALTER TABLE campaigns ALTER COLUMN id TYPE VARCHAR(255) USING id::VARCHAR(255);
            END IF;

            -- Align every child table campaign_id column to VARCHAR(255)
            FOREACH child_tbl IN ARRAY ARRAY['campaign_leads', 'campaign_sends', 'campaign_events', 'campaign_contacts', 'scheduled_messages']
            LOOP
              SELECT data_type INTO child_col_type
              FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = child_tbl AND column_name = 'campaign_id';

              IF child_col_type IS NOT NULL AND child_col_type NOT IN ('character varying', 'text') THEN
                FOR fk IN
                  SELECT conname
                  FROM pg_constraint
                  WHERE contype = 'f'
                    AND conrelid = format('public.%I', child_tbl)::regclass
                    AND confrelid = 'public.campaigns'::regclass
                LOOP
                  EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', child_tbl, fk.conname);
                END LOOP;

                EXECUTE format('ALTER TABLE %I ALTER COLUMN campaign_id TYPE VARCHAR(255) USING campaign_id::VARCHAR(255)', child_tbl);
              END IF;

              -- Safely add foreign key constraint once types match
              fk_name := child_tbl || '_campaign_id_fkey';
              IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = fk_name AND conrelid = format('public.%I', child_tbl)::regclass
              ) THEN
                BEGIN
                  EXECUTE format(
                    'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE',
                    child_tbl, fk_name
                  );
                EXCEPTION WHEN OTHERS THEN
                  RAISE NOTICE 'Skipped FK % on %: %', fk_name, child_tbl, SQLERRM;
                END;
              END IF;
            END LOOP;
          END $$;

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

        CREATE TABLE IF NOT EXISTS email_aliases (
          id SERIAL PRIMARY KEY,
          alias_email VARCHAR(255) UNIQUE NOT NULL,
          target_account_email VARCHAR(255) NOT NULL,
          display_name VARCHAR(255),
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS unibox_folders (
          id SERIAL PRIMARY KEY,
          slug VARCHAR(120) UNIQUE NOT NULL,
          name VARCHAR(120) NOT NULL,
          color VARCHAR(32) DEFAULT 'blue',
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS inbox_folders (
          id SERIAL PRIMARY KEY,
          name VARCHAR(120) UNIQUE NOT NULL,
          color VARCHAR(32) DEFAULT 'blue',
          description TEXT DEFAULT '',
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS warmup_dispatches (
          id SERIAL PRIMARY KEY,
          message_id VARCHAR(255) NOT NULL,
          from_email VARCHAR(255) NOT NULL,
          to_email VARCHAR(255) NOT NULL,
          provider VARCHAR(60) DEFAULT 'Custom',
          subject TEXT,
          reply_template TEXT,
          thread_depth INT DEFAULT 1,
          should_reply BOOLEAN DEFAULT FALSE,
          due_at TIMESTAMPTZ NOT NULL,
          status VARCHAR(30) DEFAULT 'pending',
          placement VARCHAR(30),
          rescued BOOLEAN DEFAULT FALSE,
          replied BOOLEAN DEFAULT FALSE,
          detail TEXT,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          processed_at TIMESTAMPTZ
        );

        CREATE TABLE IF NOT EXISTS warmup_placement_tests (
          id SERIAL PRIMARY KEY,
          campaign_id VARCHAR(255),
          sender_email VARCHAR(255) NOT NULL,
          subject TEXT,
          copy_score INT DEFAULT 100,
          copy_warnings JSONB DEFAULT '[]'::jsonb,
          seed_results JSONB DEFAULT '[]'::jsonb,
          status VARCHAR(30) DEFAULT 'running',
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          completed_at TIMESTAMPTZ
        );
      `);

      // Seed default sending inboxes (Edward, Sara, Daniel)
      const accountsToSeed = getDefaultEnvAccounts();

      // Non-destructive column upgrades on sending_inboxes, warmup_seed_peers, and warmup_configs
      await client.query(`
        ALTER TABLE sending_inboxes ADD COLUMN IF NOT EXISTS security_mode VARCHAR(20);
        ALTER TABLE sending_inboxes ADD COLUMN IF NOT EXISTS folder_id INTEGER REFERENCES inbox_folders(id) ON DELETE SET NULL;

        ALTER TABLE warmup_seed_peers ADD COLUMN IF NOT EXISTS smtp_host VARCHAR(255);
        ALTER TABLE warmup_seed_peers ADD COLUMN IF NOT EXISTS smtp_port INT DEFAULT 465;
        ALTER TABLE warmup_seed_peers ADD COLUMN IF NOT EXISTS security_mode VARCHAR(20) DEFAULT 'SSL/TLS';
        ALTER TABLE warmup_seed_peers ADD COLUMN IF NOT EXISTS imap_host VARCHAR(255);
        ALTER TABLE warmup_seed_peers ADD COLUMN IF NOT EXISTS imap_port INT DEFAULT 993;
        ALTER TABLE warmup_seed_peers ADD COLUMN IF NOT EXISTS pass_encrypted TEXT;
        ALTER TABLE warmup_seed_peers ADD COLUMN IF NOT EXISTS daily_reply_limit INT DEFAULT 15;
        ALTER TABLE warmup_seed_peers ADD COLUMN IF NOT EXISTS replies_today INT DEFAULT 0;
        ALTER TABLE warmup_seed_peers ADD COLUMN IF NOT EXISTS last_reset_date VARCHAR(20);
        ALTER TABLE warmup_seed_peers ADD COLUMN IF NOT EXISTS last_test_ok BOOLEAN;
        ALTER TABLE warmup_seed_peers ADD COLUMN IF NOT EXISTS last_test_message TEXT;
        ALTER TABLE warmup_seed_peers ADD COLUMN IF NOT EXISTS last_tested_at TIMESTAMPTZ;

        ALTER TABLE warmup_configs ADD COLUMN IF NOT EXISTS inbox_landed INT DEFAULT 0;
        ALTER TABLE warmup_configs ADD COLUMN IF NOT EXISTS promotions_landed INT DEFAULT 0;
        ALTER TABLE warmup_configs ADD COLUMN IF NOT EXISTS spam_landed INT DEFAULT 0;
        ALTER TABLE warmup_configs ADD COLUMN IF NOT EXISTS readiness_status VARCHAR(30) DEFAULT 'warming_up';
        ALTER TABLE warmup_configs ADD COLUMN IF NOT EXISTS auto_shield_paused BOOLEAN DEFAULT FALSE;
        ALTER TABLE warmup_configs ADD COLUMN IF NOT EXISTS batch_id INT;
        ALTER TABLE warmup_configs ADD COLUMN IF NOT EXISTS graduated_at TIMESTAMPTZ;
        ALTER TABLE warmup_configs ADD COLUMN IF NOT EXISTS gmail_inbox_landed INT DEFAULT 0;
        ALTER TABLE warmup_configs ADD COLUMN IF NOT EXISTS gmail_promotions_landed INT DEFAULT 0;
        ALTER TABLE warmup_configs ADD COLUMN IF NOT EXISTS gmail_spam_landed INT DEFAULT 0;
        ALTER TABLE warmup_configs ADD COLUMN IF NOT EXISTS last_gmail_check_at TIMESTAMPTZ;

        CREATE TABLE IF NOT EXISTS warmup_batches (
          id SERIAL PRIMARY KEY,
          batch_number INT NOT NULL,
          name VARCHAR(120) NOT NULL,
          status VARCHAR(30) DEFAULT 'queued',
          source_folder_id INT,
          target_folder_id INT,
          target_folder_name VARCHAR(120),
          keep_warm_daily_target INT DEFAULT 5,
          started_at TIMESTAMPTZ,
          graduated_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS warmup_pipeline_settings (
          id INT PRIMARY KEY DEFAULT 1,
          batch_size INT DEFAULT 50,
          min_warmup_days INT DEFAULT 7,
          min_gmail_inbox_pct INT DEFAULT 90,
          max_gmail_spam_pct INT DEFAULT 0,
          min_gmail_checks INT DEFAULT 5,
          min_batch_pass_pct INT DEFAULT 90,
          auto_advance_next_batch BOOLEAN DEFAULT TRUE,
          keep_warm_daily_target INT DEFAULT 5,
          folder_name_prefix VARCHAR(60) DEFAULT 'Warmed Batch',
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        INSERT INTO warmup_pipeline_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
        CREATE INDEX IF NOT EXISTS idx_warmup_configs_batch_id ON warmup_configs (batch_id);

        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS flagged BOOLEAN DEFAULT FALSE;
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS pinned BOOLEAN DEFAULT FALSE;
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS important BOOLEAN DEFAULT FALSE;
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS category VARCHAR(20) DEFAULT 'primary';
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS snoozed_until TIMESTAMPTZ;
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS cc_emails TEXT;
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS in_reply_to VARCHAR(255);
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS references_header TEXT;
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS attachments_json JSONB DEFAULT '[]'::jsonb;
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS imap_uid INT;
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS imap_folder VARCHAR(255);
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS replied BOOLEAN DEFAULT FALSE;
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS raw_message_id VARCHAR(255);
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
        ALTER TABLE unibox_messages ADD COLUMN IF NOT EXISTS fingerprint VARCHAR(64);

        CREATE TABLE IF NOT EXISTS unibox_deleted_messages (
          id SERIAL PRIMARY KEY,
          account_email VARCHAR(255) NOT NULL,
          raw_message_id VARCHAR(255) NOT NULL,
          fingerprint VARCHAR(64),
          deleted_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(account_email, raw_message_id)
        );

        CREATE INDEX IF NOT EXISTS idx_unibox_acct_folder_date ON unibox_messages (LOWER(account_email), folder, date DESC);
        CREATE INDEX IF NOT EXISTS idx_unibox_thread_id ON unibox_messages (thread_id);
        CREATE INDEX IF NOT EXISTS idx_unibox_acct_raw_msg ON unibox_messages (LOWER(account_email), raw_message_id);
        CREATE INDEX IF NOT EXISTS idx_unibox_acct_fingerprint ON unibox_messages (LOWER(account_email), fingerprint);
        CREATE INDEX IF NOT EXISTS idx_unibox_trash_deleted_at ON unibox_messages (folder, deleted_at) WHERE folder = 'trash';
        CREATE INDEX IF NOT EXISTS idx_unibox_deleted_acct_raw ON unibox_deleted_messages (LOWER(account_email), raw_message_id);
        CREATE INDEX IF NOT EXISTS idx_unibox_deleted_acct_fp ON unibox_deleted_messages (LOWER(account_email), fingerprint);

        UPDATE unibox_messages
        SET raw_message_id = LEFT(SPLIT_PART(message_id, '::acct::', 1), 250)
        WHERE raw_message_id IS NULL;

        UPDATE unibox_messages
        SET deleted_at = COALESCE(date, CURRENT_TIMESTAMP)
        WHERE folder = 'trash' AND deleted_at IS NULL;
      `);

      for (const acc of accountsToSeed) {
        const pass = getMailPassword(acc.email);
        const encPass = pass ? encrypt(pass) : '';
        await client.query(`
          INSERT INTO sending_inboxes (sender_name, email, host, port, security_mode, user_name, pass_encrypted, imap_host, imap_port, daily_limit, sent_today, last_reset_date, warmup_active)
          VALUES ($1, $2, $3, $4, $5, $2, $6, $3, $7, 50, 0, CURRENT_DATE, TRUE)
          ON CONFLICT (email) DO NOTHING;
        `, [acc.name, acc.email, STALWART_HOST, STALWART_SMTP_PORT, SMTP_SECURE ? 'SSL/TLS' : 'STARTTLS', encPass, STALWART_IMAP_PORT]);
      }

      // One-time migration for legacy rows (where security_mode is NULL) to mail.myclass.website:587 STARTTLS, preserving existing passwords
      await client.query(`
        UPDATE sending_inboxes
        SET host = $1,
            port = $2,
            security_mode = $3,
            user_name = COALESCE(NULLIF(TRIM(user_name), ''), email)
        WHERE security_mode IS NULL;
      `, [STALWART_HOST, STALWART_SMTP_PORT, SMTP_SECURE ? 'SSL/TLS' : 'STARTTLS']);

        dbConnected = true;
        dbLastError = null;
        await seedWarmupDefaults(client);
        await backfillLegacyCampaignSends(client);
        console.log('PostgreSQL database schema and sending inboxes initialized successfully.');
        return;
      } finally {
        client.release();
      }
    } catch (err: any) {
      lastErr = err;
      dbConnected = false;
      dbLastError = err.message;
      if (isProduction && attempt < maxAttempts) {
        console.warn(`[Database] Init attempt ${attempt}/${maxAttempts} failed (${err.message}). Retrying in 2s...`);
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
    }
  }

  if (isProduction) {
    console.error('CRITICAL: Failed to connect or initialize PostgreSQL database:', lastErr?.message, lastErr?.detail || '');
    process.exit(1);
  }
  console.warn(`[Database] PostgreSQL unavailable in dev/preview (${lastErr?.message}). Using in-memory fallback.`);
  if (memoryInboxes.length === 0) {
    getDefaultEnvAccounts().forEach((acc, idx) => {
      const pass = getMailPassword(acc.email);
      memoryInboxes.push({
        id: idx + 1,
        sender_name: acc.name,
        email: acc.email,
        host: STALWART_HOST,
        port: STALWART_SMTP_PORT,
        security_mode: SMTP_SECURE ? 'SSL/TLS' : 'STARTTLS',
        user_name: acc.email,
        user: acc.email,
        pass_encrypted: pass ? encrypt(pass) : '',
        imap_host: STALWART_HOST,
        imap_port: STALWART_IMAP_PORT,
        daily_limit: 50,
        sent_today: 0,
        last_reset_date: getUtcDateKey(),
        warmup_active: true
      });
    });
  }
  seedWarmupMemoryDefaults();
}

async function getConfiguredAliases(): Promise<Array<{ id: number; alias_email: string; target_account_email: string; display_name?: string }>> {
  if (dbConnected) {
    try {
      const { rows } = await pool.query('SELECT id, alias_email, target_account_email, display_name FROM email_aliases ORDER BY id ASC');
      return rows;
    } catch {
      return [];
    }
  }
  return [...memoryAliases];
}

function extractAddressesFromHeaderValue(val: any): string[] {
  if (!val) return [];
  const rawList: string[] = [];
  if (typeof val === 'string') {
    rawList.push(val);
  } else if (Array.isArray(val)) {
    for (const item of val) {
      if (typeof item === 'string') rawList.push(item);
      else if (item?.address) rawList.push(String(item.address));
      else if (item?.text) rawList.push(String(item.text));
      else if (Array.isArray(item?.value)) {
        item.value.forEach((v: any) => { if (v?.address) rawList.push(String(v.address)); });
      }
    }
  } else if (typeof val === 'object') {
    if (Array.isArray(val.value)) {
      val.value.forEach((v: any) => { if (v?.address) rawList.push(String(v.address)); });
    } else if (val.address) {
      rawList.push(String(val.address));
    } else if (val.text) {
      rawList.push(String(val.text));
    }
  }
  const emails: string[] = [];
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  for (const str of rawList) {
    const matches = str.match(emailRegex);
    if (matches) {
      for (const m of matches) {
        const cleaned = m.trim().toLowerCase();
        if (!emails.includes(cleaned)) emails.push(cleaned);
      }
    }
  }
  return emails;
}

function resolveDeliveredRecipient(parsed: any, primaryAccountEmail: string, knownAliasEmails: Set<string>): string {
  const primaryLower = primaryAccountEmail.trim().toLowerCase();
  const primaryDomain = primaryLower.split('@')[1] || '';
  const primaryLocal = primaryLower.split('@')[0] || '';

  const headers = parsed?.headers;
  const headerCandidates = [
    ...extractAddressesFromHeaderValue(headers?.get?.('x-original-to')),
    ...extractAddressesFromHeaderValue(headers?.get?.('delivered-to')),
    ...extractAddressesFromHeaderValue(headers?.get?.('envelope-to')),
    ...extractAddressesFromHeaderValue(headers?.get?.('x-forwarded-to')),
    ...extractAddressesFromHeaderValue(parsed?.to),
    ...extractAddressesFromHeaderValue(parsed?.cc)
  ];

  // 1. Exact match against a user-configured alias
  for (const addr of headerCandidates) {
    if (addr !== primaryLower && knownAliasEmails.has(addr)) {
      return addr;
    }
  }

  // 2. Plus-addressed alias (e.g. edward+promo@myclass.website)
  for (const addr of headerCandidates) {
    if (addr !== primaryLower && primaryLocal && primaryDomain && addr.startsWith(`${primaryLocal}+`) && addr.endsWith(`@${primaryDomain}`)) {
      return addr;
    }
  }

  // 3. Any other address on the same domain (or in X-Original-To / Delivered-To) that differs from the primary mailbox
  const directDeliveryHeaders = [
    ...extractAddressesFromHeaderValue(headers?.get?.('x-original-to')),
    ...extractAddressesFromHeaderValue(headers?.get?.('envelope-to')),
    ...extractAddressesFromHeaderValue(headers?.get?.('delivered-to')),
    ...extractAddressesFromHeaderValue(headers?.get?.('x-forwarded-to'))
  ];
  for (const addr of directDeliveryHeaders) {
    if (addr !== primaryLower) {
      return addr;
    }
  }

  for (const addr of headerCandidates) {
    if (addr !== primaryLower && primaryDomain && addr.endsWith(`@${primaryDomain}`)) {
      return addr;
    }
  }

  return headerCandidates[0] || primaryAccountEmail;
}

function buildScopedUniboxMessageId(rawMessageId: string, accountEmail: string, folder: string): string {
  const cleanRaw = String(rawMessageId || '').trim();
  if (cleanRaw.includes('::acct::')) return cleanRaw.slice(0, 250);
  const suffix = `::acct::${accountEmail.trim().toLowerCase()}::${folder.trim().toLowerCase()}`;
  const full = `${cleanRaw}${suffix}`;
  if (full.length <= 250) return full;
  const hash = crypto.createHash('sha256').update(cleanRaw).digest('hex').slice(0, 48);
  return `hash-${hash}${suffix}`.slice(0, 250);
}

function extractRawMessageId(storedMessageId: string, threadId?: string | null, storedRawMessageId?: string | null): string {
  const explicitRaw = String(storedRawMessageId || '').trim();
  if (explicitRaw && !explicitRaw.includes('::acct::')) return explicitRaw;
  const s = String(storedMessageId || '').trim();
  if (s) {
    const idx = s.indexOf('::acct::');
    const stripped = idx >= 0 ? s.slice(0, idx) : s;
    if (stripped) return stripped;
  }
  if (threadId && !String(threadId).includes('::acct::')) return String(threadId).trim();
  return '';
}

function computeUniboxFingerprint(
  accountEmail: string,
  senderEmail: string,
  subject: string,
  date: Date | string | null | undefined,
  bodyText?: string | null
): string {
  const acct = String(accountEmail || '').trim().toLowerCase();
  const sender = String(senderEmail || '').trim().toLowerCase();
  const subj = String(subject || '').trim().toLowerCase().slice(0, 200);
  const ts = date ? new Date(date).getTime() : 0;
  const secBucket = Number.isFinite(ts) && ts > 0 ? Math.floor(ts / 1000) : 0;
  const snip = String(bodyText || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 120);
  return crypto.createHash('sha1').update(`${acct}|${sender}|${subj}|${secBucket}|${snip}`).digest('hex');
}

function inferAccountProvider(email: string, host?: string | null, imapHost?: string | null): 'gmail' | 'yahoo' | 'outlook' | 'custom' {
  const e = String(email || '').trim().toLowerCase();
  const h = `${String(host || '').toLowerCase()} ${String(imapHost || '').toLowerCase()}`;
  if (e.endsWith('@gmail.com') || e.endsWith('@googlemail.com') || h.includes('gmail.com')) return 'gmail';
  if (e.endsWith('@yahoo.com') || e.endsWith('@ymail.com') || e.endsWith('@rocketmail.com') || h.includes('mail.yahoo.com')) return 'yahoo';
  if (
    e.endsWith('@outlook.com') ||
    e.endsWith('@hotmail.com') ||
    e.endsWith('@live.com') ||
    e.endsWith('@msn.com') ||
    h.includes('office365.com') ||
    h.includes('outlook.com')
  ) {
    return 'outlook';
  }
  return 'custom';
}

function normalizeSubjectForThread(subject: string): string {
  return String(subject || '')
    .replace(/^(\s*(re|fwd|fw|aw|sv|antw)\s*:\s*)+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function computeThreadKey(parsed: any, subject: string, accountEmail: string, fallbackMsgId: string): string {
  const refs = Array.isArray(parsed?.references)
    ? parsed.references.filter(Boolean).map((r: any) => String(r).trim())
    : typeof parsed?.references === 'string' && parsed.references.trim()
      ? parsed.references.trim().split(/\s+/).filter(Boolean)
      : [];
  if (refs.length > 0) return refs[0].slice(0, 240);
  const inReply = String(parsed?.inReplyTo || '').trim();
  if (inReply) return inReply.slice(0, 240);
  const normSubj = normalizeSubjectForThread(subject);
  if (normSubj && normSubj !== 'no subject') {
    const hash = crypto
      .createHash('sha1')
      .update(`${String(accountEmail || '').toLowerCase()}::${normSubj}`)
      .digest('hex')
      .slice(0, 20);
    return `subj-${hash}`;
  }
  return String(fallbackMsgId || '').slice(0, 240);
}

function classifyMessageCategory(parsed: any, fromEmail: string, subject: string): 'primary' | 'other' {
  const fromLower = String(fromEmail || '').toLowerCase();
  const subjLower = String(subject || '').toLowerCase();
  // Keep university, government, consular, visa, and portal emails in Primary
  if (
    /\.(edu|ac\.[a-z]{2}|gov|gouv\.[a-z]{2}|diplo\.de)\b/i.test(fromLower) ||
    /(univ|university|college|moodle|admission|application|visa|consular|auslandsportal|embassy|portal|verification|security code|otp|password|invoice|receipt)/i.test(
      `${fromLower} ${subjLower}`
    )
  ) {
    return 'primary';
  }
  const headersMap = parsed?.headers;
  const getHeader = (name: string) => {
    if (!headersMap) return '';
    if (typeof headersMap.get === 'function') return String(headersMap.get(name) || '');
    return String(headersMap[name] || '');
  };
  const listUnsub = getHeader('list-unsubscribe');
  const precedence = getHeader('precedence').toLowerCase();
  const autoSubmitted = getHeader('auto-submitted').toLowerCase();
  if (
    listUnsub ||
    precedence.includes('bulk') ||
    precedence.includes('list') ||
    (autoSubmitted && autoSubmitted !== 'no') ||
    /^(newsletter|marketing|promo|promotions|deals|digest|updates|notifications)@/i.test(fromLower)
  ) {
    return 'other';
  }
  return 'primary';
}

function extractAttachmentMetadata(parsed: any): Array<{ filename: string; contentType: string; size: number; partIndex: number }> {
  if (!Array.isArray(parsed?.attachments)) return [];
  const list: Array<{ filename: string; contentType: string; size: number; partIndex: number }> = [];
  parsed.attachments.forEach((att: any, idx: number) => {
    const ctype = String(att?.contentType || 'application/octet-stream');
    if (/(delivery-status|rfc822-headers)/i.test(ctype)) return;
    if (att?.contentDisposition === 'inline' && !att?.filename && Number(att?.size || 0) < 4096) return;
    const filename = String(att?.filename || `attachment-${idx + 1}`).replace(/[^\w.\- ()]/g, '_').slice(0, 140);
    list.push({
      filename,
      contentType: ctype.slice(0, 120),
      size: Number(att?.size || (Buffer.isBuffer(att?.content) ? att.content.length : 0)) || 0,
      partIndex: idx
    });
  });
  return list;
}

async function upsertUniboxMessage(msg: {
  message_id: string;
  thread_id: string;
  sender_email: string;
  sender_name?: string | null;
  recipient_email: string;
  cc_emails?: string | null;
  subject: string;
  body_html: string;
  body_text: string;
  direction: 'inbound' | 'outbound';
  folder: string;
  account_email: string;
  date: Date;
  unread: boolean;
  flagged?: boolean;
  pinned?: boolean;
  important?: boolean;
  category?: 'primary' | 'other';
  in_reply_to?: string | null;
  references_header?: string | null;
  attachments_json?: Array<{ filename: string; contentType: string; size: number; partIndex: number }>;
  imap_uid?: number | null;
  imap_folder?: string | null;
  replied?: boolean;
}, updateUnreadOnConflict: boolean) {
  const rawMessageId = extractRawMessageId(msg.message_id, msg.thread_id).slice(0, 250);
  const acctLower = String(msg.account_email || '').trim().toLowerCase();
  const scopedMessageId = buildScopedUniboxMessageId(rawMessageId, msg.account_email, msg.folder);
  const preservedThreadId = (msg.thread_id && !msg.thread_id.includes('::acct::') ? msg.thread_id : rawMessageId).slice(0, 250);
  const fingerprint = computeUniboxFingerprint(msg.account_email, msg.sender_email, msg.subject, msg.date, msg.body_text);
  const senderName = msg.sender_name ? String(msg.sender_name).trim().slice(0, 250) : null;
  const ccEmails = msg.cc_emails ? String(msg.cc_emails).trim().slice(0, 1000) : null;
  const category = msg.category === 'other' ? 'other' : 'primary';
  const attachmentsJson = Array.isArray(msg.attachments_json) ? msg.attachments_json : [];
  const deletedAtVal = msg.folder === 'trash' ? new Date() : null;
  const syncableFolders = new Set(['inbox', 'sent', 'spam', 'drafts']);

  if (dbConnected) {
    // 1. Never re-import permanently deleted messages (tombstone protection)
    if (acctLower && (rawMessageId || fingerprint)) {
      const { rows: tombRows } = await pool.query(
        `SELECT 1 FROM unibox_deleted_messages
         WHERE LOWER(account_email) = $1
           AND (($2 <> '' AND raw_message_id = $2) OR ($3 <> '' AND fingerprint = $3))
         LIMIT 1`,
        [acctLower, rawMessageId, fingerprint]
      );
      if (tombRows.length > 0) return;

      // 2. Check if this email already exists in a user-managed folder (trash, archive, custom folder)
      //    so Sync NEVER resurrects deleted emails back to Inbox/Spam or duplicates them in Trash.
      const { rows: existingRows } = await pool.query(
        `SELECT id, folder, message_id FROM unibox_messages
         WHERE LOWER(account_email) = $1
           AND (message_id = $2 OR ($3 <> '' AND raw_message_id = $3) OR ($4 <> '' AND fingerprint = $4))
         LIMIT 5`,
        [acctLower, scopedMessageId, rawMessageId, fingerprint]
      );
      if (existingRows.length > 0) {
        const protectedRow = existingRows.find((r: any) => !syncableFolders.has(String(r.folder || '').toLowerCase()));
        if (protectedRow) {
          if (String(protectedRow.folder || '').toLowerCase() === msg.folder.toLowerCase()) {
            await pool.query(
              `UPDATE unibox_messages
               SET imap_uid = COALESCE($1, imap_uid),
                   imap_folder = COALESCE($2, imap_folder),
                   raw_message_id = COALESCE(NULLIF($3, ''), raw_message_id),
                   fingerprint = COALESCE(NULLIF($4, ''), fingerprint)
               WHERE id = $5`,
              [msg.imap_uid ?? null, msg.imap_folder ? String(msg.imap_folder).slice(0, 250) : null, rawMessageId, fingerprint, protectedRow.id]
            );
          }
          return;
        }
        // Prevent duplicate insert when a legacy row with a different scoped message_id already exists in the same folder
        const sameFolderRow = existingRows.find(
          (r: any) => String(r.folder || '').toLowerCase() === msg.folder.toLowerCase() && r.message_id !== scopedMessageId
        );
        if (sameFolderRow) {
          await pool.query(
            `UPDATE unibox_messages
             SET imap_uid = COALESCE($1, imap_uid),
                 imap_folder = COALESCE($2, imap_folder),
                 raw_message_id = COALESCE(NULLIF($3, ''), raw_message_id),
                 fingerprint = COALESCE(NULLIF($4, ''), fingerprint),
                 unread = CASE WHEN $5 THEN $6 ELSE unread END
             WHERE id = $7`,
            [
              msg.imap_uid ?? null,
              msg.imap_folder ? String(msg.imap_folder).slice(0, 250) : null,
              rawMessageId,
              fingerprint,
              updateUnreadOnConflict,
              msg.unread,
              sameFolderRow.id
            ]
          );
          return;
        }
      }
    }

    const conflictClause = updateUnreadOnConflict
      ? `ON CONFLICT (message_id) DO UPDATE SET
          unread = EXCLUDED.unread,
          flagged = COALESCE(EXCLUDED.flagged, unibox_messages.flagged),
          sender_name = COALESCE(NULLIF(EXCLUDED.sender_name, ''), unibox_messages.sender_name),
          cc_emails = COALESCE(NULLIF(EXCLUDED.cc_emails, ''), unibox_messages.cc_emails),
          imap_uid = COALESCE(EXCLUDED.imap_uid, unibox_messages.imap_uid),
          imap_folder = COALESCE(EXCLUDED.imap_folder, unibox_messages.imap_folder),
          raw_message_id = COALESCE(NULLIF(EXCLUDED.raw_message_id, ''), unibox_messages.raw_message_id),
          fingerprint = COALESCE(NULLIF(EXCLUDED.fingerprint, ''), unibox_messages.fingerprint),
          deleted_at = COALESCE(unibox_messages.deleted_at, EXCLUDED.deleted_at),
          attachments_json = CASE
            WHEN jsonb_array_length(COALESCE(EXCLUDED.attachments_json, '[]'::jsonb)) > 0 THEN EXCLUDED.attachments_json
            ELSE unibox_messages.attachments_json
          END,
          folder = CASE
            WHEN unibox_messages.folder NOT IN ('inbox', 'sent', 'spam', 'drafts') THEN unibox_messages.folder
            ELSE EXCLUDED.folder
          END,
          recipient_email = EXCLUDED.recipient_email,
          body_text = CASE
            WHEN LENGTH(COALESCE(EXCLUDED.body_text, '')) > LENGTH(COALESCE(unibox_messages.body_text, ''))
            THEN EXCLUDED.body_text
            ELSE unibox_messages.body_text
          END`
      : `ON CONFLICT (message_id) DO UPDATE SET
          sender_name = COALESCE(NULLIF(EXCLUDED.sender_name, ''), unibox_messages.sender_name),
          cc_emails = COALESCE(NULLIF(EXCLUDED.cc_emails, ''), unibox_messages.cc_emails),
          imap_uid = COALESCE(EXCLUDED.imap_uid, unibox_messages.imap_uid),
          imap_folder = COALESCE(EXCLUDED.imap_folder, unibox_messages.imap_folder),
          raw_message_id = COALESCE(NULLIF(EXCLUDED.raw_message_id, ''), unibox_messages.raw_message_id),
          fingerprint = COALESCE(NULLIF(EXCLUDED.fingerprint, ''), unibox_messages.fingerprint),
          deleted_at = COALESCE(unibox_messages.deleted_at, EXCLUDED.deleted_at),
          attachments_json = CASE
            WHEN jsonb_array_length(COALESCE(EXCLUDED.attachments_json, '[]'::jsonb)) > 0 THEN EXCLUDED.attachments_json
            ELSE unibox_messages.attachments_json
          END,
          folder = CASE
            WHEN unibox_messages.folder NOT IN ('inbox', 'sent', 'spam', 'drafts') THEN unibox_messages.folder
            ELSE EXCLUDED.folder
          END,
          recipient_email = EXCLUDED.recipient_email,
          body_text = CASE
            WHEN LENGTH(COALESCE(EXCLUDED.body_text, '')) > LENGTH(COALESCE(unibox_messages.body_text, ''))
            THEN EXCLUDED.body_text
            ELSE unibox_messages.body_text
          END`;
    await pool.query(
      `INSERT INTO unibox_messages (
         message_id, thread_id, sender_email, sender_name, recipient_email, cc_emails,
         subject, body_html, body_text, direction, folder, account_email, date, unread,
         flagged, pinned, important, category, in_reply_to, references_header,
         attachments_json, imap_uid, imap_folder, replied, raw_message_id, deleted_at, fingerprint
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21::jsonb, $22, $23, $24, $25, $26, $27)
       ${conflictClause}`,
      [
        scopedMessageId,
        preservedThreadId,
        msg.sender_email,
        senderName,
        msg.recipient_email,
        ccEmails,
        msg.subject,
        msg.body_html,
        msg.body_text,
        msg.direction,
        msg.folder,
        msg.account_email,
        msg.date,
        msg.unread,
        Boolean(msg.flagged),
        Boolean(msg.pinned),
        Boolean(msg.important),
        category,
        msg.in_reply_to ? String(msg.in_reply_to).slice(0, 250) : null,
        msg.references_header ? String(msg.references_header).slice(0, 2000) : null,
        JSON.stringify(attachmentsJson),
        msg.imap_uid ?? null,
        msg.imap_folder ? String(msg.imap_folder).slice(0, 250) : null,
        Boolean(msg.replied),
        rawMessageId || null,
        deletedAtVal,
        fingerprint
      ]
    );
    return;
  }

  // In-memory fallback (preview/dev when PostgreSQL is unavailable)
  if (
    (rawMessageId && memoryDeletedUniboxKeys.has(`${acctLower}::${rawMessageId}`)) ||
    (fingerprint && memoryDeletedUniboxFingerprints.has(`${acctLower}::${fingerprint}`))
  ) {
    return;
  }

  const matchesMsg = (m: any) => {
    if (String(m.account_email || '').trim().toLowerCase() !== acctLower) return false;
    if (m.message_id === scopedMessageId) return true;
    const mRaw = extractRawMessageId(m.message_id, m.thread_id, m.raw_message_id);
    if (rawMessageId && mRaw === rawMessageId) return true;
    if (fingerprint && m.fingerprint && m.fingerprint === fingerprint) return true;
    return false;
  };

  const existingMatches = memoryUniboxMessages.filter(matchesMsg);
  const protectedExisting = existingMatches.find((m) => !syncableFolders.has(String(m.folder || '').toLowerCase()));
  if (protectedExisting) {
    if (String(protectedExisting.folder || '').toLowerCase() === msg.folder.toLowerCase()) {
      if (msg.imap_uid != null) protectedExisting.imap_uid = msg.imap_uid;
      if (msg.imap_folder) protectedExisting.imap_folder = msg.imap_folder;
      protectedExisting.raw_message_id = rawMessageId || protectedExisting.raw_message_id;
      protectedExisting.fingerprint = fingerprint || protectedExisting.fingerprint;
    }
    return;
  }

  const existing = existingMatches[0];
  if (existing) {
    if (syncableFolders.has(String(existing.folder || '').toLowerCase())) {
      existing.folder = msg.folder;
      if (msg.folder === 'trash' && !existing.deleted_at) existing.deleted_at = new Date().toISOString();
    }
    if (senderName) existing.sender_name = senderName;
    if (ccEmails) existing.cc_emails = ccEmails;
    if (attachmentsJson.length > 0) existing.attachments_json = attachmentsJson;
    if (msg.imap_uid != null) existing.imap_uid = msg.imap_uid;
    if (msg.imap_folder) existing.imap_folder = msg.imap_folder;
    existing.raw_message_id = rawMessageId || existing.raw_message_id;
    existing.fingerprint = fingerprint || existing.fingerprint;
    existing.recipient_email = msg.recipient_email;
    if ((msg.body_text || '').length > (existing.body_text || '').length) {
      existing.body_text = msg.body_text;
    }
    if (updateUnreadOnConflict) {
      existing.unread = msg.unread;
      if (typeof msg.flagged === 'boolean') existing.flagged = msg.flagged;
    }
  } else {
    memoryUniboxMessages.unshift({
      id: memoryUniboxMessages.length ? Math.max(...memoryUniboxMessages.map((m) => Number(m.id) || 0)) + 1 : 1,
      ...msg,
      sender_name: senderName,
      cc_emails: ccEmails,
      flagged: Boolean(msg.flagged),
      pinned: Boolean(msg.pinned),
      important: Boolean(msg.important),
      category,
      snoozed_until: null,
      attachments_json: attachmentsJson,
      replied: Boolean(msg.replied),
      message_id: scopedMessageId,
      raw_message_id: rawMessageId || null,
      fingerprint,
      deleted_at: deletedAtVal ? deletedAtVal.toISOString() : null,
      thread_id: preservedThreadId,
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
async function sendAndLogEmail(
  senderEmail: string,
  recipientEmail: string,
  subjectRaw: string,
  htmlRaw: string,
  mergeData: any = {},
  fromAliasEmail?: string,
  options: {
    plainTextOnly?: boolean;
    trackOpens?: boolean;
    cc?: string;
    bcc?: string;
    inReplyTo?: string;
    references?: string;
    threadId?: string;
    attachments?: Array<{ filename: string; contentType?: string; contentBase64: string }>;
  } = {}
) {
  let inbox: any = null;
  if (dbConnected) {
    try {
      const { rows } = await pool.query('SELECT * FROM sending_inboxes WHERE LOWER(email) = LOWER($1)', [senderEmail]);
      inbox = rows[0];
    } catch {
      // ignore
    }
  } else {
    inbox = memoryInboxes.find((i) => i.email.toLowerCase() === String(senderEmail || '').toLowerCase()) || null;
  }

  const accountEmail = inbox?.email || senderEmail || 'edward@myclass.website';
  const authUser = inbox?.user_name || accountEmail;
  const effectiveFrom = (fromAliasEmail && fromAliasEmail.includes('@')) ? fromAliasEmail.trim() : accountEmail;
  let pass = '';
  if (inbox?.pass_encrypted) {
    pass = decrypt(inbox.pass_encrypted);
  }
  if (!pass) {
    pass = getMailPassword(accountEmail) || getMailPassword(authUser);
  }

  if (!pass) {
    throw new Error(`Missing mailbox password for ${accountEmail}. Configure the matching MAIL_PASS_* environment variable on the backend.`);
  }

  // Parse spintax and merge tags
  const subject = applyMergeTags(subjectRaw, mergeData);
  const html = applyMergeTags(htmlRaw, mergeData);
  const text = htmlToPlainText(html);
  const plainTextOnly = Boolean(options?.plainTextOnly);
  const senderDomain = effectiveFrom.split('@')[1] || 'myclass.website';
  const generatedMessageId = `<${crypto.randomUUID()}@${senderDomain}>`;

  // Validate optional attachments (max 10 MB decoded total)
  const compiledAttachments: Array<{ filename: string; content: Buffer; contentType: string }> = [];
  const attachmentMeta: Array<{ filename: string; contentType: string; size: number; partIndex: number }> = [];
  if (Array.isArray(options?.attachments) && options.attachments.length > 0) {
    let totalBytes = 0;
    for (let i = 0; i < Math.min(options.attachments.length, 10); i++) {
      const att = options.attachments[i];
      if (!att?.filename || !att?.contentBase64) continue;
      const safeName = String(att.filename).replace(/[^\w.\- ()]/g, '_').slice(0, 140);
      const buf = Buffer.from(String(att.contentBase64).replace(/^data:[^;]+;base64,/, ''), 'base64');
      totalBytes += buf.length;
      if (totalBytes > 10 * 1024 * 1024) {
        throw new Error('Total attachment size exceeds the 10 MB limit.');
      }
      const ctype = String(att.contentType || 'application/octet-stream').slice(0, 120);
      compiledAttachments.push({ filename: safeName, content: buf, contentType: ctype });
      attachmentMeta.push({ filename: safeName, contentType: ctype, size: buf.length, partIndex: i });
    }
  }

  const ccClean = options?.cc ? String(options.cc).trim() : '';
  const bccClean = options?.bcc ? String(options.bcc).trim() : '';

  const smtpHost = inbox?.host || STALWART_HOST;
  const smtpPort = Number(inbox?.port) || STALWART_SMTP_PORT;
  const smtpSecure = inbox?.security_mode
    ? String(inbox.security_mode).toUpperCase() === 'SSL/TLS'
    : smtpPort === 465;

  console.log(`[SMTP] Sending ${plainTextOnly ? 'PLAIN-TEXT' : 'HTML'} email from ${effectiveFrom} (auth: ${authUser}) to ${recipientEmail} via ${smtpHost}:${smtpPort} (${smtpSecure ? 'SSL/TLS' : 'STARTTLS'})`);

  const createSmtpTransporter = (userOverride?: string) =>
    nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      requireTLS: !smtpSecure,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: { user: userOverride || authUser, pass },
      tls: { rejectUnauthorized: false, servername: smtpHost }
    });

  const envelopeTo = [recipientEmail, ...(ccClean ? ccClean.split(',') : []), ...(bccClean ? bccClean.split(',') : [])]
    .map((s) => s.trim())
    .filter((s) => s.includes('@'));

  const mailOptions: any = {
    from: inbox?.sender_name && effectiveFrom.toLowerCase() === accountEmail.toLowerCase()
      ? `"${inbox.sender_name}" <${effectiveFrom}>`
      : effectiveFrom,
    replyTo: effectiveFrom,
    to: recipientEmail,
    ...(ccClean ? { cc: ccClean } : {}),
    ...(bccClean ? { bcc: bccClean } : {}),
    subject,
    text,
    messageId: generatedMessageId,
    ...(options?.inReplyTo ? { inReplyTo: options.inReplyTo } : {}),
    ...(options?.references ? { references: options.references } : {}),
    ...(compiledAttachments.length > 0 ? { attachments: compiledAttachments } : {}),
    envelope: {
      from: effectiveFrom,
      to: envelopeTo.length > 0 ? envelopeTo : recipientEmail
    }
  };
  if (!plainTextOnly) {
    mailOptions.html = html;
    if (!options?.inReplyTo) {
      mailOptions.headers = {
        'List-Unsubscribe': `<mailto:${effectiveFrom}?subject=Unsubscribe>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
      };
    }
  }

  let info: any;
  let effectiveAuthUser = authUser;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const transporter = createSmtpTransporter(effectiveAuthUser);
    try {
      info = await transporter.sendMail(mailOptions);
      break;
    } catch (sendErr: any) {
      const msg = String(sendErr?.message || '');
      const isAuthErr = /535\b|authentication|invalid login|credentials/i.test(msg);
      if (attempt < 2 && isAuthErr && effectiveAuthUser.includes('@') && !isMajorCloudImapHost(smtpHost)) {
        const localPart = effectiveAuthUser.split('@')[0].trim();
        if (localPart) {
          effectiveAuthUser = localPart;
          continue;
        }
      }
      const isTransientDrop = /connection closed unexpectedly|econnreset|etimedout|too many connections|421\b/i.test(msg);
      if (attempt < 2 && isTransientDrop) {
        console.warn(`[SMTP] Transient connection drop for ${effectiveFrom} (${msg}); retrying once in 2.5s...`);
        await new Promise((r) => setTimeout(r, 2500));
        continue;
      }
      throw sendErr;
    } finally {
      try {
        transporter.close();
      } catch {
        // ignore close errors
      }
    }
  }

  const accepted = Array.isArray(info.accepted) ? info.accepted.map(String) : [];
  const rejected = Array.isArray(info.rejected) ? info.rejected.map(String) : [];
  if (rejected.length > 0 && accepted.length === 0) {
    throw new Error(`Mail server rejected recipient ${recipientEmail}: ${info.response || rejected.join(', ')}`);
  }

  const messageId = info.messageId || generatedMessageId;
  const threadId = options?.threadId || computeThreadKey({ inReplyTo: options?.inReplyTo, references: options?.references }, subject, accountEmail, messageId);
  const smtpResponse = info.response || '250 OK';

  // 1. Build raw RFC-822 MIME message using MailComposer and append to IMAP Sent folder (Gmail auto-saves Sent via SMTP)
  const provider = inferAccountProvider(accountEmail, smtpHost, inbox?.imap_host);
  if (provider !== 'gmail') {
    try {
      const mail = new MailComposer({
        from: effectiveFrom,
        to: recipientEmail,
        ...(ccClean ? { cc: ccClean } : {}),
        subject,
        ...(plainTextOnly ? {} : { html }),
        text,
        messageId,
        ...(options?.inReplyTo ? { inReplyTo: options.inReplyTo } : {}),
        ...(options?.references ? { references: options.references } : {}),
        ...(compiledAttachments.length > 0 ? { attachments: compiledAttachments } : {})
      });
      const rawMessage = await new Promise<Buffer>((resolve, reject) => {
        mail.compile().build((err, msg) => {
          if (err) reject(err);
          else resolve(msg);
        });
      });

      const imap = await connectImapClient(
        inbox?.imap_host || STALWART_HOST,
        Number(inbox?.imap_port) || STALWART_IMAP_PORT,
        authUser,
        pass
      );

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
      console.log(`[IMAP] Appended sent message to folder '${sentFolder}' for ${accountEmail}`);
    } catch (imapErr: any) {
      console.warn(`[IMAP Append Warning]:`, imapErr.message);
    }
  }

  // 2. Insert record into PostgreSQL unibox_messages table (or dev fallback)
  try {
    await upsertUniboxMessage({
      message_id: messageId,
      thread_id: threadId,
      sender_email: effectiveFrom,
      sender_name: inbox?.sender_name || null,
      recipient_email: recipientEmail,
      cc_emails: ccClean || null,
      subject,
      body_html: html,
      body_text: text,
      direction: 'outbound',
      folder: 'sent',
      account_email: accountEmail,
      date: new Date(),
      unread: false,
      category: 'primary',
      in_reply_to: options?.inReplyTo || null,
      references_header: options?.references || null,
      attachments_json: attachmentMeta
    }, false);
  } catch (dbErr: any) {
    console.warn(`[DB Insert Warning]:`, dbErr.message);
  }

  return { success: true, messageId, threadId, smtpResponse, accepted, rejected };
}

// IMAP Sync Function for background sync and manual /api/unibox/sync
const imapAccountBackoffUntil = new Map<string, number>();
const imapAccountErrors = new Map<string, { email: string; error: string; at: string }>();

const clearImapBackoff = (email?: string) => {
  if (!email) {
    imapAccountBackoffUntil.clear();
    imapAccountErrors.clear();
    return;
  }
  const needle = email.trim().toLowerCase();
  for (const key of Array.from(imapAccountBackoffUntil.keys())) {
    if (key.endsWith(`:${needle}`)) imapAccountBackoffUntil.delete(key);
  }
  imapAccountErrors.delete(needle);
};

const isMajorCloudImapHost = (host: string): boolean => {
  const h = host.trim().toLowerCase();
  return (
    h.includes('gmail.com') ||
    h.includes('googlemail.com') ||
    h.includes('yahoo.com') ||
    h.includes('outlook.') ||
    h.includes('office365.') ||
    h.includes('hotmail.') ||
    h.includes('live.com') ||
    h.includes('icloud.com') ||
    h.includes('me.com')
  );
};

async function connectImapClient(imapHost: string, imapPort: number, imapUser: string, pass: string): Promise<ImapFlow> {
  const createClient = (user: string) => {
    const client = new ImapFlow({
      host: imapHost,
      port: imapPort,
      secure: imapPort !== 143,
      connectionTimeout: 12000,
      greetingTimeout: 12000,
      auth: { user, pass },
      tls: { rejectUnauthorized: false, servername: imapHost },
      logger: false
    });
    client.on('error', () => {
      // Handled cleanly by try/catch around connect/sync
    });
    return client;
  };

  const primary = createClient(imapUser);
  try {
    await primary.connect();
    return primary;
  } catch (err: any) {
    try { primary.close(); } catch { /* ignore */ }
    const isAuthErr = Boolean(err?.authenticationFailed) || /auth|credential|login|invalid/i.test(String(err?.responseText || err?.message || ''));
    // Stalwart and some custom IMAP servers may authenticate principals by local-part username
    if (isAuthErr && imapUser.includes('@') && !isMajorCloudImapHost(imapHost)) {
      const localPart = imapUser.split('@')[0].trim();
      if (localPart) {
        const fallback = createClient(localPart);
        try {
          await fallback.connect();
          return fallback;
        } catch {
          try { fallback.close(); } catch { /* ignore */ }
        }
      }
    }
    throw err;
  }
}

async function syncAllInboxes(force = false, targetAccountEmail?: string) {
  let inboxes: any[] = [];
  if (dbConnected) {
    try {
      const { rows } = await pool.query('SELECT * FROM sending_inboxes');
      inboxes = rows;
    } catch (dbErr: any) {
      console.warn('[IMAP Sync DB Warning]: Unable to load sending_inboxes from PostgreSQL:', dbErr.message);
      dbConnected = false;
      dbLastError = dbErr.message;
      return { syncedAccounts: 0, errors: 0, skipped: true, reason: 'Database unavailable' };
    }
  } else {
    inboxes = memoryInboxes;
  }

  if (targetAccountEmail) {
    const needle = targetAccountEmail.trim().toLowerCase();
    inboxes = inboxes.filter((i) => String(i.email || '').trim().toLowerCase() === needle);
  }

  const configuredAliases = await getConfiguredAliases();
  const knownAliasEmails = new Set<string>(configuredAliases.map((a) => String(a.alias_email || '').trim().toLowerCase()).filter(Boolean));
  for (const inbox of inboxes) {
    if (inbox.email && inbox.user_name && inbox.email.toLowerCase() !== inbox.user_name.toLowerCase()) {
      knownAliasEmails.add(inbox.email.toLowerCase());
    }
  }

  const configuredInboxes = inboxes.filter((inbox) => {
    const pass = (inbox.pass_encrypted ? decrypt(inbox.pass_encrypted) : '') || getMailPassword(inbox.email) || getMailPassword(inbox.user_name || '');
    return Boolean(pass);
  });

  if (configuredInboxes.length === 0) {
    return { syncedAccounts: 0, errors: 0, skipped: true, reason: 'No mailbox passwords configured' };
  }

  let syncedAccounts = 0;
  let errorCount = 0;
  const syncedImapKeys = new Set<string>();

  const syncSingleInbox = async (inbox: any) => {
    const email = inbox.email;
    const emailLower = String(email || '').trim().toLowerCase();
    const imapHost = (inbox.imap_host || STALWART_HOST).trim();
    const imapPort = Number(inbox.imap_port) || STALWART_IMAP_PORT;
    const imapUser = (inbox.user_name || email).trim();
    const pass = (inbox.pass_encrypted ? decrypt(inbox.pass_encrypted) : '') || getMailPassword(email) || getMailPassword(imapUser);
    if (!pass) return;

    const imapKey = `${imapHost.toLowerCase()}:${imapPort}:${imapUser.toLowerCase()}`;
    if (syncedImapKeys.has(imapKey)) return;
    syncedImapKeys.add(imapKey);

    const backoffUntil = imapAccountBackoffUntil.get(imapKey) || 0;
    if (!force && backoffUntil > Date.now()) return;

    try {
      const client = await connectImapClient(imapHost, imapPort, imapUser, pass);
      const mailboxes = await client.list();

      const inboxFolders: string[] = [];
      const spamFolders: string[] = [];
      const sentFolders: string[] = [];
      const draftsFolders: string[] = [];
      const trashFolders: string[] = [];

      for (const m of mailboxes) {
        const folderPath = m.path || m.name;
        const special = String(m.specialUse || '');
        const lowerPath = String(folderPath || '').toLowerCase();
        const lowerName = String(m.name || folderPath).toLowerCase();
        const flags = m.flags ? Array.from(m.flags) : [];
        if (flags.includes('\\Noselect')) continue;
        if (special === '\\All' || special === '\\Flagged' || special === '\\Important' || /\[gmail\]\/(all mail|starred|important)/i.test(lowerPath)) {
          continue;
        }

        if (special === '\\Trash' || /^(trash|deleted|deleted items|bin)$/i.test(lowerName) || /\[gmail\]\/(trash|bin)/i.test(lowerPath)) {
          if (!trashFolders.includes(folderPath)) trashFolders.push(folderPath);
        } else if (special === '\\Drafts' || /^drafts?$/i.test(lowerName) || /\[gmail\]\/drafts/i.test(lowerPath)) {
          if (!draftsFolders.includes(folderPath)) draftsFolders.push(folderPath);
        } else if (special === '\\Sent' || /(^|[/.])sent( items| messages| mail)?$/i.test(folderPath)) {
          if (!sentFolders.includes(folderPath)) sentFolders.push(folderPath);
        } else if (special === '\\Junk' || /(junk|spam|bulk)/i.test(folderPath)) {
          if (!spamFolders.includes(folderPath)) spamFolders.push(folderPath);
        } else if (special === '\\Inbox' || /^inbox$/i.test(lowerName) || /^inbox[/.]/i.test(lowerPath)) {
          if (!inboxFolders.includes(folderPath)) inboxFolders.push(folderPath);
        }
      }

      if (inboxFolders.length === 0) inboxFolders.push('INBOX');

      const fetchFolderMessages = async (
        folderPath: string,
        logicalFolder: 'inbox' | 'spam' | 'sent' | 'drafts' | 'trash',
        directionDefault: 'inbound' | 'outbound',
        maxFetch: number,
        updateUnread: boolean
      ) => {
        try {
          const lock = await client.getMailboxLock(folderPath);
          try {
            const mailbox = client.mailbox;
            const total = mailbox && typeof mailbox === 'object' && 'exists' in mailbox ? Number((mailbox as any).exists) || 0 : 0;
            const start = Math.max(1, total - (maxFetch - 1));
            if (total > 0) {
              for await (const msg of client.fetch(`${start}:*`, { envelope: true, source: true, uid: true, flags: true })) {
                if (!msg.source) continue;
                const parsed: any = await simpleParser(msg.source as any);
                const msgId = parsed.messageId || `${logicalFolder}-${folderPath}-${msg.uid}-${email}`;
                const fromObj = parsed.from?.value?.[0];
                const fromEmail = fromObj?.address || parsed.from?.text || (directionDefault === 'outbound' ? email : 'mailer-daemon');
                const fromName = fromObj?.name ? String(fromObj.name).trim() : null;
                const toEmail = directionDefault === 'outbound'
                  ? (parsed.to?.value?.[0]?.address || email)
                  : resolveDeliveredRecipient(parsed, email, knownAliasEmails);
                const ccList = Array.isArray(parsed.cc?.value)
                  ? parsed.cc.value.map((v: any) => v.address).filter(Boolean).join(', ')
                  : '';
                const subject = parsed.subject || 'No Subject';
                const bodyHtml = parsed.html || '';
                const dsnParts = Array.isArray(parsed.attachments)
                  ? parsed.attachments
                      .filter((att: any) => /(delivery-status|rfc822-headers|message\/rfc822)/i.test(String(att?.contentType || '')) && att?.content)
                      .map((att: any) => Buffer.isBuffer(att.content) ? att.content.toString('utf8').slice(0, 8192) : String(att.content).slice(0, 8192))
                      .join('\n\n')
                  : '';
                const bodyText = dsnParts ? `${parsed.text || ''}\n\n${dsnParts}`.trim() : (parsed.text || '');
                const date = parsed.date ? new Date(parsed.date) : new Date();
                const unread = directionDefault === 'outbound' ? false : !msg.flags?.has('\\Seen');
                const flagged = Boolean(msg.flags?.has('\\Flagged'));
                const direction: 'inbound' | 'outbound' =
                  logicalFolder === 'sent' || logicalFolder === 'drafts'
                    ? 'outbound'
                    : fromEmail.toLowerCase() === emailLower
                      ? 'outbound'
                      : 'inbound';
                const threadId = computeThreadKey(parsed, subject, email, msgId);
                const category = logicalFolder === 'inbox' ? classifyMessageCategory(parsed, fromEmail, subject) : 'primary';
                const refsHeader = Array.isArray(parsed.references)
                  ? parsed.references.join(' ')
                  : typeof parsed.references === 'string'
                    ? parsed.references
                    : null;
                const attachmentsMeta = extractAttachmentMetadata(parsed);

                await upsertUniboxMessage({
                  message_id: msgId,
                  thread_id: threadId,
                  sender_email: fromEmail,
                  sender_name: fromName,
                  recipient_email: toEmail,
                  cc_emails: ccList || null,
                  subject,
                  body_html: bodyHtml || bodyText,
                  body_text: bodyText,
                  direction,
                  folder: logicalFolder,
                  account_email: email,
                  date,
                  unread,
                  flagged,
                  category,
                  in_reply_to: parsed.inReplyTo ? String(parsed.inReplyTo) : null,
                  references_header: refsHeader,
                  attachments_json: attachmentsMeta,
                  imap_uid: typeof msg.uid === 'number' ? msg.uid : null,
                  imap_folder: folderPath
                }, updateUnread);
              }
            }
          } finally {
            lock.release();
          }
        } catch (err: any) {
          console.warn(`[IMAP Sync Folder '${folderPath}' Warning for ${email}]:`, err.message);
        }
      };

      for (const fp of inboxFolders) await fetchFolderMessages(fp, 'inbox', 'inbound', 45, true);
      for (const fp of spamFolders) await fetchFolderMessages(fp, 'spam', 'inbound', 30, true);
      for (const fp of sentFolders) await fetchFolderMessages(fp, 'sent', 'outbound', 35, false);
      for (const fp of draftsFolders) await fetchFolderMessages(fp, 'drafts', 'outbound', 20, false);
      for (const fp of trashFolders) await fetchFolderMessages(fp, 'trash', 'inbound', 20, false);

      await client.logout();
      imapAccountBackoffUntil.delete(imapKey);
      imapAccountErrors.delete(emailLower);
      syncedAccounts++;
    } catch (accErr: any) {
      errorCount++;
      imapAccountBackoffUntil.set(imapKey, Date.now() + 30 * 60_000);
      const isAuthErr = Boolean(accErr?.authenticationFailed) || /auth|credential|login|invalid/i.test(String(accErr?.responseText || accErr?.message || ''));
      const reason = isAuthErr
        ? `IMAP login rejected by ${imapHost} — check the mailbox password (or App Password) in Mail Accounts and retry.`
        : String(accErr?.responseText || accErr?.message || `Unable to reach ${imapHost}:${imapPort}`);
      imapAccountErrors.set(emailLower, { email, error: reason.slice(0, 220), at: new Date().toISOString() });
    }
  };

  // Run up to 3 accounts concurrently so 30–100+ mailboxes sync fast without overloading the host
  const CONCURRENCY = 3;
  for (let i = 0; i < configuredInboxes.length; i += CONCURRENCY) {
    const batch = configuredInboxes.slice(i, i + CONCURRENCY);
    await Promise.all(batch.map((inbox) => syncSingleInbox(inbox)));
  }

  if (syncedAccounts > 0) {
    console.log(`[IMAP Sync] Completed sync for ${syncedAccounts} inbox(es).`);
  }
  return { syncedAccounts, errors: errorCount, skipped: false };
}

// =========================================================================
// STALWART ADMIN API + DOKPLOY .ENV BULK MAILBOX PROVISIONING ENGINE
// Supports Stalwart v0.15+ JMAP Management API (urn:stalwart:jmap) with
// automatic fallback to legacy REST (/api/principal), plus PostgreSQL upsert.
// =========================================================================
interface BulkMailboxInput {
  email: string;
  password?: string;
  senderName?: string;
  dailyLimit?: number;
  host?: string;
  port?: number;
  securityMode?: string;
  imapHost?: string;
  imapPort?: number;
}

interface BulkProvisionResultItem {
  email: string;
  senderName: string;
  dailyLimit: number;
  stalwartStatus: 'created' | 'updated' | 'exists' | 'skipped' | 'error';
  appStatus: 'created' | 'updated' | 'skipped' | 'error';
  error?: string;
}

interface BulkProvisionSummary {
  total: number;
  createdInStalwart: number;
  updatedInStalwart: number;
  alreadyInStalwart: number;
  stalwartErrors: number;
  createdInApp: number;
  updatedInApp: number;
  appErrors: number;
  stalwartMode: 'jmap' | 'rest' | 'skipped' | 'unconfigured';
  ranAt: string;
  results: BulkProvisionResultItem[];
}

let lastEnvBulkSyncSummary: BulkProvisionSummary | null = null;

function getStalwartAdminConfig(): {
  configured: boolean;
  adminUrl: string;
  authHeader: string;
  authLabel: string;
  urlValid: boolean;
  urlError?: string;
} {
  const rawUrl = (process.env.STALWART_ADMIN_URL || `https://${STALWART_HOST}`)
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(admin|jmap|api)$/i, '');
  const adminUser = (process.env.STALWART_ADMIN_USER || 'admin').trim();
  const adminPass = (process.env.STALWART_ADMIN_PASS || '').trim();
  const adminToken = (process.env.STALWART_ADMIN_TOKEN || '').trim().replace(/^Bearer\s+/i, '');

  let urlValid = false;
  let urlError: string | undefined;
  try {
    const parsed = new URL(rawUrl);
    const hostLower = parsed.hostname.toLowerCase();
    const isBlockedMetadata =
      hostLower === '169.254.169.254' ||
      hostLower === 'metadata.google.internal' ||
      hostLower.startsWith('169.254.');
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      urlError = 'STALWART_ADMIN_URL must start with https:// or http://';
    } else if (isBlockedMetadata) {
      urlError = 'STALWART_ADMIN_URL points to a disallowed metadata address';
    } else {
      urlValid = true;
    }
  } catch {
    urlError = 'STALWART_ADMIN_URL is not a valid URL';
  }

  let authHeader = '';
  let authLabel = 'Not configured';
  if (adminToken) {
    authHeader = `Bearer ${adminToken}`;
    authLabel = 'API Token';
  } else if (adminUser && adminPass) {
    authHeader = `Basic ${Buffer.from(`${adminUser}:${adminPass}`).toString('base64')}`;
    authLabel = adminUser;
  }

  return {
    configured: Boolean(authHeader && urlValid),
    adminUrl: rawUrl,
    authHeader,
    authLabel,
    urlValid,
    urlError
  };
}

function formatDefaultSenderName(email: string): string {
  const local = String(email || '').split('@')[0] || 'Outreach';
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ') || 'Outreach Studio';
}

function parseBulkMailboxesEnv(): BulkMailboxInput[] {
  const raw = (process.env.BULK_MAILBOXES || '').trim();
  if (!raw) return [];

  const defaultPass = (process.env.BULK_MAILBOX_DEFAULT_PASS || '').trim();
  const defaultLimit = parsePositiveInt(process.env.BULK_MAILBOX_DAILY_LIMIT) ?? 30;
  const parsed: BulkMailboxInput[] = [];

  // Support JSON array format: [{"email":"a@b.com","password":"...","senderName":"A","dailyLimit":30}]
  if (raw.startsWith('[')) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        for (const item of arr) {
          const email = String(item?.email || '').trim().toLowerCase();
          if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
          parsed.push({
            email,
            password: String(item?.password || defaultPass || '').trim(),
            senderName: String(item?.senderName || item?.name || '').trim() || formatDefaultSenderName(email),
            dailyLimit: parsePositiveInt(item?.dailyLimit) ?? defaultLimit
          });
        }
        return parsed;
      }
    } catch {
      // fall through to line/delimited parser
    }
  }

  // Support newline, comma, or semicolon separated entries:
  //   email
  //   email:password
  //   email:password:Sender Name
  //   email|password|Sender Name|dailyLimit
  const tokens = raw
    .split(/[\r\n,;]+/)
    .map((t) => t.trim())
    .filter((t) => t && !t.startsWith('#'));

  for (const token of tokens) {
    let email = '';
    let password = defaultPass;
    let senderName = '';
    let dailyLimit = defaultLimit;

    if (token.includes('|')) {
      const parts = token.split('|').map((p) => p.trim());
      email = (parts[0] || '').toLowerCase();
      if (parts[1]) password = parts[1];
      if (parts[2]) senderName = parts[2];
      if (parts[3]) dailyLimit = parsePositiveInt(parts[3]) ?? defaultLimit;
    } else if (token.includes(':')) {
      const parts = token.split(':').map((p) => p.trim());
      email = (parts[0] || '').toLowerCase();
      if (parts[1]) password = parts[1];
      if (parts[2]) senderName = parts[2];
      if (parts[3]) dailyLimit = parsePositiveInt(parts[3]) ?? defaultLimit;
    } else {
      email = token.toLowerCase();
    }

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
    parsed.push({
      email,
      password,
      senderName: senderName || formatDefaultSenderName(email),
      dailyLimit
    });
  }

  return parsed;
}

async function stalwartFetchJson(url: string, init: RequestInit, timeoutMs = 15000): Promise<{ ok: boolean; status: number; data: any; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const rawText = await res.text();
    let data: any = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data, rawText };
  } finally {
    clearTimeout(timer);
  }
}

async function discoverStalwartAdminApi(): Promise<{
  mode: 'jmap' | 'rest';
  apiUrl: string;
  domains: Array<{ id: string; name: string }>;
  existingEmails: Set<string>;
  existingAccountIdByEmail: Map<string, string>;
}> {
  const cfg = getStalwartAdminConfig();
  if (!cfg.configured) {
    throw new Error(cfg.urlError || 'Stalwart Admin credentials are not configured in .env (set STALWART_ADMIN_TOKEN or STALWART_ADMIN_USER + STALWART_ADMIN_PASS).');
  }

  const headers: Record<string, string> = {
    Authorization: cfg.authHeader,
    Accept: 'application/json'
  };

  // 1. Primary: Stalwart v0.15 / v1.0+ JMAP Management API directly at POST /jmap/
  // (Stalwart v1.0 /jmap/session does not list urn:stalwart:jmap in public capabilities,
  //  and /.well-known/jmap redirects 307 -> /jmap/session which can strip Authorization headers.)
  const jmapUrl = `${cfg.adminUrl}/jmap/`;
  const queryRes = await stalwartFetchJson(
    jmapUrl,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        using: ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap'],
        methodCalls: [
          ['x:Domain/get', { ids: null }, 'd0'],
          ['x:Account/get', { ids: null }, 'a0']
        ]
      })
    },
    15000
  );

  if (queryRes.status === 401 || queryRes.status === 403) {
    throw new Error(
      `Stalwart rejected your admin credentials at ${jmapUrl} (HTTP ${queryRes.status}). Check STALWART_ADMIN_TOKEN (API_... key from Stalwart Account > Credentials > API Keys) or STALWART_ADMIN_USER + STALWART_ADMIN_PASS in Dokploy .env.`
    );
  }

  if (queryRes.ok && Array.isArray(queryRes.data?.methodResponses)) {
    const jmapErrors = queryRes.data.methodResponses.filter((r: any) => r[0] === 'error');
    const domainResp = queryRes.data.methodResponses.find((r: any) => r[0] === 'x:Domain/get')?.[1];
    const acctResp = queryRes.data.methodResponses.find((r: any) => r[0] === 'x:Account/get')?.[1];

    if (!domainResp && !acctResp && jmapErrors.length > 0) {
      const firstErr = jmapErrors[0]?.[1] || {};
      const errDetail = firstErr.description || firstErr.type || JSON.stringify(firstErr);
      throw new Error(
        `Stalwart JMAP API denied management access (${errDetail}). Ensure your admin account or API key has System Administrator permissions (sysDomainGet, sysAccountGet, sysAccountCreate).`
      );
    }

    const domains: Array<{ id: string; name: string }> = Array.isArray(domainResp?.list)
      ? domainResp.list
          .map((d: any) => ({ id: String(d.id || ''), name: String(d.name || '').toLowerCase() }))
          .filter((d: any) => d.id && d.name)
      : [];
    const domainById = new Map<string, string>(domains.map((d) => [d.id, d.name]));

    const existingEmails = new Set<string>();
    const existingAccountIdByEmail = new Map<string, string>();
    if (Array.isArray(acctResp?.list)) {
      for (const a of acctResp.list) {
        const acctId = a.id ? String(a.id) : '';
        const recordEmail = (em: string) => {
          const clean = em.trim().toLowerCase();
          if (!clean) return;
          existingEmails.add(clean);
          if (acctId && !existingAccountIdByEmail.has(clean)) {
            existingAccountIdByEmail.set(clean, acctId);
          }
        };
        if (a.emailAddress) recordEmail(String(a.emailAddress));
        if (a.name && a.domainId && domainById.has(String(a.domainId))) {
          recordEmail(`${String(a.name)}@${domainById.get(String(a.domainId))}`);
        }
        if (Array.isArray(a.emails)) {
          for (const em of a.emails) recordEmail(String(em));
        }
      }
    }

    return { mode: 'jmap', apiUrl: jmapUrl, domains, existingEmails, existingAccountIdByEmail };
  }

  // If /jmap/ returned a JSON problem response (other than 404/405), surface it clearly instead of hiding behind legacy 404
  if (queryRes.status !== 404 && queryRes.status !== 405 && queryRes.status !== 0) {
    const detail = queryRes.data?.detail || queryRes.data?.title || queryRes.rawText.slice(0, 180);
    throw new Error(`Stalwart JMAP API error at ${jmapUrl} (HTTP ${queryRes.status}: ${detail}).`);
  }

  // 2. Fallback: Legacy Stalwart v0.11–v0.14 REST Admin API (/api/principal)
  const restUrl = `${cfg.adminUrl}/api/principal`;
  const domRes = await stalwartFetchJson(`${restUrl}?type=domain&limit=500`, { method: 'GET', headers }, 12000);
  if (domRes.status === 401 || domRes.status === 403) {
    throw new Error(`Stalwart rejected admin credentials (HTTP ${domRes.status}). Check STALWART_ADMIN_USER and STALWART_ADMIN_PASS.`);
  }
  if (!domRes.ok) {
    throw new Error(
      `Could not connect to Stalwart Admin API at ${cfg.adminUrl} (JMAP HTTP ${queryRes.status}, REST HTTP ${domRes.status}: ${domRes.rawText.slice(0, 140)}).`
    );
  }

  const domItems = Array.isArray(domRes.data?.data?.items) ? domRes.data.data.items : Array.isArray(domRes.data?.items) ? domRes.data.items : [];
  const domains = domItems
    .map((d: any) => ({ id: String(d.name || d.id || '').toLowerCase(), name: String(d.name || '').toLowerCase() }))
    .filter((d: any) => d.name);

  const indRes = await stalwartFetchJson(`${restUrl}?type=individual&limit=1000`, { method: 'GET', headers }, 12000);
  const indItems = Array.isArray(indRes.data?.data?.items) ? indRes.data.data.items : Array.isArray(indRes.data?.items) ? indRes.data.items : [];
  const existingEmails = new Set<string>();
  const existingAccountIdByEmail = new Map<string, string>();
  for (const ind of indItems) {
    const principalName = ind.name ? String(ind.name) : '';
    const recordEmail = (em: string) => {
      const clean = em.trim().toLowerCase();
      if (!clean) return;
      existingEmails.add(clean);
      if (principalName && !existingAccountIdByEmail.has(clean)) {
        existingAccountIdByEmail.set(clean, principalName);
      }
    };
    if (principalName.includes('@')) recordEmail(principalName);
    if (Array.isArray(ind.emails)) {
      for (const em of ind.emails) recordEmail(String(em));
    }
  }

  return { mode: 'rest', apiUrl: restUrl, domains, existingEmails, existingAccountIdByEmail };
}

async function provisionMailboxesInStalwartAndApp(
  rawEntries: BulkMailboxInput[],
  options: {
    defaultPassword?: string;
    defaultDailyLimit?: number;
    createInStalwart?: boolean;
    syncExistingPasswords?: boolean;
    skipExisting?: boolean;
    autoCreateDomains?: boolean;
    smtpHost?: string;
    smtpPort?: number;
    securityMode?: string;
    imapHost?: string;
    imapPort?: number;
    folderId?: number | null;
  } = {}
): Promise<BulkProvisionSummary> {
  const defaultPass = (options.defaultPassword || process.env.BULK_MAILBOX_DEFAULT_PASS || '').trim();
  const defaultLimit = parsePositiveInt(options.defaultDailyLimit) ?? (parsePositiveInt(process.env.BULK_MAILBOX_DAILY_LIMIT) ?? 30);
  const sHost = (options.smtpHost || STALWART_HOST).trim();
  const sPort = Number(options.smtpPort) || STALWART_SMTP_PORT;
  const sMode = options.securityMode
    ? (String(options.securityMode).toUpperCase() === 'SSL/TLS' ? 'SSL/TLS' : 'STARTTLS')
    : (sPort === 465 ? 'SSL/TLS' : 'STARTTLS');
  const iHost = (options.imapHost || sHost).trim();
  const iPort = Number(options.imapPort) || STALWART_IMAP_PORT;
  const targetFolderId = options.folderId !== undefined && options.folderId !== null && Number.isFinite(Number(options.folderId)) && Number(options.folderId) > 0
    ? Number(options.folderId)
    : null;

  // Deduplicate & normalize up to 500 entries per call
  const deduped = new Map<string, Required<Pick<BulkMailboxInput, 'email' | 'password' | 'senderName' | 'dailyLimit'>> & Partial<BulkMailboxInput>>();
  for (const item of (rawEntries || []).slice(0, 500)) {
    const email = String(item?.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
    const password = String(item?.password || defaultPass || '').trim();
    const senderName = String(item?.senderName || '').trim() || formatDefaultSenderName(email);
    const dailyLimit = parsePositiveInt(item?.dailyLimit) ?? defaultLimit;
    deduped.set(email, {
      email,
      password,
      senderName,
      dailyLimit,
      host: item?.host ? String(item.host).trim() : sHost,
      port: Number(item?.port) || sPort,
      securityMode: item?.securityMode || sMode,
      imapHost: item?.imapHost ? String(item.imapHost).trim() : iHost,
      imapPort: Number(item?.imapPort) || iPort
    });
  }

  const entries = Array.from(deduped.values());
  const resultsMap = new Map<string, BulkProvisionResultItem>();
  for (const e of entries) {
    resultsMap.set(e.email, {
      email: e.email,
      senderName: e.senderName,
      dailyLimit: e.dailyLimit,
      stalwartStatus: 'skipped',
      appStatus: 'error'
    });
  }

  const cfg = getStalwartAdminConfig();
  let stalwartMode: BulkProvisionSummary['stalwartMode'] = options.createInStalwart === false ? 'skipped' : 'unconfigured';

  // Step 1: Provision in Stalwart Mail Server (if enabled and configured)
  if (options.createInStalwart !== false && cfg.configured && entries.length > 0) {
    try {
      const api = await discoverStalwartAdminApi();
      stalwartMode = api.mode;
      const headers: Record<string, string> = {
        Authorization: cfg.authHeader,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      };

      const domainIdByName = new Map<string, string>(api.domains.map((d) => [d.name.toLowerCase(), d.id]));
      const neededDomains = Array.from(new Set(entries.map((e) => e.email.split('@')[1].toLowerCase())));
      const missingDomains = neededDomains.filter((d) => !domainIdByName.has(d));

      // Auto-create missing domains in Stalwart if requested
      if (missingDomains.length > 0 && options.autoCreateDomains !== false) {
        if (api.mode === 'jmap') {
          const createObj: Record<string, any> = {};
          missingDomains.forEach((dom, idx) => {
            createObj[`dom${idx}`] = { name: dom };
          });
          const domCreateRes = await stalwartFetchJson(
            api.apiUrl,
            {
              method: 'POST',
              headers,
              body: JSON.stringify({
                using: ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap'],
                methodCalls: [['x:Domain/set', { create: createObj }, 'dc0']]
              })
            },
            15000
          );
          const createdDomains = domCreateRes.data?.methodResponses?.find((r: any) => r[0] === 'x:Domain/set')?.[1]?.created || {};
          missingDomains.forEach((dom, idx) => {
            const created = createdDomains[`dom${idx}`];
            if (created?.id) domainIdByName.set(dom, String(created.id));
          });
        } else {
          for (const dom of missingDomains) {
            const domRes = await stalwartFetchJson(
              api.apiUrl,
              {
                method: 'POST',
                headers,
                body: JSON.stringify({ type: 'domain', name: dom })
              },
              12000
            );
            if (domRes.ok || domRes.status === 409) {
              domainIdByName.set(dom, dom);
            }
          }
        }
      }

      // Partition accounts into brand-new vs already-existing in Stalwart
      const shouldSkipExisting = Boolean(options.skipExisting);
      const shouldSyncExisting = !shouldSkipExisting && options.syncExistingPasswords !== false;
      const toCreate: typeof entries = [];
      const toUpdatePassword: Array<{ entry: (typeof entries)[number]; accountId: string }> = [];

      for (const e of entries) {
        const resItem = resultsMap.get(e.email)!;
        if (!e.password) {
          resItem.stalwartStatus = 'error';
          resItem.error = 'Missing password (provide per-row password or Default Password).';
          continue;
        }
        if (api.existingEmails.has(e.email)) {
          const existingId = api.existingAccountIdByEmail.get(e.email);
          if (shouldSyncExisting && existingId) {
            toUpdatePassword.push({ entry: e, accountId: existingId });
          } else {
            resItem.stalwartStatus = 'exists';
          }
          continue;
        }
        toCreate.push(e);
      }

      if (api.mode === 'jmap') {
        const sendJmapAccountSet = async (payload: Record<string, any>) =>
          stalwartFetchJson(
            api.apiUrl,
            {
              method: 'POST',
              headers,
              body: JSON.stringify({
                using: ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap'],
                methodCalls: [['x:Account/set', payload, 'ac0']]
              })
            },
            20000
          );

        const buildCreds = (secret: string, asArray: boolean) =>
          asArray
            ? [{ '@type': 'Password', secret }]
            : { '0': { '@type': 'Password', secret } };

        const chunkSize = 10;
        let useArrayCreds = false;

        // 1A. Create brand-new accounts in Stalwart
        for (let i = 0; i < toCreate.length; i += chunkSize) {
          const chunk = toCreate.slice(i, i + chunkSize);
          const buildCreateMap = (asArray: boolean) => {
            const createMap: Record<string, any> = {};
            const keyToEmail = new Map<string, string>();
            chunk.forEach((entry, idx) => {
              const [localPart, domainName] = entry.email.split('@');
              const domainId = domainIdByName.get(domainName.toLowerCase());
              const resItem = resultsMap.get(entry.email)!;
              if (!domainId) {
                resItem.stalwartStatus = 'error';
                resItem.error = `Domain "${domainName}" does not exist in Stalwart (enable Auto-create domains or add it in Stalwart first).`;
                return;
              }
              const key = `u${idx}`;
              keyToEmail.set(key, entry.email);
              createMap[key] = {
                '@type': 'User',
                name: localPart,
                domainId,
                description: entry.senderName,
                credentials: buildCreds(entry.password, asArray)
              };
            });
            return { createMap, keyToEmail };
          };

          let { createMap, keyToEmail } = buildCreateMap(useArrayCreds);
          if (Object.keys(createMap).length === 0) continue;

          let createRes = await sendJmapAccountSet({ create: createMap });
          let methodError = createRes.data?.methodResponses?.find((r: any) => r[0] === 'error')?.[1];
          let setResp = createRes.data?.methodResponses?.find((r: any) => r[0] === 'x:Account/set')?.[1];

          // Automatically retry with alternate credentials representation (array vs indexed object) if Stalwart rejects schema
          const failedAllWithSchema =
            (!setResp || Object.keys(setResp.created || {}).length === 0) &&
            /credential|invalidProperties|invalidArguments|expected a sequence|expected a map/i.test(
              JSON.stringify(methodError || setResp?.notCreated || createRes.rawText || '')
            );
          if (failedAllWithSchema) {
            useArrayCreds = !useArrayCreds;
            ({ createMap, keyToEmail } = buildCreateMap(useArrayCreds));
            createRes = await sendJmapAccountSet({ create: createMap });
            methodError = createRes.data?.methodResponses?.find((r: any) => r[0] === 'error')?.[1];
            setResp = createRes.data?.methodResponses?.find((r: any) => r[0] === 'x:Account/set')?.[1];
          }

          const created = setResp?.created || {};
          const notCreated = setResp?.notCreated || {};

          for (const [key, email] of keyToEmail.entries()) {
            const resItem = resultsMap.get(email)!;
            if (created[key]) {
              resItem.stalwartStatus = 'created';
            } else if (notCreated[key]) {
              const desc = String(notCreated[key]?.description || notCreated[key]?.type || 'Stalwart rejected creation');
              if (/already exists|duplicate|conflict/i.test(desc)) {
                resItem.stalwartStatus = 'exists';
              } else {
                resItem.stalwartStatus = 'error';
                resItem.error = `Stalwart: ${desc}`;
              }
            } else if (methodError) {
              resItem.stalwartStatus = 'error';
              resItem.error = `Stalwart JMAP error: ${methodError.description || methodError.type || JSON.stringify(methodError)}`;
            } else if (!createRes.ok) {
              resItem.stalwartStatus = 'error';
              resItem.error = `Stalwart HTTP ${createRes.status}: ${createRes.rawText.slice(0, 140)}`;
            } else {
              resItem.stalwartStatus = 'error';
              resItem.error = `Unexpected Stalwart JMAP response: ${createRes.rawText.slice(0, 140)}`;
            }
          }

          if (i + chunkSize < toCreate.length) {
            await new Promise((r) => setTimeout(r, 150));
          }
        }

        // 1B. Sync passwords for already-existing accounts in Stalwart so Stalwart & PostgreSQL never desync
        for (let i = 0; i < toUpdatePassword.length; i += chunkSize) {
          const chunk = toUpdatePassword.slice(i, i + chunkSize);
          const buildUpdateMap = (asArray: boolean) => {
            const updateMap: Record<string, any> = {};
            for (const { entry, accountId } of chunk) {
              updateMap[accountId] = {
                credentials: buildCreds(entry.password, asArray)
              };
            }
            return updateMap;
          };

          let updRes = await sendJmapAccountSet({ update: buildUpdateMap(useArrayCreds) });
          let methodError = updRes.data?.methodResponses?.find((r: any) => r[0] === 'error')?.[1];
          let setResp = updRes.data?.methodResponses?.find((r: any) => r[0] === 'x:Account/set')?.[1];

          const failedUpdateSchema =
            (!setResp || Object.keys(setResp.updated || {}).length === 0) &&
            /credential|invalidProperties|invalidArguments|expected a sequence|expected a map/i.test(
              JSON.stringify(methodError || setResp?.notUpdated || updRes.rawText || '')
            );
          if (failedUpdateSchema) {
            useArrayCreds = !useArrayCreds;
            updRes = await sendJmapAccountSet({ update: buildUpdateMap(useArrayCreds) });
            methodError = updRes.data?.methodResponses?.find((r: any) => r[0] === 'error')?.[1];
            setResp = updRes.data?.methodResponses?.find((r: any) => r[0] === 'x:Account/set')?.[1];
          }

          const updated = setResp?.updated || {};
          const notUpdated = setResp?.notUpdated || {};

          for (const { entry, accountId } of chunk) {
            const resItem = resultsMap.get(entry.email)!;
            if (accountId in updated) {
              resItem.stalwartStatus = 'updated';
            } else if (notUpdated[accountId]) {
              const desc = String(notUpdated[accountId]?.description || notUpdated[accountId]?.type || 'Stalwart rejected password update');
              resItem.stalwartStatus = 'error';
              resItem.error = `Stalwart password sync failed: ${desc}`;
            } else if (methodError) {
              resItem.stalwartStatus = 'error';
              resItem.error = `Stalwart JMAP update error: ${methodError.description || methodError.type || JSON.stringify(methodError)}`;
            } else {
              resItem.stalwartStatus = 'error';
              resItem.error = `Stalwart HTTP ${updRes.status}: ${updRes.rawText.slice(0, 140)}`;
            }
          }

          if (i + chunkSize < toUpdatePassword.length) {
            await new Promise((r) => setTimeout(r, 150));
          }
        }
      } else {
        // Legacy Stalwart REST API (/api/principal)
        for (const entry of toCreate) {
          const resItem = resultsMap.get(entry.email)!;
          const createRes = await stalwartFetchJson(
            api.apiUrl,
            {
              method: 'POST',
              headers,
              body: JSON.stringify({
                type: 'individual',
                name: entry.email,
                description: entry.senderName,
                secrets: [entry.password],
                emails: [entry.email]
              })
            },
            12000
          );
          if (createRes.ok) {
            resItem.stalwartStatus = 'created';
          } else if (createRes.status === 409 || /already exists/i.test(createRes.rawText)) {
            resItem.stalwartStatus = 'exists';
          } else {
            resItem.stalwartStatus = 'error';
            resItem.error = `Stalwart HTTP ${createRes.status}: ${createRes.rawText.slice(0, 140)}`;
          }
        }

        for (const { entry, accountId } of toUpdatePassword) {
          const resItem = resultsMap.get(entry.email)!;
          const patchRes = await stalwartFetchJson(
            `${api.apiUrl}/${encodeURIComponent(accountId)}`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify([{ action: 'set', field: 'secrets', value: [entry.password] }])
            },
            12000
          );
          if (patchRes.ok) {
            resItem.stalwartStatus = 'updated';
          } else {
            resItem.stalwartStatus = 'error';
            resItem.error = `Stalwart password sync HTTP ${patchRes.status}: ${patchRes.rawText.slice(0, 140)}`;
          }
        }
      }
    } catch (stalwartErr: any) {
      const msg = stalwartErr?.message || 'Stalwart Admin API connection failed';
      for (const e of entries) {
        const resItem = resultsMap.get(e.email)!;
        resItem.stalwartStatus = 'error';
        resItem.error = msg;
      }
    }
  }

  // Step 2: Upsert into Outreach Studio PostgreSQL sending_inboxes (or memoryInboxes in dev)
  const todayUtc = getUtcDateKey();
  for (const entry of entries) {
    const resItem = resultsMap.get(entry.email)!;
    if (!entry.password) {
      resItem.appStatus = 'error';
      if (!resItem.error) resItem.error = 'Missing password (cannot save sending inbox without a password).';
      continue;
    }

    // Never save phantom/broken mailboxes into PostgreSQL if Stalwart creation/sync failed!
    if (options.createInStalwart !== false && resItem.stalwartStatus === 'error') {
      resItem.appStatus = 'error';
      continue;
    }

    // If skipExisting is enabled and the mailbox already exists in Stalwart, skip touching App DB too
    if (options.skipExisting && resItem.stalwartStatus === 'exists') {
      resItem.appStatus = 'skipped';
      continue;
    }

    const preserveExistingDbPass =
      options.createInStalwart !== false &&
      options.syncExistingPasswords === false &&
      resItem.stalwartStatus === 'exists';

    const encPass = encrypt(entry.password);
    const eHost = entry.host || sHost;
    const ePort = Number(entry.port) || sPort;
    const eMode = entry.securityMode || sMode;
    const eImapHost = entry.imapHost || iHost;
    const eImapPort = Number(entry.imapPort) || iPort;

    try {
      if (dbConnected) {
        const { rows: existing } = await pool.query('SELECT id, pass_encrypted FROM sending_inboxes WHERE LOWER(email) = LOWER($1)', [entry.email]);
        if (existing.length > 0) {
          if (options.skipExisting) {
            resItem.appStatus = 'skipped';
            continue;
          }
          const finalEncPass = preserveExistingDbPass && existing[0].pass_encrypted ? existing[0].pass_encrypted : encPass;
          await pool.query(
            `UPDATE sending_inboxes
             SET sender_name = $1,
                 host = $2,
                 port = $3,
                 security_mode = $4,
                 user_name = $5,
                 pass_encrypted = $6,
                 imap_host = $7,
                 imap_port = $8,
                 daily_limit = $9,
                 folder_id = COALESCE($10, folder_id)
             WHERE id = $11`,
            [entry.senderName, eHost, ePort, eMode, entry.email, finalEncPass, eImapHost, eImapPort, entry.dailyLimit, targetFolderId, existing[0].id]
          );
          resItem.appStatus = 'updated';
        } else {
          await pool.query(
            `INSERT INTO sending_inboxes (sender_name, email, host, port, security_mode, user_name, pass_encrypted, imap_host, imap_port, daily_limit, sent_today, last_reset_date, warmup_active, folder_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, $11, TRUE, $12)`,
            [entry.senderName, entry.email, eHost, ePort, eMode, entry.email, encPass, eImapHost, eImapPort, entry.dailyLimit, todayUtc, targetFolderId]
          );
          resItem.appStatus = 'created';
        }
      } else {
        const existingIdx = memoryInboxes.findIndex((i) => String(i.email || '').toLowerCase() === entry.email);
        if (existingIdx >= 0) {
          if (options.skipExisting) {
            resItem.appStatus = 'skipped';
            continue;
          }
          const finalEncPass = preserveExistingDbPass && memoryInboxes[existingIdx].pass_encrypted
            ? memoryInboxes[existingIdx].pass_encrypted
            : encPass;
          memoryInboxes[existingIdx] = {
            ...memoryInboxes[existingIdx],
            sender_name: entry.senderName,
            host: eHost,
            port: ePort,
            security_mode: eMode,
            user_name: entry.email,
            user: entry.email,
            pass_encrypted: finalEncPass,
            imap_host: eImapHost,
            imap_port: eImapPort,
            daily_limit: entry.dailyLimit,
            folder_id: targetFolderId ?? memoryInboxes[existingIdx].folder_id ?? null
          };
          resItem.appStatus = 'updated';
        } else {
          memoryInboxes.push({
            id: memoryInboxes.length ? Math.max(...memoryInboxes.map((x) => Number(x.id) || 0)) + 1 : 1,
            sender_name: entry.senderName,
            email: entry.email,
            host: eHost,
            port: ePort,
            security_mode: eMode,
            user_name: entry.email,
            user: entry.email,
            pass_encrypted: encPass,
            imap_host: eImapHost,
            imap_port: eImapPort,
            daily_limit: entry.dailyLimit,
            sent_today: 0,
            last_reset_date: todayUtc,
            warmup_active: true,
            folder_id: targetFolderId
          });
          resItem.appStatus = 'created';
        }
      }
    } catch (dbErr: any) {
      resItem.appStatus = 'error';
      resItem.error = dbErr?.message || 'Failed to save inbox to database';
    }
  }

  clearCampaignPauseCaches();

  const results = Array.from(resultsMap.values());
  return {
    total: results.length,
    createdInStalwart: results.filter((r) => r.stalwartStatus === 'created').length,
    updatedInStalwart: results.filter((r) => r.stalwartStatus === 'updated').length,
    alreadyInStalwart: results.filter((r) => r.stalwartStatus === 'exists').length,
    stalwartErrors: results.filter((r) => r.stalwartStatus === 'error').length,
    createdInApp: results.filter((r) => r.appStatus === 'created').length,
    updatedInApp: results.filter((r) => r.appStatus === 'updated').length,
    appErrors: results.filter((r) => r.appStatus === 'error').length,
    stalwartMode,
    ranAt: new Date().toISOString(),
    results
  };
}

async function syncBulkMailboxesFromEnv(): Promise<BulkProvisionSummary> {
  const envEntries = parseBulkMailboxesEnv();
  const cfg = getStalwartAdminConfig();
  const summary = await provisionMailboxesInStalwartAndApp(envEntries, {
    defaultPassword: process.env.BULK_MAILBOX_DEFAULT_PASS,
    defaultDailyLimit: parsePositiveInt(process.env.BULK_MAILBOX_DAILY_LIMIT) ?? 30,
    createInStalwart: cfg.configured,
    autoCreateDomains: true
  });
  lastEnvBulkSyncSummary = summary;
  if (summary.total > 0) {
    console.log(
      `[Bulk Env Provision] Processed ${summary.total} mailbox(es) from BULK_MAILBOXES -> Stalwart (${summary.stalwartMode}): +${summary.createdInStalwart} created, ${summary.alreadyInStalwart} existing, ${summary.stalwartErrors} errors | App DB: +${summary.createdInApp} created, ${summary.updatedInApp} updated.`
    );
  }
  return summary;
}

// Record tombstones so permanently deleted emails NEVER reappear on future IMAP syncs
async function recordDeletedTombstones(msgs: any[]) {
  if (!Array.isArray(msgs) || msgs.length === 0) return;
  for (const m of msgs) {
    const acctLower = String(m?.account_email || '').trim().toLowerCase();
    if (!acctLower) continue;
    const rawId = extractRawMessageId(m.message_id, m.thread_id, m.raw_message_id).slice(0, 250);
    const fp = String(m.fingerprint || '').trim() || computeUniboxFingerprint(m.account_email, m.sender_email, m.subject, m.date, m.body_text);
    const tombRawId = rawId || `fp-${fp}`;
    if (dbConnected) {
      try {
        await pool.query(
          `INSERT INTO unibox_deleted_messages (account_email, raw_message_id, fingerprint, deleted_at)
           VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
           ON CONFLICT (account_email, raw_message_id)
           DO UPDATE SET fingerprint = COALESCE(NULLIF(EXCLUDED.fingerprint, ''), unibox_deleted_messages.fingerprint),
                         deleted_at = CURRENT_TIMESTAMP`,
          [acctLower, tombRawId, fp || null]
        );
      } catch (err: any) {
        console.warn('[Unibox Tombstone Warning]:', err?.message || err);
      }
    } else {
      memoryDeletedUniboxKeys.add(`${acctLower}::${tombRawId}`);
      if (fp) memoryDeletedUniboxFingerprints.add(`${acctLower}::${fp}`);
    }
  }
}

// Grouped real IMAP folder move / Trash / Permanent Delete (1 IMAP connection per mailbox)
async function imapApplyFolderAction(
  msgs: any[],
  action: 'trash' | 'permanent_delete' | 'inbox' | 'spam' | 'archive'
): Promise<{ imapUpdated: number }> {
  if (!Array.isArray(msgs) || msgs.length === 0) return { imapUpdated: 0 };
  const byAccount = new Map<string, any[]>();
  for (const m of msgs.slice(0, 200)) {
    const acct = String(m?.account_email || '').trim().toLowerCase();
    if (!acct) continue;
    if (!byAccount.has(acct)) byAccount.set(acct, []);
    byAccount.get(acct)!.push(m);
  }

  let imapUpdated = 0;

  for (const [acct, acctMsgs] of byAccount.entries()) {
    let client: ImapFlow | null = null;
    try {
      const creds = await resolveInboxCredentials(acct);
      if (!creds.pass) continue;
      client = await connectImapClient(creds.imapHost, creds.imapPort, creds.userName || creds.email, creds.pass);
      const boxes = await client.list();

      const inboxBox = boxes.find((b: any) => b.specialUse === '\\Inbox' || /^inbox$/i.test(b.name || ''));
      const spamBox = boxes.find((b: any) => b.specialUse === '\\Junk' || /(junk|spam|bulk)/i.test(b.name || b.path || ''));
      const sentBox = boxes.find((b: any) => b.specialUse === '\\Sent' || /(^|[/.])sent( items| messages| mail)?$/i.test(b.path || b.name || ''));
      const draftsBox = boxes.find((b: any) => b.specialUse === '\\Drafts' || /^drafts?$/i.test(b.name || ''));
      const trashBox = boxes.find(
        (b: any) =>
          b.specialUse === '\\Trash' ||
          /^(trash|deleted|deleted items|deleted messages|bin)$/i.test(b.name || '') ||
          /\[gmail\]\/(trash|bin)/i.test(String(b.path || ''))
      );
      const archiveBox = boxes.find((b: any) => b.specialUse === '\\Archive' || /^archive$/i.test(b.name || ''));

      const inboxPath = inboxBox?.path || inboxBox?.name || 'INBOX';
      const spamPath = spamBox?.path || spamBox?.name || 'Junk';
      const sentPath = sentBox?.path || sentBox?.name || 'Sent';
      const draftsPath = draftsBox?.path || draftsBox?.name || 'Drafts';
      const archivePath = archiveBox?.path || archiveBox?.name || '';
      let trashPath = trashBox?.path || trashBox?.name || '';

      if (!trashPath && action === 'trash') {
        try {
          await client.mailboxCreate('Trash');
          trashPath = 'Trash';
        } catch {
          trashPath = 'Trash';
        }
      }

      const toPath =
        action === 'trash'
          ? trashPath
          : action === 'inbox'
            ? inboxPath
            : action === 'spam'
              ? spamPath
              : action === 'archive'
                ? archivePath
                : '';

      // Group messages by candidate IMAP source folder(s)
      const folderBuckets = new Map<string, any[]>();
      const addToBucket = (fp: string, item: any) => {
        if (!fp) return;
        if (!folderBuckets.has(fp)) folderBuckets.set(fp, []);
        const list = folderBuckets.get(fp)!;
        if (!list.includes(item)) list.push(item);
      };

      for (const m of acctMsgs) {
        const logical = String(m.folder || 'inbox').toLowerCase();
        const inferred =
          logical === 'spam'
            ? spamPath
            : logical === 'trash'
              ? trashPath || inboxPath
              : logical === 'sent'
                ? sentPath
                : logical === 'drafts'
                  ? draftsPath
                  : logical === 'archive'
                    ? archivePath || inboxPath
                    : inboxPath;
        const primarySource = m.imap_folder || inferred;
        addToBucket(primarySource, m);
        if (action === 'permanent_delete') {
          if (trashPath && trashPath !== primarySource) addToBucket(trashPath, m);
        } else if (primarySource !== inferred) {
          addToBucket(inferred, m);
        }
      }

      for (const [sourcePath, bucketMsgs] of folderBuckets.entries()) {
        if (action !== 'permanent_delete' && (!toPath || sourcePath === toPath)) continue;
        let lock: any = null;
        try {
          lock = await client.getMailboxLock(sourcePath);
          const uids = new Set<number>();
          for (const m of bucketMsgs) {
            const rawId = extractRawMessageId(m.message_id, m.thread_id, m.raw_message_id);
            let foundForMsg = false;
            if (rawId && rawId.includes('@')) {
              try {
                const matched = await client.search({ header: { 'message-id': rawId } }, { uid: true });
                if (Array.isArray(matched) && matched.length > 0) {
                  matched.forEach((u: number) => uids.add(u));
                  foundForMsg = true;
                }
              } catch {
                // fallback to stored imap_uid below
              }
            }
            if (!foundForMsg && Number(m.imap_uid) > 0 && String(m.imap_folder || '') === sourcePath) {
              uids.add(Number(m.imap_uid));
            }
          }

          const uidList = Array.from(uids);
          if (uidList.length > 0) {
            if (action === 'permanent_delete') {
              await client.messageDelete(uidList, { uid: true });
              imapUpdated += uidList.length;
            } else if (toPath) {
              if (action === 'inbox') {
                await client.messageFlagsAdd(uidList, ['\\Seen'], { uid: true }).catch(() => {});
              }
              try {
                await client.messageMove(uidList, toPath, { uid: true });
              } catch {
                // Fallback for IMAP servers without MOVE extension: COPY + DELETE
                await client.messageCopy(uidList, toPath, { uid: true });
                await client.messageDelete(uidList, { uid: true });
              }
              imapUpdated += uidList.length;
            }
          }
        } catch (folderErr: any) {
          // Non-fatal: DB + tombstone state remains authoritative so message never reappears
          console.warn(`[Unibox IMAP ${action} Warning (${acct} / ${sourcePath})]:`, folderErr?.message || folderErr);
        } finally {
          if (lock) lock.release();
        }
      }
    } catch (imapErr: any) {
      console.warn(`[Unibox IMAP ${action} Warning (${acct})]:`, imapErr?.message || imapErr);
    } finally {
      if (client) {
        await client.logout().catch(() => {});
      }
    }
  }

  return { imapUpdated };
}

// Automatically permanently delete messages that have been in Trash longer than UNIBOX_TRASH_RETENTION_DAYS (default 30 days)
let lastTrashPurgeAt = 0;
async function purgeExpiredTrashMessages(force = false): Promise<number> {
  const now = Date.now();
  if (!force && now - lastTrashPurgeAt < 60 * 60 * 1000) return 0; // Run at most once per hour
  lastTrashPurgeAt = now;

  try {
    if (dbConnected) {
      const { rows } = await pool.query(
        `SELECT * FROM unibox_messages
         WHERE folder = 'trash'
           AND COALESCE(deleted_at, date) < NOW() - make_interval(days => $1)
         LIMIT 500`,
        [UNIBOX_TRASH_RETENTION_DAYS]
      );
      if (rows.length === 0) return 0;

      await recordDeletedTombstones(rows);
      const ids = rows.map((r: any) => Number(r.id)).filter((n: number) => Number.isFinite(n) && n > 0);
      if (ids.length > 0) {
        await pool.query('DELETE FROM unibox_messages WHERE id = ANY($1::int[])', [ids]);
      }
      await imapApplyFolderAction(rows.slice(0, 100), 'permanent_delete');
      console.log(`[Unibox Trash Auto-Purge] Permanently deleted ${rows.length} expired message(s) older than ${UNIBOX_TRASH_RETENTION_DAYS} days.`);
      return rows.length;
    }

    const cutoffMs = now - UNIBOX_TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    const expired = memoryUniboxMessages.filter((m) => {
      if (m.folder !== 'trash') return false;
      const ts = new Date(m.deleted_at || m.date || 0).getTime();
      return Number.isFinite(ts) && ts > 0 && ts < cutoffMs;
    });
    if (expired.length === 0) return 0;
    await recordDeletedTombstones(expired);
    const expiredIdSet = new Set(expired.map((m) => Number(m.id)));
    for (let i = memoryUniboxMessages.length - 1; i >= 0; i--) {
      if (expiredIdSet.has(Number(memoryUniboxMessages[i].id))) {
        memoryUniboxMessages.splice(i, 1);
      }
    }
    return expired.length;
  } catch (err: any) {
    console.warn('[Unibox Trash Auto-Purge Warning]:', err?.message || err);
    return 0;
  }
}

// Background Sync Interval with Overlap Lock
let isSyncing = false;
function startBackgroundSyncWorker() {
  // Always run hourly Trash retention purge (permanently deletes Trash older than UNIBOX_TRASH_RETENTION_DAYS)
  setInterval(() => {
    purgeExpiredTrashMessages(false).catch(() => {});
  }, 60 * 60 * 1000);

  if (!dbConnected) {
    console.log('[IMAP Sync] Background worker paused (PostgreSQL not connected in preview; use manual Sync Now when ready).');
    return;
  }

  setInterval(async () => {
    if (isSyncing) return;
    isSyncing = true;
    try {
      await purgeExpiredTrashMessages(false);
      await syncAllInboxes(false);
    } catch (err: any) {
      console.log('[IMAP Background Sync]:', err.message);
    } finally {
      isSyncing = false;
    }
  }, 120000); // every 2 minutes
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
    name: 'Stealth Mode (Zero Warmup Headers or Tags)',
    description: 'Sends completely clean plain-text emails with zero custom warmup headers or [OSW] subject codes, tracking threads invisibly in PostgreSQL by standard Message-ID.',
    trigger_event: 'on_send',
    condition_label: 'All outgoing stealth warmup emails',
    action_type: 'stealth_track',
    threshold_value: 1,
    enabled: true,
    is_system: true
  },
  {
    rule_key: 'auto_shield_spam',
    name: 'Auto-Shield Spam Protection',
    description: 'Automatically flags a mailbox as Needs Recovery and shields it from real campaigns when recent seed placement shows >15% Spam across 5+ checks.',
    trigger_event: 'on_spam_rate_high',
    condition_label: 'Seed Spam rate > 15% (min 5 checks)',
    action_type: 'shield_from_campaigns',
    threshold_value: 15,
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
    warmup_tag: 'STEALTH',
    inbox_landed: 0,
    promotions_landed: 0,
    spam_landed: 0,
    readiness_status: 'warming_up',
    auto_shield_paused: false,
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
    const { rows: inboxes } = await pool.query('SELECT id, sender_name, email, host, port, imap_host, imap_port, daily_limit, sent_today, warmup_active, folder_id FROM sending_inboxes ORDER BY id ASC');
    for (const ib of inboxes) {
      await pool.query(
        `INSERT INTO warmup_configs (email, enabled, last_reset_date) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING`,
        [ib.email, ib.warmup_active !== false, today]
      );
    }
    const { rows: configs } = await pool.query('SELECT * FROM warmup_configs ORDER BY id ASC');
    // Daily rollover & gradual ramp-up calculation (only increment warmup_day for enabled mailboxes)
    for (const cfg of configs) {
      if (cfg.last_reset_date && cfg.last_reset_date !== today) {
        const nextDay = cfg.enabled ? (cfg.warmup_day || 1) + 1 : (cfg.warmup_day || 1);
        const nextTarget = cfg.graduated_at
          ? Math.max(1, Number(cfg.current_daily_target) || 5)
          : cfg.enabled
            ? Math.min(cfg.daily_limit || 40, (cfg.current_daily_target || cfg.start_volume || 5) + (cfg.daily_ramp_increment || 3))
            : (cfg.current_daily_target || cfg.start_volume || 5);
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
        folder_id: ib?.folder_id != null ? Number(ib.folder_id) : null,
        send_daily_limit: Number(ib?.daily_limit) || 30,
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
      folder_id: ib?.folder_id != null ? Number(ib.folder_id) : null,
      send_daily_limit: Number(ib?.daily_limit) || 30,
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

const MAIL_PROVIDER_PRESETS: Record<string, {
  provider: string;
  smtpHost: string;
  smtpPort: number;
  securityMode: 'SSL/TLS' | 'STARTTLS';
  imapHost: string;
  imapPort: number;
}> = {
  gmail: {
    provider: 'Gmail',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    securityMode: 'SSL/TLS',
    imapHost: 'imap.gmail.com',
    imapPort: 993
  },
  outlook: {
    provider: 'Outlook',
    smtpHost: 'smtp-mail.outlook.com',
    smtpPort: 587,
    securityMode: 'STARTTLS',
    imapHost: 'outlook.office365.com',
    imapPort: 993
  },
  yahoo: {
    provider: 'Yahoo',
    smtpHost: 'smtp.mail.yahoo.com',
    smtpPort: 465,
    securityMode: 'SSL/TLS',
    imapHost: 'imap.mail.yahoo.com',
    imapPort: 993
  }
};

function inferSeedProviderPreset(email: string, explicitProvider?: string) {
  const lowerProv = String(explicitProvider || '').trim().toLowerCase();
  const domain = String(email || '').split('@')[1]?.toLowerCase() || '';
  if (lowerProv.includes('gmail') || lowerProv.includes('google') || /gmail\.com|googlemail\.com/i.test(domain)) {
    return MAIL_PROVIDER_PRESETS.gmail;
  }
  if (lowerProv.includes('outlook') || lowerProv.includes('microsoft') || lowerProv.includes('hotmail') || /outlook\.|hotmail\.|live\.|msn\./i.test(domain)) {
    return MAIL_PROVIDER_PRESETS.outlook;
  }
  if (lowerProv.includes('yahoo') || /yahoo\.|ymail\.|aol\./i.test(domain)) {
    return MAIL_PROVIDER_PRESETS.yahoo;
  }
  return {
    provider: explicitProvider && explicitProvider.trim() ? explicitProvider.trim().slice(0, 60) : 'Custom SMTP',
    smtpHost: domain ? `mail.${domain}` : STALWART_HOST,
    smtpPort: 465,
    securityMode: 'SSL/TLS' as const,
    imapHost: domain ? `mail.${domain}` : STALWART_HOST,
    imapPort: 993
  };
}

function isSafeExternalMailHost(rawHost: string): boolean {
  const host = String(rawHost || '').trim().toLowerCase();
  if (!host || host.length > 253 || !host.includes('.')) return false;
  if (!/^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])$/i.test(host)) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^0\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return false;
  }
  return true;
}

function sanitizeSeedPeer(p: any) {
  if (!p) return null;
  const { pass_encrypted, ...rest } = p;
  return {
    ...rest,
    has_password: Boolean(pass_encrypted && String(pass_encrypted).length > 0),
    daily_reply_limit: Number(rest.daily_reply_limit) || 15,
    replies_today: Number(rest.replies_today) || 0,
    smtp_port: Number(rest.smtp_port) || 465,
    imap_port: Number(rest.imap_port) || 993,
    security_mode: rest.security_mode || (Number(rest.smtp_port) === 587 ? 'STARTTLS' : 'SSL/TLS')
  };
}

interface WarmupPipelineSettings {
  batch_size: number;
  min_warmup_days: number;
  min_gmail_inbox_pct: number;
  max_gmail_spam_pct: number;
  min_gmail_checks: number;
  min_batch_pass_pct: number;
  auto_advance_next_batch: boolean;
  keep_warm_daily_target: number;
  folder_name_prefix: string;
}

async function getWarmupPipelineSettings(): Promise<WarmupPipelineSettings> {
  if (dbConnected) {
    try {
      await pool.query('INSERT INTO warmup_pipeline_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING');
      const { rows } = await pool.query('SELECT * FROM warmup_pipeline_settings WHERE id = 1');
      if (rows[0]) {
        return {
          batch_size: Math.max(5, Math.min(200, Number(rows[0].batch_size) || 50)),
          min_warmup_days: Math.max(1, Math.min(60, Number(rows[0].min_warmup_days) || 7)),
          min_gmail_inbox_pct: Math.max(50, Math.min(100, Number(rows[0].min_gmail_inbox_pct) || 90)),
          max_gmail_spam_pct: Math.max(0, Math.min(50, Number(rows[0].max_gmail_spam_pct ?? 0))),
          min_gmail_checks: Math.max(1, Math.min(100, Number(rows[0].min_gmail_checks) || 5)),
          min_batch_pass_pct: Math.max(50, Math.min(100, Number(rows[0].min_batch_pass_pct) || 90)),
          auto_advance_next_batch: rows[0].auto_advance_next_batch !== false,
          keep_warm_daily_target: Math.max(0, Math.min(30, Number(rows[0].keep_warm_daily_target ?? 5))),
          folder_name_prefix: String(rows[0].folder_name_prefix || 'Warmed Batch').trim().slice(0, 60) || 'Warmed Batch'
        };
      }
    } catch {
      // fall through to defaults
    }
  }
  return {
    batch_size: memoryPipelineSettings.batch_size,
    min_warmup_days: memoryPipelineSettings.min_warmup_days,
    min_gmail_inbox_pct: memoryPipelineSettings.min_gmail_inbox_pct,
    max_gmail_spam_pct: memoryPipelineSettings.max_gmail_spam_pct,
    min_gmail_checks: memoryPipelineSettings.min_gmail_checks,
    min_batch_pass_pct: memoryPipelineSettings.min_batch_pass_pct,
    auto_advance_next_batch: memoryPipelineSettings.auto_advance_next_batch,
    keep_warm_daily_target: memoryPipelineSettings.keep_warm_daily_target,
    folder_name_prefix: memoryPipelineSettings.folder_name_prefix
  };
}

function computeWarmupReadiness(cfg: any, settings?: WarmupPipelineSettings): {
  readiness_status: 'ready' | 'warming_up' | 'needs_recovery';
  placement_score: number | null;
  total_checked: number;
  gmail_checked: number;
  gmail_inbox_pct: number | null;
  gmail_primary_pct: number | null;
  gmail_spam_pct: number | null;
  ready_checklist: {
    daysOk: boolean;
    checksOk: boolean;
    gmailInboxOk: boolean;
    zeroSpamOk: boolean;
  };
} {
  const minDays = settings?.min_warmup_days ?? 7;
  const minInboxPct = settings?.min_gmail_inbox_pct ?? 90;
  const maxSpamPct = settings?.max_gmail_spam_pct ?? 0;
  const minChecks = settings?.min_gmail_checks ?? 5;

  const inbox = Number(cfg?.inbox_landed) || 0;
  const promo = Number(cfg?.promotions_landed) || 0;
  const spam = Number(cfg?.spam_landed) || 0;
  const total = inbox + promo + spam;
  const score = total > 0 ? Math.round(((inbox + promo * 0.6) / total) * 100) : null;
  const spamPct = total > 0 ? Math.round((spam / total) * 100) : 0;

  const gInbox = Number(cfg?.gmail_inbox_landed) || 0;
  const gPromo = Number(cfg?.gmail_promotions_landed) || 0;
  const gSpam = Number(cfg?.gmail_spam_landed) || 0;
  const gTotal = gInbox + gPromo + gSpam;
  const gmailPrimaryPct = gTotal > 0 ? Math.round((gInbox / gTotal) * 100) : null;
  const gmailInboxPct = gTotal > 0 ? Math.round(((gInbox + gPromo * 0.5) / gTotal) * 100) : score;
  const gmailSpamPct = gTotal > 0 ? Math.round((gSpam / gTotal) * 100) : (total > 0 ? spamPct : null);

  const effectiveChecked = gTotal > 0 ? gTotal : total;
  const effectiveInboxPct = gmailInboxPct ?? 0;
  const effectiveSpamPct = gmailSpamPct ?? 0;
  const warmupDay = Number(cfg?.warmup_day) || 1;

  const daysOk = warmupDay >= minDays;
  const checksOk = effectiveChecked >= minChecks;
  const gmailInboxOk = effectiveChecked > 0 && effectiveInboxPct >= minInboxPct;
  const zeroSpamOk = effectiveChecked > 0 ? effectiveSpamPct <= maxSpamPct : !cfg?.auto_shield_paused;

  const isSpamAlert =
    Boolean(cfg?.auto_shield_paused) ||
    (gTotal >= 3 && (gSpam / gTotal) * 100 > Math.max(maxSpamPct, 10)) ||
    (total >= 5 && (spam / total) * 100 > Math.max(15, maxSpamPct));

  if (isSpamAlert) {
    return {
      readiness_status: 'needs_recovery',
      placement_score: score,
      total_checked: total,
      gmail_checked: gTotal,
      gmail_inbox_pct: gmailInboxPct,
      gmail_primary_pct: gmailPrimaryPct,
      gmail_spam_pct: gmailSpamPct,
      ready_checklist: { daysOk, checksOk, gmailInboxOk, zeroSpamOk: false }
    };
  }

  if (cfg?.graduated_at || (daysOk && checksOk && gmailInboxOk && zeroSpamOk)) {
    return {
      readiness_status: 'ready',
      placement_score: score,
      total_checked: total,
      gmail_checked: gTotal,
      gmail_inbox_pct: gmailInboxPct,
      gmail_primary_pct: gmailPrimaryPct,
      gmail_spam_pct: gmailSpamPct,
      ready_checklist: { daysOk: true, checksOk: true, gmailInboxOk: true, zeroSpamOk: true }
    };
  }

  return {
    readiness_status: 'warming_up',
    placement_score: score,
    total_checked: total,
    gmail_checked: gTotal,
    gmail_inbox_pct: gmailInboxPct,
    gmail_primary_pct: gmailPrimaryPct,
    gmail_spam_pct: gmailSpamPct,
    ready_checklist: { daysOk, checksOk, gmailInboxOk, zeroSpamOk }
  };
}

async function ensureCampaignFolderByName(name: string, color = 'emerald', description = ''): Promise<{ id: number; name: string }> {
  const cleanName = String(name || 'Warmed Batch').trim().slice(0, 80);
  if (dbConnected) {
    const { rows: existing } = await pool.query('SELECT id, name FROM inbox_folders WHERE LOWER(name) = LOWER($1) LIMIT 1', [cleanName]);
    if (existing[0]) return { id: Number(existing[0].id), name: String(existing[0].name) };
    const { rows: created } = await pool.query(
      'INSERT INTO inbox_folders (name, color, description) VALUES ($1, $2, $3) RETURNING id, name',
      [cleanName, color, description.slice(0, 240)]
    );
    return { id: Number(created[0].id), name: String(created[0].name) };
  }
  const existing = memoryInboxFolders.find((f) => f.name.toLowerCase() === cleanName.toLowerCase());
  if (existing) return { id: existing.id, name: existing.name };
  const created = {
    id: memoryInboxFolders.length ? Math.max(...memoryInboxFolders.map((f) => f.id)) + 1 : 1,
    name: cleanName,
    color,
    description: description.slice(0, 240),
    created_at: new Date().toISOString()
  };
  memoryInboxFolders.push(created);
  return { id: created.id, name: created.name };
}

async function getWarmupBatchesRaw(): Promise<any[]> {
  if (dbConnected) {
    const { rows } = await pool.query('SELECT * FROM warmup_batches ORDER BY batch_number ASC, id ASC');
    return rows;
  }
  return [...memoryWarmupBatches].sort((a, b) => (Number(a.batch_number) || 0) - (Number(b.batch_number) || 0));
}

async function evaluateAndAdvanceWarmupBatches(options: {
  batchId?: number;
  forceGraduate?: boolean;
  includeWarming?: boolean;
} = {}): Promise<{
  graduatedBatches: number[];
  graduatedMailboxes: number;
  heldForSpam: number;
  activatedNextBatch: { id: number; name: string; count: number } | null;
}> {
  const settings = await getWarmupPipelineSettings();
  const batches = await getWarmupBatchesRaw();
  const configs = await ensureWarmupConfigsForInboxes();

  const targetBatches = options.batchId
    ? batches.filter((b) => Number(b.id) === Number(options.batchId))
    : batches.filter((b) => String(b.status) === 'warming');

  const graduatedBatches: number[] = [];
  let graduatedMailboxes = 0;
  let heldForSpam = 0;
  let activatedNextBatch: { id: number; name: string; count: number } | null = null;

  for (const batch of targetBatches) {
    const bid = Number(batch.id);
    const members = configs.filter((c) => Number(c.batch_id) === bid);
    if (members.length === 0) continue;

    const evaluated = members.map((cfg) => ({ cfg, r: computeWarmupReadiness(cfg, settings) }));
    const readyMembers = evaluated.filter((x) => x.r.readiness_status === 'ready');
    const spamMembers = evaluated.filter((x) => x.r.readiness_status === 'needs_recovery');
    const cleanMembers = evaluated.filter((x) => x.r.readiness_status !== 'needs_recovery');
    const passPct = Math.round((readyMembers.length / members.length) * 100);

    const shouldGraduate = options.forceGraduate
      ? (options.includeWarming ? cleanMembers.length > 0 : readyMembers.length > 0)
      : passPct >= settings.min_batch_pass_pct;

    if (!shouldGraduate) continue;

    const toGraduate = options.forceGraduate && options.includeWarming ? cleanMembers : readyMembers;
    const toGraduateEmails = toGraduate.map((x) => String(x.cfg.email).toLowerCase());
    if (toGraduateEmails.length === 0) continue;

    const folderName = `${settings.folder_name_prefix} ${batch.batch_number}`.trim();
    const targetFolder = await ensureCampaignFolderByName(
      folderName,
      'emerald',
      `Gmail-verified warmed mailboxes from Batch ${batch.batch_number} — Ready for campaigns`
    );

    const keepWarmTarget = Math.max(0, Number(settings.keep_warm_daily_target) || 5);
    const keepWarmEnabled = keepWarmTarget > 0;
    const nowIso = new Date().toISOString();

    if (dbConnected) {
      await pool.query(
        `UPDATE sending_inboxes SET folder_id = $1, warmup_active = $2 WHERE LOWER(email) = ANY($3::text[])`,
        [targetFolder.id, keepWarmEnabled, toGraduateEmails]
      );
      await pool.query(
        `UPDATE warmup_configs
         SET graduated_at = COALESCE(graduated_at, CURRENT_TIMESTAMP),
             readiness_status = 'ready',
             enabled = $1,
             status = CASE WHEN $1 THEN 'active' ELSE 'paused' END,
             current_daily_target = CASE WHEN $2 > 0 THEN $2 ELSE current_daily_target END,
             updated_at = CURRENT_TIMESTAMP
         WHERE LOWER(email) = ANY($3::text[])`,
        [keepWarmEnabled, keepWarmTarget, toGraduateEmails]
      );
      await pool.query(
        `UPDATE warmup_batches
         SET status = 'ready',
             target_folder_id = $1,
             target_folder_name = $2,
             keep_warm_daily_target = $3,
             graduated_at = COALESCE(graduated_at, CURRENT_TIMESTAMP)
         WHERE id = $4`,
        [targetFolder.id, targetFolder.name, keepWarmTarget, bid]
      );
    } else {
      const emailSet = new Set(toGraduateEmails);
      memoryInboxes.forEach((ib) => {
        if (emailSet.has(String(ib.email || '').toLowerCase())) {
          ib.folder_id = targetFolder.id;
          ib.warmup_active = keepWarmEnabled;
        }
      });
      memoryWarmupConfigs.forEach((c) => {
        if (emailSet.has(String(c.email || '').toLowerCase())) {
          c.graduated_at = c.graduated_at || nowIso;
          c.readiness_status = 'ready';
          c.enabled = keepWarmEnabled;
          c.status = keepWarmEnabled ? 'active' : 'paused';
          if (keepWarmTarget > 0) c.current_daily_target = keepWarmTarget;
          c.updated_at = nowIso;
        }
      });
      const memBatch = memoryWarmupBatches.find((b) => Number(b.id) === bid);
      if (memBatch) {
        memBatch.status = 'ready';
        memBatch.target_folder_id = targetFolder.id;
        memBatch.target_folder_name = targetFolder.name;
        memBatch.keep_warm_daily_target = keepWarmTarget;
        memBatch.graduated_at = memBatch.graduated_at || nowIso;
      }
    }

    graduatedBatches.push(bid);
    graduatedMailboxes += toGraduateEmails.length;
    heldForSpam += spamMembers.length;

    await recordWarmupLog({
      from_email: `Batch ${batch.batch_number}`,
      to_email: targetFolder.name,
      action_type: 'rule_triggered',
      subject: `Batch ${batch.batch_number} graduated -> "${targetFolder.name}" (${toGraduateEmails.length}/${members.length} ready)`,
      status: 'success',
      folder_placement: 'inbox',
      detail: spamMembers.length > 0
        ? `Moved ${toGraduateEmails.length} Gmail-verified mailbox(es) to "${targetFolder.name}" (Keep-Warm: ${keepWarmTarget}/day). Held ${spamMembers.length} spam-alert mailbox(es) for recovery.`
        : `All ${toGraduateEmails.length} mailbox(es) verified and moved to "${targetFolder.name}" (Keep-Warm: ${keepWarmTarget}/day).`
    });

    // Auto-start the next queued batch of 50!
    if (settings.auto_advance_next_batch) {
      const allBatchesLatest = await getWarmupBatchesRaw();
      const hasAnotherWarming = allBatchesLatest.some((b) => Number(b.id) !== bid && String(b.status) === 'warming');
      if (!hasAnotherWarming) {
        const nextQueued = allBatchesLatest.find((b) => String(b.status) === 'queued');
        if (nextQueued) {
          const nextId = Number(nextQueued.id);
          const nextMembers = configs.filter((c) => Number(c.batch_id) === nextId);
          const nextEmails = nextMembers.map((c) => String(c.email).toLowerCase());
          if (dbConnected) {
            await pool.query(
              `UPDATE warmup_batches SET status = 'warming', started_at = COALESCE(started_at, CURRENT_TIMESTAMP) WHERE id = $1`,
              [nextId]
            );
            if (nextEmails.length > 0) {
              await pool.query(
                `UPDATE warmup_configs SET enabled = TRUE, status = 'ramping', updated_at = CURRENT_TIMESTAMP WHERE LOWER(email) = ANY($1::text[])`,
                [nextEmails]
              );
              await pool.query(
                `UPDATE sending_inboxes SET warmup_active = TRUE WHERE LOWER(email) = ANY($1::text[])`,
                [nextEmails]
              );
            }
          } else {
            const memNext = memoryWarmupBatches.find((b) => Number(b.id) === nextId);
            if (memNext) {
              memNext.status = 'warming';
              memNext.started_at = memNext.started_at || nowIso;
            }
            const nextSet = new Set(nextEmails);
            memoryWarmupConfigs.forEach((c) => {
              if (nextSet.has(String(c.email || '').toLowerCase())) {
                c.enabled = true;
                c.status = 'ramping';
              }
            });
            memoryInboxes.forEach((ib) => {
              if (nextSet.has(String(ib.email || '').toLowerCase())) ib.warmup_active = true;
            });
          }

          activatedNextBatch = { id: nextId, name: String(nextQueued.name), count: nextEmails.length };
          await recordWarmupLog({
            from_email: String(nextQueued.name),
            to_email: 'Gmail Seed Pool',
            action_type: 'rule_triggered',
            subject: `Auto-started ${nextQueued.name} (${nextEmails.length} mailboxes)`,
            status: 'success',
            folder_placement: 'inbox',
            detail: `Activated automatically after Batch ${batch.batch_number} graduated to "${targetFolder.name}".`
          });
        }
      }
    }
  }

  return { graduatedBatches, graduatedMailboxes, heldForSpam, activatedNextBatch };
}

async function getWarmupPeers(includeEncrypted = false): Promise<any[]> {
  const today = new Date().toISOString().slice(0, 10);
  if (dbConnected) {
    await pool.query(
      `UPDATE warmup_seed_peers SET replies_today = 0, last_reset_date = $1 WHERE last_reset_date IS DISTINCT FROM $1`,
      [today]
    );
    const { rows } = await pool.query('SELECT * FROM warmup_seed_peers ORDER BY id DESC');
    return includeEncrypted ? rows : rows.map(sanitizeSeedPeer);
  }
  memoryWarmupPeers.forEach((p) => {
    if (p.last_reset_date !== today) {
      p.replies_today = 0;
      p.last_reset_date = today;
    }
  });
  return includeEncrypted ? [...memoryWarmupPeers] : memoryWarmupPeers.map(sanitizeSeedPeer);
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

async function resolveInboxCredentials(email: string): Promise<{ email: string; userName: string; senderName: string; pass: string; host: string; port: number; securityMode: string; imapHost: string; imapPort: number }> {
  let inbox: any = null;
  if (dbConnected) {
    const { rows } = await pool.query('SELECT * FROM sending_inboxes WHERE LOWER(email) = LOWER($1)', [email]);
    inbox = rows[0] || null;
  } else {
    inbox = memoryInboxes.find((i) => i.email.toLowerCase() === email.toLowerCase()) || null;
  }

  let pass = inbox?.pass_encrypted ? decrypt(inbox.pass_encrypted) : '';
  if (!pass) pass = getMailPassword(email);

  const resolvedHost = inbox?.host || STALWART_HOST;
  const resolvedPort = Number(inbox?.port) || STALWART_SMTP_PORT;
  const resolvedSecurity = inbox?.security_mode
    ? String(inbox.security_mode).toUpperCase()
    : (resolvedPort === 465 ? 'SSL/TLS' : 'STARTTLS');

  return {
    email: inbox?.email || email,
    userName: inbox?.user_name || inbox?.email || email,
    senderName: inbox?.sender_name || email.split('@')[0],
    pass,
    host: resolvedHost,
    port: resolvedPort,
    securityMode: resolvedSecurity,
    imapHost: inbox?.imap_host || STALWART_HOST,
    imapPort: Number(inbox?.imap_port) || STALWART_IMAP_PORT
  };
}

async function sendWarmupSmtpEmail(params: {
  fromEmail: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  warmupTag?: string;
  inReplyTo?: string;
  seedCredentials?: {
    email: string;
    senderName?: string;
    pass: string;
    host: string;
    port: number;
    securityMode: string;
    imapHost?: string;
    imapPort?: number;
  };
}) {
  const creds = params.seedCredentials
    ? {
        email: params.seedCredentials.email,
        userName: params.seedCredentials.email,
        senderName: params.seedCredentials.senderName || params.seedCredentials.email.split('@')[0],
        pass: params.seedCredentials.pass,
        host: params.seedCredentials.host,
        port: params.seedCredentials.port,
        securityMode: params.seedCredentials.securityMode,
        imapHost: params.seedCredentials.imapHost || '',
        imapPort: params.seedCredentials.imapPort || 993
      }
    : await resolveInboxCredentials(params.fromEmail);

  if (!creds.pass) {
    throw new Error(`Missing mailbox password for ${creds.email}. Add an App Password or mailbox credential first.`);
  }

  // STEALTH MODE: Zero [OSW-XXXX] subject tags and zero X-Outreach-Warmup headers.
  // Emails look 100% identical to genuine 1-to-1 human plain-text correspondence.
  const finalSubject = params.inReplyTo
    ? (params.subject.startsWith('Re:') ? params.subject : `Re: ${params.subject}`)
    : params.subject;

  const smtpSecure = String(creds.securityMode || '').toUpperCase() === 'SSL/TLS' || Number(creds.port) === 465;
  const senderDomain = creds.email.split('@')[1] || 'myclass.website';
  const generatedMessageId = `<${crypto.randomUUID()}@${senderDomain}>`;

  const transporter = nodemailer.createTransport({
    host: creds.host,
    port: creds.port,
    secure: smtpSecure,
    requireTLS: !smtpSecure,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 18000,
    auth: { user: creds.userName || creds.email, pass: creds.pass },
    tls: { rejectUnauthorized: false, servername: creds.host }
  });

  const headers: Record<string, string> = {};
  if (params.inReplyTo) {
    headers['In-Reply-To'] = params.inReplyTo;
    headers['References'] = params.inReplyTo;
  }

  let info: any;
  try {
    info = await transporter.sendMail({
      from: `"${creds.senderName}" <${creds.email}>`,
      to: params.toEmail,
      subject: finalSubject,
      text: params.bodyText,
      messageId: generatedMessageId,
      ...(Object.keys(headers).length > 0 ? { headers } : {})
    });
  } finally {
    try {
      transporter.close();
    } catch {
      // ignore
    }
  }

  const messageId = info.messageId || generatedMessageId;

  // Append to Stalwart IMAP Sent folder for local sending mailboxes (Gmail/Outlook auto-save Sent on SMTP)
  if (!params.seedCredentials && creds.imapHost) {
    try {
      const mail = new MailComposer({
        from: `"${creds.senderName}" <${creds.email}>`,
        to: params.toEmail,
        subject: finalSubject,
        text: params.bodyText,
        messageId,
        ...(Object.keys(headers).length > 0 ? { headers } : {})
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
  }

  return { messageId, subject: finalSubject };
}

async function testSeedPeerConnection(peer: any): Promise<{ ok: boolean; smtpOk: boolean; imapOk: boolean; message: string }> {
  const pass = peer?.pass_encrypted ? decrypt(peer.pass_encrypted) : '';
  if (!pass) {
    return { ok: false, smtpOk: false, imapOk: false, message: 'No App Password / password saved for this seed account.' };
  }
  const smtpHost = String(peer.smtp_host || '').trim();
  const imapHost = String(peer.imap_host || '').trim();
  if (!isSafeExternalMailHost(smtpHost) || !isSafeExternalMailHost(imapHost)) {
    return { ok: false, smtpOk: false, imapOk: false, message: 'Invalid or disallowed SMTP/IMAP host.' };
  }

  let smtpOk = false;
  let imapOk = false;
  let smtpErrMsg = '';
  let imapErrMsg = '';

  const smtpPort = Number(peer.smtp_port) || 465;
  const smtpSecure = String(peer.security_mode || '').toUpperCase() === 'SSL/TLS' || smtpPort === 465;
  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpSecure,
    requireTLS: !smtpSecure,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    auth: { user: peer.email, pass },
    tls: { rejectUnauthorized: false, servername: smtpHost }
  });
  try {
    await transporter.verify();
    smtpOk = true;
  } catch (err: any) {
    smtpErrMsg = err?.message || 'SMTP verification failed';
  } finally {
    try { transporter.close(); } catch {}
  }

  const imapClient = new ImapFlow({
    host: imapHost,
    port: Number(peer.imap_port) || 993,
    secure: true,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    auth: { user: peer.email, pass },
    tls: { rejectUnauthorized: false, servername: imapHost },
    logger: false
  });
  try {
    await imapClient.connect();
    await imapClient.list();
    imapOk = true;
    await imapClient.logout();
  } catch (err: any) {
    imapErrMsg = err?.message || 'IMAP login failed';
    try { await imapClient.logout(); } catch {}
  }

  const ok = smtpOk && imapOk;
  const message = ok
    ? `SMTP (${smtpHost}:${smtpPort}) & IMAP (${imapHost}:${peer.imap_port || 993}) verified.`
    : [
        smtpOk ? 'SMTP OK' : `SMTP failed: ${smtpErrMsg}`,
        imapOk ? 'IMAP OK' : `IMAP failed: ${imapErrMsg}`
      ].join(' | ');

  if (dbConnected && peer.id) {
    await pool.query(
      `UPDATE warmup_seed_peers SET last_test_ok = $1, last_test_message = $2, last_tested_at = CURRENT_TIMESTAMP WHERE id = $3`,
      [ok, message, peer.id]
    );
  } else {
    const mem = memoryWarmupPeers.find((p) => p.id === peer.id);
    if (mem) {
      mem.last_test_ok = ok;
      mem.last_test_message = message;
      mem.last_tested_at = new Date().toISOString();
    }
  }
  return { ok, smtpOk, imapOk, message };
}

function normalizeMessageId(id?: string | null): string {
  return String(id || '').trim().replace(/^<|>$/g, '').toLowerCase();
}

async function locateAndEngageMessageViaImap(params: {
  email: string;
  pass: string;
  imapHost: string;
  imapPort: number;
  messageId: string;
  fromEmail: string;
  subject: string;
  rescueFromSpam: boolean;
  markImportant: boolean;
}): Promise<{
  found: boolean;
  placement: 'primary' | 'promotions' | 'spam' | 'unknown';
  rescued: boolean;
  detail: string;
}> {
  if (!isSafeExternalMailHost(params.imapHost)) {
    return { found: false, placement: 'unknown', rescued: false, detail: 'Disallowed IMAP host' };
  }
  const client = new ImapFlow({
    host: params.imapHost,
    port: params.imapPort || 993,
    secure: true,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    auth: { user: params.email, pass: params.pass },
    tls: { rejectUnauthorized: false, servername: params.imapHost },
    logger: false
  });

  const targetMid = normalizeMessageId(params.messageId);
  const targetFrom = params.fromEmail.toLowerCase();
  const targetSubj = String(params.subject || '').trim().toLowerCase();

  try {
    await client.connect();
    const mailboxes = await client.list();
    const spamFolder = mailboxes.find(
      (m: any) => m.specialUse === '\\Junk' || /(\[gmail\]\/spam|\bspam\b|\bjunk\b)/i.test(m.path || m.name || '')
    );

    const searchFolderForMessage = async (folderPath: string): Promise<{ uid: number; labels: string[] } | null> => {
      const lock = await client.getMailboxLock(folderPath);
      try {
        const total = client.mailbox && typeof client.mailbox === 'object' && 'exists' in client.mailbox ? Number((client.mailbox as any).exists) || 0 : 0;
        if (total === 0) return null;
        const start = Math.max(1, total - 39);
        for await (const msg of client.fetch(`${start}:*`, { envelope: true, uid: true, labels: true } as any)) {
          const envMid = normalizeMessageId(msg.envelope?.messageId);
          const envFrom = String(msg.envelope?.from?.[0]?.address || '').toLowerCase();
          const envSubj = String(msg.envelope?.subject || '').trim().toLowerCase();
          const matchesId = Boolean(targetMid && envMid && envMid === targetMid);
          const matchesFallback = Boolean(envFrom === targetFrom && targetSubj && envSubj.includes(targetSubj.slice(0, 32)));
          if ((matchesId || matchesFallback) && msg.uid) {
            const labels: string[] = Array.isArray((msg as any).labels)
              ? (msg as any).labels.map((l: any) => String(l))
              : (msg as any).labels instanceof Set
                ? Array.from((msg as any).labels).map((l: any) => String(l))
                : [];
            return { uid: msg.uid, labels };
          }
        }
        return null;
      } finally {
        lock.release();
      }
    };

    // 1. Check Spam / Junk folder first
    if (spamFolder) {
      const spamPath = spamFolder.path || spamFolder.name;
      const foundInSpam = await searchFolderForMessage(spamPath);
      if (foundInSpam) {
        let rescued = false;
        if (params.rescueFromSpam) {
          const lock = await client.getMailboxLock(spamPath);
          try {
            const flags = params.markImportant ? ['\\Seen', '\\Flagged'] : ['\\Seen'];
            await client.messageFlagsAdd(foundInSpam.uid, flags, { uid: true });
            await client.messageMove(foundInSpam.uid, 'INBOX', { uid: true });
            rescued = true;
          } finally {
            lock.release();
          }
        }
        await client.logout();
        return {
          found: true,
          placement: 'spam',
          rescued,
          detail: rescued ? `Found in ${spamPath} — rescued to Primary INBOX & flagged Important` : `Landed in ${spamPath}`
        };
      }
    }

    // 2. Check Primary INBOX (and inspect Gmail category labels if present)
    const foundInInbox = await searchFolderForMessage('INBOX');
    if (foundInInbox) {
      const isPromotions = foundInInbox.labels.some((l) => /promotions|category_promotions/i.test(l));
      const lock = await client.getMailboxLock('INBOX');
      try {
        const flags = params.markImportant ? ['\\Seen', '\\Flagged'] : ['\\Seen'];
        await client.messageFlagsAdd(foundInInbox.uid, flags, { uid: true });
      } finally {
        lock.release();
      }
      await client.logout();
      return {
        found: true,
        placement: isPromotions ? 'promotions' : 'primary',
        rescued: false,
        detail: isPromotions
          ? 'Landed in Promotions tab — marked Read & Important'
          : 'Landed in Primary INBOX — marked Read & Important'
      };
    }

    await client.logout();
    return { found: false, placement: 'unknown', rescued: false, detail: 'Message not delivered to seed IMAP yet' };
  } catch (err: any) {
    try { await client.logout(); } catch {}
    return { found: false, placement: 'unknown', rescued: false, detail: `IMAP check error: ${err?.message || 'connection failed'}` };
  }
}

async function scanAndRescueSpamForInbox(email: string, warmupTag: string, markImportant: boolean): Promise<{ rescued: number; scanned: number; error?: string }> {
  const creds = await resolveInboxCredentials(email);
  if (!creds.pass) {
    return { rescued: 0, scanned: 0, error: `Missing mailbox password for ${email}` };
  }

  // Look up recent tracked stealth warmup Message-IDs destined for this inbox
  const trackedMessageIds = new Set<string>();
  if (dbConnected) {
    try {
      const { rows } = await pool.query(
        `SELECT message_id FROM warmup_dispatches WHERE LOWER(to_email) = LOWER($1) AND created_at >= NOW() - INTERVAL '7 days'`,
        [email]
      );
      rows.forEach((r: any) => trackedMessageIds.add(normalizeMessageId(r.message_id)));
    } catch {
      // ignore
    }
  } else {
    memoryWarmupDispatches
      .filter((d) => String(d.to_email || '').toLowerCase() === email.toLowerCase())
      .forEach((d) => trackedMessageIds.add(normalizeMessageId(d.message_id)));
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
          const envMid = normalizeMessageId(msg.envelope?.messageId);
          const rawStr = msg.source ? msg.source.toString('utf8', 0, 2048) : '';
          const isWarmup =
            (envMid && trackedMessageIds.has(envMid)) ||
            rawStr.includes('X-Outreach-Warmup: true') ||
            (warmupTag && warmupTag !== 'STEALTH' && subj.includes(`[${warmupTag}-`));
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

async function updateSenderPlacementStats(
  senderEmail: string,
  placement: 'primary' | 'promotions' | 'spam',
  rescued: boolean,
  provider?: string
) {
  const col = placement === 'spam' ? 'spam_landed' : placement === 'promotions' ? 'promotions_landed' : 'inbox_landed';
  const isGmail = /gmail|google/i.test(String(provider || ''));
  const gCol = placement === 'spam' ? 'gmail_spam_landed' : placement === 'promotions' ? 'gmail_promotions_landed' : 'gmail_inbox_landed';
  const settings = await getWarmupPipelineSettings();

  if (dbConnected) {
    const gmailSql = isGmail
      ? `, ${gCol} = COALESCE(${gCol}, 0) + 1, last_gmail_check_at = CURRENT_TIMESTAMP`
      : '';
    const { rows } = await pool.query(
      `UPDATE warmup_configs
       SET ${col} = COALESCE(${col}, 0) + 1,
           rescued_from_spam = COALESCE(rescued_from_spam, 0) + $1
           ${gmailSql},
           updated_at = CURRENT_TIMESTAMP
       WHERE LOWER(email) = LOWER($2)
       RETURNING *`,
      [rescued ? 1 : 0, senderEmail]
    );
    const cfg = rows[0];
    if (cfg) {
      const readiness = computeWarmupReadiness(cfg, settings);
      const shouldShield = readiness.readiness_status === 'needs_recovery';
      await pool.query(
        `UPDATE warmup_configs SET readiness_status = $1, auto_shield_paused = $2 WHERE LOWER(email) = LOWER($3)`,
        [readiness.readiness_status, shouldShield, senderEmail]
      );
      if (shouldShield && !cfg.auto_shield_paused) {
        await markRuleTriggered('auto_shield_spam');
        await recordWarmupLog({
          from_email: senderEmail,
          to_email: '-',
          action_type: 'rule_triggered',
          subject: `Auto-Shield flagged ${senderEmail} as Needs Recovery`,
          status: 'skipped',
          folder_placement: 'spam',
          detail: `Recent seed Spam rate exceeded limit (${cfg.spam_landed} spam / ${readiness.total_checked} checked). Shielded from real campaigns automatically.`
        });
      }
    }
  } else {
    const cfg = memoryWarmupConfigs.find((c) => c.email.toLowerCase() === senderEmail.toLowerCase());
    if (cfg) {
      cfg[col] = (Number(cfg[col]) || 0) + 1;
      if (isGmail) {
        cfg[gCol] = (Number(cfg[gCol]) || 0) + 1;
        cfg.last_gmail_check_at = new Date().toISOString();
      }
      if (rescued) cfg.rescued_from_spam = (Number(cfg.rescued_from_spam) || 0) + 1;
      const readiness = computeWarmupReadiness(cfg, settings);
      cfg.readiness_status = readiness.readiness_status;
      cfg.auto_shield_paused = readiness.readiness_status === 'needs_recovery';
    }
  }
}

let isEngagementWorkerRunning = false;

async function processDueWarmupDispatches(options: { forceAll?: boolean; maxItems?: number } = {}) {
  if (isEngagementWorkerRunning) {
    return { processed: 0, rescued: 0, replied: 0, primary: 0, promotions: 0, spam: 0, skipped: 0, busy: true };
  }
  isEngagementWorkerRunning = true;
  const maxItems = Math.max(1, Math.min(30, Number(options.maxItems) || 12));
  const summary = { processed: 0, rescued: 0, replied: 0, primary: 0, promotions: 0, spam: 0, skipped: 0, busy: false };

  try {
    let dueDispatches: any[] = [];
    if (dbConnected) {
      const { rows } = await pool.query(
        options.forceAll
          ? `SELECT * FROM warmup_dispatches WHERE status = 'pending' ORDER BY due_at ASC LIMIT $1`
          : `SELECT * FROM warmup_dispatches WHERE status = 'pending' AND due_at <= NOW() ORDER BY due_at ASC LIMIT $1`,
        [maxItems]
      );
      dueDispatches = rows;
    } else {
      const nowMs = Date.now();
      dueDispatches = memoryWarmupDispatches
        .filter((d) => d.status === 'pending' && (options.forceAll || new Date(d.due_at).getTime() <= nowMs))
        .slice(0, maxItems);
    }

    if (dueDispatches.length === 0) {
      return summary;
    }

    const peersWithCreds = await getWarmupPeers(true);
    const rules = await getWarmupRules();
    const spamRescueRule = rules.find((r) => r.rule_key === 'spam_rescue');
    const autoReplyRule = rules.find((r) => r.rule_key === 'positive_auto_reply');

    for (const d of dueDispatches) {
      const recipientEmail = String(d.to_email || '').toLowerCase();
      const seed = peersWithCreds.find((p) => String(p.email || '').toLowerCase() === recipientEmail);

      // Resolve recipient IMAP/SMTP credentials (either external Seed Pool account OR internal sending inbox)
      let recCreds: {
        email: string;
        senderName: string;
        pass: string;
        smtpHost: string;
        smtpPort: number;
        securityMode: string;
        imapHost: string;
        imapPort: number;
        isSeed: boolean;
        seedRow?: any;
      } | null = null;

      if (seed && seed.pass_encrypted) {
        const pass = decrypt(seed.pass_encrypted);
        if (pass && seed.imap_host && seed.smtp_host) {
          recCreds = {
            email: seed.email,
            senderName: seed.label || seed.email.split('@')[0],
            pass,
            smtpHost: seed.smtp_host,
            smtpPort: Number(seed.smtp_port) || 465,
            securityMode: seed.security_mode || 'SSL/TLS',
            imapHost: seed.imap_host,
            imapPort: Number(seed.imap_port) || 993,
            isSeed: true,
            seedRow: seed
          };
        }
      } else {
        const local = await resolveInboxCredentials(recipientEmail);
        if (local.pass) {
          recCreds = {
            email: local.email,
            senderName: local.senderName,
            pass: local.pass,
            smtpHost: local.host,
            smtpPort: local.port,
            securityMode: local.securityMode,
            imapHost: local.imapHost,
            imapPort: local.imapPort,
            isSeed: false
          };
        }
      }

      if (!recCreds) {
        // Recipient has no IMAP/SMTP credentials; mark completed/skipped cleanly
        if (dbConnected) {
          await pool.query(
            `UPDATE warmup_dispatches SET status = 'completed', placement = 'unknown', detail = $1, processed_at = CURRENT_TIMESTAMP WHERE id = $2`,
            ['Recipient seed has no IMAP/SMTP credentials configured', d.id]
          );
        } else {
          d.status = 'completed';
          d.placement = 'unknown';
          d.processed_at = new Date().toISOString();
        }
        summary.skipped++;
        continue;
      }

      const imapRes = await locateAndEngageMessageViaImap({
        email: recCreds.email,
        pass: recCreds.pass,
        imapHost: recCreds.imapHost,
        imapPort: recCreds.imapPort,
        messageId: d.message_id,
        fromEmail: d.from_email,
        subject: d.subject || '',
        rescueFromSpam: spamRescueRule ? Boolean(spamRescueRule.enabled) : true,
        markImportant: true
      });

      // If not delivered yet and dispatched less than 20 minutes ago, defer for next tick unless forceAll
      const ageMs = Date.now() - new Date(d.created_at).getTime();
      if (!imapRes.found && !options.forceAll && ageMs < 20 * 60_000) {
        continue;
      }

      summary.processed++;
      if (imapRes.placement === 'primary') summary.primary++;
      if (imapRes.placement === 'promotions') summary.promotions++;
      if (imapRes.placement === 'spam') summary.spam++;
      if (imapRes.rescued) summary.rescued++;

      if (imapRes.found && (imapRes.placement === 'primary' || imapRes.placement === 'promotions' || imapRes.placement === 'spam')) {
        await updateSenderPlacementStats(d.from_email, imapRes.placement, imapRes.rescued, d.provider || (recCreds.isSeed ? recCreds.seedRow?.provider : ''));
        if (imapRes.rescued) {
          await markRuleTriggered('spam_rescue');
          await recordWarmupLog({
            from_email: d.from_email,
            to_email: recCreds.email,
            action_type: 'spam_rescue',
            subject: d.subject || 'Stealth Warmup Message',
            status: 'success',
            folder_placement: 'spam_rescued',
            message_id: d.message_id,
            detail: `${recCreds.isSeed ? `[${d.provider} Seed]` : '[Mailbox]'} ${imapRes.detail}`
          });
        }
      }

      // Send natural delayed threaded reply from seed if configured & under seed daily cap
      let didReply = false;
      const underSeedCap = !recCreds.isSeed || (Number(recCreds.seedRow?.replies_today) || 0) < (Number(recCreds.seedRow?.daily_reply_limit) || 15);
      if (
        imapRes.found &&
        d.should_reply &&
        (autoReplyRule ? Boolean(autoReplyRule.enabled) : true) &&
        underSeedCap
      ) {
        try {
          const replyBody = parseSpintax(
            d.reply_template || '{Thanks for the note!|Got it, appreciate the update.} Sounds good on my end.\n\n{Best|Thanks}'
          );
          const replyRes = await sendWarmupSmtpEmail({
            fromEmail: recCreds.email,
            toEmail: d.from_email,
            subject: d.subject || 'Following up',
            bodyText: replyBody,
            inReplyTo: d.message_id,
            seedCredentials: recCreds.isSeed
              ? {
                  email: recCreds.email,
                  senderName: recCreds.senderName,
                  pass: recCreds.pass,
                  host: recCreds.smtpHost,
                  port: recCreds.smtpPort,
                  securityMode: recCreds.securityMode
                }
              : undefined
          });
          didReply = true;
          summary.replied++;
          await markRuleTriggered('positive_auto_reply');

          if (dbConnected) {
            await pool.query('UPDATE warmup_configs SET replied_today = replied_today + 1 WHERE LOWER(email) = LOWER($1)', [d.from_email]);
            if (recCreds.isSeed && recCreds.seedRow?.id) {
              await pool.query(
                `UPDATE warmup_seed_peers SET replies_today = COALESCE(replies_today, 0) + 1, last_reset_date = $1 WHERE id = $2`,
                [new Date().toISOString().slice(0, 10), recCreds.seedRow.id]
              );
              recCreds.seedRow.replies_today = (Number(recCreds.seedRow.replies_today) || 0) + 1;
            }
          } else {
            const senderCfg = memoryWarmupConfigs.find((c) => c.email.toLowerCase() === String(d.from_email).toLowerCase());
            if (senderCfg) senderCfg.replied_today = (Number(senderCfg.replied_today) || 0) + 1;
            if (recCreds.seedRow) recCreds.seedRow.replies_today = (Number(recCreds.seedRow.replies_today) || 0) + 1;
          }

          await recordWarmupLog({
            from_email: recCreds.email,
            to_email: d.from_email,
            action_type: 'warmup_reply',
            subject: replyRes.subject,
            status: 'success',
            folder_placement: imapRes.placement,
            message_id: replyRes.messageId,
            detail: `Delayed stealth reply from ${d.provider || 'Peer'} (${imapRes.placement})`
          });
        } catch (repErr: any) {
          await recordWarmupLog({
            from_email: recCreds.email,
            to_email: d.from_email,
            action_type: 'warmup_reply',
            subject: `Re: ${d.subject || ''}`,
            status: 'failed',
            folder_placement: imapRes.placement,
            detail: repErr.message
          });
        }
      }

      const finalStatus = imapRes.found ? 'completed' : 'not_found';
      if (dbConnected) {
        await pool.query(
          `UPDATE warmup_dispatches SET status = $1, placement = $2, rescued = $3, replied = $4, detail = $5, processed_at = CURRENT_TIMESTAMP WHERE id = $6`,
          [finalStatus, imapRes.placement, imapRes.rescued, didReply, imapRes.detail, d.id]
        );
      } else {
        d.status = finalStatus;
        d.placement = imapRes.placement;
        d.rescued = imapRes.rescued;
        d.replied = didReply;
        d.detail = imapRes.detail;
        d.processed_at = new Date().toISOString();
      }
    }

    await evaluateAndAdvanceWarmupBatches().catch(() => {});
    return summary;
  } finally {
    isEngagementWorkerRunning = false;
  }
}

function auditCampaignCopy(subjectRaw: string, bodyRaw: string, options: { plainTextOnly?: boolean; trackOpens?: boolean } = {}) {
  const warnings: Array<{ severity: 'high' | 'medium' | 'low'; title: string; detail: string }> = [];
  let score = 100;

  const subject = String(subjectRaw || '').trim();
  const body = String(bodyRaw || '').trim();
  const plain = htmlToPlainText(body);

  if (!subject) {
    score -= 15;
    warnings.push({ severity: 'high', title: 'Missing subject line', detail: 'Add a concise 3–7 word human subject line.' });
  } else {
    if (subject.length > 75) {
      score -= 8;
      warnings.push({ severity: 'low', title: 'Long subject line', detail: `Subject is ${subject.length} characters. Keep under 60 chars for higher Primary Inbox placement.` });
    }
    const upperChars = subject.replace(/[^A-Z]/g, '').length;
    const alphaChars = subject.replace(/[^A-Za-z]/g, '').length;
    if (alphaChars >= 8 && upperChars / alphaChars > 0.45) {
      score -= 15;
      warnings.push({ severity: 'high', title: 'Excessive ALL-CAPS in subject', detail: 'Avoid heavy capitalization — spam filters flag shouting subjects.' });
    }
    if (/[!$€£%]{2,}|\b(FREE|ACT NOW|URGENT|GUARANTEED|100%|CLICK HERE)\b/i.test(subject)) {
      score -= 18;
      warnings.push({ severity: 'high', title: 'Spam-trigger phrasing in subject', detail: 'Remove promotional trigger words or repeated punctuation from the subject.' });
    }
  }

  const linkMatches = body.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  if (linkMatches.length > 1) {
    score -= 18;
    warnings.push({
      severity: 'high',
      title: `${linkMatches.length} links detected in Step 1`,
      detail: 'Cold first-touch emails with 2+ URLs are frequently routed to Spam or Promotions. Keep Step 1 to 0 or 1 link.'
    });
  } else if (linkMatches.length === 1) {
    score -= 5;
    warnings.push({
      severity: 'low',
      title: '1 link detected in cold email',
      detail: 'For maximum Primary Inbox rate on new domains, ask for a reply first and share links in Step 2.'
    });
  }

  const hasImages = /<img\b/i.test(body);
  if (hasImages) {
    score -= 14;
    warnings.push({ severity: 'medium', title: 'Embedded image tag detected', detail: 'Images in cold outreach trigger Promotions/Spam heuristics at Gmail and university gateways.' });
  }

  const hasHeavyHtml = /<(table|style|iframe|button|form)\b/i.test(body);
  if (hasHeavyHtml && !options.plainTextOnly) {
    score -= 16;
    warnings.push({ severity: 'high', title: 'Marketing HTML layout detected', detail: 'Enable "Plain-Text First Mode" so recipients see a genuine 1-to-1 personal note.' });
  }

  if (!options.plainTextOnly) {
    score -= 6;
    warnings.push({ severity: 'low', title: 'HTML mode enabled', detail: 'Turning ON Plain-Text First Mode improves Primary Inbox placement on Gmail and .edu domains.' });
  }

  if (options.trackOpens) {
    score -= 10;
    warnings.push({ severity: 'medium', title: 'Open-tracking pixel enabled', detail: 'Disable Open-Tracking Pixel for cold campaigns — invisible 1x1 pixels are a strong spam signal at Proofpoint/Mimecast.' });
  }

  const spamTriggers = [
    'guaranteed', 'risk-free', 'act now', 'limited time', 'free trial', 'buy now',
    'click below', 'unsubscribe here', 'earn extra', 'no obligation', 'winner', 'discount code', 'lowest price'
  ];
  const matchedTriggers = spamTriggers.filter((kw) => new RegExp(`\\b${kw.replace(/\s+/g, '\\s+')}\\b`, 'i').test(`${subject} ${plain}`));
  if (matchedTriggers.length > 0) {
    score -= Math.min(25, matchedTriggers.length * 9);
    warnings.push({
      severity: 'high',
      title: `Promotional spam-trigger words (${matchedTriggers.slice(0, 4).join(', ')})`,
      detail: 'Rewrite in natural conversational phrasing without marketing buzzwords.'
    });
  }

  const hasSpintax = /\{[^{}]+\|[^{}]+\}/.test(`${subject} ${body}`);
  if (!hasSpintax) {
    score -= 8;
    warnings.push({
      severity: 'medium',
      title: 'No Spintax variation detected',
      detail: 'Add natural phrasing variations like {Hi|Hello} and {quick question|brief note} so identical emails are not fingerprinted across recipients.'
    });
  }

  if (plain.length > 1800) {
    score -= 6;
    warnings.push({ severity: 'low', title: 'Very long first email', detail: 'Shorter 60–150 word plain-text emails get higher reply rates and fewer spam flags.' });
  }

  return {
    copyScore: Math.max(0, Math.min(100, score)),
    warnings
  };
}

async function checkPlacementTestImap(testId: number) {
  let testRow: any = null;
  if (dbConnected) {
    const { rows } = await pool.query('SELECT * FROM warmup_placement_tests WHERE id = $1', [testId]);
    testRow = rows[0] || null;
  } else {
    testRow = memoryPlacementTests.find((t) => Number(t.id) === Number(testId)) || null;
  }
  if (!testRow) return null;

  const seedResults: any[] = Array.isArray(testRow.seed_results) ? [...testRow.seed_results] : [];
  const peersWithCreds = await getWarmupPeers(true);
  let allResolved = true;

  for (let i = 0; i < seedResults.length; i++) {
    const sr = seedResults[i];
    if (sr.status === 'failed' || (sr.placement && sr.placement !== 'pending')) continue;
    const peer = peersWithCreds.find((p) => String(p.email || '').toLowerCase() === String(sr.seedEmail || '').toLowerCase());
    const pass = peer?.pass_encrypted ? decrypt(peer.pass_encrypted) : '';
    if (!peer || !pass || !peer.imap_host) {
      sr.placement = 'unverified';
      sr.detail = 'Seed account missing IMAP credentials';
      continue;
    }

    const res = await locateAndEngageMessageViaImap({
      email: peer.email,
      pass,
      imapHost: peer.imap_host,
      imapPort: Number(peer.imap_port) || 993,
      messageId: sr.messageId || '',
      fromEmail: testRow.sender_email,
      subject: sr.subject || testRow.subject || '',
      rescueFromSpam: false,
      markImportant: false
    });

    if (res.found) {
      sr.placement = res.placement;
      sr.detail = res.detail;
      sr.checkedAt = new Date().toISOString();
    } else {
      sr.placement = 'pending';
      sr.detail = res.detail;
      sr.checkedAt = new Date().toISOString();
      allResolved = false;
    }
  }

  const finalStatus = allResolved ? 'completed' : 'checking';
  if (dbConnected) {
    const { rows } = await pool.query(
      `UPDATE warmup_placement_tests SET seed_results = $1::jsonb, status = $2, completed_at = CASE WHEN $2 = 'completed' THEN CURRENT_TIMESTAMP ELSE completed_at END WHERE id = $3 RETURNING *`,
      [JSON.stringify(seedResults), finalStatus, testId]
    );
    return rows[0];
  }
  testRow.seed_results = seedResults;
  testRow.status = finalStatus;
  if (finalStatus === 'completed') testRow.completed_at = new Date().toISOString();
  return testRow;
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

// Stealth Cross-Provider Warmup Batch Runner
let isWarmupBatchRunning = false;

async function executeWarmupBatch(options: {
  inboxEmail?: string;
  count?: number;
  includeSpamRescue?: boolean;
  includeAutoReply?: boolean;
  immediateEngage?: boolean;
} = {}) {
  if (isWarmupBatchRunning) {
    return { success: false, error: 'A warmup batch is already running. Please wait a moment.' };
  }
  isWarmupBatchRunning = true;

  try {
    const configs = await ensureWarmupConfigsForInboxes();
    const rules = await getWarmupRules();
    const templates = (await getWarmupTemplates()).filter((t) => t.is_active !== false);
    const seedPeersRaw = (await getWarmupPeers(true)).filter((p) => p.enabled !== false);
    const credentialedSeeds = seedPeersRaw.filter((p) => Boolean(p.pass_encrypted));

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

    // Prioritize external credentialed seeds (Gmail/Outlook/Yahoo) so real ISP reputation builds!
    // Fall back to uncredentialed seeds + internal connected mailboxes only when no credentialed seeds exist.
    const externalSeedCandidates = credentialedSeeds.length > 0 ? credentialedSeeds : seedPeersRaw;

    const dayOfWeek = new Date().getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const weekendThrottleActive = isWeekend && isRuleEnabled('weekend_throttle');
    if (weekendThrottleActive) {
      await markRuleTriggered('weekend_throttle');
    }

    const sendsPerInbox = Math.max(1, Math.min(5, Number(options.count) || 1));
    const summary = {
      sent: 0,
      queuedEngagements: 0,
      replied: 0,
      rescued: 0,
      failed: 0,
      skipped: 0,
      usedExternalSeeds: credentialedSeeds.length > 0,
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

      const recipientPool: Array<{ email: string; provider: string; isExternalSeed: boolean; hasCreds: boolean }> =
        externalSeedCandidates.length > 0
          ? externalSeedCandidates
              .filter((p) => String(p.email).toLowerCase() !== cfg.email.toLowerCase())
              .map((p) => ({
                email: String(p.email).toLowerCase(),
                provider: p.provider || 'Seed',
                isExternalSeed: true,
                hasCreds: Boolean(p.pass_encrypted)
              }))
          : configs
              .filter((c) => c.email.toLowerCase() !== cfg.email.toLowerCase())
              .map((c) => ({
                email: c.email.toLowerCase(),
                provider: 'Internal Peer',
                isExternalSeed: false,
                hasCreds: true
              }));

      if (recipientPool.length === 0) {
        summary.skipped++;
        summary.details.push({ email: cfg.email, status: 'skipped', reason: 'Add Gmail/Outlook/Yahoo accounts in the Warmup Seed Pool tab first.' });
        continue;
      }

      for (let i = 0; i < sendsPerInbox; i++) {
        const picked = recipientPool[(Math.floor(Math.random() * recipientPool.length) + cfg.sent_today + i) % recipientPool.length];
        const recipient = picked.email;
        const tpl = templates[Math.floor(Math.random() * templates.length)] || DEFAULT_WARMUP_TEMPLATES[0];
        const parsedSubject = parseSpintax(tpl.subject_template);
        const parsedBody = parseSpintax(tpl.body_template);

        try {
          const sentRes = await sendWarmupSmtpEmail({
            fromEmail: cfg.email,
            toEmail: recipient,
            subject: parsedSubject,
            bodyText: parsedBody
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
          }

          // Schedule human-delayed engagement (15–90 minutes by default, or immediate if requested)
          const delayMinutes = options.immediateEngage ? 0 : 15 + Math.floor(Math.random() * 76);
          const dueAtIso = new Date(Date.now() + delayMinutes * 60_000).toISOString();
          const shouldReply =
            options.includeAutoReply !== false &&
            isRuleEnabled('positive_auto_reply') &&
            picked.hasCreds &&
            Math.random() * 100 <= (Number(cfg.reply_rate_pct) || 40);

          if (picked.hasCreds) {
            if (dbConnected) {
              await pool.query(
                `INSERT INTO warmup_dispatches (message_id, from_email, to_email, provider, subject, reply_template, should_reply, due_at, status)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')`,
                [sentRes.messageId, cfg.email, recipient, picked.provider, sentRes.subject, tpl.reply_template, shouldReply, dueAtIso]
              );
            } else {
              memoryWarmupDispatches.unshift({
                id: memoryWarmupDispatches.length + 1,
                message_id: sentRes.messageId,
                from_email: cfg.email,
                to_email: recipient,
                provider: picked.provider,
                subject: sentRes.subject,
                reply_template: tpl.reply_template,
                should_reply: shouldReply,
                due_at: dueAtIso,
                status: 'pending',
                created_at: new Date().toISOString()
              });
            }
            summary.queuedEngagements++;
          }

          await recordWarmupLog({
            from_email: cfg.email,
            to_email: recipient,
            action_type: 'warmup_send',
            subject: sentRes.subject,
            status: 'success',
            folder_placement: 'sent',
            message_id: sentRes.messageId,
            detail: `Stealth plain-text sent to ${picked.provider} (${picked.hasCreds ? `IMAP check + ${shouldReply ? 'reply' : 'read/flag'} scheduled in ~${delayMinutes}m` : 'add seed App Password for auto-rescue & reply'})`
          });

          summary.details.push({
            from: cfg.email,
            to: recipient,
            provider: picked.provider,
            action: 'warmup_send',
            status: 'success',
            messageId: sentRes.messageId,
            engagementDueMinutes: delayMinutes
          });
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
    }

    // Also process any already-due delayed engagements from previous batches
    if (options.includeSpamRescue !== false) {
      const engageRes = await processDueWarmupDispatches({ forceAll: Boolean(options.immediateEngage), maxItems: 8 });
      summary.replied += engageRes.replied;
      summary.rescued += engageRes.rescued;
    }

    // Check if any warming batch has hit its graduation criteria and auto-advance to next batch
    await evaluateAndAdvanceWarmupBatches().catch(() => {});

    return {
      success: summary.sent > 0 || summary.rescued > 0 || summary.replied > 0 || summary.failed === 0,
      ...summary,
      message:
        summary.failed > 0 && summary.sent === 0
          ? `Warmup batch failed (${summary.failed} error${summary.failed > 1 ? 's' : ''}). Check activity logs for SMTP credentials or server status.`
          : `Stealth warmup batch finished: ${summary.sent} sent (${summary.queuedEngagements} delayed IMAP engagements scheduled), ${summary.replied} replied, ${summary.rescued} rescued from spam${summary.failed > 0 ? `, ${summary.failed} failed` : ''}.`
    };
  } finally {
    isWarmupBatchRunning = false;
  }
}

// Auto-Scheduler state for background warmup + 2-minute delayed engagement worker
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

let delayedEngagementTimer: ReturnType<typeof setInterval> | null = null;
function startDelayedEngagementWorker() {
  if (delayedEngagementTimer) return;
  delayedEngagementTimer = setInterval(async () => {
    try {
      await processDueWarmupDispatches({ maxItems: 10 });
    } catch (err: any) {
      console.warn('[Warmup Engagement Worker Warning]:', err?.message);
    }
  }, 120_000);
}

function startWarmupScheduler(intervalMinutes = 30) {
  if (warmupSchedulerState.timer) {
    clearInterval(warmupSchedulerState.timer);
    warmupSchedulerState.timer = null;
  }
  const safeInterval = Math.max(5, Math.min(240, Number(intervalMinutes) || 30));
  warmupSchedulerState.running = true;
  warmupSchedulerState.intervalMinutes = safeInterval;
  warmupSchedulerState.nextRunAt = new Date(Date.now() + safeInterval * 60_000).toISOString();
  startDelayedEngagementWorker();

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

  app.use(express.json({ limit: '25mb' }));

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
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const todayUtc = getUtcDateKey();
    await resetStaleInboxDailyCounters(todayUtc);

    if (!dbConnected) {
      const folderById = new Map(memoryInboxFolders.map((f) => [f.id, f]));
      const safeAccounts = memoryInboxes.map(({ pass_encrypted, ...rest }) => {
        const f = rest.folder_id ? folderById.get(Number(rest.folder_id)) : null;
        const wCfg = memoryWarmupConfigs.find((c) => c.email.toLowerCase() === String(rest.email || '').toLowerCase());
        const readiness = computeWarmupReadiness(wCfg);
        return {
          ...rest,
          security_mode: rest.security_mode || (Number(rest.port) === 465 ? 'SSL/TLS' : 'STARTTLS'),
          has_password: Boolean(pass_encrypted && String(pass_encrypted).length > 0),
          folder_id: f ? f.id : null,
          folder_name: f ? f.name : null,
          folder_color: f ? f.color : null,
          warmup_readiness: readiness.readiness_status,
          warmup_inbox_rate_pct: readiness.placement_score,
          warmup_day: Number(wCfg?.warmup_day) || 1,
          auto_shield_paused: Boolean(wCfg?.auto_shield_paused)
        };
      });
      return res.json({ accounts: safeAccounts, todayDateUtc: todayUtc });
    }
    try {
      const { rows } = await pool.query(`
        SELECT
          s.id,
          s.sender_name,
          s.email,
          s.host,
          s.port,
          COALESCE(s.security_mode, CASE WHEN s.port = 465 THEN 'SSL/TLS' ELSE 'STARTTLS' END) AS security_mode,
          s.user_name AS "user",
          s.imap_host,
          s.imap_port,
          s.daily_limit,
          s.sent_today,
          s.last_reset_date,
          s.warmup_active,
          s.folder_id,
          f.name AS folder_name,
          f.color AS folder_color,
          (s.pass_encrypted IS NOT NULL AND LENGTH(s.pass_encrypted) > 0) AS has_password,
          COALESCE(w.warmup_day, 1) AS warmup_day,
          COALESCE(w.inbox_landed, 0) AS inbox_landed,
          COALESCE(w.promotions_landed, 0) AS promotions_landed,
          COALESCE(w.spam_landed, 0) AS spam_landed,
          COALESCE(w.auto_shield_paused, FALSE) AS auto_shield_paused,
          COALESCE(w.readiness_status, 'warming_up') AS readiness_status
        FROM sending_inboxes s
        LEFT JOIN inbox_folders f ON f.id = s.folder_id
        LEFT JOIN warmup_configs w ON LOWER(w.email) = LOWER(s.email)
        ORDER BY s.id ASC
      `);
      const enriched = rows.map((r: any) => {
        const readiness = computeWarmupReadiness(r);
        return {
          ...r,
          warmup_readiness: readiness.readiness_status,
          warmup_inbox_rate_pct: readiness.placement_score
        };
      });
      res.json({ accounts: enriched, todayDateUtc: todayUtc });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/accounts', requireApiKey, async (req, res) => {
    try {
      const { senderName, email, host, port, securityMode, user, pass, imapHost, imapPort, dailyLimit, folderId } = req.body;
      if (!email || !user || !pass) {
        return res.status(400).json({ error: 'Email, user, and password are required.' });
      }
      const sHost = host ? String(host).trim() : STALWART_HOST;
      const sPort = Number(port) || STALWART_SMTP_PORT;
      const sMode = securityMode
        ? (String(securityMode).toUpperCase() === 'SSL/TLS' ? 'SSL/TLS' : 'STARTTLS')
        : (sPort === 465 ? 'SSL/TLS' : 'STARTTLS');
      const iHost = imapHost ? String(imapHost).trim() : sHost;
      const iPort = Number(imapPort) || STALWART_IMAP_PORT;
      const encPass = encrypt(String(pass));
      const parsedFolderId =
        folderId !== undefined && folderId !== null && folderId !== '' && Number.isFinite(Number(folderId)) && Number(folderId) > 0
          ? Number(folderId)
          : null;

      if (!dbConnected) {
        const newInbox = {
          id: memoryInboxes.length + 1,
          sender_name: senderName || 'Outreach Studio',
          email: String(email).trim(),
          host: sHost,
          port: sPort,
          security_mode: sMode,
          user_name: String(user).trim(),
          user: String(user).trim(),
          pass_encrypted: encPass,
          imap_host: iHost,
          imap_port: iPort,
          daily_limit: parsePositiveInt(dailyLimit) ?? 50,
          sent_today: 0,
          last_reset_date: getUtcDateKey(),
          warmup_active: true,
          folder_id: parsedFolderId
        };
        memoryInboxes.push(newInbox);
        return res.json({ success: true, id: newInbox.id, email: newInbox.email, folderId: parsedFolderId });
      }

      const { rows } = await pool.query(
        `INSERT INTO sending_inboxes (sender_name, email, host, port, security_mode, user_name, pass_encrypted, imap_host, imap_port, daily_limit, sent_today, last_reset_date, folder_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, $11, $12)
         RETURNING id, email, folder_id`,
        [senderName || 'Outreach Studio', String(email).trim(), sHost, sPort, sMode, String(user).trim(), encPass, iHost, iPort, parsePositiveInt(dailyLimit) ?? 50, getUtcDateKey(), parsedFolderId]
      );
      res.json({ success: true, id: rows[0].id, email: rows[0].email, folderId: rows[0].folder_id ?? null });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/accounts/bulk-settings', requireApiKey, async (req, res) => {
    try {
      const items = Array.isArray(req.body?.accounts) ? req.body.accounts : [];
      if (items.length === 0) {
        return res.status(400).json({ success: false, error: 'No inbox settings provided.' });
      }

      if (!dbConnected) {
        if (isProduction) {
          return res.status(503).json({ success: false, error: 'Database unavailable. Cannot persist inbox settings.' });
        }
        for (const item of items) {
          const email = String(item.email || '').trim();
          if (!email) continue;
          const inbox = memoryInboxes.find(
            (i) => (item.id !== undefined && String(i.id) === String(item.id)) || i.email.toLowerCase() === email.toLowerCase()
          );
          const sHost = String(item.host || STALWART_HOST).trim();
          const sPort = Number(item.port) || STALWART_SMTP_PORT;
          const sMode = item.securityMode
            ? (String(item.securityMode).toUpperCase() === 'SSL/TLS' ? 'SSL/TLS' : 'STARTTLS')
            : (sPort === 465 ? 'SSL/TLS' : 'STARTTLS');
          const iHost = String(item.imapHost || sHost).trim();
          const iPort = Number(item.imapPort) || STALWART_IMAP_PORT;
          const uName = String(item.user || email).trim();
          const sName = String(item.senderName || email).trim();
          const limit = Math.max(1, Math.min(50000, Number(item.dailyLimit) || 50));
          const encPass = typeof item.pass === 'string' && item.pass.length > 0 ? encrypt(item.pass) : null;

          if (inbox) {
            inbox.sender_name = sName;
            inbox.host = sHost;
            inbox.port = sPort;
            inbox.security_mode = sMode;
            inbox.imap_host = iHost;
            inbox.imap_port = iPort;
            inbox.user_name = uName;
            inbox.user = uName;
            inbox.daily_limit = limit;
            if (encPass) inbox.pass_encrypted = encPass;
          }
        }
        const safeAccounts = memoryInboxes.map(({ pass_encrypted, ...rest }) => ({
          ...rest,
          security_mode: rest.security_mode || (Number(rest.port) === 465 ? 'SSL/TLS' : 'STARTTLS'),
          has_password: Boolean(pass_encrypted && String(pass_encrypted).length > 0)
        }));
        return res.json({ success: true, updatedCount: items.length, accounts: safeAccounts });
      }

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        let updatedCount = 0;
        for (const item of items) {
          const email = String(item.email || '').trim();
          if (!email) continue;
          const sHost = String(item.host || STALWART_HOST).trim();
          const sPort = Number(item.port) || STALWART_SMTP_PORT;
          const sMode = item.securityMode
            ? (String(item.securityMode).toUpperCase() === 'SSL/TLS' ? 'SSL/TLS' : 'STARTTLS')
            : (sPort === 465 ? 'SSL/TLS' : 'STARTTLS');
          const iHost = String(item.imapHost || sHost).trim();
          const iPort = Number(item.imapPort) || STALWART_IMAP_PORT;
          const uName = String(item.user || email).trim();
          const sName = String(item.senderName || email).trim();
          const limit = Math.max(1, Math.min(50000, Number(item.dailyLimit) || 50));
          const encPass = typeof item.pass === 'string' && item.pass.length > 0 ? encrypt(item.pass) : null;

          const result = await client.query(
            `UPDATE sending_inboxes
             SET sender_name = $1,
                 host = $2,
                 port = $3,
                 security_mode = $4,
                 imap_host = $5,
                 imap_port = $6,
                 user_name = $7,
                 daily_limit = $8,
                 pass_encrypted = COALESCE($9, pass_encrypted)
             WHERE LOWER(email) = LOWER($10)`,
            [sName, sHost, sPort, sMode, iHost, iPort, uName, limit, encPass, email]
          );
          if ((result.rowCount || 0) === 0) {
            await client.query(
              `INSERT INTO sending_inboxes (sender_name, email, host, port, security_mode, user_name, pass_encrypted, imap_host, imap_port, daily_limit, sent_today, last_reset_date, warmup_active)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, CURRENT_DATE, TRUE)`,
              [sName, email, sHost, sPort, sMode, uName, encPass || '', iHost, iPort, limit]
            );
          }
          updatedCount += 1;
        }
        await client.query('COMMIT');

        const { rows } = await client.query(`
          SELECT
            id,
            sender_name,
            email,
            host,
            port,
            COALESCE(security_mode, CASE WHEN port = 465 THEN 'SSL/TLS' ELSE 'STARTTLS' END) AS security_mode,
            user_name AS "user",
            imap_host,
            imap_port,
            daily_limit,
            sent_today,
            warmup_active,
            (pass_encrypted IS NOT NULL AND LENGTH(pass_encrypted) > 0) AS has_password
          FROM sending_inboxes
          ORDER BY id ASC
        `);
        clearImapBackoff();
        clearCampaignPauseCaches();
        res.json({ success: true, updatedCount, accounts: rows });
      } catch (txErr: any) {
        await client.query('ROLLBACK');
        throw txErr;
      } finally {
        client.release();
      }
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/accounts/:id/smtp', requireApiKey, async (req, res) => {
    try {
      const idOrEmail = decodeURIComponent(req.params.id).trim();
      const sHost = String(req.body?.host || STALWART_HOST).trim();
      const sPort = Number(req.body?.port) || STALWART_SMTP_PORT;
      const sMode = req.body?.securityMode
        ? (String(req.body.securityMode).toUpperCase() === 'SSL/TLS' ? 'SSL/TLS' : 'STARTTLS')
        : (sPort === 465 ? 'SSL/TLS' : 'STARTTLS');
      const iHost = req.body?.imapHost ? String(req.body.imapHost).trim() : null;
      const iPort = req.body?.imapPort ? Number(req.body.imapPort) : null;
      const sName = req.body?.senderName ? String(req.body.senderName).trim() : null;
      const uName = req.body?.user ? String(req.body.user).trim() : null;
      const limit = req.body?.dailyLimit !== undefined ? Math.max(1, Math.min(50000, Number(req.body.dailyLimit) || 50)) : null;
      const newPass = typeof req.body?.pass === 'string' && req.body.pass.length > 0 ? encrypt(req.body.pass) : null;

      if (!dbConnected) {
        if (isProduction) {
          return res.status(503).json({ success: false, error: 'Database unavailable. Cannot persist inbox settings.' });
        }
        const inbox = memoryInboxes.find(
          (i) => String(i.id) === idOrEmail || i.email.toLowerCase() === idOrEmail.toLowerCase()
        );
        if (!inbox) {
          return res.status(404).json({ success: false, error: 'Sending inbox not found.' });
        }
        if (sName) inbox.sender_name = sName;
        inbox.host = sHost;
        inbox.port = sPort;
        inbox.security_mode = sMode;
        if (iHost) inbox.imap_host = iHost;
        if (iPort) inbox.imap_port = iPort;
        if (uName) {
          inbox.user_name = uName;
          inbox.user = uName;
        }
        if (limit !== null) inbox.daily_limit = limit;
        if (newPass) {
          inbox.pass_encrypted = newPass;
        }
        return res.json({
          success: true,
          id: inbox.id,
          sender_name: inbox.sender_name,
          email: inbox.email,
          host: inbox.host,
          port: inbox.port,
          security_mode: inbox.security_mode,
          imap_host: inbox.imap_host,
          imap_port: inbox.imap_port,
          user: inbox.user_name || inbox.email,
          daily_limit: inbox.daily_limit,
          has_password: Boolean(inbox.pass_encrypted && String(inbox.pass_encrypted).length > 0)
        });
      }

      const isNumeric = /^\d+$/.test(idOrEmail);
      const { rows } = isNumeric
        ? await pool.query(
            `UPDATE sending_inboxes
             SET sender_name = COALESCE($1, sender_name),
                 host = $2,
                 port = $3,
                 security_mode = $4,
                 imap_host = COALESCE($5, imap_host),
                 imap_port = COALESCE($6, imap_port),
                 user_name = COALESCE($7, email),
                 daily_limit = COALESCE($8, daily_limit),
                 pass_encrypted = COALESCE($9, pass_encrypted)
             WHERE id = $10
             RETURNING id, sender_name, email, host, port, security_mode, imap_host, imap_port, user_name AS "user", daily_limit, (pass_encrypted IS NOT NULL AND LENGTH(pass_encrypted) > 0) AS has_password`,
            [sName, sHost, sPort, sMode, iHost, iPort, uName, limit, newPass, Number(idOrEmail)]
          )
        : await pool.query(
            `UPDATE sending_inboxes
             SET sender_name = COALESCE($1, sender_name),
                 host = $2,
                 port = $3,
                 security_mode = $4,
                 imap_host = COALESCE($5, imap_host),
                 imap_port = COALESCE($6, imap_port),
                 user_name = COALESCE($7, email),
                 daily_limit = COALESCE($8, daily_limit),
                 pass_encrypted = COALESCE($9, pass_encrypted)
             WHERE LOWER(email) = LOWER($10)
             RETURNING id, sender_name, email, host, port, security_mode, imap_host, imap_port, user_name AS "user", daily_limit, (pass_encrypted IS NOT NULL AND LENGTH(pass_encrypted) > 0) AS has_password`,
            [sName, sHost, sPort, sMode, iHost, iPort, uName, limit, newPass, idOrEmail]
          );

      if (rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Sending inbox not found.' });
      }
      clearImapBackoff(rows[0].email);
      clearCampaignPauseCaches();
      res.json({
        success: true,
        ...rows[0]
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/accounts/:id/test-smtp', requireApiKey, async (req, res) => {
    try {
      const idOrEmail = decodeURIComponent(req.params.id).trim();
      let email = idOrEmail;
      if (/^\d+$/.test(idOrEmail)) {
        const list = dbConnected
          ? (await pool.query('SELECT email FROM sending_inboxes WHERE id = $1', [Number(idOrEmail)])).rows
          : memoryInboxes.filter((i) => String(i.id) === idOrEmail);
        if (list[0]?.email) email = list[0].email;
      }

      const creds = await resolveInboxCredentials(email);
      const testHost = String(req.body?.host || creds.host || STALWART_HOST).trim();
      const testPort = Number(req.body?.port) || creds.port || STALWART_SMTP_PORT;
      const testMode = req.body?.securityMode
        ? (String(req.body.securityMode).toUpperCase() === 'SSL/TLS' ? 'SSL/TLS' : 'STARTTLS')
        : (creds.securityMode || (testPort === 465 ? 'SSL/TLS' : 'STARTTLS'));
      const testSecure = testMode === 'SSL/TLS';
      const testUser = String(req.body?.user || creds.userName || creds.email).trim();
      const testPass = typeof req.body?.pass === 'string' && req.body.pass.length > 0 ? req.body.pass : creds.pass;

      if (!testPass) {
        return res.status(400).json({ success: false, error: `No password saved or entered for ${testUser}.` });
      }

      const started = Date.now();
      const verifySmtpUser = async (userCandidate: string) => {
        const transporter = nodemailer.createTransport({
          host: testHost,
          port: testPort,
          secure: testSecure,
          requireTLS: !testSecure,
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          auth: { user: userCandidate, pass: testPass },
          tls: { rejectUnauthorized: false, servername: testHost }
        });
        try {
          await transporter.verify();
        } finally {
          try {
            transporter.close();
          } catch {
            // ignore
          }
        }
      };

      let authenticatedUser = testUser;
      try {
        await verifySmtpUser(testUser);
      } catch (primaryErr: any) {
        const errMsg = String(primaryErr?.message || '');
        const isAuthErr = /535\b|authentication|invalid login|credentials/i.test(errMsg);
        if (isAuthErr && testUser.includes('@') && !isMajorCloudImapHost(testHost)) {
          const localPart = testUser.split('@')[0].trim();
          if (localPart) {
            try {
              await verifySmtpUser(localPart);
              authenticatedUser = localPart;
            } catch {
              throw primaryErr;
            }
          } else {
            throw primaryErr;
          }
        } else {
          throw primaryErr;
        }
      }

      res.json({
        success: true,
        host: testHost,
        port: testPort,
        securityMode: testMode,
        latencyMs: Date.now() - started,
        detail: `Authenticated via ${testHost}:${testPort} (${testMode})${authenticatedUser !== testUser ? ` using username "${authenticatedUser}"` : ''}`
      });
    } catch (err: any) {
      const rawErr = String(err?.message || 'SMTP connection failed');
      const isAuthErr = /535\b|authentication|invalid login|credentials/i.test(rawErr);
      res.status(200).json({
        success: false,
        error: isAuthErr
          ? `${rawErr} — Click "Sync to Stalwart" on the folder bar above to push your saved password(s) to Stalwart, or update the password and Save Settings.`
          : rawErr
      });
    }
  });

  app.put('/api/accounts/:id/limit', requireApiKey, async (req, res) => {
    try {
      const idOrEmail = decodeURIComponent(req.params.id).trim();
      const nextLimit = parsePositiveInt(req.body?.dailyLimit) ?? 50;
      if (!dbConnected) {
        const inbox = memoryInboxes.find(
          (i) => String(i.id) === idOrEmail || i.email.toLowerCase() === idOrEmail.toLowerCase()
        );
        if (!inbox) {
          return res.status(404).json({ success: false, error: 'Sending inbox not found.' });
        }
        inbox.daily_limit = nextLimit;
        clearCampaignPauseCaches();
        return res.json({ success: true, id: inbox.id, email: inbox.email, dailyLimit: nextLimit });
      }
      const isNumeric = /^\d+$/.test(idOrEmail);
      const { rows } = isNumeric
        ? await pool.query('UPDATE sending_inboxes SET daily_limit = $1 WHERE id = $2 RETURNING id, email, daily_limit', [nextLimit, Number(idOrEmail)])
        : await pool.query('UPDATE sending_inboxes SET daily_limit = $1 WHERE LOWER(email) = LOWER($2) RETURNING id, email, daily_limit', [nextLimit, idOrEmail]);
      if (rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Sending inbox not found.' });
      }
      clearCampaignPauseCaches();
      res.json({ success: true, id: rows[0].id, email: rows[0].email, dailyLimit: rows[0].daily_limit });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/accounts/bulk-limit', requireApiKey, async (req, res) => {
    try {
      const nextLimit = parsePositiveInt(req.body?.dailyLimit) ?? 50;
      if (!dbConnected) {
        memoryInboxes.forEach((i) => { i.daily_limit = nextLimit; });
        clearCampaignPauseCaches();
        return res.json({ success: true, dailyLimit: nextLimit, updatedCount: memoryInboxes.length });
      }
      const result = await pool.query('UPDATE sending_inboxes SET daily_limit = $1', [nextLimit]);
      clearCampaignPauseCaches();
      res.json({ success: true, dailyLimit: nextLimit, updatedCount: result.rowCount || 0 });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Stalwart Admin Status, Connection Test, .env Sync, and Bulk Mailbox Provisioning
  app.get('/api/stalwart/status', requireApiKey, async (_req, res) => {
    try {
      const cfg = getStalwartAdminConfig();
      const envEntries = parseBulkMailboxesEnv();
      res.json({
        success: true,
        configured: cfg.configured,
        adminUrl: cfg.adminUrl,
        authLabel: cfg.authLabel,
        urlError: cfg.urlError || null,
        envMailboxCount: envEntries.length,
        hasDefaultBulkPassword: Boolean((process.env.BULK_MAILBOX_DEFAULT_PASS || '').trim()),
        defaultDailyLimit: parsePositiveInt(process.env.BULK_MAILBOX_DAILY_LIMIT) ?? 30,
        lastEnvSyncSummary: lastEnvBulkSyncSummary
          ? {
              total: lastEnvBulkSyncSummary.total,
              createdInStalwart: lastEnvBulkSyncSummary.createdInStalwart,
              alreadyInStalwart: lastEnvBulkSyncSummary.alreadyInStalwart,
              stalwartErrors: lastEnvBulkSyncSummary.stalwartErrors,
              createdInApp: lastEnvBulkSyncSummary.createdInApp,
              updatedInApp: lastEnvBulkSyncSummary.updatedInApp,
              stalwartMode: lastEnvBulkSyncSummary.stalwartMode,
              ranAt: lastEnvBulkSyncSummary.ranAt
            }
          : null
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/stalwart/test', requireApiKey, async (_req, res) => {
    try {
      const api = await discoverStalwartAdminApi();
      res.json({
        success: true,
        mode: api.mode,
        apiUrl: api.apiUrl,
        domainCount: api.domains.length,
        domains: api.domains.map((d) => d.name),
        existingAccountCount: api.existingEmails.size,
        existingEmails: Array.from(api.existingEmails),
        message: `Connected to Stalwart (${api.mode === 'jmap' ? 'JMAP Management API' : 'REST Admin API'}) — ${api.domains.length} domain(s), ${api.existingEmails.size} existing mailbox(es).`
      });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || 'Could not reach Stalwart Admin API' });
    }
  });

  app.post('/api/stalwart/sync-env', requireApiKey, async (_req, res) => {
    try {
      const envEntries = parseBulkMailboxesEnv();
      if (envEntries.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'No mailboxes found in BULK_MAILBOXES environment variable. Add BULK_MAILBOXES in Dokploy .env and redeploy first.'
        });
      }
      const summary = await syncBulkMailboxesFromEnv();
      res.json({ success: true, ...summary });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Env mailbox sync failed' });
    }
  });

  app.post('/api/accounts/bulk-provision', requireApiKey, async (req, res) => {
    try {
      const rawList = Array.isArray(req.body?.mailboxes) ? req.body.mailboxes : [];
      if (rawList.length === 0) {
        return res.status(400).json({ success: false, error: 'Provide at least one valid mailbox to create.' });
      }
      if (rawList.length > 500) {
        return res.status(400).json({ success: false, error: 'Maximum 500 mailboxes per batch. Split larger lists into chunks of 500.' });
      }
      const summary = await provisionMailboxesInStalwartAndApp(rawList, {
        defaultPassword: typeof req.body?.defaultPassword === 'string' ? req.body.defaultPassword : undefined,
        defaultDailyLimit: parsePositiveInt(req.body?.defaultDailyLimit) ?? 30,
        createInStalwart: req.body?.createInStalwart !== false,
        syncExistingPasswords: req.body?.syncExistingPasswords !== false,
        skipExisting: Boolean(req.body?.skipExisting),
        autoCreateDomains: req.body?.autoCreateDomains !== false,
        smtpHost: typeof req.body?.smtpHost === 'string' && req.body.smtpHost.trim() ? req.body.smtpHost.trim() : undefined,
        smtpPort: parsePositiveInt(req.body?.smtpPort) ?? undefined,
        securityMode: typeof req.body?.securityMode === 'string' ? req.body.securityMode : undefined,
        imapHost: typeof req.body?.imapHost === 'string' && req.body.imapHost.trim() ? req.body.imapHost.trim() : undefined,
        imapPort: parsePositiveInt(req.body?.imapPort) ?? undefined,
        folderId: req.body?.folderId ? Number(req.body.folderId) : null
      });
      res.json({ success: true, ...summary });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Bulk mailbox provisioning failed' });
    }
  });

  // One-click repair: Create missing accounts & sync saved PostgreSQL passwords to Stalwart for a folder or email list
  app.post('/api/accounts/sync-folder-stalwart', requireApiKey, async (req, res) => {
    try {
      const cfg = getStalwartAdminConfig();
      if (!cfg.configured) {
        return res.status(400).json({
          success: false,
          error: 'Stalwart Admin credentials are not configured in Dokploy .env (set STALWART_ADMIN_TOKEN or STALWART_ADMIN_USER + STALWART_ADMIN_PASS).'
        });
      }

      const folderId = req.body?.folderId !== undefined && req.body?.folderId !== null && Number.isFinite(Number(req.body.folderId))
        ? Number(req.body.folderId)
        : null;
      const requestedEmails: string[] = Array.isArray(req.body?.emails)
        ? req.body.emails.map((e: any) => String(e || '').trim().toLowerCase()).filter(Boolean)
        : [];

      let rows: any[] = [];
      if (dbConnected) {
        if (requestedEmails.length > 0) {
          const r = await pool.query('SELECT * FROM sending_inboxes WHERE LOWER(email) = ANY($1::text[]) ORDER BY id ASC', [requestedEmails]);
          rows = r.rows;
        } else if (folderId !== null) {
          const r = await pool.query('SELECT * FROM sending_inboxes WHERE folder_id = $1 ORDER BY id ASC', [folderId]);
          rows = r.rows;
        } else {
          const r = await pool.query('SELECT * FROM sending_inboxes ORDER BY id ASC');
          rows = r.rows;
        }
      } else {
        rows = memoryInboxes.filter((m) => {
          if (requestedEmails.length > 0) return requestedEmails.includes(String(m.email || '').toLowerCase());
          if (folderId !== null) return Number(m.folder_id) === folderId;
          return true;
        });
      }

      // Only sync custom/Stalwart mailboxes (never attempt to push Gmail/Yahoo/Outlook accounts into Stalwart)
      const stalwartRows = rows.filter((r) => !isMajorCloudImapHost(String(r.host || STALWART_HOST)));
      if (stalwartRows.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'No Stalwart mailboxes found in this selection to sync.'
        });
      }

      const bulkInputs: BulkMailboxInput[] = stalwartRows
        .map((r) => {
          const pass = (r.pass_encrypted ? decrypt(r.pass_encrypted) : '') || getMailPassword(r.email);
          return {
            email: String(r.email || '').trim().toLowerCase(),
            password: pass,
            senderName: String(r.sender_name || formatDefaultSenderName(r.email)),
            dailyLimit: Number(r.daily_limit) || 30,
            host: String(r.host || STALWART_HOST),
            port: Number(r.port) || STALWART_SMTP_PORT,
            securityMode: r.security_mode || (Number(r.port) === 465 ? 'SSL/TLS' : 'STARTTLS'),
            imapHost: String(r.imap_host || r.host || STALWART_HOST),
            imapPort: Number(r.imap_port) || STALWART_IMAP_PORT
          };
        })
        .filter((item) => item.email && item.password);

      if (bulkInputs.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'Selected mailboxes do not have saved passwords in PostgreSQL yet.'
        });
      }

      const summary = await provisionMailboxesInStalwartAndApp(bulkInputs, {
        createInStalwart: true,
        syncExistingPasswords: true,
        autoCreateDomains: true,
        folderId
      });

      // Immediately verify SMTP login on the first synced mailbox so user gets live confirmation
      let sampleSmtpCheck: { email: string; ok: boolean; detail: string } | null = null;
      const firstOk = bulkInputs.find((b) => {
        const r = summary.results.find((x) => x.email === b.email);
        return r && r.stalwartStatus !== 'error';
      });
      if (firstOk && firstOk.password) {
        const checkHost = firstOk.host || STALWART_HOST;
        const checkPort = Number(firstOk.port) || STALWART_SMTP_PORT;
        const checkSecure = String(firstOk.securityMode || '').toUpperCase() === 'SSL/TLS';
        const tryVerify = async (u: string) => {
          const t = nodemailer.createTransport({
            host: checkHost,
            port: checkPort,
            secure: checkSecure,
            requireTLS: !checkSecure,
            connectionTimeout: 8000,
            greetingTimeout: 8000,
            auth: { user: u, pass: firstOk.password! },
            tls: { rejectUnauthorized: false, servername: checkHost }
          });
          try { await t.verify(); } finally { try { t.close(); } catch {} }
        };
        try {
          await tryVerify(firstOk.email);
          sampleSmtpCheck = { email: firstOk.email, ok: true, detail: `SMTP login verified (${checkHost}:${checkPort})` };
        } catch (err1: any) {
          const localPart = firstOk.email.split('@')[0];
          try {
            await tryVerify(localPart);
            sampleSmtpCheck = { email: firstOk.email, ok: true, detail: `SMTP login verified with local username "${localPart}"` };
          } catch {
            sampleSmtpCheck = { email: firstOk.email, ok: false, detail: err1?.message || 'SMTP check failed' };
          }
        }
      }

      res.json({
        success: true,
        ...summary,
        sampleSmtpCheck,
        message: `Stalwart sync complete: +${summary.createdInStalwart} created, ${summary.updatedInStalwart} password(s) synced${summary.stalwartErrors > 0 ? `, ${summary.stalwartErrors} error(s)` : ''}${sampleSmtpCheck ? ` · Sample SMTP (${sampleSmtpCheck.email}): ${sampleSmtpCheck.ok ? 'OK' : sampleSmtpCheck.detail}` : ''}.`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Stalwart folder sync failed' });
    }
  });

  // Sending Inbox Folders (Organize different numbers of mailboxes for different campaigns)
  app.get('/api/inbox-folders', requireApiKey, async (_req, res) => {
    try {
      if (!dbConnected) {
        const folders = memoryInboxFolders.map((f) => {
          const members = memoryInboxes.filter((i) => Number(i.folder_id) === f.id);
          return {
            ...f,
            inboxCount: members.length,
            dailyCapacity: members.reduce((sum, m) => sum + Math.max(0, Number(m.daily_limit) || 0), 0),
            emails: members.map((m) => m.email)
          };
        });
        const unassignedCount = memoryInboxes.filter((i) => !i.folder_id).length;
        return res.json({ success: true, folders, unassignedCount, totalCount: memoryInboxes.length });
      }

      const { rows: folderRows } = await pool.query('SELECT id, name, color, description, created_at FROM inbox_folders ORDER BY id ASC');
      const { rows: inboxRows } = await pool.query('SELECT id, email, daily_limit, folder_id FROM sending_inboxes ORDER BY id ASC');
      const folders = folderRows.map((f: any) => {
        const fid = Number(f.id);
        const members = inboxRows.filter((i: any) => Number(i.folder_id) === fid);
        return {
          id: fid,
          name: String(f.name),
          color: String(f.color || 'blue'),
          description: String(f.description || ''),
          created_at: f.created_at,
          inboxCount: members.length,
          dailyCapacity: members.reduce((sum: number, m: any) => sum + Math.max(0, Number(m.daily_limit) || 0), 0),
          emails: members.map((m: any) => String(m.email))
        };
      });
      const unassignedCount = inboxRows.filter((i: any) => !i.folder_id).length;
      res.json({ success: true, folders, unassignedCount, totalCount: inboxRows.length });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message, folders: [] });
    }
  });

  app.post('/api/inbox-folders', requireApiKey, async (req, res) => {
    try {
      const name = String(req.body?.name || '').trim();
      const description = String(req.body?.description || '').trim().slice(0, 240);
      const allowedColors = new Set(['blue', 'emerald', 'amber', 'rose', 'violet', 'slate']);
      const rawColor = String(req.body?.color || 'blue').trim().toLowerCase();
      const color = allowedColors.has(rawColor) ? rawColor : 'blue';

      if (!name || name.length > 80) {
        return res.status(400).json({ success: false, error: 'Folder name must be between 1 and 80 characters.' });
      }

      if (!dbConnected) {
        const dup = memoryInboxFolders.find((f) => f.name.toLowerCase() === name.toLowerCase());
        if (dup) {
          return res.status(409).json({ success: false, error: `A mailbox folder named "${name}" already exists.` });
        }
        const created = {
          id: memoryInboxFolders.length ? Math.max(...memoryInboxFolders.map((f) => f.id)) + 1 : 1,
          name,
          color,
          description,
          created_at: new Date().toISOString()
        };
        memoryInboxFolders.push(created);
        return res.json({ success: true, folder: { ...created, inboxCount: 0, dailyCapacity: 0, emails: [] } });
      }

      const { rows: existing } = await pool.query('SELECT id FROM inbox_folders WHERE LOWER(name) = LOWER($1)', [name]);
      if (existing.length > 0) {
        return res.status(409).json({ success: false, error: `A mailbox folder named "${name}" already exists.` });
      }
      const { rows } = await pool.query(
        'INSERT INTO inbox_folders (name, color, description) VALUES ($1, $2, $3) RETURNING id, name, color, description, created_at',
        [name, color, description]
      );
      res.json({ success: true, folder: { ...rows[0], inboxCount: 0, dailyCapacity: 0, emails: [] } });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to create inbox folder' });
    }
  });

  app.delete('/api/inbox-folders/:id', requireApiKey, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid folder ID.' });
      }

      if (!dbConnected) {
        const idx = memoryInboxFolders.findIndex((f) => f.id === id);
        if (idx < 0) return res.status(404).json({ success: false, error: 'Folder not found.' });
        const [removed] = memoryInboxFolders.splice(idx, 1);
        let unassignedCount = 0;
        for (const ibx of memoryInboxes) {
          if (Number(ibx.folder_id) === id) {
            ibx.folder_id = null;
            unassignedCount += 1;
          }
        }
        return res.json({
          success: true,
          unassignedCount,
          message: `Deleted folder "${removed.name}" (${unassignedCount} mailbox(es) moved to Unassigned).`
        });
      }

      const { rows } = await pool.query('SELECT id, name FROM inbox_folders WHERE id = $1', [id]);
      if (rows.length === 0) return res.status(404).json({ success: false, error: 'Folder not found.' });
      const upd = await pool.query('UPDATE sending_inboxes SET folder_id = NULL WHERE folder_id = $1', [id]);
      await pool.query('DELETE FROM inbox_folders WHERE id = $1', [id]);
      res.json({
        success: true,
        unassignedCount: upd.rowCount || 0,
        message: `Deleted folder "${rows[0].name}" (${upd.rowCount || 0} mailbox(es) moved to Unassigned).`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to delete folder' });
    }
  });

  app.post('/api/accounts/assign-folder', requireApiKey, async (req, res) => {
    try {
      const rawFolderId = req.body?.folderId;
      const folderId = rawFolderId === null || rawFolderId === '' || rawFolderId === undefined ? null : Number(rawFolderId);
      if (folderId !== null && (!Number.isFinite(folderId) || folderId <= 0)) {
        return res.status(400).json({ success: false, error: 'Invalid folderId.' });
      }

      const emails = Array.isArray(req.body?.emails)
        ? req.body.emails.map((e: any) => String(e || '').trim().toLowerCase()).filter(Boolean)
        : [];
      const autoAssignCount = parsePositiveInt(req.body?.autoAssignUnassignedCount) ?? 0;

      if (emails.length === 0 && autoAssignCount === 0) {
        return res.status(400).json({ success: false, error: 'Provide emails to assign or autoAssignUnassignedCount.' });
      }
      if (autoAssignCount > 0 && folderId === null) {
        return res.status(400).json({ success: false, error: 'Select a target folder before auto-assigning unassigned mailboxes.' });
      }

      let targetFolderName = 'Unassigned';
      if (folderId !== null) {
        if (!dbConnected) {
          const f = memoryInboxFolders.find((x) => x.id === folderId);
          if (!f) return res.status(404).json({ success: false, error: 'Target folder not found.' });
          targetFolderName = f.name;
        } else {
          const { rows } = await pool.query('SELECT name FROM inbox_folders WHERE id = $1', [folderId]);
          if (rows.length === 0) return res.status(404).json({ success: false, error: 'Target folder not found.' });
          targetFolderName = String(rows[0].name);
        }
      }

      let updatedCount = 0;
      if (!dbConnected) {
        if (autoAssignCount > 0) {
          const unassigned = memoryInboxes.filter((i) => !i.folder_id).slice(0, autoAssignCount);
          for (const ibx of unassigned) {
            ibx.folder_id = folderId;
            updatedCount += 1;
          }
        } else {
          const emailSet = new Set(emails);
          for (const ibx of memoryInboxes) {
            if (emailSet.has(String(ibx.email || '').toLowerCase())) {
              ibx.folder_id = folderId;
              updatedCount += 1;
            }
          }
        }
      } else {
        if (autoAssignCount > 0) {
          const { rows: picked } = await pool.query(
            'SELECT id FROM sending_inboxes WHERE folder_id IS NULL ORDER BY id ASC LIMIT $1',
            [Math.min(500, autoAssignCount)]
          );
          if (picked.length > 0) {
            const ids = picked.map((r: any) => Number(r.id));
            const upd = await pool.query('UPDATE sending_inboxes SET folder_id = $1 WHERE id = ANY($2::int[])', [folderId, ids]);
            updatedCount = upd.rowCount || 0;
          }
        } else {
          const upd = await pool.query(
            'UPDATE sending_inboxes SET folder_id = $1 WHERE LOWER(email) = ANY($2::text[])',
            [folderId, emails]
          );
          updatedCount = upd.rowCount || 0;
        }
      }

      res.json({
        success: true,
        updatedCount,
        folderId,
        targetFolderName,
        message:
          folderId === null
            ? `Moved ${updatedCount} mailbox(es) to Unassigned.`
            : `Assigned ${updatedCount} mailbox(es) to "${targetFolderName}".`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to assign mailboxes to folder' });
    }
  });

  app.post('/api/accounts/:id/reset-today', requireApiKey, async (req, res) => {
    try {
      const idOrEmail = decodeURIComponent(req.params.id).trim();
      const todayUtc = getUtcDateKey();
      if (!dbConnected) {
        const inbox = memoryInboxes.find(
          (i) => String(i.id) === idOrEmail || i.email.toLowerCase() === idOrEmail.toLowerCase()
        );
        if (inbox) {
          inbox.sent_today = 0;
          inbox.last_reset_date = todayUtc;
        }
        clearCampaignPauseCaches();
        return res.json({ success: true, todayDateUtc: todayUtc });
      }
      const isNumeric = /^\d+$/.test(idOrEmail);
      if (isNumeric) {
        await pool.query('UPDATE sending_inboxes SET sent_today = 0, last_reset_date = $2 WHERE id = $1', [Number(idOrEmail), todayUtc]);
      } else {
        await pool.query('UPDATE sending_inboxes SET sent_today = 0, last_reset_date = $2 WHERE LOWER(email) = LOWER($1)', [idOrEmail, todayUtc]);
      }
      clearCampaignPauseCaches();
      res.json({ success: true, todayDateUtc: todayUtc });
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

  // Helper: Live Stalwart SMTP RCPT TO check supporting STARTTLS (587) and implicit TLS (465)
  const probeStalwartRecipient = (
    host: string,
    port: number,
    authUser: string,
    authPass: string,
    testRecipient: string
  ): Promise<{ code: number; message: string; accepted: boolean | null }> => {
    return new Promise((resolve) => {
      let settled = false;
      const useImplicitTls = port === 465;
      let activeSocket: net.Socket | tls.TLSSocket = useImplicitTls
        ? tls.connect({ host, port, servername: host, rejectUnauthorized: false, timeout: 10000 })
        : net.connect({ host, port, timeout: 10000 });

      const done = (result: { code: number; message: string; accepted: boolean | null }) => {
        if (settled) return;
        settled = true;
        try { activeSocket.destroy(); } catch { /* ignore */ }
        resolve(result);
      };

      let buffer = '';
      // Steps: 0:greeting, 1:EHLO(pre-STARTTLS or TLS), 15:STARTTLS, 16:EHLO(post-STARTTLS), 2:AUTH LOGIN, 3:USER, 4:PASS, 5:MAIL FROM, 6:RCPT TO
      let step = 0;

      const sendCmd = (cmd: string) => {
        try { activeSocket.write(`${cmd}\r\n`); } catch { /* ignore */ }
      };

      const attachListeners = (sock: net.Socket | tls.TLSSocket) => {
        sock.setTimeout(10000, () => {
          done({ code: 0, message: `Connection timed out to ${host}:${port}`, accepted: null });
        });
        sock.on('error', (err) => {
          done({ code: 0, message: err.message || 'SMTP connection failed', accepted: null });
        });
        sock.on('data', (chunk) => {
          buffer += chunk.toString('utf8');
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.trim()) continue;
            if (/^\d{3}-/.test(line)) continue;
            const match = line.match(/^(\d{3})\s*(.*)$/);
            if (!match) continue;
            const code = Number(match[1]);
            const msg = match[2] || line;

            if (step === 0) {
              if (code >= 200 && code < 300) {
                step = 1;
                sendCmd(`EHLO ${host}`);
              } else {
                return done({ code, message: msg, accepted: null });
              }
            } else if (step === 1) {
              if (code >= 200 && code < 300) {
                if (!useImplicitTls) {
                  step = 15;
                  sendCmd('STARTTLS');
                } else {
                  step = 2;
                  sendCmd('AUTH LOGIN');
                }
              } else {
                return done({ code, message: msg, accepted: null });
              }
            } else if (step === 15) {
              if (code === 220) {
                step = 16;
                sock.removeAllListeners('data');
                sock.removeAllListeners('error');
                sock.removeAllListeners('timeout');
                const upgraded = tls.connect({
                  socket: sock as net.Socket,
                  servername: host,
                  rejectUnauthorized: false
                });
                activeSocket = upgraded;
                attachListeners(upgraded);
                upgraded.once('secureConnect', () => {
                  sendCmd(`EHLO ${host}`);
                });
                return;
              } else {
                return done({ code, message: `STARTTLS rejected: ${msg}`, accepted: null });
              }
            } else if (step === 16) {
              if (code >= 200 && code < 300) {
                step = 2;
                sendCmd('AUTH LOGIN');
              } else {
                return done({ code, message: msg, accepted: null });
              }
            } else if (step === 2) {
              if (code === 334) {
                step = 3;
                sendCmd(Buffer.from(authUser, 'utf8').toString('base64'));
              } else {
                return done({ code, message: `SMTP AUTH rejected: ${msg}`, accepted: null });
              }
            } else if (step === 3) {
              if (code === 334) {
                step = 4;
                sendCmd(Buffer.from(authPass, 'utf8').toString('base64'));
              } else {
                return done({ code, message: `SMTP AUTH user rejected: ${msg}`, accepted: null });
              }
            } else if (step === 4) {
              if (code === 235) {
                step = 5;
                sendCmd(`MAIL FROM:<${authUser}>`);
              } else {
                return done({ code, message: `SMTP AUTH failed: ${msg}`, accepted: null });
              }
            } else if (step === 5) {
              if (code >= 200 && code < 300) {
                step = 6;
                sendCmd(`RCPT TO:<${testRecipient}>`);
              } else {
                return done({ code, message: `MAIL FROM rejected: ${msg}`, accepted: null });
              }
            } else if (step === 6) {
              sendCmd('RSET');
              sendCmd('QUIT');
              if (code >= 200 && code < 300) {
                return done({ code, message: msg || 'Recipient accepted', accepted: true });
              }
              if (code >= 500 && code < 600) {
                return done({ code, message: msg || 'Recipient rejected (alias not configured on server)', accepted: false });
              }
              return done({ code, message: msg, accepted: null });
            }
          }
        });
      };

      attachListeners(activeSocket);
    });
  };

  // Unibox Endpoints (eM Client–style Multi-Account Unified Inbox)
  app.get('/api/unibox/summary', requireApiKey, async (_req, res) => {
    try {
      let inboxes: any[] = [];
      if (dbConnected) {
        const { rows } = await pool.query('SELECT id, sender_name, email, host, imap_host, folder_id FROM sending_inboxes ORDER BY id ASC');
        inboxes = rows;
      } else {
        inboxes = memoryInboxes;
      }

      const nowIso = new Date().toISOString();
      const emptyAccountStats = () => ({
        inbox: 0,
        inboxUnread: 0,
        sent: 0,
        drafts: 0,
        spam: 0,
        trash: 0,
        archive: 0,
        allMail: 0,
        totalUnread: 0
      });

      const byAccount = new Map<string, ReturnType<typeof emptyAccountStats>>();
      for (const ibx of inboxes) {
        byAccount.set(String(ibx.email || '').trim().toLowerCase(), emptyAccountStats());
      }

      let favorites = {
        allInboxes: 0,
        allInboxesUnread: 0,
        flagged: 0,
        unread: 0,
        unreplied: 0,
        snoozed: 0,
        trash: 0
      };

      if (dbConnected) {
        const { rows: favRows } = await pool.query(
          `SELECT
             COUNT(*) FILTER (WHERE folder = 'inbox' AND (snoozed_until IS NULL OR snoozed_until <= NOW()))::int AS all_inboxes,
             COUNT(*) FILTER (WHERE folder = 'inbox' AND unread = TRUE AND (snoozed_until IS NULL OR snoozed_until <= NOW()))::int AS all_inboxes_unread,
             COUNT(*) FILTER (WHERE flagged = TRUE AND folder NOT IN ('trash', 'spam'))::int AS flagged,
             COUNT(*) FILTER (WHERE unread = TRUE AND folder NOT IN ('trash', 'spam', 'sent', 'drafts'))::int AS unread,
             COUNT(*) FILTER (WHERE folder = 'inbox' AND direction = 'inbound' AND COALESCE(replied, FALSE) = FALSE AND (snoozed_until IS NULL OR snoozed_until <= NOW()))::int AS unreplied,
             COUNT(*) FILTER (WHERE snoozed_until IS NOT NULL AND snoozed_until > NOW())::int AS snoozed,
             COUNT(*) FILTER (WHERE folder = 'trash')::int AS trash
           FROM unibox_messages`
        );
        const f = favRows[0] || {};
        favorites = {
          allInboxes: Number(f.all_inboxes) || 0,
          allInboxesUnread: Number(f.all_inboxes_unread) || 0,
          flagged: Number(f.flagged) || 0,
          unread: Number(f.unread) || 0,
          unreplied: Number(f.unreplied) || 0,
          snoozed: Number(f.snoozed) || 0,
          trash: Number(f.trash) || 0
        };

        const { rows: acctRows } = await pool.query(
          `SELECT
             LOWER(account_email) AS acct,
             COUNT(*) FILTER (WHERE folder = 'inbox' AND (snoozed_until IS NULL OR snoozed_until <= NOW()))::int AS inbox,
             COUNT(*) FILTER (WHERE folder = 'inbox' AND unread = TRUE AND (snoozed_until IS NULL OR snoozed_until <= NOW()))::int AS inbox_unread,
             COUNT(*) FILTER (WHERE folder = 'sent')::int AS sent,
             COUNT(*) FILTER (WHERE folder = 'drafts')::int AS drafts,
             COUNT(*) FILTER (WHERE folder = 'spam')::int AS spam,
             COUNT(*) FILTER (WHERE folder = 'trash')::int AS trash,
             COUNT(*) FILTER (WHERE folder = 'archive')::int AS archive,
             COUNT(*) FILTER (WHERE folder NOT IN ('spam', 'trash'))::int AS all_mail,
             COUNT(*) FILTER (WHERE unread = TRUE AND folder NOT IN ('spam', 'trash', 'sent', 'drafts'))::int AS total_unread
           FROM unibox_messages
           GROUP BY LOWER(account_email)`
        );
        for (const r of acctRows) {
          const key = String(r.acct || '').trim().toLowerCase();
          if (!key) continue;
          byAccount.set(key, {
            inbox: Number(r.inbox) || 0,
            inboxUnread: Number(r.inbox_unread) || 0,
            sent: Number(r.sent) || 0,
            drafts: Number(r.drafts) || 0,
            spam: Number(r.spam) || 0,
            trash: Number(r.trash) || 0,
            archive: Number(r.archive) || 0,
            allMail: Number(r.all_mail) || 0,
            totalUnread: Number(r.total_unread) || 0
          });
        }
      } else {
        const nowMs = Date.now();
        const isSnoozed = (m: any) => Boolean(m.snoozed_until && new Date(m.snoozed_until).getTime() > nowMs);
        favorites = {
          allInboxes: memoryUniboxMessages.filter((m) => m.folder === 'inbox' && !isSnoozed(m)).length,
          allInboxesUnread: memoryUniboxMessages.filter((m) => m.folder === 'inbox' && m.unread && !isSnoozed(m)).length,
          flagged: memoryUniboxMessages.filter((m) => m.flagged && m.folder !== 'trash' && m.folder !== 'spam').length,
          unread: memoryUniboxMessages.filter((m) => m.unread && !['trash', 'spam', 'sent', 'drafts'].includes(m.folder)).length,
          unreplied: memoryUniboxMessages.filter((m) => m.folder === 'inbox' && m.direction === 'inbound' && !m.replied && !isSnoozed(m)).length,
          snoozed: memoryUniboxMessages.filter((m) => isSnoozed(m)).length,
          trash: memoryUniboxMessages.filter((m) => m.folder === 'trash').length
        };
        for (const m of memoryUniboxMessages) {
          const key = String(m.account_email || '').trim().toLowerCase();
          if (!key) continue;
          if (!byAccount.has(key)) byAccount.set(key, emptyAccountStats());
          const st = byAccount.get(key)!;
          if (m.folder === 'inbox' && !isSnoozed(m)) {
            st.inbox++;
            if (m.unread) st.inboxUnread++;
          } else if (m.folder === 'sent') st.sent++;
          else if (m.folder === 'drafts') st.drafts++;
          else if (m.folder === 'spam') st.spam++;
          else if (m.folder === 'trash') st.trash++;
          else if (m.folder === 'archive') st.archive++;
          if (m.folder !== 'spam' && m.folder !== 'trash') st.allMail++;
          if (m.unread && !['spam', 'trash', 'sent', 'drafts'].includes(m.folder)) st.totalUnread++;
        }
      }

      const accounts = inboxes.map((ibx: any) => {
        const emailLower = String(ibx.email || '').trim().toLowerCase();
        const stats = byAccount.get(emailLower) || emptyAccountStats();
        const errInfo = imapAccountErrors.get(emailLower) || null;
        return {
          id: ibx.id,
          email: ibx.email,
          label: ibx.sender_name || ibx.email,
          provider: inferAccountProvider(ibx.email, ibx.host, ibx.imap_host),
          counts: stats,
          syncError: errInfo ? errInfo.error : null
        };
      });

      const syncErrors = Array.from(imapAccountErrors.values());
      res.json({
        success: true,
        favorites,
        accounts,
        syncErrors,
        trashRetentionDays: UNIBOX_TRASH_RETENTION_DAYS,
        timestamp: nowIso
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/unibox/messages', requireApiKey, async (req, res) => {
    try {
      const folder = String(req.query.folder || 'inbox');
      const view = String(req.query.view || '').trim().toLowerCase(); // all_inboxes | flagged | unread | unreplied | snoozed
      const account = String(req.query.account || 'All Mailboxes');
      const category = String(req.query.category || 'all').trim().toLowerCase(); // primary | other | all
      const search = String(req.query.search || '').trim();
      const filterUnread = String(req.query.unreadOnly || '') === 'true';
      const filterFlagged = String(req.query.flaggedOnly || '') === 'true';
      const filterAttachments = String(req.query.hasAttachments || '') === 'true';

      const configuredAliases = await getConfiguredAliases();
      const aliasEmailSet = new Set(configuredAliases.map((a) => a.alias_email.toLowerCase()));

      let inboxMetaRows: any[] = [];
      if (dbConnected) {
        const { rows } = await pool.query('SELECT email, sender_name, host, imap_host FROM sending_inboxes');
        inboxMetaRows = rows;
      } else {
        inboxMetaRows = memoryInboxes;
      }
      const inboxMetaMap = new Map<string, { label: string; provider: 'gmail' | 'yahoo' | 'outlook' | 'custom' }>();
      for (const r of inboxMetaRows) {
        const key = String(r.email || '').trim().toLowerCase();
        inboxMetaMap.set(key, {
          label: r.sender_name || r.email,
          provider: inferAccountProvider(r.email, r.host, r.imap_host)
        });
      }

      const isAliasMessage = (m: any) => {
        const acct = String(m.account_email || '').trim().toLowerCase();
        const rec = String(m.recipient_email || '').trim().toLowerCase();
        const snd = String(m.sender_email || '').trim().toLowerCase();
        if (m.direction === 'inbound' && rec && acct && rec !== acct) return true;
        if (rec && aliasEmailSet.has(rec)) return true;
        if (snd && aliasEmailSet.has(snd)) return true;
        return false;
      };

      const decorateMsg = (m: any, threadCountMap: Map<string, number>) => {
        const acct = String(m.account_email || '').trim().toLowerCase();
        const rec = String(m.recipient_email || '').trim().toLowerCase();
        const aliasDetected = m.direction === 'inbound' && rec && acct && rec !== acct ? m.recipient_email : null;
        const meta = inboxMetaMap.get(acct) || { label: m.account_email, provider: inferAccountProvider(m.account_email) };
        const attachments = Array.isArray(m.attachments_json)
          ? m.attachments_json
          : typeof m.attachments_json === 'string'
            ? (() => { try { return JSON.parse(m.attachments_json); } catch { return []; } })()
            : [];
        const threadKey = String(m.thread_id || m.message_id || m.id);
        return {
          ...m,
          attachments_json: attachments,
          flagged: Boolean(m.flagged),
          pinned: Boolean(m.pinned),
          important: Boolean(m.important),
          replied: Boolean(m.replied),
          category: m.category === 'other' ? 'other' : 'primary',
          account_label: meta.label,
          provider: meta.provider,
          thread_count: threadCountMap.get(threadKey) || 1,
          raw_message_id: extractRawMessageId(m.message_id, m.thread_id, m.raw_message_id),
          is_alias: Boolean(aliasDetected) || isAliasMessage(m),
          alias_email: aliasDetected || (aliasEmailSet.has(rec) ? m.recipient_email : null)
        };
      };

      if (!dbConnected) {
        const primarySet = new Set(memoryInboxes.map((i) => String(i.email || '').toLowerCase()));
        const detectedAliasSet = new Set<string>(configuredAliases.map((a) => a.alias_email.toLowerCase()));
        const nowMs = Date.now();
        const isSnoozed = (m: any) => Boolean(m.snoozed_until && new Date(m.snoozed_until).getTime() > nowMs);

        for (const m of memoryUniboxMessages) {
          const acct = String(m.account_email || '').toLowerCase();
          const rec = String(m.recipient_email || '').toLowerCase();
          if (m.direction === 'inbound' && rec && acct && rec !== acct) detectedAliasSet.add(rec);
        }

        const threadCounts = new Map<string, number>();
        for (const m of memoryUniboxMessages) {
          if (m.folder === 'trash') continue;
          const tk = String(m.thread_id || m.message_id || m.id);
          threadCounts.set(tk, (threadCounts.get(tk) || 0) + 1);
        }

        let base = [...memoryUniboxMessages];
        if (!view && account && account !== 'All Mailboxes') {
          const accLower = account.toLowerCase();
          if (account === 'Aliases Only') {
            base = base.filter((m) => isAliasMessage(m));
          } else if (primarySet.has(accLower)) {
            base = base.filter((m) => String(m.account_email || '').toLowerCase() === accLower);
          } else {
            base = base.filter(
              (m) =>
                String(m.recipient_email || '').toLowerCase() === accLower ||
                String(m.sender_email || '').toLowerCase() === accLower ||
                String(m.account_email || '').toLowerCase() === accLower
            );
          }
        }

        const counts = {
          inbox: base.filter((m) => m.folder === 'inbox' && !isSnoozed(m)).length,
          sent: base.filter((m) => m.folder === 'sent').length,
          drafts: base.filter((m) => m.folder === 'drafts').length,
          spam: base.filter((m) => m.folder === 'spam').length,
          trash: base.filter((m) => m.folder === 'trash').length,
          archive: base.filter((m) => m.folder === 'archive').length,
          aliases: base.filter((m) => m.folder !== 'spam' && m.folder !== 'trash' && isAliasMessage(m)).length,
          all: base.filter((m) => m.folder !== 'spam' && m.folder !== 'trash').length
        };

        const customFolders = memoryUniboxFolders.map((f) => ({
          ...f,
          count: base.filter((m) => m.folder === f.slug).length
        }));

        let filtered = [...base];
        if (view === 'all_inboxes') {
          filtered = filtered.filter((m) => m.folder === 'inbox' && !isSnoozed(m));
        } else if (view === 'flagged') {
          filtered = filtered.filter((m) => m.flagged && m.folder !== 'trash' && m.folder !== 'spam');
        } else if (view === 'unread') {
          filtered = filtered.filter((m) => m.unread && !['trash', 'spam', 'sent', 'drafts'].includes(m.folder));
        } else if (view === 'unreplied') {
          filtered = filtered.filter((m) => m.folder === 'inbox' && m.direction === 'inbound' && !m.replied && !isSnoozed(m));
        } else if (view === 'snoozed') {
          filtered = filtered.filter((m) => isSnoozed(m));
        } else if (view === 'trash') {
          filtered = filtered.filter((m) => m.folder === 'trash');
        } else if (folder === 'all') {
          filtered = filtered.filter((m) => m.folder !== 'spam' && m.folder !== 'trash');
        } else if (folder === 'aliases') {
          filtered = filtered.filter((m) => m.folder !== 'spam' && m.folder !== 'trash' && isAliasMessage(m));
        } else if (folder === 'inbox') {
          filtered = filtered.filter((m) => m.folder === 'inbox' && !isSnoozed(m));
        } else if (folder && folder !== 'replies') {
          filtered = filtered.filter((m) => m.folder === folder);
        } else if (folder === 'replies') {
          filtered = filtered.filter((m) => m.folder === 'inbox' || (m.direction === 'inbound' && m.folder !== 'spam' && m.folder !== 'trash'));
        }

        if (category === 'primary' || category === 'other') {
          if (view === 'all_inboxes' || (!view && folder === 'inbox')) {
            filtered = filtered.filter((m) => (m.category === 'other' ? 'other' : 'primary') === category);
          }
        }
        if (filterUnread) filtered = filtered.filter((m) => m.unread);
        if (filterFlagged) filtered = filtered.filter((m) => m.flagged);
        if (filterAttachments) filtered = filtered.filter((m) => Array.isArray(m.attachments_json) && m.attachments_json.length > 0);
        if (search) {
          const q = search.toLowerCase();
          filtered = filtered.filter((m) => {
            const meta = inboxMetaMap.get(String(m.account_email || '').toLowerCase());
            return (
              String(m.subject || '').toLowerCase().includes(q) ||
              String(m.sender_email || '').toLowerCase().includes(q) ||
              String(m.sender_name || '').toLowerCase().includes(q) ||
              String(m.recipient_email || '').toLowerCase().includes(q) ||
              String(m.account_email || '').toLowerCase().includes(q) ||
              String(meta?.label || '').toLowerCase().includes(q) ||
              String(m.body_text || '').toLowerCase().includes(q)
            );
          });
        }

        const isTrashListing = view === 'trash' || (!view && folder === 'trash');
        filtered.sort((a, b) => {
          if (!isTrashListing && Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
          const bTime = new Date(isTrashListing ? (b.deleted_at || b.date) : b.date).getTime();
          const aTime = new Date(isTrashListing ? (a.deleted_at || a.date) : a.date).getTime();
          return bTime - aTime;
        });

        return res.json({
          messages: filtered.slice(0, 150).map((m) => decorateMsg(m, threadCounts)),
          counts,
          customFolders,
          detectedAliases: Array.from(detectedAliasSet)
        });
      }

      const primarySet = new Set(inboxMetaRows.map((r: any) => String(r.email || '').toLowerCase()));

      const buildAccountCondition = (startIdx: number): { sql: string; params: any[]; nextIdx: number } => {
        if (view || !account || account === 'All Mailboxes') {
          return { sql: '', params: [], nextIdx: startIdx };
        }
        const accLower = account.toLowerCase();
        if (account === 'Aliases Only') {
          return {
            sql: ` AND (direction = 'inbound' AND LOWER(recipient_email) <> LOWER(account_email))`,
            params: [],
            nextIdx: startIdx
          };
        }
        if (primarySet.has(accLower)) {
          return {
            sql: ` AND LOWER(account_email) = LOWER($${startIdx})`,
            params: [account],
            nextIdx: startIdx + 1
          };
        }
        return {
          sql: ` AND (LOWER(recipient_email) = LOWER($${startIdx}) OR LOWER(sender_email) = LOWER($${startIdx}) OR LOWER(account_email) = LOWER($${startIdx}))`,
          params: [account],
          nextIdx: startIdx + 1
        };
      };

      const countAcc = buildAccountCondition(1);
      const countQuery = `
        SELECT
          COUNT(*) FILTER (WHERE folder = 'inbox' AND (snoozed_until IS NULL OR snoozed_until <= NOW()))::int AS inbox,
          COUNT(*) FILTER (WHERE folder = 'sent')::int AS sent,
          COUNT(*) FILTER (WHERE folder = 'drafts')::int AS drafts,
          COUNT(*) FILTER (WHERE folder = 'spam')::int AS spam,
          COUNT(*) FILTER (WHERE folder = 'trash')::int AS trash,
          COUNT(*) FILTER (WHERE folder = 'archive')::int AS archive,
          COUNT(*) FILTER (WHERE folder NOT IN ('spam', 'trash') AND direction = 'inbound' AND LOWER(recipient_email) <> LOWER(account_email))::int AS aliases,
          COUNT(*) FILTER (WHERE folder NOT IN ('spam', 'trash'))::int AS all
        FROM unibox_messages
        WHERE 1=1 ${countAcc.sql}
      `;
      const { rows: countRows } = await pool.query(countQuery, countAcc.params);
      const counts = countRows[0] || { inbox: 0, sent: 0, drafts: 0, spam: 0, trash: 0, archive: 0, aliases: 0, all: 0 };

      let query = 'SELECT * FROM unibox_messages WHERE 1=1';
      const params: any[] = [];
      let idx = 1;

      if (view === 'all_inboxes') {
        query += ` AND folder = 'inbox' AND (snoozed_until IS NULL OR snoozed_until <= NOW())`;
      } else if (view === 'flagged') {
        query += ` AND flagged = TRUE AND folder NOT IN ('trash', 'spam')`;
      } else if (view === 'unread') {
        query += ` AND unread = TRUE AND folder NOT IN ('trash', 'spam', 'sent', 'drafts')`;
      } else if (view === 'unreplied') {
        query += ` AND folder = 'inbox' AND direction = 'inbound' AND COALESCE(replied, FALSE) = FALSE AND (snoozed_until IS NULL OR snoozed_until <= NOW())`;
      } else if (view === 'snoozed') {
        query += ` AND snoozed_until IS NOT NULL AND snoozed_until > NOW()`;
      } else if (view === 'trash') {
        query += ` AND folder = 'trash'`;
      } else if (folder === 'all') {
        query += ` AND folder NOT IN ('spam', 'trash')`;
      } else if (folder === 'aliases') {
        query += ` AND folder NOT IN ('spam', 'trash') AND direction = 'inbound' AND LOWER(recipient_email) <> LOWER(account_email)`;
      } else if (folder === 'inbox') {
        query += ` AND folder = 'inbox' AND (snoozed_until IS NULL OR snoozed_until <= NOW())`;
      } else if (folder && folder !== 'replies') {
        query += ` AND folder = $${idx++}`;
        params.push(folder);
      } else if (folder === 'replies') {
        query += ` AND (folder = 'inbox' OR (direction = 'inbound' AND folder NOT IN ('spam', 'trash')))`;
      }

      const msgAcc = buildAccountCondition(idx);
      query += msgAcc.sql;
      params.push(...msgAcc.params);
      idx = msgAcc.nextIdx;

      if ((category === 'primary' || category === 'other') && (view === 'all_inboxes' || (!view && folder === 'inbox'))) {
        query += ` AND COALESCE(category, 'primary') = $${idx++}`;
        params.push(category);
      }
      if (filterUnread) query += ` AND unread = TRUE`;
      if (filterFlagged) query += ` AND flagged = TRUE`;
      if (filterAttachments) query += ` AND jsonb_array_length(COALESCE(attachments_json, '[]'::jsonb)) > 0`;

      if (search) {
        const likeVal = `%${search}%`;
        query += ` AND (subject ILIKE $${idx} OR sender_email ILIKE $${idx} OR COALESCE(sender_name, '') ILIKE $${idx} OR recipient_email ILIKE $${idx} OR account_email ILIKE $${idx} OR COALESCE(body_text, '') ILIKE $${idx})`;
        params.push(likeVal);
        idx++;
      }

      const isTrashListing = view === 'trash' || (!view && folder === 'trash');
      query += isTrashListing
        ? ' ORDER BY COALESCE(deleted_at, date) DESC LIMIT 150'
        : ' ORDER BY COALESCE(pinned, FALSE) DESC, date DESC LIMIT 150';
      const { rows } = await pool.query(query, params);

      // Compute thread message counts for the returned rows
      const threadIds = Array.from(new Set(rows.map((r: any) => String(r.thread_id || '')).filter(Boolean)));
      const threadCountMap = new Map<string, number>();
      if (threadIds.length > 0) {
        const { rows: tcRows } = await pool.query(
          `SELECT thread_id, COUNT(*)::int AS cnt FROM unibox_messages WHERE thread_id = ANY($1::text[]) AND folder <> 'trash' GROUP BY thread_id`,
          [threadIds]
        );
        for (const r of tcRows) threadCountMap.set(String(r.thread_id), Number(r.cnt) || 1);
      }

      const { rows: aliasRows } = await pool.query(
        `SELECT DISTINCT LOWER(recipient_email) AS alias_email
         FROM unibox_messages
         WHERE direction = 'inbound' AND LOWER(recipient_email) <> LOWER(account_email)
         LIMIT 100`
      );
      const detectedAliasSet = new Set<string>([
        ...configuredAliases.map((a) => a.alias_email.toLowerCase()),
        ...aliasRows.map((r: any) => String(r.alias_email || '').toLowerCase()).filter(Boolean)
      ]);

      let customFolders: Array<{ id: number; slug: string; name: string; color: string; count: number }> = [];
      try {
        const { rows: folderRows } = await pool.query('SELECT id, slug, name, color, created_at FROM unibox_folders ORDER BY id ASC');
        const { rows: folderCountRows } = await pool.query(
          `SELECT folder, COUNT(*)::int AS cnt FROM unibox_messages WHERE 1=1 ${countAcc.sql} GROUP BY folder`,
          countAcc.params
        );
        const countBySlug = new Map<string, number>();
        for (const r of folderCountRows) {
          countBySlug.set(String(r.folder || ''), Number(r.cnt) || 0);
        }
        customFolders = folderRows.map((f: any) => ({
          id: Number(f.id),
          slug: String(f.slug),
          name: String(f.name),
          color: String(f.color || 'blue'),
          count: countBySlug.get(String(f.slug)) || 0
        }));
      } catch {
        // non-fatal
      }

      res.json({
        messages: rows.map((r: any) => decorateMsg(r, threadCountMap)),
        counts,
        customFolders,
        detectedAliases: Array.from(detectedAliasSet)
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message, messages: [], counts: { inbox: 0, sent: 0, drafts: 0, spam: 0, trash: 0, archive: 0, aliases: 0, all: 0 }, customFolders: [], detectedAliases: [] });
    }
  });

  // Fetch full thread history for a selected message
  app.get('/api/unibox/thread', requireApiKey, async (req, res) => {
    try {
      const threadId = String(req.query.threadId || '').trim();
      const accountEmail = String(req.query.accountEmail || '').trim();
      const messageId = Number(req.query.messageId) || 0;
      if (!threadId && !messageId) {
        return res.status(400).json({ success: false, error: 'threadId or messageId is required.' });
      }

      let rows: any[] = [];
      if (dbConnected) {
        let selectedRow: any = null;
        if (messageId) {
          const rSel = await pool.query('SELECT * FROM unibox_messages WHERE id = $1', [messageId]);
          selectedRow = rSel.rows[0] || null;
        }
        if (selectedRow && String(selectedRow.folder || '').toLowerCase() === 'trash') {
          rows = [selectedRow];
        } else {
          if (threadId && accountEmail) {
            const r = await pool.query(
              `SELECT * FROM unibox_messages WHERE thread_id = $1 AND LOWER(account_email) = LOWER($2) AND folder <> 'trash' ORDER BY date ASC LIMIT 50`,
              [threadId, accountEmail]
            );
            rows = r.rows;
          }
          if (rows.length === 0 && selectedRow) {
            rows = [selectedRow];
          }
        }
      } else {
        const selectedRow = messageId ? memoryUniboxMessages.find((m) => Number(m.id) === messageId) || null : null;
        if (selectedRow && String(selectedRow.folder || '').toLowerCase() === 'trash') {
          rows = [selectedRow];
        } else {
          rows = memoryUniboxMessages
            .filter((m) =>
              threadId && accountEmail
                ? String(m.thread_id) === threadId && String(m.account_email || '').toLowerCase() === accountEmail.toLowerCase() && m.folder !== 'trash'
                : Number(m.id) === messageId
            )
            .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
          if (rows.length === 0 && selectedRow) {
            rows = [selectedRow];
          }
        }
      }

      const messages = rows.map((m: any) => ({
        ...m,
        attachments_json: Array.isArray(m.attachments_json)
          ? m.attachments_json
          : typeof m.attachments_json === 'string'
            ? (() => { try { return JSON.parse(m.attachments_json); } catch { return []; } })()
            : [],
        flagged: Boolean(m.flagged),
        pinned: Boolean(m.pinned),
        important: Boolean(m.important),
        replied: Boolean(m.replied),
        raw_message_id: extractRawMessageId(m.message_id, m.thread_id, m.raw_message_id)
      }));
      res.json({ success: true, messages });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message, messages: [] });
    }
  });

  // Unibox Custom Folders CRUD
  const RESERVED_UNIBOX_FOLDERS = new Set(['inbox', 'sent', 'spam', 'aliases', 'all', 'replies', 'trash', 'junk']);

  app.get('/api/unibox/folders', requireApiKey, async (_req, res) => {
    try {
      if (dbConnected) {
        const { rows } = await pool.query('SELECT id, slug, name, color, created_at FROM unibox_folders ORDER BY id ASC');
        const { rows: countRows } = await pool.query('SELECT folder, COUNT(*)::int AS cnt FROM unibox_messages GROUP BY folder');
        const countMap = new Map<string, number>(countRows.map((r: any) => [String(r.folder), Number(r.cnt) || 0]));
        return res.json({
          success: true,
          folders: rows.map((f: any) => ({
            id: Number(f.id),
            slug: String(f.slug),
            name: String(f.name),
            color: String(f.color || 'blue'),
            count: countMap.get(String(f.slug)) || 0
          }))
        });
      }
      const folders = memoryUniboxFolders.map((f) => ({
        ...f,
        count: memoryUniboxMessages.filter((m) => m.folder === f.slug).length
      }));
      return res.json({ success: true, folders });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message, folders: [] });
    }
  });

  app.post('/api/unibox/folders', requireApiKey, async (req, res) => {
    try {
      const name = String(req.body?.name || '').trim();
      const allowedColors = new Set(['blue', 'emerald', 'amber', 'rose', 'violet', 'slate']);
      const rawColor = String(req.body?.color || 'blue').trim().toLowerCase();
      const color = allowedColors.has(rawColor) ? rawColor : 'blue';

      if (!name || name.length > 60) {
        return res.status(400).json({ success: false, error: 'Folder name must be between 1 and 60 characters.' });
      }

      const baseSlug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
      if (!baseSlug) {
        return res.status(400).json({ success: false, error: 'Folder name must contain at least one letter or number.' });
      }
      const slug = RESERVED_UNIBOX_FOLDERS.has(baseSlug) ? `folder-${baseSlug}` : `custom-${baseSlug}`;

      if (dbConnected) {
        const { rows: existing } = await pool.query('SELECT id FROM unibox_folders WHERE slug = $1 OR LOWER(name) = LOWER($2)', [slug, name]);
        if (existing.length > 0) {
          return res.status(409).json({ success: false, error: `A folder named "${name}" already exists.` });
        }
        const { rows } = await pool.query(
          `INSERT INTO unibox_folders (slug, name, color) VALUES ($1, $2, $3) RETURNING id, slug, name, color, created_at`,
          [slug, name, color]
        );
        return res.json({ success: true, folder: { ...rows[0], count: 0 } });
      }

      const dup = memoryUniboxFolders.find((f) => f.slug === slug || f.name.toLowerCase() === name.toLowerCase());
      if (dup) {
        return res.status(409).json({ success: false, error: `A folder named "${name}" already exists.` });
      }
      const created = {
        id: memoryUniboxFolders.length ? Math.max(...memoryUniboxFolders.map((f) => f.id)) + 1 : 1,
        slug,
        name,
        color,
        created_at: new Date().toISOString()
      };
      memoryUniboxFolders.push(created);
      return res.json({ success: true, folder: { ...created, count: 0 } });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to create folder' });
    }
  });

  app.delete('/api/unibox/folders/:id', requireApiKey, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid folder ID.' });
      }

      let deletedFolder: any = null;
      let movedBackCount = 0;

      if (dbConnected) {
        const { rows } = await pool.query('SELECT id, slug, name FROM unibox_folders WHERE id = $1', [id]);
        if (rows.length === 0) {
          return res.status(404).json({ success: false, error: 'Folder not found.' });
        }
        deletedFolder = rows[0];
        // Safely return any messages in this custom folder back to Inbox (inbound) or Sent (outbound)
        const moveRes = await pool.query(
          `UPDATE unibox_messages
           SET folder = CASE WHEN direction = 'outbound' THEN 'sent' ELSE 'inbox' END
           WHERE folder = $1`,
          [deletedFolder.slug]
        );
        movedBackCount = moveRes.rowCount || 0;
        await pool.query('DELETE FROM unibox_folders WHERE id = $1', [id]);
      } else {
        const idx = memoryUniboxFolders.findIndex((f) => Number(f.id) === id);
        if (idx < 0) {
          return res.status(404).json({ success: false, error: 'Folder not found.' });
        }
        deletedFolder = memoryUniboxFolders[idx];
        for (const m of memoryUniboxMessages) {
          if (m.folder === deletedFolder.slug) {
            m.folder = m.direction === 'outbound' ? 'sent' : 'inbox';
            movedBackCount += 1;
          }
        }
        memoryUniboxFolders.splice(idx, 1);
      }

      res.json({
        success: true,
        deletedFolder,
        movedBackCount,
        message: movedBackCount > 0
          ? `Deleted folder "${deletedFolder.name}" and returned ${movedBackCount} message(s) to Inbox/Sent.`
          : `Deleted folder "${deletedFolder.name}".`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to delete folder' });
    }
  });

  // Alias Management & Live Delivery Diagnostics
  app.get('/api/unibox/aliases', requireApiKey, async (_req, res) => {
    try {
      const aliases = await getConfiguredAliases();
      let accounts: string[] = [];
      if (dbConnected) {
        const { rows } = await pool.query('SELECT email FROM sending_inboxes ORDER BY id ASC');
        accounts = rows.map((r: any) => r.email);
      } else {
        accounts = memoryInboxes.map((i) => i.email);
      }
      res.json({ success: true, aliases, accounts });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message, aliases: [], accounts: [] });
    }
  });

  app.post('/api/unibox/aliases', requireApiKey, async (req, res) => {
    try {
      const aliasEmail = String(req.body?.aliasEmail || '').trim().toLowerCase();
      const targetAccountEmail = String(req.body?.targetAccountEmail || '').trim().toLowerCase();
      const displayName = String(req.body?.displayName || '').trim();
      if (!aliasEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(aliasEmail)) {
        return res.status(400).json({ success: false, error: 'Please enter a valid alias email address.' });
      }
      if (!targetAccountEmail || !targetAccountEmail.includes('@')) {
        return res.status(400).json({ success: false, error: 'Please select the primary mailbox that receives this alias.' });
      }

      if (dbConnected) {
        const { rows } = await pool.query(
          `INSERT INTO email_aliases (alias_email, target_account_email, display_name)
           VALUES ($1, $2, $3)
           ON CONFLICT (alias_email) DO UPDATE SET target_account_email = EXCLUDED.target_account_email, display_name = EXCLUDED.display_name
           RETURNING id, alias_email, target_account_email, display_name`,
          [aliasEmail, targetAccountEmail, displayName || null]
        );
        return res.json({ success: true, alias: rows[0] });
      }

      const existing = memoryAliases.find((a) => a.alias_email.toLowerCase() === aliasEmail);
      if (existing) {
        existing.target_account_email = targetAccountEmail;
        existing.display_name = displayName || null;
        return res.json({ success: true, alias: existing });
      }
      const created = {
        id: memoryAliases.length + 1,
        alias_email: aliasEmail,
        target_account_email: targetAccountEmail,
        display_name: displayName || null
      };
      memoryAliases.push(created);
      return res.json({ success: true, alias: created });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/unibox/aliases/:id', requireApiKey, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (dbConnected) {
        await pool.query('DELETE FROM email_aliases WHERE id = $1', [id]);
      } else {
        const idx = memoryAliases.findIndex((a) => Number(a.id) === id);
        if (idx >= 0) memoryAliases.splice(idx, 1);
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/unibox/aliases/test', requireApiKey, async (req, res) => {
    try {
      const aliasEmail = String(req.body?.aliasEmail || '').trim().toLowerCase();
      if (!aliasEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(aliasEmail)) {
        return res.status(400).json({ success: false, error: 'Please provide a valid alias email address to test.' });
      }

      const domain = aliasEmail.split('@')[1];
      let mxRecords: Array<{ exchange: string; priority: number }> = [];
      let mxError: string | null = null;
      try {
        mxRecords = (await dns.promises.resolveMx(domain)).sort((a, b) => a.priority - b.priority);
      } catch (err: any) {
        mxError = err.message || 'No MX records found';
      }

      const pointsToStalwart = mxRecords.some((r) => r.exchange.toLowerCase().includes(STALWART_HOST.toLowerCase()));

      // Pick a configured sending account to authenticate the non-destructive RCPT TO probe
      let authEmail = '';
      let authPass = '';
      const candidateInboxes = dbConnected
        ? (await pool.query('SELECT email, user_name, pass_encrypted FROM sending_inboxes ORDER BY id ASC')).rows
        : memoryInboxes;
      for (const acc of candidateInboxes) {
        const p = (acc.pass_encrypted ? decrypt(acc.pass_encrypted) : '') || getMailPassword(acc.email) || getMailPassword(acc.user_name || '');
        if (p) {
          authEmail = acc.user_name || acc.email;
          authPass = p;
          break;
        }
      }

      let probeResult: { code: number; message: string; accepted: boolean | null } = {
        code: 0,
        message: 'No authenticated mailbox password available to probe Stalwart SMTP.',
        accepted: null
      };
      if (authEmail && authPass) {
        probeResult = await probeStalwartRecipient(STALWART_HOST, STALWART_SMTP_PORT, authEmail, authPass, aliasEmail);
      }

      const aliases = await getConfiguredAliases();
      const mappedInUnibox = aliases.find((a) => a.alias_email.toLowerCase() === aliasEmail) || null;

      let diagnosis = '';
      const fixSteps: string[] = [];

      if (mxRecords.length === 0) {
        diagnosis = `Domain "${domain}" has no MX DNS records, so no mail server can receive emails for ${aliasEmail}.`;
        fixSteps.push(`Add an MX record for "${domain}" pointing to ${STALWART_HOST} (priority 10) in your DNS provider.`);
      } else if (!pointsToStalwart) {
        diagnosis = `MX for "${domain}" points to ${mxRecords[0].exchange} instead of ${STALWART_HOST}.`;
        fixSteps.push(`Point the MX record for "${domain}" to ${STALWART_HOST}, or connect that external mail provider's IMAP inbox in Sending Inboxes.`);
      } else if (probeResult.accepted === false) {
        diagnosis = `Stalwart Mail Server (${STALWART_HOST}) REJECTED "${aliasEmail}" with SMTP ${probeResult.code} (${probeResult.message}). The alias is not registered on Stalwart yet.`;
        fixSteps.push(`Open Stalwart Web Admin -> Directory -> Accounts -> select the target mailbox (e.g. edward@myclass.website).`);
        fixSteps.push(`Under "Email addresses" / "Aliases", add "${aliasEmail}" and click Save.`);
        fixSteps.push(`Save the alias mapping here in Unibox -> Manage Aliases and click "Sync Now".`);
      } else if (probeResult.accepted === true) {
        diagnosis = `Stalwart Mail Server (${STALWART_HOST}) ACCEPTS mail for "${aliasEmail}" (SMTP ${probeResult.code}). Incoming emails to this alias will sync into Unibox automatically.`;
        if (!mappedInUnibox) {
          fixSteps.push(`Optional: Save "${aliasEmail}" in Manage Aliases below so you can filter by it and reply directly from this alias.`);
        }
        fixSteps.push(`Click "Sync Now" in Unibox to pull all folders (including subfolders and Spam/Junk).`);
      } else {
        diagnosis = `MX points to ${STALWART_HOST}, but live SMTP probe was inconclusive (${probeResult.message}).`;
        fixSteps.push(`Verify "${aliasEmail}" is listed under your Stalwart account's Email Addresses and click "Sync Now".`);
      }

      res.json({
        success: true,
        aliasEmail,
        domain,
        mxOk: mxRecords.length > 0,
        mxRecords,
        mxError,
        pointsToStalwart,
        stalwartHost: STALWART_HOST,
        stalwartAccepts: probeResult.accepted,
        smtpCode: probeResult.code,
        smtpMessage: probeResult.message,
        mappedInUnibox,
        diagnosis,
        fixSteps
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Alias diagnostic failed' });
    }
  });

  // Update message flags (unread, flagged, pinned, important, snoozedUntil, category) — single or bulk
  app.post('/api/unibox/flags', requireApiKey, async (req, res) => {
    try {
      const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : req.body?.id ? [req.body.id] : [];
      const ids = rawIds.map((v: any) => Number(v)).filter((n: number) => Number.isFinite(n) && n > 0);
      if (ids.length === 0) {
        return res.status(400).json({ success: false, error: 'At least one message id is required.' });
      }

      const updates: {
        unread?: boolean;
        flagged?: boolean;
        pinned?: boolean;
        important?: boolean;
        snoozed_until?: string | null;
        category?: 'primary' | 'other';
      } = {};
      if (typeof req.body?.unread === 'boolean') updates.unread = req.body.unread;
      if (typeof req.body?.flagged === 'boolean') updates.flagged = req.body.flagged;
      if (typeof req.body?.pinned === 'boolean') updates.pinned = req.body.pinned;
      if (typeof req.body?.important === 'boolean') updates.important = req.body.important;
      if ('snoozedUntil' in (req.body || {})) {
        updates.snoozed_until = req.body.snoozedUntil ? new Date(req.body.snoozedUntil).toISOString() : null;
      }
      if (req.body?.category === 'primary' || req.body?.category === 'other') {
        updates.category = req.body.category;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ success: false, error: 'No valid flag fields supplied.' });
      }

      let affectedRows: any[] = [];
      if (dbConnected) {
        const setParts: string[] = [];
        const params: any[] = [];
        let pIdx = 1;
        if (typeof updates.unread === 'boolean') { setParts.push(`unread = $${pIdx++}`); params.push(updates.unread); }
        if (typeof updates.flagged === 'boolean') { setParts.push(`flagged = $${pIdx++}`); params.push(updates.flagged); }
        if (typeof updates.pinned === 'boolean') { setParts.push(`pinned = $${pIdx++}`); params.push(updates.pinned); }
        if (typeof updates.important === 'boolean') { setParts.push(`important = $${pIdx++}`); params.push(updates.important); }
        if ('snoozed_until' in updates) { setParts.push(`snoozed_until = $${pIdx++}`); params.push(updates.snoozed_until); }
        if (updates.category) { setParts.push(`category = $${pIdx++}`); params.push(updates.category); }
        params.push(ids);
        const { rows } = await pool.query(
          `UPDATE unibox_messages SET ${setParts.join(', ')} WHERE id = ANY($${pIdx}::int[]) RETURNING id, account_email, imap_folder, imap_uid, message_id, thread_id`,
          params
        );
        affectedRows = rows;
      } else {
        const idSet = new Set(ids);
        for (const m of memoryUniboxMessages) {
          if (idSet.has(Number(m.id))) {
            if (typeof updates.unread === 'boolean') m.unread = updates.unread;
            if (typeof updates.flagged === 'boolean') m.flagged = updates.flagged;
            if (typeof updates.pinned === 'boolean') m.pinned = updates.pinned;
            if (typeof updates.important === 'boolean') m.important = updates.important;
            if ('snoozed_until' in updates) m.snoozed_until = updates.snoozed_until;
            if (updates.category) m.category = updates.category;
            affectedRows.push(m);
          }
        }
      }

      // Best-effort live IMAP flag sync (\Seen / \Flagged) in background without blocking UX
      if ((typeof updates.unread === 'boolean' || typeof updates.flagged === 'boolean') && affectedRows.length > 0 && affectedRows.length <= 15) {
        const byAcct = new Map<string, any[]>();
        for (const r of affectedRows) {
          const acct = String(r.account_email || '').trim();
          if (!acct) continue;
          if (!byAcct.has(acct)) byAcct.set(acct, []);
          byAcct.get(acct)!.push(r);
        }
        (async () => {
          for (const [acct, list] of byAcct.entries()) {
            try {
              const creds = await resolveInboxCredentials(acct);
              if (!creds.pass) continue;
              const client = await connectImapClient(creds.imapHost, creds.imapPort, creds.userName || creds.email, creds.pass);
              for (const item of list) {
                const folderPath = item.imap_folder || 'INBOX';
                try {
                  const lock = await client.getMailboxLock(folderPath);
                  try {
                    let uids: number[] = [];
                    if (item.imap_uid) {
                      uids = [Number(item.imap_uid)];
                    } else {
                      const rawId = extractRawMessageId(item.message_id, item.thread_id, item.raw_message_id);
                      if (rawId) {
                        const found = await client.search({ header: { 'message-id': rawId } }, { uid: true });
                        if (Array.isArray(found)) uids = found;
                      }
                    }
                    if (uids.length > 0) {
                      if (typeof updates.unread === 'boolean') {
                        if (updates.unread) await client.messageFlagsRemove(uids, ['\\Seen'], { uid: true });
                        else await client.messageFlagsAdd(uids, ['\\Seen'], { uid: true });
                      }
                      if (typeof updates.flagged === 'boolean') {
                        if (updates.flagged) await client.messageFlagsAdd(uids, ['\\Flagged'], { uid: true });
                        else await client.messageFlagsRemove(uids, ['\\Flagged'], { uid: true });
                      }
                    }
                  } finally {
                    lock.release();
                  }
                } catch {
                  // non-fatal per message
                }
              }
              await client.logout();
            } catch {
              // non-fatal
            }
          }
        })();
      }

      res.json({ success: true, updated: affectedRows.length });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to update message flags' });
    }
  });

  app.post('/api/unibox/move', requireApiKey, async (req, res) => {
    try {
      const { id, ids, messageId, accountEmail, targetFolder } = req.body || {};
      const folderKey = String(targetFolder || '').trim();
      if (!folderKey) {
        return res.status(400).json({ success: false, error: 'targetFolder is required.' });
      }

      const systemFolders = new Set(['inbox', 'spam', 'sent', 'drafts', 'trash', 'archive']);
      let customFolderName: string | null = null;
      if (!systemFolders.has(folderKey)) {
        if (dbConnected) {
          const { rows } = await pool.query('SELECT name FROM unibox_folders WHERE slug = $1', [folderKey]);
          if (rows.length === 0) {
            return res.status(400).json({ success: false, error: `Unknown target folder "${folderKey}".` });
          }
          customFolderName = String(rows[0].name);
        } else {
          const found = memoryUniboxFolders.find((f) => f.slug === folderKey);
          if (!found) {
            return res.status(400).json({ success: false, error: `Unknown target folder "${folderKey}".` });
          }
          customFolderName = found.name;
        }
      }

      const bulkIds: number[] = Array.isArray(ids)
        ? ids.map((v: any) => Number(v)).filter((n: number) => Number.isFinite(n) && n > 0)
        : id
          ? [Number(id)].filter((n) => Number.isFinite(n) && n > 0)
          : [];

      let msgs: any[] = [];
      if (dbConnected) {
        if (bulkIds.length > 0) {
          const { rows } = await pool.query('SELECT * FROM unibox_messages WHERE id = ANY($1::int[])', [bulkIds]);
          msgs = rows;
        } else if (messageId) {
          const { rows } = await pool.query('SELECT * FROM unibox_messages WHERE message_id = $1', [messageId]);
          msgs = rows;
        }
      } else {
        const idSet = new Set(bulkIds);
        msgs = memoryUniboxMessages.filter((m) => (bulkIds.length > 0 ? idSet.has(Number(m.id)) : m.message_id === messageId));
      }

      // Best-effort grouped real IMAP move when moving between Inbox / Spam / Trash / Archive
      let imapMoved = false;
      if (['inbox', 'spam', 'trash', 'archive'].includes(folderKey) && msgs.length > 0) {
        const { imapUpdated } = await imapApplyFolderAction(
          msgs,
          folderKey as 'inbox' | 'spam' | 'trash' | 'archive'
        );
        imapMoved = imapUpdated > 0;
      }

      const deletedAtIso = folderKey === 'trash' ? new Date().toISOString() : null;
      if (dbConnected) {
        if (folderKey === 'trash') {
          for (const m of msgs) {
            const fp = String(m.fingerprint || '').trim() || computeUniboxFingerprint(m.account_email, m.sender_email, m.subject, m.date, m.body_text);
            const rawId = extractRawMessageId(m.message_id, m.thread_id, m.raw_message_id).slice(0, 250);
            await pool.query(
              `UPDATE unibox_messages
               SET folder = 'trash',
                   snoozed_until = NULL,
                   deleted_at = COALESCE(deleted_at, CURRENT_TIMESTAMP),
                   raw_message_id = COALESCE(NULLIF(raw_message_id, ''), $1),
                   fingerprint = COALESCE(NULLIF(fingerprint, ''), $2)
               WHERE id = $3`,
              [rawId || null, fp || null, m.id]
            );
          }
        } else if (bulkIds.length > 0) {
          await pool.query(
            'UPDATE unibox_messages SET folder = $1, snoozed_until = NULL, deleted_at = NULL WHERE id = ANY($2::int[])',
            [folderKey, bulkIds]
          );
        } else if (messageId) {
          await pool.query(
            'UPDATE unibox_messages SET folder = $1, snoozed_until = NULL, deleted_at = NULL WHERE message_id = $2',
            [folderKey, messageId]
          );
        }
      } else {
        for (const m of msgs) {
          m.folder = folderKey;
          m.snoozed_until = null;
          m.deleted_at = deletedAtIso;
          if (!m.fingerprint) {
            m.fingerprint = computeUniboxFingerprint(m.account_email, m.sender_email, m.subject, m.date, m.body_text);
          }
        }
      }

      const labelMap: Record<string, string> = {
        inbox: 'Primary Inbox',
        spam: 'Junk Email',
        trash: 'Trash',
        archive: 'Archive',
        sent: 'Sent',
        drafts: 'Drafts'
      };

      res.json({
        success: true,
        targetFolder: folderKey,
        movedCount: msgs.length || bulkIds.length || 1,
        imapMoved,
        message: customFolderName
          ? `Moved to "${customFolderName}".`
          : `Moved to ${labelMap[folderKey] || folderKey}.`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to move message' });
    }
  });

  // Save or update a Unibox draft
  app.post('/api/unibox/drafts', requireApiKey, async (req, res) => {
    try {
      const draftId = Number(req.body?.id) || 0;
      const accountEmail = String(req.body?.senderEmail || '').trim();
      const recipientEmail = String(req.body?.recipientEmail || '').trim();
      const ccEmails = String(req.body?.cc || '').trim();
      const subject = String(req.body?.subject || '(No Subject)').trim();
      const bodyText = String(req.body?.body || '');
      if (!accountEmail) {
        return res.status(400).json({ success: false, error: 'senderEmail is required to save a draft.' });
      }
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const bodyHtml = bodyText
        .split(/\r?\n\r?\n/)
        .map((p) => `<p>${esc(p).replace(/\r?\n/g, '<br/>')}</p>`)
        .join('');

      if (draftId > 0) {
        if (dbConnected) {
          const { rows } = await pool.query(
            `UPDATE unibox_messages
             SET sender_email = $1, recipient_email = $2, cc_emails = $3, subject = $4, body_html = $5, body_text = $6, account_email = $1, date = CURRENT_TIMESTAMP
             WHERE id = $7 AND folder = 'drafts'
             RETURNING *`,
            [accountEmail, recipientEmail, ccEmails || null, subject, bodyHtml, bodyText, draftId]
          );
          if (rows.length > 0) return res.json({ success: true, draft: rows[0] });
        } else {
          const found = memoryUniboxMessages.find((m) => Number(m.id) === draftId && m.folder === 'drafts');
          if (found) {
            found.sender_email = accountEmail;
            found.account_email = accountEmail;
            found.recipient_email = recipientEmail;
            found.cc_emails = ccEmails || null;
            found.subject = subject;
            found.body_html = bodyHtml;
            found.body_text = bodyText;
            found.date = new Date().toISOString();
            return res.json({ success: true, draft: found });
          }
        }
      }

      const msgId = `<draft-${crypto.randomUUID()}@${accountEmail.split('@')[1] || 'local'}>`;
      await upsertUniboxMessage({
        message_id: msgId,
        thread_id: msgId,
        sender_email: accountEmail,
        recipient_email: recipientEmail || '(Draft recipient)',
        cc_emails: ccEmails || null,
        subject,
        body_html: bodyHtml,
        body_text: bodyText,
        direction: 'outbound',
        folder: 'drafts',
        account_email: accountEmail,
        date: new Date(),
        unread: false
      }, false);

      res.json({ success: true, messageId: msgId, message: 'Draft saved.' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to save draft' });
    }
  });

  // Download an email attachment live from IMAP with strict security headers
  app.get('/api/unibox/messages/:id/attachment/:index', requireApiKey, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const attIndex = Number(req.params.index);
      if (!Number.isFinite(id) || id <= 0 || !Number.isFinite(attIndex) || attIndex < 0) {
        return res.status(400).json({ success: false, error: 'Invalid message or attachment index.' });
      }
      let msg: any = null;
      if (dbConnected) {
        const { rows } = await pool.query('SELECT * FROM unibox_messages WHERE id = $1', [id]);
        msg = rows[0] || null;
      } else {
        msg = memoryUniboxMessages.find((m) => Number(m.id) === id) || null;
      }
      if (!msg) return res.status(404).json({ success: false, error: 'Message not found.' });

      const creds = await resolveInboxCredentials(msg.account_email);
      if (!creds.pass) {
        return res.status(400).json({ success: false, error: 'Mailbox IMAP credentials are not configured.' });
      }

      const client = await connectImapClient(creds.imapHost, creds.imapPort, creds.userName || creds.email, creds.pass);
      try {
        const folderPath = msg.imap_folder || 'INBOX';
        const lock = await client.getMailboxLock(folderPath);
        try {
          let uid = Number(msg.imap_uid) || 0;
          if (!uid) {
            const rawId = extractRawMessageId(msg.message_id, msg.thread_id, msg.raw_message_id);
            if (rawId) {
              const found = await client.search({ header: { 'message-id': rawId } }, { uid: true });
              if (Array.isArray(found) && found.length > 0) uid = found[0];
            }
          }
          if (!uid) return res.status(404).json({ success: false, error: 'Original message not found on IMAP server.' });
          const fetched = await client.fetchOne(String(uid), { source: true }, { uid: true });
          if (!fetched || !fetched.source) {
            return res.status(404).json({ success: false, error: 'Unable to fetch raw email from IMAP.' });
          }
          const parsed: any = await simpleParser(fetched.source as any);
          const att = Array.isArray(parsed.attachments) ? parsed.attachments[attIndex] : null;
          if (!att || !att.content) {
            return res.status(404).json({ success: false, error: 'Attachment not found on message.' });
          }
          const safeFilename = String(att.filename || `attachment-${attIndex + 1}`).replace(/[^\w.\- ()]/g, '_').slice(0, 140);
          res.setHeader('Content-Type', String(att.contentType || 'application/octet-stream'));
          res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          return res.send(att.content);
        } finally {
          lock.release();
        }
      } finally {
        await client.logout().catch(() => {});
      }
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to download attachment' });
    }
  });

  // Update a mailbox display label inline from Unibox sidebar
  app.patch('/api/accounts/:email/label', requireApiKey, async (req, res) => {
    try {
      const targetEmail = decodeURIComponent(String(req.params.email || '')).trim();
      const label = String(req.body?.label || '').trim().slice(0, 120);
      if (!targetEmail || !label) {
        return res.status(400).json({ success: false, error: 'Email and non-empty label are required.' });
      }
      if (dbConnected) {
        const { rows } = await pool.query(
          'UPDATE sending_inboxes SET sender_name = $1 WHERE LOWER(email) = LOWER($2) RETURNING id, email, sender_name',
          [label, targetEmail]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, error: 'Mailbox not found.' });
        return res.json({ success: true, account: rows[0] });
      }
      const found = memoryInboxes.find((i) => String(i.email || '').toLowerCase() === targetEmail.toLowerCase());
      if (!found) return res.status(404).json({ success: false, error: 'Mailbox not found.' });
      found.sender_name = label;
      res.json({ success: true, account: { id: found.id, email: found.email, sender_name: found.sender_name } });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to update mailbox label' });
    }
  });

  const executeUniboxDelete = async (ids: number[], forcePermanent: boolean) => {
    const cleanIds = Array.from(new Set(ids.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0))).slice(0, 500);
    if (cleanIds.length === 0) {
      return { movedToTrash: 0, permanentlyDeleted: 0, imapUpdated: 0 };
    }

    let rows: any[] = [];
    if (dbConnected) {
      const result = await pool.query('SELECT * FROM unibox_messages WHERE id = ANY($1::int[])', [cleanIds]);
      rows = result.rows;
    } else {
      const idSet = new Set(cleanIds);
      rows = memoryUniboxMessages.filter((m) => idSet.has(Number(m.id)));
    }
    if (rows.length === 0) {
      return { movedToTrash: 0, permanentlyDeleted: 0, imapUpdated: 0 };
    }

    const toPermanent = rows.filter((r) => forcePermanent || String(r.folder || '').toLowerCase() === 'trash');
    const toTrash = rows.filter((r) => !forcePermanent && String(r.folder || '').toLowerCase() !== 'trash');

    let imapUpdated = 0;

    if (toTrash.length > 0) {
      const nowIso = new Date().toISOString();
      if (dbConnected) {
        for (const r of toTrash) {
          const fp = String(r.fingerprint || '').trim() || computeUniboxFingerprint(r.account_email, r.sender_email, r.subject, r.date, r.body_text);
          const rawId = extractRawMessageId(r.message_id, r.thread_id, r.raw_message_id).slice(0, 250);
          await pool.query(
            `UPDATE unibox_messages
             SET folder = 'trash',
                 snoozed_until = NULL,
                 deleted_at = COALESCE(deleted_at, CURRENT_TIMESTAMP),
                 raw_message_id = COALESCE(NULLIF(raw_message_id, ''), $1),
                 fingerprint = COALESCE(NULLIF(fingerprint, ''), $2)
             WHERE id = $3`,
            [rawId || null, fp || null, r.id]
          );
        }
      } else {
        for (const r of toTrash) {
          r.folder = 'trash';
          r.snoozed_until = null;
          r.deleted_at = r.deleted_at || nowIso;
          if (!r.fingerprint) {
            r.fingerprint = computeUniboxFingerprint(r.account_email, r.sender_email, r.subject, r.date, r.body_text);
          }
        }
      }
      const resImap = await imapApplyFolderAction(toTrash, 'trash');
      imapUpdated += resImap.imapUpdated;
    }

    if (toPermanent.length > 0) {
      await recordDeletedTombstones(toPermanent);
      const permIds = toPermanent.map((r) => Number(r.id)).filter((n) => Number.isFinite(n) && n > 0);
      if (dbConnected) {
        await pool.query('DELETE FROM unibox_messages WHERE id = ANY($1::int[])', [permIds]);
      } else {
        const permSet = new Set(permIds);
        for (let i = memoryUniboxMessages.length - 1; i >= 0; i--) {
          if (permSet.has(Number(memoryUniboxMessages[i].id))) {
            memoryUniboxMessages.splice(i, 1);
          }
        }
      }
      const resImap = await imapApplyFolderAction(toPermanent, 'permanent_delete');
      imapUpdated += resImap.imapUpdated;
    }

    return {
      movedToTrash: toTrash.length,
      permanentlyDeleted: toPermanent.length,
      imapUpdated
    };
  };

  app.delete('/api/unibox/messages/:id', requireApiKey, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid message ID.' });
      }
      const permanent = String(req.query.permanent || '') === 'true';
      const result = await executeUniboxDelete([id], permanent);
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/unibox/delete', requireApiKey, async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids)
        ? req.body.ids
        : req.body?.id
          ? [req.body.id]
          : [];
      const permanent = Boolean(req.body?.permanent);
      const result = await executeUniboxDelete(ids, permanent);
      res.json({
        success: true,
        ...result,
        trashRetentionDays: UNIBOX_TRASH_RETENTION_DAYS
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Delete failed' });
    }
  });

  app.post('/api/unibox/trash/empty', requireApiKey, async (req, res) => {
    try {
      const accountEmail = typeof req.body?.accountEmail === 'string' && req.body.accountEmail.trim() && req.body.accountEmail !== 'All Mailboxes'
        ? req.body.accountEmail.trim()
        : null;

      let trashedRows: any[] = [];
      if (dbConnected) {
        if (accountEmail) {
          const { rows } = await pool.query(
            `SELECT * FROM unibox_messages WHERE folder = 'trash' AND LOWER(account_email) = LOWER($1)`,
            [accountEmail]
          );
          trashedRows = rows;
        } else {
          const { rows } = await pool.query(`SELECT * FROM unibox_messages WHERE folder = 'trash'`);
          trashedRows = rows;
        }
      } else {
        trashedRows = memoryUniboxMessages.filter(
          (m) => m.folder === 'trash' && (!accountEmail || String(m.account_email || '').toLowerCase() === accountEmail.toLowerCase())
        );
      }

      if (trashedRows.length === 0) {
        return res.json({ success: true, deletedCount: 0, imapUpdated: 0, message: 'Trash is already empty.' });
      }

      await recordDeletedTombstones(trashedRows);
      const ids = trashedRows.map((r) => Number(r.id)).filter((n) => Number.isFinite(n) && n > 0);
      if (dbConnected) {
        await pool.query('DELETE FROM unibox_messages WHERE id = ANY($1::int[])', [ids]);
      } else {
        const idSet = new Set(ids);
        for (let i = memoryUniboxMessages.length - 1; i >= 0; i--) {
          if (idSet.has(Number(memoryUniboxMessages[i].id))) {
            memoryUniboxMessages.splice(i, 1);
          }
        }
      }

      const { imapUpdated } = await imapApplyFolderAction(trashedRows, 'permanent_delete');
      res.json({
        success: true,
        deletedCount: trashedRows.length,
        imapUpdated,
        message: `Permanently deleted ${trashedRows.length} message(s) from Trash.`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to empty Trash' });
    }
  });

  app.post('/api/unibox/sync', requireApiKey, async (req, res) => {
    try {
      const accountEmail = typeof req.body?.accountEmail === 'string' && req.body.accountEmail.trim()
        ? req.body.accountEmail.trim()
        : undefined;
      if (accountEmail) clearImapBackoff(accountEmail);
      const result = await syncAllInboxes(true, accountEmail);
      if (result.skipped) {
        return res.json({
          success: true,
          syncedAccounts: 0,
          errors: 0,
          message: result.reason || 'Sync skipped (no configured mailboxes).'
        });
      }
      res.json({
        success: true,
        syncedAccounts: result.syncedAccounts,
        errors: result.errors || 0,
        message: accountEmail
          ? `Synced ${accountEmail} (Inbox, Sent, Drafts, Junk & Trash).`
          : `Synced ${result.syncedAccounts} IMAP mailbox(es)${result.errors ? ` (${result.errors} connection error(s))` : ''}.`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'IMAP sync failed' });
    }
  });

  app.post('/api/unibox/reply', requireApiKey, async (req, res) => {
    try {
      const { senderEmail, recipientEmail, subject, body, fromAliasEmail, cc, bcc, inReplyTo, references, threadId, originalMessageId, attachments } = req.body;
      if (!senderEmail || !recipientEmail || !subject || !body) {
        return res.status(400).json({ success: false, error: 'senderEmail, recipientEmail, subject, and body are required' });
      }
      const result = await sendAndLogEmail(senderEmail, recipientEmail, subject, body, {}, fromAliasEmail, {
        cc,
        bcc,
        inReplyTo,
        references,
        threadId,
        attachments: Array.isArray(attachments) ? attachments : undefined
      });
      // Mark original inbound message as replied
      if (originalMessageId) {
        if (dbConnected) {
          await pool.query('UPDATE unibox_messages SET replied = TRUE, unread = FALSE WHERE id = $1', [Number(originalMessageId)]).catch(() => {});
        } else {
          const orig = memoryUniboxMessages.find((m) => Number(m.id) === Number(originalMessageId));
          if (orig) { orig.replied = true; orig.unread = false; }
        }
      }
      res.json(result);
    } catch (err: any) {
      console.error('[Unibox Reply Error]:', err.message);
      res.status(500).json({ success: false, error: err.message || 'Failed to send reply' });
    }
  });

  // Send a single standalone email from any configured sending inbox (with optional alias, CC/BCC, attachments)
  app.post('/api/unibox/send', requireApiKey, async (req, res) => {
    try {
      const senderEmail = String(req.body?.senderEmail || '').trim();
      const fromAliasEmail = String(req.body?.fromAliasEmail || '').trim() || undefined;
      const recipientEmail = String(req.body?.recipientEmail || '').trim();
      const cc = typeof req.body?.cc === 'string' ? req.body.cc.trim() : undefined;
      const bcc = typeof req.body?.bcc === 'string' ? req.body.bcc.trim() : undefined;
      const subject = String(req.body?.subject || '').trim();
      const rawBody = String(req.body?.body || '');
      const isHtml = Boolean(req.body?.isHtml);
      const draftId = Number(req.body?.draftId) || 0;
      const attachments = Array.isArray(req.body?.attachments) ? req.body.attachments : undefined;

      if (!senderEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
        return res.status(400).json({ success: false, error: 'Please select a valid sending inbox.' });
      }
      if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
        return res.status(400).json({ success: false, error: 'Please enter a valid recipient email address.' });
      }
      if (!subject) {
        return res.status(400).json({ success: false, error: 'Subject is required.' });
      }
      if (!rawBody.trim()) {
        return res.status(400).json({ success: false, error: 'Email message body cannot be empty.' });
      }

      const escapeHtml = (s: string) =>
        s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const htmlBody = isHtml
        ? rawBody
        : rawBody
            .split(/\r?\n\r?\n/)
            .map((para) => `<p>${escapeHtml(para).replace(/\r?\n/g, '<br/>')}</p>`)
            .join('');

      const result = await sendAndLogEmail(senderEmail, recipientEmail, subject, htmlBody, {}, fromAliasEmail, {
        cc,
        bcc,
        attachments
      });

      // Remove draft if sent from Drafts
      if (draftId > 0) {
        if (dbConnected) {
          await pool.query(`DELETE FROM unibox_messages WHERE id = $1 AND folder = 'drafts'`, [draftId]).catch(() => {});
        } else {
          const dIdx = memoryUniboxMessages.findIndex((m) => Number(m.id) === draftId && m.folder === 'drafts');
          if (dIdx >= 0) memoryUniboxMessages.splice(dIdx, 1);
        }
      }

      // Update sending_inboxes.sent_today (with UTC date rollover protection)
      const todayUtc = new Date().toISOString().slice(0, 10);
      if (dbConnected) {
        try {
          await pool.query(
            `UPDATE sending_inboxes
             SET sent_today = CASE WHEN COALESCE(last_reset_date::text, '') = $2 THEN COALESCE(sent_today, 0) + 1 ELSE 1 END,
                 last_reset_date = $2::date
             WHERE LOWER(email) = LOWER($1)`,
            [senderEmail, todayUtc]
          );
        } catch {
          // non-fatal
        }
      } else {
        const memInbox = memoryInboxes.find((i) => String(i.email || '').toLowerCase() === senderEmail.toLowerCase());
        if (memInbox) {
          memInbox.sent_today = memInbox.last_reset_date === todayUtc ? (Number(memInbox.sent_today) || 0) + 1 : 1;
          memInbox.last_reset_date = todayUtc;
        }
      }

      res.json({
        ...result,
        senderEmail: fromAliasEmail || senderEmail,
        recipientEmail
      });
    } catch (err: any) {
      console.error('[Single Email Send Error]:', err.message);
      res.status(500).json({ success: false, error: err.message || 'Failed to send email' });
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

  // Campaigns CRUD REST APIs with schema resilience, no-cache headers, and batched transactions
  const upsertCampaignLeadsBatch = async (client: any, campaignId: string, leads: any[]) => {
    if (!Array.isArray(leads) || leads.length === 0) return;
    const deduped = new Map<string, any>();
    for (const lead of leads) {
      const email = String(lead?.email || '').trim().toLowerCase();
      if (email && email.includes('@')) {
        deduped.set(email, lead);
      }
    }
    const entries = Array.from(deduped.entries());
    if (entries.length === 0) return;

    const emails = entries.map(([e]) => e);
    const firstNames = entries.map(([, l]) => String(l.firstName || l.first_name || ''));
    const lastNames = entries.map(([, l]) => String(l.lastName || l.last_name || ''));
    const companies = entries.map(([, l]) => String(l.company || ''));
    const jobTitles = entries.map(([, l]) => String(l.jobTitle || l.job_title || ''));
    const statuses = entries.map(([, l]) => String(l.status || 'pending'));

    await client.query(
      `INSERT INTO campaign_leads (campaign_id, email, first_name, last_name, company, job_title, status)
       SELECT $1, e, f, ln, c, jt, s
       FROM UNNEST($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
         AS t(e, f, ln, c, jt, s)
       ON CONFLICT (campaign_id, email) DO UPDATE SET
         first_name = EXCLUDED.first_name,
         last_name = EXCLUDED.last_name,
         company = EXCLUDED.company,
         job_title = EXCLUDED.job_title`,
      [campaignId, emails, firstNames, lastNames, companies, jobTitles, statuses]
    );
  };

  app.get('/api/campaigns', async (_req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');

    if (!dbConnected) {
      if (isProduction) {
        return res.status(503).json({ success: false, error: 'PostgreSQL database is unavailable.' });
      }
      return res.json({ success: true, campaigns: memoryCampaigns });
    }

    try {
      const { rows } = await pool.query(
        `SELECT id, COALESCE(title, name, 'Untitled Campaign') AS title, status, subject, body, daily_limit, data, created_at, updated_at
         FROM campaigns
         ORDER BY updated_at DESC NULLS LAST, created_at DESC`
      );
      const dbCamps = rows.map((r) => {
        let parsedData: Record<string, any> = {};
        try {
          const parsed = typeof r.data === 'string' ? JSON.parse(r.data) : (r.data || {});
          if (parsed && typeof parsed === 'object') parsedData = parsed;
        } catch {
          parsedData = {};
        }
        const resolvedDailyLimit = extractCampaignDailyLimit(
          { daily_limit: r.daily_limit, settings: parsedData.settings },
          parsedData
        );
        const mergedSettings = {
          ...(parsedData.settings || {}),
          ...(resolvedDailyLimit !== null ? { dailyLimit: resolvedDailyLimit } : {})
        };
        return {
          ...parsedData,
          id: r.id,
          title: r.title,
          name: r.title,
          status: r.status || parsedData.status || 'Draft',
          subject: r.subject || parsedData.subject || '',
          body: r.body || parsedData.body || '',
          dailyLimit: resolvedDailyLimit,
          settings: mergedSettings,
          updatedAt: r.updated_at || parsedData.updatedAt
        };
      });
      res.json({ success: true, campaigns: dbCamps });
    } catch (err: any) {
      console.error('[GET /api/campaigns error]:', err.message);
      res.status(500).json({ success: false, error: err.message || 'Failed to load campaigns from PostgreSQL' });
    }
  });

  app.get('/api/campaigns/:id', async (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    try {
      const id = req.params.id;
      if (!dbConnected) {
        if (isProduction) {
          return res.status(503).json({ success: false, error: 'PostgreSQL database is unavailable.' });
        }
        const found = memoryCampaigns.find(c => c.id === id);
        if (!found) return res.status(404).json({ success: false, error: 'Campaign not found' });
        return res.json({ success: true, campaign: found });
      }
      const campaign = await loadFreshCampaignRecord(id);
      if (!campaign) {
        return res.status(404).json({ success: false, error: 'Campaign not found' });
      }
      res.json({ success: true, campaign });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/campaigns', async (req, res) => {
    const camp = req.body || {};
    const id = String(camp.id || 'camp-' + Date.now()).trim();
    const title = String(camp.title || camp.name || 'Untitled Campaign').trim();
    const status = String(camp.status || 'Draft').trim();
    const subject = String(camp.subject || '');
    const body = String(camp.body || '');

    let dailyLimit = extractCampaignDailyLimit(camp);
    if (dailyLimit === null) {
      const senderList = Array.isArray(camp?.settings?.senderEmails) ? camp.settings.senderEmails : [];
      if (senderList.length > 0) {
        const { totalCombinedCapacity } = await loadFreshInboxQuotas(senderList);
        if (totalCombinedCapacity > 0) dailyLimit = totalCombinedCapacity;
      }
    }
    const normalizedSettings = {
      ...(camp.settings || {}),
      ...(dailyLimit !== null ? { dailyLimit } : {})
    };
    const normalizedCamp = {
      ...camp,
      id,
      title,
      status,
      ...(dailyLimit !== null ? { dailyLimit } : {}),
      settings: normalizedSettings
    };
    const payload = JSON.stringify(normalizedCamp);

    if (!dbConnected) {
      if (isProduction) {
        return res.status(503).json({ success: false, error: 'PostgreSQL database is unavailable. Campaign was not saved.' });
      }
      const idx = memoryCampaigns.findIndex((c) => c.id === id);
      if (idx >= 0) {
        memoryCampaigns[idx] = { ...memoryCampaigns[idx], ...normalizedCamp };
      } else {
        memoryCampaigns.unshift(normalizedCamp);
      }
      return res.json({ success: true, campaign: normalizedCamp });
    }

    let client: any = null;
    try {
      client = await pool.connect();
      await client.query('BEGIN');

      await client.query(
        `INSERT INTO campaigns (id, title, name, status, subject, body, daily_limit, data, updated_at)
         VALUES ($1, $2, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title,
           name = EXCLUDED.name,
           status = EXCLUDED.status,
           subject = EXCLUDED.subject,
           body = EXCLUDED.body,
           daily_limit = EXCLUDED.daily_limit,
           data = EXCLUDED.data,
           updated_at = CURRENT_TIMESTAMP`,
        [id, title, status, subject, body, dailyLimit, payload]
      );

      await upsertCampaignLeadsBatch(client, id, camp.leads);

      await client.query('COMMIT');
      res.json({ success: true, campaign: normalizedCamp });
    } catch (err: any) {
      if (client) {
        await client.query('ROLLBACK').catch(() => {});
      }
      console.error('[POST /api/campaigns error]:', err.message);
      res.status(500).json({ success: false, error: err.message || 'Database save failed' });
    } finally {
      if (client) client.release();
    }
  });

  app.put('/api/campaigns/:id', async (req, res) => {
    const id = String(req.params.id || '').trim();
    const camp = req.body || {};
    const title = String(camp.title || camp.name || 'Untitled Campaign').trim();
    const status = String(camp.status || 'Draft').trim();
    const subject = String(camp.subject || '');
    const body = String(camp.body || '');

    let dailyLimit = extractCampaignDailyLimit(camp);
    if (dailyLimit === null) {
      const senderList = Array.isArray(camp?.settings?.senderEmails) ? camp.settings.senderEmails : [];
      if (senderList.length > 0) {
        const { totalCombinedCapacity } = await loadFreshInboxQuotas(senderList);
        if (totalCombinedCapacity > 0) dailyLimit = totalCombinedCapacity;
      }
    }
    const normalizedSettings = {
      ...(camp.settings || {}),
      ...(dailyLimit !== null ? { dailyLimit } : {})
    };
    const normalizedCamp = {
      ...camp,
      id,
      title,
      status,
      ...(dailyLimit !== null ? { dailyLimit } : {}),
      settings: normalizedSettings
    };
    const payload = JSON.stringify(normalizedCamp);

    const syncLiveRun = () => {
      const liveRun = campaignRuns.get(id);
      if (liveRun) {
        liveRun.title = title;
        if (Array.isArray(camp.steps) && camp.steps.length > 0) {
          liveRun.steps = camp.steps;
        }
        if (normalizedSettings && Object.keys(normalizedSettings).length > 0) {
          liveRun.settings = { ...(liveRun.settings || {}), ...normalizedSettings };
        }
        liveRun.lastPauseLogKey = undefined;
        liveRun.exhaustedSendersNotified = {};
      }
    };

    if (!dbConnected) {
      if (isProduction) {
        return res.status(503).json({ success: false, error: 'PostgreSQL database is unavailable. Campaign was not updated.' });
      }
      const idx = memoryCampaigns.findIndex((c) => c.id === id);
      if (idx >= 0) {
        memoryCampaigns[idx] = { ...memoryCampaigns[idx], ...normalizedCamp };
      } else {
        memoryCampaigns.unshift(normalizedCamp);
      }
      syncLiveRun();
      return res.json({ success: true, campaign: memoryCampaigns.find(c => c.id === id) });
    }

    let client: any = null;
    try {
      client = await pool.connect();
      await client.query('BEGIN');

      await client.query(
        `INSERT INTO campaigns (id, title, name, status, subject, body, daily_limit, data, updated_at)
         VALUES ($1, $2, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title,
           name = EXCLUDED.name,
           status = EXCLUDED.status,
           subject = EXCLUDED.subject,
           body = EXCLUDED.body,
           daily_limit = EXCLUDED.daily_limit,
           data = EXCLUDED.data,
           updated_at = CURRENT_TIMESTAMP`,
        [id, title, status, subject, body, dailyLimit, payload]
      );

      await upsertCampaignLeadsBatch(client, id, camp.leads);

      await client.query('COMMIT');
      syncLiveRun();
      res.json({ success: true, campaign: normalizedCamp });
    } catch (err: any) {
      if (client) {
        await client.query('ROLLBACK').catch(() => {});
      }
      console.error('[PUT /api/campaigns/:id error]:', err.message);
      res.status(500).json({ success: false, error: err.message || 'Database update failed' });
    } finally {
      if (client) client.release();
    }
  });

  app.delete('/api/campaigns/:id', async (req, res) => {
    try {
      const id = req.params.id;
      const run = campaignRuns.get(id);
      if (run) {
        run.abortRequested = true;
        campaignRuns.delete(id);
      }
      if (!dbConnected) {
        if (isProduction) {
          return res.status(503).json({ success: false, error: 'PostgreSQL database is unavailable.' });
        }
        const idx = memoryCampaigns.findIndex((c) => c.id === id);
        if (idx >= 0) memoryCampaigns.splice(idx, 1);
        return res.json({ success: true });
      }
      await pool.query('DELETE FROM campaigns WHERE id = $1', [id]);
      res.json({ success: true });
    } catch (err: any) {
      console.error('[DELETE /api/campaigns/:id error]:', err.message);
      res.status(500).json({ success: false, error: err.message });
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

      const freshCamp = await loadFreshCampaignRecord(campaignId);
      const mergedSettings = {
        ...(freshCamp?.settings || {}),
        ...(settings || {})
      };
      const senderEmails: string[] = Array.isArray(mergedSettings?.senderEmails) && mergedSettings.senderEmails.length > 0
        ? mergedSettings.senderEmails
        : [];
      if (senderEmails.length === 0) {
        return res.status(400).json({ success: false, error: 'Select at least one sending inbox in Campaign Settings before launching.' });
      }

      const existingRun = campaignRuns.get(campaignId);
      if (existingRun) {
        existingRun.abortRequested = true;
      }

      const validLeads = leads.filter((l: any) => l && typeof l.email === 'string' && l.email.includes('@'));
      const persistedHistory = await loadPersistedCampaignHistory(
        campaignId,
        title || freshCamp?.title || '',
        validLeads
      );

      let queue = validLeads;
      if (retryFailedOnly && existingRun) {
        queue = validLeads.filter((l: any) => existingRun.leadStatuses[l.email.trim()]?.status === 'failed');
      } else if (mergedSettings?.skipAlreadySent) {
        const sentEmailSet = new Set<string>(persistedHistory.sentEmailSet);
        if (existingRun) {
          for (const [k, st] of Object.entries(existingRun.leadStatuses)) {
            if (st.status === 'sent') sentEmailSet.add(k.toLowerCase());
          }
        }
        queue = validLeads.filter((l: any) => !sentEmailSet.has(l.email.trim().toLowerCase()));
      }

      if (queue.length === 0) {
        return res.status(400).json({ success: false, error: 'All leads in this campaign have already been contacted. Add new leads or turn off "Skip already-sent leads" in Settings.' });
      }

      const leadStatuses: CampaignRunState['leadStatuses'] = {
        ...persistedHistory.leadStatuses,
        ...(existingRun ? existingRun.leadStatuses : {})
      };
      for (const l of queue) {
        leadStatuses[l.email.trim()] = { status: 'pending' };
      }

      const preservedLogs = existingRun && existingRun.logs.length > 0
        ? [...existingRun.logs.slice(0, 100)]
        : [...persistedHistory.logs.slice(0, 100)];
      const preservedSentCount = Math.max(existingRun ? existingRun.sent : 0, persistedHistory.lifetimeSent);

      const nowIso = new Date().toISOString();
      const run: CampaignRunState = {
        campaignId,
        title: title || freshCamp?.title || 'Outreach Campaign',
        status: 'Active',
        total: validLeads.length,
        sent: preservedSentCount,
        failed: existingRun ? existingRun.failed : 0,
        pending: queue.length,
        startedAt: existingRun?.startedAt || nowIso,
        updatedAt: nowIso,
        leadStatuses,
        logs: preservedLogs,
        abortRequested: false,
        queue,
        steps,
        settings: mergedSettings,
        cursor: 0,
        rotationIndex: existingRun?.rotationIndex || 0,
        isProcessing: false,
        lastPauseLogKey: undefined,
        exhaustedSendersNotified: {}
      };

      campaignRuns.set(campaignId, run);
      await persistCampaignStatusOnly(campaignId, 'Active');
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

  app.post('/api/campaigns/:id/pause', async (req, res) => {
    const id = req.params.id;
    const run = campaignRuns.get(id);
    await persistCampaignStatusOnly(id, 'Paused');
    if (!run) {
      return res.json({ success: true, status: 'Paused', message: 'Campaign paused.' });
    }
    run.abortRequested = true;
    run.status = 'Paused';
    run.updatedAt = new Date().toISOString();
    res.json({ success: true, status: 'Paused', sent: run.sent, failed: run.failed, pending: run.pending });
  });

  app.post('/api/campaigns/:id/resume', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const bodySettings = req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : null;
      const bodySteps = Array.isArray(req.body?.steps) && req.body.steps.length > 0 ? req.body.steps : null;
      const bodyTitle = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim() : null;

      // Always load fresh campaign config from PostgreSQL / store
      const freshCamp = await loadFreshCampaignRecord(id);
      let run = campaignRuns.get(id);

      const mergedSettings = {
        ...(run?.settings || {}),
        ...(freshCamp?.settings || {}),
        ...(bodySettings || {})
      };
      const resolvedDailyLimit = extractCampaignDailyLimit({ settings: mergedSettings }, freshCamp || undefined);
      if (resolvedDailyLimit !== null) {
        mergedSettings.dailyLimit = resolvedDailyLimit;
      }

      // If client passed updated settings on Resume, persist them to PostgreSQL immediately so ticks see them too
      if (bodySettings && freshCamp) {
        const updatedCamp = {
          ...freshCamp,
          title: bodyTitle || freshCamp.title,
          steps: bodySteps || freshCamp.steps,
          settings: mergedSettings,
          ...(resolvedDailyLimit !== null ? { dailyLimit: resolvedDailyLimit } : {})
        };
        if (dbConnected) {
          try {
            await pool.query(
              `UPDATE campaigns
               SET title = $2, name = $2, daily_limit = $3, data = $4, updated_at = CURRENT_TIMESTAMP
               WHERE id = $1`,
              [id, updatedCamp.title, resolvedDailyLimit, JSON.stringify(updatedCamp)]
            );
          } catch {}
        } else {
          const idx = memoryCampaigns.findIndex((c) => c.id === id);
          if (idx >= 0) memoryCampaigns[idx] = updatedCamp;
        }
      }

      // If run was evicted after a container restart, reconstruct it from PostgreSQL campaign + preserved send history
      if (!run && freshCamp) {
        const storedLeads = Array.isArray(freshCamp.leads) ? freshCamp.leads : [];
        const validLeads = storedLeads.filter((l: any) => l && typeof l.email === 'string' && l.email.includes('@'));
        const history = await loadPersistedCampaignHistory(id, bodyTitle || freshCamp.title || '', validLeads);

        const pendingQueue = mergedSettings.skipAlreadySent === false
          ? validLeads
          : validLeads.filter((l: any) => !history.sentEmailSet.has(l.email.trim().toLowerCase()));

        if (pendingQueue.length > 0 && Array.isArray(freshCamp.steps) && freshCamp.steps.length > 0) {
          const nowIso = new Date().toISOString();
          run = {
            campaignId: id,
            title: bodyTitle || freshCamp.title || 'Outreach Campaign',
            status: 'Paused',
            total: validLeads.length,
            sent: history.lifetimeSent,
            failed: 0,
            pending: pendingQueue.length,
            startedAt: nowIso,
            updatedAt: nowIso,
            leadStatuses: history.leadStatuses,
            logs: history.logs.slice(0, 200),
            abortRequested: false,
            queue: pendingQueue,
            steps: bodySteps || freshCamp.steps,
            settings: mergedSettings,
            cursor: 0,
            rotationIndex: 0,
            isProcessing: false,
            lastPauseLogKey: undefined,
            exhaustedSendersNotified: {}
          };
          campaignRuns.set(id, run);
        }
      }

      if (!run) {
        return res.status(404).json({ success: false, error: 'No active campaign run found. Click Launch to start.' });
      }

      // Sync latest fresh config onto the run object before resuming
      run.settings = mergedSettings;
      if (bodySteps || (Array.isArray(freshCamp?.steps) && freshCamp.steps.length > 0)) {
        run.steps = bodySteps || freshCamp.steps;
      }
      if (bodyTitle || freshCamp?.title) {
        run.title = bodyTitle || freshCamp.title;
      }

      if (run.cursor >= run.queue.length) {
        run.status = 'Completed';
        run.pending = 0;
        await persistCampaignStatusOnly(id, 'Completed');
        return res.json({ success: true, status: 'Completed', message: 'All queued leads were already processed.' });
      }

      const todayUtc = getUtcDateKey();
      const senderEmails: string[] = Array.isArray(run.settings?.senderEmails) && run.settings.senderEmails.length > 0
        ? run.settings.senderEmails
        : [process.env.MAIL_USER_EDWARD || 'edward@myclass.website'];
      const { quotas, totalCombinedCapacity, totalSelectedSentToday } = await loadFreshInboxQuotas(senderEmails, todayUtc);
      const campaignSentToday = await getCampaignSentTodayCount(id, run, todayUtc);
      const activeDailyLimit = extractCampaignDailyLimit({ settings: run.settings }) ?? totalCombinedCapacity;

      run.abortRequested = false;
      run.status = 'Active';
      run.lastPauseLogKey = undefined;
      run.exhaustedSendersNotified = {};
      run.updatedAt = new Date().toISOString();
      await persistCampaignStatusOnly(id, 'Active');

      processCampaignQueue(run).catch((err) => {
        console.error('[Campaign Resume Error]:', err.message);
        run.status = 'Paused';
      });

      res.json({
        success: true,
        status: 'Active',
        pending: run.pending,
        sentToday: campaignSentToday,
        activeDailyLimit,
        combinedInboxCapacity: totalCombinedCapacity,
        selectedSentToday: totalSelectedSentToday,
        todayDateUtc: todayUtc,
        inboxQuotas: quotas
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to resume campaign' });
    }
  });

  app.get('/api/campaigns/:id/status', async (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const id = String(req.params.id || '').trim();
    const run = campaignRuns.get(id);
    const todayUtc = getUtcDateKey();
    const freshCamp = await loadFreshCampaignRecord(id);
    const effectiveSettings = {
      ...(run?.settings || {}),
      ...(freshCamp?.settings || {})
    };
    const senderEmails: string[] = Array.isArray(effectiveSettings?.senderEmails) && effectiveSettings.senderEmails.length > 0
      ? effectiveSettings.senderEmails
      : [];
    const { quotas, totalCombinedCapacity, totalSelectedSentToday } = await loadFreshInboxQuotas(senderEmails, todayUtc);
    const sentToday = await getCampaignSentTodayCount(id, run, todayUtc);
    const explicitDailyCap = extractCampaignDailyLimit({ settings: effectiveSettings }, freshCamp || undefined);
    const activeDailyLimit = explicitDailyCap ?? totalCombinedCapacity;

    const storedLeads = Array.isArray(freshCamp?.leads) ? freshCamp.leads : [];
    const history = !run && freshCamp
      ? await loadPersistedCampaignHistory(id, freshCamp.title || '', storedLeads)
      : null;

    const undelivered = await detectCampaignUndelivered(
      id,
      storedLeads,
      senderEmails,
      run,
      history?.sentEmailSet
    );

    const mergeBounceStatuses = (baseStatuses: Record<string, any>) => {
      const merged = { ...baseStatuses };
      for (const u of undelivered.undeliveredEmails) {
        const key = Object.keys(merged).find((k) => k.toLowerCase() === u.leadEmail.toLowerCase()) || u.leadEmail;
        merged[key] = {
          ...(merged[key] || {}),
          status: u.sourceFolder === 'smtp' ? 'failed' : 'bounced',
          sender: u.senderEmail || merged[key]?.sender,
          error: u.reason,
          bounceCategory: u.category,
          bounceFolder: u.sourceFolder
        };
      }
      return merged;
    };

    if (!run) {
      const lifetimeSent = history?.lifetimeSent || 0;
      const deliveredCount = Math.max(0, lifetimeSent - undelivered.bouncedCount);
      const totalAttempted = lifetimeSent + undelivered.smtpFailedCount;
      const deliveryRate = totalAttempted > 0 ? Math.round((deliveredCount / totalAttempted) * 100) : 0;

      return res.json({
        exists: lifetimeSent > 0 || undelivered.undeliveredEmails.length > 0,
        status: freshCamp?.status || 'Draft',
        total: storedLeads.length,
        sent: lifetimeSent,
        deliveredCount,
        deliveryRate,
        sentToday,
        activeDailyLimit,
        combinedInboxCapacity: totalCombinedCapacity,
        selectedSentToday: totalSelectedSentToday,
        todayDateUtc: todayUtc,
        inboxQuotas: quotas,
        failed: undelivered.smtpFailedCount,
        bouncedCount: undelivered.bouncedCount,
        spamBounceCount: undelivered.spamBounceCount,
        inboxBounceCount: undelivered.inboxBounceCount,
        undeliveredCount: undelivered.undeliveredEmails.length,
        undeliveredEmails: undelivered.undeliveredEmails,
        undeliveredByReason: undelivered.undeliveredByReason,
        pending: history?.pendingCount || 0,
        leadStatuses: mergeBounceStatuses(history?.leadStatuses || {}),
        logs: (history?.logs || []).slice(0, 100)
      });
    }

    const deliveredCount = Math.max(0, run.sent - undelivered.bouncedCount);
    const totalAttempted = run.sent + Math.max(run.failed, undelivered.smtpFailedCount);
    const deliveryRate = totalAttempted > 0 ? Math.round((deliveredCount / totalAttempted) * 100) : 0;

    res.json({
      exists: true,
      campaignId: run.campaignId,
      status: run.status,
      total: run.total,
      sent: run.sent,
      deliveredCount,
      deliveryRate,
      sentToday,
      activeDailyLimit,
      combinedInboxCapacity: totalCombinedCapacity,
      selectedSentToday: totalSelectedSentToday,
      todayDateUtc: todayUtc,
      inboxQuotas: quotas,
      failed: Math.max(run.failed, undelivered.smtpFailedCount),
      bouncedCount: undelivered.bouncedCount,
      spamBounceCount: undelivered.spamBounceCount,
      inboxBounceCount: undelivered.inboxBounceCount,
      undeliveredCount: undelivered.undeliveredEmails.length,
      undeliveredEmails: undelivered.undeliveredEmails,
      undeliveredByReason: undelivered.undeliveredByReason,
      pending: run.pending,
      startedAt: run.startedAt,
      updatedAt: run.updatedAt,
      leadStatuses: mergeBounceStatuses(run.leadStatuses),
      logs: run.logs.slice(0, 100)
    });
  });

  // Scan all sender mailboxes' Inbox & Spam/Junk folders for asynchronous bounces / NDRs for this campaign
  app.post('/api/campaigns/:id/scan-bounces', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const freshCamp = await loadFreshCampaignRecord(id);
      const run = campaignRuns.get(id);
      if (!freshCamp && !run) {
        return res.status(404).json({ success: false, error: 'Campaign not found' });
      }

      // Sync latest Inbox & Spam/Junk messages from Stalwart IMAP (non-fatal if offline in preview)
      let syncWarning: string | undefined;
      try {
        await syncAllInboxes(true);
      } catch (syncErr: any) {
        syncWarning = syncErr?.message;
      }

      const storedLeads = Array.isArray(freshCamp?.leads) ? freshCamp.leads : (run?.queue || []);
      const effectiveSettings = { ...(run?.settings || {}), ...(freshCamp?.settings || {}) };
      const senderEmails: string[] = Array.isArray(effectiveSettings?.senderEmails) ? effectiveSettings.senderEmails : [];
      const history = !run && freshCamp
        ? await loadPersistedCampaignHistory(id, freshCamp.title || '', storedLeads)
        : null;

      const undelivered = await detectCampaignUndelivered(
        id,
        storedLeads,
        senderEmails,
        run,
        history?.sentEmailSet
      );

      res.json({
        success: true,
        campaignId: id,
        undeliveredCount: undelivered.undeliveredEmails.length,
        bouncedCount: undelivered.bouncedCount,
        spamBounceCount: undelivered.spamBounceCount,
        inboxBounceCount: undelivered.inboxBounceCount,
        smtpFailedCount: undelivered.smtpFailedCount,
        undeliveredEmails: undelivered.undeliveredEmails,
        undeliveredByReason: undelivered.undeliveredByReason,
        syncWarning
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Bounce scan failed' });
    }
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

      const primaryCreds = await resolveInboxCredentials(requestedSenders[0] || 'edward@myclass.website');
      const diagnosticSmtpHost = primaryCreds.host || STALWART_HOST;
      const diagnosticSmtpPort = Number(primaryCreds.port) || 587;
      const diagnosticSmtpSecure = primaryCreds.securityMode === 'SSL/TLS';

      const [smtpPortProbe, imapPortProbe] = await Promise.all([
        probePort(diagnosticSmtpHost, diagnosticSmtpPort),
        probePort(primaryCreds.imapHost || STALWART_HOST, Number(primaryCreds.imapPort) || STALWART_IMAP_PORT)
      ]);

      const senderChecks = [];
      const isTransientThrottleError = (msg: string) =>
        /connection closed unexpectedly|econnreset|etimedout|epipe|too many connections|421\b/i.test(msg);

      for (let idx = 0; idx < requestedSenders.length; idx++) {
        const email = requestedSenders[idx];
        const creds = await resolveInboxCredentials(email);
        if (!creds.pass) {
          senderChecks.push({
            email,
            hasPassword: false,
            smtpAuthOk: false,
            error: `Missing mailbox password for ${email}. Enter and save the password in Sending Inboxes.`
          });
          continue;
        }

        // Pace consecutive TLS handshakes so Stalwart's per-IP connection burst throttle isn't tripped
        if (idx > 0) {
          await new Promise((r) => setTimeout(r, 450));
        }

        const checkHost = creds.host || diagnosticSmtpHost;
        const checkPort = Number(creds.port) || diagnosticSmtpPort;
        const checkSecure = creds.securityMode === 'SSL/TLS';

        let verifiedOk = false;
        let lastErrMsg = '';

        for (let attempt = 1; attempt <= 3; attempt++) {
          const transporter = nodemailer.createTransport({
            host: checkHost,
            port: checkPort,
            secure: checkSecure,
            requireTLS: !checkSecure,
            connectionTimeout: 8000,
            greetingTimeout: 8000,
            auth: { user: creds.userName || creds.email, pass: creds.pass },
            tls: { rejectUnauthorized: false, servername: checkHost }
          });
          try {
            await transporter.verify();
            verifiedOk = true;
            break;
          } catch (err: any) {
            lastErrMsg = err?.message || 'SMTP authentication failed';
            // Retry ONLY transient TCP/rate-limit drops (never retry 535 auth failures)
            if (attempt < 3 && isTransientThrottleError(lastErrMsg)) {
              await new Promise((r) => setTimeout(r, attempt * 2000));
              continue;
            }
            break;
          } finally {
            try {
              transporter.close();
            } catch {
              // ignore close errors
            }
          }
        }

        if (verifiedOk) {
          senderChecks.push({
            email,
            hasPassword: true,
            smtpAuthOk: true,
            detail: `Authenticated via ${checkHost}:${checkPort} (${checkSecure ? 'SSL/TLS' : 'STARTTLS'})`
          });
        } else {
          const friendlyError = isTransientThrottleError(lastErrMsg)
            ? `${lastErrMsg} (Stalwart per-IP connection rate limit hit during rapid check — credentials are likely fine; retry or raise Stalwart server.throttle / whitelist your Docker IP)`
            : lastErrMsg;
          senderChecks.push({
            email,
            hasPassword: true,
            smtpAuthOk: false,
            error: friendlyError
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
        issues.push(`SMTP port ${diagnosticSmtpPort} on ${diagnosticSmtpHost} is unreachable: ${smtpPortProbe.error}`);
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
          host: diagnosticSmtpHost,
          ip: mailServerIp,
          ptrRecords,
          ptrMatchesHost,
          blacklists,
          smtpPort: diagnosticSmtpPort,
          secure: diagnosticSmtpSecure,
          securityMode: diagnosticSmtpSecure ? 'SSL/TLS' : 'STARTTLS',
          overriddenFrom465: smtpPortOverriddenFrom465,
          smtpPortProbe,
          imapPort: Number(primaryCreds.imapPort) || STALWART_IMAP_PORT,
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

  app.get('/api/warmup/overview', requireApiKey, async (_req, res) => {
    try {
      const [rawInboxes, rules, templates, peers, logs, pipelineSettings, rawBatches] = await Promise.all([
        ensureWarmupConfigsForInboxes(),
        getWarmupRules(),
        getWarmupTemplates(),
        getWarmupPeers(false),
        getWarmupLogs(150),
        getWarmupPipelineSettings(),
        getWarmupBatchesRaw()
      ]);

      // Load Mailbox Folders so batches & mailboxes show exact folder names & campaign capacity
      let inboxFolders: Array<{ id: number; name: string; color: string; description: string; inboxCount: number; dailyCapacity: number; emails: string[] }> = [];
      if (dbConnected) {
        try {
          const { rows: fRows } = await pool.query('SELECT id, name, color, description FROM inbox_folders ORDER BY id ASC');
          const { rows: iRows } = await pool.query('SELECT email, daily_limit, folder_id FROM sending_inboxes ORDER BY id ASC');
          inboxFolders = fRows.map((f: any) => {
            const fid = Number(f.id);
            const members = iRows.filter((i: any) => Number(i.folder_id) === fid);
            return {
              id: fid,
              name: String(f.name),
              color: String(f.color || 'blue'),
              description: String(f.description || ''),
              inboxCount: members.length,
              dailyCapacity: members.reduce((s: number, m: any) => s + Math.max(0, Number(m.daily_limit) || 0), 0),
              emails: members.map((m: any) => String(m.email))
            };
          });
        } catch {
          // non-fatal
        }
      } else {
        inboxFolders = memoryInboxFolders.map((f) => {
          const members = memoryInboxes.filter((i) => Number(i.folder_id) === f.id);
          return {
            id: f.id,
            name: f.name,
            color: f.color || 'blue',
            description: f.description || '',
            inboxCount: members.length,
            dailyCapacity: members.reduce((s, m) => s + Math.max(0, Number(m.daily_limit) || 0), 0),
            emails: members.map((m) => String(m.email))
          };
        });
      }

      const folderNameMap = new Map<number, string>(inboxFolders.map((f) => [f.id, f.name]));
      const batchMap = new Map<number, any>(rawBatches.map((b) => [Number(b.id), b]));

      const inboxes = rawInboxes.map((cfg) => {
        const readiness = computeWarmupReadiness(cfg, pipelineSettings);
        const bid = cfg.batch_id != null ? Number(cfg.batch_id) : null;
        const batchObj = bid != null ? batchMap.get(bid) : null;
        const fid = cfg.folder_id != null ? Number(cfg.folder_id) : null;
        return {
          ...cfg,
          batch_id: bid,
          batch_number: batchObj ? Number(batchObj.batch_number) : null,
          batch_name: batchObj ? String(batchObj.name) : null,
          folder_id: fid,
          folder_name: fid != null ? (folderNameMap.get(fid) || null) : null,
          readiness_status: readiness.readiness_status,
          placement_score: readiness.placement_score,
          total_checked: readiness.total_checked,
          gmail_checked: readiness.gmail_checked,
          gmail_inbox_pct: readiness.gmail_inbox_pct,
          gmail_primary_pct: readiness.gmail_primary_pct,
          gmail_spam_pct: readiness.gmail_spam_pct,
          ready_checklist: readiness.ready_checklist
        };
      });

      const batches = rawBatches.map((b) => {
        const bid = Number(b.id);
        const members = inboxes.filter((i) => i.batch_id === bid);
        const readyMembers = members.filter((i) => i.readiness_status === 'ready');
        const warmingMembers = members.filter((i) => i.readiness_status === 'warming_up');
        const spamAlertMembers = members.filter((i) => i.readiness_status === 'needs_recovery');
        const gInboxSum = members.reduce((s, i) => s + (Number(i.gmail_inbox_landed) || 0), 0);
        const gPromoSum = members.reduce((s, i) => s + (Number(i.gmail_promotions_landed) || 0), 0);
        const gSpamSum = members.reduce((s, i) => s + (Number(i.gmail_spam_landed) || 0), 0);
        const gTotal = gInboxSum + gPromoSum + gSpamSum;
        const allInboxSum = members.reduce((s, i) => s + (Number(i.inbox_landed) || 0), 0);
        const allPromoSum = members.reduce((s, i) => s + (Number(i.promotions_landed) || 0), 0);
        const allSpamSum = members.reduce((s, i) => s + (Number(i.spam_landed) || 0), 0);
        const allTotal = allInboxSum + allPromoSum + allSpamSum;
        const effectiveChecked = gTotal > 0 ? gTotal : allTotal;
        const gmailPrimaryPct = gTotal > 0 ? Math.round((gInboxSum / gTotal) * 100) : (allTotal > 0 ? Math.round((allInboxSum / allTotal) * 100) : null);
        const gmailSpamPct = gTotal > 0 ? Math.round((gSpamSum / gTotal) * 100) : (allTotal > 0 ? Math.round((allSpamSum / allTotal) * 100) : null);
        const avgWarmupDay = members.length > 0 ? Math.round((members.reduce((s, i) => s + (Number(i.warmup_day) || 1), 0) / members.length) * 10) / 10 : 0;
        const dailyCapacity = members.reduce((s, i) => s + (Number(i.send_daily_limit) || 30), 0);
        const expectedFolderName = String(b.target_folder_name || `${pipelineSettings.folder_name_prefix} ${b.batch_number}`);
        const targetFolderId = b.target_folder_id != null ? Number(b.target_folder_id) : null;

        return {
          id: bid,
          batch_number: Number(b.batch_number),
          name: String(b.name),
          status: String(b.status || 'queued'),
          source_folder_id: b.source_folder_id != null ? Number(b.source_folder_id) : null,
          target_folder_id: targetFolderId,
          target_folder_name: expectedFolderName,
          keep_warm_daily_target: Number(b.keep_warm_daily_target ?? pipelineSettings.keep_warm_daily_target),
          started_at: b.started_at || null,
          graduated_at: b.graduated_at || null,
          created_at: b.created_at || null,
          totalCount: members.length,
          readyCount: readyMembers.length,
          warmingCount: warmingMembers.length,
          spamAlertCount: spamAlertMembers.length,
          enabledCount: members.filter((m) => m.enabled).length,
          sentToday: members.reduce((s, i) => s + (Number(i.sent_today) || 0), 0),
          gmailChecked: effectiveChecked,
          gmailPrimaryPct,
          gmailSpamPct,
          avgWarmupDay,
          dailyCapacity,
          emails: members.map((m) => m.email),
          readyEmails: readyMembers.map((m) => m.email)
        };
      });

      let pendingDispatchesCount = 0;
      let providerStats = { gmailTotal: 0, gmailInbox: 0, gmailSpam: 0, outlookTotal: 0, outlookInbox: 0, overallTotal: 0, overallInbox: 0 };
      let recentPlacementTests: any[] = [];

      if (dbConnected) {
        try {
          const { rows: pendRows } = await pool.query(`SELECT COUNT(*)::int AS cnt FROM warmup_dispatches WHERE status = 'pending'`);
          pendingDispatchesCount = Number(pendRows[0]?.cnt) || 0;

          const { rows: pRows } = await pool.query(`
            SELECT LOWER(COALESCE(provider, '')) AS provider, placement, COUNT(*)::int AS cnt
            FROM warmup_dispatches
            WHERE status = 'completed' AND placement IN ('primary', 'promotions', 'spam')
              AND created_at >= NOW() - INTERVAL '14 days'
            GROUP BY LOWER(COALESCE(provider, '')), placement
          `);
          for (const r of pRows) {
            const cnt = Number(r.cnt) || 0;
            const isInbox = r.placement === 'primary' || r.placement === 'promotions';
            providerStats.overallTotal += cnt;
            if (isInbox) providerStats.overallInbox += cnt;
            if (r.provider.includes('gmail')) {
              providerStats.gmailTotal += cnt;
              if (isInbox) providerStats.gmailInbox += cnt;
              if (r.placement === 'spam') providerStats.gmailSpam += cnt;
            } else if (r.provider.includes('outlook') || r.provider.includes('microsoft')) {
              providerStats.outlookTotal += cnt;
              if (isInbox) providerStats.outlookInbox += cnt;
            }
          }

          const { rows: tRows } = await pool.query(`SELECT * FROM warmup_placement_tests ORDER BY created_at DESC LIMIT 8`);
          recentPlacementTests = tRows;
        } catch {
          // non-fatal
        }
      } else {
        pendingDispatchesCount = memoryWarmupDispatches.filter((d) => d.status === 'pending').length;
        for (const d of memoryWarmupDispatches) {
          if (d.status !== 'completed' || !['primary', 'promotions', 'spam'].includes(d.placement)) continue;
          const isInbox = d.placement === 'primary' || d.placement === 'promotions';
          providerStats.overallTotal++;
          if (isInbox) providerStats.overallInbox++;
          const prov = String(d.provider || '').toLowerCase();
          if (prov.includes('gmail')) {
            providerStats.gmailTotal++;
            if (isInbox) providerStats.gmailInbox++;
            if (d.placement === 'spam') providerStats.gmailSpam++;
          } else if (prov.includes('outlook')) {
            providerStats.outlookTotal++;
            if (isInbox) providerStats.outlookInbox++;
          }
        }
        recentPlacementTests = memoryPlacementTests.slice(0, 8);
      }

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
      const readyInboxesCount = inboxes.filter((i) => i.readiness_status === 'ready').length;
      const readyDailyCapacity = inboxes.filter((i) => i.readiness_status === 'ready').reduce((s, i) => s + (Number(i.send_daily_limit) || 30), 0);
      const spamAlertCount = inboxes.filter((i) => i.readiness_status === 'needs_recovery').length;
      const unbatchedCount = inboxes.filter((i) => i.batch_id == null).length;
      const totalSentToday = inboxes.reduce((sum, i) => sum + (Number(i.sent_today) || 0), 0);
      const totalRepliedToday = inboxes.reduce((sum, i) => sum + (Number(i.replied_today) || 0), 0);
      const totalRescued = inboxes.reduce((sum, i) => sum + (Number(i.rescued_from_spam) || 0), 0);
      const enabledRules = rules.filter((r) => r.enabled).length;

      const enabledPeers = peers.filter((p) => p.enabled !== false);
      const credentialedSeeds = enabledPeers.filter((p) => p.has_password).length;
      const gmailSeeds = enabledPeers.filter((p) => String(p.provider || '').toLowerCase().includes('gmail')).length;
      const outlookSeeds = enabledPeers.filter((p) => String(p.provider || '').toLowerCase().includes('outlook')).length;
      const yahooSeeds = enabledPeers.filter((p) => String(p.provider || '').toLowerCase().includes('yahoo')).length;

      res.json({
        success: true,
        summary: {
          activeInboxes,
          totalInboxes: inboxes.length,
          readyInboxesCount,
          readyDailyCapacity,
          spamAlertCount,
          unbatchedCount,
          totalSentToday,
          totalDailyTarget,
          totalRepliedToday,
          totalRescued,
          enabledRules,
          totalRules: rules.length,
          smtpHost: STALWART_HOST,
          smtpPort: STALWART_SMTP_PORT,
          imapPort: STALWART_IMAP_PORT,
          stealthMode: true,
          connectedSeeds: enabledPeers.length,
          credentialedSeeds,
          gmailSeeds,
          outlookSeeds,
          yahooSeeds,
          pendingDispatches: pendingDispatchesCount,
          overallInboxRatePct: providerStats.overallTotal > 0 ? Math.round((providerStats.overallInbox / providerStats.overallTotal) * 100) : null,
          gmailInboxRatePct: providerStats.gmailTotal > 0 ? Math.round((providerStats.gmailInbox / providerStats.gmailTotal) * 100) : null,
          gmailSpamRatePct: providerStats.gmailTotal > 0 ? Math.round((providerStats.gmailSpam / providerStats.gmailTotal) * 100) : null,
          outlookInboxRatePct: providerStats.outlookTotal > 0 ? Math.round((providerStats.outlookInbox / providerStats.outlookTotal) * 100) : null
        },
        scheduler: {
          running: warmupSchedulerState.running,
          intervalMinutes: warmupSchedulerState.intervalMinutes,
          lastRunAt: warmupSchedulerState.lastRunAt,
          nextRunAt: warmupSchedulerState.nextRunAt
        },
        pipelineSettings,
        batches,
        inboxFolders,
        inboxes,
        rules,
        templates,
        peers,
        logs,
        placementTests: recentPlacementTests,
        dailySeries: days
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Editable Warmup Batch Pipeline Settings (7-day default, batch size 50, Gmail proof rules)
  app.put('/api/warmup/pipeline-settings', requireApiKey, async (req, res) => {
    try {
      const b = req.body || {};
      const current = await getWarmupPipelineSettings();
      const next: WarmupPipelineSettings = {
        batch_size: b.batch_size !== undefined ? Math.max(1, Math.min(500, Math.round(Number(b.batch_size) || 50))) : current.batch_size,
        min_warmup_days: b.min_warmup_days !== undefined ? Math.max(1, Math.min(60, Math.round(Number(b.min_warmup_days) || 7))) : current.min_warmup_days,
        min_gmail_inbox_pct: b.min_gmail_inbox_pct !== undefined ? Math.max(50, Math.min(100, Math.round(Number(b.min_gmail_inbox_pct) || 90))) : current.min_gmail_inbox_pct,
        max_gmail_spam_pct: b.max_gmail_spam_pct !== undefined ? Math.max(0, Math.min(50, Math.round(Number(b.max_gmail_spam_pct)))) : current.max_gmail_spam_pct,
        min_gmail_checks: b.min_gmail_checks !== undefined ? Math.max(1, Math.min(100, Math.round(Number(b.min_gmail_checks) || 5))) : current.min_gmail_checks,
        min_batch_pass_pct: b.min_batch_pass_pct !== undefined ? Math.max(50, Math.min(100, Math.round(Number(b.min_batch_pass_pct) || 90))) : current.min_batch_pass_pct,
        auto_advance_next_batch: b.auto_advance_next_batch !== undefined ? Boolean(b.auto_advance_next_batch) : current.auto_advance_next_batch,
        keep_warm_daily_target: b.keep_warm_daily_target !== undefined ? Math.max(0, Math.min(30, Math.round(Number(b.keep_warm_daily_target)))) : current.keep_warm_daily_target,
        folder_name_prefix: typeof b.folder_name_prefix === 'string' && b.folder_name_prefix.trim()
          ? b.folder_name_prefix.trim().slice(0, 60)
          : current.folder_name_prefix
      };

      if (dbConnected) {
        await pool.query(
          `INSERT INTO warmup_pipeline_settings (id, batch_size, min_warmup_days, min_gmail_inbox_pct, max_gmail_spam_pct, min_gmail_checks, min_batch_pass_pct, auto_advance_next_batch, keep_warm_daily_target, folder_name_prefix, updated_at)
           VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP)
           ON CONFLICT (id) DO UPDATE SET
             batch_size = EXCLUDED.batch_size,
             min_warmup_days = EXCLUDED.min_warmup_days,
             min_gmail_inbox_pct = EXCLUDED.min_gmail_inbox_pct,
             max_gmail_spam_pct = EXCLUDED.max_gmail_spam_pct,
             min_gmail_checks = EXCLUDED.min_gmail_checks,
             min_batch_pass_pct = EXCLUDED.min_batch_pass_pct,
             auto_advance_next_batch = EXCLUDED.auto_advance_next_batch,
             keep_warm_daily_target = EXCLUDED.keep_warm_daily_target,
             folder_name_prefix = EXCLUDED.folder_name_prefix,
             updated_at = CURRENT_TIMESTAMP`,
          [
            next.batch_size,
            next.min_warmup_days,
            next.min_gmail_inbox_pct,
            next.max_gmail_spam_pct,
            next.min_gmail_checks,
            next.min_batch_pass_pct,
            next.auto_advance_next_batch,
            next.keep_warm_daily_target,
            next.folder_name_prefix
          ]
        );
      } else {
        Object.assign(memoryPipelineSettings, next, { updated_at: new Date().toISOString() });
      }

      res.json({ success: true, pipelineSettings: next, settings: next, message: 'Warmup pipeline settings saved.' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to save pipeline settings' });
    }
  });

  // Auto-Create Ordered Batches of 50 (activates Batch 1, queues Batches 2, 3, ...)
  app.post('/api/warmup/batches/auto-create', requireApiKey, async (req, res) => {
    try {
      const settings = await getWarmupPipelineSettings();
      const requestedSize = Math.max(1, Math.min(500, Math.round(Number(req.body?.batchSize) || settings.batch_size || 50)));
      const sourceFolderId = req.body?.sourceFolderId != null && req.body.sourceFolderId !== '' ? Number(req.body.sourceFolderId) : null;
      const includeAlreadyBatched = Boolean(req.body?.regroupAll);

      const configs = await ensureWarmupConfigsForInboxes();
      let existingBatches = await getWarmupBatchesRaw();

      if (includeAlreadyBatched) {
        const removableIds = existingBatches
          .filter((b) => String(b.status) !== 'ready' && String(b.status) !== 'graduated')
          .map((b) => Number(b.id));
        if (removableIds.length > 0) {
          if (dbConnected) {
            await pool.query(`UPDATE warmup_configs SET batch_id = NULL WHERE batch_id = ANY($1::int[])`, [removableIds]);
            await pool.query(`DELETE FROM warmup_batches WHERE id = ANY($1::int[])`, [removableIds]);
          } else {
            const remSet = new Set(removableIds);
            memoryWarmupConfigs.forEach((c) => {
              if (c.batch_id != null && remSet.has(Number(c.batch_id))) c.batch_id = null;
            });
            for (let idx = memoryWarmupBatches.length - 1; idx >= 0; idx--) {
              if (remSet.has(Number(memoryWarmupBatches[idx].id))) memoryWarmupBatches.splice(idx, 1);
            }
          }
          existingBatches = await getWarmupBatchesRaw();
        }
      }

      const hasActiveWarming = existingBatches.some((b) => String(b.status) === 'warming');

      let candidates = configs.filter((c) => {
        if (!includeAlreadyBatched && c.batch_id != null) return false;
        if (c.graduated_at) return false;
        if (sourceFolderId != null && Number.isFinite(sourceFolderId)) {
          return Number(c.folder_id) === sourceFolderId;
        }
        return true;
      });

      if (candidates.length === 0) {
        return res.status(400).json({
          success: false,
          error: sourceFolderId != null
            ? 'No unbatched mailboxes found in the selected folder.'
            : 'All available mailboxes are already assigned to warmup batches.'
        });
      }

      let nextBatchNum = existingBatches.length > 0
        ? Math.max(...existingBatches.map((b) => Number(b.batch_number) || 0)) + 1
        : 1;

      const createdBatches: any[] = [];
      let activatedFirst = hasActiveWarming;

      for (let i = 0; i < candidates.length; i += requestedSize) {
        const chunk = candidates.slice(i, i + requestedSize);
        const batchNumber = nextBatchNum++;
        const batchName = `Batch ${batchNumber}`;
        const targetFolderName = `${settings.folder_name_prefix} ${batchNumber}`;
        const shouldStartNow = !activatedFirst;
        if (shouldStartNow) activatedFirst = true;
        const status = shouldStartNow ? 'warming' : 'queued';
        const emailsLower = chunk.map((c) => String(c.email).toLowerCase());
        const nowIso = new Date().toISOString();

        let newBatchId = 0;
        if (dbConnected) {
          const { rows } = await pool.query(
            `INSERT INTO warmup_batches (batch_number, name, status, source_folder_id, target_folder_name, keep_warm_daily_target, started_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING *`,
            [batchNumber, batchName, status, sourceFolderId, targetFolderName, settings.keep_warm_daily_target, shouldStartNow ? nowIso : null]
          );
          newBatchId = Number(rows[0].id);
          await pool.query(
            `UPDATE warmup_configs
             SET batch_id = $1,
                 enabled = $2,
                 status = $3,
                 updated_at = CURRENT_TIMESTAMP
             WHERE LOWER(email) = ANY($4::text[])`,
            [newBatchId, shouldStartNow, shouldStartNow ? 'ramping' : 'paused', emailsLower]
          );
          await pool.query(
            `UPDATE sending_inboxes SET warmup_active = $1 WHERE LOWER(email) = ANY($2::text[])`,
            [shouldStartNow, emailsLower]
          );
          createdBatches.push({ ...rows[0], count: emailsLower.length });
        } else {
          newBatchId = memoryWarmupBatches.length ? Math.max(...memoryWarmupBatches.map((b) => Number(b.id) || 0)) + 1 : 1;
          const batchRec = {
            id: newBatchId,
            batch_number: batchNumber,
            name: batchName,
            status,
            source_folder_id: sourceFolderId,
            target_folder_id: null,
            target_folder_name: targetFolderName,
            keep_warm_daily_target: settings.keep_warm_daily_target,
            started_at: shouldStartNow ? nowIso : null,
            graduated_at: null,
            created_at: nowIso
          };
          memoryWarmupBatches.push(batchRec);
          const emailSet = new Set(emailsLower);
          memoryWarmupConfigs.forEach((c) => {
            if (emailSet.has(String(c.email || '').toLowerCase())) {
              c.batch_id = newBatchId;
              c.enabled = shouldStartNow;
              c.status = shouldStartNow ? 'ramping' : 'paused';
            }
          });
          memoryInboxes.forEach((ib) => {
            if (emailSet.has(String(ib.email || '').toLowerCase())) {
              ib.warmup_active = shouldStartNow;
            }
          });
          createdBatches.push({ ...batchRec, count: emailsLower.length });
        }
      }

      res.json({
        success: true,
        createdCount: createdBatches.length,
        totalMailboxesGrouped: candidates.length,
        batches: createdBatches,
        message: `Created ${createdBatches.length} warmup batch${createdBatches.length === 1 ? '' : 'es'} (${candidates.length} mailboxes in groups of ${requestedSize}).`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to create warmup batches' });
    }
  });

  // Batch Lifecycle Actions: start | pause | graduate | verify_gmail | delete
  app.post('/api/warmup/batches/:id/action', requireApiKey, async (req, res) => {
    try {
      const batchId = Number(req.params.id);
      const action = String(req.body?.action || '').trim().toLowerCase();
      if (!Number.isFinite(batchId) || batchId <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid batch ID.' });
      }
      const batches = await getWarmupBatchesRaw();
      const batch = batches.find((b) => Number(b.id) === batchId);
      if (!batch) {
        return res.status(404).json({ success: false, error: 'Warmup batch not found.' });
      }

      const configs = await ensureWarmupConfigsForInboxes();
      const members = configs.filter((c) => Number(c.batch_id) === batchId);
      const emailsLower = members.map((m) => String(m.email).toLowerCase());
      const nowIso = new Date().toISOString();

      if (action === 'start') {
        if (dbConnected) {
          await pool.query(`UPDATE warmup_batches SET status = 'warming', started_at = COALESCE(started_at, CURRENT_TIMESTAMP) WHERE id = $1`, [batchId]);
          if (emailsLower.length > 0) {
            await pool.query(`UPDATE warmup_configs SET enabled = TRUE, status = 'ramping', updated_at = CURRENT_TIMESTAMP WHERE LOWER(email) = ANY($1::text[])`, [emailsLower]);
            await pool.query(`UPDATE sending_inboxes SET warmup_active = TRUE WHERE LOWER(email) = ANY($1::text[])`, [emailsLower]);
          }
        } else {
          const memBatch = memoryWarmupBatches.find((b) => Number(b.id) === batchId);
          if (memBatch) {
            memBatch.status = 'warming';
            memBatch.started_at = memBatch.started_at || nowIso;
          }
          const eSet = new Set(emailsLower);
          memoryWarmupConfigs.forEach((c) => {
            if (eSet.has(String(c.email || '').toLowerCase())) { c.enabled = true; c.status = 'ramping'; }
          });
          memoryInboxes.forEach((ib) => {
            if (eSet.has(String(ib.email || '').toLowerCase())) ib.warmup_active = true;
          });
        }
        return res.json({ success: true, message: `${batch.name} is now active and warming (${emailsLower.length} mailboxes).` });
      }

      if (action === 'pause') {
        if (dbConnected) {
          await pool.query(`UPDATE warmup_batches SET status = 'paused' WHERE id = $1`, [batchId]);
          if (emailsLower.length > 0) {
            await pool.query(`UPDATE warmup_configs SET enabled = FALSE, status = 'paused', updated_at = CURRENT_TIMESTAMP WHERE LOWER(email) = ANY($1::text[])`, [emailsLower]);
            await pool.query(`UPDATE sending_inboxes SET warmup_active = FALSE WHERE LOWER(email) = ANY($1::text[])`, [emailsLower]);
          }
        } else {
          const memBatch = memoryWarmupBatches.find((b) => Number(b.id) === batchId);
          if (memBatch) memBatch.status = 'paused';
          const eSet = new Set(emailsLower);
          memoryWarmupConfigs.forEach((c) => {
            if (eSet.has(String(c.email || '').toLowerCase())) { c.enabled = false; c.status = 'paused'; }
          });
          memoryInboxes.forEach((ib) => {
            if (eSet.has(String(ib.email || '').toLowerCase())) ib.warmup_active = false;
          });
        }
        return res.json({ success: true, message: `Paused ${batch.name}.` });
      }

      if (action === 'graduate') {
        const includeWarming = Boolean(req.body?.includeWarming);
        const gradRes = await evaluateAndAdvanceWarmupBatches({
          batchId,
          forceGraduate: true,
          includeWarming
        });
        if (gradRes.graduatedMailboxes === 0) {
          return res.status(400).json({
            success: false,
            error: 'No Gmail-verified mailboxes in this batch have passed the graduation rules yet. Run a Gmail check or use "Graduate Clean Mailboxes" to move non-spam mailboxes early.'
          });
        }
        return res.json({
          success: true,
          ...gradRes,
          message:
            `Graduated ${gradRes.graduatedMailboxes} mailbox(es) from ${batch.name} into "${batch.target_folder_name || `Warmed Batch ${batch.batch_number}`}"` +
            (gradRes.heldForSpam > 0 ? ` (${gradRes.heldForSpam} held for spam rescue)` : '') +
            (gradRes.activatedNextBatch ? ` and automatically started ${gradRes.activatedNextBatch.name}!` : '.')
        });
      }

      if (action === 'verify_gmail') {
        const allPeers = (await getWarmupPeers(true)).filter((p) => p.enabled !== false && Boolean(p.pass_encrypted));
        const gmailPeers = allPeers.filter((p) => String(p.provider || '').toLowerCase().includes('gmail'));
        if (gmailPeers.length === 0) {
          return res.status(400).json({
            success: false,
            error: 'Connect at least 1 Gmail Seed account (with an App Password) in the Gmail Seed Pool tab first so we can verify live Gmail Primary vs. Spam placement.'
          });
        }
        const templates = (await getWarmupTemplates()).filter((t) => t.is_active !== false);
        const maxVerify = Math.max(1, Math.min(15, Number(req.body?.maxMailboxes) || 10));
        const sample = members.slice(0, maxVerify);
        let sent = 0;
        let failed = 0;

        for (let i = 0; i < sample.length; i++) {
          const cfg = sample[i];
          const seed = gmailPeers[i % gmailPeers.length];
          const tpl = templates[i % templates.length] || DEFAULT_WARMUP_TEMPLATES[0];
          try {
            const sentRes = await sendWarmupSmtpEmail({
              fromEmail: cfg.email,
              toEmail: seed.email,
              subject: parseSpintax(tpl.subject_template),
              bodyText: parseSpintax(tpl.body_template)
            });
            sent++;
            const dueIso = new Date(Date.now() + 2 * 60_000).toISOString();
            if (dbConnected) {
              await pool.query(
                `INSERT INTO warmup_dispatches (message_id, from_email, to_email, provider, subject, reply_template, should_reply, due_at, status)
                 VALUES ($1, $2, $3, 'Gmail', $4, $5, FALSE, $6, 'pending')`,
                [sentRes.messageId, cfg.email, seed.email, sentRes.subject, tpl.reply_template, dueIso]
              );
            } else {
              memoryWarmupDispatches.unshift({
                id: memoryWarmupDispatches.length + 1,
                message_id: sentRes.messageId,
                from_email: cfg.email,
                to_email: seed.email,
                provider: 'Gmail',
                subject: sentRes.subject,
                reply_template: tpl.reply_template,
                should_reply: false,
                due_at: dueIso,
                status: 'pending',
                created_at: nowIso
              });
            }
          } catch {
            failed++;
          }
        }

        return res.json({
          success: sent > 0,
          sent,
          failed,
          gmailSeedsUsed: gmailPeers.length,
          message:
            sent > 0
              ? `Sent ${sent} live Gmail placement probe(s) from ${batch.name} to ${gmailPeers.length} Gmail seed(s). IMAP Primary vs. Spam verification will complete in ~2 minutes.`
              : `Could not send Gmail verification probes (${failed} SMTP error(s)). Check mailbox SMTP credentials in Mail Accounts.`
        });
      }

      if (action === 'delete') {
        if (dbConnected) {
          await pool.query('UPDATE warmup_configs SET batch_id = NULL WHERE batch_id = $1', [batchId]);
          await pool.query('DELETE FROM warmup_batches WHERE id = $1', [batchId]);
        } else {
          memoryWarmupConfigs.forEach((c) => {
            if (Number(c.batch_id) === batchId) c.batch_id = null;
          });
          const idx = memoryWarmupBatches.findIndex((b) => Number(b.id) === batchId);
          if (idx >= 0) memoryWarmupBatches.splice(idx, 1);
        }
        return res.json({ success: true, message: `Removed ${batch.name} grouping (all ${emailsLower.length} mailboxes were kept safely).` });
      }

      return res.status(400).json({ success: false, error: `Unknown batch action "${action}".` });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Batch action failed' });
    }
  });

  app.put('/api/warmup/inboxes/:email', requireApiKey, async (req, res) => {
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
      const warmupTag = typeof body.warmup_tag === 'string' ? body.warmup_tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20) || 'STEALTH' : undefined;
      const resetFailures = body.reset_failures === true;
      const clearAutoShield = body.clear_auto_shield === true;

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
            auto_shield_paused = $20,
            readiness_status = CASE WHEN $20 = FALSE AND readiness_status = 'needs_recovery' THEN 'warming_up' ELSE readiness_status END,
            updated_at = CURRENT_TIMESTAMP
           WHERE LOWER(email) = LOWER($21)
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
            clearAutoShield ? false : Boolean(cur.auto_shield_paused),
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
      if (clearAutoShield) {
        cfg.auto_shield_paused = false;
        if (cfg.readiness_status === 'needs_recovery') cfg.readiness_status = 'warming_up';
      }
      cfg.updated_at = new Date().toISOString();

      const memIb = memoryInboxes.find((i) => i.email.toLowerCase() === targetEmail);
      if (memIb && enabled !== undefined) memIb.warmup_active = enabled;

      res.json({ success: true, config: cfg });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/inboxes/bulk-toggle', requireApiKey, async (req, res) => {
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

  app.post('/api/warmup/run-batch', requireApiKey, async (req, res) => {
    try {
      const { inboxEmail, count, includeSpamRescue, includeAutoReply, immediateEngage } = req.body || {};
      const result = await executeWarmupBatch({
        inboxEmail,
        count,
        includeSpamRescue,
        includeAutoReply,
        immediateEngage
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/spam-rescue', requireApiKey, async (req, res) => {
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

  app.post('/api/warmup/scheduler', requireApiKey, (req, res) => {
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

  // Warmup Seed Pool CRUD, Bulk Import & SMTP/IMAP Verification
  app.get('/api/warmup/peers', requireApiKey, async (_req, res) => {
    try {
      const peers = await getWarmupPeers(false);
      res.json({ success: true, peers });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/peers', requireApiKey, async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ success: false, error: 'Enter a valid seed email address.' });
      }
      const preset = inferSeedProviderPreset(email, req.body?.provider);
      const label = String(req.body?.label || email.split('@')[0]).trim().slice(0, 120);
      const smtpHost = String(req.body?.smtpHost || req.body?.smtp_host || preset.smtpHost).trim();
      const imapHost = String(req.body?.imapHost || req.body?.imap_host || preset.imapHost).trim();
      if (!isSafeExternalMailHost(smtpHost) || !isSafeExternalMailHost(imapHost)) {
        return res.status(400).json({ success: false, error: 'Invalid or disallowed SMTP/IMAP hostname.' });
      }
      const smtpPort = Math.max(1, Math.min(65535, Number(req.body?.smtpPort || req.body?.smtp_port) || preset.smtpPort));
      const imapPort = Math.max(1, Math.min(65535, Number(req.body?.imapPort || req.body?.imap_port) || preset.imapPort));
      const securityMode = String(req.body?.securityMode || req.body?.security_mode || preset.securityMode).toUpperCase() === 'STARTTLS' ? 'STARTTLS' : 'SSL/TLS';
      const dailyReplyLimit = Math.max(1, Math.min(100, Number(req.body?.dailyReplyLimit || req.body?.daily_reply_limit) || 15));
      const rawPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      const passEncrypted = rawPassword ? encrypt(rawPassword) : null;
      const today = new Date().toISOString().slice(0, 10);

      if (dbConnected) {
        const { rows } = await pool.query(
          `INSERT INTO warmup_seed_peers (email, provider, label, enabled, smtp_host, smtp_port, security_mode, imap_host, imap_port, pass_encrypted, daily_reply_limit, last_reset_date)
           VALUES ($1, $2, $3, TRUE, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (email) DO UPDATE SET
             provider = EXCLUDED.provider,
             label = EXCLUDED.label,
             enabled = TRUE,
             smtp_host = EXCLUDED.smtp_host,
             smtp_port = EXCLUDED.smtp_port,
             security_mode = EXCLUDED.security_mode,
             imap_host = EXCLUDED.imap_host,
             imap_port = EXCLUDED.imap_port,
             pass_encrypted = COALESCE(EXCLUDED.pass_encrypted, warmup_seed_peers.pass_encrypted),
             daily_reply_limit = EXCLUDED.daily_reply_limit
           RETURNING *`,
          [email, preset.provider, label, smtpHost, smtpPort, securityMode, imapHost, imapPort, passEncrypted, dailyReplyLimit, today]
        );
        return res.json({ success: true, peer: sanitizeSeedPeer(rows[0]) });
      }

      const existing = memoryWarmupPeers.find((p) => p.email === email);
      if (existing) {
        existing.provider = preset.provider;
        existing.label = label;
        existing.enabled = true;
        existing.smtp_host = smtpHost;
        existing.smtp_port = smtpPort;
        existing.security_mode = securityMode;
        existing.imap_host = imapHost;
        existing.imap_port = imapPort;
        existing.daily_reply_limit = dailyReplyLimit;
        if (passEncrypted) existing.pass_encrypted = passEncrypted;
        return res.json({ success: true, peer: sanitizeSeedPeer(existing) });
      }
      const peer = {
        id: memoryWarmupPeers.length + 1,
        email,
        provider: preset.provider,
        label,
        enabled: true,
        smtp_host: smtpHost,
        smtp_port: smtpPort,
        security_mode: securityMode,
        imap_host: imapHost,
        imap_port: imapPort,
        pass_encrypted: passEncrypted,
        daily_reply_limit: dailyReplyLimit,
        replies_today: 0,
        last_reset_date: today,
        last_test_ok: null,
        last_test_message: null,
        created_at: new Date().toISOString()
      };
      memoryWarmupPeers.unshift(peer);
      res.json({ success: true, peer: sanitizeSeedPeer(peer) });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/peers/bulk', requireApiKey, async (req, res) => {
    try {
      const providerHint = String(req.body?.provider || '').trim();
      const dailyReplyLimit = Math.max(1, Math.min(100, Number(req.body?.dailyReplyLimit) || 15));
      const customSmtpHost = typeof req.body?.smtpHost === 'string' ? req.body.smtpHost.trim() : '';
      const customImapHost = typeof req.body?.imapHost === 'string' ? req.body.imapHost.trim() : '';
      const customSmtpPort = Number(req.body?.smtpPort) || 0;
      const customImapPort = Number(req.body?.imapPort) || 0;
      const customSecurityMode = typeof req.body?.securityMode === 'string' ? req.body.securityMode.trim().toUpperCase() : '';

      let items: Array<{ email: string; password?: string; label?: string; provider?: string }> = [];
      if (Array.isArray(req.body?.seeds)) {
        items = req.body.seeds;
      } else if (typeof req.body?.rawText === 'string') {
        const lines = req.body.rawText.split(/\r?\n/).map((l: string) => l.trim()).filter(Boolean);
        for (const line of lines) {
          if (/^email[\s,;|]/i.test(line)) continue; // skip CSV header
          // Support email,app_password or email:app_password or email;app_password or email\tapp_password
          const parts = line.includes(',')
            ? line.split(',')
            : line.includes(';')
              ? line.split(';')
              : line.includes('\t')
                ? line.split('\t')
                : line.includes(':')
                  ? [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1)]
                  : [line];
          const email = String(parts[0] || '').trim().toLowerCase();
          const password = parts[1] ? String(parts[1]).trim() : '';
          const label = parts[2] ? String(parts[2]).trim() : '';
          if (email) items.push({ email, password, label });
        }
      }

      if (items.length === 0) {
        return res.status(400).json({ success: false, error: 'Paste at least one seed account (format: email,app_password).' });
      }
      if (items.length > 200) {
        items = items.slice(0, 200);
      }

      const today = new Date().toISOString().slice(0, 10);
      let imported = 0;
      const errors: Array<{ email: string; error: string }> = [];
      const savedPeers: any[] = [];

      for (const item of items) {
        const email = String(item.email || '').trim().toLowerCase();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          errors.push({ email: email || '(blank)', error: 'Invalid email address' });
          continue;
        }
        const preset = inferSeedProviderPreset(email, item.provider || providerHint);
        const smtpHost = customSmtpHost || preset.smtpHost;
        const imapHost = customImapHost || preset.imapHost;
        if (!isSafeExternalMailHost(smtpHost) || !isSafeExternalMailHost(imapHost)) {
          errors.push({ email, error: 'Disallowed SMTP/IMAP hostname' });
          continue;
        }
        const smtpPort = customSmtpPort > 0 ? Math.min(65535, customSmtpPort) : preset.smtpPort;
        const imapPort = customImapPort > 0 ? Math.min(65535, customImapPort) : preset.imapPort;
        const securityMode = customSecurityMode === 'STARTTLS' ? 'STARTTLS' : customSecurityMode === 'SSL/TLS' ? 'SSL/TLS' : preset.securityMode;
        const label = String(item.label || email.split('@')[0]).trim().slice(0, 120);
        const rawPassword = String(item.password || '').trim();
        const passEncrypted = rawPassword ? encrypt(rawPassword) : null;

        if (dbConnected) {
          const { rows } = await pool.query(
            `INSERT INTO warmup_seed_peers (email, provider, label, enabled, smtp_host, smtp_port, security_mode, imap_host, imap_port, pass_encrypted, daily_reply_limit, last_reset_date)
             VALUES ($1, $2, $3, TRUE, $4, $5, $6, $7, $8, $9, $10, $11)
             ON CONFLICT (email) DO UPDATE SET
               provider = EXCLUDED.provider,
               label = EXCLUDED.label,
               enabled = TRUE,
               smtp_host = EXCLUDED.smtp_host,
               smtp_port = EXCLUDED.smtp_port,
               security_mode = EXCLUDED.security_mode,
               imap_host = EXCLUDED.imap_host,
               imap_port = EXCLUDED.imap_port,
               pass_encrypted = COALESCE(EXCLUDED.pass_encrypted, warmup_seed_peers.pass_encrypted),
               daily_reply_limit = EXCLUDED.daily_reply_limit
             RETURNING *`,
            [email, preset.provider, label, smtpHost, smtpPort, securityMode, imapHost, imapPort, passEncrypted, dailyReplyLimit, today]
          );
          savedPeers.push(sanitizeSeedPeer(rows[0]));
        } else {
          const existing = memoryWarmupPeers.find((p) => p.email === email);
          if (existing) {
            existing.provider = preset.provider;
            existing.label = label;
            existing.enabled = true;
            existing.smtp_host = smtpHost;
            existing.smtp_port = smtpPort;
            existing.security_mode = securityMode;
            existing.imap_host = imapHost;
            existing.imap_port = imapPort;
            existing.daily_reply_limit = dailyReplyLimit;
            if (passEncrypted) existing.pass_encrypted = passEncrypted;
            savedPeers.push(sanitizeSeedPeer(existing));
          } else {
            const peer = {
              id: memoryWarmupPeers.length + 1,
              email,
              provider: preset.provider,
              label,
              enabled: true,
              smtp_host: smtpHost,
              smtp_port: smtpPort,
              security_mode: securityMode,
              imap_host: imapHost,
              imap_port: imapPort,
              pass_encrypted: passEncrypted,
              daily_reply_limit: dailyReplyLimit,
              replies_today: 0,
              last_reset_date: today,
              last_test_ok: null,
              last_test_message: null,
              created_at: new Date().toISOString()
            };
            memoryWarmupPeers.unshift(peer);
            savedPeers.push(sanitizeSeedPeer(peer));
          }
        }
        imported++;
      }

      res.json({
        success: imported > 0,
        imported,
        errors,
        peers: savedPeers,
        message: `Imported ${imported} warmup seed account(s)${errors.length > 0 ? ` (${errors.length} skipped)` : ''}.`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/warmup/peers/:id', requireApiKey, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid seed ID.' });
      }
      const enabled = req.body?.enabled !== undefined ? Boolean(req.body.enabled) : undefined;
      const dailyReplyLimit = req.body?.dailyReplyLimit !== undefined
        ? Math.max(1, Math.min(100, Number(req.body.dailyReplyLimit)))
        : undefined;
      const rawPassword = typeof req.body?.password === 'string' && req.body.password.trim() ? req.body.password.trim() : null;
      const passEncrypted = rawPassword ? encrypt(rawPassword) : null;

      if (dbConnected) {
        const { rows: existing } = await pool.query('SELECT * FROM warmup_seed_peers WHERE id = $1', [id]);
        if (existing.length === 0) return res.status(404).json({ success: false, error: 'Seed not found.' });
        const cur = existing[0];
        const { rows } = await pool.query(
          `UPDATE warmup_seed_peers
           SET enabled = $1, daily_reply_limit = $2, pass_encrypted = COALESCE($3, pass_encrypted)
           WHERE id = $4 RETURNING *`,
          [enabled ?? cur.enabled, dailyReplyLimit ?? cur.daily_reply_limit ?? 15, passEncrypted, id]
        );
        return res.json({ success: true, peer: sanitizeSeedPeer(rows[0]) });
      }
      const peer = memoryWarmupPeers.find((p) => p.id === id);
      if (!peer) return res.status(404).json({ success: false, error: 'Seed not found.' });
      if (enabled !== undefined) peer.enabled = enabled;
      if (dailyReplyLimit !== undefined) peer.daily_reply_limit = dailyReplyLimit;
      if (passEncrypted) peer.pass_encrypted = passEncrypted;
      res.json({ success: true, peer: sanitizeSeedPeer(peer) });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/peers/:id/test', requireApiKey, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const peers = await getWarmupPeers(true);
      const peer = peers.find((p) => Number(p.id) === id);
      if (!peer) return res.status(404).json({ success: false, error: 'Seed account not found.' });
      const result = await testSeedPeerConnection(peer);
      res.json({ success: result.ok, ...result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/warmup/peers/:id', requireApiKey, async (req, res) => {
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

  // Trigger Delayed Engagement Worker (check seed IMAP for Primary/Promotions/Spam, rescue Spam, send delayed replies)
  app.post('/api/warmup/process-engagements', requireApiKey, async (req, res) => {
    try {
      const forceAll = Boolean(req.body?.forceAll);
      const summary = await processDueWarmupDispatches({ forceAll, maxItems: 15 });
      res.json({
        success: true,
        ...summary,
        message: summary.busy
          ? 'Engagement worker is currently busy; try again in a few seconds.'
          : `Processed ${summary.processed} seed engagement(s): ${summary.primary} Primary, ${summary.promotions} Promotions, ${summary.spam} Spam (${summary.rescued} rescued), ${summary.replied} natural replies sent.`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Pre-Campaign Live Placement Test & Copy Spam-Risk Audit
  app.post('/api/warmup/placement-test', requireApiKey, async (req, res) => {
    try {
      const senderEmail = String(req.body?.senderEmail || '').trim();
      const subjectRaw = String(req.body?.subject || '').trim();
      const bodyRaw = String(req.body?.body || '').trim();
      const campaignId = req.body?.campaignId ? String(req.body.campaignId) : null;
      const plainTextOnly = Boolean(req.body?.plainTextOnly);
      const trackOpens = Boolean(req.body?.trackOpens);
      const sendLiveSeedTest = req.body?.sendLiveSeedTest !== false;

      const audit = auditCampaignCopy(subjectRaw, bodyRaw, { plainTextOnly, trackOpens });
      const seedResults: any[] = [];

      if (sendLiveSeedTest && senderEmail) {
        const allPeers = (await getWarmupPeers(true)).filter((p) => p.enabled !== false && Boolean(p.pass_encrypted));
        // Pick up to 5 diverse seeds (prefer Gmail + Outlook + Yahoo mix)
        const picked: any[] = [];
        const byProvider = (kw: string) => allPeers.filter((p) => String(p.provider || '').toLowerCase().includes(kw));
        const pools = [byProvider('gmail'), byProvider('outlook'), byProvider('yahoo'), allPeers];
        for (const poolList of pools) {
          for (const candidate of poolList) {
            if (picked.length >= 5) break;
            if (!picked.some((x) => x.email === candidate.email)) picked.push(candidate);
          }
        }

        const sampleData = { firstName: 'Alex', lastName: 'Morgan', company: 'Northstar', jobTitle: 'Director', email: 'alex@example.com' };
        const renderedSubject = applyMergeTags(subjectRaw || 'Quick question', sampleData);
        const renderedHtml = applyMergeTags(formatBodyToHtml(bodyRaw || 'Hi Alex, wanted to share a quick note.'), sampleData);

        for (const seed of picked) {
          try {
            const sent = await sendAndLogEmail(
              senderEmail,
              seed.email,
              renderedSubject,
              renderedHtml,
              sampleData,
              undefined,
              { plainTextOnly, trackOpens }
            );
            seedResults.push({
              seedEmail: seed.email,
              provider: seed.provider || 'Seed',
              subject: renderedSubject,
              messageId: sent.messageId,
              status: 'sent',
              placement: 'pending',
              detail: 'Dispatched — click Re-check IMAP in ~20s to inspect Primary vs. Promotions vs. Spam'
            });
          } catch (sendErr: any) {
            seedResults.push({
              seedEmail: seed.email,
              provider: seed.provider || 'Seed',
              subject: renderedSubject,
              messageId: null,
              status: 'failed',
              placement: 'failed',
              detail: sendErr?.message || 'SMTP send failed'
            });
          }
        }
      }

      const initialStatus = seedResults.some((s) => s.placement === 'pending') ? 'checking' : 'completed';
      let savedTest: any = null;
      if (dbConnected) {
        const { rows } = await pool.query(
          `INSERT INTO warmup_placement_tests (campaign_id, sender_email, subject, copy_score, copy_warnings, seed_results, status)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7) RETURNING *`,
          [campaignId, senderEmail || '(copy-only)', subjectRaw, audit.copyScore, JSON.stringify(audit.warnings), JSON.stringify(seedResults), initialStatus]
        );
        savedTest = rows[0];
      } else {
        savedTest = {
          id: memoryPlacementTests.length + 1,
          campaign_id: campaignId,
          sender_email: senderEmail || '(copy-only)',
          subject: subjectRaw,
          copy_score: audit.copyScore,
          copy_warnings: audit.warnings,
          seed_results: seedResults,
          status: initialStatus,
          created_at: new Date().toISOString()
        };
        memoryPlacementTests.unshift(savedTest);
      }

      // Schedule an automatic non-blocking IMAP placement check 20s later if live seeds were sent
      if (initialStatus === 'checking' && savedTest?.id) {
        const testId = Number(savedTest.id);
        setTimeout(() => {
          checkPlacementTestImap(testId).catch(() => {});
        }, 20_000);
      }

      res.json({
        success: true,
        test: savedTest,
        copyScore: audit.copyScore,
        warnings: audit.warnings,
        seedsDispatched: seedResults.filter((s) => s.status === 'sent').length
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/warmup/placement-tests', requireApiKey, async (_req, res) => {
    try {
      if (dbConnected) {
        const { rows } = await pool.query('SELECT * FROM warmup_placement_tests ORDER BY created_at DESC LIMIT 15');
        return res.json({ success: true, tests: rows });
      }
      res.json({ success: true, tests: memoryPlacementTests.slice(0, 15) });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/warmup/placement-test/:id', requireApiKey, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (dbConnected) {
        const { rows } = await pool.query('SELECT * FROM warmup_placement_tests WHERE id = $1', [id]);
        if (rows.length === 0) return res.status(404).json({ success: false, error: 'Placement test not found.' });
        return res.json({ success: true, test: rows[0] });
      }
      const found = memoryPlacementTests.find((t) => Number(t.id) === id);
      if (!found) return res.status(404).json({ success: false, error: 'Placement test not found.' });
      res.json({ success: true, test: found });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/warmup/placement-test/:id/check', requireApiKey, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const updated = await checkPlacementTestImap(id);
      if (!updated) return res.status(404).json({ success: false, error: 'Placement test not found.' });
      res.json({ success: true, test: updated });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Live DNS Deliverability Audit (MX / SPF / DMARC / DKIM)
  app.post('/api/warmup/dns-check', requireApiKey, async (req, res) => {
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

  app.delete('/api/warmup/logs', requireApiKey, async (_req, res) => {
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
    startDelayedEngagementWorker();
  });

  // Auto-provision any mailboxes defined in Dokploy .env (BULK_MAILBOXES) non-blockingly on startup
  setTimeout(() => {
    if ((process.env.BULK_MAILBOXES || '').trim()) {
      syncBulkMailboxesFromEnv().catch((err) => {
        console.warn('[Bulk Env Provision Startup Warning]:', err?.message || err);
      });
    }
  }, 2500);

  // Run an initial Trash retention sweep non-blockingly on startup
  setTimeout(() => {
    purgeExpiredTrashMessages(true).catch(() => {});
  }, 4000);

  // Start background IMAP sync worker (every 2m) & hourly Trash auto-purge
  startBackgroundSyncWorker();
}

startServer();
