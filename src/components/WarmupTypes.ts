export interface WarmupReadyChecklist {
  daysOk: boolean;
  checksOk: boolean;
  gmailInboxOk: boolean;
  zeroSpamOk: boolean;
}

export interface WarmupInboxConfig {
  id: number;
  email: string;
  sender_name: string;
  host: string;
  port: number;
  enabled: boolean;
  status: string;
  start_volume: number;
  daily_limit: number;
  daily_ramp_increment: number;
  current_daily_target: number;
  warmup_day: number;
  sent_today: number;
  received_today: number;
  replied_today: number;
  rescued_from_spam: number;
  consecutive_failures: number;
  reply_rate_pct: number;
  open_rate_pct: number;
  mark_important: boolean;
  move_from_spam: boolean;
  auto_archive_warmup: boolean;
  min_delay_minutes: number;
  max_delay_minutes: number;
  send_window_start: string;
  send_window_end: string;
  timezone: string;
  weekdays_only: boolean;
  warmup_tag: string;
  last_run_at: string | null;
  has_credentials?: boolean;
  inbox_landed?: number;
  promotions_landed?: number;
  spam_landed?: number;
  gmail_inbox_landed?: number;
  gmail_promotions_landed?: number;
  gmail_spam_landed?: number;
  last_gmail_check_at?: string | null;
  graduated_at?: string | null;
  batch_id?: number | null;
  batch_number?: number | null;
  batch_name?: string | null;
  folder_id?: number | null;
  folder_name?: string | null;
  send_daily_limit?: number;
  readiness_status?: 'ready' | 'warming_up' | 'needs_recovery';
  placement_score?: number | null;
  total_checked?: number;
  gmail_checked?: number;
  gmail_inbox_pct?: number | null;
  gmail_primary_pct?: number | null;
  gmail_spam_pct?: number | null;
  ready_checklist?: WarmupReadyChecklist;
  auto_shield_paused?: boolean;
}

export interface WarmupPipelineSettings {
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

export interface WarmupBatch {
  id: number;
  batch_number: number;
  name: string;
  status: 'warming' | 'queued' | 'ready' | 'graduated' | 'paused' | string;
  source_folder_id: number | null;
  target_folder_id: number | null;
  target_folder_name: string;
  keep_warm_daily_target: number;
  started_at: string | null;
  graduated_at: string | null;
  created_at: string | null;
  totalCount: number;
  readyCount: number;
  warmingCount: number;
  spamAlertCount: number;
  enabledCount: number;
  sentToday: number;
  gmailChecked: number;
  gmailPrimaryPct: number | null;
  gmailSpamPct: number | null;
  avgWarmupDay: number;
  dailyCapacity: number;
  emails: string[];
  readyEmails: string[];
}

export interface WarmupInboxFolder {
  id: number;
  name: string;
  color: string;
  description: string;
  inboxCount: number;
  dailyCapacity: number;
  emails: string[];
}

export interface WarmupRule {
  id: number;
  rule_key: string;
  name: string;
  description: string;
  trigger_event: string;
  condition_label: string;
  action_type: string;
  threshold_value: number;
  enabled: boolean;
  is_system: boolean;
  times_triggered: number;
  last_triggered_at: string | null;
}

export interface WarmupTemplate {
  id: number;
  name: string;
  category: string;
  subject_template: string;
  body_template: string;
  reply_template: string;
  is_active: boolean;
}

export interface WarmupPeer {
  id: number;
  email: string;
  provider: string;
  label: string;
  enabled: boolean;
  smtp_host?: string;
  smtp_port?: number;
  security_mode?: string;
  imap_host?: string;
  imap_port?: number;
  has_password?: boolean;
  daily_reply_limit?: number;
  replies_today?: number;
  last_test_ok?: boolean | null;
  last_test_message?: string | null;
  last_tested_at?: string | null;
}

export interface WarmupLog {
  id: number;
  from_email: string;
  to_email: string;
  action_type: string;
  subject: string;
  status: string;
  folder_placement: string;
  message_id: string | null;
  detail: string;
  created_at: string;
}

export interface DailyPoint {
  date: string;
  label: string;
  sent: number;
  replied: number;
  rescued: number;
  failed: number;
  projectedTarget: number;
}

export interface DnsAuditResult {
  domain: string;
  checkedAt: string;
  latencyMs: number;
  score: number;
  mx: { status: 'pass' | 'fail'; records: string[]; recommendation: string };
  spf: { status: 'pass' | 'warn' | 'fail'; record: string | null; recommendation: string };
  dmarc: { status: 'pass' | 'warn' | 'fail'; record: string | null; recommendation: string };
  dkim: { status: 'pass' | 'warn'; selectorFound: string | null; record: string | null; selectorsChecked: string[]; recommendation: string };
}

export interface WarmupSummary {
  activeInboxes: number;
  totalInboxes: number;
  readyInboxesCount?: number;
  readyDailyCapacity?: number;
  spamAlertCount?: number;
  unbatchedCount?: number;
  totalSentToday: number;
  totalDailyTarget: number;
  totalRepliedToday: number;
  totalRescued: number;
  enabledRules: number;
  totalRules: number;
  smtpHost: string;
  smtpPort: number;
  imapPort: number;
  stealthMode?: boolean;
  connectedSeeds?: number;
  credentialedSeeds?: number;
  gmailSeeds?: number;
  outlookSeeds?: number;
  yahooSeeds?: number;
  pendingDispatches?: number;
  overallInboxRatePct?: number | null;
  gmailInboxRatePct?: number | null;
  gmailSpamRatePct?: number | null;
  outlookInboxRatePct?: number | null;
}
