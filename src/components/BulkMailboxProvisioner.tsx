import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Folder,
  FolderPlus,
  RefreshCw,
  Rocket,
  Server,
  Sparkles,
  Stethoscope,
  Upload,
  Users
} from 'lucide-react';

interface ParsedMailboxRow {
  email: string;
  password: string;
  senderName: string;
  dailyLimit: number;
}

interface StalwartStatusResponse {
  success: boolean;
  configured: boolean;
  adminUrl: string;
  authLabel: string;
  urlError: string | null;
  envMailboxCount: number;
  hasDefaultBulkPassword: boolean;
  defaultDailyLimit: number;
  lastEnvSyncSummary?: {
    total: number;
    createdInStalwart: number;
    alreadyInStalwart: number;
    stalwartErrors: number;
    createdInApp: number;
    updatedInApp: number;
    stalwartMode: string;
    ranAt: string;
  } | null;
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
  updatedInStalwart?: number;
  alreadyInStalwart: number;
  stalwartErrors: number;
  createdInApp: number;
  updatedInApp: number;
  appErrors: number;
  stalwartMode: string;
  ranAt: string;
  results: BulkProvisionResultItem[];
}

interface BulkMailboxProvisionerProps {
  onProvisionComplete: () => Promise<void> | void;
  onToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  defaultSmtpHost?: string;
  inboxFolders?: Array<{ id: number; name: string; color: string; inboxCount: number }>;
  onCreateFolder?: (name: string) => Promise<number | null>;
  existingEmails?: string[];
}

const REALISTIC_FIRST_NAMES = [
  'alex', 'emma', 'oliver', 'sophia', 'james', 'mia', 'benjamin', 'amelia', 'henry', 'charlotte',
  'elijah', 'harper', 'william', 'evelyn', 'mason', 'abigail', 'logan', 'ella', 'jacob', 'scarlett',
  'michael', 'aria', 'alexander', 'layla', 'sebastian', 'riley', 'jack', 'zoey', 'aiden', 'nora',
  'owen', 'lily', 'samuel', 'eleanor', 'matthew', 'hannah', 'joseph', 'lillian', 'levi', 'addison',
  'mateo', 'aubrey', 'david', 'ellie', 'john', 'stella', 'wyatt', 'natalie', 'carter', 'zoe',
  'julian', 'leah', 'luke', 'hazel', 'grayson', 'violet', 'isaac', 'aurora', 'jayden', 'savannah',
  'theodore', 'audrey', 'gabriel', 'brooklyn', 'anthony', 'bella', 'dylan', 'claire', 'leo', 'skylar',
  'lincoln', 'lucy', 'jaxon', 'paisley', 'asher', 'everly', 'christopher', 'anna', 'josiah', 'caroline',
  'andrew', 'nova', 'thomas', 'genesis', 'joshua', 'emilia', 'ezra', 'kennedy', 'hudson', 'samantha',
  'charles', 'maya', 'caleb', 'willow', 'isaiah', 'kinsley', 'ryan', 'naomi', 'nathan', 'aaliyah',
  'adrian', 'elena', 'christian', 'sarah', 'maverick', 'ariana', 'colton', 'allison', 'elias', 'gabriella',
  'aaron', 'alice', 'eli', 'madelyn', 'landon', 'cora', 'jonathan', 'ruby', 'nolan', 'eva'
];

const REALISTIC_LAST_NAMES = [
  'morgan', 'reed', 'brooks', 'bennett', 'hayes', 'parker', 'foster', 'ellis', 'cole', 'sullivan',
  'turner', 'collins', 'stewart', 'morris', 'rogers', 'cook', 'bell', 'murphy', 'bailey', 'rivera',
  'cooper', 'richardson', 'cox', 'howard', 'ward', 'torres', 'peterson', 'gray', 'ramirez', 'watson',
  'sanders', 'price', 'wood', 'barnes', 'ross', 'henderson', 'coleman', 'jenkins', 'perry', 'powell',
  'long', 'patterson', 'hughes', 'flores', 'butler', 'simmons', 'bryant', 'griffin', 'russell', 'hayes',
  'myers', 'ford', 'hamilton', 'graham', 'wallace', 'woods', 'west', 'jordan', 'owens', 'reynolds'
];

function generateSecurePassword(length = 14): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const arr = new Uint32Array(length);
  window.crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length]).join('');
}

function titleCaseName(email: string): string {
  const local = email.split('@')[0] || 'Outreach';
  return (
    local
      .split(/[._-]+/)
      .filter(Boolean)
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
      .join(' ') || 'Outreach Studio'
  );
}

function parseRawMailboxLines(raw: string, defaultPassword: string, defaultLimit: number): ParsedMailboxRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  const seen = new Map<string, ParsedMailboxRow>();
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    // Skip CSV header line if present
    if (idx === 0 && /^email[\s,|;:]/i.test(line)) continue;

    let parts: string[];
    if (line.includes(',')) {
      parts = line.split(',').map((p) => p.trim().replace(/^["']|["']$/g, ''));
    } else if (line.includes('|')) {
      parts = line.split('|').map((p) => p.trim());
    } else if (line.includes(';')) {
      parts = line.split(';').map((p) => p.trim());
    } else if (line.includes(':')) {
      parts = line.split(':').map((p) => p.trim());
    } else {
      parts = [line];
    }

    const email = (parts[0] || '').toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;

    const password = (parts[1] || defaultPassword || '').trim();
    const senderName = (parts[2] || '').trim() || titleCaseName(email);
    const parsedLimit = Number(parts[3]);
    const dailyLimit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(50000, Math.floor(parsedLimit)) : defaultLimit;

    seen.set(email, { email, password, senderName, dailyLimit });
  }
  return Array.from(seen.values());
}

export const BulkMailboxProvisioner: React.FC<BulkMailboxProvisionerProps> = ({
  onProvisionComplete,
  onToast,
  defaultSmtpHost = 'mail.myclass.website',
  inboxFolders = [],
  onCreateFolder,
  existingEmails = []
}) => {
  const [activeTab, setActiveTab] = useState<'csv' | 'generate' | 'env'>('csv');
  const [status, setStatus] = useState<StalwartStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  const [testingStalwart, setTestingStalwart] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; domains?: string[] } | null>(null);
  const [stalwartExistingEmails, setStalwartExistingEmails] = useState<string[]>([]);
  const [syncingEnv, setSyncingEnv] = useState(false);

  // CSV / Paste state
  const [rawInput, setRawInput] = useState('');
  const [defaultPassword, setDefaultPassword] = useState('');
  const [showDefaultPassword, setShowDefaultPassword] = useState(false);
  const [defaultDailyLimit, setDefaultDailyLimit] = useState(30);
  const [smtpHost, setSmtpHost] = useState(defaultSmtpHost);
  const [smtpPort, setSmtpPort] = useState(587);
  const [createInStalwart, setCreateInStalwart] = useState(true);
  const [skipExisting, setSkipExisting] = useState(true);
  const [syncExistingPasswords, setSyncExistingPasswords] = useState(true);
  const [autoCreateDomains, setAutoCreateDomains] = useState(true);
  const [targetFolderId, setTargetFolderId] = useState<string>('');
  const [showQuickFolderInput, setShowQuickFolderInput] = useState(false);
  const [quickFolderName, setQuickFolderName] = useState('');
  const [creatingQuickFolder, setCreatingQuickFolder] = useState(false);
  const [movingResultsToFolder, setMovingResultsToFolder] = useState(false);

  // Auto-generator state
  const [genDomain, setGenDomain] = useState('myclass.website');
  const [genCount, setGenCount] = useState(25);
  const [genStyle, setGenStyle] = useState<'first_last' | 'names' | 'prefix'>('first_last');
  const [genPrefix, setGenPrefix] = useState('outreach');
  const [genPasswordMode, setGenPasswordMode] = useState<'shared' | 'unique'>('shared');
  const [genSharedPassword, setGenSharedPassword] = useState('');

  // Merged set of all known existing email addresses (App DB + Stalwart)
  const existingEmailSet = useMemo(() => {
    const set = new Set<string>();
    for (const em of existingEmails) {
      const clean = String(em || '').trim().toLowerCase();
      if (clean) set.add(clean);
    }
    for (const em of stalwartExistingEmails) {
      const clean = String(em || '').trim().toLowerCase();
      if (clean) set.add(clean);
    }
    return set;
  }, [existingEmails, stalwartExistingEmails]);

  // Provisioning execution state
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [provisionSummary, setProvisionSummary] = useState<BulkProvisionSummary | null>(null);

  const handleQuickCreateFolder = async () => {
    const trimmed = quickFolderName.trim();
    if (!trimmed) {
      onToast('Enter a folder name first (e.g. Campaign A - 15 Inboxes).', 'warning');
      return;
    }
    setCreatingQuickFolder(true);
    try {
      let newId: number | null = null;
      if (onCreateFolder) {
        newId = await onCreateFolder(trimmed);
      } else {
        const res = await fetch('/api/inbox-folders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: trimmed, color: 'blue' })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Could not create folder');
        newId = Number(data.folder?.id) || null;
        await onProvisionComplete();
      }
      if (newId) {
        setTargetFolderId(String(newId));
        setQuickFolderName('');
        setShowQuickFolderInput(false);
      }
    } catch (err: any) {
      onToast(err.message || 'Could not create folder', 'error');
    } finally {
      setCreatingQuickFolder(false);
    }
  };

  const handleMoveResultsToFolder = async (folderIdStr: string) => {
    if (!provisionSummary || provisionSummary.results.length === 0) return;
    const emails = provisionSummary.results.filter((r) => r.appStatus !== 'error').map((r) => r.email);
    if (emails.length === 0) return;
    setMovingResultsToFolder(true);
    try {
      const res = await fetch('/api/accounts/assign-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emails,
          folderId: folderIdStr ? Number(folderIdStr) : null
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to move mailboxes');
      await onProvisionComplete();
      onToast(data.message || `Moved ${emails.length} mailbox(es) to folder.`, 'success');
    } catch (err: any) {
      onToast(err.message || 'Could not move mailboxes to folder', 'error');
    } finally {
      setMovingResultsToFolder(false);
    }
  };

  const fetchStalwartStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/stalwart/status');
      const data = await res.json();
      if (data.success) {
        setStatus(data);
        if (data.defaultDailyLimit) {
          setDefaultDailyLimit(data.defaultDailyLimit);
        }
      }
    } catch {
      // ignore
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    fetchStalwartStatus();
  }, []);

  const parsedRows = useMemo(
    () => parseRawMailboxLines(rawInput, defaultPassword, defaultDailyLimit),
    [rawInput, defaultPassword, defaultDailyLimit]
  );

  const missingPasswordCount = useMemo(
    () => parsedRows.filter((r) => !r.password && !status?.hasDefaultBulkPassword).length,
    [parsedRows, status?.hasDefaultBulkPassword]
  );

  const existingInQueueCount = useMemo(
    () => parsedRows.filter((r) => existingEmailSet.has(r.email.toLowerCase())).length,
    [parsedRows, existingEmailSet]
  );

  const handleRemoveExistingDuplicates = () => {
    const freshRows = parsedRows.filter((r) => !existingEmailSet.has(r.email.toLowerCase()));
    const removed = parsedRows.length - freshRows.length;
    setRawInput(freshRows.map((r) => `${r.email},${r.password},${r.senderName},${r.dailyLimit}`).join('\n'));
    onToast(`Removed ${removed} already-existing mailbox(es) from the queue.`, 'info');
  };

  const handleTestStalwart = async () => {
    setTestingStalwart(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/stalwart/test', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        if (Array.isArray(data.existingEmails)) {
          setStalwartExistingEmails(data.existingEmails);
        }
        setTestResult({ ok: true, message: data.message, domains: data.domains });
        onToast(data.message, 'success');
      } else {
        setTestResult({ ok: false, message: data.error || 'Connection failed' });
        onToast(data.error || 'Could not connect to Stalwart Admin API', 'error');
      }
    } catch (err: any) {
      setTestResult({ ok: false, message: err.message || 'Network error' });
      onToast(err.message || 'Network error testing Stalwart', 'error');
    } finally {
      setTestingStalwart(false);
    }
  };

  const handleSyncEnvNow = async () => {
    setSyncingEnv(true);
    setProvisionSummary(null);
    try {
      const res = await fetch('/api/stalwart/sync-env', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Sync failed');
      }
      setProvisionSummary(data);
      await fetchStalwartStatus();
      await onProvisionComplete();
      onToast(
        `Synced ${data.total} mailbox(es) from Dokploy .env (Stalwart: +${data.createdInStalwart} created, ${data.alreadyInStalwart} existing | App: +${data.createdInApp} created, ${data.updatedInApp} updated).`,
        data.stalwartErrors > 0 || data.appErrors > 0 ? 'warning' : 'success'
      );
    } catch (err: any) {
      onToast(err.message || 'Could not sync .env mailboxes', 'error');
    } finally {
      setSyncingEnv(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setRawInput(content);
      onToast(`Loaded ${file.name} into bulk queue.`, 'info');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDownloadSampleCsv = () => {
    const sample = [
      'email,password,senderName,dailyLimit',
      'alex@myclass.website,StrongPass123!,Alex,30',
      'emma@myclass.website,StrongPass123!,Emma,30',
      'oliver@myclass.website,StrongPass123!,Oliver,30'
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bulk-mailboxes-sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadCurrentCsv = () => {
    if (parsedRows.length === 0) return;
    const csv = [
      'email,password,senderName,dailyLimit',
      ...parsedRows.map((r) => `${r.email},${r.password},${r.senderName},${r.dailyLimit}`)
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mailboxes-${parsedRows.length}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Exported ${parsedRows.length} mailbox credentials to CSV.`, 'success');
  };

  const handleGenerateMailboxes = () => {
    const cleanDomain = genDomain.trim().toLowerCase().replace(/^@+/, '');
    if (!cleanDomain || !cleanDomain.includes('.')) {
      onToast('Enter a valid domain (e.g. myclass.website).', 'warning');
      return;
    }
    const count = Math.max(1, Math.min(200, Number(genCount) || 10));
    const sharedPass = (genSharedPassword || defaultPassword || generateSecurePassword(14)).trim();
    if (genPasswordMode === 'shared' && !genSharedPassword && !defaultPassword) {
      setGenSharedPassword(sharedPass);
      setDefaultPassword(sharedPass);
    }

    const usedInBatch = new Set<string>(existingEmailSet);
    const lines: string[] = [];
    const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

    const tryPush = (local: string, displayName: string): boolean => {
      const email = `${local.toLowerCase()}@${cleanDomain}`;
      if (usedInBatch.has(email)) return false;
      usedInBatch.add(email);
      const pass = genPasswordMode === 'unique' ? generateSecurePassword(14) : sharedPass;
      lines.push(`${email},${pass},${displayName},${defaultDailyLimit}`);
      return true;
    };

    if (genStyle === 'prefix') {
      const cleanPrefix = (genPrefix || 'sender').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'sender';
      let num = 1;
      let guard = 0;
      while (lines.length < count && guard < 10000) {
        guard++;
        tryPush(`${cleanPrefix}${num}`, `${cap(cleanPrefix)} ${num}`);
        num++;
      }
    } else if (genStyle === 'first_last') {
      // Deterministic-free shuffled order across 7,200+ unique First.Last pairs, skipping all existing addresses
      const totalPairs = REALISTIC_FIRST_NAMES.length * REALISTIC_LAST_NAMES.length;
      const startOffset = Math.floor(Math.random() * totalPairs);
      for (let step = 0; step < totalPairs && lines.length < count; step++) {
        const idx = (startOffset + step * 17) % totalPairs;
        const fName = REALISTIC_FIRST_NAMES[idx % REALISTIC_FIRST_NAMES.length];
        const lName = REALISTIC_LAST_NAMES[Math.floor(idx / REALISTIC_FIRST_NAMES.length) % REALISTIC_LAST_NAMES.length];
        tryPush(`${fName}.${lName}`, `${cap(fName)} ${cap(lName)}`);
      }
      // Fallback if all 7,200+ pairs are somehow already taken
      let suffix = 2;
      while (lines.length < count && suffix < 500) {
        const fName = REALISTIC_FIRST_NAMES[lines.length % REALISTIC_FIRST_NAMES.length];
        const lName = REALISTIC_LAST_NAMES[suffix % REALISTIC_LAST_NAMES.length];
        tryPush(`${fName}.${lName}${suffix}`, `${cap(fName)} ${cap(lName)}`);
        suffix++;
      }
    } else {
      // Realistic First Names: first try all unused plain first names, then unused first.last pairs (never colliding with existing)
      for (let i = 0; i < REALISTIC_FIRST_NAMES.length && lines.length < count; i++) {
        const baseName = REALISTIC_FIRST_NAMES[i];
        tryPush(baseName, cap(baseName));
      }
      const totalPairs = REALISTIC_FIRST_NAMES.length * REALISTIC_LAST_NAMES.length;
      for (let step = 0; step < totalPairs && lines.length < count; step++) {
        const fName = REALISTIC_FIRST_NAMES[step % REALISTIC_FIRST_NAMES.length];
        const lName = REALISTIC_LAST_NAMES[Math.floor(step / REALISTIC_FIRST_NAMES.length) % REALISTIC_LAST_NAMES.length];
        tryPush(`${fName}.${lName}`, `${cap(fName)} ${cap(lName)}`);
      }
    }

    setRawInput(lines.join('\n'));
    setActiveTab('csv');
    onToast(
      `Generated ${lines.length} brand-new unique mailbox(es) for ${cleanDomain} (automatically skipped ${existingEmailSet.size} existing address(es)).`,
      'success'
    );
  };

  const handleRunBulkProvision = async () => {
    if (parsedRows.length === 0) {
      onToast('Add or generate at least one valid email address first.', 'warning');
      return;
    }
    if (missingPasswordCount > 0) {
      onToast(`${missingPasswordCount} mailbox(es) are missing a password. Enter a Default Password or include passwords in your CSV.`, 'warning');
      return;
    }
    if (createInStalwart && status && !status.configured) {
      onToast('Stalwart Admin credentials are not set in Dokploy .env yet. Uncheck "Create in Stalwart" to import into App only, or add STALWART_ADMIN_PASS in Dokploy.', 'warning');
      return;
    }

    setIsProvisioning(true);
    setProvisionSummary(null);
    try {
      const res = await fetch('/api/accounts/bulk-provision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mailboxes: parsedRows,
          defaultPassword: defaultPassword.trim() || undefined,
          defaultDailyLimit,
          createInStalwart,
          skipExisting,
          syncExistingPasswords: !skipExisting && syncExistingPasswords,
          autoCreateDomains,
          smtpHost: smtpHost.trim() || defaultSmtpHost,
          smtpPort,
          securityMode: smtpPort === 465 ? 'SSL/TLS' : 'STARTTLS',
          imapHost: smtpHost.trim() || defaultSmtpHost,
          imapPort: 993,
          folderId: targetFolderId ? Number(targetFolderId) : null
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Bulk provisioning failed');
      }
      setProvisionSummary(data);
      await fetchStalwartStatus();
      await onProvisionComplete();
      onToast(
        `Processed ${data.total} mailbox(es): Stalwart (+${data.createdInStalwart} created, ${data.updatedInStalwart || 0} password synced, ${data.alreadyInStalwart} existing${data.stalwartErrors ? `, ${data.stalwartErrors} errors` : ''}) · App (+${data.createdInApp} created, ${data.updatedInApp} updated).`,
        data.stalwartErrors > 0 || data.appErrors > 0 ? 'warning' : 'success'
      );
    } catch (err: any) {
      onToast(err.message || 'Bulk provisioning error', 'error');
    } finally {
      setIsProvisioning(false);
    }
  };

  const dokployEnvSnippet = [
    `STALWART_ADMIN_URL=https://${defaultSmtpHost}`,
    `# Recommended for Stalwart v1.0: generate in Stalwart WebUI -> Account -> Credentials -> API Keys`,
    `STALWART_ADMIN_TOKEN=API_YOUR_GENERATED_KEY_HERE`,
    `# (Or use Basic Auth instead of STALWART_ADMIN_TOKEN:)`,
    `# STALWART_ADMIN_USER=admin`,
    `# STALWART_ADMIN_PASS=YOUR_STALWART_ADMIN_PASSWORD`,
    `BULK_MAILBOX_DEFAULT_PASS=SharedStrongMailboxPass2026!`,
    `BULK_MAILBOX_DAILY_LIMIT=30`,
    `BULK_MAILBOXES=alex@myclass.website,emma@myclass.website,oliver@myclass.website`
  ].join('\n');

  return (
    <div className="border border-indigo-200 bg-indigo-50/35 rounded-2xl p-5 flex flex-col gap-4">
      {/* Header & Stalwart Admin Connection Status */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-indigo-100">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Rocket className="w-4 h-4 text-indigo-600" />
              Automatic Bulk Mailbox Creator (Stalwart + Outreach Studio)
            </h4>
            {status?.configured ? (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200">
                Stalwart Admin Ready ({status.authLabel})
              </span>
            ) : (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-200">
                Set STALWART_ADMIN_PASS in Dokploy .env for Auto-Creation
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 mt-1">
            Create 10–500 mailboxes in one step across both <strong>Stalwart ({status?.adminUrl || `https://${defaultSmtpHost}`})</strong> and PostgreSQL{' '}
            <strong>Sending Inboxes</strong> — via CSV/paste, auto-generator, or Dokploy <code className="font-mono text-[11px]">.env</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleTestStalwart}
            disabled={testingStalwart || loadingStatus}
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Stethoscope className={`w-3.5 h-3.5 ${testingStalwart ? 'animate-spin' : ''}`} />
            {testingStalwart ? 'Testing...' : 'Test Stalwart API'}
          </button>
          <button
            type="button"
            onClick={handleSyncEnvNow}
            disabled={syncingEnv || !status?.envMailboxCount}
            title={status?.envMailboxCount ? `Sync ${status.envMailboxCount} mailbox(es) from Dokploy BULK_MAILBOXES` : 'Add BULK_MAILBOXES in Dokploy .env first'}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingEnv ? 'animate-spin' : ''}`} />
            {syncingEnv ? 'Syncing .env...' : `Sync Dokploy .env (${status?.envMailboxCount || 0})`}
          </button>
        </div>
      </div>

      {testResult && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-start gap-2 ${
            testResult.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}
          <div>
            <div>{testResult.message}</div>
            {testResult.domains && testResult.domains.length > 0 && (
              <div className="text-[11px] opacity-80 mt-0.5 font-mono">Domains in Stalwart: {testResult.domains.join(', ')}</div>
            )}
          </div>
        </div>
      )}

      {/* Mode Switch Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {[
          { id: 'csv' as const, label: '1. Bulk CSV / Paste List', icon: Upload },
          { id: 'generate' as const, label: '2. Auto-Generate (up to 200)', icon: Sparkles },
          { id: 'env' as const, label: '3. Dokploy .env Setup Guide', icon: Server }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[40px] sm:min-h-0 px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                active
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: CSV / PASTE */}
      {activeTab === 'csv' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-slate-900">Paste Emails or Upload CSV</div>
              <div className="text-[11px] text-slate-500">
                Formats supported: <code className="font-mono">email,password,senderName,dailyLimit</code> or <code className="font-mono">email:password</code> or just 1 email per line (uses Default Password).
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadSampleCsv}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Sample CSV
              </button>
              {parsedRows.length > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadCurrentCsv}
                  className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Export Queue ({parsedRows.length})
                </button>
              )}
              <label className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Upload CSV
                <input type="file" accept=".csv,.txt" onChange={handleFileUpload} className="hidden" />
              </label>
            </div>
          </div>

          <textarea
            rows={7}
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder={'alex@myclass.website,StrongPass123!,Alex,30\nemma@myclass.website,StrongPass123!,Emma,30\noliver@myclass.website'}
            className="w-full px-3 py-2.5 border border-slate-300 rounded-xl font-mono text-xs text-slate-900 outline-none focus:border-indigo-500"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-slate-600">Default Password (for rows without one)</span>
              <div className="relative">
                <input
                  type={showDefaultPassword ? 'text' : 'password'}
                  value={defaultPassword}
                  onChange={(e) => setDefaultPassword(e.target.value)}
                  placeholder={status?.hasDefaultBulkPassword ? 'Using BULK_MAILBOX_DEFAULT_PASS' : 'Enter shared password...'}
                  className="w-full px-2.5 py-1.5 pr-8 border border-slate-300 rounded-lg bg-white text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowDefaultPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showDefaultPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-slate-600">Default Daily Limit / Inbox</span>
              <input
                type="number"
                min={1}
                max={50000}
                value={defaultDailyLimit}
                onChange={(e) => setDefaultDailyLimit(Math.max(1, Math.min(50000, Number(e.target.value) || 30)))}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900 font-semibold tabular-nums"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-slate-600">SMTP / IMAP Host</span>
              <input
                type="text"
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-slate-900"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-slate-600">SMTP Port &amp; Security</span>
              <select
                value={smtpPort}
                onChange={(e) => setSmtpPort(Number(e.target.value))}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900 font-medium"
              >
                <option value={465}>465 (SSL/TLS)</option>
                <option value={587}>587 (STARTTLS)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs bg-indigo-50/70 border border-indigo-200 rounded-xl px-3.5 py-2.5">
            <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
              <Folder className="w-3.5 h-3.5 text-indigo-600" />
              Save Created Mailboxes Into Folder:
            </span>
            <select
              value={targetFolderId}
              onChange={(e) => setTargetFolderId(e.target.value)}
              className="w-full sm:w-auto sm:min-w-[200px] min-h-[40px] sm:min-h-0 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900 text-xs font-semibold"
            >
              <option value="">Unassigned (No folder yet)</option>
              {inboxFolders.map((f) => (
                <option key={f.id} value={String(f.id)}>
                  {f.name} ({f.inboxCount} existing)
                </option>
              ))}
            </select>
            {showQuickFolderInput ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={quickFolderName}
                  onChange={(e) => setQuickFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleQuickCreateFolder();
                    }
                  }}
                  placeholder="New folder name..."
                  className="px-2.5 py-1 border border-slate-300 rounded-lg bg-white text-xs text-slate-900 w-44"
                />
                <button
                  type="button"
                  disabled={creatingQuickFolder}
                  onClick={handleQuickCreateFolder}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {creatingQuickFolder ? 'Creating...' : 'Create'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickFolderInput(false);
                    setQuickFolderName('');
                  }}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowQuickFolderInput(true)}
                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" /> + New Folder
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
              <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={createInStalwart}
                  onChange={(e) => setCreateInStalwart(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Create mailboxes in Stalwart Mail Server
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={skipExisting}
                  onChange={(e) => setSkipExisting(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Skip already-existing mailboxes (never overwrite duplicates)
              </label>
              {!skipExisting && (
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={syncExistingPasswords}
                    onChange={(e) => setSyncExistingPasswords(e.target.checked)}
                    disabled={!createInStalwart}
                    className="rounded border-slate-300 text-indigo-600 disabled:opacity-40"
                  />
                  Sync password in Stalwart if mailbox already exists
                </label>
              )}
              <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={autoCreateDomains}
                  onChange={(e) => setAutoCreateDomains(e.target.checked)}
                  disabled={!createInStalwart}
                  className="rounded border-slate-300 text-indigo-600 disabled:opacity-40"
                />
                Auto-create missing domains in Stalwart
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-slate-500 tabular-nums">
                Ready: <strong className="text-slate-900">{parsedRows.length}</strong> mailbox(es)
                {existingInQueueCount > 0 && (
                  <span className="text-amber-700 font-semibold">
                    {' '}· {existingInQueueCount} already exist{' '}
                    <button
                      type="button"
                      onClick={handleRemoveExistingDuplicates}
                      className="underline hover:text-amber-900 cursor-pointer"
                    >
                      (Remove duplicates)
                    </button>
                  </span>
                )}
                {missingPasswordCount > 0 && (
                  <span className="text-amber-700 font-semibold"> · {missingPasswordCount} missing password</span>
                )}
              </span>
              <button
                type="button"
                onClick={handleRunBulkProvision}
                disabled={isProvisioning || parsedRows.length === 0}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Users className="w-3.5 h-3.5" />
                {isProvisioning
                  ? `Creating ${parsedRows.length} Mailboxes...`
                  : createInStalwart
                    ? `Create ${parsedRows.length || ''} in Stalwart & App`
                    : `Import ${parsedRows.length || ''} into App Only`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: AUTO-GENERATOR */}
      {activeTab === 'generate' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-4">
          <div>
            <div className="text-xs font-bold text-slate-900">Auto-Generate Realistic Mailboxes for Any Domain</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Instantly generate up to 200 mailboxes (e.g. <code className="font-mono">alex@yourdomain.com</code>, <code className="font-mono">emma@yourdomain.com</code>), load them into the queue, export their credentials CSV, and create them in Stalwart + App in one click.
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-slate-600">Target Domain</span>
              <input
                type="text"
                value={genDomain}
                onChange={(e) => setGenDomain(e.target.value)}
                placeholder="myclass.website"
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-slate-900"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-slate-600">Number of Mailboxes (1–200)</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={genCount}
                  onChange={(e) => setGenCount(Math.max(1, Math.min(200, Number(e.target.value) || 10)))}
                  className="w-20 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold tabular-nums text-slate-900"
                />
                {[10, 25, 50, 100].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setGenCount(n)}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                      genCount === n ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-slate-600">Naming Pattern</span>
              <select
                value={genStyle}
                onChange={(e) => setGenStyle(e.target.value as 'first_last' | 'names' | 'prefix')}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900 font-medium"
              >
                <option value="first_last">First + Last Name (alex.morgan@, emma.reed@...)</option>
                <option value="names">Realistic First Names (auto-skips used names)</option>
                <option value="prefix">Custom Prefix (auto-continues from next unused #)</option>
              </select>
            </label>

            {genStyle === 'prefix' ? (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold text-slate-600">Custom Prefix</span>
                <input
                  type="text"
                  value={genPrefix}
                  onChange={(e) => setGenPrefix(e.target.value)}
                  placeholder="outreach"
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-slate-900"
                />
              </label>
            ) : (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold text-slate-600">Password Mode</span>
                <select
                  value={genPasswordMode}
                  onChange={(e) => setGenPasswordMode(e.target.value as 'shared' | 'unique')}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900 font-medium"
                >
                  <option value="shared">One Shared Strong Password</option>
                  <option value="unique">Unique Random Password per Inbox</option>
                </select>
              </label>
            )}
          </div>

          {genPasswordMode === 'shared' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold text-slate-600">Shared Password (leave blank to auto-generate strong password)</span>
                <input
                  type="text"
                  value={genSharedPassword}
                  onChange={(e) => setGenSharedPassword(e.target.value)}
                  placeholder="e.g. OutreachPass2026! (or leave blank)"
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-slate-900"
                />
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[11px] font-bold text-slate-700 inline-flex items-center gap-1">
                <Folder className="w-3.5 h-3.5 text-indigo-600" /> Target Folder:
              </span>
              <select
                value={targetFolderId}
                onChange={(e) => setTargetFolderId(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900 text-xs font-semibold"
              >
                <option value="">Unassigned (No folder yet)</option>
                {inboxFolders.map((f) => (
                  <option key={f.id} value={String(f.id)}>
                    {f.name} ({f.inboxCount} existing)
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('csv');
                  setShowQuickFolderInput(true);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" /> + New Folder
              </button>
            </div>
            <button
              type="button"
              onClick={handleGenerateMailboxes}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" /> Generate {genCount} Mailboxes into Queue →
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: DOKPLOY .ENV GUIDE */}
      {activeTab === 'env' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3 text-xs text-slate-700">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-bold text-slate-900">Dokploy Environment Variables (Auto-Creates in Stalwart + App on Every Deploy)</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Paste these into <strong>Dokploy → Your App → Environment</strong>, click Save, and Redeploy.
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(dokployEnvSnippet);
                onToast('Copied Dokploy .env template to clipboard!', 'success');
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Copy className="w-3.5 h-3.5" /> Copy .env Snippet
            </button>
          </div>

          <pre className="p-3.5 rounded-xl bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto leading-relaxed">
            {dokployEnvSnippet}
          </pre>

          <div className="text-[11px] text-slate-600 space-y-1 leading-relaxed">
            <p>
              <strong>Tip 1 (Per-mailbox custom passwords):</strong> You can also write <code className="font-mono bg-slate-100 px-1 rounded">BULK_MAILBOXES=alex@domain.com:Pass1!,emma@domain.com:Pass2!</code> or <code className="font-mono bg-slate-100 px-1 rounded">email|password|Display Name|30</code>.
            </p>
            <p>
              <strong>Tip 2 (No redeploy needed for 100+ mailboxes):</strong> Once <code className="font-mono bg-slate-100 px-1 rounded">STALWART_ADMIN_USER</code> and <code className="font-mono bg-slate-100 px-1 rounded">STALWART_ADMIN_PASS</code> are saved in Dokploy once, you can use Tabs 1 &amp; 2 above anytime to create 100+ mailboxes instantly in both Stalwart and PostgreSQL without touching <code className="font-mono bg-slate-100 px-1 rounded">.env</code> again.
            </p>
          </div>
        </div>
      )}

      {/* PROVISIONING RESULTS SUMMARY */}
      {provisionSummary && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-900">
              Provisioning Results ({provisionSummary.total} processed · Stalwart mode: {provisionSummary.stalwartMode})
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                Stalwart Created: {provisionSummary.createdInStalwart}
              </span>
              {(provisionSummary.updatedInStalwart || 0) > 0 && (
                <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200">
                  Stalwart Synced: {provisionSummary.updatedInStalwart}
                </span>
              )}
              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                Stalwart Existing: {provisionSummary.alreadyInStalwart}
              </span>
              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                App Saved: {provisionSummary.createdInApp + provisionSummary.updatedInApp}
              </span>
              {(provisionSummary.stalwartErrors > 0 || provisionSummary.appErrors > 0) && (
                <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                  Errors: {provisionSummary.stalwartErrors + provisionSummary.appErrors}
                </span>
              )}
            </div>
          </div>

          {/* 1-Click Move Created/Synced Mailboxes to a Folder */}
          {provisionSummary.results.some((r) => r.appStatus !== 'error') && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-blue-50/70 border border-blue-200 text-xs">
              <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
                <Folder className="w-3.5 h-3.5 text-blue-600" />
                Move these {provisionSummary.results.filter((r) => r.appStatus !== 'error').length} mailbox(es) to a campaign folder:
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={targetFolderId}
                  onChange={(e) => setTargetFolderId(e.target.value)}
                  className="px-2.5 py-1 border border-slate-300 rounded-lg bg-white text-slate-900 text-xs font-semibold"
                >
                  <option value="">Unassigned</option>
                  {inboxFolders.map((f) => (
                    <option key={f.id} value={String(f.id)}>
                      {f.name} ({f.inboxCount})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={movingResultsToFolder}
                  onClick={() => handleMoveResultsToFolder(targetFolderId)}
                  className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {movingResultsToFolder ? 'Moving...' : 'Move to Folder'}
                </button>
              </div>
            </div>
          )}

          <div className="max-h-56 overflow-y-auto border border-slate-100 rounded-lg divide-y divide-slate-100 text-xs">
            {provisionSummary.results.map((r) => (
              <div key={r.email} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-slate-900">{r.email}</span>
                  <span className="text-slate-400 ml-2">({r.senderName} · {r.dailyLimit}/day)</span>
                  {r.error && <div className="text-[11px] text-rose-600 mt-0.5">{r.error}</div>}
                </div>
                <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-semibold">
                  <span
                    className={`px-2 py-0.5 rounded border ${
                      r.stalwartStatus === 'created' || r.stalwartStatus === 'updated'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : r.stalwartStatus === 'exists'
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : r.stalwartStatus === 'error'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-slate-50 text-slate-500 border-slate-200'
                    }`}
                  >
                    Stalwart: {r.stalwartStatus === 'updated' ? 'password synced' : r.stalwartStatus}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded border ${
                      r.appStatus === 'error'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    App: {r.appStatus}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
