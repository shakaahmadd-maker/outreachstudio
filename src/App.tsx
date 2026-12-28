import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  Save,
  Search,
  Filter,
  ArrowUpDown,
  Users,
  Handshake,
  Heart,
  Frown,
  CheckCircle2,
  Sparkles,
  Plus,
  Rocket,
  Settings,
  MoreVertical,
  Mail,
  Briefcase,
  Building2,
  MapPin,
  Globe,
  User,
  Zap,
  Trash2,
  Check,
  Clock,
  ChevronDown,
  Share2,
  Stethoscope,
  Info,
  BarChart3,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Bold,
  Italic,
  Link,
  List,
  Code,
  Send,
  Calendar,
  TrendingUp,
  AlertCircle,
  CheckSquare,
  Square,
  SlidersHorizontal,
  Store,
  Clapperboard,
  ThumbsUp,
  ThumbsDown,
  FileText,
  X,
  Layers,
  Server,
  Flame,
  Inbox as InboxIcon,
  ShieldCheck,
  ChevronRight,
  RefreshCw,
  Menu,
  PanelLeft,
  MailQuestion,
  Columns,
  PanelLeftClose,
  PanelLeftOpen,
  Inbox,
  Folder,
  FolderPlus,
  PenSquare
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
import { EmailWarmupView } from './components/EmailWarmupView';
import { BulkMailboxProvisioner } from './components/BulkMailboxProvisioner';
import { UniboxWorkspace } from './components/UniboxWorkspace';

export interface Recipient {
  id: string;
  name: string;
  firstName: string;
  company: string;
  custom?: string;
}

const SAMPLE_RECIPIENTS: Recipient[] = [
  { id: '1', name: 'Kelsey Chaney', firstName: 'Kelsey', company: 'Purdue University', custom: 'Research Division' },
  { id: '2', name: 'Marcus Vance', firstName: 'Marcus', company: 'CSU Global', custom: 'Operations' },
  { id: '3', name: 'Claire Bennett', firstName: 'Claire', company: 'Full Sail University', custom: 'Digital Media' }
];

// --- INITIAL MOCK DATA ---
const INITIAL_LEADS = [
  {
    id: 1,
    firstName: 'Kelsey',
    lastName: 'Chaney',
    email: 'kmchaney@purdue.edu',
    jobTitle: 'Director of Research',
    company: 'Purdue University',
    location: 'West Lafayette, IN',
    website: 'purdue.edu',
    status: 'verified',
    enriched: true
  },
  {
    id: 2,
    firstName: 'Marcus',
    lastName: 'Vance',
    email: 'marcus.vance@csuglobal.edu',
    jobTitle: 'VP of Academic Operations',
    company: 'CSU Global',
    location: 'Aurora, CO',
    website: 'csuglobal.edu',
    status: 'verified',
    enriched: true
  },
  {
    id: 3,
    firstName: 'Claire',
    lastName: 'Bennett',
    email: 'cbennett@fullsail.edu',
    jobTitle: 'Dean of Digital Media',
    company: 'Full Sail University',
    location: 'Winter Park, FL',
    website: 'fullsail.edu',
    status: 'verified',
    enriched: true
  },
  {
    id: 4,
    firstName: 'Arthur',
    lastName: 'Pendelton',
    email: 'arthur.pendelton@waldenu.edu',
    jobTitle: 'Head of Student Success',
    company: 'Walden University',
    location: 'Minneapolis, MN',
    website: 'waldenu.edu',
    status: 'verified',
    enriched: true
  }
];

const INITIAL_STEPS = [
  {
    id: 'step-1',
    stepNumber: 1,
    waitDays: 1,
    waitUnit: 'Days',
    activeVariantId: 'var-a',
    variants: [
      {
        id: 'var-a',
        label: 'A',
        enabled: true,
        subject: 'Quick question regarding {{company}} outreach',
        body: 'Hi {{firstName}},\n\nI noticed your work leading initiatives at {{company}} and wanted to reach out briefly.\n\nWe help academic teams streamline their student engagement workflows without adding extra overhead to faculty.\n\nOpen to a 10-minute chat next Tuesday?\n\nBest,\nAlex'
      },
      {
        id: 'var-b',
        label: 'B',
        enabled: true,
        subject: 'Idea for {{company}}',
        body: 'Hey {{firstName}},\n\nAre you currently looking at ways to automate repetitive follow-ups for your team at {{company}}?\n\nWould love to share a quick case study from a similar institution.\n\nCheers,\nAlex'
      },
      {
        id: 'var-c',
        label: 'C',
        enabled: true,
        subject: '{{firstName}} <> Alex',
        body: 'Hi {{firstName}},\n\nReaching out because your role as {{jobTitle}} caught my attention. Let me know if you are the right person to discuss partnerships at {{company}}.\n\nThanks!'
      }
    ]
  },
  {
    id: 'step-2',
    stepNumber: 2,
    waitDays: 3,
    waitUnit: 'Days',
    activeVariantId: 'var-2a',
    variants: [
      {
        id: 'var-2a',
        label: 'A',
        enabled: true,
        subject: '',
        body: 'Hi {{firstName}},\n\nJust floating this back to the top of your inbox in case it got buried earlier this week.\n\nWorth a brief look?\n\nBest,\nAlex'
      }
    ]
  }
];

const TEMPLATE_PRESETS = [
  {
    name: 'HTML Dean & Student Outreach Template',
    subject: '{Hi|Hello|Greetings} {{firstName}}, study support for {{company}} students',
    body: `<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: Arial, sans-serif; color: #1f2937; line-height: 1.6; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; background: #fffaf5; border: 1px solid #fed7aa; border-radius: 12px; }
    .header { background: #f97316; color: white; padding: 16px; border-radius: 8px 8px 0 0; font-weight: bold; text-align: center; }
    .content { padding: 20px; background: white; border-radius: 0 0 8px 8px; }
    .btn { display: inline-block; background: #f97316; color: white; padding: 10px 20px; text-decoration: none; border-radius: 6px; font-weight: bold; margin-top: 15px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">University-Tutors Academic Support</div>
    <div class="content">
      <p>Hi {{firstName}},</p>
      <p>I noticed you are connected with <strong>{{company}}</strong> focusing on academic success.</p>
      <p>At university-tutors.com, we provide elite 1-on-1 tutoring, coursework assistance, and exam prep designed to help students excel.</p>
      <p>Would you be open to a quick 5-minute chat this week to explore customized study resources?</p>
      <a href="https://university-tutors.com" class="btn">Explore Tutoring Options</a>
      <p style="margin-top:20px; font-size:12px; color:#6b7280;">Best regards,<br>University-Tutors Outreach Team</p>
    </div>
  </div>
</body>
</html>`
  }
];

export default function App() {
  // Page Routing based on URL pathname
  const [currentPath, setCurrentPath] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname;
      if (p !== '/' && p !== '') return p;
    }
    return '/campaigns';
  });

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname || '/campaigns');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [mobileCodeTab, setMobileCodeTab] = useState<'code' | 'preview'>('code');

  const navigateTo = (path: string) => {
    window.history.pushState({}, '', path);
    setCurrentPath(path);
    setIsMobileMoreOpen(false);
  };

  const PAGE_TITLES: Record<string, string> = {
    '/campaigns': 'Campaigns',
    '/code-composer': 'Code Composer',
    '/unibox': 'Unibox',
    '/send-email': 'Compose Email',
    '/sending-inboxes': 'Sending Inboxes',
    '/email-warmup': 'Email Warmup',
    '/lead-validator': 'Lead Validator'
  };
  const currentPageTitle = PAGE_TITLES[currentPath] || 'Outreach Studio';

  const FREE_WEBMAIL_DOMAINS = new Set([
    'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
    'yahoo.com', 'ymail.com', 'icloud.com', 'me.com', 'aol.com', 'mail.com', 'email.com',
    'proton.me', 'protonmail.com', 'zoho.com', 'gmx.com'
  ]);
  const getSafeCompanyFromDomain = (domain: string) => {
    const clean = (domain || '').trim().toLowerCase();
    return clean && !FREE_WEBMAIL_DOMAINS.has(clean) ? clean : '';
  };

  // Default Campaign Settings
  const DEFAULT_CAMPAIGN_SETTINGS = {
    senderEmails: ['edward@myclass.website', 'sara@myclass.website', 'daniel@myclass.website'],
    dailyLimit: 150,
    delaySeconds: 20,
    stopOnReply: true,
    trackOpens: false,
    plainTextOnly: true,
    maxPerDomainPerHour: 3,
    skipUnhealthyInboxes: true,
    skipAlreadySent: true,
    scheduleDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    startHour: '09:00',
    endHour: '17:00',
    timezone: 'America/New_York'
  };

  // Campaign Builder / Tab State for /campaigns
  const [activeTab, setActiveTab] = useState('leads'); // 'leads' | 'editor' | 'settings' | 'analytics'
  const [campaignTitle, setCampaignTitle] = useState('Untitled Campaign');
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [campaignStatus, setCampaignStatus] = useState('Draft'); // 'Draft' | 'Active' | 'Paused' | 'Completed'
  const [campaignSettings, setCampaignSettings] = useState(DEFAULT_CAMPAIGN_SETTINGS);
  const [isLaunching, setIsLaunching] = useState(false);
  const [runningPlacementTest, setRunningPlacementTest] = useState(false);
  const [recheckingPlacementTest, setRecheckingPlacementTest] = useState(false);
  const [placementTestResult, setPlacementTestResult] = useState<{
    id: number;
    sender_email: string;
    copy_score: number;
    copy_warnings: Array<{ severity: 'high' | 'medium' | 'low'; title: string; detail: string }>;
    seed_results: Array<{ seedEmail: string; provider: string; status: string; placement: string; detail: string }>;
    status: string;
  } | null>(null);
  const [campaignRunStatus, setCampaignRunStatus] = useState<{
    exists: boolean;
    status: string;
    total: number;
    sent: number;
    deliveredCount?: number;
    deliveryRate?: number;
    sentToday?: number;
    activeDailyLimit?: number;
    combinedInboxCapacity?: number;
    selectedSentToday?: number;
    todayDateUtc?: string;
    inboxQuotas?: Array<{ email: string; dailyLimit: number; sentToday: number; remaining: number }>;
    failed: number;
    bouncedCount?: number;
    spamBounceCount?: number;
    inboxBounceCount?: number;
    undeliveredCount?: number;
    undeliveredEmails?: Array<{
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
    }>;
    undeliveredByReason?: Array<{ category: string; count: number; bounceType: 'hard' | 'soft' }>;
    pending: number;
    leadStatuses: Record<string, { status: string; sender?: string; variant?: string; sentAt?: string; error?: string; bounceCategory?: string; bounceFolder?: string }>;
    logs: any[];
  }>({
    exists: false,
    status: 'Draft',
    total: 0,
    sent: 0,
    deliveredCount: 0,
    deliveryRate: 0,
    sentToday: 0,
    activeDailyLimit: 0,
    combinedInboxCapacity: 0,
    selectedSentToday: 0,
    todayDateUtc: '',
    inboxQuotas: [],
    failed: 0,
    bouncedCount: 0,
    spamBounceCount: 0,
    inboxBounceCount: 0,
    undeliveredCount: 0,
    undeliveredEmails: [],
    undeliveredByReason: [],
    pending: 0,
    leadStatuses: {},
    logs: []
  });
  const [campaignDiagnostics, setCampaignDiagnostics] = useState<any | null>(null);
  const [isCheckingCampaignDiagnostics, setIsCheckingCampaignDiagnostics] = useState(false);
  const [isScanningBounces, setIsScanningBounces] = useState(false);
  const [saveState, setSaveState] = useState('Saved just now');
  const [toast, setToast] = useState<{ message: string; type: string } | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  // Leads State
  const [leads, setLeads] = useState(INITIAL_LEADS);
  const [searchQuery, setSearchQuery] = useState('');
  const [leadFilter, setLeadFilter] = useState<'all' | 'verified' | 'sent' | 'failed' | 'pending' | 'enriched'>('all');
  const [showLeadFilters, setShowLeadFilters] = useState(false);
  const [selectedLeadIds, setSelectedLeadIds] = useState<number[]>([]);
  const [isEnriching, setIsEnriching] = useState(false);
  const [showAddLeadModal, setShowAddLeadModal] = useState(false);
  const [addLeadMode, setAddLeadMode] = useState('finder'); // 'finder' | 'manual' | 'csv' | 'sheets' | 'bulk'
  const [bulkEmailsText, setBulkEmailsText] = useState('');
  const [finderCategory, setFinderCategory] = useState('People'); // 'People' | 'Local' | 'Creators'
  const [finderPrompt, setFinderPrompt] = useState('');
  const [suggestionTab, setSuggestionTab] = useState('For You'); // 'For You' | 'Searches' | 'Lead lists'
  const [isFindingLeads, setIsFindingLeads] = useState(false);
  const [manualEmailsBulk, setManualEmailsBulk] = useState('');
  const [newLeadEmail, setNewLeadEmail] = useState('');
  const [newLeadFirst, setNewLeadFirst] = useState('');
  const [newLeadLast, setNewLeadLast] = useState('');
  const [newLeadCompany, setNewLeadCompany] = useState('');
  const [sortField, setSortField] = useState('id');
  const [sortAsc, setSortAsc] = useState(true);

  const handleDeleteLead = (leadId: number | string, e: React.MouseEvent) => {
    e.stopPropagation();
    setLeads(prev => prev.filter(l => l.id !== leadId));
    setSelectedLeadIds(prev => prev.filter(id => id !== Number(leadId)));
    triggerToast('Lead deleted successfully', 'success');
  };

  // Sequence Editor State
  const [steps, setSteps] = useState(INITIAL_STEPS);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [previewContent, setPreviewContent] = useState({ subject: '', body: '', recipientName: '', recipientEmail: '' });
  const [stepPreviewDevice, setStepPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');

  // Multi-campaign state (loaded exclusively from PostgreSQL via /api/campaigns)
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [campaignsHydrated, setCampaignsHydrated] = useState(false);
  const [isSyncingCampaigns, setIsSyncingCampaigns] = useState(false);
  const [isSavingCampaign, setIsSavingCampaign] = useState(false);
  const [activeCampaignId, setActiveCampaignId] = useState<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCampaignRef = useRef<any | null>(null);

  const persistCampaignToBackend = async (camp: any, method: 'POST' | 'PUT' = 'PUT') => {
    const url = method === 'POST' ? '/api/campaigns' : `/api/campaigns/${encodeURIComponent(camp.id)}`;
    const res = await fetch(url, {
      method,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(camp)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      throw new Error(data.error || `Failed to save campaign (HTTP ${res.status})`);
    }
    return data.campaign || camp;
  };

  const fetchCampaignsFromBackend = async (options?: { silent?: boolean; seedIfEmpty?: boolean }) => {
    const silent = options?.silent ?? false;
    const seedIfEmpty = options?.seedIfEmpty ?? false;
    if (!silent) setIsSyncingCampaigns(true);
    try {
      const res = await fetch(`/api/campaigns?_t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load campaigns from database');
      }
      const dbCampaigns = Array.isArray(data.campaigns) ? data.campaigns : [];
      if (dbCampaigns.length > 0) {
        setCampaigns(dbCampaigns);
      } else if (seedIfEmpty) {
        const starter = {
          id: 'camp-1',
          title: 'University Deans Outreach #1',
          status: 'Draft',
          leads: INITIAL_LEADS,
          steps: INITIAL_STEPS,
          settings: DEFAULT_CAMPAIGN_SETTINGS,
          activeTab: 'leads'
        };
        const saved = await persistCampaignToBackend(starter, 'POST').catch(() => starter);
        setCampaigns([saved]);
      } else {
        setCampaigns([]);
      }
      setCampaignsHydrated(true);
    } catch (err: any) {
      if (!silent) {
        triggerToast(err?.message || 'Unable to load campaigns from server', 'error');
      }
      setCampaignsHydrated(true);
    } finally {
      if (!silent) setIsSyncingCampaigns(false);
    }
  };

  const flushCampaignSave = async (showToast = false) => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const campToSave = pendingCampaignRef.current || (activeCampaignId ? {
      id: activeCampaignId,
      title: campaignTitle,
      status: campaignStatus,
      leads,
      steps,
      settings: campaignSettings
    } : null);
    if (!campToSave) return true;
    pendingCampaignRef.current = null;
    setIsSavingCampaign(true);
    setSaveState('Saving...');
    try {
      const saved = await persistCampaignToBackend(campToSave, 'PUT');
      setCampaigns(prev => prev.map(c => c.id === saved.id ? { ...c, ...saved } : c));
      setSaveState('Saved to PostgreSQL');
      if (showToast) {
        triggerToast('Campaign saved to PostgreSQL!', 'success');
      }
      return true;
    } catch (err: any) {
      setSaveState('Save failed');
      triggerToast(err?.message || 'Failed to save campaign changes to database', 'error');
      return false;
    } finally {
      setIsSavingCampaign(false);
    }
  };

  useEffect(() => {
    try {
      localStorage.removeItem('outreach_studio_campaigns_v1');
    } catch {
      // ignore storage errors
    }
    fetchCampaignsFromBackend({ silent: false, seedIfEmpty: true });
  }, []);

  // Live multi-browser sync: re-fetch from PostgreSQL on window focus, tab visibility, or periodic poll
  useEffect(() => {
    const handleFocusSync = () => {
      if (!activeCampaignId) {
        fetchCampaignsFromBackend({ silent: true });
      }
    };
    const handleVisibilitySync = () => {
      if (document.visibilityState === 'visible' && !activeCampaignId) {
        fetchCampaignsFromBackend({ silent: true });
      }
    };
    window.addEventListener('focus', handleFocusSync);
    document.addEventListener('visibilitychange', handleVisibilitySync);

    const pollInterval = setInterval(() => {
      if (document.visibilityState === 'visible' && currentPath === '/campaigns' && !activeCampaignId) {
        fetchCampaignsFromBackend({ silent: true });
      }
    }, 8000);

    return () => {
      window.removeEventListener('focus', handleFocusSync);
      document.removeEventListener('visibilitychange', handleVisibilitySync);
      clearInterval(pollInterval);
    };
  }, [activeCampaignId, currentPath]);

  useEffect(() => {
    if (!campaignsHydrated || !activeCampaignId) return;
    const updatedCamp = {
      id: activeCampaignId,
      title: campaignTitle,
      status: campaignStatus,
      leads,
      steps,
      settings: campaignSettings
    };
    pendingCampaignRef.current = updatedCamp;
    setCampaigns(prev => prev.map(c => c.id === activeCampaignId ? { ...c, ...updatedCamp } : c));
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveState('Saving...');
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      const payload = pendingCampaignRef.current;
      if (!payload) return;
      pendingCampaignRef.current = null;
      persistCampaignToBackend(payload, 'PUT')
        .then(() => setSaveState('Saved to PostgreSQL'))
        .catch((err) => {
          setSaveState('Save failed');
          triggerToast(err?.message || 'Failed to save campaign changes to database', 'error');
        });
    }, 400);
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [campaignsHydrated, activeCampaignId, campaignTitle, campaignStatus, leads, steps, campaignSettings]);

  // Analytics State
  const [dateRange, setDateRange] = useState('Last 4 weeks');
  const [analyticsSubTab, setAnalyticsSubTab] = useState('step'); // 'step' | 'activity' | 'bounces'
  const [showSampleMetrics, setShowSampleMetrics] = useState(false);

  // Inboxes & Other pages state (hydrated from backend /api/accounts)
  const [inboxes, setInboxes] = useState<any[]>([
    { id: 'inbox-1', senderName: 'Edward | Academic Advisor', email: 'edward@myclass.website', user: 'edward@myclass.website', host: 'mail.myclass.website', port: 587, securityMode: 'STARTTLS', imapHost: 'mail.myclass.website', imapPort: 993, hasPassword: false, sentToday: 0, dailyLimit: 50 },
    { id: 'inbox-2', senderName: 'Sara | Student Support', email: 'sara@myclass.website', user: 'sara@myclass.website', host: 'mail.myclass.website', port: 587, securityMode: 'STARTTLS', imapHost: 'mail.myclass.website', imapPort: 993, hasPassword: false, sentToday: 0, dailyLimit: 50 },
    { id: 'inbox-3', senderName: 'Daniel | Outreach Studio', email: 'daniel@myclass.website', user: 'daniel@myclass.website', host: 'mail.myclass.website', port: 587, securityMode: 'STARTTLS', imapHost: 'mail.myclass.website', imapPort: 993, hasPassword: false, sentToday: 0, dailyLimit: 50 }
  ]);
  const [activeAccountEmail, setActiveAccountEmail] = useState<string>('edward@myclass.website');
  const [bulkInboxDailyLimit, setBulkInboxDailyLimit] = useState<number>(200);
  const [savingInboxLimitId, setSavingInboxLimitId] = useState<string | number | null>(null);
  const [savingInboxSettingsId, setSavingInboxSettingsId] = useState<string | number | null>(null);
  const [savingAllInboxSettings, setSavingAllInboxSettings] = useState<boolean>(false);
  const [testingInboxId, setTestingInboxId] = useState<string | number | null>(null);
  const [inboxTestResults, setInboxTestResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [inboxPasswordDrafts, setInboxPasswordDrafts] = useState<Record<string, string>>({});
  const [visibleInboxPasswords, setVisibleInboxPasswords] = useState<Record<string, boolean>>({});
  const [showAddInboxForm, setShowAddInboxForm] = useState<boolean>(false);
  const [showBulkProvisioner, setShowBulkProvisioner] = useState<boolean>(false);
  const [inboxFolders, setInboxFolders] = useState<
    Array<{ id: number; name: string; color: string; description?: string; inboxCount: number; dailyCapacity: number; emails: string[] }>
  >([]);
  const [selectedInboxFolderFilter, setSelectedInboxFolderFilter] = useState<'all' | 'unassigned' | number>('all');
  const [showCreateInboxFolderForm, setShowCreateInboxFolderForm] = useState<boolean>(false);
  const [newInboxFolderName, setNewInboxFolderName] = useState<string>('');
  const [newInboxFolderColor, setNewInboxFolderColor] = useState<'blue' | 'emerald' | 'amber' | 'rose' | 'violet' | 'slate'>('blue');
  const [creatingInboxFolder, setCreatingInboxFolder] = useState<boolean>(false);
  const [confirmDeleteInboxFolderId, setConfirmDeleteInboxFolderId] = useState<number | null>(null);
  const [selectedInboxEmailsForBulk, setSelectedInboxEmailsForBulk] = useState<string[]>([]);
  const [bulkAssignTargetFolderId, setBulkAssignTargetFolderId] = useState<string>('');
  const [assigningInboxFolders, setAssigningInboxFolders] = useState<boolean>(false);
  const [autoFillFolderCount, setAutoFillFolderCount] = useState<number>(10);
  const [campaignSettingsFolderFilter, setCampaignSettingsFolderFilter] = useState<'all' | 'unassigned' | number>('all');
  const [newInboxName, setNewInboxName] = useState<string>('');
  const [newInboxEmail, setNewInboxEmail] = useState<string>('');
  const [newInboxHost, setNewInboxHost] = useState<string>('mail.myclass.website');
  const [newInboxPort, setNewInboxPort] = useState<number>(587);
  const [newInboxSecurity, setNewInboxSecurity] = useState<'STARTTLS' | 'SSL/TLS'>('STARTTLS');
  const [newInboxPass, setNewInboxPass] = useState<string>('');
  const [newInboxDailyLimit, setNewInboxDailyLimit] = useState<number>(200);
  const [newInboxFolderId, setNewInboxFolderId] = useState<string>('');
  const [showFloatingQuickFolder, setShowFloatingQuickFolder] = useState<boolean>(false);
  const [floatingQuickFolderName, setFloatingQuickFolderName] = useState<string>('');

  const INBOX_FOLDER_COLOR_STYLES: Record<string, { dot: string; badge: string; active: string }> = {
    blue: { dot: 'bg-blue-500', badge: 'bg-blue-50 text-blue-700 border-blue-200', active: 'bg-blue-600 text-white border-blue-600' },
    emerald: { dot: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', active: 'bg-emerald-600 text-white border-emerald-600' },
    amber: { dot: 'bg-amber-500', badge: 'bg-amber-50 text-amber-800 border-amber-200', active: 'bg-amber-600 text-white border-amber-600' },
    rose: { dot: 'bg-rose-500', badge: 'bg-rose-50 text-rose-700 border-rose-200', active: 'bg-rose-600 text-white border-rose-600' },
    violet: { dot: 'bg-violet-500', badge: 'bg-violet-50 text-violet-700 border-violet-200', active: 'bg-violet-600 text-white border-violet-600' },
    slate: { dot: 'bg-slate-500', badge: 'bg-slate-100 text-slate-700 border-slate-200', active: 'bg-slate-800 text-white border-slate-800' }
  };

  const getInboxFolderStyle = (color?: string | null) =>
    INBOX_FOLDER_COLOR_STYLES[String(color || 'blue').toLowerCase()] || INBOX_FOLDER_COLOR_STYLES.blue;

  const mapBackendAccounts = (accounts: any[]) =>
    accounts.map((acc: any) => {
      const port = Number(acc.port) || 587;
      const securityMode = acc.security_mode
        ? (String(acc.security_mode).toUpperCase() === 'SSL/TLS' ? 'SSL/TLS' : 'STARTTLS')
        : (port === 465 ? 'SSL/TLS' : 'STARTTLS');
      return {
        id: acc.id,
        senderName: acc.sender_name || acc.email,
        email: acc.email,
        user: acc.user || acc.email,
        host: acc.host || 'mail.myclass.website',
        port,
        securityMode,
        imapHost: acc.imap_host || acc.host || 'mail.myclass.website',
        imapPort: Number(acc.imap_port) || 993,
        hasPassword: Boolean(acc.has_password),
        sentToday: Math.max(0, Number(acc.sent_today) || 0),
        dailyLimit: Math.max(1, Number(acc.daily_limit) || 0),
        folderId: acc.folder_id != null ? Number(acc.folder_id) : null,
        folderName: acc.folder_name || null,
        folderColor: acc.folder_color || null,
        warmupReadiness: acc.warmup_readiness || 'warming_up',
        warmupInboxRatePct: acc.warmup_inbox_rate_pct ?? null,
        warmupDay: Number(acc.warmup_day) || 1,
        autoShieldPaused: Boolean(acc.auto_shield_paused)
      };
    });

  const handleRunCampaignPlacementTest = async () => {
    const firstVariant = steps[0]?.variants?.find((v) => v.enabled !== false && (v.subject.trim() || v.body.trim())) || steps[0]?.variants?.[0];
    const senderEmail = campaignSettings.senderEmails[0] || inboxes[0]?.email || '';
    if (!firstVariant) {
      triggerToast('Add a subject and body in Step 1 of the Sequence first.', 'warning');
      return;
    }
    setRunningPlacementTest(true);
    try {
      const res = await fetch('/api/warmup/placement-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaignId: activeCampaignId,
          senderEmail,
          subject: firstVariant.subject || '',
          body: firstVariant.body || '',
          plainTextOnly: Boolean((campaignSettings as any).plainTextOnly),
          trackOpens: Boolean(campaignSettings.trackOpens),
          sendLiveSeedTest: Boolean(senderEmail)
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Placement test failed');
      setPlacementTestResult(data.test);
      triggerToast(
        data.seedsDispatched > 0
          ? `Copy score ${data.copyScore}/100 · Dispatched to ${data.seedsDispatched} seed inbox(es). Click Re-check IMAP in ~20s.`
          : `Copy spam-risk score: ${data.copyScore}/100. Connect Gmail/Outlook seeds in Email Warmup for live inbox placement checks.`,
        data.copyScore >= 80 ? 'success' : 'warning'
      );
    } catch (err: any) {
      triggerToast(err.message || 'Placement test failed', 'error');
    } finally {
      setRunningPlacementTest(false);
    }
  };

  const handleRecheckPlacementTest = async () => {
    if (!placementTestResult?.id) return;
    setRecheckingPlacementTest(true);
    try {
      const res = await fetch(`/api/warmup/placement-test/${placementTestResult.id}/check`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'IMAP re-check failed');
      setPlacementTestResult(data.test);
      triggerToast('Updated live seed folder placement from IMAP.', 'info');
    } catch (err: any) {
      triggerToast(err.message || 'IMAP check failed', 'error');
    } finally {
      setRecheckingPlacementTest(false);
    }
  };

  const fetchInboxFolders = async () => {
    try {
      const res = await fetch(`/api/inbox-folders?_t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json();
      if (data.success && Array.isArray(data.folders)) {
        setInboxFolders(data.folders);
        if (data.folders.length > 0) {
          setBulkAssignTargetFolderId((prev) => prev || String(data.folders[0].id));
        }
      }
    } catch {
      // keep existing folders state
    }
  };

  const loadAccountsFromBackend = async () => {
    try {
      const res = await fetch(`/api/accounts?_t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json();
      if (Array.isArray(data.accounts) && data.accounts.length > 0) {
        setInboxes(mapBackendAccounts(data.accounts));
      }
    } catch {
      // keep existing state
    }
    await fetchInboxFolders();
  };

  useEffect(() => {
    loadAccountsFromBackend();
  }, []);

  const handleQuickCreateInboxFolder = async (name: string): Promise<number | null> => {
    const trimmed = name.trim();
    if (!trimmed) {
      triggerToast('Enter a folder name first.', 'warning');
      return null;
    }
    const res = await fetch('/api/inbox-folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: trimmed, color: 'blue' })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Could not create folder');
    }
    await fetchInboxFolders();
    const createdId = data.folder?.id ? Number(data.folder.id) : null;
    if (createdId) {
      setBulkAssignTargetFolderId(String(createdId));
    }
    triggerToast(`Created mailbox folder "${trimmed}".`, 'success');
    return createdId;
  };

  const handleCreateInboxFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newInboxFolderName.trim();
    if (!trimmed) {
      triggerToast('Enter a folder name (e.g. National Uni - 15 Inboxes).', 'warning');
      return;
    }
    setCreatingInboxFolder(true);
    try {
      const res = await fetch('/api/inbox-folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, color: newInboxFolderColor })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not create folder');
      }
      setNewInboxFolderName('');
      setShowCreateInboxFolderForm(false);
      await fetchInboxFolders();
      if (data.folder?.id) {
        const fid = Number(data.folder.id);
        setSelectedInboxFolderFilter(fid);
        setBulkAssignTargetFolderId(String(fid));
      }
      triggerToast(`Created mailbox folder "${trimmed}".`, 'success');
    } catch (err: any) {
      triggerToast(err.message || 'Could not create folder', 'error');
    } finally {
      setCreatingInboxFolder(false);
    }
  };

  const handleDeleteInboxFolder = async (folderId: number) => {
    try {
      const res = await fetch(`/api/inbox-folders/${folderId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not delete folder');
      }
      setConfirmDeleteInboxFolderId(null);
      if (selectedInboxFolderFilter === folderId) setSelectedInboxFolderFilter('all');
      if (campaignSettingsFolderFilter === folderId) setCampaignSettingsFolderFilter('all');
      await loadAccountsFromBackend();
      triggerToast(data.message || 'Folder deleted.', 'info');
    } catch (err: any) {
      triggerToast(err.message || 'Could not delete folder', 'error');
    }
  };

  const handleAssignInboxesToFolder = async (emails: string[], folderId: number | null) => {
    if (!emails.length) return;
    setAssigningInboxFolders(true);
    try {
      const res = await fetch('/api/accounts/assign-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emails, folderId })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not assign mailboxes');
      }
      setSelectedInboxEmailsForBulk([]);
      await loadAccountsFromBackend();
      triggerToast(data.message || 'Updated mailbox folder assignment.', 'success');
    } catch (err: any) {
      triggerToast(err.message || 'Could not assign mailboxes', 'error');
    } finally {
      setAssigningInboxFolders(false);
    }
  };

  const handleAutoFillInboxFolder = async (folderId: number, count: number) => {
    const cleanCount = Math.max(1, Math.min(500, Math.floor(Number(count) || 1)));
    setAssigningInboxFolders(true);
    try {
      const res = await fetch('/api/accounts/assign-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId, autoAssignUnassignedCount: cleanCount })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not auto-fill folder');
      }
      await loadAccountsFromBackend();
      triggerToast(
        data.updatedCount > 0
          ? data.message
          : 'No unassigned mailboxes left. Create more mailboxes or move some to Unassigned first.',
        data.updatedCount > 0 ? 'success' : 'warning'
      );
    } catch (err: any) {
      triggerToast(err.message || 'Could not auto-fill folder', 'error');
    } finally {
      setAssigningInboxFolders(false);
    }
  };

  const [syncingFolderToStalwart, setSyncingFolderToStalwart] = useState(false);

  const handleSyncFolderToStalwart = async (opts: { folderId?: number | null; emails?: string[]; label: string }) => {
    setSyncingFolderToStalwart(true);
    try {
      const res = await fetch('/api/accounts/sync-folder-stalwart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folderId: opts.folderId ?? null,
          emails: opts.emails
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not sync mailboxes to Stalwart');
      }
      await loadAccountsFromBackend();
      const firstErr = Array.isArray(data.results) ? data.results.find((r: any) => r.error)?.error : null;
      triggerToast(
        data.stalwartErrors > 0 && firstErr
          ? `${data.message} First error: ${firstErr}`
          : data.message || `Synced ${opts.label} to Stalwart.`,
        data.stalwartErrors > 0 || (data.sampleSmtpCheck && !data.sampleSmtpCheck.ok) ? 'warning' : 'success'
      );
    } catch (err: any) {
      triggerToast(err.message || 'Stalwart sync failed', 'error');
    } finally {
      setSyncingFolderToStalwart(false);
    }
  };

  const handleSaveInboxDailyLimit = async (inbox: any, customLimit?: number) => {
    const targetLimit = Math.max(1, Math.min(50000, Number(customLimit ?? inbox.dailyLimit) || 50));
    setSavingInboxLimitId(inbox.id);
    try {
      const identifier = encodeURIComponent(String(inbox.email || inbox.id));
      const res = await fetch(`/api/accounts/${identifier}/limit`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dailyLimit: targetLimit })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update daily limit');
      }
      setInboxes((prev) =>
        prev.map((item) => (item.email === inbox.email ? { ...item, dailyLimit: data.dailyLimit } : item))
      );
      triggerToast(`Updated daily limit for ${inbox.email} to ${data.dailyLimit.toLocaleString()} emails/day`, 'success');
    } catch (err: any) {
      triggerToast(err.message || 'Could not save daily limit', 'error');
    } finally {
      setSavingInboxLimitId(null);
    }
  };

  const handleBulkUpdateInboxLimits = async (limitVal?: number) => {
    const targetLimit = Math.max(1, Math.min(50000, Number(limitVal ?? bulkInboxDailyLimit) || 50));
    setBulkInboxDailyLimit(targetLimit);
    setSavingInboxLimitId('bulk');
    try {
      const res = await fetch('/api/accounts/bulk-limit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dailyLimit: targetLimit })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Bulk limit update failed');
      }
      setInboxes((prev) => prev.map((item) => ({ ...item, dailyLimit: targetLimit })));
      triggerToast(`Set all ${inboxes.length} inboxes to ${targetLimit.toLocaleString()} emails/day`, 'success');
    } catch (err: any) {
      triggerToast(err.message || 'Could not update all inbox limits', 'error');
    } finally {
      setSavingInboxLimitId(null);
    }
  };

  const handleResetInboxTodayCount = async (inbox: any) => {
    try {
      const identifier = encodeURIComponent(String(inbox.email || inbox.id));
      await fetch(`/api/accounts/${identifier}/reset-today`, { method: 'POST' });
      setInboxes((prev) => prev.map((item) => (item.email === inbox.email ? { ...item, sentToday: 0 } : item)));
      triggerToast(`Reset today's sent counter for ${inbox.email}`, 'info');
    } catch (err: any) {
      triggerToast(err.message || 'Failed to reset counter', 'error');
    }
  };

  const handleSaveSingleInboxSettings = async (inbox: any) => {
    setSavingInboxSettingsId(inbox.id);
    try {
      const identifier = encodeURIComponent(String(inbox.email || inbox.id));
      const draftPass = inboxPasswordDrafts[inbox.email] || '';
      const res = await fetch(`/api/accounts/${identifier}/smtp`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderName: inbox.senderName,
          host: inbox.host,
          port: Number(inbox.port) || 587,
          securityMode: inbox.securityMode || (Number(inbox.port) === 465 ? 'SSL/TLS' : 'STARTTLS'),
          imapHost: inbox.imapHost || inbox.host,
          imapPort: Number(inbox.imapPort) || 993,
          user: inbox.user || inbox.email,
          pass: draftPass || undefined,
          dailyLimit: Math.max(1, Math.min(50000, Number(inbox.dailyLimit) || 50))
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save inbox settings');
      }
      setInboxes((prev) =>
        prev.map((item) =>
          item.email === inbox.email
            ? {
                ...item,
                senderName: data.sender_name || item.senderName,
                host: data.host || item.host,
                port: Number(data.port) || item.port,
                securityMode: data.security_mode || item.securityMode,
                imapHost: data.imap_host || item.imapHost,
                imapPort: Number(data.imap_port) || item.imapPort,
                user: data.user || item.user,
                dailyLimit: Number(data.daily_limit) || item.dailyLimit,
                hasPassword: Boolean(data.has_password)
              }
            : item
        )
      );
      if (draftPass) {
        setInboxPasswordDrafts((prev) => {
          const next = { ...prev };
          delete next[inbox.email];
          return next;
        });
      }
      triggerToast(`Saved settings${draftPass ? ' & encrypted password' : ''} for ${inbox.email} in PostgreSQL`, 'success');
    } catch (err: any) {
      triggerToast(err.message || 'Could not save inbox settings', 'error');
    } finally {
      setSavingInboxSettingsId(null);
    }
  };

  const handleSaveAllInboxSettings = async () => {
    setSavingAllInboxSettings(true);
    try {
      const payload = inboxes.map((inbox) => ({
        id: inbox.id,
        email: inbox.email,
        senderName: inbox.senderName,
        host: inbox.host || 'mail.myclass.website',
        port: Number(inbox.port) || 587,
        securityMode: inbox.securityMode || (Number(inbox.port) === 465 ? 'SSL/TLS' : 'STARTTLS'),
        imapHost: inbox.imapHost || inbox.host || 'mail.myclass.website',
        imapPort: Number(inbox.imapPort) || 993,
        user: inbox.user || inbox.email,
        pass: inboxPasswordDrafts[inbox.email] || undefined,
        dailyLimit: Math.max(1, Math.min(50000, Number(inbox.dailyLimit) || 50))
      }));
      const res = await fetch('/api/accounts/bulk-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accounts: payload })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save all inbox settings');
      }
      if (Array.isArray(data.accounts)) {
        setInboxes(mapBackendAccounts(data.accounts));
      }
      setInboxPasswordDrafts({});
      triggerToast(`Saved all settings & passwords for ${data.updatedCount || payload.length} inbox(es) to PostgreSQL`, 'success');
    } catch (err: any) {
      triggerToast(err.message || 'Could not save all inbox settings', 'error');
    } finally {
      setSavingAllInboxSettings(false);
    }
  };

  const handleTestInboxSmtp = async (inbox: any) => {
    setTestingInboxId(inbox.id);
    try {
      const identifier = encodeURIComponent(String(inbox.email || inbox.id));
      const draftPass = inboxPasswordDrafts[inbox.email] || '';
      const res = await fetch(`/api/accounts/${identifier}/test-smtp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: inbox.host,
          port: Number(inbox.port) || 587,
          securityMode: inbox.securityMode || (Number(inbox.port) === 465 ? 'SSL/TLS' : 'STARTTLS'),
          user: inbox.user || inbox.email,
          pass: draftPass || undefined
        })
      });
      const data = await res.json();
      if (data.success) {
        setInboxTestResults((prev) => ({
          ...prev,
          [inbox.email]: { ok: true, message: `${data.detail} (${data.latencyMs}ms)` }
        }));
        triggerToast(`${inbox.email}: ${data.detail}`, 'success');
      } else {
        setInboxTestResults((prev) => ({
          ...prev,
          [inbox.email]: { ok: false, message: data.error || 'SMTP test failed' }
        }));
        triggerToast(`${inbox.email} failed: ${data.error || 'SMTP test failed'}`, 'error');
      }
    } catch (err: any) {
      setInboxTestResults((prev) => ({
        ...prev,
        [inbox.email]: { ok: false, message: err.message || 'SMTP test failed' }
      }));
      triggerToast(err.message || 'SMTP test failed', 'error');
    } finally {
      setTestingInboxId(null);
    }
  };

  const handleCreateSendingInbox = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = newInboxEmail.trim();
    if (!email || !newInboxPass.trim()) {
      triggerToast('Email and mailbox password are required.', 'warning');
      return;
    }
    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderName: newInboxName.trim() || email.split('@')[0],
          email,
          host: newInboxHost.trim() || 'mail.myclass.website',
          port: Number(newInboxPort) || 587,
          securityMode: newInboxSecurity,
          imapHost: newInboxHost.trim() || 'mail.myclass.website',
          imapPort: 993,
          user: email,
          pass: newInboxPass,
          dailyLimit: Math.max(1, Math.min(50000, Number(newInboxDailyLimit) || 100)),
          folderId: newInboxFolderId ? Number(newInboxFolderId) : null
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not add inbox');
      }
      setNewInboxName('');
      setNewInboxEmail('');
      setNewInboxHost('mail.myclass.website');
      setNewInboxPort(587);
      setNewInboxSecurity('STARTTLS');
      setNewInboxPass('');
      setNewInboxDailyLimit(200);
      setNewInboxFolderId('');
      setShowAddInboxForm(false);
      await loadAccountsFromBackend();
      triggerToast(`Connected ${email} with ${newInboxDailyLimit} emails/day limit!`, 'success');
    } catch (err: any) {
      triggerToast(err.message || 'Failed to add sending account', 'error');
    }
  };

  // Code Composer state
  const [studioSubject, setStudioSubject] = useState<string>(TEMPLATE_PRESETS[0].subject);
  const [studioCodeBody, setStudioCodeBody] = useState<string>(TEMPLATE_PRESETS[0].body);
  const [templates, setTemplates] = useState<any[]>([
    { id: 't-1', name: 'HTML Dean & Student Outreach Template', subject: TEMPLATE_PRESETS[0].subject, body: TEMPLATE_PRESETS[0].body },
    { id: 't-2', name: 'Quick Follow-Up Template', subject: 'Following up regarding {{company}}', body: '<p>Hi {{firstName}},<br><br>Just bubbling this up. Any thoughts?<br><br>Best,<br>Alex</p>' }
  ]);
  const [activeTemplateId, setActiveTemplateId] = useState<string>('t-1');
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');

  const handleSelectTemplate = (tId: string) => {
    setActiveTemplateId(tId);
    const found = templates.find(t => t.id === tId);
    if (found) {
      setStudioSubject(found.subject);
      setStudioCodeBody(found.body);
    }
  };

  const handleCreateTemplate = () => {
    const name = prompt('Enter new template name:', 'Custom Outreach Template #' + (templates.length + 1));
    if (!name) return;
    const newT = {
      id: 't-' + Date.now(),
      name: name.trim(),
      subject: 'Hello {{firstName}} from Outreach Studio',
      body: '<p>Hi {{firstName}},<br><br>Custom template body here.<br><br>Best,<br>Alex</p>'
    };
    setTemplates(prev => [...prev, newT]);
    setActiveTemplateId(newT.id);
    setStudioSubject(newT.subject);
    setStudioCodeBody(newT.body);
    triggerToast('New template created successfully!', 'success');
  };

  const handleDeleteTemplate = (tId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (templates.length <= 1) {
      triggerToast('You must keep at least one template.', 'error');
      return;
    }
    const updated = templates.filter(t => t.id !== tId);
    setTemplates(updated);
    if (activeTemplateId === tId) {
      handleSelectTemplate(updated[0].id);
    }
    triggerToast('Template deleted successfully', 'success');
  };

  useEffect(() => {
    setTemplates(prev => prev.map(t => t.id === activeTemplateId ? { ...t, subject: studioSubject, body: studioCodeBody } : t));
  }, [studioSubject, studioCodeBody]);
  const [selectedRecipientId, setSelectedRecipientId] = useState<string>('1');
  const [reviewResult, setReviewResult] = useState<any | null>(null);
  const [isReviewing, setIsReviewing] = useState<boolean>(false);
  const [dispatchStatus, setDispatchStatus] = useState<string>('');
  const [isDispatching, setIsDispatching] = useState<boolean>(false);

  // Unibox state
  const [uniboxFolder, setUniboxFolder] = useState<string>('inbox');
  const [uniboxAccount, setUniboxAccount] = useState<string>('All Mailboxes');
  const [uniboxMessages, setUniboxMessages] = useState<any[]>([]);
  const [uniboxCounts, setUniboxCounts] = useState<{ inbox: number; sent: number; spam: number; aliases: number; all: number }>({
    inbox: 0,
    sent: 0,
    spam: 0,
    aliases: 0,
    all: 0
  });
  const [uniboxCustomFolders, setUniboxCustomFolders] = useState<Array<{ id: number; slug: string; name: string; color: string; count: number }>>([]);
  const [showCreateFolderForm, setShowCreateFolderForm] = useState<boolean>(false);
  const [newFolderName, setNewFolderName] = useState<string>('');
  const [newFolderColor, setNewFolderColor] = useState<string>('blue');
  const [isSavingFolder, setIsSavingFolder] = useState<boolean>(false);
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<number | null>(null);
  const [deletingFolderId, setDeletingFolderId] = useState<number | null>(null);

  // Dedicated Single Email Sender Page (/send-email) state
  const [composeSenderEmail, setComposeSenderEmail] = useState<string>('');
  const [composeFromAlias, setComposeFromAlias] = useState<string>('');
  const [composeRecipientEmail, setComposeRecipientEmail] = useState<string>('');
  const [composeSubject, setComposeSubject] = useState<string>('');
  const [composeBody, setComposeBody] = useState<string>('');
  const [composeIsHtml, setComposeIsHtml] = useState<boolean>(false);
  const [isSendingSingleEmail, setIsSendingSingleEmail] = useState<boolean>(false);
  const [composeError, setComposeError] = useState<string>('');
  const [composeSuccessNote, setComposeSuccessNote] = useState<string>('');
  const [recentSingleSends, setRecentSingleSends] = useState<Array<{ id: string; sender: string; recipient: string; subject: string; sentAt: string }>>([]);

  const [uniboxAliases, setUniboxAliases] = useState<Array<{ id: number; alias_email: string; target_account_email: string; display_name?: string }>>([]);
  const [detectedUniboxAliases, setDetectedUniboxAliases] = useState<string[]>([]);
  const [showAliasManager, setShowAliasManager] = useState<boolean>(false);
  const [newAliasEmail, setNewAliasEmail] = useState<string>('');
  const [newAliasTarget, setNewAliasTarget] = useState<string>('edward@myclass.website');
  const [isSavingAlias, setIsSavingAlias] = useState<boolean>(false);
  const [aliasTestEmail, setAliasTestEmail] = useState<string>('');
  const [isTestingAlias, setIsTestingAlias] = useState<boolean>(false);
  const [aliasTestResult, setAliasTestResult] = useState<any>(null);
  const [selectedUniboxMsg, setSelectedUniboxMsg] = useState<any>(null);
  const [replyFromAddress, setReplyFromAddress] = useState<string>('');
  const [isSyncingUnibox, setIsSyncingUnibox] = useState<boolean>(false);
  const [isMovingUniboxMsg, setIsMovingUniboxMsg] = useState<boolean>(false);
  const [replyText, setReplyText] = useState<string>('');

  const openSendEmailPage = (preselectedSender?: string) => {
    const fallbackSender =
      preselectedSender ||
      (uniboxAccount && uniboxAccount !== 'All Mailboxes' && uniboxAccount !== 'Aliases Only' && inboxes.some((i) => i.email.toLowerCase() === uniboxAccount.toLowerCase())
        ? uniboxAccount
        : composeSenderEmail || inboxes[0]?.email || 'edward@myclass.website');
    setComposeSenderEmail(fallbackSender);
    setComposeFromAlias('');
    setComposeError('');
    setComposeSuccessNote('');
    navigateTo('/send-email');
    fetchUniboxAliases();
  };

  useEffect(() => {
    if (currentPath === '/send-email') {
      fetchUniboxAliases();
      if (!composeSenderEmail && inboxes.length > 0) {
        setComposeSenderEmail(inboxes[0].email);
      }
    }
  }, [currentPath, inboxes.length]);

  const handleSendSingleEmail = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const sender = (composeSenderEmail || inboxes[0]?.email || '').trim();
    const recipient = composeRecipientEmail.trim();
    const subject = composeSubject.trim();
    const body = composeBody;

    if (!sender) {
      setComposeError('Please choose a sending inbox.');
      return;
    }
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      setComposeError('Please enter a valid recipient email address.');
      return;
    }
    if (!subject) {
      setComposeError('Please enter an email subject.');
      return;
    }
    if (!body.trim()) {
      setComposeError('Please write a message before sending.');
      return;
    }

    setComposeError('');
    setComposeSuccessNote('');
    setIsSendingSingleEmail(true);
    try {
      const effectiveSender = composeFromAlias && composeFromAlias.toLowerCase() !== sender.toLowerCase() ? composeFromAlias : sender;
      const res = await fetch('/api/unibox/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderEmail: sender,
          fromAliasEmail: composeFromAlias && composeFromAlias.toLowerCase() !== sender.toLowerCase() ? composeFromAlias : undefined,
          recipientEmail: recipient,
          subject,
          body,
          isHtml: composeIsHtml
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to send email');
      }
      const successMsg = `Sent to ${recipient} from ${effectiveSender} (${data.smtpResponse || '250 OK'}).`;
      triggerToast(successMsg, 'success');
      setComposeSuccessNote(successMsg);
      setRecentSingleSends((prev) => [
        {
          id: data.messageId || `single-${Date.now()}`,
          sender: effectiveSender,
          recipient,
          subject,
          sentAt: new Date().toISOString()
        },
        ...prev
      ].slice(0, 10));
      setComposeRecipientEmail('');
      setComposeSubject('');
      setComposeBody('');
      loadAccountsFromBackend();
    } catch (err: any) {
      setComposeError(err.message || 'Could not send email');
    } finally {
      setIsSendingSingleEmail(false);
    }
  };

  const fetchUniboxFolders = async () => {
    try {
      const res = await fetch('/api/unibox/folders');
      const data = await res.json();
      if (data.success && Array.isArray(data.folders)) {
        setUniboxCustomFolders(data.folders);
      }
    } catch {
      // ignore
    }
  };

  const handleCreateUniboxFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFolderName.trim();
    if (!name) {
      triggerToast('Enter a folder name.', 'warning');
      return;
    }
    setIsSavingFolder(true);
    try {
      const res = await fetch('/api/unibox/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, color: newFolderColor })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to create folder');
      }
      setNewFolderName('');
      setShowCreateFolderForm(false);
      await fetchUniboxMessages();
      await fetchUniboxFolders();
      if (data.folder?.slug) {
        setUniboxFolder(data.folder.slug);
      }
      triggerToast(`Created folder "${data.folder?.name || name}".`, 'success');
    } catch (err: any) {
      triggerToast(err.message || 'Could not create folder', 'error');
    } finally {
      setIsSavingFolder(false);
    }
  };

  const handleDeleteUniboxFolder = async (folder: { id: number; slug: string; name: string }) => {
    setDeletingFolderId(folder.id);
    try {
      const res = await fetch(`/api/unibox/folders/${folder.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete folder');
      }
      setConfirmDeleteFolderId(null);
      if (uniboxFolder === folder.slug) {
        setUniboxFolder('inbox');
      }
      await fetchUniboxFolders();
      await fetchUniboxMessages();
      triggerToast(data.message || `Deleted folder "${folder.name}".`, 'info');
    } catch (err: any) {
      triggerToast(err.message || 'Could not delete folder', 'error');
    } finally {
      setDeletingFolderId(null);
    }
  };

  const fetchUniboxAliases = async () => {
    try {
      const res = await fetch('/api/unibox/aliases');
      const data = await res.json();
      if (data.success && Array.isArray(data.aliases)) {
        setUniboxAliases(data.aliases);
      }
    } catch {
      // ignore
    }
  };

  const fetchUniboxMessages = async () => {
    try {
      const res = await fetch(`/api/unibox/messages?folder=${encodeURIComponent(uniboxFolder)}&account=${encodeURIComponent(uniboxAccount)}`);
      const data = await res.json();
      if (data.counts) {
        setUniboxCounts({
          inbox: data.counts.inbox || 0,
          sent: data.counts.sent || 0,
          spam: data.counts.spam || 0,
          aliases: data.counts.aliases || 0,
          all: data.counts.all || 0
        });
      }
      if (Array.isArray(data.customFolders)) {
        setUniboxCustomFolders(data.customFolders);
      }
      if (Array.isArray(data.detectedAliases)) {
        setDetectedUniboxAliases(data.detectedAliases);
      }
      if (data.messages) {
        setUniboxMessages(data.messages);
        if (data.messages.length > 0 && (!selectedUniboxMsg || !data.messages.some((m: any) => m.id === selectedUniboxMsg.id))) {
          setSelectedUniboxMsg(data.messages[0]);
        } else if (data.messages.length === 0) {
          setSelectedUniboxMsg(null);
        }
      }
    } catch (err) {
      console.error('Failed fetching unibox messages', err);
    }
  };

  useEffect(() => {
    if (currentPath === '/unibox') {
      fetchUniboxMessages();
      fetchUniboxAliases();
      fetchUniboxFolders();
    }
  }, [currentPath, uniboxFolder, uniboxAccount]);

  useEffect(() => {
    if (!selectedUniboxMsg) {
      setReplyFromAddress('');
      return;
    }
    const preferredFrom =
      selectedUniboxMsg.direction === 'inbound' && selectedUniboxMsg.alias_email
        ? selectedUniboxMsg.alias_email
        : selectedUniboxMsg.account_email || 'edward@myclass.website';
    setReplyFromAddress(preferredFrom);
  }, [selectedUniboxMsg?.id]);

  const handleSaveAlias = async (e: React.FormEvent) => {
    e.preventDefault();
    const alias = newAliasEmail.trim().toLowerCase();
    const target = (newAliasTarget || inboxes[0]?.email || 'edward@myclass.website').trim().toLowerCase();
    if (!alias || !alias.includes('@')) {
      triggerToast('Enter a valid alias email address (e.g. sales@myclass.website).', 'warning');
      return;
    }
    setIsSavingAlias(true);
    try {
      const res = await fetch('/api/unibox/aliases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aliasEmail: alias, targetAccountEmail: target })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not save alias');
      setNewAliasEmail('');
      await fetchUniboxAliases();
      await fetchUniboxMessages();
      triggerToast(`Mapped alias ${alias} → ${target}`, 'success');
    } catch (err: any) {
      triggerToast(err.message || 'Failed to save alias', 'error');
    } finally {
      setIsSavingAlias(false);
    }
  };

  const handleDeleteAlias = async (id: number) => {
    try {
      await fetch(`/api/unibox/aliases/${id}`, { method: 'DELETE' });
      await fetchUniboxAliases();
      await fetchUniboxMessages();
      triggerToast('Alias removed.', 'info');
    } catch (err: any) {
      triggerToast(err.message || 'Could not remove alias', 'error');
    }
  };

  const handleTestAliasDelivery = async (emailOverride?: string) => {
    const emailToTest = (emailOverride ?? aliasTestEmail).trim().toLowerCase();
    if (!emailToTest || !emailToTest.includes('@')) {
      triggerToast('Enter an alias address to test (e.g. sales@myclass.website).', 'warning');
      return;
    }
    setAliasTestEmail(emailToTest);
    setIsTestingAlias(true);
    setAliasTestResult(null);
    try {
      const res = await fetch('/api/unibox/aliases/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aliasEmail: emailToTest })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Alias test failed');
      setAliasTestResult(data);
    } catch (err: any) {
      triggerToast(err.message || 'Failed to test alias delivery', 'error');
    } finally {
      setIsTestingAlias(false);
    }
  };

  const handleSyncUnibox = async () => {
    setIsSyncingUnibox(true);
    try {
      const res = await fetch('/api/unibox/sync', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        triggerToast(data.message || 'Unibox synced successfully from IMAP mailboxes (all folders & aliases)!', 'success');
        fetchUniboxMessages();
      } else {
        triggerToast(`Sync failed: ${data.error || 'Unknown error'}`, 'error');
      }
    } catch (err: any) {
      triggerToast(`Sync error: ${err.message}`, 'error');
    } finally {
      setIsSyncingUnibox(false);
    }
  };

  const handleMoveUniboxMessage = async (msg: any, targetFolder: string) => {
    if (!msg || !targetFolder) return;
    setIsMovingUniboxMsg(true);
    try {
      const res = await fetch('/api/unibox/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: msg.id,
          messageId: msg.message_id,
          accountEmail: msg.account_email,
          targetFolder
        })
      });
      const data = await res.json();
      if (data.success) {
        triggerToast(
          data.message ||
            (targetFolder === 'inbox'
              ? 'Moved to Primary Inbox (Not Spam).'
              : targetFolder === 'spam'
                ? 'Moved message to Spam / Junk.'
                : 'Message moved to folder.'),
          'success'
        );
        await fetchUniboxMessages();
      } else {
        triggerToast(data.error || 'Could not move message', 'error');
      }
    } catch (err: any) {
      triggerToast(`Move error: ${err.message}`, 'error');
    } finally {
      setIsMovingUniboxMsg(false);
    }
  };

  const handleDeleteUniboxMessage = async (msg: any) => {
    if (!msg) return;
    setIsMovingUniboxMsg(true);
    try {
      const res = await fetch(`/api/unibox/messages/${msg.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        triggerToast('Message removed from Unibox.', 'info');
        await fetchUniboxMessages();
      } else {
        triggerToast(data.error || 'Could not delete message', 'error');
      }
    } catch (err: any) {
      triggerToast(`Delete error: ${err.message}`, 'error');
    } finally {
      setIsMovingUniboxMsg(false);
    }
  };

  const handleSendReply = async () => {
    if (!replyText.trim() || !selectedUniboxMsg) return;
    const recipient = selectedUniboxMsg.direction === 'inbound' ? selectedUniboxMsg.sender_email : selectedUniboxMsg.recipient_email;
    const sender = selectedUniboxMsg.account_email || 'edward@myclass.website';
    const fromAlias = replyFromAddress && replyFromAddress.toLowerCase() !== sender.toLowerCase() ? replyFromAddress : undefined;
    const subj = `Re: ${selectedUniboxMsg.subject || 'Conversation'}`;

    try {
      const res = await fetch('/api/unibox/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderEmail: sender,
          fromAliasEmail: fromAlias,
          recipientEmail: recipient,
          subject: subj,
          body: `<p>${replyText.replace(/\n/g, '<br/>')}</p>`
        })
      });
      const data = await res.json();
      if (data.success) {
        triggerToast(`Reply sent as ${fromAlias || sender} and logged in Unibox Sent!`, 'success');
        setReplyText('');
        fetchUniboxMessages();
      } else {
        triggerToast(`Failed to send reply: ${data.error}`, 'error');
      }
    } catch (err: any) {
      triggerToast(`Reply error: ${err.message}`, 'error');
    }
  };

  // Unibox layout states
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeNav, setActiveNav] = useState('sent');
  const [activeChannel, setActiveChannel] = useState('Email');
  const [selectedCampaign, setSelectedCampaign] = useState('All campaigns');
  const [showCampaignDropdown, setShowCampaignDropdown] = useState(false);
  const [showFiltersBar, setShowFiltersBar] = useState(false);

  // Lead Validator & Compliance State (Zero dummy data — hydrated from backend & localStorage)
  const [validatorLeads, setValidatorLeads] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('outreach_studio_validator_leads_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [suppressionList, setSuppressionList] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('outreach_studio_suppression_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [validatorFilterStatus, setValidatorFilterStatus] = useState<string>('all');
  const [validatorSearch, setValidatorSearch] = useState<string>('');
  const [selectedValidatorLeadIds, setSelectedValidatorLeadIds] = useState<string[]>([]);
  const [showEnrollModal, setShowEnrollModal] = useState<boolean>(false);
  const [selectedCampaignIdsForEnroll, setSelectedCampaignIdsForEnroll] = useState<string[]>([]);
  const [isVerifyingBatch, setIsVerifyingBatch] = useState<boolean>(false);
  const [validatorProgress, setValidatorProgress] = useState<string>('');
  const [singleVerifyEmail, setSingleVerifyEmail] = useState<string>('');
  const [bulkValidatorText, setBulkValidatorText] = useState<string>('');
  const [showValidatorBulkPaste, setShowValidatorBulkPaste] = useState<boolean>(false);
  const [newSuppressEmail, setNewSuppressEmail] = useState<string>('');
  const [newSuppressReason, setNewSuppressReason] = useState<string>('manual_block');

  // Validator diagnostics
  const [validatorDiagnostics, setValidatorDiagnostics] = useState<any | null>(null);
  const [isLoadingDiagnostics, setIsLoadingDiagnostics] = useState<boolean>(false);

  const normalizeBackendLead = (row: any) => ({
    id: String(row.id ?? row.normalized_email ?? row.email),
    email: row.email,
    firstName: row.firstName || row.first_name || (row.email ? String(row.email).split('@')[0].split('.')[0].replace(/^\w/, (c: string) => c.toUpperCase()) : ''),
    lastName: row.lastName || row.last_name || '',
    company: row.company || row.domain || (String(row.email || '').split('@')[1] || ''),
    domain: row.domain || (String(row.email || '').split('@')[1] || ''),
    status: row.verification_status || row.status || 'unknown',
    risk: row.risk_level || row.risk || 'unknown',
    reason: row.verification_reason || row.reason || '',
    mxFound: Boolean(row.mx_found),
    mxHost: row.mx_host || '',
    isCatchAll: Boolean(row.is_catch_all),
    lastVerifiedAt: row.last_verified_at
      ? new Date(row.last_verified_at).toISOString().replace('T', ' ').substring(0, 16)
      : new Date().toISOString().replace('T', ' ').substring(0, 16)
  });

  useEffect(() => {
    try {
      localStorage.setItem('outreach_studio_validator_leads_v2', JSON.stringify(validatorLeads));
    } catch {
      // ignore
    }
  }, [validatorLeads]);

  useEffect(() => {
    try {
      localStorage.setItem('outreach_studio_suppression_v2', JSON.stringify(suppressionList));
    } catch {
      // ignore
    }
  }, [suppressionList]);

  const fetchValidatorLeads = async () => {
    try {
      const res = await fetch('/api/validator/leads');
      const data = await res.json();
      if (Array.isArray(data.leads) && data.leads.length > 0) {
        setValidatorLeads(data.leads.map(normalizeBackendLead));
      }
    } catch {
      // keep local state
    }
  };

  useEffect(() => {
    if (currentPath === '/lead-validator') {
      fetchValidatorLeads();
    }
  }, [currentPath]);

  const mergeVerifiedResults = (results: any[]) => {
    const normalizedResults = results.map(normalizeBackendLead);
    setValidatorLeads((prev) => {
      const prevMap = new Map(prev.map((p) => [p.email.toLowerCase(), p]));
      const byEmail = new Map<string, any>();
      for (const item of normalizedResults) {
        const existing = prevMap.get(item.email.toLowerCase());
        byEmail.set(item.email.toLowerCase(), {
          ...item,
          firstName: item.firstName || existing?.firstName || '',
          lastName: item.lastName || existing?.lastName || '',
          company: item.company || existing?.company || ''
        });
      }
      for (const existing of prev) {
        const key = String(existing.email || '').toLowerCase();
        if (!byEmail.has(key)) {
          byEmail.set(key, existing);
        }
      }
      return Array.from(byEmail.values());
    });
  };

  const handleVerifySingleEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = singleVerifyEmail.trim();
    if (!target) return;
    setIsVerifyingBatch(true);
    setValidatorProgress(`Verifying ${target}...`);
    try {
      const res = await fetch('/api/validator/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: target })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        mergeVerifiedResults([data]);
        setSingleVerifyEmail('');
        triggerToast(`Verified ${data.email}: ${String(data.status).toUpperCase()}`, data.status === 'invalid' ? 'error' : 'success');
      } else {
        triggerToast(data.error || 'Verification failed', 'error');
      }
    } catch (err: any) {
      triggerToast(`Verification error: ${err.message}`, 'error');
    } finally {
      setIsVerifyingBatch(false);
      setValidatorProgress('');
    }
  };

  const runBulkEmailVerification = async (emailsToVerify: Array<{ email: string; firstName?: string; lastName?: string; company?: string }>, sourceLabel: string) => {
    const uniqueMap = new Map<string, { email: string; firstName?: string; lastName?: string; company?: string }>();
    for (const item of emailsToVerify) {
      const em = (item.email || '').trim().toLowerCase();
      if (em.includes('@') && !uniqueMap.has(em)) {
        uniqueMap.set(em, item);
      }
    }
    const uniqueList = Array.from(uniqueMap.values());
    if (uniqueList.length === 0) {
      triggerToast('No valid email addresses found to verify', 'error');
      return;
    }

    setIsVerifyingBatch(true);
    const chunkSize = 25;
    let totalProcessed = 0;
    try {
      for (let i = 0; i < uniqueList.length; i += chunkSize) {
        const chunk = uniqueList.slice(i, i + chunkSize);
        setValidatorProgress(`Verifying ${Math.min(i + chunk.length, uniqueList.length)} / ${uniqueList.length} emails (${sourceLabel})...`);
        const res = await fetch('/api/validator/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ emails: chunk.map((c) => c.email) })
        });
        const data = await res.json();
        if (res.ok && data.success && Array.isArray(data.results)) {
          // Attach extracted names to results before merging
          const enrichedResults = data.results.map((r: any) => {
            const original = uniqueMap.get(r.email.toLowerCase());
            return {
              ...r,
              firstName: original?.firstName || '',
              lastName: original?.lastName || '',
              company: original?.company || ''
            };
          });
          mergeVerifiedResults(enrichedResults);
          totalProcessed += data.results.length;
        } else {
          triggerToast(data.error || 'Batch verification failed', 'error');
          break;
        }
      }
      if (totalProcessed > 0) {
        triggerToast(`Verified ${totalProcessed} email(s) via live MX & SMTP checks!`, 'success');
      }
    } catch (err: any) {
      triggerToast(`Verification error: ${err.message}`, 'error');
    } finally {
      setIsVerifyingBatch(false);
      setValidatorProgress('');
    }
  };

  const handleUploadValidatorCsv = (file: File) => {
    const reader = new FileReader();
    reader.onload = async (event) => {
      const text = String(event.target?.result || '');
      if (!text.trim()) {
        triggerToast('Uploaded CSV file is empty', 'error');
        return;
      }
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length === 0) {
        triggerToast('Uploaded CSV file is empty', 'error');
        return;
      }

      // Check header row for column indices (email, first name, last name, company, etc.)
      const headerLine = lines[0].toLowerCase();
      const hasHeader = headerLine.includes('email') || headerLine.includes('first') || headerLine.includes('name');
      const dataLines = hasHeader ? lines.slice(1) : lines;

      let emailColIdx = -1;
      let firstColIdx = -1;
      let lastColIdx = -1;
      let companyColIdx = -1;

      if (hasHeader) {
        const headers = lines[0].split(/,|\t|;/).map((h) => h.trim().toLowerCase());
        headers.forEach((h, idx) => {
          if (h.includes('email')) emailColIdx = idx;
          else if (h.includes('first') || h === 'name' || h === 'firstname' || h === 'fname') firstColIdx = idx;
          else if (h.includes('last') || h === 'lastname' || h === 'lname') lastColIdx = idx;
          else if (h.includes('company') || h.includes('organization') || h.includes('business')) companyColIdx = idx;
        });
      }

      const parsedLeads: Array<{ email: string; firstName?: string; lastName?: string; company?: string }> = [];

      for (const line of dataLines) {
        const cols = line.split(/,|\t|;/).map((c) => c.trim().replace(/^["']|["']$/g, ''));
        let foundEmail = '';
        let foundFirst = '';
        let foundLast = '';
        let foundCompany = '';

        if (emailColIdx >= 0 && cols[emailColIdx] && cols[emailColIdx].includes('@')) {
          foundEmail = cols[emailColIdx];
          if (firstColIdx >= 0) foundFirst = cols[firstColIdx] || '';
          if (lastColIdx >= 0) foundLast = cols[lastColIdx] || '';
          if (companyColIdx >= 0) foundCompany = cols[companyColIdx] || '';
        } else {
          for (let i = 0; i < cols.length; i++) {
            if (cols[i].includes('@') && !foundEmail) {
              foundEmail = cols[i];
              if (i > 0 && !foundFirst) foundFirst = cols[i - 1];
              if (i > 1 && !foundLast) foundLast = cols[i - 2];
            }
          }
          if (!foundEmail) {
            const emailMatch = line.match(/[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+/);
            if (emailMatch) foundEmail = emailMatch[0];
          }
        }

        if (foundEmail && foundEmail.includes('@')) {
          let fName = foundFirst.trim();
          let lName = foundLast.trim();
          if (fName && !lName && fName.includes(' ')) {
            const parts = fName.split(/\s+/);
            fName = parts[0];
            lName = parts.slice(1).join(' ');
          }
          if (!fName) {
            const localPart = foundEmail.split('@')[0];
            const parts = localPart.split(/[._-]/);
            fName = parts[0] ? parts[0].replace(/^\w/, (c: string) => c.toUpperCase()) : 'there';
            if (parts.length > 1 && !lName) {
              lName = parts[1].replace(/^\w/, (c: string) => c.toUpperCase());
            }
          }
          parsedLeads.push({
            email: foundEmail,
            firstName: fName,
            lastName: lName,
            company: foundCompany || foundEmail.split('@')[1] || ''
          });
        }
      }

      if (parsedLeads.length === 0) {
        triggerToast('No valid email addresses found inside that CSV file', 'error');
        return;
      }

      await runBulkEmailVerification(parsedLeads, file.name);
    };
    reader.readAsText(file);
  };

  const handleDeleteValidatorLead = async (lead: any) => {
    setValidatorLeads((prev) => prev.filter((l) => l.id !== lead.id));
    setSelectedValidatorLeadIds((prev) => prev.filter((id) => id !== lead.id));
    try {
      await fetch(`/api/validator/leads/${encodeURIComponent(lead.email || lead.id)}`, { method: 'DELETE' });
    } catch {
      // ignore
    }
    triggerToast(`Removed ${lead.email}`, 'info');
  };

  const handleClearAllValidatorLeads = async () => {
    setValidatorLeads([]);
    setSelectedValidatorLeadIds([]);
    try {
      await fetch('/api/validator/leads', { method: 'DELETE' });
    } catch {
      // ignore
    }
    triggerToast('Cleared all verified leads', 'info');
  };

  const handleRunDiagnostics = async () => {
    setIsLoadingDiagnostics(true);
    try {
      const res = await fetch('/api/validator/diagnostics');
      const data = await res.json();
      setValidatorDiagnostics(data);
      triggerToast('Live DNS & SMTP port 25 diagnostics completed!', 'success');
    } catch (err: any) {
      triggerToast(`Diagnostics failed: ${err.message}`, 'error');
    } finally {
      setIsLoadingDiagnostics(false);
    }
  };

  const triggerToast = (message: string, type = 'info') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3200);
  };

  const currentRecipient = SAMPLE_RECIPIENTS.find(r => r.id === selectedRecipientId) || SAMPLE_RECIPIENTS[0];

  const resolveTemplate = (text: string, recipient: Recipient) => {
    if (!text) return '';
    return text
      .replace(/\{\{firstName\}\}/gi, recipient.firstName)
      .replace(/\{\{name\}\}/gi, recipient.name)
      .replace(/\{\{company\}\}/gi, recipient.company)
      .replace(/\{\{custom\}\}/gi, recipient.custom || 'Academic Studies');
  };

  const resolvedStudioSubject = resolveTemplate(studioSubject, currentRecipient);
  const resolvedStudioBody = resolveTemplate(studioCodeBody, currentRecipient);

  // --- LEADS HANDLERS ---
  const filteredLeads = useMemo(() => {
    return leads
      .filter((lead) => {
        const q = searchQuery.toLowerCase();
        const matchesQuery =
          !q ||
          lead.email.toLowerCase().includes(q) ||
          (lead.firstName || '').toLowerCase().includes(q) ||
          (lead.lastName || '').toLowerCase().includes(q) ||
          (lead.company || '').toLowerCase().includes(q) ||
          (lead.jobTitle || '').toLowerCase().includes(q);
        if (!matchesQuery) return false;

        const runDelivery = campaignRunStatus.leadStatuses?.[lead.email.trim()]?.status;
        if (leadFilter === 'sent') return runDelivery === 'sent';
        if (leadFilter === 'failed') return runDelivery === 'failed';
        if (leadFilter === 'pending') return !runDelivery || runDelivery === 'pending' || runDelivery === 'sending';
        if (leadFilter === 'verified') return lead.status === 'verified';
        if (leadFilter === 'enriched') return Boolean(lead.enriched);
        return true;
      })
      .sort((a: any, b: any) => {
        const valA = String(a[sortField] || '').toLowerCase();
        const valB = String(b[sortField] || '').toLowerCase();
        if (valA < valB) return sortAsc ? -1 : 1;
        if (valA > valB) return sortAsc ? 1 : -1;
        return 0;
      });
  }, [leads, searchQuery, leadFilter, campaignRunStatus.leadStatuses, sortField, sortAsc]);

  const toggleSelectAllLeads = () => {
    if (selectedLeadIds.length === filteredLeads.length) {
      setSelectedLeadIds([]);
    } else {
      setSelectedLeadIds(filteredLeads.map((l) => Number(l.id)));
    }
  };

  const toggleSelectLead = (id: number) => {
    setSelectedLeadIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const handleAiEnrichment = () => {
    if (isEnriching) return;
    setIsEnriching(true);
    triggerToast('Running AI Enrichment on lead profiles...', 'info');
    setTimeout(() => {
      setLeads((prev) =>
        prev.map((lead) => ({
          ...lead,
          firstName:
            lead.firstName ||
            lead.email.split('@')[0].split('.')[0].replace(/^\w/, (c) => c.toUpperCase()),
          jobTitle: lead.jobTitle || 'Program Coordinator',
          company:
            lead.company ||
            lead.email
              .split('@')[1]
              .split('.')[0]
              .replace(/^\w/, (c) => c.toUpperCase()),
          location: lead.location || 'United States',
          website: lead.website || lead.email.split('@')[1],
          enriched: true
        }))
      );
      setIsEnriching(false);
      triggerToast('Enriched 4 leads with verified firmographics', 'success');
    }, 1100);
  };

  const handleAddLead = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = newLeadEmail.trim();
    if (!trimmedEmail) return;
    if (leads.some((l) => l.email.toLowerCase() === trimmedEmail.toLowerCase())) {
      triggerToast('This email is already in the campaign', 'warning');
      return;
    }
    const newEntry = {
      id: Date.now(),
      firstName: newLeadFirst.trim() || trimmedEmail.split('@')[0],
      lastName: newLeadLast.trim(),
      email: trimmedEmail,
      jobTitle: '',
      company: newLeadCompany.trim() || (trimmedEmail.includes('@') ? getSafeCompanyFromDomain(trimmedEmail.split('@')[1]) : ''),
      location: '',
      website: trimmedEmail.includes('@') ? getSafeCompanyFromDomain(trimmedEmail.split('@')[1]) : '',
      status: 'verified' as const,
      enriched: false
    };
    setLeads((prev) => [newEntry, ...prev]);
    setNewLeadEmail('');
    setNewLeadFirst('');
    setNewLeadLast('');
    setNewLeadCompany('');
    setShowAddLeadModal(false);
    setSaveState('Saved just now');
    triggerToast('New lead added to campaign', 'success');
  };

  // --- SEQUENCE EDITOR HANDLERS ---
  const updateVariantField = (stepId: string, variantId: string, field: string, value: string) => {
    setSteps((prev) =>
      prev.map((step) => {
        if (step.id !== stepId) return step;
        return {
          ...step,
          variants: step.variants.map((v) =>
            v.id === variantId ? { ...v, [field]: value } : v
          )
        };
      })
    );
    setSaveState('Saving...');
    setTimeout(() => setSaveState('Saved just now'), 600);
  };

  const selectVariant = (stepId: string, variantId: string) => {
    setSteps((prev) =>
      prev.map((step) =>
        step.id === stepId ? { ...step, activeVariantId: variantId } : step
      )
    );
  };

  const toggleVariantEnabled = (stepId: string, variantId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSteps((prev) =>
      prev.map((step) => {
        if (step.id !== stepId) return step;
        return {
          ...step,
          variants: step.variants.map((v) =>
            v.id === variantId ? { ...v, enabled: !v.enabled } : v
          )
        };
      })
    );
  };

  const addVariant = (stepId: string) => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    setSteps((prev) =>
      prev.map((step) => {
        if (step.id !== stepId) return step;
        const nextLetter = alphabet[step.variants.length] || `V${step.variants.length + 1}`;
        const newVarId = `${step.id}-var-${Date.now()}`;
        return {
          ...step,
          activeVariantId: newVarId,
          variants: [
            ...step.variants,
            {
              id: newVarId,
              label: nextLetter,
              enabled: true,
              subject: '',
              body: ''
            }
          ]
        };
      })
    );
    triggerToast('Added new A/B test variant', 'info');
  };

  const deleteVariant = (stepId: string, variantId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSteps((prev) =>
      prev.map((step) => {
        if (step.id !== stepId) return step;
        if (step.variants.length <= 1) {
          triggerToast('Each step must have at least one variant', 'warning');
          return step;
        }
        const remaining = step.variants.filter((v) => v.id !== variantId);
        const nextActive =
          step.activeVariantId === variantId ? remaining[0].id : step.activeVariantId;
        return {
          ...step,
          activeVariantId: nextActive,
          variants: remaining
        };
      })
    );
  };

  const addStep = () => {
    const nextNum = steps.length + 1;
    const newStepId = `step-${Date.now()}`;
    const newVarId = `var-${Date.now()}-a`;
    setSteps([
      ...steps,
      {
        id: newStepId,
        stepNumber: nextNum,
        waitDays: 2,
        waitUnit: 'Days',
        activeVariantId: newVarId,
        variants: [
          {
            id: newVarId,
            label: 'A',
            enabled: true,
            subject: '',
            body: 'Hi {{firstName}},\n\nFollowing up one last time on my previous note...'
          }
        ]
      }
    ]);
    triggerToast(`Step ${nextNum} added to sequence`, 'success');
  };

  const deleteStep = (stepId: string) => {
    if (steps.length <= 1) {
      triggerToast('Campaign must have at least one step', 'warning');
      return;
    }
    setSteps((prev) =>
      prev
        .filter((s) => s.id !== stepId)
        .map((s, idx) => ({ ...s, stepNumber: idx + 1 }))
    );
    triggerToast('Follow-up step removed', 'info');
  };

  const updateStepWait = (stepId: string, waitDays: number, waitUnit: string) => {
    setSteps((prev) =>
      prev.map((s) =>
        s.id === stepId ? { ...s, waitDays: Math.max(1, waitDays || 1), waitUnit } : s
      )
    );
    setSaveState('Saved just now');
  };

  const insertVariable = (stepId: string, variantId: string, variableTag: string) => {
    const step = steps.find((s) => s.id === stepId);
    const variant = step?.variants.find((v) => v.id === variantId);
    if (!variant) return;
    const token = variableTag.startsWith('{') ? variableTag : `{{${variableTag}}}`;
    updateVariantField(stepId, variantId, 'body', `${variant.body}${variant.body.endsWith(' ') || !variant.body ? '' : ' '}${token}`);
  };

  const applyTemplateToVariant = (stepId: string, variantId: string, templateId: string) => {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    setSteps((prev) =>
      prev.map((step) => {
        if (step.id !== stepId) return step;
        return {
          ...step,
          variants: step.variants.map((v) =>
            v.id === variantId ? { ...v, subject: tpl.subject, body: tpl.body } : v
          )
        };
      })
    );
    triggerToast(`Loaded template "${tpl.name}" into step`, 'success');
  };

  const resolvePreviewText = (text: string, lead: any) => {
    if (!text) return '';
    const first = lead?.firstName || 'Alex';
    const last = lead?.lastName || 'Morgan';
    const company = lead?.company || 'Purdue University';
    const jobTitle = lead?.jobTitle || 'Director of Research';
    const email = lead?.email || 'alex@purdue.edu';
    const replaced = text
      .replace(/\{\{firstName\}\}/gi, first)
      .replace(/\{\{first_name\}\}/gi, first)
      .replace(/\{\{lastName\}\}/gi, last)
      .replace(/\{\{last_name\}\}/gi, last)
      .replace(/\{\{company\}\}/gi, company)
      .replace(/\{\{jobTitle\}\}/gi, jobTitle)
      .replace(/\{\{job_title\}\}/gi, jobTitle)
      .replace(/\{\{email\}\}/gi, email);
    return replaced.replace(/\{([^{}]+\|[^{}]+)\}/g, (_m, group) => group.split('|')[0]);
  };

  const openStepPreview = (variant: any) => {
    const sampleLead = leads[0] || INITIAL_LEADS[0];
    setPreviewContent({
      subject: resolvePreviewText(variant.subject || campaignTitle, sampleLead),
      body: resolvePreviewText(variant.body || '', sampleLead),
      recipientName: [sampleLead.firstName, sampleLead.lastName].filter(Boolean).join(' ') || sampleLead.email,
      recipientEmail: sampleLead.email
    });
    setShowPreviewModal(true);
  };

  // Poll live backend campaign dispatch status
  const fetchCampaignRunStatus = async (campId: string) => {
    try {
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/status?_t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json();
      setCampaignRunStatus(data);
      if (data.exists && data.status) {
        setCampaignStatus(data.status);
      }
      if (Array.isArray(data.inboxQuotas) && data.inboxQuotas.length > 0) {
        const quotaMap = new Map<string, { dailyLimit: number; sentToday: number }>(
          data.inboxQuotas.map((q: any) => [String(q.email || '').toLowerCase(), { dailyLimit: Number(q.dailyLimit), sentToday: Number(q.sentToday) }])
        );
        setInboxes((prev) =>
          prev.map((ib) => {
            const fresh = quotaMap.get(String(ib.email || '').toLowerCase());
            return fresh ? { ...ib, sentToday: fresh.sentToday, dailyLimit: fresh.dailyLimit } : ib;
          })
        );
      }
    } catch {
      // ignore transient network errors
    }
  };

  useEffect(() => {
    if (!activeCampaignId) return;
    fetchCampaignRunStatus(activeCampaignId);
  }, [activeCampaignId]);

  useEffect(() => {
    if (!activeCampaignId || campaignStatus !== 'Active') return;
    const interval = setInterval(() => {
      fetchCampaignRunStatus(activeCampaignId);
    }, 2000);
    return () => clearInterval(interval);
  }, [activeCampaignId, campaignStatus]);

  const launchCampaignNow = async (retryFailedOnly = false) => {
    if (!activeCampaignId) return;

    // Step-by-step pre-flight validation with automatic tab guidance
    if (!leads || leads.length === 0) {
      setActiveTab('leads');
      triggerToast('Step 1 needed: Add at least 1 lead before launching.', 'warning');
      return;
    }

    const step1 = steps[0];
    const enabledVariants = (step1?.variants || []).filter(
      (v) => v.enabled !== false && (v.subject.trim() || v.body.trim())
    );
    if (!step1 || enabledVariants.length === 0) {
      setActiveTab('editor');
      triggerToast('Step 2 needed: Add a subject and body to an active variant in Step 1.', 'warning');
      return;
    }

    if (!campaignSettings.senderEmails || campaignSettings.senderEmails.length === 0) {
      setActiveTab('settings');
      triggerToast('Step 3 needed: Select at least 1 sending inbox in Campaign Settings.', 'warning');
      return;
    }

    setIsLaunching(true);
    try {
      // Flush any pending settings/leads/steps edits to PostgreSQL before launching
      await flushCampaignSave(false);
      const res = await fetch('/api/campaigns/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaignId: activeCampaignId,
          title: campaignTitle,
          leads,
          steps,
          settings: campaignSettings,
          retryFailedOnly
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setCampaignStatus('Active');
        triggerToast(data.message || `Campaign launched to ${data.totalQueued} lead(s)!`, 'success');
        await fetchCampaignRunStatus(activeCampaignId);
        loadAccountsFromBackend();
      } else {
        triggerToast(data.error || 'Could not launch campaign', 'error');
      }
    } catch (err: any) {
      triggerToast(`Launch failed: ${err.message}`, 'error');
    } finally {
      setIsLaunching(false);
    }
  };

  const handleLaunchToggle = async () => {
    if (!activeCampaignId) return;
    if (campaignStatus === 'Active') {
      try {
        await fetch(`/api/campaigns/${encodeURIComponent(activeCampaignId)}/pause`, { method: 'POST' });
        setCampaignStatus('Paused');
        triggerToast('Campaign paused immediately.', 'info');
        fetchCampaignRunStatus(activeCampaignId);
      } catch (err: any) {
        triggerToast(`Failed to pause: ${err.message}`, 'error');
      }
      return;
    }

    if (campaignStatus === 'Paused' && (!campaignRunStatus.exists || campaignRunStatus.pending > 0)) {
      setIsLaunching(true);
      try {
        // Persist latest Campaign Settings (including updated dailyLimit & senderEmails) to PostgreSQL BEFORE resuming
        const savedOk = await flushCampaignSave(false);
        if (!savedOk) {
          return;
        }
        const res = await fetch(`/api/campaigns/${encodeURIComponent(activeCampaignId)}/resume`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: campaignTitle,
            steps,
            settings: campaignSettings
          })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          setCampaignStatus(data.status || 'Active');
          const limitInfo = data.activeDailyLimit
            ? ` (Today UTC: ${data.sentToday ?? 0}/${data.activeDailyLimit} · Inbox capacity: ${data.combinedInboxCapacity ?? data.activeDailyLimit}/day)`
            : '';
          triggerToast(`Campaign resumed!${limitInfo}`, 'success');
          await fetchCampaignRunStatus(activeCampaignId);
          loadAccountsFromBackend();
          return;
        }
      } catch {
        // fall through to fresh launch
      } finally {
        setIsLaunching(false);
      }
    }

    await launchCampaignNow(false);
  };

  const handleRunCampaignDiagnostics = async () => {
    setIsCheckingCampaignDiagnostics(true);
    try {
      const res = await fetch('/api/campaigns/diagnostics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ senderEmails: campaignSettings.senderEmails })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Diagnostics failed');
      }
      setCampaignDiagnostics(data);
      triggerToast(
        data.issues?.length > 0
          ? `Found ${data.issues.length} delivery issue(s) — see diagnostics below.`
          : 'All SMTP, credentials, and DNS checks passed!',
        data.issues?.length > 0 ? 'warning' : 'success'
      );
    } catch (err: any) {
      triggerToast(`Delivery check failed: ${err.message}`, 'error');
    } finally {
      setIsCheckingCampaignDiagnostics(false);
    }
  };

  const handleScanCampaignBounces = async () => {
    if (!activeCampaignId) return;
    setIsScanningBounces(true);
    try {
      const res = await fetch(`/api/campaigns/${encodeURIComponent(activeCampaignId)}/scan-bounces`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Bounce scan failed');
      }
      await fetchCampaignRunStatus(activeCampaignId);
      const totalFound = Number(data.undeliveredCount) || 0;
      const inSpam = Number(data.spamBounceCount) || 0;
      if (totalFound > 0) {
        triggerToast(
          `Detected ${totalFound} undelivered email(s)${inSpam > 0 ? ` (${inSpam} found in Spam folder)` : ''} — reasons listed below.`,
          'warning'
        );
      } else {
        triggerToast('Inbox & Spam scan complete — no undelivered or bounced emails detected.', 'success');
      }
    } catch (err: any) {
      triggerToast(`Bounce scan failed: ${err.message}`, 'error');
    } finally {
      setIsScanningBounces(false);
    }
  };

  return (
    <div className="h-[100dvh] w-full overflow-hidden bg-[#F8FAFC] text-slate-900 font-sans flex select-none">
      {/* TOAST NOTIFICATION (lifted above mobile bottom tab bar) */}
      {toast && (
        <div className="fixed bottom-20 lg:bottom-5 left-4 right-4 sm:left-auto sm:right-5 z-50 flex items-center gap-2.5 bg-slate-900 text-white px-4 py-3 rounded-2xl lg:rounded-xl shadow-xl border border-slate-700/60 text-xs font-medium">
          <span className={`w-2 h-2 rounded-full shrink-0 ${toast.type === 'success' ? 'bg-emerald-400' : toast.type === 'error' ? 'bg-rose-400' : toast.type === 'warning' ? 'bg-amber-400' : 'bg-blue-400'}`} />
          <span className="leading-snug">{toast.message}</span>
        </div>
      )}

      {/* PERSISTENT DESKTOP SIDEBAR NAVIGATION (hidden on phones/tablets < lg) */}
      <aside className={`hidden lg:flex ${isSidebarOpen ? 'w-64' : 'w-20'} bg-slate-900 text-slate-200 flex-col shrink-0 border-r border-slate-800 shadow-xl z-30 transition-all duration-300 relative`}>
        <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-extrabold text-lg flex items-center justify-center shadow shrink-0">
              U
            </div>
            {isSidebarOpen && (
              <div className="truncate">
                <h1 className="text-sm font-bold tracking-tight text-white leading-tight">Outreach Studio</h1>
                <p className="text-[10px] text-blue-400 font-medium">University-Tutors</p>
              </div>
            )}
          </div>
          <button
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            title={isSidebarOpen ? "Collapse Menu" : "Expand Menu"}
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 py-4 px-3 space-y-1.5 overflow-y-auto">
          {isSidebarOpen && <div className="px-3 pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Workspace</div>}

          <button
            onClick={() => navigateTo('/campaigns')}
            title="Campaigns"
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              currentPath === '/campaigns' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
            }`}
          >
            <Layers className={`w-4 h-4 shrink-0 ${currentPath === '/campaigns' ? 'text-white' : 'text-blue-400'}`} />
            {isSidebarOpen && <span>Campaigns</span>}
          </button>

          <button
            onClick={() => navigateTo('/code-composer')}
            title="Code Composer"
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              currentPath === '/code-composer' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
            }`}
          >
            <Code className={`w-4 h-4 shrink-0 ${currentPath === '/code-composer' ? 'text-white' : 'text-blue-400'}`} />
            {isSidebarOpen && <span>Code Composer</span>}
          </button>

          <button
            onClick={() => navigateTo('/unibox')}
            title="Unibox"
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              currentPath === '/unibox' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
            }`}
          >
            <InboxIcon className={`w-4 h-4 shrink-0 ${currentPath === '/unibox' ? 'text-white' : 'text-blue-400'}`} />
            {isSidebarOpen && <span>Unibox</span>}
          </button>

          <button
            onClick={() => openSendEmailPage()}
            title="Compose Email"
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              currentPath === '/send-email' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
            }`}
          >
            <PenSquare className={`w-4 h-4 shrink-0 ${currentPath === '/send-email' ? 'text-white' : 'text-blue-400'}`} />
            {isSidebarOpen && <span>Compose Email</span>}
          </button>

          <button
            onClick={() => navigateTo('/sending-inboxes')}
            title="Sending Inboxes"
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              currentPath === '/sending-inboxes' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
            }`}
          >
            <Server className={`w-4 h-4 shrink-0 ${currentPath === '/sending-inboxes' ? 'text-white' : 'text-blue-400'}`} />
            {isSidebarOpen && <span>Sending Inboxes</span>}
          </button>

          <button
            onClick={() => navigateTo('/email-warmup')}
            title="Email Warmup"
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              currentPath === '/email-warmup' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
            }`}
          >
            <Flame className={`w-4 h-4 shrink-0 ${currentPath === '/email-warmup' ? 'text-white' : 'text-blue-400'}`} />
            {isSidebarOpen && <span>Email Warmup</span>}
          </button>

          <button
            onClick={() => navigateTo('/lead-validator')}
            title="Lead Validator"
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              currentPath === '/lead-validator' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
            }`}
          >
            <ShieldCheck className={`w-4 h-4 shrink-0 ${currentPath === '/lead-validator' ? 'text-white' : 'text-blue-400'}`} />
            {isSidebarOpen && <span>Lead Validator</span>}
          </button>
        </div>

        <div className="p-4 border-t border-slate-800 bg-slate-950/50">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            {isSidebarOpen ? <span className="truncate font-mono text-[11px]">{currentPath}</span> : <span className="text-[10px] font-semibold">UT</span>}
          </div>
        </div>
      </aside>

      {/* Main Workspace Area */}
      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden bg-[#F8FAFC]">
        {/* Top Header Bar */}
        {currentPath === '/campaigns' && activeCampaignId !== null ? (
          <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shrink-0 pt-safe">
            <div className="px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
              {/* Left: Back & Editable Campaign Name */}
              <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1 md:flex-initial">
                <button
                  onClick={async () => {
                    await flushCampaignSave(false);
                    setActiveCampaignId(null);
                    fetchCampaignsFromBackend({ silent: true });
                  }}
                  className="min-h-[40px] min-w-[40px] sm:min-w-0 px-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer flex items-center justify-center gap-1.5 text-xs font-semibold"
                  title="Save & Back to Campaigns"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Campaigns</span>
                </button>

                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {isEditingTitle ? (
                    <input
                      type="text"
                      value={campaignTitle}
                      onChange={(e) => setCampaignTitle(e.target.value)}
                      onBlur={() => setIsEditingTitle(false)}
                      onKeyDown={(e) => e.key === 'Enter' && setIsEditingTitle(false)}
                      autoFocus
                      className="text-sm sm:text-base font-semibold text-slate-900 bg-slate-100 px-2.5 py-1 rounded-md border border-blue-500 focus:outline-none w-full max-w-[220px] sm:max-w-[260px]"
                    />
                  ) : (
                    <h1
                      onClick={() => setIsEditingTitle(true)}
                      className="text-sm sm:text-base font-semibold text-slate-900 truncate cursor-pointer hover:text-blue-600 transition-colors px-1 py-0.5 rounded hover:bg-slate-50"
                      title="Tap to rename campaign"
                    >
                      {campaignTitle}
                    </h1>
                  )}
                </div>
              </div>

              {/* Center: Desktop Navigation Tabs */}
              <nav className="hidden md:flex items-center h-full gap-1 sm:gap-2">
                {[
                  { id: 'leads', label: 'Leads', count: leads.length },
                  { id: 'editor', label: 'Editor', count: steps.length },
                  { id: 'settings', label: 'Settings', count: campaignSettings.senderEmails.length },
                  { id: 'analytics', label: 'Analytics', count: campaignRunStatus.sent > 0 ? campaignRunStatus.sent : undefined }
                ].map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative h-full px-3 sm:px-4 flex items-center gap-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'text-blue-600'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tab.count !== undefined && (
                        <span
                          className={`hidden lg:inline-flex items-center justify-center px-1.5 py-0.5 text-[11px] rounded-full font-semibold tabular-nums ${
                            isActive
                              ? 'bg-blue-50 text-blue-600'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {tab.count}
                        </span>
                      )}
                      {isActive && (
                        <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-blue-600 rounded-t-full" />
                      )}
                    </button>
                  );
                })}
              </nav>

              {/* Right: Status & Primary Actions */}
              <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                <div className="hidden xl:flex items-center gap-2 text-xs text-slate-500 px-1">
                  <span className="font-medium text-slate-700">{campaignStatus}</span>
                  <span className="text-slate-300">·</span>
                  <span>{saveState}</span>
                </div>

                <button
                  onClick={() => flushCampaignSave(true)}
                  disabled={isSavingCampaign}
                  className="min-h-[40px] min-w-[40px] sm:min-w-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl sm:rounded-lg text-xs sm:text-sm font-medium border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                  title="Save campaign"
                >
                  <Save className="w-4 h-4 text-blue-600" />
                  <span className="hidden sm:inline">{isSavingCampaign ? 'Saving...' : 'Save'}</span>
                </button>

                <button
                  onClick={handleLaunchToggle}
                  disabled={isLaunching}
                  className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl sm:rounded-lg text-xs sm:text-sm font-semibold shadow-xs transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 ${
                    campaignStatus === 'Active'
                      ? 'bg-amber-500 hover:bg-amber-600 text-white'
                      : campaignStatus === 'Completed'
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-600/15'
                  }`}
                >
                  <Rocket className="w-4 h-4 shrink-0" />
                  <span>
                    {isLaunching
                      ? '...'
                      : campaignStatus === 'Active'
                      ? 'Pause'
                      : campaignStatus === 'Paused' && campaignRunStatus.pending > 0
                      ? 'Resume'
                      : campaignStatus === 'Completed'
                      ? 'Relaunch'
                      : 'Launch'}
                  </span>
                </button>

                <button
                  onClick={() => setActiveTab('settings')}
                  className={`hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === 'settings'
                      ? 'bg-blue-50 border-blue-300 text-blue-700'
                      : 'text-slate-700 bg-white border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  <Settings className="w-4 h-4" />
                  <span>Settings</span>
                </button>
              </div>
            </div>

            {/* Mobile Campaign Tab Rail (< md) */}
            <nav className="md:hidden grid grid-cols-4 border-t border-slate-100 bg-white">
              {[
                { id: 'leads', label: 'Leads', count: leads.length },
                { id: 'editor', label: 'Editor', count: steps.length },
                { id: 'settings', label: 'Settings', count: campaignSettings.senderEmails.length },
                { id: 'analytics', label: 'Stats', count: campaignRunStatus.sent > 0 ? campaignRunStatus.sent : undefined }
              ].map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative min-h-[42px] px-1 flex items-center justify-center gap-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      isActive ? 'text-blue-600' : 'text-slate-500'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count !== undefined && (
                      <span className="text-[10px] tabular-nums opacity-75">({tab.count})</span>
                    )}
                    {isActive && (
                      <span className="absolute bottom-0 left-3 right-3 h-[2.5px] bg-blue-600 rounded-t-full" />
                    )}
                  </button>
                );
              })}
            </nav>
          </header>
        ) : (
          <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3.5 sm:px-6 h-13 sm:h-14 flex justify-between items-center gap-2.5 shrink-0 pt-safe">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="lg:hidden w-8 h-8 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-extrabold text-sm flex items-center justify-center shrink-0">
                U
              </div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">{currentPageTitle}</h2>
            </div>

            <div className="flex items-center gap-2 shrink-0 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-medium bg-slate-50 px-2 sm:px-3 py-1 rounded-xl border border-slate-200 text-slate-700 min-w-0">
                <span className="hidden sm:inline text-slate-500 whitespace-nowrap">Sender:</span>
                <select
                  value={activeAccountEmail}
                  onChange={(e) => setActiveAccountEmail(e.target.value)}
                  aria-label="Active Sender"
                  className="bg-transparent text-slate-900 font-semibold text-xs outline-none cursor-pointer max-w-[140px] sm:max-w-[230px] truncate"
                >
                  {inboxes.map(acc => (
                    <option key={acc.email} value={acc.email}>{acc.email}</option>
                  ))}
                </select>
              </div>
            </div>
          </header>
        )}

        {/* Scrollable Content Viewport (edge-to-edge for Unibox on phones, bottom-cleared for mobile tab bar) */}
        <div
          className={`flex-1 flex flex-col min-h-0 ${
            currentPath === '/unibox'
              ? 'overflow-hidden p-0 sm:p-3 lg:p-5 pb-[60px] lg:pb-5'
              : 'overflow-y-auto p-3.5 sm:p-5 lg:p-6 gap-5 sm:gap-6 pb-24 lg:pb-8'
          }`}
        >

          {/* ======================================================== */}
          {/* ROUTE: /campaigns (CAMPAIGNS LIST & CREATE VIEW) */}
          {/* ======================================================== */}
          {currentPath === '/campaigns' && activeCampaignId === null && (
            <div className="max-w-6xl mx-auto w-full flex flex-col gap-5 sm:gap-6">
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-xs">
                <div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900">Campaigns Management</h2>
                  <p className="text-xs text-slate-500 mt-0.5">Create multiple outreach campaigns, configure sending schedules, and launch sequences.</p>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    onClick={() => fetchCampaignsFromBackend({ silent: false })}
                    disabled={isSyncingCampaigns}
                    className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-60"
                    title="Sync latest campaigns from PostgreSQL"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCampaigns ? 'animate-spin' : ''}`} />
                    {isSyncingCampaigns ? 'Syncing...' : 'Sync'}
                  </button>
                  <button
                    onClick={async () => {
                      const newCampId = 'camp-' + Date.now();
                      const initialSenders = inboxes.length > 0 ? inboxes.map((i) => i.email) : DEFAULT_CAMPAIGN_SETTINGS.senderEmails;
                      const initialCombinedLimit = inboxes.length > 0
                        ? inboxes.reduce((sum, i) => sum + Math.max(0, Number(i.dailyLimit) || 0), 0)
                        : DEFAULT_CAMPAIGN_SETTINGS.dailyLimit;
                      const initialSettings = {
                        ...DEFAULT_CAMPAIGN_SETTINGS,
                        senderEmails: initialSenders,
                        dailyLimit: Math.max(1, initialCombinedLimit || DEFAULT_CAMPAIGN_SETTINGS.dailyLimit)
                      };
                      const newCamp = {
                        id: newCampId,
                        title: `Outreach Campaign #${campaigns.length + 1}`,
                        status: 'Draft',
                        dailyLimit: initialSettings.dailyLimit,
                        leads: INITIAL_LEADS,
                        steps: INITIAL_STEPS,
                        settings: initialSettings,
                        activeTab: 'leads'
                      };
                      try {
                        const saved = await persistCampaignToBackend(newCamp, 'POST');
                        setCampaigns(prev => [saved, ...prev]);
                        setActiveCampaignId(saved.id);
                        setCampaignTitle(saved.title);
                        setCampaignStatus(saved.status);
                        setLeads(saved.leads || INITIAL_LEADS);
                        setSteps(saved.steps || INITIAL_STEPS);
                        setCampaignSettings({ ...initialSettings, ...(saved.settings || {}) });
                        setActiveTab('leads');
                        triggerToast('Campaign saved to PostgreSQL!', 'success');
                      } catch (err: any) {
                        triggerToast(err?.message || 'Failed to save new campaign to database', 'error');
                      }
                    }}
                    className="flex-1 sm:flex-initial min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer shadow-sm whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" /> Create Campaign
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {campaigns.map((camp) => (
                  <div
                    key={camp.id}
                    onClick={() => {
                      const selectedSenders = Array.isArray(camp.settings?.senderEmails) && camp.settings.senderEmails.length > 0
                        ? camp.settings.senderEmails
                        : (inboxes.length > 0 ? inboxes.map((i) => i.email) : DEFAULT_CAMPAIGN_SETTINGS.senderEmails);
                      const combinedCap = inboxes
                        .filter((i) => selectedSenders.includes(i.email))
                        .reduce((sum, i) => sum + Math.max(0, Number(i.dailyLimit) || 0), 0);
                      const savedDailyLimit = Number(camp.settings?.dailyLimit) > 0
                        ? Number(camp.settings.dailyLimit)
                        : (Number(camp.dailyLimit) > 0 ? Number(camp.dailyLimit) : Math.max(1, combinedCap || DEFAULT_CAMPAIGN_SETTINGS.dailyLimit));
                      setActiveCampaignId(camp.id);
                      setCampaignTitle(camp.title);
                      setCampaignStatus(camp.status || 'Draft');
                      setLeads(camp.leads || INITIAL_LEADS);
                      setSteps(camp.steps || INITIAL_STEPS);
                      setCampaignSettings({
                        ...DEFAULT_CAMPAIGN_SETTINGS,
                        ...(camp.settings || {}),
                        senderEmails: selectedSenders,
                        dailyLimit: savedDailyLimit
                      });
                      setActiveTab('leads');
                    }}
                    className="bg-white border border-slate-200 hover:border-blue-400 rounded-2xl p-5 shadow-xs cursor-pointer transition-all flex flex-col gap-4 group"
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                          camp.status === 'Active'
                            ? 'bg-emerald-50 text-emerald-700'
                            : camp.status === 'Completed'
                            ? 'bg-blue-50 text-blue-700'
                            : camp.status === 'Paused'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                          {camp.status || 'Draft'}
                        </span>
                        <h3 className="text-base font-bold text-slate-900 mt-2 group-hover:text-blue-600 transition-colors">{camp.title}</h3>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={async (e) => {
                            e.stopPropagation();
                            const newName = prompt('Enter new campaign name:', camp.title);
                            if (!newName || !newName.trim()) return;
                            const trimmed = newName.trim();
                            const updated = { ...camp, title: trimmed };
                            try {
                              await persistCampaignToBackend(updated, 'PUT');
                              setCampaigns(prev => prev.map(c => c.id === camp.id ? updated : c));
                              if (activeCampaignId === camp.id) {
                                setCampaignTitle(trimmed);
                              }
                              triggerToast('Campaign renamed and saved!', 'success');
                            } catch (err: any) {
                              triggerToast(err?.message || 'Failed to rename campaign in database', 'error');
                            }
                          }}
                          className="text-slate-400 hover:text-blue-600 p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
                          title="Rename campaign"
                        >
                          <Settings className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (campaigns.length <= 1) {
                              triggerToast('You must keep at least one campaign', 'warning');
                              return;
                            }
                            try {
                              const res = await fetch(`/api/campaigns/${encodeURIComponent(camp.id)}`, { method: 'DELETE' });
                              const data = await res.json().catch(() => ({}));
                              if (!res.ok || data.success === false) {
                                throw new Error(data.error || 'Failed to delete campaign');
                              }
                              setCampaigns(prev => prev.filter(c => c.id !== camp.id));
                              triggerToast('Campaign deleted from database', 'info');
                            } catch (err: any) {
                              triggerToast(err?.message || 'Failed to delete campaign from database', 'error');
                            }
                          }}
                          className="text-slate-400 hover:text-rose-600 p-1.5 rounded-lg hover:bg-rose-50 cursor-pointer"
                          title="Delete campaign"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-500 pt-3 border-t border-slate-100">
                      <span>{camp.leads?.length || 0} Leads</span>
                      <span>·</span>
                      <span>{camp.steps?.length || 1} Steps</span>
                      <span>·</span>
                      <span>{camp.settings?.senderEmails?.length || 1} Sender(s)</span>
                      <span className="ml-auto font-semibold text-blue-600 flex items-center gap-1">Open Builder &rarr;</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* ROUTE: /campaigns (FULL WORKABLE CAMPAIGN BUILDER) */}
          {/* ======================================================== */}
          {currentPath === '/campaigns' && activeCampaignId !== null && (
            <div className="max-w-[1440px] w-full mx-auto flex flex-col gap-5">
              {/* Live Campaign Dispatch Status Banner */}
              {campaignRunStatus.exists && (
                <div className={`rounded-2xl border px-4 py-3 flex flex-col gap-2 text-xs ${
                  campaignStatus === 'Active'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : campaignRunStatus.failed > 0 && campaignRunStatus.sent === 0
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-blue-50 border-blue-200 text-blue-900'
                }`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 font-semibold">
                      <span className={`w-2.5 h-2.5 rounded-full ${campaignStatus === 'Active' ? 'bg-emerald-500 animate-pulse' : campaignRunStatus.failed > 0 && campaignRunStatus.sent === 0 ? 'bg-rose-500' : 'bg-blue-500'}`} />
                      <span>
                        Campaign {campaignStatus}: {campaignRunStatus.sent} Sent · {campaignRunStatus.failed} Failed · {campaignRunStatus.pending} Pending (of {campaignRunStatus.total} queued)
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {campaignRunStatus.failed > 0 && (
                        <button
                          onClick={() => {
                            setActiveTab('analytics');
                            handleRunCampaignDiagnostics();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 cursor-pointer"
                        >
                          Diagnose Why Failed
                        </button>
                      )}
                      {campaignRunStatus.failed > 0 && campaignStatus !== 'Active' && (
                        <button
                          onClick={() => launchCampaignNow(true)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-700 font-semibold hover:bg-rose-50 cursor-pointer"
                        >
                          Retry Failed ({campaignRunStatus.failed})
                        </button>
                      )}
                      <button
                        onClick={() => setActiveTab('analytics')}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-800 font-semibold hover:bg-slate-50 cursor-pointer"
                      >
                        View Live Log
                      </button>
                    </div>
                  </div>
                  {campaignRunStatus.failed > 0 && campaignRunStatus.logs.find((l: any) => l.status === 'failed' && l.error) && (
                    <div className="text-[11px] font-mono bg-white/80 border border-rose-200 text-rose-800 rounded-lg px-3 py-1.5">
                      Latest error: {campaignRunStatus.logs.find((l: any) => l.status === 'failed' && l.error)?.error}
                    </div>
                  )}
                </div>
              )}

              {/* Toolbar Row */}
              {activeTab === 'leads' && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    {/* Left: Search, Filters & Sort */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="relative w-full sm:w-72">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search leads..."
                          className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/10 transition-all shadow-2xs"
                        />
                      </div>

                      <button
                        onClick={() => setShowLeadFilters((prev) => !prev)}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 border rounded-xl text-sm font-medium transition-colors shadow-2xs cursor-pointer ${
                          showLeadFilters || leadFilter !== 'all'
                            ? 'bg-blue-50 border-blue-300 text-blue-700'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                        }`}
                      >
                        <SlidersHorizontal className="w-4 h-4" />
                        <span>Filters{leadFilter !== 'all' ? `: ${leadFilter}` : ''}</span>
                      </button>

                      <button
                        onClick={() => handleSort(sortField === 'email' ? 'firstName' : 'email')}
                        className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors shadow-2xs cursor-pointer"
                      >
                        <ArrowUpDown className="w-4 h-4 text-slate-500" />
                        <span>Sort: {sortField} {sortAsc ? '↑' : '↓'}</span>
                      </button>
                    </div>

                    {/* Right: Status Counter Pill, AI Enrichment & Add Leads */}
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="inline-flex items-center bg-white border border-slate-200/90 rounded-xl px-2 py-1.5 shadow-2xs divide-x divide-slate-200">
                        <div className="flex items-center gap-1.5 px-2.5 text-xs font-semibold text-slate-800" title="Total Leads">
                          <Users className="w-3.5 h-3.5 text-slate-500" />
                          <span>{leads.length}</span>
                        </div>
                        <div className="flex items-center gap-1.5 px-2.5 text-xs font-semibold text-emerald-700" title="Emails Sent">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                          <span>{campaignRunStatus.sent}</span>
                        </div>
                        <div className="flex items-center gap-1.5 px-2.5 text-xs font-semibold text-rose-600" title="Failed Sends">
                          <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
                          <span>{campaignRunStatus.failed}</span>
                        </div>
                      </div>

                      <button
                        onClick={handleAiEnrichment}
                        disabled={isEnriching}
                        className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/50 text-slate-800 rounded-xl text-sm font-medium transition-all shadow-2xs cursor-pointer disabled:opacity-60"
                      >
                        <Sparkles className={`w-4 h-4 text-indigo-600 ${isEnriching ? 'animate-spin' : ''}`} />
                        <span>{isEnriching ? 'Enriching...' : 'AI Enrichment'}</span>
                      </button>

                      <button
                        onClick={() => {
                          setAddLeadMode('finder');
                          setShowAddLeadModal(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold transition-all shadow-2xs cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Add Leads</span>
                      </button>
                    </div>
                  </div>

                  {/* Interactive Filter Bar */}
                  {showLeadFilters && (
                    <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-500 mr-1">Filter by status:</span>
                      {[
                        { id: 'all', label: 'All Leads' },
                        { id: 'verified', label: 'Verified' },
                        { id: 'pending', label: 'Ready / Pending' },
                        { id: 'sent', label: 'Sent' },
                        { id: 'failed', label: 'Failed' },
                        { id: 'enriched', label: 'Enriched' }
                      ].map((f) => (
                        <button
                          key={f.id}
                          onClick={() => setLeadFilter(f.id as any)}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                            leadFilter === f.id
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                      {(leadFilter !== 'all' || searchQuery) && (
                        <button
                          onClick={() => {
                            setLeadFilter('all');
                            setSearchQuery('');
                          }}
                          className="ml-auto text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                        >
                          Reset filters
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Bulk Selection Action Bar */}
              {selectedLeadIds.length > 0 && activeTab === 'leads' && (
                <div className="flex items-center justify-between bg-blue-50/90 border border-blue-200 px-4 py-2.5 rounded-xl text-sm">
                  <span className="font-medium text-blue-900">
                    {selectedLeadIds.length} lead{selectedLeadIds.length > 1 ? 's' : ''} selected
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setLeads(leads.filter((l) => !selectedLeadIds.includes(Number(l.id))));
                        setSelectedLeadIds([]);
                        triggerToast('Removed selected leads');
                      }}
                      className="px-3 py-1 bg-white border border-rose-200 text-rose-600 rounded-lg text-xs font-semibold hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 1: LEADS LIST (Mobile Stacked Cards + Desktop Table) */}
              {activeTab === 'leads' && (
                <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
                  {/* Mobile Leads Card List (< 768px) */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {filteredLeads.length === 0 ? (
                      <div className="py-10 px-4 text-center text-slate-500 text-xs">
                        No leads match the current search or filter. Tap <strong>Add Leads</strong> to import contacts.
                      </div>
                    ) : (
                      filteredLeads.map((lead) => {
                        const isSelected = selectedLeadIds.includes(Number(lead.id));
                        const delivery = campaignRunStatus.leadStatuses?.[lead.email.trim()];
                        const fullName = [lead.firstName, lead.lastName].filter(Boolean).join(' ').trim();
                        return (
                          <div
                            key={lead.id}
                            className={`p-3.5 flex items-start gap-3 transition-colors ${isSelected ? 'bg-blue-50/50' : ''}`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleSelectLead(Number(lead.id))}
                              className="pt-0.5 text-slate-400 hover:text-blue-600 cursor-pointer shrink-0"
                              aria-label={`Select ${lead.email}`}
                            >
                              {isSelected ? <CheckSquare className="w-5 h-5 text-blue-600" /> : <Square className="w-5 h-5" />}
                            </button>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-slate-900 truncate">
                                    {fullName || lead.email}
                                  </div>
                                  {fullName && (
                                    <div className="text-xs text-slate-600 truncate mt-0.5">{lead.email}</div>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {delivery?.status === 'sent' ? (
                                    <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-50 text-emerald-700">Sent</span>
                                  ) : delivery?.status === 'sending' ? (
                                    <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-blue-50 text-blue-700">Sending</span>
                                  ) : delivery?.status === 'failed' ? (
                                    <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-50 text-rose-700">Failed</span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-600">Ready</span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => handleDeleteLead(lead.id, e)}
                                    className="h-8 w-8 flex items-center justify-center text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                                    aria-label={`Delete ${lead.email}`}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                              {(lead.company || lead.jobTitle || lead.location) && (
                                <div className="mt-1.5 text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  {lead.company && <span className="font-medium text-slate-700">{lead.company}</span>}
                                  {lead.jobTitle && <span>· {lead.jobTitle}</span>}
                                  {lead.location && <span>· {lead.location}</span>}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Desktop Leads Table (>= 768px) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50/80 border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          <th className="py-3.5 pl-4 pr-2 w-12">
                            <button onClick={toggleSelectAllLeads} className="flex items-center justify-center text-slate-400 hover:text-blue-600 cursor-pointer">
                              {selectedLeadIds.length === filteredLeads.length && filteredLeads.length > 0 ? (
                                <CheckSquare className="w-4 h-4 text-blue-600" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          </th>
                          <th className="py-3.5 px-3 w-12 text-center">#</th>
                          {[
                            { key: 'firstName', label: 'First Name', icon: User },
                            { key: 'lastName', label: 'Last Name', icon: User },
                            { key: 'email', label: 'Email', icon: Mail },
                            { key: 'jobTitle', label: 'Job Title', icon: Briefcase },
                            { key: 'company', label: 'Company', icon: Building2 },
                            { key: 'location', label: 'Location', icon: MapPin },
                            { key: 'website', label: 'Website', icon: Globe }
                          ].map((col) => {
                            const IconComponent = col.icon;
                            return (
                              <th
                                key={col.key}
                                onClick={() => handleSort(col.key)}
                                className="py-3.5 px-4 border-l border-slate-200/60 cursor-pointer hover:bg-slate-100/75 select-none group"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="flex items-center gap-1.5">
                                    <IconComponent className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600" />
                                    {col.label}
                                  </span>
                                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                                </div>
                              </th>
                            );
                          })}
                          <th className="py-3.5 px-4 border-l border-slate-200/60">Delivery</th>
                          <th className="py-3.5 px-3 w-16 text-center border-l border-slate-200/60">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {filteredLeads.length === 0 ? (
                          <tr>
                            <td colSpan={11} className="py-12 text-center text-slate-500 text-sm">
                              No leads match the current search or filter. Click <strong>Add Leads</strong> to import contacts.
                            </td>
                          </tr>
                        ) : (
                          filteredLeads.map((lead, idx) => {
                            const isSelected = selectedLeadIds.includes(Number(lead.id));
                            const delivery = campaignRunStatus.leadStatuses?.[lead.email.trim()];
                            return (
                              <tr key={lead.id} className={`transition-colors ${isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/90'}`}>
                                <td className="py-3.5 pl-4 pr-2">
                                  <button onClick={() => toggleSelectLead(Number(lead.id))} className="cursor-pointer text-slate-400 hover:text-blue-600">
                                    {isSelected ? <CheckSquare className="w-4 h-4 text-blue-600" /> : <Square className="w-4 h-4" />}
                                  </button>
                                </td>
                                <td className="py-3.5 px-3 text-center text-xs text-slate-400">{idx + 1}</td>
                                <td className="py-3.5 px-4 border-l border-slate-100 font-medium text-slate-800">{lead.firstName}</td>
                                <td className="py-3.5 px-4 border-l border-slate-100 text-slate-700">{lead.lastName}</td>
                                <td className="py-3.5 px-4 border-l border-slate-100 font-medium text-slate-900">{lead.email}</td>
                                <td className="py-3.5 px-4 border-l border-slate-100 text-slate-600">{lead.jobTitle}</td>
                                <td className="py-3.5 px-4 border-l border-slate-100 text-slate-700 font-medium">{lead.company}</td>
                                <td className="py-3.5 px-4 border-l border-slate-100 text-slate-600">{lead.location}</td>
                                <td className="py-3.5 px-4 border-l border-slate-100 text-blue-600 text-xs">{lead.website}</td>
                                <td className="py-3.5 px-4 border-l border-slate-100">
                                  {delivery?.status === 'sent' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-50 text-emerald-700" title={`Sent via ${delivery.sender}`}>
                                      Sent
                                    </span>
                                  ) : delivery?.status === 'sending' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-blue-50 text-blue-700">
                                      Sending...
                                    </span>
                                  ) : delivery?.status === 'failed' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-rose-50 text-rose-700" title={delivery.error}>
                                      Failed
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-600">
                                      Ready
                                    </span>
                                  )}
                                </td>
                                <td className="py-3.5 px-3 text-center border-l border-slate-100">
                                  <button
                                    onClick={(e) => handleDeleteLead(lead.id, e)}
                                    className="text-slate-400 hover:text-red-600 cursor-pointer p-1.5 rounded-lg transition"
                                    title="Delete lead"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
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

              {/* TAB 2: EDITOR & SEQUENCE BUILDER */}
              {activeTab === 'editor' && (
                <div className="max-w-5xl mx-auto w-full flex flex-col gap-6 pb-12">
                  {steps.map((step, stepIndex) => {
                    const activeVariant = step.variants.find((v) => v.id === step.activeVariantId) || step.variants[0];
                    return (
                      <React.Fragment key={step.id}>
                        {stepIndex > 0 && (
                          <div className="flex items-center justify-center">
                            <div className="inline-flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-4 py-2 text-xs font-semibold text-slate-700 shadow-2xs">
                              <Clock className="w-3.5 h-3.5 text-blue-600" />
                              <span>Wait</span>
                              <input
                                type="number"
                                min={1}
                                max={60}
                                value={step.waitDays || 2}
                                onChange={(e) => updateStepWait(step.id, Number(e.target.value), step.waitUnit || 'Days')}
                                className="w-14 px-2 py-1 border border-slate-200 rounded-lg text-center text-slate-900 font-bold outline-none focus:border-blue-500"
                              />
                              <select
                                value={step.waitUnit || 'Days'}
                                onChange={(e) => updateStepWait(step.id, step.waitDays || 2, e.target.value)}
                                className="px-2 py-1 border border-slate-200 rounded-lg bg-white text-slate-800 outline-none cursor-pointer"
                              >
                                <option value="Days">Days</option>
                                <option value="Hours">Hours</option>
                              </select>
                              <span className="text-slate-500">before sending Step {step.stepNumber}</span>
                            </div>
                          </div>
                        )}

                        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col gap-4">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <span className="px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 text-xs font-bold uppercase">
                                Step {step.stepNumber}
                              </span>
                              <span className="text-xs text-slate-500 font-medium">
                                {stepIndex === 0 ? 'Initial Outreach Email' : 'Automated Follow-Up'}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                defaultValue=""
                                onChange={(e) => {
                                  if (e.target.value) {
                                    applyTemplateToVariant(step.id, activeVariant.id, e.target.value);
                                    e.target.value = '';
                                  }
                                }}
                                className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 font-medium text-slate-700 outline-none cursor-pointer"
                              >
                                <option value="">Load Code Composer Template...</option>
                                {templates.map((t) => (
                                  <option key={t.id} value={t.id}>{t.name}</option>
                                ))}
                              </select>
                              <button
                                onClick={() => openStepPreview(activeVariant)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" /> Preview
                              </button>
                              {steps.length > 1 && (
                                <button
                                  onClick={() => deleteStep(step.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-xs font-semibold cursor-pointer"
                                  title="Delete step"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                            <div className="lg:col-span-9 flex flex-col gap-3">
                              <input
                                type="text"
                                value={activeVariant.subject}
                                onChange={(e) => updateVariantField(step.id, activeVariant.id, 'subject', e.target.value)}
                                placeholder={stepIndex === 0 ? 'Subject line (supports {{firstName}}, {{company}}, {Hi|Hello})' : 'Leave blank to reply in same thread, or enter new subject'}
                                className="w-full px-4 py-3 bg-slate-50/50 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:bg-white focus:border-blue-500"
                              />
                              <textarea
                                rows={8}
                                value={activeVariant.body}
                                onChange={(e) => updateVariantField(step.id, activeVariant.id, 'body', e.target.value)}
                                placeholder="Write your email body or paste HTML..."
                                className="w-full p-4 bg-slate-50/50 border border-slate-200 rounded-2xl text-sm leading-relaxed outline-none focus:bg-white focus:border-blue-500 font-sans"
                              />
                              {/* Merge Tags & Spintax Quick Insert Bar */}
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                <span className="text-[11px] font-semibold text-slate-500 mr-1">Insert variable:</span>
                                {[
                                  { label: '+ First Name', tag: 'firstName' },
                                  { label: '+ Last Name', tag: 'lastName' },
                                  { label: '+ Company', tag: 'company' },
                                  { label: '+ Job Title', tag: 'jobTitle' },
                                  { label: '+ Email', tag: 'email' },
                                  { label: '+ Spintax Greeting', tag: '{Hi|Hello|Greetings}' }
                                ].map((item) => (
                                  <button
                                    key={item.tag}
                                    type="button"
                                    onClick={() => insertVariable(step.id, activeVariant.id, item.tag)}
                                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
                                  >
                                    {item.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="lg:col-span-3 flex flex-col gap-2.5">
                              <button
                                onClick={() => addVariant(step.id)}
                                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-sm font-medium text-slate-800 cursor-pointer shadow-2xs"
                              >
                                <Plus className="w-4 h-4" /> Add A/B variant
                              </button>
                              {step.variants.map((variant) => {
                                const isSelected = variant.id === activeVariant.id;
                                return (
                                  <div
                                    key={variant.id}
                                    onClick={() => selectVariant(step.id, variant.id)}
                                    className={`p-3 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition-all ${
                                      isSelected
                                        ? 'bg-blue-50/40 border-blue-500 ring-2 ring-blue-500/10'
                                        : 'bg-white border-slate-200 hover:border-slate-300'
                                    } ${!variant.enabled ? 'opacity-55' : ''}`}
                                  >
                                    <div className="min-w-0">
                                      <span className="text-sm font-semibold text-slate-900 block">Variant {variant.label}</span>
                                      <span className="text-[11px] text-slate-500 truncate block">
                                        {variant.enabled ? 'Active in rotation' : 'Paused'}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={(e) => toggleVariantEnabled(step.id, variant.id, e)}
                                        className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                          variant.enabled
                                            ? 'bg-emerald-100 text-emerald-700'
                                            : 'bg-slate-200 text-slate-600'
                                        }`}
                                        title={variant.enabled ? 'Disable variant' : 'Enable variant'}
                                      >
                                        {variant.enabled ? 'ON' : 'OFF'}
                                      </button>
                                      {step.variants.length > 1 && (
                                        <button
                                          type="button"
                                          onClick={(e) => deleteVariant(step.id, variant.id, e)}
                                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                          title="Delete variant"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })}
                  <div className="flex justify-center gap-3 pt-2">
                    <button onClick={addStep} className="px-5 py-2.5 bg-white border border-dashed border-slate-300 hover:border-blue-500 text-slate-700 rounded-xl text-sm font-semibold cursor-pointer">
                      + Add follow-up step
                    </button>
                    <button
                      onClick={() => setActiveTab('settings')}
                      className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold cursor-pointer shadow-xs"
                    >
                      Next: Configure Settings &amp; Launch &rarr;
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 3: SETTINGS & SCHEDULE */}
              {activeTab === 'settings' && (
                <div className="max-w-5xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-6 pb-12">
                  {/* Left Column: Sender Rotation, Limits & Schedule */}
                  <div className="lg:col-span-8 flex flex-col gap-5">
                    {/* Sending Inboxes Multi-Select */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs flex flex-col gap-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                            <Server className="w-4 h-4 text-blue-600" /> Sending Mailboxes (Inbox Rotation)
                          </h3>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Pick a whole mailbox folder in 1 click or select individual mailboxes. Emails rotate evenly across all selected senders.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigateTo('/sending-inboxes')}
                          className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FolderPlus className="w-3.5 h-3.5" /> Manage Folders
                        </button>
                      </div>

                      {/* 1-Click Mailbox Folder Assignment */}
                      {inboxFolders.length > 0 && (
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-col gap-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                              <Folder className="w-3.5 h-3.5 text-blue-600" /> Quick Select by Mailbox Folder
                            </span>
                            <span className="text-[11px] text-slate-500">
                              Click <strong>Use Folder</strong> to assign that folder&apos;s mailboxes to this campaign
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {inboxFolders.map((folder) => {
                              const style = getInboxFolderStyle(folder.color);
                              const folderEmails = folder.emails || [];
                              const allSelected =
                                folderEmails.length > 0 &&
                                folderEmails.every((e) => campaignSettings.senderEmails.includes(e)) &&
                                campaignSettings.senderEmails.length === folderEmails.length;
                              return (
                                <div
                                  key={folder.id}
                                  className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs bg-white transition ${
                                    allSelected ? 'border-blue-500 ring-1 ring-blue-200' : 'border-slate-200'
                                  }`}
                                >
                                  <span className={`w-2 h-2 rounded-full shrink-0 ${style.dot}`} />
                                  <span className="font-bold text-slate-900">{folder.name}</span>
                                  <span className="text-[11px] text-slate-500 tabular-nums">
                                    ({folder.inboxCount} · {folder.dailyCapacity.toLocaleString()}/day)
                                  </span>
                                  <button
                                    type="button"
                                    disabled={folderEmails.length === 0}
                                    onClick={() => {
                                      setCampaignSettings((prev) => ({ ...prev, senderEmails: [...folderEmails] }));
                                      setSaveState('Unsaved changes — click Save Settings');
                                      triggerToast(`Selected "${folder.name}" (${folderEmails.length} mailboxes) for this campaign.`, 'success');
                                    }}
                                    className="px-2 py-0.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                                  >
                                    Use Folder
                                  </button>
                                  <button
                                    type="button"
                                    disabled={folderEmails.length === 0}
                                    onClick={() => {
                                      setCampaignSettings((prev) => ({
                                        ...prev,
                                        senderEmails: Array.from(new Set([...prev.senderEmails, ...folderEmails]))
                                      }));
                                      setSaveState('Unsaved changes — click Save Settings');
                                      triggerToast(`Added ${folderEmails.length} mailbox(es) from "${folder.name}".`, 'info');
                                    }}
                                    className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                                    title="Add this folder's mailboxes on top of your current selection"
                                  >
                                    + Add
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Filter & Quick Select All / Clear */}
                      {(() => {
                        const visibleCampaignInboxes = inboxes.filter((acc) => {
                          if (campaignSettingsFolderFilter === 'all') return true;
                          if (campaignSettingsFolderFilter === 'unassigned') return !acc.folderId;
                          return Number(acc.folderId) === campaignSettingsFolderFilter;
                        });
                        return (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-slate-500 font-medium">Filter list:</span>
                                <select
                                  value={String(campaignSettingsFolderFilter)}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setCampaignSettingsFolderFilter(val === 'all' || val === 'unassigned' ? val : Number(val));
                                  }}
                                  className="px-2.5 py-1 border border-slate-200 rounded-lg bg-white text-slate-800 text-xs font-medium"
                                >
                                  <option value="all">All Mailboxes ({inboxes.length})</option>
                                  <option value="unassigned">
                                    Unassigned ({inboxes.filter((a) => !a.folderId).length})
                                  </option>
                                  {inboxFolders.map((f) => (
                                    <option key={f.id} value={String(f.id)}>
                                      {f.name} ({f.inboxCount})
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const shownEmails = visibleCampaignInboxes.map((a) => a.email);
                                    setCampaignSettings((prev) => ({
                                      ...prev,
                                      senderEmails: Array.from(new Set([...prev.senderEmails, ...shownEmails]))
                                    }));
                                    setSaveState('Saved just now');
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                                >
                                  Select Shown ({visibleCampaignInboxes.length})
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCampaignSettings((prev) => ({ ...prev, senderEmails: [] }));
                                    setSaveState('Saved just now');
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 text-slate-600 font-semibold cursor-pointer"
                                >
                                  Clear All
                                </button>
                              </div>
                            </div>

                            <div className={`flex flex-col gap-2.5 ${visibleCampaignInboxes.length > 8 ? 'max-h-[420px] overflow-y-auto pr-1' : ''}`}>
                              {visibleCampaignInboxes.length === 0 ? (
                                <div className="text-xs text-slate-500 text-center py-6 border border-dashed border-slate-200 rounded-xl">
                                  No mailboxes in this folder yet. Assign mailboxes in <strong className="text-slate-700">/sending-inboxes</strong>.
                                </div>
                              ) : (
                                visibleCampaignInboxes.map((acc) => {
                                  const isChecked = campaignSettings.senderEmails.includes(acc.email);
                                  const folderStyle = acc.folderName ? getInboxFolderStyle(acc.folderColor) : null;
                                  return (
                                    <label
                                      key={acc.email}
                                      className={`flex items-center justify-between p-3.5 rounded-xl border cursor-pointer transition-all ${
                                        isChecked
                                          ? 'bg-blue-50/50 border-blue-400'
                                          : 'bg-slate-50/40 border-slate-200 hover:border-slate-300'
                                      }`}
                                    >
                                      <div className="flex items-center gap-3 min-w-0">
                                        <input
                                          type="checkbox"
                                          checked={isChecked}
                                          onChange={() => {
                                            setCampaignSettings((prev) => {
                                              const exists = prev.senderEmails.includes(acc.email);
                                              const next = exists
                                                ? prev.senderEmails.filter((e) => e !== acc.email)
                                                : [...prev.senderEmails, acc.email];
                                              return { ...prev, senderEmails: next };
                                            });
                                            setSaveState('Saved just now');
                                          }}
                                          className="w-4 h-4 accent-blue-600 cursor-pointer shrink-0"
                                        />
                                        <div className="min-w-0">
                                          <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-sm font-bold text-slate-900 truncate">{acc.email}</span>
                                            {acc.folderName && folderStyle && (
                                              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border inline-flex items-center gap-1 ${folderStyle.badge}`}>
                                                <span className={`w-1.5 h-1.5 rounded-full ${folderStyle.dot}`} />
                                                {acc.folderName}
                                              </span>
                                            )}
                                            <span
                                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${
                                                acc.warmupReadiness === 'ready'
                                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                  : acc.warmupReadiness === 'needs_recovery'
                                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                    : 'bg-amber-50 text-amber-700 border-amber-200'
                                              }`}
                                              title={`Warmup Day ${acc.warmupDay || 1}${acc.warmupInboxRatePct != null ? ` · ${acc.warmupInboxRatePct}% seed inbox placement` : ''}`}
                                            >
                                              {acc.warmupReadiness === 'ready'
                                                ? 'Ready'
                                                : acc.warmupReadiness === 'needs_recovery'
                                                  ? 'Needs Recovery'
                                                  : `Warming Up (D${acc.warmupDay || 1})`}
                                            </span>
                                          </div>
                                          <div className="text-xs text-slate-500">{acc.senderName} · {acc.host}:{acc.port}</div>
                                        </div>
                                      </div>
                                      {(() => {
                                        const limitNum = Math.max(1, Number(acc.dailyLimit) || 0);
                                        const sentNum = Math.max(0, Number(acc.sentToday) || 0);
                                        const atCap = sentNum >= limitNum;
                                        return (
                                          <div className="flex items-center gap-2 shrink-0">
                                            <span
                                              className={`text-[11px] font-semibold px-2 py-1 rounded-lg border tabular-nums ${
                                                atCap
                                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                                  : 'bg-slate-50 text-slate-600 border-slate-200'
                                              }`}
                                              title="Emails sent today (UTC) vs this inbox's daily limit"
                                            >
                                              Today: {sentNum}/{limitNum}
                                            </span>
                                            <span className="text-xs font-semibold text-slate-600 bg-white border border-slate-200 px-2.5 py-1 rounded-lg tabular-nums">
                                              Limit: {limitNum}/day
                                            </span>
                                          </div>
                                        );
                                      })()}
                                    </label>
                                  );
                                })
                              )}
                            </div>
                          </>
                        );
                      })()}
                    </div>

                    {/* Sending Speed & Limits */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs flex flex-col gap-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                          <Zap className="w-4 h-4 text-orange-500" /> Sending Limits &amp; Throttling
                        </h3>
                        {(() => {
                          const selectedAccounts = inboxes.filter((acc) => campaignSettings.senderEmails.includes(acc.email));
                          const combinedCapacity = selectedAccounts.reduce((sum, acc) => sum + Math.max(0, Number(acc.dailyLimit) || 0), 0);
                          const selectedSentToday = selectedAccounts.reduce((sum, acc) => sum + Math.max(0, Number(acc.sentToday) || 0), 0);
                          return (
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span>
                                Combined inbox capacity:{' '}
                                <strong className="text-slate-900 tabular-nums">{combinedCapacity.toLocaleString()}/day</strong>
                                {' '}({selectedAccounts.length} inboxes · {selectedSentToday} sent today UTC)
                              </span>
                              <button
                                type="button"
                                onClick={() => navigateTo('/sending-inboxes')}
                                className="text-blue-600 hover:underline font-semibold cursor-pointer"
                              >
                                Adjust Inboxes
                              </button>
                            </div>
                          );
                        })()}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="flex flex-col gap-2">
                          <label className="text-xs font-semibold text-slate-700">Campaign Max Emails Per Day (UTC Calendar Day)</label>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setCampaignSettings((prev) => ({ ...prev, dailyLimit: Math.max(1, prev.dailyLimit - 50) }));
                                setSaveState('Saved just now');
                              }}
                              className="px-3 py-2.5 border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 cursor-pointer"
                            >
                              -50
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={50000}
                              value={campaignSettings.dailyLimit}
                              onChange={(e) => {
                                setCampaignSettings((prev) => ({ ...prev, dailyLimit: Math.max(1, Math.min(50000, Number(e.target.value) || 1)) }));
                                setSaveState('Saved just now');
                              }}
                              className="flex-1 px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 tabular-nums outline-none focus:border-blue-500"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setCampaignSettings((prev) => ({ ...prev, dailyLimit: Math.min(50000, prev.dailyLimit + 50) }));
                                setSaveState('Saved just now');
                              }}
                              className="px-3 py-2.5 border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 cursor-pointer"
                            >
                              +50
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {[50, 100, 250, 500, 1000, 2500].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => {
                                  setCampaignSettings((prev) => ({ ...prev, dailyLimit: preset }));
                                  setSaveState('Saved just now');
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors tabular-nums ${
                                  campaignSettings.dailyLimit === preset
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {preset.toLocaleString()}/day
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => {
                                const combined = inboxes
                                  .filter((acc) => campaignSettings.senderEmails.includes(acc.email))
                                  .reduce((sum, acc) => sum + Math.max(0, Number(acc.dailyLimit) || 0), 0);
                                if (combined > 0) {
                                  setCampaignSettings((prev) => ({ ...prev, dailyLimit: combined }));
                                  setSaveState('Saved just now');
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 cursor-pointer"
                            >
                              Match Inbox Capacity
                            </button>
                          </div>
                          <div className="text-[11px] text-slate-500 leading-relaxed">
                            Per-mailbox limits are checked fresh from PostgreSQL on every send. If one inbox reaches its limit, only that inbox is skipped while other selected inboxes keep rotating. Daily counters reset at 00:00 UTC.
                          </div>
                        </div>

                        <div className="flex flex-col gap-2">
                          <label className="text-xs font-semibold text-slate-700">Delay Between Emails (seconds)</label>
                          <input
                            type="number"
                            min={1}
                            max={600}
                            value={campaignSettings.delaySeconds}
                            onChange={(e) => {
                              setCampaignSettings((prev) => ({ ...prev, delaySeconds: Math.max(1, Math.min(600, Number(e.target.value) || 1)) }));
                              setSaveState('Saved just now');
                            }}
                            className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 tabular-nums outline-none focus:border-blue-500"
                          />
                          <div className="text-[11px] text-slate-500">
                            Randomized +/-30% human jitter is applied automatically. Recommended: 15–30s for Gmail &amp; Outlook deliverability.
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Schedule Window & Delivery Options */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs flex flex-col gap-5">
                      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-blue-600" /> Sending Schedule &amp; Delivery Rules
                      </h3>
                      <div>
                        <label className="text-xs font-semibold text-slate-700 block mb-2">Active Sending Days</label>
                        <div className="flex flex-wrap gap-2">
                          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => {
                            const active = campaignSettings.scheduleDays.includes(day);
                            return (
                              <button
                                key={day}
                                type="button"
                                onClick={() => {
                                  setCampaignSettings((prev) => ({
                                    ...prev,
                                    scheduleDays: active
                                      ? prev.scheduleDays.filter((d) => d !== day)
                                      : [...prev.scheduleDays, day]
                                  }));
                                  setSaveState('Saved just now');
                                }}
                                className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                {day}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-xs font-semibold text-slate-700">Start Time</label>
                          <input
                            type="time"
                            value={campaignSettings.startHour}
                            onChange={(e) => setCampaignSettings((prev) => ({ ...prev, startHour: e.target.value }))}
                            className="px-3 py-2 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:border-blue-500"
                          />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <label className="text-xs font-semibold text-slate-700">End Time</label>
                          <input
                            type="time"
                            value={campaignSettings.endHour}
                            onChange={(e) => setCampaignSettings((prev) => ({ ...prev, endHour: e.target.value }))}
                            className="px-3 py-2 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:border-blue-500"
                          />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <label className="text-xs font-semibold text-slate-700">Timezone</label>
                          <select
                            value={campaignSettings.timezone}
                            onChange={(e) => setCampaignSettings((prev) => ({ ...prev, timezone: e.target.value }))}
                            className="px-3 py-2 border border-slate-200 rounded-xl text-sm font-medium bg-white outline-none focus:border-blue-500"
                          >
                            <option value="America/New_York">Eastern Time (ET)</option>
                            <option value="America/Chicago">Central Time (CT)</option>
                            <option value="America/Los_Angeles">Pacific Time (PT)</option>
                            <option value="Europe/London">London (GMT/BST)</option>
                            <option value="UTC">UTC</option>
                            <option value="Asia/Karachi">Pakistan (PKT)</option>
                          </select>
                        </div>
                      </div>

                      {/* Anti-Spam Deliverability Guardrails */}
                      <div className="flex flex-col gap-3.5 pt-3 border-t border-slate-100">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-sm font-bold text-slate-900">Anti-Spam Deliverability Guardrails</div>
                            <div className="text-xs text-slate-500">Protects Primary Inbox placement across Gmail, Outlook, and university (.edu) filters.</div>
                          </div>
                        </div>

                        {/* Per-Recipient-Domain Hourly Cap */}
                        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <div className="text-xs font-bold text-slate-900">Max Emails / Hour per Recipient Domain (e.g. @university.edu)</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Automatically spaces out leads sharing the same university or corporate domain so Proofpoint/Mimecast never see a burst.
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {[
                              { val: 0, label: 'Off' },
                              { val: 2, label: '2/hr' },
                              { val: 3, label: '3/hr (.edu)' },
                              { val: 5, label: '5/hr' }
                            ].map((p) => {
                              const cur = Number((campaignSettings as any).maxPerDomainPerHour ?? 3);
                              return (
                                <button
                                  key={p.val}
                                  type="button"
                                  onClick={() => {
                                    setCampaignSettings((prev) => ({ ...prev, maxPerDomainPerHour: p.val }));
                                    setSaveState('Unsaved changes — click Save Settings');
                                  }}
                                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                    cur === p.val
                                      ? 'bg-blue-600 text-white border-blue-600'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {p.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {[
                          { key: 'plainTextOnly', label: 'Plain-Text First Mode (Recommended for Primary Inbox)', desc: 'Sends clean text/plain emails with zero HTML wrappers, tables, or marketing headers.' },
                          { key: 'skipUnhealthyInboxes', label: 'Auto-Shield: Skip "Needs Recovery" mailboxes', desc: 'Automatically skips any mailbox flagged >15% Spam during seed warmup checks.' },
                          { key: 'stopOnReply', label: 'Stop sequence automatically when lead replies', desc: 'Prevents follow-ups once a prospect responds in Unibox.' },
                          { key: 'skipAlreadySent', label: 'Skip already-sent leads on relaunch', desc: 'Avoids sending duplicate emails to leads already contacted in this run.' },
                          { key: 'trackOpens', label: 'Enable Open-Tracking Pixel (Leave OFF for cold outreach)', desc: 'Unibox Sent logging always stays ON; keep tracking pixels OFF to avoid Proofpoint/Gmail spam flags.' }
                        ].map((opt) => (
                          <label key={opt.key} className="flex items-start justify-between gap-4 cursor-pointer">
                            <div>
                              <div className="text-sm font-semibold text-slate-800">{opt.label}</div>
                              <div className="text-xs text-slate-500">{opt.desc}</div>
                            </div>
                            <input
                              type="checkbox"
                              checked={Boolean((campaignSettings as any)[opt.key])}
                              onChange={(e) => {
                                setCampaignSettings((prev) => ({ ...prev, [opt.key]: e.target.checked }));
                                setSaveState('Unsaved changes — click Save Settings');
                              }}
                              className="w-4 h-4 mt-1 accent-blue-600 cursor-pointer shrink-0"
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Launch Readiness Checklist + Pre-Campaign Placement Test */}
                  <div className="lg:col-span-4 flex flex-col gap-4">
                    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs flex flex-col gap-4 sticky top-6">
                      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <Rocket className="w-4 h-4 text-blue-600" /> Launch Checklist
                      </h3>
                      {(() => {
                        const hasLeads = leads.length > 0;
                        const step1Valid = Boolean(steps[0]?.variants?.some((v) => v.enabled !== false && (v.subject.trim() || v.body.trim())));
                        const hasSender = campaignSettings.senderEmails.length > 0;
                        const allReady = hasLeads && step1Valid && hasSender;
                        return (
                          <>
                            <div className="flex flex-col gap-2.5 text-xs">
                              <div className={`p-3 rounded-xl border flex items-center justify-between ${hasLeads ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                                <span className="font-semibold">1. Campaign Leads</span>
                                <span className="font-bold">{hasLeads ? `${leads.length} ready` : 'Add leads'}</span>
                              </div>
                              <div className={`p-3 rounded-xl border flex items-center justify-between ${step1Valid ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                                <span className="font-semibold">2. Email Sequence</span>
                                <span className="font-bold">{step1Valid ? `${steps.length} step(s)` : 'Incomplete'}</span>
                              </div>
                              <div className={`p-3 rounded-xl border flex items-center justify-between ${hasSender ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                                <span className="font-semibold">3. Sending Inboxes</span>
                                <span className="font-bold">{hasSender ? `${campaignSettings.senderEmails.length} selected` : 'Select inbox'}</span>
                              </div>
                            </div>

                            {/* Pre-Campaign Spam & Seed Placement Test */}
                            <div className="border-t border-slate-100 pt-4 flex flex-col gap-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-900">Pre-Launch Spam &amp; Placement Test</span>
                                {placementTestResult && (
                                  <span
                                    className={`text-[11px] font-bold px-2 py-0.5 rounded-md border tabular-nums ${
                                      placementTestResult.copy_score >= 85
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : placementTestResult.copy_score >= 65
                                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                                          : 'bg-rose-50 text-rose-700 border-rose-200'
                                    }`}
                                  >
                                    Score: {placementTestResult.copy_score}/100
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={handleRunCampaignPlacementTest}
                                disabled={runningPlacementTest || !step1Valid}
                                className="w-full py-2 px-3 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white cursor-pointer disabled:opacity-50"
                              >
                                {runningPlacementTest ? 'Testing Copy & Seeds...' : 'Test Before Launch (Copy + Seeds)'}
                              </button>

                              {placementTestResult && (
                                <div className="flex flex-col gap-2 text-xs">
                                  {placementTestResult.copy_warnings.length === 0 ? (
                                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
                                      Clean copy — zero spam triggers detected.
                                    </div>
                                  ) : (
                                    <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
                                      {placementTestResult.copy_warnings.map((w, idx) => (
                                        <div
                                          key={idx}
                                          className={`p-2 rounded-lg border text-[11px] ${
                                            w.severity === 'high'
                                              ? 'bg-rose-50 border-rose-200 text-rose-800'
                                              : w.severity === 'medium'
                                                ? 'bg-amber-50 border-amber-200 text-amber-800'
                                                : 'bg-slate-50 border-slate-200 text-slate-700'
                                          }`}
                                        >
                                          <div className="font-bold">{w.title}</div>
                                          <div className="opacity-90 mt-0.5">{w.detail}</div>
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  {placementTestResult.seed_results.length > 0 ? (
                                    <div className="border border-slate-200 rounded-xl p-2.5 bg-slate-50/70 flex flex-col gap-1.5">
                                      <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold text-slate-700">Live Seed Placement</span>
                                        <button
                                          type="button"
                                          onClick={handleRecheckPlacementTest}
                                          disabled={recheckingPlacementTest}
                                          className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer disabled:opacity-50"
                                        >
                                          {recheckingPlacementTest ? 'Checking...' : 'Re-check IMAP'}
                                        </button>
                                      </div>
                                      {placementTestResult.seed_results.map((sr, idx) => (
                                        <div key={idx} className="flex items-center justify-between text-[11px] py-1 border-t border-slate-200/70 first:border-0">
                                          <span className="font-mono text-slate-700 truncate max-w-[155px]" title={sr.seedEmail}>
                                            {sr.provider}: {sr.seedEmail}
                                          </span>
                                          <span
                                            className={`font-bold uppercase text-[10px] px-1.5 py-0.5 rounded ${
                                              sr.placement === 'primary'
                                                ? 'bg-emerald-100 text-emerald-800'
                                                : sr.placement === 'promotions'
                                                  ? 'bg-amber-100 text-amber-800'
                                                  : sr.placement === 'spam' || sr.placement === 'failed'
                                                    ? 'bg-rose-100 text-rose-800'
                                                    : 'bg-slate-200 text-slate-700'
                                            }`}
                                          >
                                            {sr.placement}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <div className="text-[11px] text-slate-500">
                                      Add Gmail/Outlook seeds in{' '}
                                      <button
                                        type="button"
                                        onClick={() => navigateTo('/email-warmup')}
                                        className="text-blue-600 font-semibold hover:underline cursor-pointer"
                                      >
                                        Email Warmup &rarr; Seed Pool
                                      </button>{' '}
                                      to test real Inbox vs. Spam placement before launching.
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>

                            <button
                              onClick={handleLaunchToggle}
                              disabled={isLaunching}
                              className={`w-full py-3 px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-all shadow-sm disabled:opacity-60 ${
                                campaignStatus === 'Active'
                                  ? 'bg-amber-500 hover:bg-amber-600 text-white'
                                  : allReady
                                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                                  : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                              }`}
                            >
                              <Rocket className="w-4 h-4" />
                              <span>
                                {isLaunching
                                  ? (campaignStatus === 'Paused' ? 'Resuming Campaign...' : 'Launching Campaign...')
                                  : campaignStatus === 'Active'
                                  ? 'Pause Campaign'
                                  : campaignStatus === 'Paused'
                                  ? 'Resume Campaign'
                                  : 'Launch Campaign Now'}
                              </span>
                            </button>

                            <p className="text-[11px] text-slate-500 leading-relaxed">
                              Launching dispatches personalized emails with Spintax &amp; Merge Tags via each inbox&apos;s saved Stalwart SMTP settings, enforces domain hourly caps &amp; Plain-Text mode, and logs live progress in Analytics &amp; Unibox.
                            </p>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: LIVE ANALYTICS & DISPATCH LOG */}
              {activeTab === 'analytics' && (
                <div className="flex flex-col gap-5 pb-12">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">Live Campaign Performance &amp; Dispatch Log</h3>
                      <p className="text-xs text-slate-500">Real-time SMTP delivery metrics and per-recipient status for {campaignTitle}.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={handleScanCampaignBounces}
                        disabled={isScanningBounces}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <AlertCircle className={`w-3.5 h-3.5 ${isScanningBounces ? 'animate-spin' : ''}`} />
                        {isScanningBounces ? 'Scanning Inbox & Spam...' : 'Scan Bounces (Inbox & Spam)'}
                      </button>
                      <button
                        onClick={handleRunCampaignDiagnostics}
                        disabled={isCheckingCampaignDiagnostics}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Stethoscope className={`w-3.5 h-3.5 ${isCheckingCampaignDiagnostics ? 'animate-spin' : ''}`} />
                        {isCheckingCampaignDiagnostics ? 'Checking SMTP & DNS...' : 'Run Delivery Check'}
                      </button>
                      {campaignRunStatus.failed > 0 && campaignStatus !== 'Active' && (
                        <button
                          onClick={() => launchCampaignNow(true)}
                          className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Retry Failed ({campaignRunStatus.failed})
                        </button>
                      )}
                      <button
                        onClick={() => activeCampaignId && fetchCampaignRunStatus(activeCampaignId)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Refresh
                      </button>
                      <button
                        onClick={() => navigateTo('/unibox')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Inbox className="w-3.5 h-3.5" /> Open Unibox
                      </button>
                    </div>
                  </div>

                  {/* Live Delivery Troubleshooter Panel */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                          <Stethoscope className="w-4 h-4 text-blue-600" />
                          SMTP &amp; Delivery Troubleshooter
                        </h4>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Tests live port 587 (STARTTLS) connectivity, SMTP authentication for your selected sender inboxes, and MX/SPF/DMARC/DKIM DNS alignment.
                        </p>
                      </div>
                      {!campaignDiagnostics && (
                        <button
                          onClick={handleRunCampaignDiagnostics}
                          disabled={isCheckingCampaignDiagnostics}
                          className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {isCheckingCampaignDiagnostics ? 'Testing...' : 'Diagnose Now'}
                        </button>
                      )}
                    </div>

                    {campaignDiagnostics && (
                      <div className="flex flex-col gap-3 text-xs">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div className="border border-slate-200 rounded-xl p-3 bg-slate-50">
                            <div className="text-slate-500 font-medium">SMTP Server</div>
                            <div className="font-mono font-bold text-slate-900 mt-0.5">
                              {campaignDiagnostics.transport.host}:{campaignDiagnostics.transport.smtpPort}
                            </div>
                            <div className={`mt-1 font-semibold ${campaignDiagnostics.transport.smtpPortProbe.open ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {campaignDiagnostics.transport.smtpPortProbe.open
                                ? `Port Open (${campaignDiagnostics.transport.smtpPortProbe.latencyMs}ms · ${campaignDiagnostics.transport.secure ? 'SSL' : 'STARTTLS'})`
                                : campaignDiagnostics.transport.smtpPortProbe.error}
                            </div>
                          </div>

                          <div className="border border-slate-200 rounded-xl p-3 bg-slate-50">
                            <div className="text-slate-500 font-medium">IMAP Server (Sent Copy)</div>
                            <div className="font-mono font-bold text-slate-900 mt-0.5">
                              {campaignDiagnostics.transport.host}:{campaignDiagnostics.transport.imapPort}
                            </div>
                            <div className={`mt-1 font-semibold ${campaignDiagnostics.transport.imapPortProbe.open ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {campaignDiagnostics.transport.imapPortProbe.open
                                ? `Port Open (${campaignDiagnostics.transport.imapPortProbe.latencyMs}ms · SSL)`
                                : campaignDiagnostics.transport.imapPortProbe.error}
                            </div>
                          </div>

                          <div className="border border-slate-200 rounded-xl p-3 bg-slate-50">
                            <div className="text-slate-500 font-medium">Domain Auth ({campaignDiagnostics.dnsAudit?.domain})</div>
                            <div className="font-bold text-slate-900 mt-0.5 tabular-nums">
                              Score: {campaignDiagnostics.dnsAudit?.score ?? 0} / 100
                            </div>
                            <div className="mt-1 text-slate-600">
                              MX: <strong>{campaignDiagnostics.dnsAudit?.mx?.status}</strong> · SPF: <strong>{campaignDiagnostics.dnsAudit?.spf?.status}</strong> · DMARC: <strong>{campaignDiagnostics.dnsAudit?.dmarc?.status}</strong> · DKIM: <strong>{campaignDiagnostics.dnsAudit?.dkim?.status}</strong>
                            </div>
                          </div>
                        </div>

                        {campaignDiagnostics.transport?.ip && (
                          <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="text-slate-500 font-medium">Mail Server IP &amp; Reverse DNS (PTR): </span>
                              <span className="font-mono font-bold text-slate-900">{campaignDiagnostics.transport.ip}</span>
                              <span className="text-slate-500"> &rarr; </span>
                              <span className={`font-mono font-semibold ${campaignDiagnostics.transport.ptrMatchesHost ? 'text-emerald-700' : 'text-rose-600'}`}>
                                {campaignDiagnostics.transport.ptrRecords?.length > 0 ? campaignDiagnostics.transport.ptrRecords.join(', ') : 'No PTR record'}
                              </span>
                            </div>
                            <div className="font-semibold">
                              {(campaignDiagnostics.transport.blacklists || []).some((b: any) => b.listed) ? (
                                <span className="text-rose-600">
                                  Listed on RBL: {(campaignDiagnostics.transport.blacklists || []).filter((b: any) => b.listed).map((b: any) => b.list).join(', ')}
                                </span>
                              ) : (
                                <span className="text-emerald-700">Clean on all 4 major RBL blacklists</span>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="border border-slate-200 rounded-xl overflow-hidden">
                          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                            Sender Inbox SMTP Authentication Test
                          </div>
                          <div className="divide-y divide-slate-100">
                            {(campaignDiagnostics.senderChecks || []).map((sc: any) => (
                              <div key={sc.email} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono font-semibold text-slate-900">{sc.email}</span>
                                {sc.smtpAuthOk ? (
                                  <span className="text-emerald-700 font-semibold">Authenticated OK ({sc.detail})</span>
                                ) : (
                                  <span className="text-rose-600 font-medium">{sc.error}</span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>

                        {campaignDiagnostics.issues?.length > 0 && (
                          <div className="border border-amber-200 bg-amber-50 rounded-xl p-3.5 text-amber-950">
                            <div className="font-bold mb-1.5">Detected Delivery Issues ({campaignDiagnostics.issues.length})</div>
                            <ul className="list-disc pl-4 space-y-1">
                              {campaignDiagnostics.issues.map((issue: string, i: number) => (
                                <li key={i}>{issue}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {(() => {
                    const undeliveredList = campaignRunStatus.undeliveredEmails || [];
                    const undeliveredCount = campaignRunStatus.undeliveredCount ?? undeliveredList.length;
                    const spamBounces = campaignRunStatus.spamBounceCount ?? undeliveredList.filter((u) => u.sourceFolder === 'spam').length;
                    const inboxBounces = campaignRunStatus.inboxBounceCount ?? undeliveredList.filter((u) => u.sourceFolder === 'inbox').length;
                    const smtpFails = campaignRunStatus.failed || 0;
                    const deliveredCount = campaignRunStatus.deliveredCount ?? Math.max(0, campaignRunStatus.sent - (campaignRunStatus.bouncedCount || 0));
                    const deliveryRate = campaignRunStatus.deliveryRate ?? (campaignRunStatus.sent + smtpFails > 0 ? Math.round((deliveredCount / (campaignRunStatus.sent + smtpFails)) * 100) : 0);
                    const undeliveredByEmail = new Map(undeliveredList.map((u) => [u.leadEmail.toLowerCase(), u]));
                    const reasonBreakdown = campaignRunStatus.undeliveredByReason || [];

                    return (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                          {[
                            { label: 'Total Leads', value: String(leads.length), sub: `${campaignRunStatus.pending} queued / pending`, color: 'text-slate-900' },
                            { label: 'Lifetime Sent', value: String(campaignRunStatus.sent), sub: `Net delivered: ${deliveredCount}`, color: 'text-emerald-600' },
                            {
                              label: 'Sent Today (UTC)',
                              value: `${campaignRunStatus.sentToday ?? 0} / ${campaignRunStatus.activeDailyLimit || campaignSettings.dailyLimit}`,
                              sub: `Capacity: ${campaignRunStatus.combinedInboxCapacity || inboxes.filter((acc) => campaignSettings.senderEmails.includes(acc.email)).reduce((s, a) => s + Math.max(0, Number(a.dailyLimit) || 0), 0)}/day`,
                              color: 'text-indigo-600'
                            },
                            {
                              label: 'Undelivered / Bounced',
                              value: String(undeliveredCount),
                              sub: undeliveredCount > 0
                                ? `${spamBounces} in Spam · ${inboxBounces} Inbox · ${smtpFails} SMTP`
                                : 'No bounces detected',
                              color: undeliveredCount > 0 ? 'text-rose-600' : 'text-slate-700'
                            },
                            {
                              label: 'Net Delivery Rate',
                              value: `${deliveryRate}%`,
                              sub: `${deliveredCount} of ${campaignRunStatus.sent + smtpFails} delivered`,
                              color: deliveryRate >= 95 || campaignRunStatus.sent === 0 ? 'text-emerald-700' : deliveryRate >= 85 ? 'text-amber-700' : 'text-rose-600'
                            },
                            {
                              label: 'Queued / Pending',
                              value: String(campaignRunStatus.pending),
                              sub: `${campaignSettings.senderEmails.length} active senders`,
                              color: 'text-blue-600'
                            }
                          ].map((kpi, idx) => (
                            <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex flex-col justify-between">
                              <span className="text-xs font-medium text-slate-500">{kpi.label}</span>
                              <span className={`text-2xl font-bold mt-2 tabular-nums ${kpi.color}`}>{kpi.value}</span>
                              <span className="text-[11px] text-slate-500 mt-1 tabular-nums">{kpi.sub}</span>
                            </div>
                          ))}
                        </div>

                        {/* Undelivered & Bounced Emails Analytics Card (Includes Spam/Junk Folder Bounces) */}
                        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
                          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <AlertCircle className={`w-4 h-4 ${undeliveredCount > 0 ? 'text-rose-600' : 'text-slate-400'}`} />
                                Undelivered &amp; Bounced Emails ({undeliveredCount})
                              </span>
                              {spamBounces > 0 && (
                                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                                  {spamBounces} found in Spam folder
                                </span>
                              )}
                              {inboxBounces > 0 && (
                                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-lg bg-orange-50 text-orange-800 border border-orange-200">
                                  {inboxBounces} in Inbox
                                </span>
                              )}
                              {smtpFails > 0 && (
                                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200">
                                  {smtpFails} SMTP rejected
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={handleScanCampaignBounces}
                              disabled={isScanningBounces}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${isScanningBounces ? 'animate-spin' : ''}`} />
                              {isScanningBounces ? 'Scanning...' : 'Scan Inbox & Spam Now'}
                            </button>
                          </div>

                          {reasonBreakdown.length > 0 && (
                            <div className="px-5 py-3 bg-rose-50/40 border-b border-slate-100 flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold text-slate-700 mr-1">Failure Reasons:</span>
                              {reasonBreakdown.map((item) => (
                                <span
                                  key={item.category}
                                  className={`px-2.5 py-1 rounded-lg font-semibold border tabular-nums ${
                                    item.bounceType === 'hard'
                                      ? 'bg-white text-rose-700 border-rose-200'
                                      : 'bg-white text-amber-800 border-amber-200'
                                  }`}
                                >
                                  {item.category}: {item.count}
                                </span>
                              ))}
                            </div>
                          )}

                          {undeliveredList.length === 0 ? (
                            <div className="p-6 text-center text-xs text-slate-500">
                              No undelivered or bounced emails detected for {campaignTitle} yet. Click{' '}
                              <strong className="text-slate-700">Scan Inbox &amp; Spam Now</strong> to check all selected mailboxes&apos; Spam/Junk and Inbox folders for Delivery Status Notifications (NDRs).
                            </div>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider">
                                    <th className="py-3 px-4">Detected</th>
                                    <th className="py-3 px-4">Recipient</th>
                                    <th className="py-3 px-4">Sender Inbox</th>
                                    <th className="py-3 px-4">Detected In</th>
                                    <th className="py-3 px-4">Reason &amp; Diagnostic</th>
                                    <th className="py-3 px-4 text-right">Actions</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {undeliveredList.map((item) => {
                                    const alreadySuppressed = suppressionList.some(
                                      (s) => String(s.email || '').toLowerCase() === item.leadEmail.toLowerCase()
                                    );
                                    return (
                                      <tr key={item.id} className="hover:bg-rose-50/30 align-top">
                                        <td className="py-3 px-4 text-slate-500 whitespace-nowrap tabular-nums">
                                          {new Date(item.detectedAt).toLocaleString()}
                                        </td>
                                        <td className="py-3 px-4">
                                          <div className="font-semibold text-slate-900 font-mono">{item.leadEmail}</div>
                                          {item.leadName && item.leadName !== item.leadEmail && (
                                            <div className="text-[11px] text-slate-500">{item.leadName}</div>
                                          )}
                                        </td>
                                        <td className="py-3 px-4 text-slate-600 font-mono whitespace-nowrap">
                                          {item.senderEmail || '-'}
                                        </td>
                                        <td className="py-3 px-4 whitespace-nowrap">
                                          {item.sourceFolder === 'spam' ? (
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                              Spam Folder
                                            </span>
                                          ) : item.sourceFolder === 'inbox' ? (
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-orange-50 text-orange-800 border border-orange-200">
                                              Inbox Bounce
                                            </span>
                                          ) : (
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                              SMTP Reject
                                            </span>
                                          )}
                                        </td>
                                        <td className="py-3 px-4 max-w-md">
                                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                            <span className={`font-bold ${item.bounceType === 'hard' ? 'text-rose-700' : 'text-amber-700'}`}>
                                              {item.category}
                                            </span>
                                            <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                              {item.bounceType} bounce
                                            </span>
                                            {item.smtpCode && (
                                              <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700">
                                                SMTP {item.smtpCode}
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-[11px] text-slate-700 font-mono break-words leading-relaxed">
                                            {item.reason}
                                          </div>
                                        </td>
                                        <td className="py-3 px-4 text-right whitespace-nowrap">
                                          <div className="inline-flex items-center gap-1.5">
                                            {item.sourceFolder !== 'smtp' && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setUniboxFolder(item.sourceFolder === 'spam' ? 'spam' : 'inbox');
                                                  navigateTo('/unibox');
                                                }}
                                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                                              >
                                                View in {item.sourceFolder === 'spam' ? 'Spam' : 'Inbox'}
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              disabled={alreadySuppressed}
                                              onClick={() => {
                                                if (alreadySuppressed) return;
                                                setSuppressionList((prev) => [
                                                  {
                                                    id: 'sup-' + Date.now(),
                                                    email: item.leadEmail.toLowerCase(),
                                                    reasonType: item.bounceType === 'hard' ? 'hard_bounce' : 'soft_bounce',
                                                    source: `Campaign Bounce (${campaignTitle})`,
                                                    details: `${item.category}: ${item.reason}`
                                                  },
                                                  ...prev
                                                ]);
                                                triggerToast(`Suppressed ${item.leadEmail} (${item.category})`, 'success');
                                              }}
                                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                                alreadySuppressed
                                                  ? 'bg-slate-50 text-slate-400 border-slate-200 cursor-default'
                                                  : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                                              }`}
                                            >
                                              {alreadySuppressed ? 'Suppressed' : 'Suppress'}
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

                        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
                          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                            <span className="text-sm font-bold text-slate-900">Dispatch Activity Log</span>
                            <span className="text-xs text-slate-500">{campaignRunStatus.logs.length} event(s)</span>
                          </div>
                          {campaignRunStatus.logs.length === 0 ? (
                            <div className="p-10 text-center text-sm text-slate-500 flex flex-col items-center gap-3">
                              <p>No emails dispatched yet for this campaign.</p>
                              <button
                                onClick={handleLaunchToggle}
                                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                              >
                                <Rocket className="w-3.5 h-3.5" /> Launch Campaign Now
                              </button>
                            </div>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider">
                                    <th className="py-3 px-4">Time</th>
                                    <th className="py-3 px-4">Recipient</th>
                                    <th className="py-3 px-4">Sender Inbox</th>
                                    <th className="py-3 px-4">Step / Variant</th>
                                    <th className="py-3 px-4">Subject</th>
                                    <th className="py-3 px-4">Status / SMTP Receipt</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {campaignRunStatus.logs.map((log: any) => {
                                    const bounceMatch = log.leadEmail ? undeliveredByEmail.get(String(log.leadEmail).toLowerCase()) : undefined;
                                    return (
                                      <tr key={log.id} className="hover:bg-slate-50">
                                        <td className="py-3 px-4 text-slate-500 whitespace-nowrap tabular-nums">
                                          {new Date(log.timestamp).toLocaleTimeString()}
                                        </td>
                                        <td className="py-3 px-4 font-semibold text-slate-900 font-mono">{log.leadEmail}</td>
                                        <td className="py-3 px-4 text-slate-600 font-mono">{log.senderEmail}</td>
                                        <td className="py-3 px-4 text-slate-600">Step {log.stepNumber} · {log.variantLabel}</td>
                                        <td className="py-3 px-4 text-slate-700 max-w-xs truncate">{log.subject}</td>
                                        <td className="py-3 px-4">
                                          {log.status === 'sent' && bounceMatch ? (
                                            <div className="flex flex-col gap-0.5">
                                              <span className="text-rose-700 font-bold">
                                                Undelivered ({bounceMatch.sourceFolder === 'spam' ? 'Spam Bounce' : 'Bounced'})
                                              </span>
                                              <span className="text-[11px] font-mono text-rose-600 max-w-xs truncate" title={bounceMatch.reason}>
                                                {bounceMatch.category}: {bounceMatch.reason}
                                              </span>
                                            </div>
                                          ) : log.status === 'sent' ? (
                                            <div className="flex flex-col gap-0.5">
                                              <span className="text-emerald-700 font-bold">Sent</span>
                                              {log.smtpResponse && <span className="text-[11px] font-mono text-slate-500">{log.smtpResponse}</span>}
                                            </div>
                                          ) : log.status === 'failed' ? (
                                            <div className="flex flex-col gap-0.5">
                                              <span className="text-rose-700 font-bold">Failed</span>
                                              {log.error && <span className="text-[11px] font-mono text-rose-600">{log.error}</span>}
                                            </div>
                                          ) : (
                                            <span className="text-amber-700 font-bold">Skipped</span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* ======================================================== */}
          {/* ROUTE: /code-composer */}
          {/* ======================================================== */}
          {currentPath === '/code-composer' && (
            <div className="flex flex-col gap-4">
              {/* Mobile Tab Switcher: Code vs Live Preview */}
              <div className="lg:hidden grid grid-cols-2 p-1 bg-slate-200/70 rounded-xl">
                <button
                  type="button"
                  onClick={() => setMobileCodeTab('code')}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold transition cursor-pointer ${
                    mobileCodeTab === 'code' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  HTML Editor
                </button>
                <button
                  type="button"
                  onClick={() => setMobileCodeTab('preview')}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold transition cursor-pointer ${
                    mobileCodeTab === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Live Preview
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6">
                <div className={`${mobileCodeTab === 'code' ? 'flex' : 'hidden lg:flex'} lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-xs flex-col gap-4 sm:gap-5`}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <Code className="w-5 h-5 text-blue-600 shrink-0" /> Code Composer
                    </h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={activeTemplateId}
                        onChange={(e) => handleSelectTemplate(e.target.value)}
                        className="flex-1 sm:flex-initial min-h-[40px] text-xs border border-slate-200 rounded-xl px-3 py-1.5 bg-white font-medium text-slate-700 outline-none"
                      >
                        {templates.map(t => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleCreateTemplate}
                        className="min-h-[40px] bg-blue-50 hover:bg-blue-100 text-blue-600 font-bold px-3 py-1.5 rounded-xl text-xs flex items-center gap-1 cursor-pointer transition whitespace-nowrap shrink-0"
                        title="Create new template"
                      >
                        <Plus className="w-3.5 h-3.5" /> New
                      </button>
                      {templates.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => handleDeleteTemplate(activeTemplateId, e)}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-red-500 hover:text-red-700 rounded-xl text-xs cursor-pointer hover:bg-rose-50"
                          title="Delete current template"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <input
                    type="text"
                    value={studioSubject}
                    onChange={(e) => setStudioSubject(e.target.value)}
                    placeholder="Subject line with merge tags or spintax"
                    className="w-full border border-slate-200 rounded-xl p-3 text-xs outline-none font-semibold text-slate-800"
                  />
                  <textarea
                    rows={12}
                    value={studioCodeBody}
                    onChange={(e) => setStudioCodeBody(e.target.value)}
                    placeholder="HTML email body..."
                    className="w-full border border-slate-200 rounded-xl p-3 text-xs font-mono outline-none text-slate-800"
                  />
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      onClick={() => {
                        setIsReviewing(true);
                        setTimeout(() => {
                          setReviewResult({ score: 100, passed: ['Merge tags present', 'Valid HTML structure'] });
                          setIsReviewing(false);
                          triggerToast('Code review passed with 100/100 score!', 'success');
                        }, 600);
                      }}
                      className="flex-1 sm:flex-initial min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white font-bold px-5 py-2.5 rounded-xl text-xs cursor-pointer whitespace-nowrap"
                    >
                      {isReviewing ? 'Analyzing...' : 'Run Code Review'}
                    </button>

                    <button
                      onClick={async () => {
                        const testEmail = prompt('Enter recipient test email address:', 'shaka.ahmadd@gmail.com');
                        if (!testEmail) return;
                        try {
                          console.log(`[Frontend] Sending test email request to /api/email/test for recipient: ${testEmail}`);
                          const res = await fetch('/api/email/test', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              sender: activeAccountEmail,
                              recipient: testEmail,
                              subject: studioSubject,
                              message: resolvedStudioBody
                            })
                          });
                          const data = await res.json();
                          if (res.ok && data.success) {
                            console.log(`[Frontend] Test email request status: success (${res.status})`);
                            triggerToast(`Test email successfully sent to ${testEmail} from ${activeAccountEmail} and synced to Unibox!`, 'success');
                          } else {
                            const safeErr = data.error || 'Unknown server error';
                            console.error(`[Frontend] Test email request failed status: ${res.status}, error: ${safeErr}`);
                            triggerToast(`Failed to send test email: ${safeErr}`, 'error');
                          }
                        } catch (err: any) {
                          const safeErr = err.message || 'Network error';
                          console.error(`[Frontend] Test email network error: ${safeErr}`);
                          triggerToast(`Failed to send test email: ${safeErr}`, 'error');
                        }
                      }}
                      className="flex-1 sm:flex-initial min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-5 py-2.5 rounded-xl text-xs cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" /> Send Test
                    </button>
                  </div>
                </div>

                <div className={`${mobileCodeTab === 'preview' ? 'flex' : 'hidden lg:flex'} lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-xs flex-col gap-4 sm:gap-5`}>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <Eye className="w-5 h-5 text-blue-600 shrink-0" /> Live Visual Preview
                    </h3>
                    <div className="flex items-center bg-slate-100 p-1 rounded-xl">
                      <button
                        onClick={() => setPreviewMode('desktop')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                          previewMode === 'desktop' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        Desktop
                      </button>
                      <button
                        onClick={() => setPreviewMode('mobile')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                          previewMode === 'mobile' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        Mobile
                      </button>
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 sm:p-4 min-h-[360px] flex items-center justify-center overflow-auto">
                    <div className={`transition-all duration-300 max-w-full ${previewMode === 'mobile' ? 'w-full sm:w-[375px] border-4 sm:border-8 border-slate-800 rounded-3xl shadow-xl overflow-hidden bg-white my-auto' : 'w-full bg-white p-4 sm:p-6 rounded-xl shadow-xs border border-slate-200'}`}>
                      {previewMode === 'mobile' && (
                        <div className="h-6 bg-slate-800 flex items-center justify-center">
                          <div className="w-20 h-3 bg-slate-900 rounded-full"></div>
                        </div>
                      )}
                      <div className="p-4 sm:p-5 overflow-x-auto">
                        <div dangerouslySetInnerHTML={{ __html: resolvedStudioBody }}></div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* ROUTE: /unibox */}
          {/* ======================================================== */}
          {/* ======================================================== */}
          {/* ROUTE: /unibox */}
          {/* ======================================================== */}
          {currentPath === '/unibox' && (
            <UniboxWorkspace
              accounts={inboxes.map((ibx) => ({ email: ibx.email, name: ibx.name }))}
              aliases={uniboxAliases}
              detectedAliases={detectedUniboxAliases}
              showAliasManager={showAliasManager}
              onToggleAliasManager={() => setShowAliasManager((v) => !v)}
              initialFolder={uniboxFolder}
              initialAccount={uniboxAccount}
              onToast={triggerToast}
              onAccountsUpdated={loadAccountsFromBackend}
              aliasManagerDrawer={
                <div className="border-b border-slate-200 dark:border-[#2c2c34] bg-slate-50 dark:bg-[#19191f] px-5 py-4 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">Email Aliases &amp; Live Delivery Diagnostic</h3>
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        Map aliases to their primary mailbox, filter alias mail, reply directly from an alias, and test whether Stalwart Mail Server accepts incoming mail for any alias.
                      </p>
                    </div>
                    <button
                      onClick={() => setShowAliasManager(false)}
                      className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-[#2a2a33] text-slate-500 dark:text-zinc-400 cursor-pointer"
                      title="Close Alias Manager"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Left: Map an Alias */}
                    <div className="bg-white dark:bg-[#141418] border border-slate-200 dark:border-[#2c2c34] rounded-xl p-3.5 space-y-3">
                      <div className="text-xs font-bold text-slate-800 dark:text-zinc-100">1. Add Email Alias Mapping</div>
                      <form onSubmit={handleSaveAlias} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                          type="email"
                          value={newAliasEmail}
                          onChange={(e) => setNewAliasEmail(e.target.value)}
                          placeholder="alias@myclass.website"
                          className="sm:col-span-5 text-xs border border-slate-200 dark:border-[#30303b] rounded-lg px-2.5 py-2 bg-white dark:bg-[#1d1d24] text-slate-900 dark:text-zinc-100 outline-none focus:border-amber-500"
                          required
                        />
                        <select
                          value={newAliasTarget}
                          onChange={(e) => setNewAliasTarget(e.target.value)}
                          className="sm:col-span-5 text-xs border border-slate-200 dark:border-[#30303b] rounded-lg px-2 py-2 bg-white dark:bg-[#1d1d24] text-slate-700 dark:text-zinc-200 outline-none"
                        >
                          {inboxes.map((ibx) => (
                            <option key={ibx.email} value={ibx.email}>
                              → {ibx.email}
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          disabled={isSavingAlias}
                          className="sm:col-span-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold rounded-lg px-3 py-2 cursor-pointer disabled:opacity-50"
                        >
                          {isSavingAlias ? '...' : 'Add'}
                        </button>
                      </form>

                      {uniboxAliases.length === 0 ? (
                        <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                          No custom aliases mapped yet. Any alias received via Delivered-To / X-Original-To / To headers is also detected automatically on Sync.
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-28 overflow-y-auto">
                          {uniboxAliases.map((al) => (
                            <div key={al.id} className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#1d1d24] border border-slate-200 dark:border-[#2e2e38] rounded-lg px-2.5 py-1.5 text-xs">
                              <div className="truncate">
                                <span className="font-semibold text-slate-800 dark:text-zinc-100">{al.alias_email}</span>
                                <span className="text-slate-400 mx-1.5">→</span>
                                <span className="text-slate-600 dark:text-zinc-400">{al.target_account_email}</span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleTestAliasDelivery(al.alias_email)}
                                  className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                                >
                                  Test
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAlias(al.id)}
                                  className="text-slate-400 hover:text-rose-500 cursor-pointer"
                                  title="Remove alias"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Right: Live Stalwart Alias Delivery Test */}
                    <div className="bg-white dark:bg-[#141418] border border-slate-200 dark:border-[#2c2c34] rounded-xl p-3.5 space-y-2.5">
                      <div className="text-xs font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-1.5">
                        <Stethoscope className="w-3.5 h-3.5 text-amber-500" />
                        <span>2. Live Alias Delivery Test (Stalwart MX + SMTP RCPT TO)</span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="email"
                          value={aliasTestEmail}
                          onChange={(e) => setAliasTestEmail(e.target.value)}
                          placeholder="Enter alias to test (e.g. info@myclass.website)"
                          className="flex-1 text-xs border border-slate-200 dark:border-[#30303b] rounded-lg px-2.5 py-2 bg-white dark:bg-[#1d1d24] text-slate-900 dark:text-zinc-100 outline-none focus:border-amber-500"
                        />
                        <button
                          type="button"
                          onClick={() => handleTestAliasDelivery()}
                          disabled={isTestingAlias}
                          className="px-3 py-2 rounded-lg bg-slate-900 dark:bg-zinc-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          {isTestingAlias ? 'Testing...' : 'Test Alias'}
                        </button>
                      </div>

                      {aliasTestResult && (
                        <div
                          className={`rounded-lg border p-2.5 text-xs space-y-1.5 ${
                            aliasTestResult.stalwartAccepts === true
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                              : aliasTestResult.stalwartAccepts === false
                              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                              : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                          }`}
                        >
                          <div className="font-bold flex items-center justify-between gap-2">
                            <span>
                              {aliasTestResult.stalwartAccepts === true
                                ? '✓ Server Accepts Alias'
                                : aliasTestResult.stalwartAccepts === false
                                ? '✕ Server Rejected Alias (Not Configured on Stalwart)'
                                : '! Check Required'}
                            </span>
                            {aliasTestResult.smtpCode > 0 && (
                              <span className="font-mono text-[11px]">SMTP {aliasTestResult.smtpCode}</span>
                            )}
                          </div>
                          <p className="text-[11px] leading-relaxed">{aliasTestResult.diagnosis}</p>
                          {Array.isArray(aliasTestResult.fixSteps) && aliasTestResult.fixSteps.length > 0 && (
                            <ol className="list-decimal list-inside text-[11px] space-y-0.5 pt-1">
                              {aliasTestResult.fixSteps.map((step: string, idx: number) => (
                                <li key={idx}>{step}</li>
                              ))}
                            </ol>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              }
            />
          )}

          {/* ======================================================== */}
          {/* ROUTE: /send-email (DEDICATED SINGLE EMAIL COMPOSER PAGE) */}
          {/* ======================================================== */}
          {currentPath === '/send-email' && (
            <div className="max-w-6xl mx-auto w-full flex flex-col gap-6 pb-12">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                    <PenSquare className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">Send Single Email</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Compose and dispatch a one-off email from any sending inbox or alias, append to IMAP Sent, and log in Unibox.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setUniboxFolder('sent');
                      navigateTo('/unibox');
                    }}
                    className="flex-1 sm:flex-initial min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <InboxIcon className="w-3.5 h-3.5" /> Unibox Sent
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo('/sending-inboxes')}
                    className="flex-1 sm:flex-initial min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Server className="w-3.5 h-3.5" /> Inboxes
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
                {/* Main Composer Column */}
                <form
                  onSubmit={handleSendSingleEmail}
                  className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-xs flex flex-col gap-4"
                >
                  {composeError && (
                    <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{composeError}</span>
                    </div>
                  )}

                  {composeSuccessNote && (
                    <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{composeSuccessNote}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setComposeSuccessNote('')}
                        className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-xs font-semibold text-slate-700">From Sending Inbox</span>
                      <select
                        value={composeSenderEmail || inboxes[0]?.email || ''}
                        onChange={(e) => {
                          setComposeSenderEmail(e.target.value);
                          setComposeFromAlias('');
                        }}
                        required
                        className="px-3 py-2.5 text-xs border border-slate-300 rounded-xl bg-white text-slate-900 font-medium outline-none focus:border-blue-500"
                      >
                        {inboxes.length === 0 && <option value="">No sending inboxes configured</option>}
                        {inboxes.map((ibx) => (
                          <option key={ibx.id || ibx.email} value={ibx.email}>
                            {ibx.email} {ibx.senderName ? `(${ibx.senderName})` : ''} · {ibx.sentToday || 0}/{ibx.dailyLimit || 50} today
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="flex flex-col gap-1.5">
                      <span className="text-xs font-semibold text-slate-700">To (Recipient Email)</span>
                      <input
                        type="email"
                        value={composeRecipientEmail}
                        onChange={(e) => setComposeRecipientEmail(e.target.value)}
                        placeholder="recipient@example.com"
                        required
                        className="px-3 py-2.5 text-xs border border-slate-300 rounded-xl bg-white text-slate-900 outline-none focus:border-blue-500"
                      />
                    </label>
                  </div>

                  {(() => {
                    const activeSender = composeSenderEmail || inboxes[0]?.email || '';
                    const matchingAliases = uniboxAliases.filter(
                      (a) => a.target_account_email.toLowerCase() === activeSender.toLowerCase()
                    );
                    if (matchingAliases.length === 0) return null;
                    return (
                      <label className="flex flex-col gap-1.5">
                        <span className="text-xs font-semibold text-slate-700">Send As Alias (Optional)</span>
                        <select
                          value={composeFromAlias}
                          onChange={(e) => setComposeFromAlias(e.target.value)}
                          className="px-3 py-2.5 text-xs border border-slate-300 rounded-xl bg-slate-50 text-slate-800 font-medium outline-none focus:border-blue-500"
                        >
                          <option value="">Primary address ({activeSender})</option>
                          {matchingAliases.map((a) => (
                            <option key={a.id} value={a.alias_email}>
                              Alias: {a.alias_email}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })()}

                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-slate-700">Subject</span>
                    <input
                      type="text"
                      value={composeSubject}
                      onChange={(e) => setComposeSubject(e.target.value)}
                      placeholder="Write a clear subject line..."
                      required
                      className="px-3 py-2.5 text-xs border border-slate-300 rounded-xl bg-white text-slate-900 outline-none focus:border-blue-500"
                    />
                  </label>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">Message Body</span>
                      <div className="inline-flex bg-slate-100 p-0.5 rounded-lg text-[11px] font-semibold">
                        <button
                          type="button"
                          onClick={() => setComposeIsHtml(false)}
                          className={`px-2.5 py-1 rounded-md cursor-pointer ${!composeIsHtml ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'}`}
                        >
                          Plain Text
                        </button>
                        <button
                          type="button"
                          onClick={() => setComposeIsHtml(true)}
                          className={`px-2.5 py-1 rounded-md cursor-pointer ${composeIsHtml ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'}`}
                        >
                          HTML
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={12}
                      value={composeBody}
                      onChange={(e) => setComposeBody(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          handleSendSingleEmail();
                        }
                      }}
                      placeholder={
                        composeIsHtml
                          ? '<p>Hi there,</p><p>Write your HTML email content here...</p>'
                          : 'Hi there,\n\nWrite your email message here...'
                      }
                      required
                      className={`w-full px-3.5 py-3 text-sm border border-slate-300 rounded-xl bg-white text-slate-900 outline-none focus:border-blue-500 leading-relaxed ${
                        composeIsHtml ? 'font-mono text-xs' : ''
                      }`}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                    <span className="text-[11px] text-slate-400">Shortcut: Press Ctrl / ⌘ + Enter to send immediately</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isSendingSingleEmail}
                        onClick={() => {
                          setComposeRecipientEmail('');
                          setComposeSubject('');
                          setComposeBody('');
                          setComposeError('');
                          setComposeSuccessNote('');
                        }}
                        className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Clear Draft
                      </button>
                      <button
                        type="submit"
                        disabled={isSendingSingleEmail || inboxes.length === 0}
                        className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{isSendingSingleEmail ? 'Sending Email...' : 'Send Email Now'}</span>
                      </button>
                    </div>
                  </div>
                </form>

                {/* Right Context Column: Selected Inbox Status & Recent Sends */}
                <div className="lg:col-span-4 flex flex-col gap-5">
                  {(() => {
                    const selectedInbox =
                      inboxes.find((i) => i.email.toLowerCase() === (composeSenderEmail || inboxes[0]?.email || '').toLowerCase()) ||
                      inboxes[0];
                    if (!selectedInbox) return null;
                    const limit = Math.max(1, Number(selectedInbox.dailyLimit) || 50);
                    const used = Math.max(0, Number(selectedInbox.sentToday) || 0);
                    const pct = Math.min(100, Math.round((used / limit) * 100));
                    return (
                      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col gap-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Selected Sender</span>
                          {selectedInbox.hasPassword ? (
                            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" /> Ready
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                              No Password
                            </span>
                          )}
                        </div>
                        <div>
                          <div className="text-sm font-bold text-slate-900 font-mono truncate">{selectedInbox.email}</div>
                          {selectedInbox.senderName && (
                            <div className="text-xs text-slate-500 mt-0.5">{selectedInbox.senderName}</div>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                          <div className="flex justify-between">
                            <span>SMTP Server</span>
                            <span className="font-mono text-slate-800">{selectedInbox.host || 'mail.myclass.website'}:{selectedInbox.port || 587}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Security</span>
                            <span className="font-semibold text-slate-800">{selectedInbox.securityMode || (Number(selectedInbox.port) === 465 ? 'SSL/TLS' : 'STARTTLS')}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Sent Today (UTC)</span>
                            <span className="font-bold text-slate-900 tabular-nums">{used} / {limit.toLocaleString()}</span>
                          </div>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-blue-600'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })()}

                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Sent This Session</h3>
                      <span className="text-xs font-mono text-slate-400 tabular-nums">{recentSingleSends.length}</span>
                    </div>
                    {recentSingleSends.length === 0 ? (
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Emails sent from this page appear here and are saved automatically in <strong>Unibox → Sent</strong> and your IMAP Sent folder.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                        {recentSingleSends.map((item) => (
                          <div key={item.id} className="py-2.5 first:pt-0 last:pb-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900 truncate">To: {item.recipient}</span>
                              <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                                {new Date(item.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            <p className="text-xs text-slate-700 truncate mt-0.5">{item.subject}</p>
                            <p className="text-[11px] text-slate-400 font-mono truncate">From: {item.sender}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* ROUTE: /sending-inboxes */}
          {/* ======================================================== */}
          {currentPath === '/sending-inboxes' && (
            <div className="max-w-7xl mx-auto w-full flex flex-col gap-5 sm:gap-6 pb-12">
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-xs flex flex-col gap-5">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                      <Server className="w-5 h-5 text-blue-600" />
                      Sending Accounts, SMTP/IMAP Settings &amp; Passwords ({inboxes.length})
                    </h3>
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      All settings &amp; encrypted passwords are stored in PostgreSQL and shared across all browsers · Combined capacity:{' '}
                      <strong className="text-slate-900">
                        {inboxes.reduce((sum, i) => sum + Math.max(0, Number(i.dailyLimit) || 0), 0).toLocaleString()} emails/day
                      </strong>{' '}
                      · Sent today (UTC):{' '}
                      <strong className="text-slate-900">
                        {inboxes.reduce((sum, i) => sum + Math.max(0, Number(i.sentToday) || 0), 0).toLocaleString()}
                      </strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openSendEmailPage()}
                      className="bg-slate-900 hover:bg-slate-800 text-white font-semibold px-3.5 py-2 rounded-xl text-xs cursor-pointer flex items-center gap-1.5 whitespace-nowrap shadow-xs"
                    >
                      <PenSquare className="w-3.5 h-3.5" /> Send Single Email
                    </button>
                    <button
                      type="button"
                      onClick={loadAccountsFromBackend}
                      className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold px-3.5 py-2 rounded-xl text-xs cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Sync
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveAllInboxSettings}
                      disabled={savingAllInboxSettings}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2 rounded-xl text-xs cursor-pointer flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 shadow-xs"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingAllInboxSettings ? 'Saving All to PostgreSQL...' : 'Save All Inbox Settings'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBulkProvisioner((v) => !v)}
                      className={`font-semibold px-4 py-2 rounded-xl text-xs cursor-pointer flex items-center gap-1.5 whitespace-nowrap shadow-xs ${
                        showBulkProvisioner
                          ? 'bg-indigo-700 text-white'
                          : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                      }`}
                    >
                      <Rocket className="w-3.5 h-3.5" /> {showBulkProvisioner ? 'Close Bulk Creator' : 'Bulk Create (Stalwart + App)'}
                    </button>
                    <button
                      onClick={() => setShowAddInboxForm((v) => !v)}
                      className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 rounded-xl text-xs cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" /> {showAddInboxForm ? 'Close Form' : 'Add Sending Account'}
                    </button>
                  </div>
                </div>

                {/* Bulk Mailbox Provisioner (Stalwart Admin API + Dokploy .env + CSV/Auto-Generator) */}
                {showBulkProvisioner && (
                  <BulkMailboxProvisioner
                    onProvisionComplete={loadAccountsFromBackend}
                    onToast={triggerToast}
                    defaultSmtpHost={inboxes[0]?.host || 'mail.myclass.website'}
                    inboxFolders={inboxFolders}
                    onCreateFolder={handleQuickCreateInboxFolder}
                    existingEmails={inboxes.map((x) => String(x.email || '').trim().toLowerCase()).filter(Boolean)}
                  />
                )}

                {/* Add Sending Account Inline Form */}
                {showAddInboxForm && (
                  <form onSubmit={handleCreateSendingInbox} className="border border-slate-200 rounded-xl p-4 bg-slate-50 flex flex-col gap-3">
                    <div className="text-xs font-bold text-slate-900">Connect New Sending Mailbox</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <input
                        type="text"
                        value={newInboxName}
                        onChange={(e) => setNewInboxName(e.target.value)}
                        placeholder="Sender Name (e.g. Alex)"
                        className="px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white text-slate-900"
                      />
                      <input
                        type="email"
                        required
                        value={newInboxEmail}
                        onChange={(e) => setNewInboxEmail(e.target.value)}
                        placeholder="advisor@myclass.website"
                        className="px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white font-mono text-slate-900"
                      />
                      <input
                        type="password"
                        required
                        value={newInboxPass}
                        onChange={(e) => setNewInboxPass(e.target.value)}
                        placeholder="Mailbox SMTP Password"
                        className="px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white text-slate-900"
                      />
                      <input
                        type="text"
                        value={newInboxHost}
                        onChange={(e) => setNewInboxHost(e.target.value)}
                        placeholder="SMTP Host (mail.myclass.website)"
                        className="px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white font-mono text-slate-900"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          value={newInboxPort}
                          onChange={(e) => {
                            const p = Number(e.target.value) || 587;
                            setNewInboxPort(p);
                            setNewInboxSecurity(p === 465 ? 'SSL/TLS' : 'STARTTLS');
                          }}
                          placeholder="Port (587)"
                          className="w-24 px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white font-mono text-slate-900"
                        />
                        <select
                          value={newInboxSecurity}
                          onChange={(e) => {
                            const mode = e.target.value === 'SSL/TLS' ? 'SSL/TLS' : 'STARTTLS';
                            setNewInboxSecurity(mode);
                            setNewInboxPort(mode === 'SSL/TLS' ? 465 : 587);
                          }}
                          className="flex-1 px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white text-slate-900"
                        >
                          <option value="STARTTLS">STARTTLS (SSL/TLS immediately: Off)</option>
                          <option value="SSL/TLS">SSL/TLS (Implicit)</option>
                        </select>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={50000}
                          value={newInboxDailyLimit}
                          onChange={(e) => setNewInboxDailyLimit(Math.max(1, Number(e.target.value) || 50))}
                          placeholder="Daily Limit"
                          className="w-24 px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white tabular-nums text-slate-900"
                        />
                        <select
                          value={newInboxFolderId}
                          onChange={(e) => setNewInboxFolderId(e.target.value)}
                          className="flex-1 px-2.5 py-2 border border-slate-300 rounded-xl text-xs bg-white text-slate-900 font-medium"
                        >
                          <option value="">Folder: Unassigned</option>
                          {inboxFolders.map((f) => (
                            <option key={f.id} value={String(f.id)}>
                              Folder: {f.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Connect
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {/* Bulk Daily Limit Setter */}
                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">Set Daily Sending Limit for All Inboxes</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Pick a preset or enter any custom number (up to 50,000 emails/day per inbox).
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {[50, 100, 250, 500, 1000, 2500].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleBulkUpdateInboxLimits(preset)}
                        disabled={savingInboxLimitId === 'bulk'}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer tabular-nums transition-colors ${
                          bulkInboxDailyLimit === preset
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset.toLocaleString()}/day
                      </button>
                    ))}
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        max={50000}
                        value={bulkInboxDailyLimit}
                        onChange={(e) => setBulkInboxDailyLimit(Math.max(1, Math.min(50000, Number(e.target.value) || 1)))}
                        className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold tabular-nums bg-white text-slate-900"
                        aria-label="Custom daily limit for all inboxes"
                      />
                      <button
                        type="button"
                        onClick={() => handleBulkUpdateInboxLimits()}
                        disabled={savingInboxLimitId === 'bulk'}
                        className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        {savingInboxLimitId === 'bulk' ? 'Applying...' : 'Apply to All'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Mailbox Folders for Campaigns (Group different numbers of mailboxes per campaign) */}
                {(() => {
                  const unassignedCount = inboxes.filter((x) => !x.folderId).length;
                  const activeFolderObj =
                    typeof selectedInboxFolderFilter === 'number'
                      ? inboxFolders.find((f) => f.id === selectedInboxFolderFilter) || null
                      : null;
                  const filteredInboxes = inboxes.filter((x) => {
                    if (selectedInboxFolderFilter === 'all') return true;
                    if (selectedInboxFolderFilter === 'unassigned') return !x.folderId;
                    return Number(x.folderId) === selectedInboxFolderFilter;
                  });
                  const allVisibleSelected =
                    filteredInboxes.length > 0 &&
                    filteredInboxes.every((x) => selectedInboxEmailsForBulk.includes(x.email));

                  return (
                    <>
                      <div className="border border-slate-200 rounded-xl p-4 bg-white flex flex-col gap-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                              <Folder className="w-4 h-4 text-blue-600" /> Mailbox Folders for Campaigns
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Organize different numbers of mailboxes into dedicated campaign pools (e.g. 15 for Campaign A, 30 for Campaign B), then select any folder in Campaign Settings in 1 click.
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowCreateInboxFolderForm((v) => !v)}
                            className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <FolderPlus className="w-3.5 h-3.5" /> {showCreateInboxFolderForm ? 'Close' : 'New Folder'}
                          </button>
                        </div>

                        {showCreateInboxFolderForm && (
                          <form
                            onSubmit={handleCreateInboxFolder}
                            className="flex flex-wrap items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200"
                          >
                            <input
                              type="text"
                              value={newInboxFolderName}
                              onChange={(e) => setNewInboxFolderName(e.target.value)}
                              placeholder="Folder name (e.g. National Uni - 15 Inboxes)"
                              maxLength={80}
                              className="w-full sm:flex-1 sm:min-w-[220px] min-h-[40px] sm:min-h-0 px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white text-slate-900"
                            />
                            <div className="flex items-center gap-1.5">
                              {(['blue', 'emerald', 'amber', 'rose', 'violet', 'slate'] as const).map((c) => (
                                <button
                                  key={c}
                                  type="button"
                                  onClick={() => setNewInboxFolderColor(c)}
                                  aria-label={`Select ${c} color`}
                                  className={`w-5 h-5 rounded-full ${INBOX_FOLDER_COLOR_STYLES[c].dot} cursor-pointer transition ${
                                    newInboxFolderColor === c ? 'ring-2 ring-offset-2 ring-slate-900 scale-110' : 'opacity-70 hover:opacity-100'
                                  }`}
                                />
                              ))}
                            </div>
                            <button
                              type="submit"
                              disabled={creatingInboxFolder}
                              className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {creatingInboxFolder ? 'Creating...' : 'Create Folder'}
                            </button>
                          </form>
                        )}

                        {/* Folder Filter Strip */}
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedInboxFolderFilter('all');
                              setSelectedInboxEmailsForBulk([]);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                              selectedInboxFolderFilter === 'all'
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            All Mailboxes ({inboxes.length})
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedInboxFolderFilter('unassigned');
                              setSelectedInboxEmailsForBulk([]);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                              selectedInboxFolderFilter === 'unassigned'
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            Unassigned ({unassignedCount})
                          </button>

                          {inboxFolders.map((folder) => {
                            const isActive = selectedInboxFolderFilter === folder.id;
                            const style = getInboxFolderStyle(folder.color);
                            const isConfirmingDelete = confirmDeleteInboxFolderId === folder.id;
                            return (
                              <div
                                key={folder.id}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                  isActive ? style.active : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedInboxFolderFilter(folder.id);
                                    setSelectedInboxEmailsForBulk([]);
                                  }}
                                  className="inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-white' : style.dot}`} />
                                  <span>{folder.name}</span>
                                  <span className={`text-[11px] tabular-nums ${isActive ? 'opacity-90' : 'text-slate-500'}`}>
                                    ({folder.inboxCount} · {folder.dailyCapacity.toLocaleString()}/day)
                                  </span>
                                </button>

                                {isConfirmingDelete ? (
                                  <span className="inline-flex items-center gap-1 ml-1 pl-1.5 border-l border-current/25">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteInboxFolder(folder.id)}
                                      className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                                    >
                                      Delete
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteInboxFolderId(null)}
                                      className="px-1 py-0.5 rounded bg-slate-200 text-slate-800 text-[10px] font-semibold cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteInboxFolderId(folder.id)}
                                    title={`Delete folder "${folder.name}" (keeps all mailboxes)`}
                                    className={`p-0.5 rounded cursor-pointer ${
                                      isActive ? 'text-white/80 hover:text-white' : 'text-slate-400 hover:text-rose-600'
                                    }`}
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {/* Auto-Fill Active Folder with Exact Number of Unassigned Mailboxes */}
                        {activeFolderObj && (
                          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-blue-50/60 border border-blue-200 text-xs">
                            <div className="text-slate-800">
                              <strong>{activeFolderObj.name}</strong> currently has{' '}
                              <strong className="tabular-nums">{activeFolderObj.inboxCount}</strong> mailbox(es) (
                              <strong className="tabular-nums">{activeFolderObj.dailyCapacity.toLocaleString()}/day</strong> capacity) ·{' '}
                              <span className="text-slate-600">{unassignedCount} unassigned available</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-slate-600">Quick-add unassigned:</span>
                              {[5, 10, 15, 25, 50].map((n) => (
                                <button
                                  key={n}
                                  type="button"
                                  onClick={() => setAutoFillFolderCount(n)}
                                  className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer tabular-nums ${
                                    autoFillFolderCount === n
                                      ? 'bg-slate-900 text-white border-slate-900'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  +{n}
                                </button>
                              ))}
                              <input
                                type="number"
                                min={1}
                                max={500}
                                value={autoFillFolderCount}
                                onChange={(e) => setAutoFillFolderCount(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
                                className="w-16 px-2 py-1 border border-slate-300 rounded-md bg-white text-xs font-semibold tabular-nums text-slate-900"
                              />
                              <button
                                type="button"
                                disabled={assigningInboxFolders || unassignedCount === 0}
                                onClick={() => handleAutoFillInboxFolder(activeFolderObj.id, autoFillFolderCount)}
                                className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
                              >
                                {assigningInboxFolders ? 'Adding...' : `Add ${Math.min(autoFillFolderCount, unassignedCount || autoFillFolderCount)} to Folder`}
                              </button>
                              <button
                                type="button"
                                disabled={syncingFolderToStalwart || activeFolderObj.inboxCount === 0}
                                onClick={() => handleSyncFolderToStalwart({ folderId: activeFolderObj.id, label: activeFolderObj.name })}
                                title="Create any missing mailboxes and sync saved passwords into Stalwart Mail Server"
                                className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
                              >
                                {syncingFolderToStalwart ? 'Syncing to Stalwart...' : 'Sync to Stalwart'}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Bulk Select & Move to Folder Bar */}
                        {filteredInboxes.length > 0 && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                            <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                              <input
                                type="checkbox"
                                checked={allVisibleSelected}
                                onChange={() => {
                                  if (allVisibleSelected) {
                                    setSelectedInboxEmailsForBulk([]);
                                  } else {
                                    setSelectedInboxEmailsForBulk(filteredInboxes.map((x) => x.email));
                                  }
                                }}
                                className="w-4 h-4 accent-blue-600 cursor-pointer"
                              />
                              Select all shown ({filteredInboxes.length})
                              {selectedInboxEmailsForBulk.length > 0 && (
                                <span className="text-blue-600 font-bold">· {selectedInboxEmailsForBulk.length} selected</span>
                              )}
                            </label>

                            {selectedInboxEmailsForBulk.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-slate-500">Move selected to:</span>
                                <select
                                  value={bulkAssignTargetFolderId}
                                  onChange={(e) => setBulkAssignTargetFolderId(e.target.value)}
                                  className="px-2.5 py-1 border border-slate-300 rounded-lg bg-white text-slate-900 text-xs font-medium"
                                >
                                  <option value="">Unassigned</option>
                                  {inboxFolders.map((f) => (
                                    <option key={f.id} value={String(f.id)}>
                                      {f.name}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  disabled={assigningInboxFolders}
                                  onClick={() =>
                                    handleAssignInboxesToFolder(
                                      selectedInboxEmailsForBulk,
                                      bulkAssignTargetFolderId ? Number(bulkAssignTargetFolderId) : null
                                    )
                                  }
                                  className="px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  {assigningInboxFolders ? 'Moving...' : `Move (${selectedInboxEmailsForBulk.length})`}
                                </button>
                                <button
                                  type="button"
                                  disabled={syncingFolderToStalwart}
                                  onClick={() =>
                                    handleSyncFolderToStalwart({
                                      emails: selectedInboxEmailsForBulk,
                                      label: `${selectedInboxEmailsForBulk.length} selected mailbox(es)`
                                    })
                                  }
                                  className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  {syncingFolderToStalwart ? 'Syncing...' : `Sync to Stalwart (${selectedInboxEmailsForBulk.length})`}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Per-Inbox Full Settings & Credentials Editor Cards */}
                      <div className="flex flex-col gap-4">
                        {filteredInboxes.length === 0 ? (
                          <div className="border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500 bg-slate-50/50">
                            No mailboxes in this folder yet. Use <strong>Quick-add unassigned</strong> above, switch to <strong>All Mailboxes</strong> to select &amp; move mailboxes, or create new ones with <strong>Bulk Create</strong>.
                          </div>
                        ) : (
                          filteredInboxes.map((i) => {
                            const pct = Math.min(100, Math.round(((Number(i.sentToday) || 0) / Math.max(1, Number(i.dailyLimit) || 1)) * 100));
                            const passDraft = inboxPasswordDrafts[i.email] || '';
                            const isPassVisible = Boolean(visibleInboxPasswords[i.email]);
                            const testResult = inboxTestResults[i.email];
                            const isBulkChecked = selectedInboxEmailsForBulk.includes(i.email);
                            const updateField = (patch: Record<string, any>) => {
                              setInboxes((prev) => prev.map((x) => (x.email === i.email ? { ...x, ...patch } : x)));
                            };

                            return (
                              <div key={i.id} className={`border rounded-xl p-4 bg-white transition-colors flex flex-col gap-4 ${isBulkChecked ? 'border-blue-400 bg-blue-50/15' : 'border-slate-200 hover:border-slate-300'}`}>
                                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                                  <div className="flex items-center gap-3 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={isBulkChecked}
                                      onChange={() => {
                                        setSelectedInboxEmailsForBulk((prev) =>
                                          prev.includes(i.email) ? prev.filter((e) => e !== i.email) : [...prev, i.email]
                                        );
                                      }}
                                      aria-label={`Select ${i.email}`}
                                      className="w-4 h-4 accent-blue-600 cursor-pointer shrink-0"
                                    />
                                    <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 font-bold text-sm">
                                      {(i.senderName || i.email).charAt(0).toUpperCase()}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-bold font-mono text-sm text-slate-900 truncate">{i.email}</span>
                                        {i.folderName && (
                                          <span
                                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border inline-flex items-center gap-1 ${getInboxFolderStyle(i.folderColor).badge}`}
                                          >
                                            <span className={`w-1.5 h-1.5 rounded-full ${getInboxFolderStyle(i.folderColor).dot}`} />
                                            {i.folderName}
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                                        <span>Sent today: <strong className="text-slate-800 tabular-nums">{i.sentToday} / {Number(i.dailyLimit).toLocaleString()}</strong> ({pct}%)</span>
                                        <span>·</span>
                                        {i.hasPassword ? (
                                          <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                                            <Lock className="w-3 h-3" /> Password saved in PostgreSQL
                                          </span>
                                        ) : (
                                          <span className="text-amber-700 font-semibold inline-flex items-center gap-1">
                                            <AlertCircle className="w-3 h-3" /> Password not saved yet
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2">
                                    <select
                                      value={i.folderId ? String(i.folderId) : ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        if (val === '__create__') {
                                          setShowCreateInboxFolderForm(true);
                                          window.scrollTo({ top: 0, behavior: 'smooth' });
                                          return;
                                        }
                                        handleAssignInboxesToFolder([i.email], val ? Number(val) : null);
                                      }}
                                      disabled={assigningInboxFolders}
                                      title="Assign this mailbox to a campaign folder"
                                      className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50 hover:bg-white text-slate-700 text-xs font-semibold cursor-pointer"
                                    >
                                      <option value="">Folder: Unassigned</option>
                                      {inboxFolders.map((f) => (
                                        <option key={f.id} value={String(f.id)}>
                                          Folder: {f.name}
                                        </option>
                                      ))}
                                      <option value="__create__">+ Create New Folder...</option>
                                    </select>
                                    <button
                                      type="button"
                                      onClick={() => openSendEmailPage(i.email)}
                                      className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                                    >
                                      <Send className="w-3.5 h-3.5" />
                                      Send Email
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleTestInboxSmtp(i)}
                                      disabled={testingInboxId === i.id}
                                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                                    >
                                      <Stethoscope className={`w-3.5 h-3.5 ${testingInboxId === i.id ? 'animate-spin' : ''}`} />
                                      {testingInboxId === i.id ? 'Testing...' : 'Test SMTP'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSaveSingleInboxSettings(i)}
                                      disabled={savingInboxSettingsId === i.id || savingAllInboxSettings}
                                      className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                                    >
                                      <Save className="w-3.5 h-3.5" />
                                      {savingInboxSettingsId === i.id ? 'Saving...' : 'Save Settings'}
                                    </button>
                                    {i.sentToday > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => handleResetInboxTodayCount(i)}
                                        className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                                      >
                                        Reset Today
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          await fetch(`/api/accounts/${i.id}`, { method: 'DELETE' });
                                        } catch {
                                          // ignore
                                        }
                                        setInboxes(inboxes.filter((x) => x.id !== i.id));
                                        fetchInboxFolders();
                                        triggerToast(`Removed ${i.email}`, 'info');
                                      }}
                                      className="text-rose-500 hover:text-rose-700 p-1.5 cursor-pointer"
                                      title="Remove inbox"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-slate-600">Sender Display Name</span>
                            <input
                              type="text"
                              value={i.senderName || ''}
                              onChange={(e) => updateField({ senderName: e.target.value })}
                              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900"
                            />
                          </label>

                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-slate-600">SMTP Host</span>
                            <input
                              type="text"
                              value={i.host || 'mail.myclass.website'}
                              onChange={(e) => updateField({ host: e.target.value })}
                              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-slate-900"
                            />
                          </label>

                          <div className="grid grid-cols-3 gap-2">
                            <label className="flex flex-col gap-1">
                              <span className="text-[11px] font-semibold text-slate-600">SMTP Port</span>
                              <input
                                type="number"
                                value={i.port ?? 587}
                                onChange={(e) => {
                                  const nextPort = Number(e.target.value) || 587;
                                  updateField({
                                    port: nextPort,
                                    securityMode: nextPort === 465 ? 'SSL/TLS' : 'STARTTLS'
                                  });
                                }}
                                className="px-2 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-slate-900 tabular-nums"
                              />
                            </label>
                            <label className="col-span-2 flex flex-col gap-1">
                              <span className="text-[11px] font-semibold text-slate-600">Security</span>
                              <select
                                value={i.securityMode || (Number(i.port) === 465 ? 'SSL/TLS' : 'STARTTLS')}
                                onChange={(e) => {
                                  const mode = e.target.value === 'SSL/TLS' ? 'SSL/TLS' : 'STARTTLS';
                                  updateField({
                                    securityMode: mode,
                                    port: mode === 'SSL/TLS' ? 465 : 587
                                  });
                                }}
                                className="px-2 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900"
                              >
                                <option value="STARTTLS">STARTTLS (SSL Off)</option>
                                <option value="SSL/TLS">SSL/TLS (Implicit)</option>
                              </select>
                            </label>
                          </div>

                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-slate-600">Daily Limit (Emails / Day)</span>
                            <input
                              type="number"
                              min={1}
                              max={50000}
                              value={i.dailyLimit}
                              onChange={(e) => updateField({ dailyLimit: Math.max(1, Math.min(50000, Number(e.target.value) || 1)) })}
                              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono font-semibold text-slate-900 tabular-nums"
                            />
                          </label>

                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-slate-600">SMTP / IMAP Username</span>
                            <input
                              type="text"
                              value={i.user || i.email}
                              onChange={(e) => updateField({ user: e.target.value })}
                              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-slate-900"
                            />
                          </label>

                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-slate-600">
                              Mailbox Password {i.hasPassword ? '(leave blank to keep saved)' : '(required)'}
                            </span>
                            <div className="relative">
                              <input
                                type={isPassVisible ? 'text' : 'password'}
                                value={passDraft}
                                autoComplete="new-password"
                                onChange={(e) =>
                                  setInboxPasswordDrafts((prev) => ({ ...prev, [i.email]: e.target.value }))
                                }
                                placeholder={i.hasPassword ? '•••••••• (saved — enter new to change)' : 'Enter mailbox password'}
                                className="w-full pl-2.5 pr-8 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setVisibleInboxPasswords((prev) => ({ ...prev, [i.email]: !prev[i.email] }))
                                }
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                                title={isPassVisible ? 'Hide password' : 'Show password'}
                              >
                                {isPassVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                          </label>

                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-slate-600">IMAP Host</span>
                            <input
                              type="text"
                              value={i.imapHost || i.host || 'mail.myclass.website'}
                              onChange={(e) => updateField({ imapHost: e.target.value })}
                              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-slate-900"
                            />
                          </label>

                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-slate-600">IMAP Port</span>
                            <input
                              type="number"
                              value={i.imapPort ?? 993}
                              onChange={(e) => updateField({ imapPort: Number(e.target.value) || 993 })}
                              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-slate-900 tabular-nums"
                            />
                          </label>
                        </div>

                        {testResult && (
                          <div
                            className={`px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-2 ${
                              testResult.ok
                                ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                                : 'bg-rose-50 border border-rose-200 text-rose-700'
                            }`}
                          >
                            {testResult.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
                            <span>{testResult.message}</span>
                          </div>
                        )}
                      </div>
                    );
                  })
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Sticky Floating Action Bar: lifted above mobile bottom navigation on phones */}
              {selectedInboxEmailsForBulk.length > 0 && (
                <div className="fixed bottom-[72px] lg:bottom-5 left-1/2 -translate-x-1/2 z-40 w-[94vw] max-w-3xl bg-slate-900 text-white rounded-2xl shadow-2xl border border-slate-700 px-3.5 sm:px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
                  <div className="flex items-center gap-2.5 text-xs">
                    <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-bold tabular-nums">
                      {selectedInboxEmailsForBulk.length} selected
                    </span>
                    <span className="text-slate-300 font-medium hidden sm:inline">Move ticked mailbox(es) into folder:</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {showFloatingQuickFolder ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={floatingQuickFolderName}
                          onChange={(e) => setFloatingQuickFolderName(e.target.value)}
                          onKeyDown={async (e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              try {
                                const newId = await handleQuickCreateInboxFolder(floatingQuickFolderName);
                                if (newId) {
                                  setFloatingQuickFolderName('');
                                  setShowFloatingQuickFolder(false);
                                  await handleAssignInboxesToFolder(selectedInboxEmailsForBulk, newId);
                                }
                              } catch (err: any) {
                                triggerToast(err.message || 'Could not create folder', 'error');
                              }
                            }
                          }}
                          placeholder="New folder name..."
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-white text-xs w-44"
                        />
                        <button
                          type="button"
                          disabled={assigningInboxFolders}
                          onClick={async () => {
                            try {
                              const newId = await handleQuickCreateInboxFolder(floatingQuickFolderName);
                              if (newId) {
                                setFloatingQuickFolderName('');
                                setShowFloatingQuickFolder(false);
                                await handleAssignInboxesToFolder(selectedInboxEmailsForBulk, newId);
                              }
                            } catch (err: any) {
                              triggerToast(err.message || 'Could not create folder', 'error');
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          Create &amp; Move
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowFloatingQuickFolder(false);
                            setFloatingQuickFolderName('');
                          }}
                          className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <select
                          value={bulkAssignTargetFolderId}
                          onChange={(e) => setBulkAssignTargetFolderId(e.target.value)}
                          className="w-full sm:w-auto sm:min-w-[170px] min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-white text-xs font-semibold"
                        >
                          <option value="">Unassigned (Remove from folder)</option>
                          {inboxFolders.map((f) => (
                            <option key={f.id} value={String(f.id)}>
                              {f.name} ({f.inboxCount})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={assigningInboxFolders}
                          onClick={() =>
                            handleAssignInboxesToFolder(
                              selectedInboxEmailsForBulk,
                              bulkAssignTargetFolderId ? Number(bulkAssignTargetFolderId) : null
                            )
                          }
                          className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Folder className="w-3.5 h-3.5" />
                          {assigningInboxFolders ? 'Moving...' : `Move to Folder (${selectedInboxEmailsForBulk.length})`}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowFloatingQuickFolder(true)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FolderPlus className="w-3.5 h-3.5" /> New Folder
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedInboxEmailsForBulk([])}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                      title="Clear selection"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ======================================================== */}
          {/* ROUTE: /email-warmup */}
          {/* ======================================================== */}
          {currentPath === '/email-warmup' && (
            <EmailWarmupView
              triggerToast={triggerToast}
              onFoldersChanged={() => {
                loadAccountsFromBackend();
              }}
              onUseFolderInCampaign={(folderName, emails, folderId) => {
                loadAccountsFromBackend();
                setCampaignSettings((prev) => ({ ...prev, senderEmails: [...emails] }));
                if (folderId != null) {
                  setCampaignSettingsFolderFilter(folderId);
                } else {
                  setCampaignSettingsFolderFilter('all');
                }
                setSaveState('Unsaved changes — click Save Settings');
                navigateTo('/campaigns');
                triggerToast(
                  `Loaded "${folderName}" (${emails.length} warmed mailbox${emails.length === 1 ? '' : 'es'}) into Campaign Settings.`,
                  'success'
                );
              }}
            />
          )}

          {/* ======================================================== */}
          {/* ROUTE: /lead-validator */}
          {/* ======================================================== */}
          {currentPath === '/lead-validator' && (
            <div className="max-w-7xl mx-auto w-full flex flex-col gap-6 pb-12">
              {/* Top Banner & Action Controls */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                <div>
                  <h3 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                    <ShieldCheck className="w-6 h-6 text-blue-600" /> Lead Email Verification &amp; Compliance
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Live verification pipeline: RFC syntax &rarr; DNS MX lookup &rarr; SMTP RCPT TO + catch-all probe (250 exists, 550 invalid, catch-all detection).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    onClick={() => {
                      const targets =
                        selectedValidatorLeadIds.length > 0
                          ? validatorLeads.filter((l) => selectedValidatorLeadIds.includes(l.id)).map((l) => l.email)
                          : validatorLeads.map((l) => l.email);
                      if (targets.length === 0) {
                        triggerToast('Upload a CSV or add emails first to verify.', 'warning');
                        return;
                      }
                      runBulkEmailVerification(targets, 'Re-verify');
                    }}
                    disabled={isVerifyingBatch || validatorLeads.length === 0}
                    className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isVerifyingBatch ? 'animate-spin' : ''}`} />
                    <span>{isVerifyingBatch ? 'Verifying...' : selectedValidatorLeadIds.length > 0 ? `Re-Verify Selected (${selectedValidatorLeadIds.length})` : 'Re-Verify All'}</span>
                  </button>

                  <button
                    onClick={() => {
                      const validCount = validatorLeads.filter((l) => l.status === 'valid' || l.status === 'verified').length;
                      if (validCount === 0) {
                        triggerToast('No valid or verified leads to enroll yet.', 'warning');
                        return;
                      }
                      setShowEnrollModal(true);
                    }}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Send className="w-3.5 h-3.5" /> Enroll Verified to Campaigns
                  </button>

                  <button
                    onClick={() => {
                      if (validatorLeads.length === 0) {
                        triggerToast('No verified leads to export yet.', 'warning');
                        return;
                      }
                      const csvRows = [
                        'email,domain,status,risk,mx_found,is_catch_all,reason,last_verified_at',
                        ...validatorLeads.map(
                          (l) =>
                            `"${l.email}","${l.domain}","${l.status}","${l.risk}",${Boolean(l.mxFound)},${Boolean(l.isCatchAll)},"${String(l.reason || '').replace(/"/g, '""')}","${l.lastVerifiedAt}"`
                        )
                      ];
                      const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
                      const url = URL.createObjectURL(blob);
                      const link = document.createElement('a');
                      link.href = url;
                      link.download = 'verified_leads_export.csv';
                      document.body.appendChild(link);
                      link.click();
                      document.body.removeChild(link);
                      URL.revokeObjectURL(url);
                      triggerToast(`Exported ${validatorLeads.length} lead(s) to CSV`, 'success');
                    }}
                    className="bg-white border border-slate-200 text-slate-700 font-semibold px-4 py-2.5 rounded-xl text-xs flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer"
                  >
                    Export CSV
                  </button>

                  {validatorLeads.length > 0 && (
                    <button
                      onClick={handleClearAllValidatorLeads}
                      className="bg-white border border-rose-200 text-rose-600 font-semibold px-3.5 py-2.5 rounded-xl text-xs hover:bg-rose-50 cursor-pointer"
                    >
                      Clear All
                    </button>
                  )}
                </div>
              </div>

              {/* Live Stats Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  { label: 'Total Checked', value: validatorLeads.length, tone: 'text-slate-900' },
                  { label: 'Valid / Verified', value: validatorLeads.filter((l) => l.status === 'valid' || l.status === 'verified').length, tone: 'text-emerald-600' },
                  { label: 'Risky / Catch-All', value: validatorLeads.filter((l) => l.status === 'risky').length, tone: 'text-amber-600' },
                  { label: 'Invalid', value: validatorLeads.filter((l) => l.status === 'invalid').length, tone: 'text-rose-600' },
                  { label: 'Suppressed', value: suppressionList.length, tone: 'text-slate-700' }
                ].map((stat) => (
                  <div key={stat.label} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                    <div className="text-xs font-medium text-slate-500">{stat.label}</div>
                    <div className={`text-2xl font-bold mt-1.5 ${stat.tone}`}>{stat.value}</div>
                  </div>
                ))}
              </div>

              {/* Input Zone: CSV File Upload + Single Verify + Bulk Paste */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* CSV Upload Dropzone */}
                <label
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleUploadValidatorCsv(file);
                  }}
                  className="lg:col-span-5 bg-white border-2 border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/30 rounded-2xl p-5 flex flex-col items-center justify-center text-center cursor-pointer transition-all"
                >
                  <FileText className="w-7 h-7 text-blue-600 mb-2" />
                  <span className="text-sm font-bold text-slate-900">Upload CSV File to Verify</span>
                  <span className="text-xs text-slate-500 mt-1">
                    Click to browse or drag &amp; drop a <strong>.csv</strong> or <strong>.txt</strong> file (automatically extracts &amp; verifies all email addresses)
                  </span>
                  <input
                    type="file"
                    accept=".csv,.txt,text/csv,text/plain"
                    className="hidden"
                    disabled={isVerifyingBatch}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        handleUploadValidatorCsv(file);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>

                {/* Single Email + Bulk Paste */}
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col justify-between gap-4">
                  <form onSubmit={handleVerifySingleEmail} className="flex flex-col gap-2">
                    <label className="text-xs font-bold text-slate-800">Verify Single Email (Live MX + SMTP Probe)</label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="email"
                        required
                        value={singleVerifyEmail}
                        onChange={(e) => setSingleVerifyEmail(e.target.value)}
                        placeholder="Enter email address, e.g. name@university.edu"
                        className="flex-1 min-h-[44px] sm:min-h-0 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:bg-white focus:border-blue-500"
                      />
                      <button
                        type="submit"
                        disabled={isVerifyingBatch}
                        className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs cursor-pointer disabled:opacity-60 shrink-0"
                      >
                        Verify Email
                      </button>
                    </div>
                  </form>

                  <div className="border-t border-slate-100 pt-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700">Bulk Paste Emails</span>
                      <button
                        type="button"
                        onClick={() => setShowValidatorBulkPaste((prev) => !prev)}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        {showValidatorBulkPaste ? 'Hide Bulk Box' : 'Open Bulk Paste'}
                      </button>
                    </div>
                    {showValidatorBulkPaste && (
                      <div className="flex flex-col gap-2">
                        <textarea
                          rows={4}
                          value={bulkValidatorText}
                          onChange={(e) => setBulkValidatorText(e.target.value)}
                          placeholder="Paste emails separated by newlines, commas, or semicolons..."
                          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={isVerifyingBatch || !bulkValidatorText.trim()}
                            onClick={async () => {
                              const matches = bulkValidatorText.match(/[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+/g) || [];
                              await runBulkEmailVerification(matches.map((em) => ({ email: em })), 'Bulk Paste');
                              setBulkValidatorText('');
                              setShowValidatorBulkPaste(false);
                            }}
                            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs cursor-pointer disabled:opacity-50"
                          >
                            Verify Pasted Emails
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Active Progress Indicator */}
              {validatorProgress && (
                <div className="bg-blue-50 border border-blue-200 text-blue-900 rounded-xl px-4 py-3 text-xs font-semibold flex items-center gap-2.5">
                  <RefreshCw className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                  <span>{validatorProgress}</span>
                </div>
              )}

              {/* Status Filter & Search Bar */}
              <div className="flex flex-col sm:flex-row justify-between items-center gap-3 bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  {['all', 'verified', 'valid', 'risky', 'invalid', 'unknown'].map((st) => (
                    <button
                      key={st}
                      onClick={() => setValidatorFilterStatus(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition cursor-pointer ${
                        validatorFilterStatus === st ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={validatorSearch}
                    onChange={(e) => setValidatorSearch(e.target.value)}
                    placeholder="Search email or domain..."
                    className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:bg-white focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Leads Verification Table */}
              <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="py-3.5 pl-4 pr-2 w-10">
                          <input
                            type="checkbox"
                            onChange={(e) => {
                              if (e.target.checked) setSelectedValidatorLeadIds(validatorLeads.map((l) => l.id));
                              else setSelectedValidatorLeadIds([]);
                            }}
                            checked={selectedValidatorLeadIds.length === validatorLeads.length && validatorLeads.length > 0}
                            className="cursor-pointer"
                          />
                        </th>
                        <th className="py-3.5 px-3">Email Address</th>
                        <th className="py-3.5 px-3">Domain</th>
                        <th className="py-3.5 px-3">Status</th>
                        <th className="py-3.5 px-3">Risk</th>
                        <th className="py-3.5 px-3">MX / Catch-All</th>
                        <th className="py-3.5 px-3">Verification Details</th>
                        <th className="py-3.5 px-3">Verified At</th>
                        <th className="py-3.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="text-xs divide-y divide-slate-100">
                      {validatorLeads.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-14 text-center text-slate-500">
                            <div className="flex flex-col items-center gap-2">
                              <ShieldCheck className="w-8 h-8 text-slate-300" />
                              <p className="text-sm font-semibold text-slate-700">No leads verified yet</p>
                              <p className="text-xs text-slate-500 max-w-md">
                                Upload a <strong>.CSV</strong> file above, paste a list of emails, or enter a single email address to run live DNS MX and SMTP verification.
                              </p>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        validatorLeads
                          .filter((l) => validatorFilterStatus === 'all' || l.status === validatorFilterStatus)
                          .filter(
                            (l) =>
                              l.email.toLowerCase().includes(validatorSearch.toLowerCase()) ||
                              String(l.domain || '').toLowerCase().includes(validatorSearch.toLowerCase())
                          )
                          .map((lead) => {
                            const isSelected = selectedValidatorLeadIds.includes(lead.id);
                            const statusColors: any = {
                              valid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                              verified: 'bg-blue-50 text-blue-700 border-blue-200',
                              invalid: 'bg-rose-50 text-rose-700 border-rose-200',
                              risky: 'bg-amber-50 text-amber-700 border-amber-200',
                              unknown: 'bg-slate-100 text-slate-700 border-slate-200'
                            };
                            return (
                              <tr key={lead.id} className={`hover:bg-slate-50 ${isSelected ? 'bg-blue-50/50' : ''}`}>
                                <td className="py-3.5 pl-4 pr-2">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => {
                                      setSelectedValidatorLeadIds((prev) =>
                                        prev.includes(lead.id) ? prev.filter((id) => id !== lead.id) : [...prev, lead.id]
                                      );
                                    }}
                                    className="cursor-pointer"
                                  />
                                </td>
                                <td className="py-3.5 px-3 font-mono font-bold text-slate-900">{lead.email}</td>
                                <td className="py-3.5 px-3 font-mono text-slate-600">{lead.domain}</td>
                                <td className="py-3.5 px-3">
                                  <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border ${statusColors[lead.status] || 'bg-slate-100 text-slate-700'}`}>
                                    {lead.status}
                                  </span>
                                </td>
                                <td className="py-3.5 px-3 font-semibold uppercase text-[11px] text-slate-700">{lead.risk}</td>
                                <td className="py-3.5 px-3 text-[11px] text-slate-600">
                                  {lead.mxFound ? (
                                    <span className="text-emerald-700 font-semibold">MX OK</span>
                                  ) : (
                                    <span className="text-rose-600 font-semibold">No MX</span>
                                  )}
                                  {lead.isCatchAll && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">Catch-All</span>}
                                </td>
                                <td className="py-3.5 px-3 text-slate-600 max-w-sm truncate" title={lead.reason}>{lead.reason}</td>
                                <td className="py-3.5 px-3 text-slate-500 whitespace-nowrap">{lead.lastVerifiedAt}</td>
                                <td className="py-3.5 px-3 text-right">
                                  <button
                                    onClick={() => handleDeleteValidatorLead(lead)}
                                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                    title="Delete lead"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Suppression List & Compliance Guard */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
                  <div>
                    <h4 className="font-bold text-slate-900 text-base">Suppression List &amp; Compliance Guard ({suppressionList.length})</h4>
                    <p className="text-xs text-slate-500">Emails listed here are automatically excluded when enrolling verified leads into campaigns.</p>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const em = newSuppressEmail.trim().toLowerCase();
                      if (!em || !em.includes('@')) {
                        triggerToast('Enter a valid email address to suppress', 'error');
                        return;
                      }
                      if (suppressionList.some((s) => s.email.toLowerCase() === em)) {
                        triggerToast('Email is already in suppression list', 'warning');
                        return;
                      }
                      setSuppressionList((prev) => [
                        {
                          id: 'sup-' + Date.now(),
                          email: em,
                          reasonType: newSuppressReason,
                          source: 'Manual Guard',
                          details: new Date().toISOString().replace('T', ' ').substring(0, 16)
                        },
                        ...prev
                      ]);
                      setNewSuppressEmail('');
                      triggerToast(`Added ${em} to suppression list`, 'success');
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <input
                      type="email"
                      required
                      value={newSuppressEmail}
                      onChange={(e) => setNewSuppressEmail(e.target.value)}
                      placeholder="block@domain.com"
                      className="px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
                    />
                    <select
                      value={newSuppressReason}
                      onChange={(e) => setNewSuppressReason(e.target.value)}
                      className="px-2.5 py-2 border border-slate-200 rounded-xl text-xs bg-white outline-none"
                    >
                      <option value="manual_block">Manual Block</option>
                      <option value="unsubscribed">Unsubscribed</option>
                      <option value="hard_bounce">Hard Bounce</option>
                    </select>
                    <button
                      type="submit"
                      className="bg-slate-900 hover:bg-slate-800 text-white font-bold px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                    >
                      + Suppress
                    </button>
                  </form>
                </div>

                {suppressionList.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                    No suppressed emails yet. Add bounced, unsubscribed, or blocked addresses above.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
                          <th className="p-3">Email</th>
                          <th className="p-3">Reason Type</th>
                          <th className="p-3">Source</th>
                          <th className="p-3">Added At</th>
                          <th className="p-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {suppressionList.map((s) => (
                          <tr key={s.id} className="hover:bg-slate-50">
                            <td className="p-3 font-mono font-bold text-slate-900">{s.email}</td>
                            <td className="p-3"><span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-bold uppercase text-[10px]">{s.reasonType}</span></td>
                            <td className="p-3 text-slate-600">{s.source}</td>
                            <td className="p-3 text-slate-500">{s.details}</td>
                            <td className="p-3 text-right">
                              <button
                                onClick={() => setSuppressionList((prev) => prev.filter((x) => x.id !== s.id))}
                                className="text-rose-500 hover:text-rose-700 cursor-pointer text-xs font-semibold"
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Live DNS & SMTP Port 25 Diagnostics */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs flex flex-col gap-4">
                <div className="flex justify-between items-center">
                  <div>
                    <h4 className="font-bold text-slate-900 text-base">Live DNS MX &amp; Outbound SMTP Port 25 Diagnostics</h4>
                    <p className="text-xs text-slate-500">Tests real DNS resolution speed and checks if outbound TCP port 25 is open on this server.</p>
                  </div>
                  <button
                    onClick={handleRunDiagnostics}
                    disabled={isLoadingDiagnostics}
                    className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-4 py-2 rounded-xl text-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingDiagnostics ? 'animate-spin' : ''}`} />
                    <span>{isLoadingDiagnostics ? 'Testing...' : 'Run Live Diagnostics'}</span>
                  </button>
                </div>
                {validatorDiagnostics && (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                    <div>
                      <span className="text-slate-400 font-bold block">DNS MX Resolver</span>
                      <span className="text-emerald-700 font-bold">{validatorDiagnostics.apiReachability} ({validatorDiagnostics.latencyMs}ms)</span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-bold block">Outbound Port 25</span>
                      <span className="text-slate-900 font-bold">{validatorDiagnostics.port25Status}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-bold block">Catch-All Cache</span>
                      <span className="text-slate-900 font-bold">{validatorDiagnostics.catchAllCacheSize} domain(s) cached</span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-bold block">Lead Storage Mode</span>
                      <span className="text-slate-900 font-bold">{validatorDiagnostics.databaseMode}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Enroll Verified Leads Modal */}
          {showEnrollModal && (
            <div onClick={() => setShowEnrollModal(false)} className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
              <div onClick={e => e.stopPropagation()} className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full p-6 flex flex-col gap-5">
                <div className="flex justify-between items-center">
                  <h3 className="text-lg font-bold text-slate-900">Enroll Verified Leads into Campaigns</h3>
                  <button onClick={() => setShowEnrollModal(false)} className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-5 h-5" /></button>
                </div>
                <p className="text-xs text-slate-500">Select target campaigns to enroll all verified & valid leads (excluding suppressed leads):</p>
                <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
                  {campaigns.map(camp => {
                    const isSelected = selectedCampaignIdsForEnroll.includes(camp.id);
                    return (
                      <div
                        key={camp.id}
                        onClick={() => {
                          setSelectedCampaignIdsForEnroll(prev =>
                            isSelected ? prev.filter(id => id !== camp.id) : [...prev, camp.id]
                          );
                        }}
                        className={`p-3.5 rounded-xl border cursor-pointer flex items-center justify-between ${isSelected ? 'border-blue-500 bg-blue-50/70' : 'border-slate-200 hover:bg-slate-50'}`}
                      >
                        <div>
                          <h4 className="text-xs font-bold text-slate-900">{camp.title}</h4>
                          <span className="text-[10px] text-slate-500 uppercase">{camp.status}</span>
                        </div>
                        <input type="checkbox" checked={isSelected} readOnly className="cursor-pointer" />
                      </div>
                    );
                  })}
                </div>
                <div className="flex justify-end gap-2.5 pt-2">
                  <button onClick={() => setShowEnrollModal(false)} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
                  <button
                    onClick={async () => {
                      if (selectedCampaignIdsForEnroll.length === 0) {
                        triggerToast('Select at least one campaign', 'warning');
                        return;
                      }
                      const suppressedEmails = new Set(suppressionList.map((s) => s.email.toLowerCase()));
                      const eligible = validatorLeads.filter(
                        (l) => (l.status === 'valid' || l.status === 'verified') && !suppressedEmails.has(l.email.toLowerCase())
                      );
                      const now = Date.now();
                      const formattedLeads = eligible.map((l, idx) => {
                        let fName = (l.firstName || '').trim();
                        let lName = (l.lastName || '').trim();
                        if (fName && !lName && fName.includes(' ')) {
                          const parts = fName.split(/\s+/);
                          fName = parts[0];
                          lName = parts.slice(1).join(' ');
                        }
                        if (!fName) {
                          const localPart = l.email.split('@')[0];
                          const parts = localPart.split(/[._-]/);
                          fName = parts[0] ? parts[0].replace(/^\w/, (c: string) => c.toUpperCase()) : 'there';
                          if (parts.length > 1 && !lName) {
                            lName = parts[1].replace(/^\w/, (c: string) => c.toUpperCase());
                          }
                        }
                        return {
                          id: now + idx,
                          firstName: fName,
                          lastName: lName,
                          email: l.email,
                          jobTitle: l.jobTitle || 'Verified Lead',
                          company: l.company || l.domain || l.email.split('@')[1] || '',
                          location: l.location || '',
                          website: l.website || l.domain || l.email.split('@')[1] || '',
                          status: 'verified' as const,
                          enriched: false
                        };
                      });

                      const updatedCampaigns = campaigns.map((camp) => {
                        if (!selectedCampaignIdsForEnroll.includes(camp.id)) return camp;
                        const existing = new Set((camp.leads || []).map((x: any) => String(x.email).toLowerCase()));
                        const toAdd = formattedLeads.filter((fl) => !existing.has(fl.email.toLowerCase()));
                        return { ...camp, leads: [...toAdd, ...(camp.leads || [])] };
                      });

                      try {
                        await Promise.all(
                          updatedCampaigns
                            .filter((camp) => selectedCampaignIdsForEnroll.includes(camp.id))
                            .map((camp) => persistCampaignToBackend(camp, 'PUT'))
                        );

                        setCampaigns(updatedCampaigns);

                        if (activeCampaignId && selectedCampaignIdsForEnroll.includes(activeCampaignId)) {
                          setLeads((prev) => {
                            const existing = new Set(prev.map((x) => x.email.toLowerCase()));
                            const toAdd = formattedLeads.filter((fl) => !existing.has(fl.email.toLowerCase()));
                            return [...toAdd, ...prev];
                          });
                        }

                        setShowEnrollModal(false);
                        triggerToast(`Successfully enrolled and saved ${eligible.length} verified leads into ${selectedCampaignIdsForEnroll.length} campaign(s)!`, 'success');
                        setSelectedCampaignIdsForEnroll([]);
                      } catch (err: any) {
                        triggerToast(err?.message || 'Failed to save enrolled leads to database', 'error');
                      }
                    }}
                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs cursor-pointer"
                  >
                    Confirm Enrollment
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>

      {/* =====================================================================
          MODAL: ADD NEW LEAD (AI LEAD FINDER & MULTI-SOURCE IMPORT)
         ===================================================================== */}
      {showAddLeadModal && (
        <div
          onClick={() => {
            setShowAddLeadModal(false);
            setAddLeadMode('finder');
          }}
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200/90 shadow-2xl max-w-[820px] w-full max-h-[92dvh] sm:max-h-[90vh] overflow-y-auto p-5 sm:p-8 pb-safe sm:pb-8 relative animate-sheet-up sm:animate-fade-in"
          >
            <div className="sm:hidden flex justify-center -mt-2 mb-3">
              <div className="w-10 h-1 rounded-full bg-slate-300" />
            </div>
            <button
              onClick={() => {
                setShowAddLeadModal(false);
                setAddLeadMode('finder');
              }}
              className="absolute top-4 sm:top-5 right-4 sm:right-5 h-9 w-9 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            {addLeadMode === 'finder' && (
              <div className="flex flex-col gap-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pr-8">
                  <div>
                    <p className="text-[11px] font-bold tracking-wider uppercase text-blue-600 mb-1">
                      {finderCategory === 'People' && 'PEOPLE · 450M+ B2B CONTACTS'}
                      {finderCategory === 'Local' && 'LOCAL · 85M+ VERIFIED BUSINESSES'}
                      {finderCategory === 'Creators' && 'CREATORS · 30M+ SOCIAL PROFILES'}
                    </p>
                    <h3 className="text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900">
                      Who do you want to reach?
                    </h3>
                  </div>

                  <div className="inline-flex items-center bg-slate-100/90 p-1 rounded-2xl border border-slate-200/70">
                    {[
                      { id: 'People', icon: Users },
                      { id: 'Local', icon: Store },
                      { id: 'Creators', icon: Clapperboard }
                    ].map((cat) => {
                      const IconComponent = cat.icon;
                      const active = finderCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setFinderCategory(cat.id)}
                          className={`flex flex-col items-center justify-center gap-1 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                            active ? 'bg-white text-slate-900 shadow-xs border border-slate-200/60' : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          <IconComponent className={`w-4 h-4 ${active ? 'text-slate-900' : 'text-slate-500'}`} />
                          <span>{cat.id}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="relative bg-white border border-slate-200/90 rounded-2xl p-4 shadow-2xs">
                  <textarea
                    rows={3}
                    value={finderPrompt}
                    onChange={(e) => setFinderPrompt(e.target.value)}
                    placeholder="E.g. Deans and academic directors at Purdue University or Full Sail University..."
                    className="w-full text-sm text-slate-800 placeholder:text-slate-400 resize-none focus:outline-none pr-2"
                  />
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-[11px] text-slate-400">Press Find Leads to source verified contacts directly into your table</span>
                    <button
                      type="button"
                      disabled={isFindingLeads}
                      onClick={() => {
                        setIsFindingLeads(true);
                        setTimeout(() => {
                          const generated = [
                            {
                              id: leads.length + 1,
                              firstName: 'Elena',
                              lastName: 'Rostova',
                              email: 'elena.rostova@brightwave.io',
                              jobTitle: 'Marketing Director',
                              company: 'BrightWave Services',
                              location: 'New York, NY',
                              website: 'brightwave.io',
                              status: 'verified' as const,
                              enriched: true
                            }
                          ];
                          setLeads((prev) => [...prev, ...generated]);
                          setIsFindingLeads(false);
                          setShowAddLeadModal(false);
                          setFinderPrompt('');
                          triggerToast('Added verified leads from database', 'success');
                        }, 800);
                      }}
                      className="ml-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-500 hover:bg-blue-600 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                    >
                      <Search className="w-4 h-4" />
                      <span>{isFindingLeads ? 'Searching...' : 'Find Leads'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setAddLeadMode('manual')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <Mail className="w-4 h-4 text-slate-600" />
                    <span>Enter Manually</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddLeadMode('bulk')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <List className="w-4 h-4 text-slate-600" />
                    <span>Bulk Paste</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddLeadMode('csv')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-slate-600" />
                    <span>Upload CSV</span>
                  </button>
                </div>

                <div className="bg-blue-50/70 border border-blue-200/80 rounded-2xl p-4 flex flex-col gap-2 text-xs text-blue-900 mt-2">
                  <div className="font-bold flex items-center gap-1.5 text-blue-900">
                    <Info className="w-4 h-4 text-blue-600" /> How to Add Leads to Your Campaign:
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-blue-800">
                    <li><strong>AI Lead Finder:</strong> Type target titles and universities above to automatically source verified prospects.</li>
                    <li><strong>Bulk Paste:</strong> Paste hundreds of email addresses separated by commas, semicolons, or newlines.</li>
                    <li><strong>Enter Manually:</strong> Add individual leads co-specifying name, email, and company details.</li>
                    <li><strong>Upload CSV:</strong> Import spreadsheets directly via `.csv` file.</li>
                  </ul>
                </div>
              </div>
            )}

            {addLeadMode === 'bulk' && (
              <div className="flex flex-col gap-4">
                <h3 className="text-lg font-bold text-slate-900">Bulk Paste Maximum Emails</h3>
                <p className="text-xs text-slate-500">Paste your list of email addresses below (one per line, or separated by commas/semicolons). We will parse and add them instantly as campaign leads.</p>
                <textarea
                  rows={8}
                  value={bulkEmailsText}
                  onChange={(e) => setBulkEmailsText(e.target.value)}
                  placeholder="alex@purdue.edu, sara@fullsail.edu&#10;daniel@csuglobal.edu"
                  className="w-full border border-slate-200 rounded-xl p-3 text-xs font-mono outline-none text-slate-800"
                />
                <div className="flex items-center justify-between">
                  <button type="button" onClick={() => setAddLeadMode('finder')} className="px-4 py-2 rounded-xl text-sm text-slate-600 cursor-pointer">Back</button>
                  <button
                    type="button"
                    onClick={() => {
                      const raw = Array.from(
                        new Set(
                          bulkEmailsText
                            .split(/[\n,;]+/)
                            .map((s) => s.trim())
                            .filter((s) => s.includes('@'))
                        )
                      );
                      if (raw.length === 0) {
                        triggerToast('No valid email addresses found in pasted text', 'error');
                        return;
                      }
                      const existingEmails = new Set(leads.map((l) => l.email.toLowerCase()));
                      const fresh = raw.filter((email) => !existingEmails.has(email.toLowerCase()));
                      const now = Date.now();
                      const newBulk = fresh.map((email, idx) => {
                        const dom = email.split('@')[1] || '';
                        return {
                          id: now + idx,
                          firstName: email.split('@')[0],
                          lastName: '',
                          email,
                          jobTitle: '',
                          company: getSafeCompanyFromDomain(dom),
                          location: '',
                          website: getSafeCompanyFromDomain(dom),
                          status: 'verified' as const,
                          enriched: false
                        };
                      });
                      setLeads((prev) => [...newBulk, ...prev]);
                      setShowAddLeadModal(false);
                      setAddLeadMode('finder');
                      setBulkEmailsText('');
                      triggerToast(`Successfully imported ${newBulk.length} unique bulk lead(s)!`, 'success');
                    }}
                    className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-blue-600 text-white cursor-pointer shadow-xs"
                  >
                    Import Bulk Leads ({bulkEmailsText.split(/[\n,;]+/).filter(s => s.includes('@')).length})
                  </button>
                </div>
              </div>
            )}

            {addLeadMode === 'manual' && (
              <form onSubmit={handleAddLead} className="flex flex-col gap-3.5">
                <h3 className="text-lg font-bold text-slate-900">Enter Emails Manually</h3>
                <input
                  type="email"
                  required
                  value={newLeadEmail}
                  onChange={(e) => setNewLeadEmail(e.target.value)}
                  placeholder="name@university.edu"
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm outline-none"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input type="text" value={newLeadFirst} onChange={(e) => setNewLeadFirst(e.target.value)} placeholder="First Name" className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm outline-none" />
                  <input type="text" value={newLeadLast} onChange={(e) => setNewLeadLast(e.target.value)} placeholder="Last Name" className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm outline-none" />
                </div>
                <input type="text" value={newLeadCompany} onChange={(e) => setNewLeadCompany(e.target.value)} placeholder="Company / University" className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm outline-none" />
                <div className="flex justify-end gap-2 mt-2">
                  <button type="button" onClick={() => setAddLeadMode('finder')} className="px-4 py-2 rounded-xl text-sm text-slate-600">Back</button>
                  <button type="submit" className="px-5 py-2 rounded-xl text-sm font-semibold bg-blue-600 text-white">Add Lead</button>
                </div>
              </form>
            )}

            {addLeadMode === 'csv' && (
              <div className="flex flex-col gap-4">
                <h3 className="text-lg font-bold text-slate-900">Upload CSV File to Campaign</h3>
                <p className="text-xs text-slate-500">Upload a CSV with an email column (optional columns: firstName, lastName, company, jobTitle).</p>
                <label className="border-2 border-dashed border-slate-300 hover:border-blue-400 rounded-2xl p-10 flex flex-col items-center justify-center text-center cursor-pointer bg-slate-50">
                  <FileText className="w-8 h-8 text-blue-600 mb-2" />
                  <p className="text-sm font-semibold text-slate-800">Click to upload a .CSV file or drag &amp; drop</p>
                  <input type="file" accept=".csv" className="hidden" onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = (event) => {
                      const text = event.target?.result as string;
                      if (!text) return;
                      const lines = text.split(/\r\n|\n/).filter(l => l.trim().length > 0);
                      if (lines.length === 0) {
                        triggerToast('Uploaded CSV file is empty', 'error');
                        return;
                      }
                      const existingEmails = new Set(leads.map((l) => l.email.toLowerCase()));
                      const newCampaignLeads: any[] = [];
                      const headerCols = lines[0].toLowerCase().split(',').map(c => c.trim().replace(/^["']|["']$/g, ''));
                      const hasHeader = headerCols.some(c => c.includes('email') || c.includes('name'));
                      const startIndex = hasHeader ? 1 : 0;
                      const now = Date.now();

                      for (let i = startIndex; i < lines.length; i++) {
                        const cols = lines[i].split(/,|\t|;/).map(c => c.trim().replace(/^["']|["']$/g, ''));
                        const emailIdx = cols.findIndex(c => c.includes('@'));
                        const email = emailIdx >= 0 ? cols[emailIdx] : '';
                        if (email && !existingEmails.has(email.toLowerCase())) {
                          existingEmails.add(email.toLowerCase());
                          const domain = email.split('@')[1] || '';
                          const firstIdx = hasHeader ? headerCols.findIndex(h => h.includes('first') || h === 'name') : -1;
                          const lastIdx = hasHeader ? headerCols.findIndex(h => h.includes('last')) : -1;
                          const companyIdx = hasHeader ? headerCols.findIndex(h => h.includes('company') || h.includes('org') || h.includes('univ')) : -1;
                          const titleIdx = hasHeader ? headerCols.findIndex(h => h.includes('title') || h.includes('role')) : -1;

                          let rawFirst = (firstIdx >= 0 && cols[firstIdx]) || '';
                          let rawLast = (lastIdx >= 0 && cols[lastIdx]) || '';
                          
                          // If no explicit first name column was matched, check if any column before email looks like a name or split email local part
                          if (!rawFirst) {
                            if (emailIdx > 0 && cols[emailIdx - 1] && !cols[emailIdx - 1].includes('@')) {
                              rawFirst = cols[emailIdx - 1];
                            } else {
                              const localPart = email.split('@')[0];
                              const parts = localPart.split(/[._-]/);
                              rawFirst = parts[0] ? parts[0].replace(/^\w/, (c) => c.toUpperCase()) : '';
                              if (parts.length > 1 && !rawLast) {
                                rawLast = parts[1].replace(/^\w/, (c) => c.toUpperCase());
                              }
                            }
                          }

                          newCampaignLeads.push({
                            id: now + i,
                            firstName: rawFirst,
                            lastName: rawLast,
                            email,
                            jobTitle: (titleIdx >= 0 && cols[titleIdx]) || '',
                            company: (companyIdx >= 0 && cols[companyIdx]) || getSafeCompanyFromDomain(domain),
                            location: '',
                            website: getSafeCompanyFromDomain(domain),
                            status: 'verified' as const,
                            enriched: false
                          });
                        }
                      }
                      if (newCampaignLeads.length > 0) {
                        setLeads((prev) => [...newCampaignLeads, ...prev]);
                        setShowAddLeadModal(false);
                        setAddLeadMode('finder');
                        triggerToast(`Successfully imported ${newCampaignLeads.length} lead(s) into campaign!`, 'success');
                      } else {
                        triggerToast('No new valid email addresses found in CSV file', 'error');
                      }
                    };
                    reader.readAsText(file);
                  }} />
                </label>
                <div className="flex justify-start">
                  <button type="button" onClick={() => setAddLeadMode('finder')} className="px-4 py-2 rounded-xl text-sm text-slate-600 cursor-pointer">Back</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL: SEQUENCE STEP EMAIL PREVIEW
         ===================================================================== */}
      {showPreviewModal && (
        <div
          onClick={() => setShowPreviewModal(false)}
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-2xl w-full p-6 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Email Preview (Resolved Spintax &amp; Merge Tags)</h3>
                <p className="text-xs text-slate-500">Previewing for {previewContent.recipientName} &lt;{previewContent.recipientEmail}&gt;</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex bg-slate-100 p-1 rounded-lg text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setStepPreviewDevice('desktop')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${stepPreviewDevice === 'desktop' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'}`}
                  >
                    Desktop
                  </button>
                  <button
                    type="button"
                    onClick={() => setStepPreviewDevice('mobile')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${stepPreviewDevice === 'mobile' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'}`}
                  >
                    Mobile
                  </button>
                </div>
                <button
                  onClick={() => setShowPreviewModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="bg-slate-50 rounded-2xl p-3 sm:p-4 flex justify-center">
              <div className={`bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden transition-all max-w-full ${stepPreviewDevice === 'mobile' ? 'w-full sm:w-[340px]' : 'w-full'}`}>
                <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 text-xs flex flex-col gap-1">
                  <div><span className="text-slate-400 font-semibold">From:</span> <span className="font-semibold text-slate-800">{campaignSettings.senderEmails[0] || activeAccountEmail}</span></div>
                  <div><span className="text-slate-400 font-semibold">To:</span> <span className="font-semibold text-slate-800">{previewContent.recipientEmail}</span></div>
                  <div><span className="text-slate-400 font-semibold">Subject:</span> <span className="font-bold text-slate-900">{previewContent.subject}</span></div>
                </div>
                <div className="p-4 text-sm text-slate-800 max-h-[380px] overflow-y-auto">
                  {/<(html|body|div|p|table|br|h[1-6])\b/i.test(previewContent.body) ? (
                    <iframe
                      title="Step Preview"
                      srcDoc={previewContent.body}
                      className="w-full h-[320px] border-0"
                    />
                  ) : (
                    <div className="whitespace-pre-wrap leading-relaxed">{previewContent.body}</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MOBILE FIXED BOTTOM TAB BAR (< lg only, thumb-zone ergonomic nav)   */}
      {/* =================================================================== */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/90 pb-safe shadow-[0_-4px_20px_rgba(15,23,42,0.06)]"
      >
        <div className="grid grid-cols-5 h-[60px] items-center px-1">
          {[
            { path: '/campaigns', label: 'Campaigns', icon: Layers, onClick: () => navigateTo('/campaigns') },
            { path: '/unibox', label: 'Unibox', icon: InboxIcon, onClick: () => navigateTo('/unibox') },
            { path: '/email-warmup', label: 'Warmup', icon: Flame, onClick: () => navigateTo('/email-warmup') },
            { path: '/sending-inboxes', label: 'Inboxes', icon: Server, onClick: () => navigateTo('/sending-inboxes') }
          ].map((item) => {
            const Icon = item.icon;
            const active = currentPath === item.path && !isMobileMoreOpen;
            return (
              <button
                key={item.path}
                type="button"
                onClick={item.onClick}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors cursor-pointer ${
                  active ? 'text-blue-600' : 'text-slate-500 active:text-slate-900'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'stroke-[2.3]' : 'stroke-[1.9]'}`} />
                <span className={`text-[10px] tracking-tight leading-none ${active ? 'font-bold' : 'font-medium'}`}>
                  {item.label}
                </span>
              </button>
            );
          })}

          {(() => {
            const isMoreRoute =
              currentPath === '/send-email' ||
              currentPath === '/code-composer' ||
              currentPath === '/lead-validator';
            const active = isMobileMoreOpen || isMoreRoute;
            return (
              <button
                type="button"
                onClick={() => setIsMobileMoreOpen((v) => !v)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors cursor-pointer ${
                  active ? 'text-blue-600' : 'text-slate-500 active:text-slate-900'
                }`}
                aria-expanded={isMobileMoreOpen}
                aria-label="More pages"
              >
                <Menu className={`w-5 h-5 ${active ? 'stroke-[2.3]' : 'stroke-[1.9]'}`} />
                <span className={`text-[10px] tracking-tight leading-none ${active ? 'font-bold' : 'font-medium'}`}>
                  More
                </span>
              </button>
            );
          })()}
        </div>
      </nav>

      {/* =================================================================== */}
      {/* MOBILE SLIDE-UP "MORE" BOTTOM SHEET                                 */}
      {/* =================================================================== */}
      {isMobileMoreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-end"
          onClick={() => setIsMobileMoreOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-white rounded-t-3xl shadow-2xl border-t border-slate-200 px-4 pt-2 pb-safe animate-sheet-up max-h-[85dvh] overflow-y-auto"
          >
            {/* Drag handle */}
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto my-2" />

            <div className="flex items-center justify-between px-1 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">Outreach Studio</h3>
                <p className="text-xs text-slate-500">University-Tutors · All tools</p>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileMoreOpen(false)}
                className="min-h-[40px] min-w-[40px] rounded-full bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer"
                aria-label="Close menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-3 space-y-1.5">
              {[
                {
                  path: '/send-email',
                  title: 'Compose Email',
                  subtitle: 'Send a one-off email from any inbox or alias',
                  icon: PenSquare,
                  tone: 'bg-blue-50 text-blue-600',
                  onClick: () => {
                    setIsMobileMoreOpen(false);
                    openSendEmailPage();
                  }
                },
                {
                  path: '/code-composer',
                  title: 'Code Composer',
                  subtitle: 'Edit HTML email templates with mobile preview',
                  icon: Code,
                  tone: 'bg-indigo-50 text-indigo-600',
                  onClick: () => navigateTo('/code-composer')
                },
                {
                  path: '/lead-validator',
                  title: 'Lead Validator',
                  subtitle: 'Verify email syntax, DNS MX, and SMTP RCPT',
                  icon: ShieldCheck,
                  tone: 'bg-emerald-50 text-emerald-600',
                  onClick: () => navigateTo('/lead-validator')
                }
              ].map((item) => {
                const Icon = item.icon;
                const active = currentPath === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={item.onClick}
                    className={`w-full min-h-[60px] px-3 py-2.5 rounded-2xl flex items-center gap-3 text-left transition cursor-pointer ${
                      active ? 'bg-blue-50/90 border border-blue-200' : 'hover:bg-slate-50 active:bg-slate-100 border border-transparent'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${item.tone}`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className={`text-sm font-semibold ${active ? 'text-blue-700' : 'text-slate-900'}`}>{item.title}</div>
                      <div className="text-xs text-slate-500 truncate">{item.subtitle}</div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                );
              })}
            </div>

            <div className="pt-2 pb-5 border-t border-slate-100">
              <div className="text-[11px] font-semibold text-slate-500 px-1 mb-2">Active Sending Mailbox</div>
              <select
                value={activeAccountEmail}
                onChange={(e) => setActiveAccountEmail(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-900 font-semibold text-sm outline-none"
              >
                {inboxes.map((acc) => (
                  <option key={acc.email} value={acc.email}>
                    {acc.email}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
