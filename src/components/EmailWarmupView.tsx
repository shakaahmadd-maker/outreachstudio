import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Flame,
  Play,
  Pause,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Globe,
  Mail,
  FileText,
  Clock,
  Search,
  Send,
  X,
  Copy,
  Users,
  Sparkles,
  Check,
  Upload,
  KeyRound,
  Activity,
  ShieldAlert,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from 'recharts';

interface WarmupInboxConfig {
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
  readiness_status?: 'ready' | 'warming_up' | 'needs_recovery';
  placement_score?: number | null;
  total_checked?: number;
  auto_shield_paused?: boolean;
}

interface WarmupRule {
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

interface WarmupTemplate {
  id: number;
  name: string;
  category: string;
  subject_template: string;
  body_template: string;
  reply_template: string;
  is_active: boolean;
}

interface WarmupPeer {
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

interface WarmupLog {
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

interface DailyPoint {
  date: string;
  label: string;
  sent: number;
  replied: number;
  rescued: number;
  failed: number;
  projectedTarget: number;
}

interface DnsAuditResult {
  domain: string;
  checkedAt: string;
  latencyMs: number;
  score: number;
  mx: { status: 'pass' | 'fail'; records: string[]; recommendation: string };
  spf: { status: 'pass' | 'warn' | 'fail'; record: string | null; recommendation: string };
  dmarc: { status: 'pass' | 'warn' | 'fail'; record: string | null; recommendation: string };
  dkim: { status: 'pass' | 'warn'; selectorFound: string | null; record: string | null; selectorsChecked: string[]; recommendation: string };
}

interface EmailWarmupViewProps {
  triggerToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const TRIGGER_LABELS: Record<string, string> = {
  on_spam_detected: 'Spam / Junk Detected',
  on_receive: 'Incoming Warmup Email',
  on_daily_schedule: 'Daily 24h Ramp Cycle',
  on_weekend: 'Weekend Schedule',
  on_bounce_threshold: 'Consecutive Send Failures',
  on_send: 'Outgoing Warmup Send',
  on_spam_rate_high: 'Seed Spam Rate High (>15%)'
};

const ACTION_LABELS: Record<string, string> = {
  rescue_from_spam: 'Move to Primary INBOX & Flag',
  auto_reply: 'Send Delayed Plain-Text Reply',
  ramp_volume: 'Increment Daily Volume',
  throttle_volume: 'Throttle Volume (%)',
  pause_inbox: 'Auto-Pause Inbox Warmup',
  stealth_track: 'Stealth Message-ID Tracking (Zero Headers)',
  shield_from_campaigns: 'Shield from Real Campaigns (Needs Recovery)',
  tag_and_organize: 'Attach Header & Reference Tag',
  mark_important: 'Mark Read & Important',
  archive_after_reply: 'Archive After Reply'
};

const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Karachi',
  'Asia/Singapore',
  'UTC'
];

function previewSpintax(text: string): string {
  return text.replace(/\{([^{}]+\|[^{}]+)\}/g, (_m, group) => {
    const parts = group.split('|');
    return parts[Math.floor(Math.random() * parts.length)];
  });
}

export const EmailWarmupView: React.FC<EmailWarmupViewProps> = ({ triggerToast }) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'seeds' | 'rules' | 'dns' | 'templates' | 'logs'>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [summary, setSummary] = useState<{
    activeInboxes: number;
    totalInboxes: number;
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
    outlookInboxRatePct?: number | null;
  }>({
    activeInboxes: 0,
    totalInboxes: 0,
    totalSentToday: 0,
    totalDailyTarget: 0,
    totalRepliedToday: 0,
    totalRescued: 0,
    enabledRules: 0,
    totalRules: 0,
    smtpHost: 'mail.myclass.website',
    smtpPort: 587,
    imapPort: 993,
    stealthMode: true,
    connectedSeeds: 0,
    credentialedSeeds: 0,
    gmailSeeds: 0,
    outlookSeeds: 0,
    yahooSeeds: 0,
    pendingDispatches: 0,
    overallInboxRatePct: null,
    gmailInboxRatePct: null,
    outlookInboxRatePct: null
  });
  const [scheduler, setScheduler] = useState<{
    running: boolean;
    intervalMinutes: number;
    lastRunAt: string | null;
    nextRunAt: string | null;
  }>({ running: false, intervalMinutes: 30, lastRunAt: null, nextRunAt: null });

  const [inboxes, setInboxes] = useState<WarmupInboxConfig[]>([]);
  const [rules, setRules] = useState<WarmupRule[]>([]);
  const [templates, setTemplates] = useState<WarmupTemplate[]>([]);
  const [peers, setPeers] = useState<WarmupPeer[]>([]);
  const [logs, setLogs] = useState<WarmupLog[]>([]);
  const [dailySeries, setDailySeries] = useState<DailyPoint[]>([]);

  // Interactive controls
  const [isRunningBatch, setIsRunningBatch] = useState(false);
  const [isRescuingSpam, setIsRescuingSpam] = useState(false);
  const [isProcessingEngagements, setIsProcessingEngagements] = useState(false);
  const [runningInboxEmail, setRunningInboxEmail] = useState<string | null>(null);
  const [batchCount, setBatchCount] = useState(1);
  const [schedulerIntervalInput, setSchedulerIntervalInput] = useState(30);
  const [chartMode, setChartMode] = useState<'actual' | 'ramp'>('actual');

  // Seed Pool Bulk Import & Testing state
  const [seedPreset, setSeedPreset] = useState<'auto' | 'gmail' | 'outlook' | 'yahoo'>('gmail');
  const [seedBulkText, setSeedBulkText] = useState('');
  const [seedDailyReplyLimit, setSeedDailyReplyLimit] = useState(15);
  const [importingSeeds, setImportingSeeds] = useState(false);
  const [testingSeedId, setTestingSeedId] = useState<number | null>(null);
  const [showGmailGuide, setShowGmailGuide] = useState(false);

  // Selected inbox editor drawer
  const [editingInbox, setEditingInbox] = useState<WarmupInboxConfig | null>(null);
  const [savingInbox, setSavingInbox] = useState(false);

  // Rule creation form
  const [showAddRule, setShowAddRule] = useState(false);
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleTrigger, setNewRuleTrigger] = useState('on_receive');
  const [newRuleCondition, setNewRuleCondition] = useState('');
  const [newRuleAction, setNewRuleAction] = useState('auto_reply');
  const [newRuleThreshold, setNewRuleThreshold] = useState(30);
  const [newRuleDesc, setNewRuleDesc] = useState('');
  const [savingRule, setSavingRule] = useState(false);

  // DNS audit state
  const [dnsDomainInput, setDnsDomainInput] = useState('myclass.website');
  const [isCheckingDns, setIsCheckingDns] = useState(false);
  const [dnsResult, setDnsResult] = useState<DnsAuditResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Templates & Peers forms
  const [showAddTemplate, setShowAddTemplate] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] = useState('general');
  const [tplSubject, setTplSubject] = useState('{Quick check-in|Follow-up} on {this week|upcoming} notes');
  const [tplBody, setTplBody] = useState('{Hi|Hello},\n\nWanted to {confirm|double-check} our schedule for {Thursday|Friday}. Let me know if everything looks good.\n\n{Best|Thanks},\nTeam');
  const [tplReply, setTplReply] = useState('{Thanks|Appreciate it}! Everything looks good on my end.\n\n{Best|Talk soon},\nTeam');
  const [previewMap, setPreviewMap] = useState<Record<number, { subject: string; body: string; reply: string }>>({});

  const [peerEmailInput, setPeerEmailInput] = useState('');
  const [peerLabelInput, setPeerLabelInput] = useState('');
  const [addingPeer, setAddingPeer] = useState(false);

  // Logs filter
  const [logFilter, setLogFilter] = useState<'all' | 'warmup_send' | 'warmup_reply' | 'spam_rescue' | 'rule_triggered' | 'error'>('all');
  const [logSearch, setLogSearch] = useState('');

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const res = await fetch('/api/warmup/overview');
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load warmup data');
      }
      setSummary(data.summary);
      setScheduler(data.scheduler);
      setSchedulerIntervalInput(data.scheduler?.intervalMinutes || 30);
      setInboxes(data.inboxes || []);
      setRules(data.rules || []);
      setTemplates(data.templates || []);
      setPeers(data.peers || []);
      setLogs(data.logs || []);
      setDailySeries(data.dailySeries || []);

      if (data.inboxes?.length > 0 && !dnsResult) {
        const firstDomain = String(data.inboxes[0].email || '').split('@')[1];
        if (firstDomain) setDnsDomainInput(firstDomain);
      }
    } catch (err: any) {
      triggerToast(err.message || 'Unable to load warmup settings', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [triggerToast, dnsResult]);

  useEffect(() => {
    loadOverview(false);
  }, []);

  const connectedDomains = useMemo(() => {
    const set = new Set<string>();
    inboxes.forEach((ib) => {
      const dom = ib.email.split('@')[1];
      if (dom) set.add(dom.toLowerCase());
    });
    return Array.from(set);
  }, [inboxes]);

  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      if (logFilter !== 'all' && l.action_type !== logFilter) return false;
      if (logSearch.trim()) {
        const q = logSearch.trim().toLowerCase();
        return (
          (l.from_email || '').toLowerCase().includes(q) ||
          (l.to_email || '').toLowerCase().includes(q) ||
          (l.subject || '').toLowerCase().includes(q) ||
          (l.detail || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [logs, logFilter, logSearch]);

  const handleToggleInbox = async (inbox: WarmupInboxConfig) => {
    const nextEnabled = !inbox.enabled;
    try {
      const res = await fetch(`/api/warmup/inboxes/${encodeURIComponent(inbox.email)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled, reset_failures: nextEnabled })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Update failed');
      triggerToast(`Warmup ${nextEnabled ? 'enabled' : 'paused'} for ${inbox.email}`, nextEnabled ? 'success' : 'info');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    }
  };

  const handleBulkToggleInboxes = async (enabled: boolean) => {
    try {
      const res = await fetch('/api/warmup/inboxes/bulk-toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Bulk toggle failed');
      triggerToast(`All connected inboxes ${enabled ? 'activated for warmup' : 'paused'}`, enabled ? 'success' : 'info');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    }
  };

  const handleSaveInboxConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInbox) return;
    setSavingInbox(true);
    try {
      const res = await fetch(`/api/warmup/inboxes/${encodeURIComponent(editingInbox.email)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: editingInbox.enabled,
          start_volume: editingInbox.start_volume,
          daily_limit: editingInbox.daily_limit,
          daily_ramp_increment: editingInbox.daily_ramp_increment,
          current_daily_target: editingInbox.current_daily_target,
          reply_rate_pct: editingInbox.reply_rate_pct,
          open_rate_pct: editingInbox.open_rate_pct,
          mark_important: editingInbox.mark_important,
          move_from_spam: editingInbox.move_from_spam,
          auto_archive_warmup: editingInbox.auto_archive_warmup,
          min_delay_minutes: editingInbox.min_delay_minutes,
          max_delay_minutes: editingInbox.max_delay_minutes,
          send_window_start: editingInbox.send_window_start,
          send_window_end: editingInbox.send_window_end,
          timezone: editingInbox.timezone,
          weekdays_only: editingInbox.weekdays_only,
          warmup_tag: editingInbox.warmup_tag,
          reset_failures: true
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save inbox warmup rules');
      triggerToast(`Saved warmup rules for ${editingInbox.email}`, 'success');
      setEditingInbox(null);
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    } finally {
      setSavingInbox(false);
    }
  };

  const handleRunWarmupBatch = async (specificInboxEmail?: string) => {
    if (specificInboxEmail) {
      setRunningInboxEmail(specificInboxEmail);
    } else {
      setIsRunningBatch(true);
    }
    try {
      const res = await fetch('/api/warmup/run-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inboxEmail: specificInboxEmail,
          count: specificInboxEmail ? 1 : batchCount,
          includeSpamRescue: true,
          includeAutoReply: true
        })
      });
      const data = await res.json();
      if (data.error) {
        triggerToast(data.error, 'error');
      } else {
        triggerToast(
          data.message || 'Warmup batch completed.',
          data.failed > 0 && data.sent === 0 ? 'error' : data.failed > 0 ? 'warning' : 'success'
        );
      }
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message || 'Warmup execution failed', 'error');
    } finally {
      setIsRunningBatch(false);
      setRunningInboxEmail(null);
    }
  };

  const handleScanSpamRescue = async () => {
    setIsRescuingSpam(true);
    try {
      const res = await fetch('/api/warmup/spam-rescue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      triggerToast(data.message || 'Spam folder scan complete.', data.success ? 'success' : 'warning');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message || 'Spam scan failed', 'error');
    } finally {
      setIsRescuingSpam(false);
    }
  };

  const handleToggleScheduler = async () => {
    const nextAction = scheduler.running ? 'stop' : 'start';
    try {
      const res = await fetch('/api/warmup/scheduler', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: nextAction, intervalMinutes: schedulerIntervalInput })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update scheduler');
      setScheduler(data.scheduler);
      triggerToast(
        nextAction === 'start'
          ? `Auto-warmup scheduler started (runs every ${data.scheduler.intervalMinutes} min)`
          : 'Auto-warmup scheduler stopped',
        nextAction === 'start' ? 'success' : 'info'
      );
    } catch (err: any) {
      triggerToast(err.message, 'error');
    }
  };

  const handleToggleRule = async (rule: WarmupRule) => {
    try {
      const res = await fetch(`/api/warmup/rules/${rule.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !rule.enabled })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update rule');
      triggerToast(`Rule "${rule.name}" ${!rule.enabled ? 'enabled' : 'disabled'}`, 'info');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    }
  };

  const handleUpdateRuleThreshold = async (rule: WarmupRule, nextVal: number) => {
    try {
      const res = await fetch(`/api/warmup/rules/${rule.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threshold_value: nextVal })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update threshold');
      triggerToast(`Updated "${rule.name}" threshold to ${nextVal}`, 'success');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleName.trim()) {
      triggerToast('Enter a rule name first.', 'warning');
      return;
    }
    setSavingRule(true);
    try {
      const res = await fetch('/api/warmup/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newRuleName.trim(),
          trigger_event: newRuleTrigger,
          condition_label: newRuleCondition.trim() || `${TRIGGER_LABELS[newRuleTrigger] || newRuleTrigger} (threshold ${newRuleThreshold})`,
          action_type: newRuleAction,
          threshold_value: Number(newRuleThreshold) || 0,
          description: newRuleDesc.trim() || 'Custom automated deliverability protection rule.'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create rule');
      triggerToast(`Created warmup rule "${newRuleName.trim()}"`, 'success');
      setNewRuleName('');
      setNewRuleCondition('');
      setNewRuleDesc('');
      setShowAddRule(false);
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    } finally {
      setSavingRule(false);
    }
  };

  const handleDeleteRule = async (rule: WarmupRule) => {
    try {
      const res = await fetch(`/api/warmup/rules/${rule.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to delete rule');
      triggerToast(`Deleted rule "${rule.name}"`, 'info');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    }
  };

  const handleRunDnsAudit = async (overrideDomain?: string) => {
    const target = (overrideDomain || dnsDomainInput).trim();
    if (!target) {
      triggerToast('Enter a domain to audit (e.g. myclass.website).', 'warning');
      return;
    }
    setDnsDomainInput(target);
    setIsCheckingDns(true);
    try {
      const res = await fetch('/api/warmup/dns-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: target })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'DNS audit failed');
      setDnsResult(data.audit);
      triggerToast(`DNS audit complete for ${data.audit.domain} (${data.audit.score}/100)`, 'success');
    } catch (err: any) {
      triggerToast(err.message || 'DNS audit failed', 'error');
    } finally {
      setIsCheckingDns(false);
    }
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim() || !tplSubject.trim() || !tplBody.trim()) {
      triggerToast('Template name, subject, and body are required.', 'warning');
      return;
    }
    try {
      const res = await fetch('/api/warmup/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: tplName.trim(),
          category: tplCategory,
          subject_template: tplSubject.trim(),
          body_template: tplBody.trim(),
          reply_template: tplReply.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save template');
      triggerToast(`Added warmup template "${tplName.trim()}"`, 'success');
      setTplName('');
      setShowAddTemplate(false);
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    }
  };

  const handleDeleteTemplate = async (id: number) => {
    try {
      const res = await fetch(`/api/warmup/templates/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Delete failed');
      triggerToast('Warmup template removed', 'info');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    }
  };

  const handleAddPeer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!peerEmailInput.trim()) return;
    setAddingPeer(true);
    try {
      const res = await fetch('/api/warmup/peers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: peerEmailInput.trim(), label: peerLabelInput.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to add peer');
      triggerToast(`Added ${data.peer.email} to warmup peer pool`, 'success');
      setPeerEmailInput('');
      setPeerLabelInput('');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    } finally {
      setAddingPeer(false);
    }
  };

  const handleDeletePeer = async (id: number) => {
    try {
      await fetch(`/api/warmup/peers/${id}`, { method: 'DELETE' });
      triggerToast('Removed seed account from Warmup Seed Pool', 'info');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    }
  };

  const handleBulkImportSeeds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seedBulkText.trim()) {
      triggerToast('Paste at least one email,app_password line first.', 'warning');
      return;
    }
    setImportingSeeds(true);
    try {
      const res = await fetch('/api/warmup/peers/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: seedPreset === 'auto' ? '' : seedPreset,
          rawText: seedBulkText,
          dailyReplyLimit: seedDailyReplyLimit
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Bulk seed import failed');
      triggerToast(data.message || `Imported ${data.imported} seed account(s)`, 'success');
      setSeedBulkText('');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    } finally {
      setImportingSeeds(false);
    }
  };

  const handleSeedCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '').trim();
      if (text) {
        setSeedBulkText((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
        triggerToast(`Loaded ${file.name} into import box`, 'info');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleTestSeed = async (seed: WarmupPeer) => {
    setTestingSeedId(seed.id);
    try {
      const res = await fetch(`/api/warmup/peers/${seed.id}/test`, { method: 'POST' });
      const data = await res.json();
      triggerToast(
        `${seed.email}: ${data.message || (data.ok ? 'SMTP & IMAP verified' : 'Connection failed')}`,
        data.ok ? 'success' : 'error'
      );
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message || 'Seed test failed', 'error');
    } finally {
      setTestingSeedId(null);
    }
  };

  const handleToggleSeedEnabled = async (seed: WarmupPeer) => {
    try {
      const res = await fetch(`/api/warmup/peers/${seed.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !seed.enabled })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Update failed');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    }
  };

  const handleProcessEngagements = async (forceAll = false) => {
    setIsProcessingEngagements(true);
    try {
      const res = await fetch('/api/warmup/process-engagements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceAll })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Engagement check failed');
      triggerToast(data.message || 'Seed IMAP engagement check complete.', 'success');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message || 'Failed to process engagements', 'error');
    } finally {
      setIsProcessingEngagements(false);
    }
  };

  const handleClearAutoShield = async (inbox: WarmupInboxConfig) => {
    try {
      const res = await fetch(`/api/warmup/inboxes/${encodeURIComponent(inbox.email)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clear_auto_shield: true, reset_failures: true })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to clear shield');
      triggerToast(`Cleared Auto-Shield on ${inbox.email} — back in Warming Up state.`, 'success');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    }
  };

  const handleClearLogs = async () => {
    try {
      await fetch('/api/warmup/logs', { method: 'DELETE' });
      setLogs([]);
      triggerToast('Warmup activity logs cleared', 'info');
      await loadOverview(true);
    } catch (err: any) {
      triggerToast(err.message, 'error');
    }
  };

  const copySnippet = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div className="max-w-7xl mx-auto w-full flex flex-col gap-6 pb-12">
      {/* Header & Action Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Flame className="w-5 h-5 text-orange-500 shrink-0" />
            Stealth Cross-Provider Warmup Engine
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
              Zero Warmup Headers
            </span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Plain-text Stalwart &rarr; Gmail/Outlook/Yahoo warmup on <span className="font-mono text-slate-700">{summary.smtpHost}:{summary.smtpPort}</span> · Invisible DB Message-ID tracking · 15–90m human-delayed IMAP rescue &amp; replies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5 border border-slate-200 rounded-xl px-2.5 py-1.5 bg-slate-50">
            <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <select
              value={schedulerIntervalInput}
              onChange={(e) => setSchedulerIntervalInput(Number(e.target.value))}
              className="text-xs font-medium text-slate-700 bg-transparent focus:outline-none cursor-pointer"
              aria-label="Auto-warmup interval"
            >
              <option value={15}>Every 15m</option>
              <option value={30}>Every 30m</option>
              <option value={60}>Every 60m</option>
              <option value={120}>Every 2h</option>
            </select>
            <button
              onClick={handleToggleScheduler}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scheduler.running
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {scheduler.running ? 'Auto-Run On' : 'Start Auto-Run'}
            </button>
          </div>

          <button
            onClick={() => handleProcessEngagements(true)}
            disabled={isProcessingEngagements}
            className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            title="Check Gmail/Outlook/Yahoo seed IMAP folders now, rescue Spam to Primary INBOX, and send queued replies"
          >
            <ShieldCheck className={`w-3.5 h-3.5 text-emerald-600 ${isProcessingEngagements ? 'animate-spin' : ''}`} />
            {isProcessingEngagements ? 'Checking Seeds...' : `Check Seeds (${summary.pendingDispatches || 0})`}
          </button>

          <button
            onClick={() => handleRunWarmupBatch()}
            disabled={isRunningBatch}
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Play className={`w-3.5 h-3.5 ${isRunningBatch ? 'animate-pulse' : ''}`} />
            {isRunningBatch ? 'Running Batch...' : 'Run Warmup Batch'}
          </button>
        </div>
      </div>

      {/* 4-Column Live Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 font-medium">Active Warmup Inboxes</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {summary.activeInboxes} <span className="text-sm font-normal text-slate-400">/ {summary.totalInboxes}</span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {scheduler.running ? `Auto-scheduler running · ${scheduler.intervalMinutes}m cycle` : 'Manual mode · Scheduler paused'}
          </div>
        </div>

        <div
          onClick={() => setActiveTab('seeds')}
          className="bg-white border border-slate-200 hover:border-blue-300 transition-colors rounded-xl p-4 cursor-pointer"
        >
          <div className="text-xs text-slate-500 font-medium flex items-center justify-between">
            <span>External Seed Pool</span>
            <span className="text-[11px] font-semibold text-blue-600">Manage &rarr;</span>
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {summary.credentialedSeeds || 0}{' '}
            <span className="text-sm font-normal text-slate-400">ready / {summary.connectedSeeds || 0} total</span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {summary.gmailSeeds || 0} Gmail · {summary.outlookSeeds || 0} Outlook · {summary.yahooSeeds || 0} Yahoo
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 font-medium">Seed Inbox Placement (14d)</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {summary.overallInboxRatePct !== null && summary.overallInboxRatePct !== undefined
              ? `${summary.overallInboxRatePct}%`
              : '—'}
            <span className="text-sm font-normal text-slate-400 ml-1.5">
              {summary.pendingDispatches ? `${summary.pendingDispatches} queued` : 'live IMAP'}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Gmail: {summary.gmailInboxRatePct !== null && summary.gmailInboxRatePct !== undefined ? `${summary.gmailInboxRatePct}%` : '—'} · Outlook:{' '}
            {summary.outlookInboxRatePct !== null && summary.outlookInboxRatePct !== undefined ? `${summary.outlookInboxRatePct}%` : '—'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 font-medium">Today&apos;s Stealth Activity</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {summary.totalSentToday} <span className="text-sm font-normal text-slate-400">/ {summary.totalDailyTarget}</span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {summary.totalRepliedToday} delayed replies · {summary.totalRescued} rescued
          </div>
        </div>
      </div>

      {/* Seed Pool Setup Callout when 0 credentialed seeds exist */}
      {(summary.credentialedSeeds || 0) === 0 && activeTab !== 'seeds' && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <KeyRound className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900">
              <div className="font-bold">Connect your Gmail / Outlook / Yahoo Seed Pool for real cross-provider reputation</div>
              <p className="text-amber-800 mt-0.5">
                Warming Stalwart mailboxes against each other alone does not train Google or Microsoft spam filters. Import your warmup Gmail/Outlook App Passwords in the dedicated <strong>Seed Pool</strong> tab (kept completely separate from your real campaign mailboxes).
              </p>
            </div>
          </div>
          <button
            onClick={() => setActiveTab('seeds')}
            className="bg-amber-600 hover:bg-amber-700 text-white font-semibold px-4 py-2 rounded-xl text-xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open Seed Pool &rarr;
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
          {[
            { id: 'overview', label: 'Overview & Inboxes' },
            { id: 'seeds', label: `Seed Pool (${peers.length})` },
            { id: 'rules', label: `Warmup Rules (${summary.enabledRules})` },
            { id: 'dns', label: 'Deliverability & DNS' },
            { id: 'templates', label: `Templates (${templates.length})` },
            { id: 'logs', label: `Activity Logs (${logs.length})` }
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id as any)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          onClick={() => loadOverview(false)}
          disabled={refreshing}
          className="text-xs font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* TAB 1: OVERVIEW & INBOXES */}
      {activeTab === 'overview' && (
        <div className="flex flex-col gap-6">
          {/* Connected Mailboxes Warmup Table */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Connected Mailboxes</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure per-inbox ramp speed, daily cap, reply target, sending hours, and spam protection.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-slate-600 border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50">
                  <span>Sends/inbox:</span>
                  <select
                    value={batchCount}
                    onChange={(e) => setBatchCount(Number(e.target.value))}
                    className="font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
                  >
                    <option value={1}>1</option>
                    <option value={2}>2</option>
                    <option value={3}>3</option>
                    <option value={5}>5</option>
                  </select>
                </label>
                <button
                  onClick={() => handleBulkToggleInboxes(true)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                >
                  Enable All
                </button>
                <button
                  onClick={() => handleBulkToggleInboxes(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                >
                  Pause All
                </button>
              </div>
            </div>

            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">Loading connected mailboxes...</div>
            ) : inboxes.length === 0 ? (
              <div className="p-10 text-center flex flex-col items-center gap-2">
                <Mail className="w-7 h-7 text-slate-300" />
                <div className="text-sm font-semibold text-slate-800">No sending mailboxes configured</div>
                <p className="text-xs text-slate-500 max-w-md">
                  Add at least two SMTP/IMAP mailboxes in Email Accounts (or add an external seed peer in the Templates &amp; Peers tab) to start automated warmup exchanges.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                      <th className="py-3 px-4">Mailbox</th>
                      <th className="py-3 px-4">Warmup Status</th>
                      <th className="py-3 px-4">Readiness &amp; Placement</th>
                      <th className="py-3 px-4">Daily Ramp Progress</th>
                      <th className="py-3 px-4">Engagement</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {inboxes.map((ib) => {
                      const pct = Math.min(100, Math.round(((ib.sent_today || 0) / Math.max(1, ib.current_daily_target || 5)) * 100));
                      const readiness = ib.readiness_status || 'warming_up';
                      return (
                        <tr key={ib.email} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3.5 px-4">
                            <div className="font-mono font-semibold text-slate-900">{ib.email}</div>
                            <div className="text-slate-500 mt-0.5">
                              {ib.sender_name} · Day {ib.warmup_day} · Stealth Mode
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2.5">
                              <button
                                onClick={() => handleToggleInbox(ib)}
                                role="switch"
                                aria-checked={ib.enabled}
                                aria-label={`Toggle warmup for ${ib.email}`}
                                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors ${
                                  ib.enabled ? 'bg-emerald-600' : 'bg-slate-300'
                                }`}
                              >
                                <span
                                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                                    ib.enabled ? 'translate-x-4.5' : 'translate-x-0.5'
                                  }`}
                                />
                              </button>
                              <div>
                                <div className={`font-semibold ${ib.enabled ? 'text-emerald-700' : 'text-slate-500'}`}>
                                  {ib.enabled ? (ib.sent_today > 0 ? 'Active' : 'Ramping') : 'Paused'}
                                </div>
                                {ib.consecutive_failures > 0 && (
                                  <div className="text-rose-600 font-medium">
                                    {ib.consecutive_failures} failure{ib.consecutive_failures > 1 ? 's' : ''}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                  readiness === 'ready'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : readiness === 'needs_recovery'
                                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                                      : 'bg-amber-50 text-amber-700 border-amber-200'
                                }`}
                              >
                                {readiness === 'ready' ? 'Ready' : readiness === 'needs_recovery' ? 'Needs Recovery' : 'Warming Up'}
                              </span>
                              {ib.auto_shield_paused && (
                                <button
                                  onClick={() => handleClearAutoShield(ib)}
                                  className="text-[11px] text-blue-600 hover:underline font-medium cursor-pointer"
                                  title="Clear Auto-Shield pause after fixing DNS/copy"
                                >
                                  Clear Shield
                                </button>
                              )}
                            </div>
                            <div className="text-slate-400 mt-1 tabular-nums">
                              {ib.placement_score !== null && ib.placement_score !== undefined
                                ? `${ib.placement_score}% inbox (${ib.inbox_landed || 0} Pri · ${ib.spam_landed || 0} Spam)`
                                : 'Awaiting seed IMAP checks'}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 min-w-[180px]">
                            <div className="flex items-center justify-between text-slate-700 tabular-nums">
                              <span className="font-semibold">{ib.sent_today} / {ib.current_daily_target} today</span>
                              <span className="text-slate-400">+{ib.daily_ramp_increment}/d · cap {ib.daily_limit}</span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${ib.enabled ? 'bg-blue-600' : 'bg-slate-400'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-slate-600">
                            <div>Reply target: <span className="font-semibold text-slate-800">{ib.reply_rate_pct}%</span></div>
                            <div className="text-slate-400 mt-0.5 tabular-nums">
                              {ib.replied_today} replies · {ib.rescued_from_spam} rescued
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={() => setEditingInbox({ ...ib })}
                                className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
                              >
                                Configure
                              </button>
                              <button
                                onClick={() => handleRunWarmupBatch(ib.email)}
                                disabled={runningInboxEmail === ib.email || isRunningBatch}
                                className="px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-50"
                              >
                                {runningInboxEmail === ib.email ? 'Sending...' : 'Send 1'}
                              </button>
                              <button
                                onClick={() => {
                                  const dom = ib.email.split('@')[1];
                                  setActiveTab('dns');
                                  if (dom) handleRunDnsAudit(dom);
                                }}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                              >
                                DNS
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 14-Day Warmup Activity & Ramp-Up Chart */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">14-Day Warmup Activity &amp; Volume Ramp</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {chartMode === 'actual'
                    ? 'Actual recorded warmup sends, auto-replies, and spam rescues from your activity ledger.'
                    : 'Projected daily volume schedule calculated from your active inbox ramp increments and daily caps.'}
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  onClick={() => setChartMode('actual')}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    chartMode === 'actual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Actual Activity
                </button>
                <button
                  onClick={() => setChartMode('ramp')}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    chartMode === 'ramp' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Projected Ramp Curve
                </button>
              </div>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailySeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#e2e8f0',
                      borderRadius: '10px',
                      fontSize: '12px'
                    }}
                  />
                  {chartMode === 'actual' ? (
                    <>
                      <Area type="monotone" dataKey="sent" name="Warmup Sent" stroke="#2563eb" fill="#dbeafe" strokeWidth={2} />
                      <Area type="monotone" dataKey="replied" name="Auto-Replies" stroke="#16a34a" fill="#dcfce7" strokeWidth={2} />
                      <Area type="monotone" dataKey="rescued" name="Spam Rescued" stroke="#d97706" fill="#fef3c7" strokeWidth={2} />
                    </>
                  ) : (
                    <Area type="monotone" dataKey="projectedTarget" name="Projected Daily Target" stroke="#2563eb" fill="#dbeafe" strokeWidth={2} />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* DEDICATED WARMUP SEED POOL TAB (Gmail / Outlook / Yahoo) */}
      {activeTab === 'seeds' && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            {/* Left: Bulk Import Panel */}
            <form onSubmit={handleBulkImportSeeds} className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-blue-600" />
                  Bulk Import Warmup Seed Accounts
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Add your Gmail, Outlook/Hotmail, and Yahoo warmup accounts here. They stay completely isolated from your real campaign mailboxes and Unibox.
                </p>
              </div>

              {/* Provider Preset Picker */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Provider Preset</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {[
                    { id: 'gmail', label: 'Gmail', meta: '465 / 993' },
                    { id: 'outlook', label: 'Outlook', meta: '587 / 993' },
                    { id: 'yahoo', label: 'Yahoo', meta: '465 / 993' },
                    { id: 'auto', label: 'Auto-Detect', meta: 'Mixed CSV' }
                  ].map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => setSeedPreset(p.id as any)}
                      className={`px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                        seedPreset === p.id
                          ? 'bg-blue-50 border-blue-500 text-blue-900'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-bold">{p.label}</div>
                      <div className="text-[10px] text-slate-500">{p.meta}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700">
                    Paste Seeds (1 per line: <span className="font-mono">email,app_password</span>)
                  </label>
                  <label className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer flex items-center gap-1">
                    <Upload className="w-3.5 h-3.5" />
                    Upload CSV
                    <input type="file" accept=".csv,.txt" onChange={handleSeedCsvUpload} className="hidden" />
                  </label>
                </div>
                <textarea
                  rows={7}
                  value={seedBulkText}
                  onChange={(e) => setSeedBulkText(e.target.value)}
                  placeholder={'seed1@gmail.com,xxxx yyyy zzzz wwww\nseed2@gmail.com,aaaa bbbb cccc dddd\nseed3@outlook.com,YourAppPassword123'}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <div className="text-[11px] text-slate-400 mt-1">
                  Passwords are encrypted with AES-256-CBC before storage and are never returned to the browser.
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <label className="text-xs font-semibold text-slate-700">Max Replies / Seed / Day</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={seedDailyReplyLimit}
                  onChange={(e) => setSeedDailyReplyLimit(Math.max(1, Math.min(50, Number(e.target.value) || 15)))}
                  className="w-24 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-900 tabular-nums"
                />
              </div>

              <button
                type="submit"
                disabled={importingSeeds}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 rounded-xl text-xs cursor-pointer disabled:opacity-50"
              >
                {importingSeeds ? 'Importing Seeds...' : 'Import to Warmup Seed Pool'}
              </button>

              {/* Collapsible Gmail App Password Help */}
              <div className="border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setShowGmailGuide((v) => !v)}
                  className="w-full flex items-center justify-between text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                >
                  <span>How to get a Gmail 16-char App Password</span>
                  {showGmailGuide ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showGmailGuide && (
                  <ol className="mt-2.5 text-xs text-slate-600 space-y-1.5 list-decimal pl-4">
                    <li>Open Google Account &rarr; <strong>Security</strong> &rarr; enable <strong>2-Step Verification</strong>.</li>
                    <li>Search for <strong>App passwords</strong> in Google Account Security and create one named <span className="font-mono">OutreachWarmup</span>.</li>
                    <li>Copy the 16-character code and paste <span className="font-mono">you@gmail.com,xxxx xxxx xxxx xxxx</span> above.</li>
                    <li>Recommended mix for best deliverability: 60% Gmail + 30% Outlook/Hotmail + 10% Yahoo.</li>
                  </ol>
                )}
              </div>
            </form>

            {/* Right: Connected Seed Pool List */}
            <div className="lg:col-span-3 bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
              <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Warmup Seed Pool ({peers.length})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Stalwart mailboxes send stealth warmup mail here; these seeds check Spam/Primary via IMAP after 15–90m, rescue Spam, and send natural replies.
                  </p>
                </div>
                <button
                  onClick={() => handleProcessEngagements(true)}
                  disabled={isProcessingEngagements}
                  className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 flex items-center gap-1.5"
                >
                  <Activity className={`w-3.5 h-3.5 ${isProcessingEngagements ? 'animate-spin' : ''}`} />
                  {isProcessingEngagements ? 'Checking...' : 'Check Pending IMAP Now'}
                </button>
              </div>

              {peers.length === 0 ? (
                <div className="p-10 text-center flex flex-col items-center gap-2">
                  <Users className="w-7 h-7 text-slate-300" />
                  <div className="text-sm font-semibold text-slate-800">No warmup seed accounts yet</div>
                  <p className="text-xs text-slate-500 max-w-md">
                    Paste your Gmail, Outlook, and Yahoo warmup accounts on the left (even 10–40 accounts work great!) to build real cross-provider trust with Google and Microsoft.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                        <th className="py-3 px-4">Seed Account</th>
                        <th className="py-3 px-4">Provider &amp; Auth</th>
                        <th className="py-3 px-4">Replies Today</th>
                        <th className="py-3 px-4">Last Test</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {peers.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="font-mono font-semibold text-slate-900">{p.email}</div>
                            <div className="text-[11px] text-slate-400">
                              {p.smtp_host || 'auto'}:{p.smtp_port || 465} · IMAP {p.imap_host || 'auto'}:{p.imap_port || 993}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[11px]">
                                {p.provider}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md font-semibold text-[11px] ${
                                  p.has_password
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-amber-50 text-amber-700'
                                }`}
                              >
                                {p.has_password ? 'SMTP+IMAP Ready' : 'No Password'}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4 tabular-nums text-slate-700">
                            <span className="font-semibold">{p.replies_today || 0}</span> / {p.daily_reply_limit || 15}
                          </td>
                          <td className="py-3 px-4 max-w-[180px]">
                            {p.last_test_ok === true ? (
                              <span className="text-emerald-700 font-semibold flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Verified
                              </span>
                            ) : p.last_test_ok === false ? (
                              <span className="text-rose-600 font-medium truncate block" title={p.last_test_message || ''}>
                                {p.last_test_message || 'Failed'}
                              </span>
                            ) : (
                              <span className="text-slate-400">Not tested</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={() => handleToggleSeedEnabled(p)}
                                className={`px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                  p.enabled
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-slate-100 text-slate-500 border-slate-200'
                                }`}
                              >
                                {p.enabled ? 'On' : 'Off'}
                              </button>
                              <button
                                onClick={() => handleTestSeed(p)}
                                disabled={testingSeedId === p.id || !p.has_password}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                              >
                                {testingSeedId === p.id ? 'Testing...' : 'Test'}
                              </button>
                              <button
                                onClick={() => handleDeletePeer(p.id)}
                                className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                title="Delete seed"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: WARMUP RULES ENGINE */}
      {activeTab === 'rules' && (
        <div className="flex flex-col gap-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-blue-600" />
                Deliverability &amp; Warmup Automation Rules
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Every rule below runs live during warmup batches and scheduled cycles. Toggle rules, tune thresholds, or create custom rules.
              </p>
            </div>
            <button
              onClick={() => setShowAddRule((v) => !v)}
              className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {showAddRule ? 'Close Builder' : 'New Warmup Rule'}
            </button>
          </div>

          {showAddRule && (
            <form onSubmit={handleCreateRule} className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col gap-4">
              <h4 className="text-sm font-bold text-slate-900">Create Custom Warmup Rule</h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Rule Name</label>
                  <input
                    type="text"
                    value={newRuleName}
                    onChange={(e) => setNewRuleName(e.target.value)}
                    placeholder="e.g. Strict Failure Guard"
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Trigger Event</label>
                  <select
                    value={newRuleTrigger}
                    onChange={(e) => setNewRuleTrigger(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {Object.entries(TRIGGER_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>{label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Automated Action</label>
                  <select
                    value={newRuleAction}
                    onChange={(e) => setNewRuleAction(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {Object.entries(ACTION_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>{label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Condition Label</label>
                  <input
                    type="text"
                    value={newRuleCondition}
                    onChange={(e) => setNewRuleCondition(e.target.value)}
                    placeholder="e.g. When failure count reaches 2"
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Threshold / Rate Value</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newRuleThreshold}
                    onChange={(e) => setNewRuleThreshold(Number(e.target.value))}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                  <input
                    type="text"
                    value={newRuleDesc}
                    onChange={(e) => setNewRuleDesc(e.target.value)}
                    placeholder="Short note on what this rule protects"
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddRule(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 rounded-xl border border-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRule}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {savingRule ? 'Saving...' : 'Save Rule'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
            {rules.map((rule) => (
              <div key={rule.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{rule.name}</span>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs font-medium text-slate-500">
                      {rule.is_system ? 'Core Engine Rule' : 'Custom Rule'}
                    </span>
                    <span className="text-xs text-slate-400">·</span>
                    <span className={`text-xs font-semibold ${rule.enabled ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {rule.enabled ? 'Active' : 'Disabled'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{rule.description}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>Trigger: <strong className="text-slate-700">{TRIGGER_LABELS[rule.trigger_event] || rule.trigger_event}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Action: <strong className="text-slate-700">{ACTION_LABELS[rule.action_type] || rule.action_type}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">Triggered {rule.times_triggered || 0} time{(rule.times_triggered || 0) === 1 ? '' : 's'}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {['positive_auto_reply', 'gradual_ramp', 'weekend_throttle', 'bounce_circuit_breaker'].includes(rule.rule_key) || !rule.is_system ? (
                    <div className="flex items-center gap-1.5">
                      <label className="text-xs text-slate-500 whitespace-nowrap">
                        {rule.rule_key === 'positive_auto_reply'
                          ? 'Rate %:'
                          : rule.rule_key === 'weekend_throttle'
                          ? 'Reduce %:'
                          : rule.rule_key === 'gradual_ramp'
                          ? '+/day:'
                          : 'Threshold:'}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        defaultValue={rule.threshold_value}
                        onBlur={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isNaN(v) && v !== rule.threshold_value) {
                            handleUpdateRuleThreshold(rule, v);
                          }
                        }}
                        className="w-16 border border-slate-200 rounded-lg px-2 py-1 text-xs font-mono tabular-nums text-slate-800 text-right focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  ) : null}

                  <button
                    onClick={() => handleToggleRule(rule)}
                    role="switch"
                    aria-checked={rule.enabled}
                    aria-label={`Toggle rule ${rule.name}`}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors ${
                      rule.enabled ? 'bg-emerald-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                        rule.enabled ? 'translate-x-4.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>

                  {!rule.is_system && (
                    <button
                      onClick={() => handleDeleteRule(rule)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                      title="Delete custom rule"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: DELIVERABILITY & LIVE DNS AUDIT */}
      {activeTab === 'dns' && (
        <div className="flex flex-col gap-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-600" />
              Live Sender Domain Authentication Audit (MX · SPF · DMARC · DKIM)
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Queries live public DNS records for your sending domain to verify deliverability readiness before scaling warmup or cold outreach volume.
            </p>

            <div className="mt-4 flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={dnsDomainInput}
                onChange={(e) => setDnsDomainInput(e.target.value)}
                placeholder="myclass.website"
                className="flex-1 border border-slate-300 rounded-xl px-3.5 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                onClick={() => handleRunDnsAudit()}
                disabled={isCheckingDns}
                className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2 rounded-xl text-xs flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isCheckingDns ? 'animate-spin' : ''}`} />
                {isCheckingDns ? 'Auditing DNS...' : 'Run Live DNS Audit'}
              </button>
            </div>

            {connectedDomains.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Connected domains:</span>
                {connectedDomains.map((dom) => (
                  <button
                    key={dom}
                    onClick={() => handleRunDnsAudit(dom)}
                    className="font-mono font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    {dom}
                  </button>
                ))}
              </div>
            )}
          </div>

          {!dnsResult ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center flex flex-col items-center gap-2">
              <ShieldCheck className="w-8 h-8 text-slate-300" />
              <div className="text-sm font-semibold text-slate-800">No DNS audit run yet</div>
              <p className="text-xs text-slate-500 max-w-md">
                Click &ldquo;Run Live DNS Audit&rdquo; above to inspect MX routing, SPF alignment, DMARC enforcement, and DKIM public keys for your sending domain.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-slate-900 font-mono">{dnsResult.domain}</div>
                  <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Checked {new Date(dnsResult.checkedAt).toLocaleTimeString()} · Resolved in {dnsResult.latencyMs}ms
                  </div>
                </div>
                <div className="text-right">
                  <div className={`text-2xl font-bold tabular-nums ${dnsResult.score >= 75 ? 'text-emerald-700' : dnsResult.score >= 50 ? 'text-amber-600' : 'text-rose-600'}`}>
                    {dnsResult.score} / 100
                  </div>
                  <div className="text-xs text-slate-500">DNS Auth Score</div>
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {[
                  {
                    key: 'mx',
                    title: 'MX (Mail Exchange)',
                    status: dnsResult.mx.status,
                    value: dnsResult.mx.records.length > 0 ? dnsResult.mx.records.join(' · ') : 'No MX record published',
                    rec: dnsResult.mx.recommendation
                  },
                  {
                    key: 'spf',
                    title: 'SPF (Sender Policy Framework)',
                    status: dnsResult.spf.status,
                    value: dnsResult.spf.record || 'No SPF TXT record found',
                    rec: dnsResult.spf.recommendation
                  },
                  {
                    key: 'dmarc',
                    title: 'DMARC (_dmarc policy)',
                    status: dnsResult.dmarc.status,
                    value: dnsResult.dmarc.record || 'No DMARC TXT record found at _dmarc.' + dnsResult.domain,
                    rec: dnsResult.dmarc.recommendation
                  },
                  {
                    key: 'dkim',
                    title: `DKIM (${dnsResult.dkim.selectorFound ? `selector: ${dnsResult.dkim.selectorFound}` : 'common selectors checked'})`,
                    status: dnsResult.dkim.status,
                    value: dnsResult.dkim.record || `Checked selectors: ${dnsResult.dkim.selectorsChecked.join(', ')}`,
                    rec: dnsResult.dkim.recommendation
                  }
                ].map((row) => (
                  <div key={row.key} className="p-5 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {row.status === 'pass' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertCircle className={`w-4 h-4 shrink-0 ${row.status === 'warn' ? 'text-amber-500' : 'text-rose-600'}`} />
                        )}
                        <span className="text-sm font-bold text-slate-900">{row.title}</span>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          row.status === 'pass' ? 'text-emerald-700' : row.status === 'warn' ? 'text-amber-700' : 'text-rose-700'
                        }`}
                      >
                        {row.status === 'pass' ? 'Verified' : row.status === 'warn' ? 'Needs Attention' : 'Missing'}
                      </span>
                    </div>
                    <div className="font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-700 break-all">
                      {row.value}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                      <span>{row.rec}</span>
                      {row.status !== 'pass' && (
                        <button
                          onClick={() => copySnippet(row.key, row.rec)}
                          className="text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          {copiedKey === row.key ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedKey === row.key ? 'Copied' : 'Copy Fix'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: TEMPLATES & SEED PEERS */}
      {activeTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left 2 cols: Spintax Conversation Templates */}
          <div className="lg:col-span-2 flex flex-col gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-600" />
                  Spintax Warmup Conversation Templates
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Every warmup send picks a randomized template and expands {'{option A|option B}'} spintax so ISPs see natural, unique conversations.
                </p>
              </div>
              <button
                onClick={() => setShowAddTemplate((v) => !v)}
                className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {showAddTemplate ? 'Close' : 'Add Template'}
              </button>
            </div>

            {showAddTemplate && (
              <form onSubmit={handleCreateTemplate} className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Template Name</label>
                    <input
                      type="text"
                      value={tplName}
                      onChange={(e) => setTplName(e.target.value)}
                      placeholder="e.g. Partner Check-In"
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                    <select
                      value={tplCategory}
                      onChange={(e) => setTplCategory(e.target.value)}
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 bg-white"
                    >
                      <option value="general">General</option>
                      <option value="operations">Operations</option>
                      <option value="academic">Academic</option>
                      <option value="sales">Sales</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Subject Template (supports spintax)</label>
                  <input
                    type="text"
                    value={tplSubject}
                    onChange={(e) => setTplSubject(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-900"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Warmup Message Body</label>
                  <textarea
                    rows={4}
                    value={tplBody}
                    onChange={(e) => setTplBody(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-900"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Auto-Reply Body</label>
                  <textarea
                    rows={3}
                    value={tplReply}
                    onChange={(e) => setTplReply(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-900"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setShowAddTemplate(false)} className="px-3.5 py-2 text-xs font-semibold text-slate-600 border border-slate-200 rounded-xl cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl cursor-pointer">
                    Save Template
                  </button>
                </div>
              </form>
            )}

            <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
              {templates.map((tpl) => {
                const spun = previewMap[tpl.id];
                return (
                  <div key={tpl.id} className="p-5 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{tpl.name}</span>
                        <span className="text-xs text-slate-400">·</span>
                        <span className="text-xs text-slate-500 capitalize">{tpl.category}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() =>
                            setPreviewMap((prev) => ({
                              ...prev,
                              [tpl.id]: {
                                subject: previewSpintax(tpl.subject_template),
                                body: previewSpintax(tpl.body_template),
                                reply: previewSpintax(tpl.reply_template)
                              }
                            }))
                          }
                          className="text-xs font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Test Spin
                        </button>
                        {templates.length > 1 && (
                          <button
                            onClick={() => handleDeleteTemplate(tpl.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Delete template"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="text-xs text-slate-700">
                      <span className="font-semibold text-slate-500">Subject:</span>{' '}
                      <span className="font-mono">{spun ? spun.subject : tpl.subject_template}</span>
                    </div>
                    <div className="text-xs text-slate-600 whitespace-pre-line bg-slate-50 border border-slate-100 rounded-xl p-3">
                      {spun ? spun.body : tpl.body_template}
                    </div>
                    <div className="text-xs text-slate-500 whitespace-pre-line">
                      <span className="font-semibold text-emerald-700">Auto-Reply:</span>{' '}
                      {spun ? spun.reply : tpl.reply_template}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right col: Peer Network & External Seed Addresses */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col gap-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-600" />
                Warmup Peer Pool
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Internal Stalwart inboxes exchange mail automatically. Add external Gmail, Outlook, or Yahoo seed addresses to broaden cross-provider reputation.
              </p>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <div className="text-xs font-semibold text-slate-700 mb-2">Internal Mailboxes ({inboxes.length})</div>
              <div className="flex flex-col gap-1.5">
                {inboxes.map((ib) => (
                  <div key={ib.email} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-0">
                    <span className="font-mono text-slate-800 truncate">{ib.email}</span>
                    <span className={`font-semibold shrink-0 ml-2 ${ib.enabled ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {ib.enabled ? 'Active' : 'Paused'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleAddPeer} className="border-t border-slate-100 pt-3 flex flex-col gap-2.5">
              <div className="text-xs font-semibold text-slate-700">Add External Seed Peer</div>
              <input
                type="email"
                value={peerEmailInput}
                onChange={(e) => setPeerEmailInput(e.target.value)}
                placeholder="seed.inbox@gmail.com"
                className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-900"
                required
              />
              <input
                type="text"
                value={peerLabelInput}
                onChange={(e) => setPeerLabelInput(e.target.value)}
                placeholder="Label (e.g. Gmail Seed 1)"
                className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900"
              />
              <button
                type="submit"
                disabled={addingPeer}
                className="w-full bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2 rounded-xl text-xs cursor-pointer disabled:opacity-50"
              >
                {addingPeer ? 'Adding...' : 'Add Seed Peer'}
              </button>
            </form>

            <div className="border-t border-slate-100 pt-3">
              <div className="text-xs font-semibold text-slate-700 mb-2">External Seed Peers ({peers.length})</div>
              {peers.length === 0 ? (
                <p className="text-xs text-slate-400">No external seed addresses added yet.</p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {peers.map((p) => (
                    <div key={p.id} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-0">
                      <div className="min-w-0">
                        <div className="font-mono text-slate-800 truncate">{p.email}</div>
                        <div className="text-slate-400">{p.provider} · {p.label}</div>
                      </div>
                      <button
                        onClick={() => handleDeletePeer(p.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                        title="Remove peer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: ACTIVITY LOGS */}
      {activeTab === 'logs' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {[
                { id: 'all', label: 'All' },
                { id: 'warmup_send', label: 'Sent' },
                { id: 'warmup_reply', label: 'Replies' },
                { id: 'spam_rescue', label: 'Spam Rescues' },
                { id: 'rule_triggered', label: 'Rules' },
                { id: 'error', label: 'Errors' }
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setLogFilter(f.id as any)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                    logFilter === f.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 w-full md:w-auto">
              <div className="relative flex-1 md:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Search inbox or detail..."
                  className="w-full border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900"
                />
              </div>
              {logs.length > 0 && (
                <button
                  onClick={handleClearLogs}
                  className="px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 border border-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  Clear Logs
                </button>
              )}
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-10 text-center flex flex-col items-center gap-2">
              <Send className="w-7 h-7 text-slate-300" />
              <div className="text-sm font-semibold text-slate-800">No warmup activity recorded yet</div>
              <p className="text-xs text-slate-500">
                Click &ldquo;Run Warmup Batch&rdquo; or enable the Auto-Run scheduler to log real SMTP sends, replies, and IMAP spam rescues.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">From / To</th>
                    <th className="py-3 px-4">Subject &amp; Detail</th>
                    <th className="py-3 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {new Date(l.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap capitalize">
                        {l.action_type.replace(/_/g, ' ')}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">
                        <div>{l.from_email}</div>
                        {l.to_email && l.to_email !== '-' && <div className="text-slate-400">&rarr; {l.to_email}</div>}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{l.subject}</div>
                        {l.detail && <div className="text-slate-500 mt-0.5">{l.detail}</div>}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            l.status === 'success'
                              ? 'text-emerald-700'
                              : l.status === 'failed'
                              ? 'text-rose-600'
                              : 'text-amber-600'
                          }`}
                        >
                          {l.status === 'success' ? 'Success' : l.status === 'failed' ? 'Failed' : 'Skipped'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PER-INBOX WARMUP CONFIGURATION MODAL */}
      {editingInbox && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveInboxConfig}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-xl flex flex-col"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Warmup Rules · {editingInbox.email}</h3>
                <p className="text-xs text-slate-500">Fine-tune daily ramp-up, reply rates, sending hours, and IMAP protection.</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingInbox(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 flex flex-col gap-5 text-xs">
              {/* Volume & Ramp */}
              <div>
                <h4 className="font-bold text-slate-900 mb-3">Volume &amp; Ramp-Up Schedule</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-slate-600 font-medium mb-1">Start Volume</label>
                    <input
                      type="number"
                      min={1}
                      max={5000}
                      value={editingInbox.start_volume}
                      onChange={(e) => setEditingInbox({ ...editingInbox, start_volume: Number(e.target.value) })}
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 tabular-nums text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-medium mb-1">Ramp (+/day)</label>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={editingInbox.daily_ramp_increment}
                      onChange={(e) => setEditingInbox({ ...editingInbox, daily_ramp_increment: Number(e.target.value) })}
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 tabular-nums text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-medium mb-1">Today Target</label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={editingInbox.current_daily_target}
                      onChange={(e) => setEditingInbox({ ...editingInbox, current_daily_target: Number(e.target.value) })}
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 tabular-nums text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-medium mb-1">Max Daily Cap</label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={editingInbox.daily_limit}
                      onChange={(e) => setEditingInbox({ ...editingInbox, daily_limit: Number(e.target.value) })}
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 tabular-nums text-slate-900"
                    />
                  </div>
                </div>
              </div>

              {/* Engagement & Timing */}
              <div className="border-t border-slate-100 pt-4">
                <h4 className="font-bold text-slate-900 mb-3">Engagement Rates &amp; Delays</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex justify-between mb-1">
                      <label className="text-slate-600 font-medium">Target Reply Rate</label>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">{editingInbox.reply_rate_pct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={editingInbox.reply_rate_pct}
                      onChange={(e) => setEditingInbox({ ...editingInbox, reply_rate_pct: Number(e.target.value) })}
                      className="w-full accent-blue-600 cursor-pointer"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <label className="text-slate-600 font-medium">Read / Open Rate</label>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">{editingInbox.open_rate_pct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={editingInbox.open_rate_pct}
                      onChange={(e) => setEditingInbox({ ...editingInbox, open_rate_pct: Number(e.target.value) })}
                      className="w-full accent-blue-600 cursor-pointer"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
                  <div>
                    <label className="block text-slate-600 font-medium mb-1">Window Start</label>
                    <input
                      type="time"
                      value={editingInbox.send_window_start}
                      onChange={(e) => setEditingInbox({ ...editingInbox, send_window_start: e.target.value })}
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-medium mb-1">Window End</label>
                    <input
                      type="time"
                      value={editingInbox.send_window_end}
                      onChange={(e) => setEditingInbox({ ...editingInbox, send_window_end: e.target.value })}
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-medium mb-1">Min Delay (min)</label>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={editingInbox.min_delay_minutes}
                      onChange={(e) => setEditingInbox({ ...editingInbox, min_delay_minutes: Number(e.target.value) })}
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-medium mb-1">Max Delay (min)</label>
                    <input
                      type="number"
                      min={1}
                      max={240}
                      value={editingInbox.max_delay_minutes}
                      onChange={(e) => setEditingInbox({ ...editingInbox, max_delay_minutes: Number(e.target.value) })}
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <div>
                    <label className="block text-slate-600 font-medium mb-1">Timezone</label>
                    <select
                      value={editingInbox.timezone}
                      onChange={(e) => setEditingInbox({ ...editingInbox, timezone: e.target.value })}
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 bg-white"
                    >
                      {TIMEZONES.map((tz) => (
                        <option key={tz} value={tz}>{tz}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 font-medium mb-1">Custom Warmup Filter Tag</label>
                    <input
                      type="text"
                      value={editingInbox.warmup_tag}
                      onChange={(e) => setEditingInbox({ ...editingInbox, warmup_tag: e.target.value })}
                      placeholder="OSW"
                      maxLength={20}
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 font-mono uppercase"
                    />
                  </div>
                </div>
              </div>

              {/* IMAP Protection Checkboxes */}
              <div className="border-t border-slate-100 pt-4">
                <h4 className="font-bold text-slate-900 mb-3">IMAP Protection &amp; Behavior</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-start gap-2.5 p-3 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={editingInbox.move_from_spam}
                      onChange={(e) => setEditingInbox({ ...editingInbox, move_from_spam: e.target.checked })}
                      className="mt-0.5 accent-blue-600"
                    />
                    <span>
                      <span className="font-semibold text-slate-900 block">Auto-Rescue from Spam / Junk</span>
                      <span className="text-slate-500">Moves warmup messages found in Spam back to Primary INBOX.</span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={editingInbox.mark_important}
                      onChange={(e) => setEditingInbox({ ...editingInbox, mark_important: e.target.checked })}
                      className="mt-0.5 accent-blue-600"
                    />
                    <span>
                      <span className="font-semibold text-slate-900 block">Mark Important &amp; Read</span>
                      <span className="text-slate-500">Applies \Seen and \Flagged IMAP flags to build positive signals.</span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={editingInbox.weekdays_only}
                      onChange={(e) => setEditingInbox({ ...editingInbox, weekdays_only: e.target.checked })}
                      className="mt-0.5 accent-blue-600"
                    />
                    <span>
                      <span className="font-semibold text-slate-900 block">Weekdays Only (Mon–Fri)</span>
                      <span className="text-slate-500">Pauses warmup completely on Saturdays and Sundays.</span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={editingInbox.auto_archive_warmup}
                      onChange={(e) => setEditingInbox({ ...editingInbox, auto_archive_warmup: e.target.checked })}
                      className="mt-0.5 accent-blue-600"
                    />
                    <span>
                      <span className="font-semibold text-slate-900 block">Stealth DB Tracking</span>
                      <span className="text-slate-500">Zero warmup headers or tags — threads tracked invisibly by Message-ID.</span>
                    </span>
                  </label>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2 bg-slate-50 rounded-b-2xl">
              <button
                type="button"
                onClick={() => setEditingInbox(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 bg-white rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingInbox}
                className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl cursor-pointer disabled:opacity-50"
              >
                {savingInbox ? 'Saving...' : 'Save Warmup Rules'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
