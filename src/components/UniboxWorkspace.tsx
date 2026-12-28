import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Plus,
  RefreshCw,
  Reply,
  ReplyAll,
  Forward,
  Flag,
  Pin,
  Archive,
  Clock,
  Trash2,
  Search,
  ChevronRight,
  ChevronDown,
  Inbox,
  Send,
  FileText,
  AlertOctagon,
  Mail,
  MailOpen,
  Folder,
  FolderPlus,
  Paperclip,
  Download,
  Sun,
  Moon,
  X,
  Check,
  Filter,
  Star,
  AlertTriangle,
  Pencil,
  Layers,
  ShieldCheck,
  CornerUpLeft,
  CheckSquare,
  Square,
  RotateCcw,
  Menu,
  ArrowLeft
} from 'lucide-react';

export interface UniboxAttachmentMeta {
  filename: string;
  contentType: string;
  size: number;
  partIndex: number;
}

export interface UniboxMessageItem {
  id: number;
  message_id: string;
  raw_message_id?: string;
  thread_id?: string;
  thread_count?: number;
  sender_email: string;
  sender_name?: string | null;
  recipient_email: string;
  cc_emails?: string | null;
  subject: string;
  body_html?: string;
  body_text?: string;
  direction: 'inbound' | 'outbound';
  folder: string;
  account_email: string;
  account_label?: string;
  provider?: 'gmail' | 'yahoo' | 'outlook' | 'custom';
  date: string;
  unread: boolean;
  flagged?: boolean;
  pinned?: boolean;
  important?: boolean;
  replied?: boolean;
  category?: 'primary' | 'other';
  snoozed_until?: string | null;
  deleted_at?: string | null;
  in_reply_to?: string | null;
  references_header?: string | null;
  attachments_json?: UniboxAttachmentMeta[];
  is_alias?: boolean;
  alias_email?: string | null;
}

export interface UniboxAccountSummary {
  id: number;
  email: string;
  label: string;
  provider: 'gmail' | 'yahoo' | 'outlook' | 'custom';
  syncError: string | null;
  counts: {
    inbox: number;
    inboxUnread: number;
    sent: number;
    drafts: number;
    spam: number;
    trash: number;
    archive: number;
    allMail: number;
    totalUnread: number;
  };
}

export interface UniboxCustomFolder {
  id: number;
  slug: string;
  name: string;
  color: string;
  count: number;
}

export interface UniboxAliasItem {
  id: number;
  alias_email: string;
  target_account_email: string;
  display_name?: string | null;
}

interface UniboxWorkspaceProps {
  accounts: Array<{ email: string; name?: string; sender_name?: string }>;
  aliases: UniboxAliasItem[];
  detectedAliases: string[];
  showAliasManager: boolean;
  onToggleAliasManager: () => void;
  aliasManagerDrawer?: React.ReactNode;
  initialFolder?: string;
  initialAccount?: string;
  onToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  onAccountsUpdated?: () => void;
}

type FavoriteView = 'all_inboxes' | 'flagged' | 'unread' | 'unreplied' | 'snoozed' | 'trash';

interface UploadedAttachment {
  filename: string;
  contentType: string;
  size: number;
  contentBase64: string;
}

// =========================================================================
// SAFE HTML EMAIL SANITIZER (Zero XSS — also rendered inside sandboxed iframe)
// =========================================================================
function escapeHtmlChars(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function linkifyPlainText(text: string): string {
  const escaped = escapeHtmlChars(text);
  const linked = escaped.replace(
    /\b(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi,
    (url) => {
      const href = url.startsWith('http') ? url : `https://${url}`;
      return `<a href="${href}" target="_blank" rel="noopener noreferrer">${url}</a>`;
    }
  );
  return linked.replace(/\r?\n/g, '<br/>');
}

function sanitizeEmailHtml(rawHtml: string, rawText: string, darkContent: boolean): string {
  const hasHtmlTags = /<[a-z][\s\S]*>/i.test(rawHtml || '');
  let bodyContent = '';

  if (hasHtmlTags && rawHtml) {
    bodyContent = rawHtml
      // Strip dangerous tags and their contents
      .replace(/<\s*(script|style|iframe|object|embed|applet|form|input|button|textarea|select|meta|base|link)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*(script|iframe|object|embed|applet|form|input|button|textarea|select|meta|base|link)[^>]*\/?>/gi, '')
      // Strip inline event handlers (onclick, onerror, onload, etc.)
      .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      // Neutralize javascript:, vbscript:, data:text/html in href/src
      .replace(/(href|src)\s*=\s*(["'])\s*(javascript|vbscript|data:text\/html)[^"']*\2/gi, '$1="#"')
      .replace(/(href|src)\s*=\s*(javascript|vbscript):[^\s>]*/gi, '$1="#"')
      // Ensure links open safely in new tabs
      .replace(/<a\b(?![^>]*\btarget=)/gi, '<a target="_blank" rel="noopener noreferrer" ');
  } else {
    bodyContent = `<div class="plain-text">${linkifyPlainText(rawText || rawHtml || '')}</div>`;
  }

  const bg = darkContent ? '#1b1b1f' : '#ffffff';
  const fg = darkContent ? '#e4e4e7' : '#18181b';
  const linkColor = darkContent ? '#60a5fa' : '#2563eb';
  const quoteBorder = darkContent ? '#3f3f46' : '#cbd5e1';
  const quoteText = darkContent ? '#a1a1aa' : '#52525b';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: ${bg};
    color: ${fg};
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    font-size: 14px;
    line-height: 1.65;
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  body { padding: 4px 2px 16px 2px; }
  a { color: ${linkColor}; text-decoration: underline; }
  img { max-width: 100%; height: auto; border-radius: 6px; }
  table { max-width: 100% !important; border-collapse: collapse; }
  pre, code { white-space: pre-wrap; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; }
  blockquote {
    margin: 12px 0;
    padding-left: 12px;
    border-left: 2px solid ${quoteBorder};
    color: ${quoteText};
  }
  .plain-text { white-space: normal; }
  ${darkContent ? `
  /* Gently adapt hardcoded light-background inline email wrappers in dark reading mode */
  div, p, span, td, th, li, h1, h2, h3, h4, font {
    color: ${fg} !important;
    background-color: transparent !important;
  }
  a, a * { color: ${linkColor} !important; }
  ` : ''}
</style>
</head>
<body>${bodyContent}</body>
</html>`;
}

// =========================================================================
// PROVIDER ICONS (Crisp Inline SVGs matching Gmail / Yahoo / Outlook / Custom)
// =========================================================================
const ProviderIcon: React.FC<{ provider?: 'gmail' | 'yahoo' | 'outlook' | 'custom'; className?: string }> = ({
  provider = 'custom',
  className = 'w-4 h-4'
}) => {
  if (provider === 'gmail') {
    return (
      <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-label="Gmail">
        <path fill="#EA4335" d="M20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H17V9.9L12 13.7 7 9.9V20H5.5A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4h.6L12 8.4 17.9 4h.6A1.5 1.5 0 0 1 20 5.5Z" />
        <path fill="#4285F4" d="M4 5.5v13A1.5 1.5 0 0 0 5.5 20H7V9.9L4 7.6V5.5Z" />
        <path fill="#34A853" d="M20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H17V9.9l3-2.3V5.5Z" />
        <path fill="#FBBC05" d="M17 9.9 20 7.6V5.5A1.5 1.5 0 0 0 18.5 4h-.6L17 4.7v5.2Z" />
      </svg>
    );
  }
  if (provider === 'yahoo') {
    return (
      <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-label="Yahoo">
        <circle cx="12" cy="12" r="10" fill="#6001D2" />
        <path fill="#FFFFFF" d="M8.1 7.2h2.2l1.8 4.1 1.9-4.1h2.1l-3.1 6.2V17h-2v-3.6L8.1 7.2Z" />
        <circle cx="17" cy="15.7" r="1.2" fill="#FFFFFF" />
      </svg>
    );
  }
  if (provider === 'outlook') {
    return (
      <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-label="Outlook">
        <rect x="2.5" y="4.5" width="19" height="15" rx="2.5" fill="#0078D4" />
        <path d="M3.5 6.5 12 12.6l8.5-6.1" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-label="IMAP Mailbox">
      <circle cx="12" cy="12" r="9.5" fill="#0284C7" />
      <ellipse cx="12" cy="12" rx="4.5" ry="9.2" fill="none" stroke="#E0F2FE" strokeWidth="1.4" />
      <path d="M3 12h18M4.8 7.5h14.4M4.8 16.5h14.4" stroke="#E0F2FE" strokeWidth="1.3" fill="none" />
    </svg>
  );
};

// =========================================================================
// AVATAR + DATE GROUPING HELPERS
// =========================================================================
const AVATAR_PALETTE = [
  'bg-rose-600 text-white',
  'bg-amber-600 text-white',
  'bg-emerald-600 text-white',
  'bg-sky-600 text-white',
  'bg-indigo-600 text-white',
  'bg-violet-600 text-white',
  'bg-teal-600 text-white',
  'bg-orange-600 text-white'
];

function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

function getInitials(nameOrEmail: string): string {
  const clean = String(nameOrEmail || '?').replace(/["'<>]/g, '').trim();
  if (!clean) return '?';
  const beforeAt = clean.includes('@') && !clean.includes(' ') ? clean.split('@')[0] : clean;
  const parts = beforeAt.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return beforeAt.slice(0, 2).toUpperCase();
}

function formatMessageTime(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const diffDays = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  if (diffDays < 7) {
    return `${d.toLocaleDateString([], { weekday: 'short' })} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function getDateGroupLabel(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return 'Earlier';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfLastWeek = startOfToday - 7 * 86_400_000;
  const ts = d.getTime();
  if (ts >= startOfToday) return 'Today';
  if (ts >= startOfYesterday) return 'Yesterday';
  if (ts >= startOfLastWeek) return 'Last Week';
  return 'Earlier';
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// =========================================================================
// SANDBOXED EMAIL BODY FRAME
// =========================================================================
const SandboxedEmailFrame: React.FC<{ html: string; text: string; darkContent: boolean }> = ({ html, text, darkContent }) => {
  const srcDoc = useMemo(() => sanitizeEmailHtml(html, text, darkContent), [html, text, darkContent]);
  const estimatedLines = Math.max(8, Math.min(45, (text || html || '').split(/\n|<br|<p/i).length + 4));
  const minHeightPx = Math.max(240, estimatedLines * 22);

  return (
    <iframe
      title="Email message content"
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      srcDoc={srcDoc}
      style={{ minHeight: `${minHeightPx}px` }}
      className="w-full border-0 rounded-lg bg-transparent"
    />
  );
};

// =========================================================================
// MAIN UNIBOX WORKSPACE COMPONENT
// =========================================================================
export const UniboxWorkspace: React.FC<UniboxWorkspaceProps> = ({
  accounts: propAccounts,
  aliases,
  detectedAliases,
  showAliasManager,
  onToggleAliasManager,
  aliasManagerDrawer,
  initialFolder,
  initialAccount,
  onToast,
  onAccountsUpdated
}) => {
  // Theme: Default Dark Mode matching eM Client screenshots, with Light Mode toggle
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('outreach_unibox_theme');
      if (saved === 'light') return false;
    } catch {
      // ignore
    }
    return true;
  });
  const [emailContentDark, setEmailContentDark] = useState<boolean>(true);

  useEffect(() => {
    try {
      localStorage.setItem('outreach_unibox_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
    setEmailContentDark(darkMode);
  }, [darkMode]);

  // Navigation state (Favorites view OR specific Account + Folder OR Custom Folder)
  const [activeView, setActiveView] = useState<FavoriteView | null>(() => {
    if (initialFolder && initialFolder !== 'inbox') return null;
    if (initialAccount && initialAccount !== 'All Mailboxes') return null;
    return 'all_inboxes';
  });
  const [activeAccount, setActiveAccount] = useState<string>(initialAccount || 'All Mailboxes');
  const [activeFolder, setActiveFolder] = useState<string>(initialFolder || 'inbox');
  const [activeCategory, setActiveCategory] = useState<'primary' | 'other'>('primary');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('');

  // Quick Filters
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [filterUnreadOnly, setFilterUnreadOnly] = useState(false);
  const [filterFlaggedOnly, setFilterFlaggedOnly] = useState(false);
  const [filterHasAttachments, setFilterHasAttachments] = useState(false);

  // Sidebar tree expansion
  const [favoritesOpen, setFavoritesOpen] = useState(true);
  const [expandedAccounts, setExpandedAccounts] = useState<Record<string, boolean>>({});
  const [customFoldersOpen, setCustomFoldersOpen] = useState(true);
  const [collapsedDateGroups, setCollapsedDateGroups] = useState<Record<string, boolean>>({});

  // Mobile phone-native navigation state (< 1024px)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<'list' | 'detail'>('list');

  // Data state
  const [favoritesCounts, setFavoritesCounts] = useState({
    allInboxes: 0,
    allInboxesUnread: 0,
    flagged: 0,
    unread: 0,
    unreplied: 0,
    snoozed: 0,
    trash: 0
  });
  const [trashRetentionDays, setTrashRetentionDays] = useState<number>(30);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [accountSummaries, setAccountSummaries] = useState<UniboxAccountSummary[]>([]);
  const [syncErrors, setSyncErrors] = useState<Array<{ email: string; error: string; at: string }>>([]);
  const [showSyncErrorsPopover, setShowSyncErrorsPopover] = useState(false);

  const [messages, setMessages] = useState<UniboxMessageItem[]>([]);
  const [customFolders, setCustomFolders] = useState<UniboxCustomFolder[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncingAccountEmail, setSyncingAccountEmail] = useState<string | null>(null);

  // Selection & Reading Pane
  const [selectedMessage, setSelectedMessage] = useState<UniboxMessageItem | null>(null);
  const [threadMessages, setThreadMessages] = useState<UniboxMessageItem[]>([]);
  const [expandedThreadIds, setExpandedThreadIds] = useState<Record<number, boolean>>({});
  const [checkedIds, setCheckedIds] = useState<Set<number>>(new Set());
  const [isMutating, setIsMutating] = useState(false);

  // Popovers & Menus
  const [showSnoozeMenu, setShowSnoozeMenu] = useState(false);
  const [showMoveMenu, setShowMoveMenu] = useState(false);

  // Inline Account Rename
  const [editingAccountEmail, setEditingAccountEmail] = useState<string | null>(null);
  const [editingAccountLabel, setEditingAccountLabel] = useState('');

  // Custom Folder Create/Delete
  const [showNewFolderForm, setShowNewFolderForm] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderColor, setNewFolderColor] = useState('blue');
  const [isSavingFolder, setIsSavingFolder] = useState(false);
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<number | null>(null);

  // Inline Reply / Reply All / Forward state
  const [replyMode, setReplyMode] = useState<'reply' | 'reply_all' | 'forward'>('reply');
  const [replyTo, setReplyTo] = useState('');
  const [replyCc, setReplyCc] = useState('');
  const [replyBcc, setReplyBcc] = useState('');
  const [showReplyCcBcc, setShowReplyCcBcc] = useState(false);
  const [replyFromAddress, setReplyFromAddress] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<UploadedAttachment[]>([]);
  const [isSendingReply, setIsSendingReply] = useState(false);
  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);

  // Compose Modal (+ New / Edit Draft)
  const [showComposeModal, setShowComposeModal] = useState(false);
  const [composeDraftId, setComposeDraftId] = useState<number | null>(null);
  const [composeFrom, setComposeFrom] = useState('');
  const [composeTo, setComposeTo] = useState('');
  const [composeCc, setComposeCc] = useState('');
  const [composeBcc, setComposeBcc] = useState('');
  const [showComposeCcBcc, setShowComposeCcBcc] = useState(false);
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeAttachments, setComposeAttachments] = useState<UploadedAttachment[]>([]);
  const [isSendingCompose, setIsSendingCompose] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const composeFileInputRef = useRef<HTMLInputElement | null>(null);

  // Debounce global search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 260);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Sync external initialFolder / initialAccount changes (e.g. clicking "Open Unibox" from another route)
  useEffect(() => {
    if (initialFolder && initialFolder !== 'inbox') {
      setActiveView(null);
      setActiveFolder(initialFolder);
    }
    if (initialAccount && initialAccount !== 'All Mailboxes') {
      setActiveView(null);
      setActiveAccount(initialAccount);
    }
  }, [initialFolder, initialAccount]);

  const fetchSummary = useCallback(async () => {
    try {
      const res = await fetch('/api/unibox/summary');
      const data = await res.json();
      if (data.success) {
        if (data.favorites) {
          setFavoritesCounts((prev) => ({ ...prev, ...data.favorites }));
        }
        if (Number(data.trashRetentionDays) > 0) {
          setTrashRetentionDays(Number(data.trashRetentionDays));
        }
        setAccountSummaries(Array.isArray(data.accounts) ? data.accounts : []);
        setSyncErrors(Array.isArray(data.syncErrors) ? data.syncErrors : []);
      }
    } catch {
      // non-fatal
    }
  }, []);

  const fetchMessages = useCallback(async () => {
    setIsLoadingMessages(true);
    try {
      const params = new URLSearchParams();
      if (activeView) {
        params.set('view', activeView);
      } else {
        params.set('folder', activeFolder);
        params.set('account', activeAccount);
      }
      if (activeView === 'all_inboxes' || (!activeView && activeFolder === 'inbox')) {
        params.set('category', activeCategory);
      } else {
        params.set('category', 'all');
      }
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (filterUnreadOnly) params.set('unreadOnly', 'true');
      if (filterFlaggedOnly) params.set('flaggedOnly', 'true');
      if (filterHasAttachments) params.set('hasAttachments', 'true');

      const res = await fetch(`/api/unibox/messages?${params.toString()}`);
      const data = await res.json();
      const nextMsgs: UniboxMessageItem[] = Array.isArray(data.messages) ? data.messages : [];
      setMessages(nextMsgs);
      if (Array.isArray(data.customFolders)) setCustomFolders(data.customFolders);

      setSelectedMessage((prev) => {
        if (!prev) return nextMsgs[0] || null;
        const refreshed = nextMsgs.find((m) => m.id === prev.id);
        return refreshed || nextMsgs[0] || null;
      });
    } catch {
      // non-fatal
    } finally {
      setIsLoadingMessages(false);
    }
  }, [activeView, activeFolder, activeAccount, activeCategory, debouncedSearch, filterUnreadOnly, filterFlaggedOnly, filterHasAttachments]);

  const refreshAll = useCallback(async () => {
    await Promise.all([fetchSummary(), fetchMessages()]);
  }, [fetchSummary, fetchMessages]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    setConfirmEmptyTrash(false);
    fetchMessages();
  }, [fetchMessages]);

  // Fetch full conversation thread when selectedMessage changes
  useEffect(() => {
    if (!selectedMessage) {
      setThreadMessages([]);
      return;
    }
    // Prepare inline reply defaults
    const defaultFrom = selectedMessage.alias_email || selectedMessage.account_email || propAccounts[0]?.email || '';
    setReplyFromAddress(defaultFrom);
    setReplyMode('reply');
    const counterparty =
      selectedMessage.direction === 'inbound' ? selectedMessage.sender_email : selectedMessage.recipient_email;
    setReplyTo(counterparty);
    setReplyCc('');
    setReplyBcc('');
    setShowReplyCcBcc(false);
    setReplyAttachments([]);

    let cancelled = false;
    (async () => {
      try {
        const params = new URLSearchParams({
          threadId: selectedMessage.thread_id || '',
          accountEmail: selectedMessage.account_email || '',
          messageId: String(selectedMessage.id)
        });
        const res = await fetch(`/api/unibox/thread?${params.toString()}`);
        const data = await res.json();
        if (!cancelled && data.success && Array.isArray(data.messages) && data.messages.length > 0) {
          setThreadMessages(data.messages);
          const newest = data.messages[data.messages.length - 1];
          setExpandedThreadIds({ [newest.id]: true, [selectedMessage.id]: true });
        } else if (!cancelled) {
          setThreadMessages([selectedMessage]);
          setExpandedThreadIds({ [selectedMessage.id]: true });
        }
      } catch {
        if (!cancelled) {
          setThreadMessages([selectedMessage]);
          setExpandedThreadIds({ [selectedMessage.id]: true });
        }
      }
    })();

    // Auto-mark unread message as read when opened
    if (selectedMessage.unread) {
      fetch('/api/unibox/flags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: selectedMessage.id, unread: false })
      })
        .then(() => {
          setMessages((prev) => prev.map((m) => (m.id === selectedMessage.id ? { ...m, unread: false } : m)));
          setSelectedMessage((prev) => (prev && prev.id === selectedMessage.id ? { ...prev, unread: false } : prev));
          fetchSummary();
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [selectedMessage?.id]);

  // Actions
  const handleSync = async (specificAccountEmail?: string) => {
    setIsSyncing(true);
    if (specificAccountEmail) setSyncingAccountEmail(specificAccountEmail);
    try {
      const res = await fetch('/api/unibox/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(specificAccountEmail ? { accountEmail: specificAccountEmail } : {})
      });
      const data = await res.json();
      if (data.success) {
        onToast(data.message || 'Unibox synced.', 'success');
        await refreshAll();
      } else {
        onToast(data.error || 'IMAP sync failed', 'error');
      }
    } catch (err: any) {
      onToast(err.message || 'Sync failed', 'error');
    } finally {
      setIsSyncing(false);
      setSyncingAccountEmail(null);
    }
  };

  const getTargetIds = (): number[] => {
    if (checkedIds.size > 0) return Array.from(checkedIds);
    return selectedMessage ? [selectedMessage.id] : [];
  };

  const handleUpdateFlags = async (
    ids: number[],
    payload: {
      unread?: boolean;
      flagged?: boolean;
      pinned?: boolean;
      important?: boolean;
      snoozedUntil?: string | null;
      category?: 'primary' | 'other';
    },
    successToast?: string
  ) => {
    if (ids.length === 0) return;
    setIsMutating(true);
    try {
      const res = await fetch('/api/unibox/flags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, ...payload })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Action failed');
      if (successToast) onToast(successToast, 'success');
      setCheckedIds(new Set());
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Could not update message', 'error');
    } finally {
      setIsMutating(false);
      setShowSnoozeMenu(false);
    }
  };

  const handleMoveMessages = async (ids: number[], targetFolder: string) => {
    if (ids.length === 0) return;
    setIsMutating(true);
    setShowMoveMenu(false);
    try {
      const res = await fetch('/api/unibox/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, targetFolder })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Move failed');
      onToast(data.message || `Moved ${ids.length} message(s).`, 'success');
      setCheckedIds(new Set());
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Move error', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const isTrashView = activeView === 'trash' || (!activeView && activeFolder === 'trash');

  const handleDeleteMessages = async (ids: number[], forcePermanent = false) => {
    if (ids.length === 0) return;
    setIsMutating(true);
    try {
      const permanent = forcePermanent || isTrashView;
      const res = await fetch('/api/unibox/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, permanent })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Delete failed');
      const days = Number(data.trashRetentionDays) || trashRetentionDays;
      if (data.permanentlyDeleted > 0 && data.movedToTrash === 0) {
        onToast(`Permanently deleted ${data.permanentlyDeleted} message(s).`, 'info');
      } else if (data.movedToTrash > 0) {
        onToast(`Moved ${data.movedToTrash} message(s) to Trash (auto-deletes after ${days} days).`, 'info');
      }
      setCheckedIds(new Set());
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Delete failed', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const handleEmptyTrash = async () => {
    setIsMutating(true);
    try {
      const scopeAccount = !activeView && activeAccount && activeAccount !== 'All Mailboxes' ? activeAccount : undefined;
      const res = await fetch('/api/unibox/trash/empty', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(scopeAccount ? { accountEmail: scopeAccount } : {})
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to empty Trash');
      onToast(data.message || 'Trash emptied.', 'success');
      setConfirmEmptyTrash(false);
      setCheckedIds(new Set());
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Could not empty Trash', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const handleSnoozePreset = (preset: 'later_today' | 'tomorrow' | 'next_week' | 'clear') => {
    const ids = getTargetIds();
    if (ids.length === 0) return;
    if (preset === 'clear') {
      handleUpdateFlags(ids, { snoozedUntil: null }, 'Snooze cleared — returned to Inbox.');
      return;
    }
    const now = new Date();
    let until = new Date(now.getTime() + 3 * 3600_000);
    if (preset === 'tomorrow') {
      until = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0);
    } else if (preset === 'next_week') {
      until = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 9, 0, 0);
    }
    handleUpdateFlags(ids, { snoozedUntil: until.toISOString() }, `Snoozed until ${until.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`);
  };

  const prepareReplyMode = (mode: 'reply' | 'reply_all' | 'forward', msgOverride?: UniboxMessageItem) => {
    const target = msgOverride || selectedMessage;
    if (!target) return;
    setReplyMode(mode);
    const ownEmail = String(target.account_email || '').toLowerCase();
    const counterparty = target.direction === 'inbound' ? target.sender_email : target.recipient_email;
    if (mode === 'reply') {
      setReplyTo(counterparty);
      setReplyCc('');
      setShowReplyCcBcc(false);
    } else if (mode === 'reply_all') {
      setReplyTo(counterparty);
      const ccParts = [
        ...(target.cc_emails ? target.cc_emails.split(',') : []),
        ...(target.direction === 'inbound' && target.recipient_email ? [target.recipient_email] : [])
      ]
        .map((s) => s.trim())
        .filter((s) => s && s.includes('@') && s.toLowerCase() !== ownEmail && s.toLowerCase() !== counterparty.toLowerCase());
      setReplyCc(Array.from(new Set(ccParts)).join(', '));
      setShowReplyCcBcc(true);
    } else {
      setReplyTo('');
      setReplyCc('');
      setShowReplyCcBcc(false);
      const fwdHeader = `\n\n---------- Forwarded message ----------\nFrom: ${target.sender_name ? `${target.sender_name} <${target.sender_email}>` : target.sender_email}\nDate: ${new Date(target.date).toLocaleString()}\nSubject: ${target.subject || 'No Subject'}\nTo: ${target.recipient_email}\n\n${target.body_text || ''}`;
      setReplyText(fwdHeader);
    }
    setTimeout(() => replyInputRef.current?.focus(), 60);
  };

  const handleAttachFiles = async (files: FileList | null, target: 'reply' | 'compose') => {
    if (!files || files.length === 0) return;
    const loaded: UploadedAttachment[] = [];
    for (const file of Array.from(files)) {
      if (file.size > 10 * 1024 * 1024) {
        onToast(`"${file.name}" exceeds the 10 MB attachment limit.`, 'warning');
        continue;
      }
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      loaded.push({
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
        size: file.size,
        contentBase64: base64
      });
    }
    if (target === 'reply') setReplyAttachments((prev) => [...prev, ...loaded]);
    else setComposeAttachments((prev) => [...prev, ...loaded]);
  };

  const handleSendReply = async () => {
    if (!selectedMessage || !replyText.trim()) return;
    const recipient = replyTo.trim();
    if (!recipient || !recipient.includes('@')) {
      onToast('Please enter a valid recipient email address.', 'warning');
      return;
    }
    const sender = selectedMessage.account_email || accountSummaries[0]?.email || propAccounts[0]?.email || '';
    const fromAlias = replyFromAddress && replyFromAddress.toLowerCase() !== sender.toLowerCase() ? replyFromAddress : undefined;
    const rawSubj = selectedMessage.subject || 'Conversation';
    const subj =
      replyMode === 'forward'
        ? rawSubj.toLowerCase().startsWith('fwd:') ? rawSubj : `Fwd: ${rawSubj}`
        : rawSubj.toLowerCase().startsWith('re:') ? rawSubj : `Re: ${rawSubj}`;
    const bodyHtml = replyText
      .split(/\r?\n\r?\n/)
      .map((p) => `<p>${escapeHtmlChars(p).replace(/\r?\n/g, '<br/>')}</p>`)
      .join('');

    setIsSendingReply(true);
    try {
      const res = await fetch('/api/unibox/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderEmail: sender,
          fromAliasEmail: fromAlias,
          recipientEmail: recipient,
          cc: replyCc.trim() || undefined,
          bcc: replyBcc.trim() || undefined,
          subject: subj,
          body: bodyHtml,
          inReplyTo: replyMode !== 'forward' ? selectedMessage.raw_message_id : undefined,
          references: replyMode !== 'forward'
            ? [selectedMessage.references_header, selectedMessage.raw_message_id].filter(Boolean).join(' ')
            : undefined,
          threadId: replyMode !== 'forward' ? selectedMessage.thread_id : undefined,
          originalMessageId: replyMode !== 'forward' ? selectedMessage.id : undefined,
          attachments: replyAttachments.length > 0 ? replyAttachments : undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to send');
      onToast(`${replyMode === 'forward' ? 'Forwarded' : 'Reply sent'} as ${fromAlias || sender}.`, 'success');
      setReplyText('');
      setReplyAttachments([]);
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Reply failed', 'error');
    } finally {
      setIsSendingReply(false);
    }
  };

  const openComposeModal = (draft?: UniboxMessageItem) => {
    const defaultSender =
      draft?.account_email ||
      (activeAccount && activeAccount !== 'All Mailboxes' && activeAccount !== 'Aliases Only' ? activeAccount : '') ||
      accountSummaries[0]?.email ||
      propAccounts[0]?.email ||
      '';
    setComposeDraftId(draft ? draft.id : null);
    setComposeFrom(defaultSender);
    setComposeTo(draft && draft.recipient_email !== '(Draft recipient)' ? draft.recipient_email : '');
    setComposeCc(draft?.cc_emails || '');
    setComposeBcc('');
    setShowComposeCcBcc(Boolean(draft?.cc_emails));
    setComposeSubject(draft?.subject && draft.subject !== '(No Subject)' ? draft.subject : '');
    setComposeBody(draft?.body_text || '');
    setComposeAttachments([]);
    setShowComposeModal(true);
  };

  const handleSendCompose = async () => {
    if (!composeFrom || !composeTo.trim() || !composeSubject.trim() || !composeBody.trim()) {
      onToast('From, To, Subject, and Message are required.', 'warning');
      return;
    }
    setIsSendingCompose(true);
    try {
      const res = await fetch('/api/unibox/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderEmail: composeFrom,
          recipientEmail: composeTo.trim(),
          cc: composeCc.trim() || undefined,
          bcc: composeBcc.trim() || undefined,
          subject: composeSubject.trim(),
          body: composeBody,
          draftId: composeDraftId || undefined,
          attachments: composeAttachments.length > 0 ? composeAttachments : undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to send email');
      onToast(`Email sent from ${composeFrom} to ${composeTo.trim()}.`, 'success');
      setShowComposeModal(false);
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Send failed', 'error');
    } finally {
      setIsSendingCompose(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!composeFrom) {
      onToast('Select a From mailbox to save draft.', 'warning');
      return;
    }
    setIsSavingDraft(true);
    try {
      const res = await fetch('/api/unibox/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: composeDraftId || undefined,
          senderEmail: composeFrom,
          recipientEmail: composeTo.trim(),
          cc: composeCc.trim(),
          subject: composeSubject.trim() || '(No Subject)',
          body: composeBody
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save draft');
      onToast('Draft saved to Drafts folder.', 'success');
      setShowComposeModal(false);
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Could not save draft', 'error');
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleSaveAccountLabel = async (email: string) => {
    const trimmed = editingAccountLabel.trim();
    if (!trimmed) {
      setEditingAccountEmail(null);
      return;
    }
    try {
      const res = await fetch(`/api/accounts/${encodeURIComponent(email)}/label`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: trimmed })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Rename failed');
      onToast(`Renamed mailbox to "${trimmed}".`, 'success');
      setEditingAccountEmail(null);
      await refreshAll();
      onAccountsUpdated?.();
    } catch (err: any) {
      onToast(err.message || 'Could not rename mailbox', 'error');
    }
  };

  const handleCreateCustomFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setIsSavingFolder(true);
    try {
      const res = await fetch('/api/unibox/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newFolderName.trim(), color: newFolderColor })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not create folder');
      setNewFolderName('');
      setShowNewFolderForm(false);
      onToast(`Created folder "${data.folder?.name}".`, 'success');
      await fetchMessages();
    } catch (err: any) {
      onToast(err.message || 'Folder creation failed', 'error');
    } finally {
      setIsSavingFolder(false);
    }
  };

  const handleDeleteCustomFolder = async (folder: UniboxCustomFolder) => {
    try {
      const res = await fetch(`/api/unibox/folders/${folder.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not delete folder');
      if (!activeView && activeFolder === folder.slug) {
        setActiveView('all_inboxes');
        setActiveFolder('inbox');
      }
      setConfirmDeleteFolderId(null);
      onToast(data.message || `Deleted folder "${folder.name}".`, 'info');
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Delete folder failed', 'error');
    }
  };

  // Filtered sidebar accounts
  const visibleAccounts = useMemo(() => {
    const list: UniboxAccountSummary[] = accountSummaries.length > 0
      ? accountSummaries
      : propAccounts.map((a, idx) => ({
          id: idx + 1,
          email: a.email,
          label: a.name || a.sender_name || a.email,
          provider: a.email.toLowerCase().endsWith('@gmail.com')
            ? 'gmail'
            : a.email.toLowerCase().endsWith('@yahoo.com')
              ? 'yahoo'
              : /@(outlook|hotmail|live)\./i.test(a.email)
                ? 'outlook'
                : 'custom',
          syncError: null,
          counts: { inbox: 0, inboxUnread: 0, sent: 0, drafts: 0, spam: 0, trash: 0, archive: 0, allMail: 0, totalUnread: 0 }
        }));
    if (!accountFilter.trim()) return list;
    const q = accountFilter.trim().toLowerCase();
    return list.filter((a) => a.label.toLowerCase().includes(q) || a.email.toLowerCase().includes(q));
  }, [accountSummaries, propAccounts, accountFilter]);

  // Group messages by Today / Yesterday / Last Week / Earlier
  const groupedMessages = useMemo(() => {
    const groups: Array<{ label: string; items: UniboxMessageItem[] }> = [];
    const order = ['Today', 'Yesterday', 'Last Week', 'Earlier'];
    const map = new Map<string, UniboxMessageItem[]>();
    for (const msg of messages) {
      const lbl = getDateGroupLabel(msg.date);
      if (!map.has(lbl)) map.set(lbl, []);
      map.get(lbl)!.push(msg);
    }
    for (const lbl of order) {
      const items = map.get(lbl);
      if (items && items.length > 0) groups.push({ label: lbl, items });
    }
    return groups;
  }, [messages]);

  const showCategoryTabs = activeView === 'all_inboxes' || (!activeView && activeFolder === 'inbox');
  const activeFilterCount = (filterUnreadOnly ? 1 : 0) + (filterFlaggedOnly ? 1 : 0) + (filterHasAttachments ? 1 : 0);

  const toggleAllChecked = () => {
    if (checkedIds.size === messages.length && messages.length > 0) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(messages.map((m) => m.id)));
    }
  };

  const toggleOneChecked = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAccountFolder = (email: string, folder: string) => {
    setActiveView(null);
    setActiveAccount(email);
    setActiveFolder(folder);
    setCheckedIds(new Set());
    setMobileSidebarOpen(false);
    setMobilePane('list');
  };

  const selectFavoriteView = (view: FavoriteView) => {
    setActiveView(view);
    setActiveAccount('All Mailboxes');
    setActiveFolder('inbox');
    setCheckedIds(new Set());
    setMobileSidebarOpen(false);
    setMobilePane('list');
  };

  const targetIds = getTargetIds();
  const hasSelection = targetIds.length > 0;

  return (
    <div className={`${darkMode ? 'dark' : ''} flex-1 flex flex-col min-h-0 overflow-hidden rounded-none sm:rounded-xl border-y sm:border border-slate-200 dark:border-[#2c2c34] bg-white dark:bg-[#141417] text-slate-900 dark:text-[#e4e4e7] shadow-xs`}>
      {/* ============================================================ */}
      {/* TOP COMMAND BAR (Desktop Ribbon + Mobile Compact Toolbar)    */}
      {/* ============================================================ */}
      <div className="shrink-0 border-b border-slate-200 dark:border-[#2c2c34] bg-slate-50 dark:bg-[#1b1b1f]">
        <div className="h-12 px-2.5 sm:px-3 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
        {/* Left: Mobile Folders Menu + New + Refresh + Sync Errors + Desktop Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            className="lg:hidden h-9 w-9 rounded-lg flex items-center justify-center text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] transition cursor-pointer shrink-0"
            aria-label="Open folders and mailboxes"
            title="Folders & Mailboxes"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => openComposeModal()}
            className="h-9 lg:h-8 px-3 rounded-lg lg:rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>New</span>
          </button>

          <button
            type="button"
            onClick={() => handleSync(!activeView && activeAccount !== 'All Mailboxes' && activeAccount !== 'Aliases Only' ? activeAccount : undefined)}
            disabled={isSyncing}
            title={!activeView && activeAccount !== 'All Mailboxes' ? `Refresh ${activeAccount}` : 'Refresh all connected mailboxes'}
            className="h-9 lg:h-8 px-2.5 rounded-lg lg:rounded-md text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-amber-500' : ''}`} />
            <span className="hidden sm:inline">{isSyncing ? 'Syncing' : 'Refresh'}</span>
          </button>

          {syncErrors.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowSyncErrorsPopover((v) => !v)}
                className="h-9 lg:h-8 px-2 rounded-lg lg:rounded-md text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center gap-1 cursor-pointer tabular-nums whitespace-nowrap shrink-0"
                title="View IMAP sync errors"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{syncErrors.length}</span>
              </button>
              {showSyncErrorsPopover && (
                <div className="fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-24 sm:top-9 z-50 sm:w-80 rounded-xl sm:rounded-lg border border-slate-200 dark:border-[#34343e] bg-white dark:bg-[#202026] shadow-xl p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>Mailbox Connection Warnings</span>
                    <button type="button" onClick={() => setShowSyncErrorsPopover(false)} className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 cursor-pointer">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {syncErrors.map((err) => (
                      <div key={err.email} className="text-[11px] p-2 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-rose-700 dark:text-rose-300 truncate">{err.email}</span>
                          <button
                            type="button"
                            onClick={() => handleSync(err.email)}
                            disabled={isSyncing}
                            className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-600/15 text-rose-700 dark:text-rose-200 hover:bg-rose-600/25 cursor-pointer disabled:opacity-50"
                          >
                            Retry
                          </button>
                        </div>
                        <div className="text-rose-600/90 dark:text-rose-200/80 mt-0.5 leading-snug">{err.error}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Desktop Message Action Ribbon (on mobile these live inside the Reader Top Bar) */}
          <div className="hidden lg:flex items-center gap-1">
          <div className="w-px h-5 bg-slate-200 dark:bg-[#2f2f38] mx-1" />

          {/* Message Actions */}
          <button
            type="button"
            disabled={!selectedMessage}
            onClick={() => prepareReplyMode('reply')}
            className="h-8 px-2 rounded-md text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] disabled:opacity-35 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            title="Reply"
          >
            <Reply className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Reply</span>
          </button>
          <button
            type="button"
            disabled={!selectedMessage}
            onClick={() => prepareReplyMode('reply_all')}
            className="h-8 px-2 rounded-md text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] disabled:opacity-35 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            title="Reply All"
          >
            <ReplyAll className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Reply All</span>
          </button>
          <button
            type="button"
            disabled={!selectedMessage}
            onClick={() => prepareReplyMode('forward')}
            className="h-8 px-2 rounded-md text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] disabled:opacity-35 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            title="Forward"
          >
            <Forward className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Forward</span>
          </button>

          <div className="w-px h-5 bg-slate-200 dark:bg-[#2f2f38] mx-0.5" />

          <button
            type="button"
            disabled={!hasSelection || isMutating}
            onClick={() => handleUpdateFlags(targetIds, { flagged: !selectedMessage?.flagged }, selectedMessage?.flagged ? 'Flag removed.' : 'Message flagged.')}
            className={`h-8 px-2 rounded-md text-xs font-medium hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] disabled:opacity-35 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
              selectedMessage?.flagged ? 'text-rose-500' : 'text-slate-700 dark:text-zinc-200'
            }`}
            title="Flag / Unflag"
          >
            <Flag className={`w-3.5 h-3.5 ${selectedMessage?.flagged ? 'fill-rose-500' : ''}`} />
            <span className="hidden 2xl:inline">Flag</span>
          </button>

          <button
            type="button"
            disabled={!hasSelection || isMutating}
            onClick={() => handleUpdateFlags(targetIds, { unread: !selectedMessage?.unread }, selectedMessage?.unread ? 'Marked as read.' : 'Marked as unread.')}
            className="h-8 px-2 rounded-md text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] disabled:opacity-35 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            title={selectedMessage?.unread ? 'Mark Read' : 'Mark Unread'}
          >
            {selectedMessage?.unread ? <MailOpen className="w-3.5 h-3.5" /> : <Mail className="w-3.5 h-3.5" />}
            <span className="hidden 2xl:inline">Mark</span>
          </button>

          <button
            type="button"
            disabled={!hasSelection || isMutating}
            onClick={() => handleUpdateFlags(targetIds, { pinned: !selectedMessage?.pinned }, selectedMessage?.pinned ? 'Unpinned.' : 'Pinned to top.')}
            className={`h-8 px-2 rounded-md text-xs font-medium hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] disabled:opacity-35 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
              selectedMessage?.pinned ? 'text-amber-500' : 'text-slate-700 dark:text-zinc-200'
            }`}
            title="Pin to top"
          >
            <Pin className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Pin</span>
          </button>

          <button
            type="button"
            disabled={!hasSelection || isMutating}
            onClick={() => handleMoveMessages(targetIds, 'archive')}
            className="h-8 px-2 rounded-md text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] disabled:opacity-35 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            title="Archive"
          >
            <Archive className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Archive</span>
          </button>

          {/* Snooze Dropdown */}
          <div className="relative">
            <button
              type="button"
              disabled={!hasSelection || isMutating}
              onClick={() => { setShowSnoozeMenu((v) => !v); setShowMoveMenu(false); }}
              className="h-8 px-2 rounded-md text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] disabled:opacity-35 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              title="Snooze"
            >
              <Clock className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Snooze</span>
            </button>
            {showSnoozeMenu && (
              <div className="absolute left-0 top-9 z-40 w-48 rounded-lg border border-slate-200 dark:border-[#34343e] bg-white dark:bg-[#202026] shadow-xl py-1 text-xs">
                <button type="button" onClick={() => handleSnoozePreset('later_today')} className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c36] cursor-pointer">
                  Later today (+3 hrs)
                </button>
                <button type="button" onClick={() => handleSnoozePreset('tomorrow')} className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c36] cursor-pointer">
                  Tomorrow, 9:00 AM
                </button>
                <button type="button" onClick={() => handleSnoozePreset('next_week')} className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c36] cursor-pointer">
                  Next week
                </button>
                {selectedMessage?.snoozed_until && (
                  <button type="button" onClick={() => handleSnoozePreset('clear')} className="w-full px-3 py-1.5 text-left text-amber-600 dark:text-amber-400 hover:bg-slate-100 dark:hover:bg-[#2c2c36] border-t border-slate-100 dark:border-[#2e2e36] cursor-pointer">
                    Unsnooze now
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Move to Folder Dropdown */}
          <div className="relative">
            <button
              type="button"
              disabled={!hasSelection || isMutating}
              onClick={() => { setShowMoveMenu((v) => !v); setShowSnoozeMenu(false); }}
              className="h-8 px-2 rounded-md text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] disabled:opacity-35 flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
              title="Move to folder"
            >
              <Folder className="w-3.5 h-3.5" />
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {showMoveMenu && (
              <div className="absolute left-0 top-9 z-40 w-48 rounded-lg border border-slate-200 dark:border-[#34343e] bg-white dark:bg-[#202026] shadow-xl py-1 text-xs">
                <div className="px-3 py-1 text-[10px] font-semibold text-slate-400 dark:text-zinc-500">Move to</div>
                <button type="button" onClick={() => handleMoveMessages(targetIds, 'inbox')} className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c36] flex items-center gap-2 cursor-pointer">
                  <Inbox className="w-3.5 h-3.5" /> Primary Inbox
                </button>
                <button type="button" onClick={() => handleMoveMessages(targetIds, 'archive')} className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c36] flex items-center gap-2 cursor-pointer">
                  <Archive className="w-3.5 h-3.5" /> Archive
                </button>
                <button type="button" onClick={() => handleMoveMessages(targetIds, 'spam')} className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c36] flex items-center gap-2 text-rose-600 dark:text-rose-400 cursor-pointer">
                  <AlertOctagon className="w-3.5 h-3.5" /> Junk Email / Spam
                </button>
                <button type="button" onClick={() => handleMoveMessages(targetIds, 'trash')} className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c36] flex items-center gap-2 cursor-pointer">
                  <Trash2 className="w-3.5 h-3.5" /> Trash
                </button>
                {customFolders.length > 0 && (
                  <div className="border-t border-slate-100 dark:border-[#2e2e36] mt-1 pt-1">
                    {customFolders.map((cf) => (
                      <button
                        key={cf.id}
                        type="button"
                        onClick={() => handleMoveMessages(targetIds, cf.slug)}
                        className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c36] flex items-center gap-2 cursor-pointer truncate"
                      >
                        <Folder className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                        <span className="truncate">{cf.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {isTrashView && (
            <button
              type="button"
              disabled={!hasSelection || isMutating}
              onClick={() => handleMoveMessages(targetIds, 'inbox')}
              className="h-8 px-2 rounded-md text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15 disabled:opacity-35 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              title="Restore to Inbox"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Restore</span>
            </button>
          )}

          <button
            type="button"
            disabled={!hasSelection || isMutating}
            onClick={() => handleDeleteMessages(targetIds, isTrashView)}
            className="h-8 px-2 rounded-md text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-35 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            title={isTrashView ? 'Delete Forever' : 'Move to Trash'}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{isTrashView ? 'Delete Forever' : 'Delete'}</span>
          </button>
          </div>
        </div>

        {/* Center: Global Search (Desktop/Tablet inline) */}
        <div className="hidden md:block flex-1 max-w-md min-w-[160px] mx-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search all mailboxes, senders, subjects..."
              className="w-full h-8 pl-8 pr-7 rounded-md text-xs bg-white dark:bg-[#141417] border border-slate-200 dark:border-[#2f2f38] text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 outline-none focus:border-amber-500/80 transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Right: Aliases + Dark/Light Mode Switch */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleAliasManager}
            className={`h-9 lg:h-8 px-2.5 rounded-lg lg:rounded-md text-xs font-medium flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
              showAliasManager
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/40'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32]'
            }`}
            title="Manage & Test Email Aliases"
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Aliases</span>
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((v) => !v)}
            className="h-9 w-9 lg:h-8 lg:w-8 rounded-lg lg:rounded-md flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] transition cursor-pointer shrink-0"
            title={darkMode ? 'Switch Unibox to Light Mode' : 'Switch Unibox to Dark Mode'}
            aria-label="Toggle Unibox theme"
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
        </div>

        {/* Mobile Search Bar (shown on phones when viewing Message List) */}
        {mobilePane === 'list' && (
          <div className="md:hidden px-2.5 pb-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search mail, senders, subjects..."
                className="w-full h-10 pl-9 pr-9 rounded-xl text-sm bg-white dark:bg-[#141417] border border-slate-200 dark:border-[#2f2f38] text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 outline-none focus:border-amber-500/80 transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Optional Alias Manager Drawer (preserved from existing app) */}
      {showAliasManager && aliasManagerDrawer}

      {/* ============================================================ */}
      {/* 3-PANE DESKTOP / MASTER-DETAIL MOBILE EMAIL CLIENT BODY      */}
      {/* ============================================================ */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Mobile Slide-Over Backdrop */}
        {mobileSidebarOpen && (
          <div
            className="lg:hidden fixed inset-0 z-40 bg-slate-950/55 backdrop-blur-[2px]"
            onClick={() => setMobileSidebarOpen(false)}
          />
        )}

        {/* ---------------------------------------------------------- */}
        {/* PANE 1: LEFT SIDEBAR (Desktop Fixed / Mobile Slide-Over)   */}
        {/* ---------------------------------------------------------- */}
        <aside
          className={`fixed inset-y-0 left-0 z-50 w-[84vw] max-w-[300px] lg:static lg:z-auto lg:w-64 shrink-0 border-r border-slate-200 dark:border-[#2c2c34] bg-slate-50 dark:bg-[#19191d] flex flex-col min-h-0 transition-transform duration-200 ease-out ${
            mobileSidebarOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'
          }`}
        >
          {/* Sidebar Header + Quick Account Filter */}
          <div className="px-3 py-3 lg:py-2.5 border-b border-slate-200 dark:border-[#2a2a32] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-zinc-100">Mailboxes</span>
                <span className="text-[11px] text-slate-400 dark:text-zinc-500 tabular-nums">
                  {visibleAccounts.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                className="lg:hidden h-8 w-8 rounded-lg flex items-center justify-center text-slate-500 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] cursor-pointer"
                aria-label="Close folders drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {accountSummaries.length > 5 && (
              <div className="relative">
                <Search className="w-3 h-3 text-slate-400 dark:text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={accountFilter}
                  onChange={(e) => setAccountFilter(e.target.value)}
                  placeholder="Filter accounts..."
                  className="w-full h-7 pl-7 pr-6 rounded text-[11.5px] bg-white dark:bg-[#131316] border border-slate-200 dark:border-[#2c2c34] text-slate-800 dark:text-zinc-200 placeholder:text-slate-400 dark:placeholder:text-zinc-500 outline-none focus:border-amber-500/70"
                />
                {accountFilter && (
                  <button
                    type="button"
                    onClick={() => setAccountFilter('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-zinc-200 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto px-2 py-2 space-y-3">
            {/* FAVORITES SECTION */}
            <div>
              <button
                type="button"
                onClick={() => setFavoritesOpen((v) => !v)}
                className="w-full flex items-center gap-1.5 px-1.5 py-1 text-[11px] font-semibold text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200 cursor-pointer"
              >
                {favoritesOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                <Star className="w-3 h-3 text-amber-500" />
                <span>Favorites</span>
              </button>

              {favoritesOpen && (
                <div className="mt-0.5 space-y-0.5">
                  {[
                    { id: 'all_inboxes' as FavoriteView, label: 'All Inboxes', icon: Inbox, count: favoritesCounts.allInboxesUnread || favoritesCounts.allInboxes, highlightUnread: favoritesCounts.allInboxesUnread > 0 },
                    { id: 'flagged' as FavoriteView, label: 'Flagged', icon: Flag, count: favoritesCounts.flagged, highlightUnread: false },
                    { id: 'unread' as FavoriteView, label: 'Unread', icon: Mail, count: favoritesCounts.unread, highlightUnread: favoritesCounts.unread > 0 },
                    { id: 'unreplied' as FavoriteView, label: 'Unreplied', icon: CornerUpLeft, count: favoritesCounts.unreplied, highlightUnread: false },
                    { id: 'snoozed' as FavoriteView, label: 'Snoozed', icon: Clock, count: favoritesCounts.snoozed, highlightUnread: false },
                    { id: 'trash' as FavoriteView, label: 'Trash / Deleted', icon: Trash2, count: favoritesCounts.trash, highlightUnread: false }
                  ].map((item) => {
                    const Icon = item.icon;
                    const isActive = activeView === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => selectFavoriteView(item.id)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12.5px] transition cursor-pointer ${
                          isActive
                            ? 'bg-slate-200/90 dark:bg-[#2c2c35] text-slate-900 dark:text-white font-semibold'
                            : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-200/50 dark:hover:bg-[#23232b]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${item.id === 'flagged' ? 'text-rose-500' : 'opacity-80'}`} />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.count > 0 && (
                          <span className={`text-[11px] tabular-nums ml-2 ${item.highlightUnread ? 'font-bold text-slate-900 dark:text-white' : 'text-slate-400 dark:text-zinc-400'}`}>
                            {item.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* CONNECTED MAILBOXES TREE (Gmail / Yahoo / Outlook / Stalwart) */}
            <div className="pt-1 border-t border-slate-200/80 dark:border-[#26262e]">
              <div className="px-1.5 py-1 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                <span>Mailboxes</span>
                {Object.values(expandedAccounts).some(Boolean) && (
                  <button
                    type="button"
                    onClick={() => setExpandedAccounts({})}
                    className="text-[10.5px] font-medium text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    Collapse
                  </button>
                )}
              </div>

              <div className="space-y-0.5 mt-0.5">
                {visibleAccounts.map((acc) => {
                  const isExpanded = Boolean(expandedAccounts[acc.email]);
                  const isAccountSelected = !activeView && activeAccount.toLowerCase() === acc.email.toLowerCase();
                  const isEditing = editingAccountEmail === acc.email;
                  const unreadCount = acc.counts.inboxUnread;

                  return (
                    <div key={acc.email}>
                      <div
                        className={`group flex items-center gap-1 px-1.5 py-1.5 rounded-md text-[12.5px] transition ${
                          isAccountSelected && activeFolder === 'inbox'
                            ? 'bg-slate-200/90 dark:bg-[#2c2c35] text-slate-900 dark:text-white font-semibold'
                            : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-200/50 dark:hover:bg-[#23232b]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedAccounts((prev) => ({ ...prev, [acc.email]: !prev[acc.email] }))}
                          className="p-0.5 text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer shrink-0"
                          aria-label={`Toggle ${acc.label} folders`}
                        >
                          {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        </button>

                        <ProviderIcon provider={acc.provider} className="w-4 h-4" />

                        {isEditing ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              handleSaveAccountLabel(acc.email);
                            }}
                            className="flex-1 min-w-0 flex items-center gap-1 ml-1"
                          >
                            <input
                              type="text"
                              value={editingAccountLabel}
                              onChange={(e) => setEditingAccountLabel(e.target.value)}
                              autoFocus
                              onKeyDown={(e) => { if (e.key === 'Escape') setEditingAccountEmail(null); }}
                              className="w-full px-1.5 py-0.5 text-[11.5px] rounded bg-white dark:bg-[#131316] border border-amber-500 text-slate-900 dark:text-zinc-100 outline-none"
                            />
                            <button type="submit" className="text-emerald-500 hover:text-emerald-400 cursor-pointer" title="Save label">
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              selectAccountFolder(acc.email, 'inbox');
                              setExpandedAccounts((prev) => ({ ...prev, [acc.email]: true }));
                            }}
                            title={`${acc.label}\n${acc.email}${acc.syncError ? `\nSync warning: ${acc.syncError}` : ''}`}
                            className="flex-1 min-w-0 text-left truncate ml-1 cursor-pointer"
                          >
                            {acc.label}
                          </button>
                        )}

                        {!isEditing && (
                          <div className="flex items-center gap-1 shrink-0">
                            {acc.syncError && (
                              <span title={acc.syncError}>
                                <AlertTriangle className="w-3 h-3 text-rose-500" />
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingAccountEmail(acc.email);
                                setEditingAccountLabel(acc.label);
                              }}
                              title="Rename account label"
                              className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer transition-opacity"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSync(acc.email);
                              }}
                              title={`Sync ${acc.email} now`}
                              className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-amber-500 cursor-pointer transition-opacity"
                            >
                              <RefreshCw className={`w-3 h-3 ${syncingAccountEmail === acc.email ? 'animate-spin text-amber-500 opacity-100' : ''}`} />
                            </button>
                            {unreadCount > 0 && (
                              <span className="text-[11px] font-bold tabular-nums text-slate-900 dark:text-white pl-0.5">
                                {unreadCount}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {isExpanded && (
                        <div className="ml-5 pl-2 mt-0.5 space-y-0.5 border-l border-slate-200 dark:border-[#2a2a33]">
                          {[
                            { key: 'inbox', label: 'Inbox', icon: Inbox, count: acc.counts.inboxUnread || acc.counts.inbox, bold: acc.counts.inboxUnread > 0 },
                            { key: 'sent', label: 'Sent', icon: Send, count: acc.counts.sent, bold: false },
                            { key: 'drafts', label: 'Drafts', icon: FileText, count: acc.counts.drafts, bold: acc.counts.drafts > 0 },
                            { key: 'spam', label: 'Junk Email', icon: AlertOctagon, count: acc.counts.spam, bold: false },
                            { key: 'trash', label: 'Trash', icon: Trash2, count: acc.counts.trash, bold: false },
                            { key: 'archive', label: 'Archive', icon: Archive, count: acc.counts.archive, bold: false },
                            { key: 'all', label: 'All Mail', icon: Mail, count: acc.counts.allMail, bold: false }
                          ].map((f) => {
                            const FIcon = f.icon;
                            const isSubActive = isAccountSelected && activeFolder === f.key;
                            return (
                              <button
                                key={f.key}
                                type="button"
                                onClick={() => selectAccountFolder(acc.email, f.key)}
                                className={`w-full flex items-center justify-between px-2 py-1 rounded text-[12px] transition cursor-pointer ${
                                  isSubActive
                                    ? 'bg-slate-200/90 dark:bg-[#2c2c35] text-slate-900 dark:text-white font-semibold'
                                    : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-200/50 dark:hover:bg-[#23232b] hover:text-slate-900 dark:hover:text-zinc-200'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <FIcon className="w-3.5 h-3.5 shrink-0 opacity-75" />
                                  <span className="truncate">{f.label}</span>
                                </span>
                                {f.count > 0 && (
                                  <span className={`text-[11px] tabular-nums ${f.bold ? 'font-bold text-slate-900 dark:text-white' : 'text-slate-400 dark:text-zinc-500'}`}>
                                    {f.count}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ALIASES QUICK VIEW (if any aliases exist) */}
            {(aliases.length > 0 || detectedAliases.length > 0) && (
              <div className="pt-1 border-t border-slate-200/80 dark:border-[#26262e]">
                <button
                  type="button"
                  onClick={() => {
                    setActiveView(null);
                    setActiveAccount('All Mailboxes');
                    setActiveFolder('aliases');
                    setMobileSidebarOpen(false);
                    setMobilePane('list');
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12.5px] transition cursor-pointer ${
                    !activeView && activeFolder === 'aliases'
                      ? 'bg-slate-200/90 dark:bg-[#2c2c35] text-slate-900 dark:text-white font-semibold'
                      : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-200/50 dark:hover:bg-[#23232b]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Layers className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                    <span>All Aliases</span>
                  </span>
                </button>
              </div>
            )}

            {/* CUSTOM FOLDERS SECTION */}
            <div className="pt-1 border-t border-slate-200/80 dark:border-[#26262e]">
              <div className="flex items-center justify-between px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => setCustomFoldersOpen((v) => !v)}
                  className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200 cursor-pointer"
                >
                  {customFoldersOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  <span>Custom Folders</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomFoldersOpen(true);
                    setShowNewFolderForm((v) => !v);
                  }}
                  className="text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
                  title="Create custom folder"
                >
                  <FolderPlus className="w-3 h-3" />
                  <span>New</span>
                </button>
              </div>

              {customFoldersOpen && (
                <div className="mt-1 space-y-1">
                  {showNewFolderForm && (
                    <form onSubmit={handleCreateCustomFolder} className="p-2 rounded-md bg-white dark:bg-[#141417] border border-slate-200 dark:border-[#2e2e36] space-y-2">
                      <input
                        type="text"
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        placeholder="Folder name (e.g. Visa Offers)"
                        maxLength={60}
                        autoFocus
                        className="w-full px-2 py-1 text-xs rounded bg-slate-50 dark:bg-[#1c1c22] border border-slate-200 dark:border-[#30303a] text-slate-900 dark:text-zinc-100 outline-none focus:border-amber-500"
                      />
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          {['blue', 'emerald', 'amber', 'rose', 'violet', 'slate'].map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setNewFolderColor(c)}
                              className={`w-3.5 h-3.5 rounded-full cursor-pointer ${
                                c === 'emerald' ? 'bg-emerald-500' : c === 'amber' ? 'bg-amber-500' : c === 'rose' ? 'bg-rose-500' : c === 'violet' ? 'bg-violet-500' : c === 'slate' ? 'bg-slate-500' : 'bg-blue-500'
                              } ${newFolderColor === c ? 'ring-2 ring-offset-1 ring-amber-400 dark:ring-offset-[#141417]' : 'opacity-60 hover:opacity-100'}`}
                            />
                          ))}
                        </div>
                        <button
                          type="submit"
                          disabled={isSavingFolder}
                          className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {isSavingFolder ? '...' : 'Add'}
                        </button>
                      </div>
                    </form>
                  )}

                  {customFolders.map((cf) => {
                    const isActive = !activeView && activeFolder === cf.slug;
                    const isConfirming = confirmDeleteFolderId === cf.id;
                    return (
                      <div key={cf.id}>
                        <div
                          className={`group flex items-center justify-between px-2 py-1.5 rounded-md text-[12px] transition ${
                            isActive
                              ? 'bg-slate-200/90 dark:bg-[#2c2c35] text-slate-900 dark:text-white font-semibold'
                              : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-200/50 dark:hover:bg-[#23232b]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveView(null);
                              setActiveAccount('All Mailboxes');
                              setActiveFolder(cf.slug);
                              setMobileSidebarOpen(false);
                              setMobilePane('list');
                            }}
                            className="flex-1 min-w-0 flex items-center gap-2 text-left truncate cursor-pointer"
                          >
                            <Folder className={`w-3.5 h-3.5 shrink-0 ${
                              cf.color === 'emerald' ? 'text-emerald-500' : cf.color === 'amber' ? 'text-amber-500' : cf.color === 'rose' ? 'text-rose-500' : cf.color === 'violet' ? 'text-violet-500' : cf.color === 'slate' ? 'text-slate-400' : 'text-sky-500'
                            }`} />
                            <span className="truncate">{cf.name}</span>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            {cf.count > 0 && <span className="text-[11px] tabular-nums text-slate-400 dark:text-zinc-500">{cf.count}</span>}
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteFolderId(isConfirming ? null : cf.id)}
                              className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer transition-opacity"
                              title={`Delete "${cf.name}"`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        {isConfirming && (
                          <div className="mt-1 px-2 py-1.5 rounded bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 flex items-center justify-between text-[11px]">
                            <span className="text-rose-700 dark:text-rose-300">Delete folder?</span>
                            <div className="flex items-center gap-1">
                              <button type="button" onClick={() => setConfirmDeleteFolderId(null)} className="px-1.5 py-0.5 rounded bg-white dark:bg-[#25252d] text-slate-600 dark:text-zinc-300 cursor-pointer">
                                No
                              </button>
                              <button type="button" onClick={() => handleDeleteCustomFolder(cf)} className="px-1.5 py-0.5 rounded bg-rose-600 text-white cursor-pointer">
                                Yes
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* ---------------------------------------------------------- */}
        {/* PANE 2: MIDDLE COLUMN — GROUPED UNIFIED MESSAGE LIST       */}
        {/* ---------------------------------------------------------- */}
        <section
          className={`${
            mobilePane === 'detail' ? 'hidden lg:flex' : 'flex'
          } w-full lg:w-[340px] xl:w-[375px] shrink-0 lg:border-r border-slate-200 dark:border-[#2c2c34] bg-white dark:bg-[#17171b] flex-col min-h-0`}
        >
          {/* Primary / Other Tabs + Bulk Check + Filter */}
          <div className="h-10 shrink-0 px-3 border-b border-slate-200 dark:border-[#2a2a32] flex items-center justify-between gap-2">
            {showCategoryTabs ? (
              <div className="flex items-center gap-4 h-full">
                {(['primary', 'other'] as const).map((tab) => {
                  const isActive = activeCategory === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveCategory(tab)}
                      className={`h-full relative text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'text-slate-900 dark:text-white'
                          : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
                      }`}
                    >
                      {tab === 'primary' ? 'Primary' : 'Other'}
                      {isActive && (
                        <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-sky-500 dark:bg-sky-400 rounded-full" />
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="text-xs font-semibold text-slate-800 dark:text-zinc-100 truncate">
                {activeView === 'flagged'
                  ? 'Flagged'
                  : activeView === 'unread'
                    ? 'Unread'
                    : activeView === 'unreplied'
                      ? 'Unreplied'
                      : activeView === 'snoozed'
                        ? 'Snoozed'
                        : activeView === 'trash'
                          ? 'Trash / Deleted'
                          : customFolders.find((f) => f.slug === activeFolder)?.name ||
                            (activeFolder === 'spam' ? 'Junk Email' : activeFolder === 'trash' ? 'Trash / Deleted' : activeFolder === 'all' ? 'All Mail' : activeFolder.charAt(0).toUpperCase() + activeFolder.slice(1))}
                <span className="ml-1.5 text-slate-400 dark:text-zinc-500 font-normal tabular-nums">{messages.length}</span>
              </div>
            )}

            <div className="flex items-center gap-1 shrink-0 relative">
              <button
                type="button"
                onClick={toggleAllChecked}
                title={checkedIds.size > 0 ? 'Clear selection' : 'Select all visible'}
                className="p-1.5 rounded text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-[#26262e] cursor-pointer"
              >
                {checkedIds.size > 0 && checkedIds.size === messages.length ? (
                  <CheckSquare className="w-3.5 h-3.5 text-amber-500" />
                ) : (
                  <Square className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowFilterMenu((v) => !v)}
                title="Filter messages"
                className={`p-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#26262e] cursor-pointer flex items-center gap-1 ${
                  activeFilterCount > 0 ? 'text-amber-500' : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                {activeFilterCount > 0 && <span className="text-[10px] font-bold tabular-nums">{activeFilterCount}</span>}
              </button>

              {showFilterMenu && (
                <div className="absolute right-0 top-9 z-40 w-48 rounded-lg border border-slate-200 dark:border-[#34343e] bg-white dark:bg-[#202026] shadow-xl p-2 space-y-1 text-xs">
                  <label className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-[#2b2b34] cursor-pointer">
                    <input type="checkbox" checked={filterUnreadOnly} onChange={(e) => setFilterUnreadOnly(e.target.checked)} className="accent-amber-500" />
                    <span>Unread only</span>
                  </label>
                  <label className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-[#2b2b34] cursor-pointer">
                    <input type="checkbox" checked={filterFlaggedOnly} onChange={(e) => setFilterFlaggedOnly(e.target.checked)} className="accent-amber-500" />
                    <span>Flagged only</span>
                  </label>
                  <label className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-[#2b2b34] cursor-pointer">
                    <input type="checkbox" checked={filterHasAttachments} onChange={(e) => setFilterHasAttachments(e.target.checked)} className="accent-amber-500" />
                    <span>Has attachments</span>
                  </label>
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilterUnreadOnly(false);
                        setFilterFlaggedOnly(false);
                        setFilterHasAttachments(false);
                        setShowFilterMenu(false);
                      }}
                      className="w-full text-center pt-1 mt-1 border-t border-slate-100 dark:border-[#2e2e36] text-[11px] text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Trash Auto-Purge Notice & Empty Trash Controls */}
          {isTrashView && (
            <div className="px-3 py-2 bg-rose-50/80 dark:bg-rose-950/25 border-b border-rose-200/70 dark:border-rose-900/40 flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-600 dark:text-zinc-300 leading-snug">
                Auto-deletes permanently after <strong className="font-semibold text-slate-900 dark:text-zinc-100">{trashRetentionDays} days</strong>.
              </span>
              {messages.length > 0 && (
                confirmEmptyTrash ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => setConfirmEmptyTrash(false)}
                      className="px-2 py-0.5 rounded bg-white dark:bg-[#25252d] border border-slate-200 dark:border-[#34343e] text-slate-600 dark:text-zinc-300 hover:bg-slate-100 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={handleEmptyTrash}
                      className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Confirm
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => setConfirmEmptyTrash(true)}
                    className="px-2 py-0.5 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 font-semibold shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    Empty Trash
                  </button>
                )
              )}
            </div>
          )}

          {/* Bulk Selection Banner */}
          {checkedIds.size > 0 && (
            <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between text-[11.5px]">
              <span className="font-semibold text-amber-700 dark:text-amber-300 tabular-nums">{checkedIds.size} selected</span>
              <div className="flex items-center gap-2">
                {isTrashView ? (
                  <>
                    <button type="button" onClick={() => handleMoveMessages(Array.from(checkedIds), 'inbox')} className="text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer">
                      Restore
                    </button>
                    <button type="button" onClick={() => handleDeleteMessages(Array.from(checkedIds), true)} className="text-rose-600 dark:text-rose-400 hover:underline cursor-pointer">
                      Delete Forever
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => handleUpdateFlags(Array.from(checkedIds), { unread: false }, 'Marked read.')} className="hover:underline cursor-pointer">
                      Mark read
                    </button>
                    <button type="button" onClick={() => handleMoveMessages(Array.from(checkedIds), 'archive')} className="hover:underline cursor-pointer">
                      Archive
                    </button>
                    <button type="button" onClick={() => handleDeleteMessages(Array.from(checkedIds))} className="text-rose-600 dark:text-rose-400 hover:underline cursor-pointer">
                      Delete
                    </button>
                  </>
                )}
                <button type="button" onClick={() => setCheckedIds(new Set())} className="text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Message Rows */}
          <div className="flex-1 overflow-y-auto">
            {isLoadingMessages && messages.length === 0 ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="flex gap-3 animate-pulse">
                    <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-[#272730] shrink-0" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3 w-2/3 bg-slate-200 dark:bg-[#272730] rounded" />
                      <div className="h-2.5 w-full bg-slate-100 dark:bg-[#22222a] rounded" />
                      <div className="h-2.5 w-4/5 bg-slate-100 dark:bg-[#22222a] rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-6 text-center">
                <Inbox className="w-8 h-8 text-slate-300 dark:text-zinc-600 mb-2.5" />
                <p className="text-xs font-semibold text-slate-700 dark:text-zinc-300">No messages here</p>
                <p className="text-[11.5px] text-slate-400 dark:text-zinc-500 mt-1 max-w-[220px]">
                  {debouncedSearch
                    ? `No results matched "${debouncedSearch}".`
                    : 'Click Refresh to pull the latest mail from your connected IMAP accounts.'}
                </p>
              </div>
            ) : (
              groupedMessages.map((group) => {
                const isGroupCollapsed = Boolean(collapsedDateGroups[group.label]);
                return (
                  <div key={group.label}>
                    <button
                      type="button"
                      onClick={() => setCollapsedDateGroups((prev) => ({ ...prev, [group.label]: !prev[group.label] }))}
                      className="w-full sticky top-0 z-10 px-3 py-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-zinc-400 bg-slate-50/95 dark:bg-[#1a1a1f]/95 backdrop-blur-xs border-b border-slate-100 dark:border-[#24242c] cursor-pointer"
                    >
                      {isGroupCollapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      <span>{group.label}</span>
                      <span className="text-slate-400 dark:text-zinc-600 font-normal tabular-nums">· {group.items.length}</span>
                    </button>

                    {!isGroupCollapsed && (
                      <div className="divide-y divide-slate-100 dark:divide-[#23232b]">
                        {group.items.map((msg) => {
                          const isSelected = selectedMessage?.id === msg.id;
                          const isChecked = checkedIds.has(msg.id);
                          const displaySender =
                            msg.direction === 'outbound'
                              ? `To: ${msg.recipient_email}`
                              : msg.sender_name || msg.sender_email;
                          const snippet = (msg.body_text || '').replace(/\s+/g, ' ').trim() || msg.subject || '';
                          const hasAtt = Array.isArray(msg.attachments_json) && msg.attachments_json.length > 0;
                          const threadCount = Number(msg.thread_count) || 1;

                          return (
                            <div
                              key={msg.id}
                              onClick={() => {
                                setSelectedMessage(msg);
                                setMobilePane('detail');
                              }}
                              className={`group relative px-3 py-3 lg:px-2.5 lg:py-2.5 flex items-start gap-2.5 cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-sky-50 dark:bg-[#262934]'
                                  : 'hover:bg-slate-50 dark:hover:bg-[#1f1f26] active:bg-slate-100 dark:active:bg-[#23232c]'
                              }`}
                            >
                              {/* Flag / Checkbox Column */}
                              <div className="flex flex-col items-center gap-2 lg:gap-1.5 pt-0.5 shrink-0 w-5 lg:w-4">
                                <button
                                  type="button"
                                  onClick={(e) => toggleOneChecked(msg.id, e)}
                                  className={`${isChecked ? 'opacity-100 text-amber-500' : 'opacity-65 lg:opacity-0 lg:group-hover:opacity-100 text-slate-400 dark:text-zinc-500'} transition-opacity cursor-pointer`}
                                  aria-label="Select message"
                                >
                                  {isChecked ? <CheckSquare className="w-4 h-4 lg:w-3.5 lg:h-3.5" /> : <Square className="w-4 h-4 lg:w-3.5 lg:h-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleUpdateFlags([msg.id], { flagged: !msg.flagged });
                                  }}
                                  className={`${msg.flagged ? 'opacity-100 text-rose-500' : 'opacity-50 lg:opacity-0 lg:group-hover:opacity-70 text-slate-400 dark:text-zinc-500'} hover:text-rose-500 transition-opacity cursor-pointer`}
                                  title={msg.flagged ? 'Remove flag' : 'Flag message'}
                                >
                                  <Flag className={`w-3.5 h-3.5 lg:w-3 lg:h-3 ${msg.flagged ? 'fill-rose-500' : ''}`} />
                                </button>
                              </div>

                              {/* Sender Avatar */}
                              <div className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-[11px] font-bold mt-0.5 ${getAvatarTone(displaySender)}`}>
                                {getInitials(displaySender)}
                              </div>

                              {/* Content */}
                              <div className="flex-1 min-w-0">
                                {/* Row 1: Sender + Time */}
                                <div className="flex items-center justify-between gap-2">
                                  <span className={`text-[12.5px] truncate ${msg.unread ? 'font-bold text-slate-900 dark:text-white' : 'font-medium text-slate-700 dark:text-zinc-200'}`}>
                                    {displaySender}
                                  </span>
                                  <span className={`text-[10.5px] tabular-nums shrink-0 ${msg.unread ? 'font-semibold text-sky-600 dark:text-sky-400' : 'text-slate-400 dark:text-zinc-500'}`}>
                                    {formatMessageTime(msg.date)}
                                  </span>
                                </div>

                                {/* Row 2: Subject + Provider Icon */}
                                <div className="flex items-center justify-between gap-2 mt-0.5">
                                  <span className={`text-[12px] truncate ${msg.unread ? 'font-semibold text-slate-900 dark:text-zinc-100' : 'text-slate-700 dark:text-zinc-300'}`}>
                                    {msg.pinned && <Pin className="w-3 h-3 text-amber-500 inline mr-1 -mt-0.5" />}
                                    {msg.subject || 'No Subject'}
                                  </span>
                                  <div className="flex items-center gap-1 shrink-0" title={`${msg.account_label || msg.account_email} (${msg.account_email})`}>
                                    {hasAtt && <Paperclip className="w-3 h-3 text-slate-400 dark:text-zinc-500" />}
                                    <ProviderIcon provider={msg.provider} className="w-3.5 h-3.5" />
                                  </div>
                                </div>

                                {/* Row 3: Snippet + Thread Count + Account label */}
                                <div className="flex items-center justify-between gap-2 mt-0.5">
                                  <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 truncate">
                                    {msg.important && <span className="text-amber-500 font-bold mr-1">»</span>}
                                    {snippet}
                                  </p>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {activeView && msg.account_label && (
                                      <span className="text-[10px] text-slate-400 dark:text-zinc-500 truncate max-w-[92px]">
                                        {msg.account_label.split('(')[0].trim()}
                                      </span>
                                    )}
                                    {threadCount > 1 && (
                                      <span className="text-[10.5px] font-semibold tabular-nums px-1.5 py-0.2 rounded bg-slate-200/80 dark:bg-[#2c2c36] text-slate-600 dark:text-zinc-300">
                                        {threadCount} ›
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* PANE 3: RIGHT READING PANE & THREADED COMPOSER             */}
        {/* ---------------------------------------------------------- */}
        <section
          className={`${
            mobilePane === 'list' ? 'hidden lg:flex' : 'flex'
          } flex-1 flex-col min-w-0 min-h-0 bg-white dark:bg-[#1b1b1f]`}
        >
          {selectedMessage ? (
            <>
              {/* Mobile Back & Quick Actions Bar (< 1024px) */}
              <div className="lg:hidden h-11 shrink-0 px-2 border-b border-slate-200 dark:border-[#2a2a32] bg-slate-50/90 dark:bg-[#17171b] flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => setMobilePane('list')}
                  className="h-9 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#2a2a32] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </button>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => handleUpdateFlags([selectedMessage.id], { flagged: !selectedMessage.flagged }, selectedMessage.flagged ? 'Flag removed.' : 'Message flagged.')}
                    className={`h-9 w-9 rounded-lg flex items-center justify-center transition cursor-pointer ${
                      selectedMessage.flagged ? 'text-rose-500' : 'text-slate-600 dark:text-zinc-300'
                    }`}
                    aria-label="Flag message"
                  >
                    <Flag className={`w-4 h-4 ${selectedMessage.flagged ? 'fill-rose-500' : ''}`} />
                  </button>
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => handleUpdateFlags([selectedMessage.id], { unread: !selectedMessage.unread }, selectedMessage.unread ? 'Marked as read.' : 'Marked as unread.')}
                    className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-600 dark:text-zinc-300 cursor-pointer"
                    aria-label={selectedMessage.unread ? 'Mark as read' : 'Mark as unread'}
                  >
                    {selectedMessage.unread ? <MailOpen className="w-4 h-4" /> : <Mail className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => {
                      handleMoveMessages([selectedMessage.id], 'archive');
                      setMobilePane('list');
                    }}
                    className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-600 dark:text-zinc-300 cursor-pointer"
                    aria-label="Archive"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => {
                      handleDeleteMessages([selectedMessage.id], isTrashView);
                      setMobilePane('list');
                    }}
                    className="h-9 w-9 rounded-lg flex items-center justify-center text-rose-600 dark:text-rose-400 cursor-pointer"
                    aria-label={isTrashView ? 'Delete forever' : 'Move to trash'}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Subject Header Strip */}
              <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200 dark:border-[#2a2a32] flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3 shrink-0">
                <div className="min-w-0">
                  <h2 className="text-[15px] sm:text-[16px] font-semibold text-slate-900 dark:text-zinc-100 leading-snug break-words">
                    {selectedMessage.subject || 'No Subject'}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11.5px] text-slate-500 dark:text-zinc-400">
                    <span className="inline-flex items-center gap-1.5">
                      <ProviderIcon provider={selectedMessage.provider} className="w-3.5 h-3.5" />
                      <span className="font-medium text-slate-700 dark:text-zinc-200">
                        {selectedMessage.account_label || selectedMessage.account_email}
                      </span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-400 dark:text-zinc-500 truncate max-w-[200px] sm:max-w-none">{selectedMessage.account_email}</span>
                    {selectedMessage.alias_email && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-sky-600 dark:text-sky-400 font-medium">via {selectedMessage.alias_email}</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Right Controls: Important toggle + Folder quick action + Dark/Light email content toggle */}
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleUpdateFlags([selectedMessage.id], { important: !selectedMessage.important })}
                    className={`h-7 px-2.5 rounded text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                      selectedMessage.important
                        ? 'bg-amber-400 text-zinc-950 hover:bg-amber-300'
                        : 'bg-slate-100 dark:bg-[#272730] text-slate-600 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-[#32323d]'
                    }`}
                  >
                    {selectedMessage.important ? 'Important ×' : 'Mark Important'}
                  </button>

                  {selectedMessage.folder === 'trash' ? (
                    <>
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => handleMoveMessages([selectedMessage.id], 'inbox')}
                        className="h-7 px-2.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restore
                      </button>
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => handleDeleteMessages([selectedMessage.id], true)}
                        className="h-7 px-2.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Forever
                      </button>
                    </>
                  ) : selectedMessage.folder === 'spam' ? (
                    <button
                      type="button"
                      onClick={() => handleMoveMessages([selectedMessage.id], 'inbox')}
                      className="h-7 px-2.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Not Spam
                    </button>
                  ) : selectedMessage.folder === 'drafts' ? (
                    <button
                      type="button"
                      onClick={() => openComposeModal(selectedMessage)}
                      className="h-7 px-2.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Pencil className="w-3 h-3" />
                      Edit Draft
                    </button>
                  ) : (
                    <span className="h-7 px-2.5 rounded bg-slate-100 dark:bg-[#272730] text-slate-700 dark:text-zinc-200 text-[11.5px] font-medium inline-flex items-center whitespace-nowrap">
                      {customFolders.find((f) => f.slug === selectedMessage.folder)?.name ||
                        selectedMessage.folder.charAt(0).toUpperCase() + selectedMessage.folder.slice(1)}
                    </span>
                  )}

                  {/* Sun/Moon toggle for email body background (just like eM Client) */}
                  <button
                    type="button"
                    onClick={() => setEmailContentDark((v) => !v)}
                    title={emailContentDark ? 'View email body with light background' : 'View email body with dark background'}
                    className="h-7 px-2 rounded bg-slate-100 dark:bg-[#272730] text-slate-600 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-[#32323d] flex items-center gap-1 cursor-pointer"
                  >
                    {emailContentDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Conversation Thread Scroll Area */}
              <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-3 sm:py-4 space-y-3 sm:space-y-4">
                {(threadMessages.length > 0 ? threadMessages : [selectedMessage]).map((tMsg, idx, arr) => {
                  const isLast = idx === arr.length - 1;
                  const isOpen = isLast || Boolean(expandedThreadIds[tMsg.id]);
                  const senderLabel = tMsg.sender_name || tMsg.sender_email;
                  const atts = Array.isArray(tMsg.attachments_json) ? tMsg.attachments_json : [];

                  return (
                    <div
                      key={tMsg.id}
                      className={`rounded-lg border transition-colors ${
                        isOpen
                          ? 'border-slate-200 dark:border-[#2c2c34] bg-white dark:bg-[#1b1b1f]'
                          : 'border-slate-200/70 dark:border-[#25252d] bg-slate-50 dark:bg-[#18181d] hover:bg-slate-100/70 dark:hover:bg-[#202027]'
                      }`}
                    >
                      {/* Message Header */}
                      <div
                        onClick={() => {
                          if (!isLast) setExpandedThreadIds((prev) => ({ ...prev, [tMsg.id]: !prev[tMsg.id] }));
                        }}
                        className={`px-3 sm:px-4 py-2.5 sm:py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-3 ${!isLast ? 'cursor-pointer' : ''}`}
                      >
                        <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
                          <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full shrink-0 flex items-center justify-center text-xs font-bold ${getAvatarTone(senderLabel)}`}>
                            {getInitials(senderLabel)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-baseline gap-1.5">
                              <span className="text-[13.5px] font-semibold text-sky-600 dark:text-sky-400 truncate">
                                {senderLabel}
                              </span>
                              {tMsg.sender_name && (
                                <span className="text-[11.5px] text-slate-400 dark:text-zinc-500 truncate">
                                  &lt;{tMsg.sender_email}&gt;
                                </span>
                              )}
                            </div>
                            <div className="text-[12px] text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                              to <span className="text-slate-700 dark:text-zinc-300">{tMsg.recipient_email}</span>
                              {tMsg.cc_emails && (
                                <span className="ml-2">· cc {tMsg.cc_emails}</span>
                              )}
                            </div>
                            {!isOpen && (
                              <p className="text-[12px] text-slate-400 dark:text-zinc-500 truncate mt-1">
                                {(tMsg.body_text || '').replace(/\s+/g, ' ').slice(0, 120)}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11.5px] text-slate-400 dark:text-zinc-500 tabular-nums whitespace-nowrap">
                            {new Date(tMsg.date).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                          </span>
                          {isOpen && (
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); prepareReplyMode('reply', tMsg); }}
                                title="Reply"
                                className="p-1.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2a2a33] cursor-pointer"
                              >
                                <Reply className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); prepareReplyMode('reply_all', tMsg); }}
                                title="Reply All"
                                className="p-1.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2a2a33] cursor-pointer"
                              >
                                <ReplyAll className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); prepareReplyMode('forward', tMsg); }}
                                title="Forward"
                                className="p-1.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2a2a33] cursor-pointer"
                              >
                                <Forward className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Expanded Body + Attachments */}
                      {isOpen && (
                        <div className="px-4 pb-4 pt-1 border-t border-slate-100 dark:border-[#24242c]">
                          {/* Attachments Bar */}
                          {atts.length > 0 && (
                            <div className="flex flex-wrap items-center gap-2 py-2.5 mb-2 border-b border-slate-100 dark:border-[#26262f]">
                              {atts.map((att) => (
                                <a
                                  key={`${tMsg.id}-${att.partIndex}-${att.filename}`}
                                  href={`/api/unibox/messages/${tMsg.id}/attachment/${att.partIndex}`}
                                  download={att.filename}
                                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-slate-100 dark:bg-[#25252e] hover:bg-slate-200 dark:hover:bg-[#2f2f3b] text-xs text-slate-700 dark:text-zinc-200 transition"
                                >
                                  <Paperclip className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                  <span className="truncate max-w-[180px] font-medium">{att.filename}</span>
                                  <span className="text-[10.5px] text-slate-400 dark:text-zinc-500 tabular-nums">{formatFileSize(att.size)}</span>
                                  <Download className="w-3 h-3 opacity-70 shrink-0" />
                                </a>
                              ))}
                            </div>
                          )}

                          {/* Sandboxed Email Viewer (Zero XSS + Dark/Light Body Toggle) */}
                          <div className={`rounded-md overflow-hidden ${emailContentDark ? 'bg-[#1b1b1f]' : 'bg-white p-2'}`}>
                            <SandboxedEmailFrame
                              html={tMsg.body_html || ''}
                              text={tMsg.body_text || ''}
                              darkContent={emailContentDark}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Inline Reply / Reply All / Forward Box */}
              <div className="shrink-0 border-t border-slate-200 dark:border-[#2a2a32] bg-slate-50/70 dark:bg-[#17171b] px-3 sm:px-5 py-2.5 sm:py-3 space-y-2">
                {/* Mode & Addressing Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1">
                    {([
                      { id: 'reply', label: 'Reply', icon: Reply },
                      { id: 'reply_all', label: 'Reply All', icon: ReplyAll },
                      { id: 'forward', label: 'Forward', icon: Forward }
                    ] as const).map((m) => {
                      const MIcon = m.icon;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => prepareReplyMode(m.id)}
                          className={`px-2 py-1 rounded text-[11.5px] font-medium flex items-center gap-1 transition cursor-pointer ${
                            replyMode === m.id
                              ? 'bg-slate-200 dark:bg-[#2c2c36] text-slate-900 dark:text-white'
                              : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
                          }`}
                        >
                          <MIcon className="w-3 h-3" />
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2 text-[11.5px]">
                    <span className="text-slate-400 dark:text-zinc-500">From:</span>
                    {(() => {
                      const acct = selectedMessage.account_email;
                      const options = Array.from(
                        new Set([
                          acct,
                          ...(selectedMessage.alias_email ? [selectedMessage.alias_email] : []),
                          ...aliases
                            .filter((a) => a.target_account_email.toLowerCase() === acct.toLowerCase())
                            .map((a) => a.alias_email)
                        ])
                      );
                      return options.length > 1 ? (
                        <select
                          value={replyFromAddress || acct}
                          onChange={(e) => setReplyFromAddress(e.target.value)}
                          className="text-[11.5px] rounded px-2 py-0.5 bg-white dark:bg-[#222229] border border-slate-200 dark:border-[#32323d] text-slate-800 dark:text-zinc-200 outline-none"
                        >
                          {options.map((addr) => (
                            <option key={addr} value={addr}>{addr}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-medium text-slate-700 dark:text-zinc-200">{acct}</span>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => setShowReplyCcBcc((v) => !v)}
                      className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      {showReplyCcBcc ? 'Hide CC/BCC' : 'CC/BCC'}
                    </button>
                  </div>
                </div>

                {/* To / CC / BCC inputs when Forward or CC/BCC open */}
                {(replyMode === 'forward' || showReplyCcBcc) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="email"
                      value={replyTo}
                      onChange={(e) => setReplyTo(e.target.value)}
                      placeholder="To: recipient@example.com"
                      className="px-2.5 py-1.5 rounded text-xs bg-white dark:bg-[#1e1e24] border border-slate-200 dark:border-[#30303b] text-slate-900 dark:text-zinc-100 outline-none focus:border-amber-500"
                    />
                    {showReplyCcBcc && (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={replyCc}
                          onChange={(e) => setReplyCc(e.target.value)}
                          placeholder="CC (comma-separated)"
                          className="flex-1 px-2.5 py-1.5 rounded text-xs bg-white dark:bg-[#1e1e24] border border-slate-200 dark:border-[#30303b] text-slate-900 dark:text-zinc-100 outline-none focus:border-amber-500"
                        />
                        <input
                          type="text"
                          value={replyBcc}
                          onChange={(e) => setReplyBcc(e.target.value)}
                          placeholder="BCC"
                          className="w-28 px-2.5 py-1.5 rounded text-xs bg-white dark:bg-[#1e1e24] border border-slate-200 dark:border-[#30303b] text-slate-900 dark:text-zinc-100 outline-none focus:border-amber-500"
                        />
                      </div>
                    )}
                  </div>
                )}

                <textarea
                  ref={replyInputRef}
                  rows={3}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`${replyMode === 'forward' ? 'Add a note before forwarding' : `Write your reply to ${replyTo || selectedMessage.sender_email}`}...`}
                  className="w-full rounded-lg p-2.5 text-xs bg-white dark:bg-[#1e1e24] border border-slate-200 dark:border-[#30303b] text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 outline-none focus:border-amber-500 resize-none"
                />

                {replyAttachments.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {replyAttachments.map((att, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-200/70 dark:bg-[#282832] text-[11px]">
                        <Paperclip className="w-3 h-3 text-amber-500" />
                        <span className="truncate max-w-[140px]">{att.filename}</span>
                        <button type="button" onClick={() => setReplyAttachments((prev) => prev.filter((_, i) => i !== idx))} className="text-slate-400 hover:text-rose-500 cursor-pointer">
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      ref={replyFileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => { handleAttachFiles(e.target.files, 'reply'); e.target.value = ''; }}
                    />
                    <button
                      type="button"
                      onClick={() => replyFileInputRef.current?.click()}
                      className="px-2.5 py-1.5 rounded-md text-xs text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-[#282832] flex items-center gap-1.5 cursor-pointer"
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                      <span>Attach</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={isSendingReply || !replyText.trim()}
                    onClick={handleSendReply}
                    className="px-4 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-45"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isSendingReply ? 'Sending...' : replyMode === 'forward' ? 'Forward' : 'Send Reply'}</span>
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-[#25252d] flex items-center justify-center text-slate-400 dark:text-zinc-500 mb-3">
                <Mail className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-700 dark:text-zinc-200">Select an email to read</p>
              <p className="text-xs text-slate-400 dark:text-zinc-500 mt-1 max-w-xs">
                All your connected Gmail, Yahoo, Outlook, and Stalwart mailboxes sync here in one unified workspace.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* ============================================================ */}
      {/* COMPOSE / EDIT DRAFT MODAL                                   */}
      {/* ============================================================ */}
      {showComposeModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-2xl rounded-t-3xl sm:rounded-xl border border-slate-200 dark:border-[#32323d] bg-white dark:bg-[#1c1c22] text-slate-900 dark:text-zinc-100 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[88vh] animate-sheet-up sm:animate-none pb-safe sm:pb-0">
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-slate-50 dark:bg-[#17171c]">
              <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-600" />
            </div>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2c2c35] bg-slate-50 dark:bg-[#17171c] flex items-center justify-between">
              <span className="text-sm font-semibold">{composeDraftId ? 'Edit Draft' : 'New Message'}</span>
              <button type="button" onClick={() => setShowComposeModal(false)} className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-2.5 overflow-y-auto flex-1">
              <div className="flex items-center gap-2">
                <label className="w-16 text-xs text-slate-500 dark:text-zinc-400 shrink-0">From</label>
                <select
                  value={composeFrom}
                  onChange={(e) => setComposeFrom(e.target.value)}
                  className="flex-1 h-8 px-2.5 rounded text-xs bg-white dark:bg-[#141418] border border-slate-200 dark:border-[#30303b] text-slate-900 dark:text-zinc-100 outline-none focus:border-amber-500"
                >
                  {visibleAccounts.map((a) => (
                    <option key={a.email} value={a.email}>
                      {a.label !== a.email ? `${a.label} <${a.email}>` : a.email}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <label className="w-16 text-xs text-slate-500 dark:text-zinc-400 shrink-0">To</label>
                <input
                  type="email"
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  placeholder="recipient@university.edu"
                  className="flex-1 h-8 px-2.5 rounded text-xs bg-white dark:bg-[#141418] border border-slate-200 dark:border-[#30303b] text-slate-900 dark:text-zinc-100 outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => setShowComposeCcBcc((v) => !v)}
                  className="text-xs text-sky-600 dark:text-sky-400 hover:underline shrink-0 cursor-pointer"
                >
                  CC/BCC
                </button>
              </div>

              {showComposeCcBcc && (
                <>
                  <div className="flex items-center gap-2">
                    <label className="w-16 text-xs text-slate-500 dark:text-zinc-400 shrink-0">CC</label>
                    <input
                      type="text"
                      value={composeCc}
                      onChange={(e) => setComposeCc(e.target.value)}
                      placeholder="cc1@example.com, cc2@example.com"
                      className="flex-1 h-8 px-2.5 rounded text-xs bg-white dark:bg-[#141418] border border-slate-200 dark:border-[#30303b] text-slate-900 dark:text-zinc-100 outline-none focus:border-amber-500"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="w-16 text-xs text-slate-500 dark:text-zinc-400 shrink-0">BCC</label>
                    <input
                      type="text"
                      value={composeBcc}
                      onChange={(e) => setComposeBcc(e.target.value)}
                      placeholder="bcc@example.com"
                      className="flex-1 h-8 px-2.5 rounded text-xs bg-white dark:bg-[#141418] border border-slate-200 dark:border-[#30303b] text-slate-900 dark:text-zinc-100 outline-none focus:border-amber-500"
                    />
                  </div>
                </>
              )}

              <div className="flex items-center gap-2">
                <label className="w-16 text-xs text-slate-500 dark:text-zinc-400 shrink-0">Subject</label>
                <input
                  type="text"
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  placeholder="Subject"
                  className="flex-1 h-8 px-2.5 rounded text-xs bg-white dark:bg-[#141418] border border-slate-200 dark:border-[#30303b] text-slate-900 dark:text-zinc-100 outline-none focus:border-amber-500"
                />
              </div>

              <textarea
                rows={10}
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
                placeholder="Write your message..."
                className="w-full rounded-lg p-3 text-xs bg-white dark:bg-[#141418] border border-slate-200 dark:border-[#30303b] text-slate-900 dark:text-zinc-100 outline-none focus:border-amber-500 resize-y"
              />

              {composeAttachments.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {composeAttachments.map((att, idx) => (
                    <span key={idx} className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-slate-100 dark:bg-[#262630] text-[11px]">
                      <Paperclip className="w-3 h-3 text-amber-500" />
                      <span className="truncate max-w-[160px]">{att.filename}</span>
                      <span className="text-slate-400 tabular-nums">{formatFileSize(att.size)}</span>
                      <button type="button" onClick={() => setComposeAttachments((prev) => prev.filter((_, i) => i !== idx))} className="text-slate-400 hover:text-rose-500 cursor-pointer">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="px-4 py-3 border-t border-slate-200 dark:border-[#2c2c35] bg-slate-50 dark:bg-[#17171c] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <input
                  ref={composeFileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => { handleAttachFiles(e.target.files, 'compose'); e.target.value = ''; }}
                />
                <button
                  type="button"
                  onClick={() => composeFileInputRef.current?.click()}
                  className="min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg sm:rounded-md text-xs text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-[#282832] flex items-center gap-1.5 cursor-pointer"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Attach</span>
                </button>
                <button
                  type="button"
                  disabled={isSavingDraft}
                  onClick={handleSaveDraft}
                  className="min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg sm:rounded-md text-xs text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-[#282832] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{isSavingDraft ? 'Saving...' : 'Draft'}</span>
                </button>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setShowComposeModal(false)}
                  className="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg sm:rounded-md text-xs text-slate-600 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-[#282832] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSendingCompose}
                  onClick={handleSendCompose}
                  className="min-h-[40px] sm:min-h-0 px-4 py-1.5 rounded-lg sm:rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSendingCompose ? 'Sending...' : 'Send Email'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
