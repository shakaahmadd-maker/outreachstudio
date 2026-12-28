import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FolderCheck,
  FolderPlus,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import type {
  WarmupBatch,
  WarmupInboxConfig,
  WarmupInboxFolder,
  WarmupPipelineSettings
} from './WarmupTypes';

/* ============================================================================
 * 1. Editable Pipeline Settings Panel (Batch size, 7-day rule, Gmail pass rules)
 * ============================================================================ */

interface PipelineSettingsPanelProps {
  settings: WarmupPipelineSettings;
  saving: boolean;
  onSave: (next: WarmupPipelineSettings) => Promise<void>;
  onClose: () => void;
}

export const PipelineSettingsPanel: React.FC<PipelineSettingsPanelProps> = ({
  settings,
  saving,
  onSave,
  onClose
}) => {
  const [draft, setDraft] = useState<WarmupPipelineSettings>(settings);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const handleResetDefaults = () => {
    setDraft({
      batch_size: 50,
      min_warmup_days: 7,
      min_gmail_inbox_pct: 90,
      max_gmail_spam_pct: 0,
      min_gmail_checks: 5,
      min_batch_pass_pct: 90,
      auto_advance_next_batch: true,
      keep_warm_daily_target: 5,
      folder_name_prefix: 'Warmed Batch'
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave(draft);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-blue-600 shrink-0" />
            Batch Warmup &amp; Graduation Rules
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Control how many mailboxes warm together, when Gmail marks a batch ready for campaigns, and how new folders are named.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-slate-700">Mailboxes per Batch</span>
          <input
            type="number"
            min={1}
            max={500}
            value={draft.batch_size}
            onChange={(e) => setDraft((p) => ({ ...p, batch_size: Math.max(1, Math.min(500, Number(e.target.value) || 50)) }))}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums text-slate-900 focus:outline-none focus:border-blue-500"
          />
          <span className="text-[11px] text-slate-500">Default: 50 mailboxes per batch</span>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-slate-700">Minimum Warmup Days</span>
          <input
            type="number"
            min={1}
            max={60}
            value={draft.min_warmup_days}
            onChange={(e) => setDraft((p) => ({ ...p, min_warmup_days: Math.max(1, Math.min(60, Number(e.target.value) || 7)) }))}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums text-slate-900 focus:outline-none focus:border-blue-500"
          />
          <span className="text-[11px] text-slate-500">Default: 7 days before graduation</span>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-slate-700">Min Gmail Inbox Rate (%)</span>
          <input
            type="number"
            min={50}
            max={100}
            value={draft.min_gmail_inbox_pct}
            onChange={(e) => setDraft((p) => ({ ...p, min_gmail_inbox_pct: Math.max(50, Math.min(100, Number(e.target.value) || 90)) }))}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums text-slate-900 focus:outline-none focus:border-blue-500"
          />
          <span className="text-[11px] text-slate-500">Primary Inbox pass threshold</span>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-slate-700">Max Gmail Spam Rate (%)</span>
          <input
            type="number"
            min={0}
            max={25}
            value={draft.max_gmail_spam_pct}
            onChange={(e) => setDraft((p) => ({ ...p, max_gmail_spam_pct: Math.max(0, Math.min(25, Number(e.target.value) || 0)) }))}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums text-slate-900 focus:outline-none focus:border-blue-500"
          />
          <span className="text-[11px] text-slate-500">0% ensures zero spam landings</span>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-slate-700">Min Gmail Seed Checks</span>
          <input
            type="number"
            min={1}
            max={100}
            value={draft.min_gmail_checks}
            onChange={(e) => setDraft((p) => ({ ...p, min_gmail_checks: Math.max(1, Math.min(100, Number(e.target.value) || 5)) }))}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums text-slate-900 focus:outline-none focus:border-blue-500"
          />
          <span className="text-[11px] text-slate-500">Verified checks per mailbox</span>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-slate-700">Batch Graduation Pass (%)</span>
          <input
            type="number"
            min={50}
            max={100}
            value={draft.min_batch_pass_pct}
            onChange={(e) => setDraft((p) => ({ ...p, min_batch_pass_pct: Math.max(50, Math.min(100, Number(e.target.value) || 90)) }))}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums text-slate-900 focus:outline-none focus:border-blue-500"
          />
          <span className="text-[11px] text-slate-500">% of batch ready to auto-graduate</span>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-slate-700">Keep-Warm Maintenance (/day)</span>
          <input
            type="number"
            min={0}
            max={30}
            value={draft.keep_warm_daily_target}
            onChange={(e) => setDraft((p) => ({ ...p, keep_warm_daily_target: Math.max(0, Math.min(30, Number(e.target.value) || 0)) }))}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums text-slate-900 focus:outline-none focus:border-blue-500"
          />
          <span className="text-[11px] text-slate-500">Light warmup after graduation</span>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-slate-700">Graduated Folder Name Prefix</span>
          <input
            type="text"
            maxLength={40}
            value={draft.folder_name_prefix}
            onChange={(e) => setDraft((p) => ({ ...p, folder_name_prefix: e.target.value }))}
            placeholder="Warmed Batch"
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-500"
          />
          <span className="text-[11px] text-slate-500">
            Creates &ldquo;{(draft.folder_name_prefix || 'Warmed Batch').trim()} 1&rdquo;, &ldquo;2&rdquo;, ...
          </span>
        </label>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200">
        <label className="flex items-center gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={draft.auto_advance_next_batch}
            onChange={(e) => setDraft((p) => ({ ...p, auto_advance_next_batch: e.target.checked }))}
            className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <span className="text-xs text-slate-700 font-medium">
            Automatically start the next queued batch as soon as the current batch graduates
          </span>
        </label>

        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          <Check className="w-3.5 h-3.5" />
          {saving ? 'Saving Rules...' : 'Save Pipeline Settings'}
        </button>
      </div>
    </form>
  );
};

/* ============================================================================
 * 2. Batch Pipeline Tab (50-Mailbox Batches + Gmail Proof + Expandable Table)
 * ============================================================================ */

interface BatchPipelineTabProps {
  batches: WarmupBatch[];
  inboxes: WarmupInboxConfig[];
  inboxFolders: WarmupInboxFolder[];
  pipelineSettings: WarmupPipelineSettings;
  gmailSeedCount: number;
  runningInboxEmail: string | null;
  busyBatchId: number | null;
  busyBatchAction: string | null;
  creatingBatches: boolean;
  onAutoCreateBatches: (opts: { batchSize: number; sourceFolderId: number | null; regroupAll: boolean }) => Promise<void>;
  onBatchAction: (batchId: number, action: 'start' | 'pause' | 'graduate' | 'verify_gmail' | 'delete', opts?: { includeWarming?: boolean }) => Promise<void>;
  onUseFolderInCampaign: (folderName: string, emails: string[], folderId?: number | null) => void;
  onEditInbox: (inbox: WarmupInboxConfig) => void;
  onToggleInbox: (inbox: WarmupInboxConfig) => void;
  onRunSingleInbox: (email: string) => void;
  onClearAutoShield: (inbox: WarmupInboxConfig) => void;
  onOpenSeedsTab: () => void;
  onOpenSettings: () => void;
}

export const BatchPipelineTab: React.FC<BatchPipelineTabProps> = ({
  batches,
  inboxes,
  inboxFolders,
  pipelineSettings,
  gmailSeedCount,
  runningInboxEmail,
  busyBatchId,
  busyBatchAction,
  creatingBatches,
  onAutoCreateBatches,
  onBatchAction,
  onUseFolderInCampaign,
  onEditInbox,
  onToggleInbox,
  onRunSingleInbox,
  onClearAutoShield,
  onOpenSeedsTab,
  onOpenSettings
}) => {
  const [sourceFolderId, setSourceFolderId] = useState<string>('all');
  const [batchSizeInput, setBatchSizeInput] = useState<number>(pipelineSettings.batch_size || 50);
  const [confirmRegroup, setConfirmRegroup] = useState(false);

  const [expandedBatchId, setExpandedBatchId] = useState<number | null>(null);
  const [memberFilter, setMemberFilter] = useState<'all' | 'ready' | 'warming_up' | 'needs_recovery'>('all');
  const [memberSearch, setMemberSearch] = useState('');

  const [graduateConfirmBatchId, setGraduateConfirmBatchId] = useState<number | null>(null);
  const [graduateIncludeWarming, setGraduateIncludeWarming] = useState(true);
  const [deleteConfirmBatchId, setDeleteConfirmBatchId] = useState<number | null>(null);
  const [showUnbatched, setShowUnbatched] = useState(false);

  useEffect(() => {
    setBatchSizeInput(pipelineSettings.batch_size || 50);
  }, [pipelineSettings.batch_size]);

  // Auto-expand the active warming batch on initial load if none is open
  useEffect(() => {
    if (expandedBatchId === null && batches.length > 0) {
      const warming = batches.find((b) => b.status === 'warming');
      if (warming) setExpandedBatchId(warming.id);
    }
  }, [batches, expandedBatchId]);

  const unbatchedInboxes = useMemo(() => inboxes.filter((i) => i.batch_id == null), [inboxes]);

  const sortedBatches = useMemo(() => {
    return [...batches].sort((a, b) => a.batch_number - b.batch_number);
  }, [batches]);

  const handleCreateClick = async (regroupAll: boolean) => {
    setConfirmRegroup(false);
    await onAutoCreateBatches({
      batchSize: Math.max(1, Math.min(500, Number(batchSizeInput) || 50)),
      sourceFolderId: sourceFolderId === 'all' ? null : Number(sourceFolderId),
      regroupAll
    });
  };

  const isGraduatedStatus = (status: string) => status === 'ready' || status === 'graduated';

  const renderStatusLabel = (status: string) => {
    if (isGraduatedStatus(status)) {
      return <span className="text-xs font-semibold text-emerald-700">Ready for Campaigns</span>;
    }
    if (status === 'warming') {
      return <span className="text-xs font-semibold text-blue-700">Warming Now</span>;
    }
    if (status === 'paused') {
      return <span className="text-xs font-semibold text-amber-700">Paused</span>;
    }
    return <span className="text-xs font-semibold text-slate-500">Queued Next</span>;
  };

  const renderInboxReadiness = (ib: WarmupInboxConfig) => {
    if (ib.readiness_status === 'ready') {
      return <span className="text-xs font-semibold text-emerald-700">Campaign Ready</span>;
    }
    if (ib.readiness_status === 'needs_recovery') {
      return <span className="text-xs font-semibold text-rose-700">Spam Alert</span>;
    }
    if (!ib.enabled) {
      return <span className="text-xs font-medium text-slate-500">Paused / Queued</span>;
    }
    return <span className="text-xs font-semibold text-blue-700">Warming Up</span>;
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Gmail Seed Readiness Notice (only if zero Gmail seeds connected) */}
      {gmailSeedCount === 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
            <div className="text-xs text-amber-900">
              <span className="font-semibold">Connect at least 1 Gmail seed account</span> so the warmup engine can automatically verify that every mailbox lands in Gmail Primary Inbox (0% Spam) before graduating a batch.
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSeedsTab}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Connect Gmail Seeds
          </button>
        </div>
      )}

      {/* Batch Builder & Pipeline Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-600 shrink-0" />
            50-Mailbox Batch Warmup Queue
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            Active rule: <span className="font-medium text-slate-700">{pipelineSettings.min_warmup_days} days</span> · Gmail Inbox <span className="font-medium text-slate-700">&ge;{pipelineSettings.min_gmail_inbox_pct}%</span> · Max Spam <span className="font-medium text-slate-700">{pipelineSettings.max_gmail_spam_pct}%</span> · Keep-Warm <span className="font-medium text-slate-700">{pipelineSettings.keep_warm_daily_target}/day</span> · Auto-Folder <span className="font-medium text-slate-700">{pipelineSettings.folder_name_prefix} N</span>
            <button
              type="button"
              onClick={onOpenSettings}
              className="ml-2 text-blue-600 hover:text-blue-700 font-semibold underline-offset-2 hover:underline cursor-pointer"
            >
              Edit Rules
            </button>
          </p>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 shrink-0 w-full lg:w-auto">
          <select
            value={sourceFolderId}
            onChange={(e) => setSourceFolderId(e.target.value)}
            className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500 cursor-pointer"
            aria-label="Source folder for batching"
          >
            <option value="all">All Mailboxes ({inboxes.length})</option>
            {inboxFolders.map((f) => (
              <option key={f.id} value={String(f.id)}>
                Folder: {f.name} ({f.inboxCount})
              </option>
            ))}
          </select>

          <div className="flex items-center justify-between sm:justify-start border border-slate-200 rounded-lg bg-white px-3 py-1.5 min-h-[42px] sm:min-h-0 gap-1.5">
            <span className="text-xs text-slate-500">Batch size</span>
            <input
              type="number"
              min={1}
              max={500}
              value={batchSizeInput}
              onChange={(e) => setBatchSizeInput(Math.max(1, Math.min(500, Number(e.target.value) || 50)))}
              className="w-14 text-xs font-semibold text-slate-900 tabular-nums text-center focus:outline-none"
              aria-label="Mailboxes per batch"
            />
          </div>

          <button
            type="button"
            disabled={creatingBatches || inboxes.length === 0}
            onClick={() => handleCreateClick(false)}
            className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            {creatingBatches
              ? 'Creating Batches...'
              : batches.length === 0
              ? `Create Batches of ${batchSizeInput}`
              : unbatchedInboxes.length > 0
              ? `Batch ${unbatchedInboxes.length} Unassigned`
              : `Create Next Batches`}
          </button>

          {batches.length > 0 && !confirmRegroup && (
            <button
              type="button"
              onClick={() => setConfirmRegroup(true)}
              className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              Re-batch All
            </button>
          )}
        </div>
      </div>

      {/* Inline confirmation for Re-batch All */}
      {confirmRegroup && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-700">
            <span className="font-semibold text-slate-900">Re-group all non-graduated mailboxes</span> into fresh ordered batches of <span className="font-semibold tabular-nums">{batchSizeInput}</span>? Already-graduated <span className="font-medium">Warmed Batch</span> folders remain safe.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmRegroup(false)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={creatingBatches}
              onClick={() => handleCreateClick(true)}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Confirm Re-batch
            </button>
          </div>
        </div>
      )}

      {/* Empty State when no batches created yet */}
      {sortedBatches.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center flex flex-col items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Layers className="w-5 h-5" />
          </div>
          <div className="max-w-lg">
            <h3 className="text-base font-semibold text-slate-900">
              Split your {inboxes.length} mailboxes into ordered batches of {batchSizeInput}
            </h3>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
              Batch 1 starts warming right away while Batches 2, 3, and onward stay safely queued. Once Batch 1 completes {pipelineSettings.min_warmup_days} days and Gmail confirms Primary Inbox with {pipelineSettings.max_gmail_spam_pct}% Spam, clean mailboxes automatically move into <span className="font-semibold text-slate-700">{pipelineSettings.folder_name_prefix} 1</span> and Batch 2 starts warming automatically.
            </p>
          </div>
          <button
            type="button"
            disabled={creatingBatches || inboxes.length === 0}
            onClick={() => handleCreateClick(false)}
            className="mt-1 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" />
            {inboxes.length === 0
              ? 'Add Sending Mailboxes First'
              : `Auto-Group ${inboxes.length} Mailboxes into Batches of ${batchSizeInput}`}
          </button>
        </div>
      ) : (
        /* Ordered Batch Cards */
        <div className="flex flex-col gap-4">
          {sortedBatches.map((batch) => {
            const isExpanded = expandedBatchId === batch.id;
            const isBusy = busyBatchId === batch.id;
            const batchMembers = inboxes.filter((i) => i.batch_id === batch.id);
            const filteredMembers = isExpanded
              ? batchMembers.filter((m) => {
                  if (memberFilter !== 'all' && m.readiness_status !== memberFilter) return false;
                  if (memberSearch.trim()) {
                    const q = memberSearch.trim().toLowerCase();
                    return (
                      m.email.toLowerCase().includes(q) ||
                      (m.sender_name || '').toLowerCase().includes(q) ||
                      (m.folder_name || '').toLowerCase().includes(q)
                    );
                  }
                  return true;
                })
              : [];

            const batchIsReady = isGraduatedStatus(batch.status);
            const progressPct =
              batchIsReady
                ? 100
                : batch.totalCount > 0
                ? Math.min(
                    100,
                    Math.max(
                      Math.round((batch.readyCount / batch.totalCount) * 100),
                      Math.round((batch.avgWarmupDay / Math.max(1, pipelineSettings.min_warmup_days)) * 100)
                    )
                  )
                : 0;

            const gmailClean = batch.gmailSpamPct === 0 && batch.gmailChecked > 0;
            const hasSpamAlert = batch.spamAlertCount > 0 || (batch.gmailSpamPct != null && batch.gmailSpamPct > pipelineSettings.max_gmail_spam_pct);
            const campaignEmails = batch.readyEmails.length > 0 ? batch.readyEmails : batch.emails;

            return (
              <div
                key={batch.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                {/* Batch Header + Metrics + Actions */}
                <div className="p-4 sm:p-5 flex flex-col gap-3.5 sm:gap-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <h3 className="text-base font-semibold text-slate-900">
                          {batch.name}
                        </h3>
                        <span className="text-slate-300">·</span>
                        {renderStatusLabel(batch.status)}
                        <span className="text-slate-300">·</span>
                        <span className="text-xs text-slate-600 tabular-nums">
                          {batch.totalCount} mailboxes
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs text-slate-600 flex items-center gap-1">
                          <FolderCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          {batchIsReady ? 'Campaign Folder:' : 'Target Folder:'}{' '}
                          <span className="font-semibold text-slate-800">{batch.target_folder_name}</span>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 tabular-nums">
                        <span>
                          Day <span className="font-semibold text-slate-800">{batch.avgWarmupDay}</span> / {pipelineSettings.min_warmup_days}
                        </span>
                        <span>·</span>
                        <span>
                          Campaign Ready:{' '}
                          <span className={`font-semibold ${batch.readyCount > 0 || batchIsReady ? 'text-emerald-700' : 'text-slate-800'}`}>
                            {batchIsReady ? batch.totalCount - batch.spamAlertCount : batch.readyCount}/{batch.totalCount}
                          </span>
                        </span>
                        <span>·</span>
                        <span>
                          Gmail Primary:{' '}
                          <span className={`font-semibold ${batch.gmailPrimaryPct != null && batch.gmailPrimaryPct >= pipelineSettings.min_gmail_inbox_pct ? 'text-emerald-700' : 'text-slate-800'}`}>
                            {batch.gmailPrimaryPct != null ? `${batch.gmailPrimaryPct}%` : 'Not checked'}
                          </span>
                        </span>
                        <span>·</span>
                        <span>
                          Gmail Spam:{' '}
                          <span className={`font-semibold ${hasSpamAlert ? 'text-rose-700' : gmailClean ? 'text-emerald-700' : 'text-slate-800'}`}>
                            {batch.gmailSpamPct != null ? `${batch.gmailSpamPct}%` : '—'}
                          </span>
                          {batch.gmailChecked > 0 && <span className="text-slate-400"> ({batch.gmailChecked} checks)</span>}
                        </span>
                        <span>·</span>
                        <span>
                          Capacity: <span className="font-semibold text-slate-800">{batch.dailyCapacity.toLocaleString()}/day</span>
                        </span>
                        {batchIsReady && (
                          <>
                            <span>·</span>
                            <span className="text-emerald-700 font-medium">
                              Keep-Warm {batch.keep_warm_daily_target}/day active
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {batchIsReady && (
                        <button
                          type="button"
                          disabled={campaignEmails.length === 0}
                          onClick={() => onUseFolderInCampaign(batch.target_folder_name, campaignEmails, batch.target_folder_id)}
                          className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          Use in Campaign
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {(batch.status === 'warming' || batchIsReady) && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onBatchAction(batch.id, 'verify_gmail')}
                          className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                          title="Send verification emails to connected Gmail seeds and check Primary vs. Spam placement"
                        >
                          <ShieldCheck className={`w-3.5 h-3.5 text-emerald-600 ${isBusy && busyBatchAction === 'verify_gmail' ? 'animate-spin' : ''}`} />
                          {isBusy && busyBatchAction === 'verify_gmail' ? 'Verifying...' : 'Verify with Gmail'}
                        </button>
                      )}

                      {batch.status === 'warming' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setGraduateConfirmBatchId(graduateConfirmBatchId === batch.id ? null : batch.id);
                              setDeleteConfirmBatchId(null);
                            }}
                            className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            <FolderCheck className="w-3.5 h-3.5" />
                            Graduate &rarr; {batch.target_folder_name}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onBatchAction(batch.id, 'pause')}
                            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            <Pause className="w-3.5 h-3.5" />
                            Pause
                          </button>
                        </>
                      )}

                      {(batch.status === 'queued' || batch.status === 'paused') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onBatchAction(batch.id, 'start')}
                          className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <Play className="w-3.5 h-3.5" />
                          {isBusy && busyBatchAction === 'start' ? 'Starting...' : 'Start Warming'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setExpandedBatchId(isExpanded ? null : batch.id);
                          setMemberFilter('all');
                          setMemberSearch('');
                        }}
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isExpanded ? 'Hide' : 'Inspect'} ({batch.totalCount})
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>

                      {batch.status !== 'warming' && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteConfirmBatchId(deleteConfirmBatchId === batch.id ? null : batch.id);
                            setGraduateConfirmBatchId(null);
                          }}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Remove batch grouping (does not delete mailboxes)"
                          aria-label={`Remove ${batch.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Slim Progress Track */}
                  <div className="flex items-center gap-3">
                    <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          batchIsReady
                            ? 'bg-emerald-500'
                            : hasSpamAlert
                            ? 'bg-amber-500'
                            : batch.status === 'warming'
                            ? 'bg-blue-600'
                            : 'bg-slate-300'
                        }`}
                        style={{ width: `${Math.max(batch.status === 'queued' ? 0 : 4, progressPct)}%` }}
                      />
                    </div>
                    <span className="text-xs font-semibold text-slate-600 tabular-nums w-10 text-right">
                      {progressPct}%
                    </span>
                  </div>

                  {/* Inline Graduation Confirmation Bar */}
                  {graduateConfirmBatchId === batch.id && (
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="flex flex-col gap-1.5">
                        <div className="text-xs font-semibold text-slate-900">
                          Move clean mailboxes from {batch.name} into &ldquo;{batch.target_folder_name}&rdquo; &amp; start next batch?
                        </div>
                        <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={graduateIncludeWarming}
                            onChange={(e) => setGraduateIncludeWarming(e.target.checked)}
                            className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600"
                          />
                          Include clean warming mailboxes (0% spam) even if under {pipelineSettings.min_warmup_days} days. Spam-alert mailboxes are always held back for recovery.
                        </label>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setGraduateConfirmBatchId(null)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            await onBatchAction(batch.id, 'graduate', { includeWarming: graduateIncludeWarming });
                            setGraduateConfirmBatchId(null);
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? 'Graduating...' : `Confirm Graduate`}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Delete Batch Confirmation Bar */}
                  {deleteConfirmBatchId === batch.id && (
                    <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs text-rose-900">
                        Remove <span className="font-semibold">{batch.name}</span> from the pipeline? Mailboxes and any created campaign folders stay intact.
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmBatchId(null)}
                          className="px-3 py-1.5 rounded-lg border border-rose-200 bg-white text-xs font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            await onBatchAction(batch.id, 'delete');
                            setDeleteConfirmBatchId(null);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Remove Batch
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Expanded 50-Mailbox Inspector */}
                {isExpanded && (
                  <div className="border-t border-slate-200 bg-slate-50/50">
                    {/* Table Filter & Search Bar */}
                    <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white">
                      <div className="flex items-center gap-4 text-xs overflow-x-auto no-scrollbar pb-0.5">
                        {[
                          { id: 'all' as const, label: 'All', count: batch.totalCount },
                          { id: 'ready' as const, label: 'Campaign Ready', count: batch.readyCount },
                          { id: 'warming_up' as const, label: 'Warming', count: batch.warmingCount },
                          { id: 'needs_recovery' as const, label: 'Spam Alert', count: batch.spamAlertCount }
                        ].map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setMemberFilter(tab.id)}
                            className={`pb-1.5 border-b-2 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              memberFilter === tab.id
                                ? 'border-blue-600 text-blue-700'
                                : 'border-transparent text-slate-500 hover:text-slate-800'
                            }`}
                          >
                            {tab.label} <span className="tabular-nums text-slate-400">({tab.count})</span>
                          </button>
                        ))}
                      </div>

                      <div className="relative w-full sm:w-64">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={memberSearch}
                          onChange={(e) => setMemberSearch(e.target.value)}
                          placeholder="Search mailbox or folder..."
                          className="w-full min-h-[38px] sm:min-h-0 pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>

                    {/* Mobile Stacked Card List (< 768px) */}
                    <div className="md:hidden divide-y divide-slate-200 bg-white max-h-[460px] overflow-y-auto">
                      {filteredMembers.length === 0 ? (
                        <div className="py-8 text-center text-xs text-slate-500">
                          No mailboxes match the current filter.
                        </div>
                      ) : (
                        filteredMembers.map((ib) => {
                          const cl = ib.ready_checklist;
                          const gChecked = ib.gmail_checked ?? ib.total_checked ?? 0;
                          const gPrimary = ib.gmail_primary_pct ?? ib.placement_score ?? null;
                          const gSpam = ib.gmail_spam_pct ?? null;
                          return (
                            <div key={ib.email} className="p-3.5 flex flex-col gap-2.5 text-xs">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 truncate">{ib.email}</div>
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    {ib.folder_name || 'Unassigned'} · Limit {ib.send_daily_limit || 30}/day
                                  </div>
                                </div>
                                <div className="shrink-0">{renderInboxReadiness(ib)}</div>
                              </div>

                              <div className="grid grid-cols-2 gap-2 bg-slate-50 rounded-lg p-2.5 tabular-nums text-[11px]">
                                <div>
                                  <span className="text-slate-400 block">Progress</span>
                                  <span className="font-semibold text-slate-800">
                                    Day {ib.warmup_day}/{pipelineSettings.min_warmup_days} · {ib.sent_today}/{ib.current_daily_target}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-slate-400 block">Gmail Proof</span>
                                  {gChecked > 0 ? (
                                    <span className="font-semibold text-slate-800">
                                      <span className={gPrimary != null && gPrimary >= pipelineSettings.min_gmail_inbox_pct ? 'text-emerald-700' : 'text-amber-700'}>
                                        {gPrimary != null ? `${gPrimary}%` : '—'}
                                      </span>
                                      {' · '}
                                      <span className={gSpam != null && gSpam > pipelineSettings.max_gmail_spam_pct ? 'text-rose-700' : 'text-emerald-700'}>
                                        {gSpam != null ? `${gSpam}% spam` : '0%'}
                                      </span>
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">Awaiting check</span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                                  <span className={cl?.daysOk ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                                    {cl?.daysOk ? '✓' : '○'} {pipelineSettings.min_warmup_days}d
                                  </span>
                                  <span className={cl?.checksOk ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                                    {cl?.checksOk ? '✓' : '○'} {pipelineSettings.min_gmail_checks}chk
                                  </span>
                                  <span className={cl?.gmailInboxOk ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                                    {cl?.gmailInboxOk ? '✓' : '○'} Inb
                                  </span>
                                  <span className={cl?.zeroSpamOk ? 'text-emerald-700 font-medium' : 'text-rose-600 font-medium'}>
                                    {cl?.zeroSpamOk ? '✓' : '✕'} Spam
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {ib.readiness_status === 'needs_recovery' && (
                                    <button
                                      type="button"
                                      onClick={() => onClearAutoShield(ib)}
                                      className="h-8 px-2 rounded-lg border border-blue-200 text-[11px] font-semibold text-blue-600 cursor-pointer"
                                    >
                                      Clear
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={runningInboxEmail === ib.email}
                                    onClick={() => onRunSingleInbox(ib.email)}
                                    className="h-8 w-8 rounded-lg border border-slate-200 text-slate-600 flex items-center justify-center cursor-pointer disabled:opacity-40"
                                    aria-label={`Send warmup email from ${ib.email}`}
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onEditInbox(ib)}
                                    className="h-8 w-8 rounded-lg border border-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
                                    aria-label={`Edit ${ib.email}`}
                                  >
                                    <SlidersHorizontal className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onToggleInbox(ib)}
                                    className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                                      ib.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    {ib.enabled ? 'On' : 'Paused'}
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Desktop Mailboxes Table (>= 768px) */}
                    <div className="hidden md:block overflow-x-auto max-h-[460px] overflow-y-auto">
                      <table className="w-full text-left border-collapse">
                        <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
                          <tr className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            <th className="py-2.5 px-5">Mailbox</th>
                            <th className="py-2.5 px-3">Warmup Progress</th>
                            <th className="py-2.5 px-3">Gmail Placement Proof</th>
                            <th className="py-2.5 px-3">Readiness Checklist</th>
                            <th className="py-2.5 px-3">Status</th>
                            <th className="py-2.5 px-5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 bg-white text-xs">
                          {filteredMembers.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-slate-500">
                                No mailboxes match the current filter.
                              </td>
                            </tr>
                          ) : (
                            filteredMembers.map((ib) => {
                              const cl = ib.ready_checklist;
                              const gChecked = ib.gmail_checked ?? ib.total_checked ?? 0;
                              const gPrimary = ib.gmail_primary_pct ?? ib.placement_score ?? null;
                              const gSpam = ib.gmail_spam_pct ?? null;
                              return (
                                <tr key={ib.email} className="hover:bg-slate-50/80 transition-colors">
                                  <td className="py-3 px-5">
                                    <div className="font-semibold text-slate-900">{ib.email}</div>
                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                      {ib.folder_name ? `Folder: ${ib.folder_name}` : 'Unassigned folder'} · Limit {ib.send_daily_limit || 30}/day
                                    </div>
                                  </td>

                                  <td className="py-3 px-3 tabular-nums">
                                    <div className="font-semibold text-slate-800">
                                      Day {ib.warmup_day} / {pipelineSettings.min_warmup_days}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                      Sent today: {ib.sent_today} / {ib.current_daily_target}
                                    </div>
                                  </td>

                                  <td className="py-3 px-3 tabular-nums">
                                    {gChecked > 0 ? (
                                      <>
                                        <div className="font-semibold text-slate-800">
                                          <span className={gPrimary != null && gPrimary >= pipelineSettings.min_gmail_inbox_pct ? 'text-emerald-700' : 'text-amber-700'}>
                                            {gPrimary != null ? `${gPrimary}% Primary` : '—'}
                                          </span>
                                          {' · '}
                                          <span className={gSpam != null && gSpam > pipelineSettings.max_gmail_spam_pct ? 'text-rose-700' : 'text-emerald-700'}>
                                            {gSpam != null ? `${gSpam}% Spam` : '0% Spam'}
                                          </span>
                                        </div>
                                        <div className="text-[11px] text-slate-500 mt-0.5">
                                          {gChecked} verified check{gChecked === 1 ? '' : 's'}
                                          {ib.rescued_from_spam > 0 ? ` · ${ib.rescued_from_spam} rescued` : ''}
                                        </div>
                                      </>
                                    ) : (
                                      <span className="text-slate-400">Awaiting Gmail check</span>
                                    )}
                                  </td>

                                  <td className="py-3 px-3">
                                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
                                      <span className={cl?.daysOk ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                                        {cl?.daysOk ? '✓' : '○'} {pipelineSettings.min_warmup_days}d
                                      </span>
                                      <span className={cl?.checksOk ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                                        {cl?.checksOk ? '✓' : '○'} {pipelineSettings.min_gmail_checks} checks
                                      </span>
                                      <span className={cl?.gmailInboxOk ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                                        {cl?.gmailInboxOk ? '✓' : '○'} Inbox
                                      </span>
                                      <span className={cl?.zeroSpamOk ? 'text-emerald-700 font-medium' : 'text-rose-600 font-medium'}>
                                        {cl?.zeroSpamOk ? '✓' : '✕'} Spam
                                      </span>
                                    </div>
                                  </td>

                                  <td className="py-3 px-3">
                                    <div className="flex flex-col gap-1">
                                      {renderInboxReadiness(ib)}
                                      {ib.readiness_status === 'needs_recovery' && (
                                        <button
                                          type="button"
                                          onClick={() => onClearAutoShield(ib)}
                                          className="text-[11px] font-semibold text-blue-600 hover:underline text-left cursor-pointer"
                                        >
                                          Clear Shield
                                        </button>
                                      )}
                                    </div>
                                  </td>

                                  <td className="py-3 px-5">
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        disabled={runningInboxEmail === ib.email}
                                        onClick={() => onRunSingleInbox(ib.email)}
                                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
                                        title="Send 1 warmup email now"
                                      >
                                        <Send className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onEditInbox(ib)}
                                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                                        title="Edit mailbox warmup settings"
                                      >
                                        <SlidersHorizontal className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onToggleInbox(ib)}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                                          ib.enabled
                                            ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                        }`}
                                      >
                                        {ib.enabled ? 'On' : 'Paused'}
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Unbatched Mailboxes Drawer (only shown if there are unassigned mailboxes when batches exist) */}
      {batches.length > 0 && unbatchedInboxes.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowUnbatched((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <div className="text-xs font-semibold text-slate-800">
              Unbatched Mailboxes ({unbatchedInboxes.length})
              <span className="font-normal text-slate-500 ml-2">
                Click &ldquo;Batch {unbatchedInboxes.length} Unassigned&rdquo; above to add them into the queue.
              </span>
            </div>
            {showUnbatched ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
          </button>

          {showUnbatched && (
            <div className="border-t border-slate-200 max-h-64 overflow-y-auto divide-y divide-slate-200 text-xs">
              {unbatchedInboxes.map((ib) => (
                <div key={ib.email} className="px-5 py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <span className="font-medium text-slate-900">{ib.email}</span>
                    <span className="text-slate-400 ml-2">
                      {ib.folder_name ? `Folder: ${ib.folder_name}` : 'No folder'} · Day {ib.warmup_day}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {renderInboxReadiness(ib)}
                    <button
                      type="button"
                      onClick={() => onEditInbox(ib)}
                      className="text-blue-600 hover:underline font-medium cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 3. Ready for Campaigns Tab (Dedicated Showcase of Graduated Warmed Folders)
 * ============================================================================ */

interface ReadyForCampaignsTabProps {
  batches: WarmupBatch[];
  inboxes: WarmupInboxConfig[];
  inboxFolders: WarmupInboxFolder[];
  pipelineSettings: WarmupPipelineSettings;
  onUseFolderInCampaign: (folderName: string, emails: string[], folderId?: number | null) => void;
  onGoToPipeline: () => void;
}

export const ReadyForCampaignsTab: React.FC<ReadyForCampaignsTabProps> = ({
  batches,
  inboxes,
  inboxFolders,
  pipelineSettings,
  onUseFolderInCampaign,
  onGoToPipeline
}) => {
  const [search, setSearch] = useState('');
  const [folderFilter, setFolderFilter] = useState<string>('all');

  const graduatedBatches = useMemo(
    () => batches.filter((b) => b.status === 'ready' || b.status === 'graduated').sort((a, b) => a.batch_number - b.batch_number),
    [batches]
  );

  // Ready mailboxes = mailboxes explicitly passing readiness OR living inside a graduated Warmed Batch folder
  const graduatedBatchIds = useMemo(() => new Set(graduatedBatches.map((b) => b.id)), [graduatedBatches]);
  const graduatedFolderIds = useMemo(
    () => new Set(graduatedBatches.map((b) => b.target_folder_id).filter((id): id is number => id != null)),
    [graduatedBatches]
  );

  const readyMailboxes = useMemo(() => {
    return inboxes.filter(
      (i) =>
        i.readiness_status === 'ready' ||
        (i.batch_id != null && graduatedBatchIds.has(i.batch_id) && i.readiness_status !== 'needs_recovery') ||
        (i.folder_id != null && graduatedFolderIds.has(i.folder_id) && i.readiness_status !== 'needs_recovery')
    );
  }, [inboxes, graduatedBatchIds, graduatedFolderIds]);

  const totalReadyCapacity = useMemo(
    () => readyMailboxes.reduce((sum, m) => sum + (Number(m.send_daily_limit) || 30), 0),
    [readyMailboxes]
  );

  // Build folder cards combining graduated Warmed Batch folders + any other folders holding ready mailboxes
  const readyFolderCards = useMemo(() => {
    const cards: Array<{
      key: string;
      folderId: number | null;
      folderName: string;
      batchLabel: string;
      emails: string[];
      dailyCapacity: number;
      gmailPrimaryPct: number | null;
      gmailSpamPct: number | null;
      keepWarmTarget: number;
      graduatedAt: string | null;
    }> = [];

    const seenFolderIds = new Set<number>();

    for (const batch of graduatedBatches) {
      const folderObj = batch.target_folder_id != null
        ? inboxFolders.find((f) => f.id === batch.target_folder_id)
        : inboxFolders.find((f) => f.name.toLowerCase() === batch.target_folder_name.toLowerCase());

      const members = folderObj
        ? inboxes.filter((i) => i.folder_id === folderObj.id && i.readiness_status !== 'needs_recovery')
        : inboxes.filter((i) => i.batch_id === batch.id && i.readiness_status !== 'needs_recovery');

      if (folderObj) seenFolderIds.add(folderObj.id);

      cards.push({
        key: `batch-${batch.id}`,
        folderId: folderObj?.id ?? batch.target_folder_id,
        folderName: folderObj?.name || batch.target_folder_name,
        batchLabel: batch.name,
        emails: members.map((m) => m.email),
        dailyCapacity: members.reduce((s, m) => s + (Number(m.send_daily_limit) || 30), 0),
        gmailPrimaryPct: batch.gmailPrimaryPct,
        gmailSpamPct: batch.gmailSpamPct,
        keepWarmTarget: batch.keep_warm_daily_target,
        graduatedAt: batch.graduated_at
      });
    }

    // Also surface any other folder that has ready mailboxes
    for (const f of inboxFolders) {
      if (seenFolderIds.has(f.id)) continue;
      const readyInFolder = readyMailboxes.filter((m) => m.folder_id === f.id);
      if (readyInFolder.length === 0) continue;
      cards.push({
        key: `folder-${f.id}`,
        folderId: f.id,
        folderName: f.name,
        batchLabel: 'Verified Folder',
        emails: readyInFolder.map((m) => m.email),
        dailyCapacity: readyInFolder.reduce((s, m) => s + (Number(m.send_daily_limit) || 30), 0),
        gmailPrimaryPct: null,
        gmailSpamPct: 0,
        keepWarmTarget: pipelineSettings.keep_warm_daily_target,
        graduatedAt: null
      });
    }

    return cards;
  }, [graduatedBatches, inboxFolders, inboxes, readyMailboxes, pipelineSettings.keep_warm_daily_target]);

  const filteredReadyMailboxes = useMemo(() => {
    return readyMailboxes.filter((m) => {
      if (folderFilter !== 'all' && String(m.folder_id ?? 'none') !== folderFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          m.email.toLowerCase().includes(q) ||
          (m.folder_name || '').toLowerCase().includes(q) ||
          (m.batch_name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [readyMailboxes, folderFilter, search]);

  return (
    <div className="flex flex-col gap-5">
      {/* Top Ready-for-Campaigns Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            Warmed &amp; Ready for Campaigns
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Every mailbox below is verified out of Gmail Spam, organized into its own dedicated campaign folder, and protected with light Keep-Warm ({pipelineSettings.keep_warm_daily_target}/day).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 sm:gap-6 shrink-0 tabular-nums">
          <div>
            <div className="text-[11px] text-slate-500 font-medium">Ready Mailboxes</div>
            <div className="text-xl font-bold text-emerald-700">{readyMailboxes.length}</div>
          </div>
          <div className="h-8 w-px bg-slate-200" />
          <div>
            <div className="text-[11px] text-slate-500 font-medium">Campaign Capacity</div>
            <div className="text-xl font-bold text-slate-900">{totalReadyCapacity.toLocaleString()}/day</div>
          </div>
          {readyMailboxes.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onUseFolderInCampaign(
                  'All Campaign-Ready Mailboxes',
                  readyMailboxes.map((m) => m.email),
                  null
                )
              }
              className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Use All Ready
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Graduated Warmed Batch Folder Cards */}
      {readyFolderCards.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center flex flex-col items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <FolderCheck className="w-5 h-5" />
          </div>
          <div className="max-w-md">
            <h4 className="text-sm font-semibold text-slate-900">No graduated Warmed Batch folders yet</h4>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Once Batch 1 finishes warming ({pipelineSettings.min_warmup_days} days + Gmail Primary verification) or you graduate it from the Batch Pipeline, <span className="font-semibold text-slate-700">{pipelineSettings.folder_name_prefix} 1</span> appears here ready for 1-click campaign selection.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToPipeline}
            className="mt-1 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            Go to Batch Pipeline
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {readyFolderCards.map((card) => (
            <div
              key={card.key}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                      <FolderCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      {card.folderName}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {card.batchLabel} · Keep-Warm {card.keepWarmTarget}/day
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-emerald-700 whitespace-nowrap">
                    Ready
                  </span>
                </div>

                <div className="pt-2 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs tabular-nums">
                  <div>
                    <div className="text-slate-500">Verified Mailboxes</div>
                    <div className="text-base font-bold text-slate-900 mt-0.5">{card.emails.length}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Daily Capacity</div>
                    <div className="text-base font-bold text-slate-900 mt-0.5">{card.dailyCapacity.toLocaleString()}/day</div>
                  </div>
                </div>

                <div className="text-xs text-slate-600 tabular-nums">
                  Gmail Proof:{' '}
                  <span className="font-semibold text-emerald-700">
                    {card.gmailPrimaryPct != null ? `${card.gmailPrimaryPct}% Primary` : 'Verified Clean'}
                  </span>
                  {' · '}
                  <span className="font-semibold text-emerald-700">
                    {card.gmailSpamPct != null ? `${card.gmailSpamPct}% Spam` : '0% Spam'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={card.emails.length === 0}
                onClick={() => onUseFolderInCampaign(card.folderName, card.emails, card.folderId)}
                className="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                Use {card.folderName} in Campaign
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Searchable Table of All Campaign-Ready Mailboxes */}
      {readyMailboxes.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-sm font-semibold text-slate-900">
              All Campaign-Ready Mailboxes ({filteredReadyMailboxes.length})
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={folderFilter}
                onChange={(e) => setFolderFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="all">All Folders</option>
                {readyFolderCards
                  .filter((c) => c.folderId != null)
                  .map((c) => (
                    <option key={c.key} value={String(c.folderId)}>
                      {c.folderName} ({c.emails.length})
                    </option>
                  ))}
              </select>

              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ready mailbox..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Mobile Ready Mailboxes Card List (< 768px) */}
          <div className="md:hidden divide-y divide-slate-200 max-h-[420px] overflow-y-auto">
            {filteredReadyMailboxes.map((m) => (
              <div key={m.email} className="p-3.5 flex flex-col gap-1.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{m.email}</div>
                    <div className="text-[11px] text-slate-500">
                      {m.folder_name || 'Ready Pool'} · Day {m.warmup_day}
                    </div>
                  </div>
                  <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                    {m.send_daily_limit || 30}/day
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                  <span>
                    <span className="font-semibold text-emerald-700">
                      {m.gmail_primary_pct != null ? `${m.gmail_primary_pct}% Primary` : 'Inbox Verified'}
                    </span>
                    {' · '}
                    <span className="text-emerald-700 font-medium">
                      {m.gmail_spam_pct != null ? `${m.gmail_spam_pct}% Spam` : '0% Spam'}
                    </span>
                  </span>
                  <span className="text-slate-500">
                    {m.enabled ? `Keep-Warm ${m.current_daily_target}/d` : 'Paused'}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Ready Mailboxes Table (>= 768px) */}
          <div className="hidden md:block overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
                <tr className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 px-5">Mailbox</th>
                  <th className="py-2.5 px-3">Campaign Folder</th>
                  <th className="py-2.5 px-3">Gmail Verification</th>
                  <th className="py-2.5 px-3">Keep-Warm</th>
                  <th className="py-2.5 px-5 text-right">Daily Send Limit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredReadyMailboxes.map((m) => (
                  <tr key={m.email} className="hover:bg-slate-50/70">
                    <td className="py-3 px-5">
                      <div className="font-semibold text-slate-900">{m.email}</div>
                      <div className="text-[11px] text-slate-500">Day {m.warmup_day} · {m.batch_name || 'Verified'}</div>
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-800">
                      {m.folder_name || 'Ready Pool'}
                    </td>
                    <td className="py-3 px-3 tabular-nums">
                      <span className="font-semibold text-emerald-700">
                        {m.gmail_primary_pct != null ? `${m.gmail_primary_pct}% Primary` : 'Inbox Verified'}
                      </span>
                      {' · '}
                      <span className="text-emerald-700 font-medium">
                        {m.gmail_spam_pct != null ? `${m.gmail_spam_pct}% Spam` : '0% Spam'}
                      </span>
                    </td>
                    <td className="py-3 px-3 tabular-nums text-slate-600">
                      {m.enabled ? `${m.current_daily_target}/day active` : 'Paused'}
                    </td>
                    <td className="py-3 px-5 text-right font-semibold text-slate-900 tabular-nums">
                      {m.send_daily_limit || 30}/day
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
