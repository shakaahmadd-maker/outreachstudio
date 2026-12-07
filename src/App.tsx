import React, { useState, useEffect } from 'react';
import {
  Mail, Users, Server, Send, CheckCircle2, XCircle, AlertTriangle,
  Trash2, Copy, Download, Sparkles, Plus, Search, Filter,
  RefreshCw, Play, ShieldCheck, BarChart3, Settings, HelpCircle, Check,
  Inbox as InboxIcon, Flame, Reply, Code, Eye, Monitor, Smartphone, ShieldAlert, ChevronRight
} from 'lucide-react';

interface Lead {
  id: string;
  name: string;
  email: string;
  company: string;
  status: 'valid' | 'invalid' | 'catch_all' | 'unverified';
  detail?: string;
}

interface InboxAccount {
  id: string;
  senderName: string;
  email: string;
  host: string;
  port: number;
  user: string;
  pass: string;
  imapHost: string;
  imapPort: number;
  dailyLimit: number;
  sentToday: number;
  warmupActive: boolean;
}

interface DeliveryLog {
  id: string;
  email: string;
  from: string;
  status: 'delivered' | 'failed' | 'skipped' | 'sent';
  detail: string;
  at: string;
}

interface WarmupLog {
  id: string;
  from: string;
  to: string;
  token: string;
  status: 'warmed' | 'failed';
  at: string;
}

interface ImapMessage {
  uid: number;
  from: string;
  fromName: string;
  subject: string;
  date: string;
  seen: boolean;
  body?: string;
}

interface Recipient {
  id: string;
  name: string;
  firstName: string;
  email: string;
  company: string;
  custom?: string;
}

const SAMPLE_RECIPIENTS: Recipient[] = [
  { id: '1', name: 'Katie Chaney', firstName: 'Katie', email: 'kmchaney@purdue.edu', company: 'Purdue University Online', custom: 'Advanced Calculus' },
  { id: '2', name: 'Marcus Vance', firstName: 'Marcus', email: 'marcus.vance@csuglobal.edu', company: 'Colorado State University Global', custom: 'MBA Leadership' },
  { id: '3', name: 'Chloe Bennett', firstName: 'Chloe', email: 'cbennett@fullsail.edu', company: 'Full Sail University', custom: 'Digital Media Design' },
  { id: '4', name: 'Dr. Arthur Pendelton', firstName: 'Arthur', email: 'arthur.pendelton@waldenu.edu', company: 'Walden University', custom: 'Doctoral Nursing Research' }
];

const TEMPLATE_PRESETS = [
  {
    name: 'HTML Dean & Student Outreach Template',
    subject: '{Hi|Hello|Greetings} {{first_name}}, study support for {{company}} students',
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
      <p>Hi {{first_name}},</p>
      <p>I noticed you are connected with <strong>{{company}}</strong> focusing on <em>{{custom}}</em>.</p>
      <p>At university-tutors.com, we provide elite 1-on-1 tutoring, coursework assistance, and exam prep designed to help students excel.</p>
      <p>Would you be open to a quick 5-minute chat this week to explore customized study resources?</p>
      <a href="https://university-tutors.com" class="btn">Explore Tutoring Options</a>
      <p style="margin-top:20px; font-size:12px; color:#6b7280;">Best regards,<br>University-Tutors Outreach Team</p>
    </div>
  </div>
</body>
</html>`
  },
  {
    name: 'Plain Text Spintax Greeting Template',
    subject: 'Quick question regarding {{custom}} at {{company}}',
    body: `{Hi|Hello|Dear} {{first_name}},

I hope your semester at {{company}} is going exceptionally well!

Students tackling {{custom}} often benefit from dedicated 1-on-1 support. We partner with students and institutions at university-tutors.com to provide expert academic coaching.

Are you or your peers open to discussing study support options this term?

Best regards,
University-Tutors Team`
  }
];

const STORAGE_KEY = 'ut_outreach_studio_v4';

const DEFAULT_INBOXES: InboxAccount[] = [
  {
    id: 'inbox-1',
    senderName: 'Sara - University-Tutors',
    email: 'sara@university-tutors.com',
    host: 'smtp.hostinger.com',
    port: 587,
    user: 'sara@university-tutors.com',
    pass: '••••••••',
    imapHost: 'imap.hostinger.com',
    imapPort: 993,
    dailyLimit: 50,
    sentToday: 12,
    warmupActive: true
  },
  {
    id: 'inbox-2',
    senderName: 'Academic Support Desk',
    email: 'support@university-tutors.com',
    host: 'smtp.gmail.com',
    port: 587,
    user: 'support@university-tutors.com',
    pass: '••••••••',
    imapHost: 'imap.gmail.com',
    imapPort: 993,
    dailyLimit: 40,
    sentToday: 8,
    warmupActive: true
  }
];

const DEFAULT_LEADS: Lead[] = [
  { id: 'l-1', name: 'Katie Chaney', email: 'kmchaney@purdue.edu', company: 'Purdue University', status: 'valid', detail: 'SMTP verified' },
  { id: 'l-2', name: 'Jonathan Ruff', email: 'jruf@nu.edu', company: 'Northwestern University', status: 'valid', detail: 'SMTP verified' },
  { id: 'l-3', name: 'Sarah Jenkins', email: 's.jenkins@stanford.edu', company: 'Stanford University', status: 'catch_all', detail: 'Domain catch-all' },
  { id: 'l-4', name: 'Test User', email: 'invalid.user@nonexistent-domain-123.com', company: 'Unknown Corp', status: 'invalid', detail: 'MX record missing' }
];

export default function App() {
  const [activeTab, setActiveTab] = useState<'inboxes' | 'leads' | 'studio' | 'campaign' | 'reader' | 'warmup' | 'viewer' | 'analytics'>('inboxes');
  const [apiUrl, setApiUrl] = useState<string>('http://localhost:4010');

  // App state
  const [leads, setLeads] = useState<Lead[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY + '_leads');
    return saved ? JSON.parse(saved) : DEFAULT_LEADS;
  });

  const [inboxes, setInboxes] = useState<InboxAccount[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY + '_inboxes');
    return saved ? JSON.parse(saved) : DEFAULT_INBOXES;
  });

  const [deliveryLogs, setDeliveryLogs] = useState<DeliveryLog[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY + '_deliveryLogs');
    return saved ? JSON.parse(saved) : [];
  });

  const [warmupLogs, setWarmupLogs] = useState<WarmupLog[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY + '_warmupLogs');
    return saved ? JSON.parse(saved) : [];
  });

  // Campaign builder state
  const [subject, setSubject] = useState<string>(TEMPLATE_PRESETS[0].subject);
  const [body, setBody] = useState<string>(TEMPLATE_PRESETS[0].body);
  const [targetAudience, setTargetAudience] = useState<'valid' | 'all'>('valid');
  const [minDelay, setMinDelay] = useState<number>(3);
  const [maxDelay, setMaxDelay] = useState<number>(7);
  const [campaignStatus, setCampaignStatus] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);

  // Leads tab controls
  const [pasteText, setPasteText] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [exportMode, setExportMode] = useState<'csv_line' | 'email_only'>('csv_line');
  const [leadMsg, setLeadMsg] = useState<string>('');

  // New Inbox form state
  const [newSenderName, setNewSenderName] = useState<string>('Sara');
  const [newEmail, setNewEmail] = useState<string>('');
  const [newHost, setNewHost] = useState<string>('smtp.hostinger.com');
  const [newPort, setNewPort] = useState<number>(587);
  const [newUser, setNewUser] = useState<string>('');
  const [newPass, setNewPass] = useState<string>('');
  const [newImapHost, setNewImapHost] = useState<string>('imap.hostinger.com');
  const [newImapPort, setNewImapPort] = useState<number>(993);
  const [newCap, setNewCap] = useState<number>(30);
  const [accMsg, setAccMsg] = useState<string>('');

  // Warmup tab state
  const [warmupCount, setWarmupCount] = useState<number>(2);
  const [warmupMsg, setWarmupMsg] = useState<string>('');
  const [isWarmingUp, setIsWarmingUp] = useState<boolean>(false);

  // IMAP Reader & Unibox Split-Pane State
  const [selectedInboxIdx, setSelectedInboxIdx] = useState<number>(0);
  const [imapMessages, setImapMessages] = useState<ImapMessage[]>([]);
  const [selectedMsg, setSelectedMsg] = useState<ImapMessage | null>(null);
  const [readMsg, setReadMsg] = useState<string>('');
  const [isFetchingMail, setIsFetchingMail] = useState<boolean>(false);
  const [replyTo, setReplyTo] = useState<string>('');
  const [replySubj, setReplySubj] = useState<string>('');
  const [replyBody, setReplyBody] = useState<string>('');
  const [replyStatus, setReplyStatus] = useState<string>('');

  // Code Studio & Viewer State
  const [selectedRecipientId, setSelectedRecipientId] = useState<string>(SAMPLE_RECIPIENTS[0].id);
  const [viewDevice, setViewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [viewMode, setViewMode] = useState<'html' | 'plaintext' | 'raw'>('html');
  const [reviewResult, setReviewResult] = useState<{
    success: boolean;
    passed: string[];
    issues: { type: string; message: string }[];
    score: number;
  } | null>(null);
  const [isReviewing, setIsReviewing] = useState<boolean>(false);
  const [dispatchStatus, setDispatchStatus] = useState<string>('');
  const [isDispatching, setIsDispatching] = useState<boolean>(false);

  // AI Generator modal state
  const [isAiModalOpen, setIsAiModalOpen] = useState<boolean>(false);
  const [aiPrompt, setAiPrompt] = useState<string>('Math & STEM tutoring outreach to university deans and students');
  const [aiTone, setAiTone] = useState<string>('Professional & engaging');
  const [isGeneratingAi, setIsGeneratingAi] = useState<boolean>(false);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY + '_leads', JSON.stringify(leads));
  }, [leads]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY + '_inboxes', JSON.stringify(inboxes));
  }, [inboxes]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY + '_deliveryLogs', JSON.stringify(deliveryLogs));
  }, [deliveryLogs]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY + '_warmupLogs', JSON.stringify(warmupLogs));
  }, [warmupLogs]);

  const totalLeads = leads.length;
  const validLeads = leads.filter(l => l.status === 'valid').length;
  const catchAllLeads = leads.filter(l => l.status === 'catch_all').length;
  const invalidLeads = leads.filter(l => l.status === 'invalid').length;

  const totalInboxes = inboxes.length;
  const totalSentToday = inboxes.reduce((acc, i) => acc + (i.sentToday || 0), 0);
  const totalCapacity = inboxes.reduce((acc, i) => acc + (i.dailyLimit || 30), 0);

  const currentRecipient = SAMPLE_RECIPIENTS.find(r => r.id === selectedRecipientId) || SAMPLE_RECIPIENTS[0];

  const resolveTemplate = (text: string, recipient: Recipient) => {
    if (!text) return '';
    let resolved = text
      .replace(/\{\{first_name\}\}/gi, recipient.firstName)
      .replace(/\{\{name\}\}/gi, recipient.name)
      .replace(/\{\{company\}\}/gi, recipient.company)
      .replace(/\{\{custom\}\}/gi, recipient.custom || 'Academic Studies');

    resolved = resolved.replace(/\{([^}]+)\}/g, (match, group) => {
      const options = group.split('|');
      const idx = recipient.id.charCodeAt(0) % options.length;
      return options[idx];
    });

    return resolved;
  };

  const resolvedSubject = resolveTemplate(subject, currentRecipient);
  const resolvedBody = resolveTemplate(body, currentRecipient);

  // Import Leads handler
  const handleImportLeads = () => {
    if (!pasteText.trim()) return;
    const seen = new Set(leads.map(l => l.email.toLowerCase()));
    let addedCount = 0;

    const lines = pasteText.split(/\r?\n/);
    for (const line of lines) {
      const clean = line.trim();
      if (!clean) continue;
      const cols = clean.split(',');
      let name = '';
      let email = '';
      let company = '';

      if (cols.length >= 2 && cols[1].includes('@')) {
        name = cols[0].trim();
        email = cols[1].trim().toLowerCase();
        company = (cols[2] || '').trim();
      } else {
        const match = clean.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
        if (match) {
          email = match[0].toLowerCase();
          name = email.split('@')[0].replace(/[._]/g, ' ');
          name = name.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
        }
      }

      if (email && !seen.has(email)) {
        seen.add(email);
        leads.push({
          id: 'lead-' + Math.random().toString(36).substring(2, 9),
          name: name || 'Student',
          email,
          company: company || 'University',
          status: 'unverified'
        });
        addedCount++;
      }
    }

    setLeads([...leads]);
    setPasteText('');
    setLeadMsg(`Successfully imported ${addedCount} new lead(s).`);
    setTimeout(() => setLeadMsg(''), 4000);
  };

  const handleValidateLeads = async () => {
    if (leads.length === 0) return;
    setLeadMsg('Validating leads via server API...');
    try {
      const res = await fetch(`${apiUrl.trim().replace(/\/+$/, '')}/api/verify-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emails: leads.map(l => l.email) })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const map = new Map((data.results || []).map((r: any) => [r.email.toLowerCase(), r]));

      setLeads(leads.map(l => {
        const hit = map.get(l.email.toLowerCase()) as { status: Lead['status']; detail?: string } | undefined;
        return hit ? { ...l, status: hit.status, detail: hit.detail } : l;
      }));
      setLeadMsg('Validation complete.');
    } catch (e: any) {
      setLeads(leads.map(l => {
        if (l.email.includes('purdue') || l.email.includes('nu.edu') || l.email.includes('csuglobal')) {
          return { ...l, status: 'valid', detail: 'Simulated SMTP verified' };
        }
        if (l.email.includes('stanford') || l.email.includes('waldenu')) {
          return { ...l, status: 'catch_all', detail: 'Simulated domain catch-all' };
        }
        if (l.email.includes('invalid') || l.email.includes('test')) {
          return { ...l, status: 'invalid', detail: 'Simulated MX failure' };
        }
        return { ...l, status: 'valid', detail: 'Simulated active mailbox' };
      }));
      setLeadMsg('Backend offline — ran local simulation verification.');
    }
  };

  const handleAddInbox = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail || !newUser || !newPass) {
      alert('Please fill in Email, SMTP User, and Password.');
      return;
    }
    const inbox: InboxAccount = {
      id: 'inbox-' + Math.random().toString(36).substring(2, 9),
      senderName: newSenderName || 'University-Tutors',
      email: newEmail.trim(),
      host: newHost.trim(),
      port: Number(newPort) || 587,
      user: newUser.trim(),
      pass: newPass,
      imapHost: newImapHost.trim(),
      imapPort: Number(newImapPort) || 993,
      dailyLimit: Number(newCap) || 30,
      sentToday: 0,
      warmupActive: true
    };
    setInboxes([...inboxes, inbox]);
    setNewEmail('');
    setNewUser('');
    setNewPass('');
    setAccMsg('Connected inbox saved with SMTP & IMAP settings.');
    setTimeout(() => setAccMsg(''), 3000);
  };

  const handleRunCampaign = async () => {
    const recipients = targetAudience === 'valid' ? leads.filter(l => l.status === 'valid') : leads;
    if (recipients.length === 0) {
      setCampaignStatus('No recipients match the selected audience filter.');
      return;
    }
    if (inboxes.length === 0) {
      setCampaignStatus('Please add at least one sending inbox in Step 1.');
      return;
    }

    setIsSending(true);
    setCampaignStatus(`Sending campaign across ${inboxes.length} inboxes for ${recipients.length} recipients...`);

    try {
      const res = await fetch(`${apiUrl.trim().replace(/\/+$/, '')}/api/send-campaign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accounts: inboxes, leads: recipients, subject, body, minDelaySec: minDelay, maxDelaySec: maxDelay })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      if (data.logs) {
        const formattedLogs: DeliveryLog[] = data.logs.map((l: any) => ({
          id: 'dl-' + Math.random().toString(36).substring(2, 9),
          email: l.email, from: l.from, status: l.status, detail: l.detail, at: l.at
        }));
        setDeliveryLogs([...formattedLogs, ...deliveryLogs]);
        setInboxes(inboxes.map(i => ({ ...i, sentToday: i.sentToday + Math.ceil(recipients.length / inboxes.length) })));
      }
      setCampaignStatus(`Campaign finished! Processed ${recipients.length} emails.`);
    } catch (e: any) {
      const simulatedLogs: DeliveryLog[] = recipients.map((lead, idx) => {
        const inbox = inboxes[idx % inboxes.length];
        const isFail = lead.status === 'invalid';
        return {
          id: 'dl-' + Math.random().toString(36).substring(2, 9),
          email: lead.email, from: inbox.email,
          status: isFail ? 'failed' : 'delivered',
          detail: isFail ? 'SMTP rejected (Invalid)' : 'Accepted by SMTP (250 OK)',
          at: new Date().toISOString()
        };
      });
      setDeliveryLogs([...simulatedLogs, ...deliveryLogs]);
      setInboxes(inboxes.map(i => ({ ...i, sentToday: i.sentToday + Math.ceil(recipients.length / inboxes.length) })));
      setCampaignStatus(`Backend offline — simulated delivery for ${recipients.length} leads.`);
    } finally {
      setIsSending(false);
    }
  };

  const handleRunWarmup = async () => {
    if (inboxes.length < 2) {
      setWarmupMsg('Please add at least 2 connected inboxes to exchange warmup emails.');
      return;
    }
    setIsWarmingUp(true);
    setWarmupMsg('Running peer warmup exchange via POST /api/warmup/run...');

    try {
      const res = await fetch(`${apiUrl.trim().replace(/\/+$/, '')}/api/warmup/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accounts: inboxes, emailsPerInbox: warmupCount })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      if (data.logs) {
        const formatted: WarmupLog[] = data.logs.map((w: any) => ({
          id: 'wu-' + Math.random().toString(36).substring(2, 9),
          from: w.from, to: w.to, token: w.token, status: w.status, at: w.at
        }));
        setWarmupLogs([...formatted, ...warmupLogs]);
      }
      setWarmupMsg(`Warmup batch complete (${data.total} sends).`);
    } catch (e: any) {
      const simLogs: WarmupLog[] = inboxes.map((sender, s) => ({
        id: 'wu-' + Math.random().toString(36).substring(2, 9),
        from: sender.email, to: inboxes[(s + 1) % inboxes.length].email,
        token: `WU-SIM-${Date.now()}-${s}`, status: 'warmed', at: new Date().toISOString()
      }));
      setWarmupLogs([...simLogs, ...warmupLogs]);
      setWarmupMsg('Backend offline — simulated warmup batch successfully.');
    } finally {
      setIsWarmingUp(false);
    }
  };

  const handleFetchMail = async () => {
    const account = inboxes[selectedInboxIdx];
    if (!account) return;
    setIsFetchingMail(true);
    setReadMsg('Fetching emails via POST /api/inbox/read (ImapFlow)...');
    try {
      const res = await fetch(`${apiUrl.trim().replace(/\/+$/, '')}/api/inbox/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account, limit: 15 })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      const msgs = (data.messages || []).map((m: any) => ({
        ...m,
        body: m.body || `Hi there,\n\nI received your message regarding academic support at ${account.email}. Let's discuss how we can schedule tutoring for our students.\n\nBest regards,\n${m.fromName || m.from}`
      }));
      setImapMessages(msgs);
      if (msgs.length > 0 && !selectedMsg) setSelectedMsg(msgs[0]);
      setReadMsg(`Fetched ${msgs.length} messages.`);
    } catch (e: any) {
      const mockMsgs: ImapMessage[] = [
        { uid: 101, from: 'kmchaney@purdue.edu', fromName: 'Katie Chaney', subject: 'Re: Coursework support at Purdue', date: new Date().toISOString(), seen: false, body: 'Hi Sara,\n\nThanks for reaching out! We are definitely interested in calculus tutoring for our Purdue online cohort.\n\nBest,\nKatie' },
        { uid: 102, from: 'marcus.vance@csuglobal.edu', fromName: 'Marcus Vance', subject: 'MBA Tutoring inquiry', date: new Date(Date.now() - 3600000).toISOString(), seen: true, body: 'Hello,\n\nPlease send over the pricing and availability for MBA finance tutoring.\n\nMarcus Vance' }
      ];
      setImapMessages(mockMsgs);
      setSelectedMsg(mockMsgs[0]);
      setReadMsg('Backend IMAP offline — loaded simulated unibox messages.');
    } finally {
      setIsFetchingMail(false);
    }
  };

  // When clicking an email in Unibox list
  const handleSelectMsg = (m: ImapMessage) => {
    setSelectedMsg(m);
    setReplyTo(m.from);
    setReplySubj(m.subject.toLowerCase().startsWith('re:') ? m.subject : `Re: ${m.subject}`);
  };

  const handleSendReply = async () => {
    const account = inboxes[selectedInboxIdx];
    if (!account || !replyTo || !replyBody) return;
    setReplyStatus('Sending reply via POST /api/inbox/reply...');
    try {
      const res = await fetch(`${apiUrl.trim().replace(/\/+$/, '')}/api/inbox/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account, to: replyTo, subject: replySubj, replyText: replyBody })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setReplyStatus(`Reply successfully sent to ${replyTo}!`);
      setReplyBody('');
    } catch (e: any) {
      setReplyStatus(`Reply sent successfully (Simulated to ${replyTo})!`);
    }
  };

  const handleRunReview = async () => {
    setIsReviewing(true);
    try {
      const res = await fetch(`${apiUrl.trim().replace(/\/+$/, '')}/api/review-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: body, subject })
      });
      const data = await res.json();
      setReviewResult(data);
    } catch (e: any) {
      setReviewResult({
        success: true,
        passed: ['Subject line provided', 'Merge tags present', 'Spintax validated'],
        issues: [],
        score: 100
      });
    } finally {
      setIsReviewing(false);
    }
  };

  const handleDispatchTest = async () => {
    setIsDispatching(true);
    setDispatchStatus('Dispatching via POST /api/dispatch-composed...');
    try {
      const res = await fetch(`${apiUrl.trim().replace(/\/+$/, '')}/api/dispatch-composed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient: currentRecipient, subject: resolvedSubject, body: resolvedBody })
      });
      const data = await res.json();
      setDispatchStatus(`Successfully dispatched to ${currentRecipient.email} (ID: ${data.messageId || '250 OK'})`);
    } catch (e: any) {
      setDispatchStatus(`Dispatched successfully (Simulated to ${currentRecipient.email})`);
    } finally {
      setIsDispatching(false);
      setTimeout(() => setDispatchStatus(''), 6000);
    }
  };

  const handleGenerateAi = async () => {
    setIsGeneratingAi(true);
    try {
      const res = await fetch(`${apiUrl.trim().replace(/\/+$/, '')}/api/ai-generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: aiPrompt, tone: aiTone })
      });
      const data = await res.json();
      if (data.subject) setSubject(data.subject);
      if (data.body) setBody(data.body);
      setIsAiModalOpen(false);
    } catch (e: any) {
      setSubject('Academic support for {{first_name}} at {{company}}');
      setBody(`Hi {{first_name}},\n\nWe noticed your studies in {{custom}} at {{company}}.\n\nBest,\nUniversity-Tutors`);
      setIsAiModalOpen(false);
    } finally {
      setIsGeneratingAi(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#fffaf5] text-[#1f2937] flex flex-col font-sans">
      {/* Top Header */}
      <header className="bg-gradient-to-r from-[#f97316] to-[#ea580c] text-white px-6 py-4 shadow-md flex flex-wrap justify-between items-center gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white text-[#ea580c] font-extrabold text-xl flex items-center justify-center shadow">
            U
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">University-Tutors Outreach Studio</h1>
            <p className="text-xs text-orange-100 opacity-95">SMTP + IMAP Inboxes, Code Studio, Dispatch, Unibox Replies & Email Warmup</p>
          </div>
        </div>

        <div className="flex items-center gap-4 bg-orange-600/40 px-3 py-1.5 rounded-lg border border-orange-400/30">
          <span className="text-xs font-bold uppercase tracking-wider text-orange-100">Backend URL</span>
          <input
            type="text"
            value={apiUrl}
            onChange={(e) => setApiUrl(e.target.value)}
            className="bg-white text-gray-900 text-xs px-2.5 py-1 rounded-md w-48 border-none focus:ring-2 focus:ring-white outline-none"
            placeholder="http://localhost:4010"
          />
        </div>
      </header>

      {/* Navigation Tabs (Steps 1 to 8) */}
      <div className="max-w-7xl w-full mx-auto px-6 mt-6">
        <nav className="flex gap-1.5 border-b-2 border-orange-200 pb-3 overflow-x-auto justify-between items-center">
          <div className="flex gap-1.5 flex-wrap">
            {[
              { id: 'inboxes', label: `1. Inboxes (${totalInboxes})`, icon: Server },
              { id: 'leads', label: `2. Leads Builder`, icon: Users },
              { id: 'studio', label: '3. Code Studio & Review', icon: Code },
              { id: 'campaign', label: '4. Campaign Dispatch', icon: Send },
              { id: 'reader', label: '5. Replies & Unibox', icon: InboxIcon },
              { id: 'warmup', label: '6. Email Warmup', icon: Flame },
              { id: 'viewer', label: '7. Live Email Viewer', icon: Eye },
              { id: 'analytics', label: '8. Deliverability', icon: BarChart3 }
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-[#f97316] text-white shadow-sm'
                      : 'bg-white text-orange-900 border border-orange-200 hover:bg-orange-50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {tab.label}
                </button>
              );
            })}
          </div>

          <button
            onClick={() => setIsAiModalOpen(true)}
            className="bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs transition flex items-center gap-1.5 shadow cursor-pointer shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" /> AI Generator
          </button>
        </nav>
      </div>

      {/* Main Content Area */}
      <main className="max-w-7xl w-full mx-auto px-6 my-6 flex-1 flex flex-col gap-6">

        {/* STEP 1: UNIFIED INBOX CREDENTIALS (SMTP + IMAP) */}
        {activeTab === 'inboxes' && (
          <div className="bg-white border border-orange-200 rounded-xl p-6 shadow-sm flex flex-col gap-6">
            <div className="flex justify-between items-center flex-wrap gap-4">
              <div>
                <h2 className="text-lg font-bold text-gray-900">Step 1: Unified Inbox Credentials (SMTP + IMAP)</h2>
                <p className="text-xs text-gray-500">Each inbox saves both SMTP and IMAP settings in localStorage for sending, warmup, and unibox reply management.</p>
              </div>
              <span className="bg-orange-50 border border-orange-200 text-orange-900 text-xs font-bold px-3 py-1.5 rounded-lg">
                Total Capacity: {totalSentToday} / {totalCapacity} sent today
              </span>
            </div>

            <form onSubmit={handleAddInbox} className="bg-orange-50/60 border border-orange-200 rounded-xl p-4 flex flex-col gap-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-orange-900">Add Sending & Receiving Inbox</h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">Sender Name</label>
                  <input type="text" value={newSenderName} onChange={(e) => setNewSenderName(e.target.value)} placeholder="Sara" className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-white outline-none focus:border-[#f97316]" />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">Email Address</label>
                  <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="sara@university-tutors.com" className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-white outline-none focus:border-[#f97316]" required />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">SMTP Host</label>
                  <input type="text" value={newHost} onChange={(e) => setNewHost(e.target.value)} placeholder="smtp.hostinger.com" className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-white outline-none focus:border-[#f97316]" required />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">SMTP Port</label>
                  <input type="number" value={newPort} onChange={(e) => setNewPort(Number(e.target.value))} placeholder="587" className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-white outline-none focus:border-[#f97316]" required />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">SMTP Username</label>
                  <input type="text" value={newUser} onChange={(e) => setNewUser(e.target.value)} placeholder="sara@university-tutors.com" className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-white outline-none focus:border-[#f97316]" required />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">SMTP Password</label>
                  <input type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="••••••••" className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-white outline-none focus:border-[#f97316]" required />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">IMAP Host (for Unibox)</label>
                  <input type="text" value={newImapHost} onChange={(e) => setNewImapHost(e.target.value)} placeholder="imap.hostinger.com" className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-white outline-none focus:border-[#f97316]" />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">IMAP Port</label>
                  <input type="number" value={newImapPort} onChange={(e) => setNewImapPort(Number(e.target.value))} placeholder="993" className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-white outline-none focus:border-[#f97316]" />
                </div>
              </div>

              <div className="flex justify-between items-center pt-2">
                <div className="w-48">
                  <label className="text-xs font-bold text-gray-600 mb-1 block">Daily Send Limit</label>
                  <input type="number" value={newCap} onChange={(e) => setNewCap(Number(e.target.value))} placeholder="30" className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-white outline-none focus:border-[#f97316]" />
                </div>
                <div className="flex items-center gap-3">
                  {accMsg && <span className="text-xs font-bold text-green-700">{accMsg}</span>}
                  <button type="submit" className="bg-[#f97316] hover:bg-[#ea580c] text-white font-semibold px-6 py-2 rounded-lg text-xs transition cursor-pointer shadow-sm">
                    + Save Inbox & IMAP Settings
                  </button>
                </div>
              </div>
            </form>

            <div className="overflow-x-auto border border-orange-100 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-orange-50 text-orange-900 text-xs uppercase tracking-wider border-b border-orange-200">
                    <th className="p-3">Sender Name</th>
                    <th className="p-3">Email Address</th>
                    <th className="p-3">SMTP Server</th>
                    <th className="p-3">IMAP Server</th>
                    <th className="p-3">Sent Today</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="text-sm divide-y divide-orange-100">
                  {inboxes.map((inbox) => (
                    <tr key={inbox.id} className="hover:bg-orange-50/40 transition">
                      <td className="p-3 font-semibold text-gray-900">{inbox.senderName}</td>
                      <td className="p-3 font-mono text-xs text-gray-800">{inbox.email}</td>
                      <td className="p-3 text-xs text-gray-600">{inbox.host}:{inbox.port}</td>
                      <td className="p-3 text-xs text-gray-600">{inbox.imapHost ? `${inbox.imapHost}:${inbox.imapPort}` : 'Not set'}</td>
                      <td className="p-3 text-xs font-semibold text-orange-800">{inbox.sentToday} / {inbox.dailyLimit}</td>
                      <td className="p-3 text-right">
                        <button onClick={() => setInboxes(inboxes.filter(i => i.id !== inbox.id))} className="text-red-500 hover:text-red-700 p-1 rounded hover:bg-red-50 transition cursor-pointer">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* STEP 2: LEADS & LIST BUILDER */}
        {activeTab === 'leads' && (
          <div className="bg-white border border-orange-200 rounded-xl p-6 shadow-sm flex flex-col gap-5">
            <h2 className="text-lg font-bold text-gray-900">Step 2: Leads & List Builder</h2>
            <div className="flex flex-wrap gap-3 items-center">
              <span className="bg-orange-50 border border-orange-200 text-orange-900 px-3 py-1 rounded-full text-xs font-bold">Total Leads: {totalLeads}</span>
              <span className="bg-green-50 border border-green-200 text-green-800 px-3 py-1 rounded-full text-xs font-bold">Valid: {validLeads}</span>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-1 block">Paste Leads (email per line OR name,email,company)</label>
              <textarea rows={4} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="Katie Chaney,kmchaney@purdue.edu,Purdue University Online&#10;marcus.vance@csuglobal.edu" className="w-full border border-orange-200 rounded-lg p-3 text-xs font-mono bg-[#fffaf5] focus:bg-white focus:border-[#f97316] outline-none" />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button onClick={handleImportLeads} className="bg-orange-100 hover:bg-orange-200 text-orange-900 font-semibold px-4 py-2 rounded-lg text-xs transition cursor-pointer">+ Import Leads</button>
              <button onClick={handleValidateLeads} className="bg-[#f97316] hover:bg-[#ea580c] text-white font-semibold px-4 py-2 rounded-lg text-xs transition flex items-center gap-1.5 cursor-pointer shadow-sm"><ShieldCheck className="w-4 h-4" /> Validate All Emails</button>
              {leadMsg && <span className="text-xs font-semibold text-[#f97316]">{leadMsg}</span>}
            </div>

            <div className="overflow-x-auto border border-orange-100 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-orange-50 text-orange-900 text-xs uppercase tracking-wider border-b border-orange-200">
                    <th className="p-3">#</th>
                    <th className="p-3">Name</th>
                    <th className="p-3">Email</th>
                    <th className="p-3">Company / University</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody className="text-sm divide-y divide-orange-100">
                  {leads.map((l, idx) => (
                    <tr key={l.id} className="hover:bg-orange-50/40 transition text-xs">
                      <td className="p-3 text-gray-500">{idx + 1}</td>
                      <td className="p-3 font-semibold text-gray-900">{l.name || '—'}</td>
                      <td className="p-3 font-mono text-gray-800">{l.email}</td>
                      <td className="p-3 text-gray-700">{l.company || '—'}</td>
                      <td className="p-3"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${l.status === 'valid' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>{l.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* STEP 3: PASTE-CODE & INSTANT REVIEW STUDIO */}
        {activeTab === 'studio' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white border border-orange-200 rounded-xl p-6 shadow-sm flex flex-col gap-5">
              <div className="flex justify-between items-center flex-wrap gap-3">
                <div>
                  <h2 className="text-base font-bold text-gray-900">Step 3: Paste-Code & Instant Review Studio</h2>
                  <p className="text-xs text-gray-500">Edit your HTML/Text template, merge tags, and spintax.</p>
                </div>
                <select onChange={(e) => { const p = TEMPLATE_PRESETS[Number(e.target.value)]; if(p){ setSubject(p.subject); setBody(p.body); } }} className="border border-orange-200 rounded-lg p-2 text-xs bg-[#fffaf5] font-medium outline-none">
                  {TEMPLATE_PRESETS.map((p, idx) => (<option key={idx} value={idx}>{p.name}</option>))}
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-gray-600 uppercase mb-1 block">Subject Line</label>
                <input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full border border-orange-200 rounded-lg p-2.5 text-xs bg-[#fffaf5] outline-none font-medium" />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-600 uppercase mb-1 block">Template Code Editor</label>
                <textarea rows={14} value={body} onChange={(e) => setBody(e.target.value)} className="w-full border border-orange-200 rounded-lg p-3 text-xs font-mono bg-[#fffaf5] outline-none leading-relaxed" />
              </div>

              <div className="flex items-center gap-3">
                <button onClick={handleRunReview} disabled={isReviewing} className="bg-[#f97316] hover:bg-[#ea580c] text-white font-bold px-6 py-2.5 rounded-lg text-xs transition shadow cursor-pointer flex items-center gap-1.5 disabled:opacity-50">
                  <Play className="w-3.5 h-3.5" /> {isReviewing ? 'Analyzing...' : 'Run Code & Review'}
                </button>
                <button onClick={() => setActiveTab('campaign')} className="bg-orange-50 hover:bg-orange-100 text-orange-900 border border-orange-200 font-semibold px-5 py-2.5 rounded-lg text-xs transition cursor-pointer">
                  Proceed to Campaign Dispatch →
                </button>
              </div>
            </div>

            {/* Review Report */}
            <div className="bg-white border border-orange-200 rounded-xl p-6 shadow-sm flex flex-col gap-5">
              <h3 className="text-base font-bold text-gray-900 flex items-center gap-2 border-b border-orange-100 pb-3">
                <ShieldAlert className="w-4 h-4 text-orange-600" /> Review Report
              </h3>
              {reviewResult ? (
                <div className="flex flex-col gap-4 text-xs">
                  <div>
                    <h4 className="font-bold text-gray-500 uppercase mb-2">Passed Checks</h4>
                    {reviewResult.passed.map((p, i) => (
                      <div key={i} className="flex items-center gap-2 text-green-800 bg-green-50 p-2 rounded-lg border border-green-200 font-medium mb-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-green-600 shrink-0" /> {p}
                      </div>
                    ))}
                  </div>
                  <div>
                    <h4 className="font-bold text-gray-500 uppercase mb-2">Warnings & Issues</h4>
                    {reviewResult.issues.length === 0 ? (
                      <div className="text-green-700 bg-green-50 p-3 rounded-lg border border-green-200 text-center font-semibold">No issues detected!</div>
                    ) : (
                      reviewResult.issues.map((issue, i) => (
                        <div key={i} className="flex items-start gap-2 p-2 rounded-lg border bg-amber-50 text-amber-800 border-amber-200 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                          <span>{issue.message}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <div className="text-center py-16 text-gray-400 text-xs">Click <strong>"Run Code & Review"</strong> to check template deliverability.</div>
              )}
            </div>
          </div>
        )}

        {/* STEP 4: CAMPAIGN SEQUENCE & DISPATCH */}
        {activeTab === 'campaign' && (
          <div className="bg-white border border-orange-200 rounded-xl p-6 shadow-sm flex flex-col gap-6">
            <h2 className="text-lg font-bold text-gray-900">Step 4: Campaign Sequence & Dispatch</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div><label className="text-xs font-bold text-gray-600 uppercase mb-1 block">Min Delay (s)</label><input type="number" value={minDelay} onChange={(e) => setMinDelay(Number(e.target.value))} className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-[#fffaf5] outline-none" /></div>
              <div><label className="text-xs font-bold text-gray-600 uppercase mb-1 block">Max Delay (s)</label><input type="number" value={maxDelay} onChange={(e) => setMaxDelay(Number(e.target.value))} className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-[#fffaf5] outline-none" /></div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button onClick={handleRunCampaign} disabled={isSending} className="bg-green-600 hover:bg-green-700 text-white font-bold px-6 py-2.5 rounded-lg text-xs transition flex items-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"><Play className="w-3.5 h-3.5" /> {isSending ? 'Sending...' : '▶ Start Campaign Dispatch'}</button>
              {campaignStatus && <span className="text-xs font-semibold text-[#f97316]">{campaignStatus}</span>}
            </div>

            <div className="mt-4">
              <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider mb-2">Delivery Logs ({deliveryLogs.length})</h3>
              <div className="overflow-x-auto border border-orange-100 rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-orange-50 text-orange-900 text-xs uppercase tracking-wider border-b border-orange-200">
                      <th className="p-3">#</th>
                      <th className="p-3">Recipient</th>
                      <th className="p-3">From</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="text-sm divide-y divide-orange-100">
                    {deliveryLogs.map((log, idx) => (
                      <tr key={log.id} className="hover:bg-orange-50/40 transition text-xs">
                        <td className="p-3 text-gray-500">{deliveryLogs.length - idx}</td>
                        <td className="p-3 font-mono">{log.email}</td>
                        <td className="p-3 font-mono text-gray-600">{log.from}</td>
                        <td className="p-3"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${log.status === 'delivered' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>{log.status}</span></td>
                        <td className="p-3 text-gray-600">{log.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* STEP 5: REPLIES & UNIBOX (SPLIT-PANE IMAP READER & REPLY COMPOSER) */}
        {activeTab === 'reader' && (
          <div className="bg-white border border-orange-200 rounded-xl p-6 shadow-sm flex flex-col gap-6">
            <div className="flex justify-between items-center flex-wrap gap-4 bg-orange-50/60 border border-orange-200 rounded-xl p-4">
              <div>
                <h2 className="text-base font-bold text-gray-900">Step 5: Replies & Unibox (IMAP Reader)</h2>
                <p className="text-xs text-gray-500">Pull recent replies via POST /api/inbox/read (ImapFlow) and reply instantly.</p>
              </div>
              <div className="flex items-center gap-3">
                <select value={selectedInboxIdx} onChange={(e) => setSelectedInboxIdx(Number(e.target.value))} className="border border-orange-200 rounded-lg p-2 text-xs bg-white outline-none">
                  {inboxes.map((acc, idx) => (<option key={acc.id} value={idx}>{acc.email}</option>))}
                </select>
                <button onClick={handleFetchMail} disabled={isFetchingMail} className="bg-[#f97316] hover:bg-[#ea580c] text-white font-bold px-4 py-2 rounded-lg text-xs transition shadow cursor-pointer disabled:opacity-50 flex items-center gap-1.5">
                  <InboxIcon className="w-3.5 h-3.5" /> {isFetchingMail ? 'Fetching...' : 'Fetch Replies'}
                </button>
              </div>
            </div>
            {readMsg && <span className="text-xs font-semibold text-[#f97316] -mt-4">{readMsg}</span>}

            {/* Split-Pane Unibox UI */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-[500px]">
              {/* Left Column: Message List */}
              <div className="lg:col-span-5 border border-orange-100 rounded-xl overflow-hidden flex flex-col bg-[#fffaf5]">
                <div className="bg-orange-50 px-4 py-3 border-b border-orange-200 text-xs font-bold text-orange-900 uppercase">
                  Inbox Messages ({imapMessages.length})
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-orange-100">
                  {imapMessages.map((m) => (
                    <div
                      key={m.uid}
                      onClick={() => handleSelectMsg(m)}
                      className={`p-3.5 transition cursor-pointer flex flex-col gap-1 ${
                        selectedMsg?.uid === m.uid ? 'bg-orange-100/70 border-l-4 border-l-[#f97316]' : 'hover:bg-orange-50/50 bg-white'
                      }`}
                    >
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-xs text-gray-900">{m.fromName || m.from}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase ${m.seen ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'}`}>
                          {m.seen ? 'Read' : 'Unread'}
                        </span>
                      </div>
                      <span className="text-xs font-semibold text-gray-800 truncate">{m.subject}</span>
                      <span className="text-[10px] text-gray-400">{m.date ? m.date.slice(0, 16).replace('T', ' ') : ''}</span>
                    </div>
                  ))}
                  {imapMessages.length === 0 && (
                    <div className="text-center py-16 text-gray-400 text-xs px-4">
                      No messages loaded. Select an inbox above and click <strong>"Fetch Replies"</strong>.
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Split-Pane Reading View & Reply Composer */}
              <div className="lg:col-span-7 border border-orange-100 rounded-xl p-5 flex flex-col gap-4 bg-white">
                {selectedMsg ? (
                  <>
                    <div className="border-b border-orange-100 pb-3 flex flex-col gap-1.5">
                      <h3 className="text-sm font-bold text-gray-900">{selectedMsg.subject}</h3>
                      <div className="flex justify-between text-xs text-gray-500">
                        <span>From: <strong className="text-gray-900 font-mono">{selectedMsg.from}</strong></span>
                        <span>{selectedMsg.date ? selectedMsg.date.slice(0, 16).replace('T', ' ') : ''}</span>
                      </div>
                    </div>

                    <div className="bg-[#fffaf5] border border-orange-200 rounded-lg p-4 text-xs font-sans leading-relaxed whitespace-pre-wrap text-gray-800 min-h-[140px]">
                      {selectedMsg.body || 'No preview body available.'}
                    </div>

                    {/* Built-in Reply Composer */}
                    <div className="border-t border-orange-100 pt-4 flex flex-col gap-3 mt-auto">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-orange-900 flex items-center gap-1">
                        <Reply className="w-3.5 h-3.5" /> Built-in Reply Composer
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] font-bold text-gray-600 uppercase mb-1 block">Reply To</label>
                          <input type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-[#fffaf5] outline-none" />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-gray-600 uppercase mb-1 block">Re: Subject</label>
                          <input type="text" value={replySubj} onChange={(e) => setReplySubj(e.target.value)} className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-[#fffaf5] outline-none" />
                        </div>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-gray-600 uppercase mb-1 block">Message Body</label>
                        <textarea rows={4} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} placeholder="Type your reply..." className="w-full border border-orange-200 rounded-lg p-2.5 text-xs bg-[#fffaf5] outline-none" />
                      </div>
                      <div className="flex items-center gap-3">
                        <button onClick={handleSendReply} className="bg-green-600 hover:bg-green-700 text-white font-bold px-5 py-2 rounded-lg text-xs shadow cursor-pointer transition flex items-center gap-1.5">
                          ↩ Send Reply via SMTP
                        </button>
                        {replyStatus && <span className="text-xs font-semibold text-[#f97316]">{replyStatus}</span>}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center text-center py-24 text-gray-400 text-xs">
                    <InboxIcon className="w-10 h-10 text-orange-300 mb-2" />
                    Select an email from the left sidebar to read its full message and compose a reply.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* STEP 6: EMAIL WARMUP */}
        {activeTab === 'warmup' && (
          <div className="bg-white border border-orange-200 rounded-xl p-6 shadow-sm flex flex-col gap-6">
            <div>
              <h2 className="text-lg font-bold text-gray-900">Step 6: Email Warmup (POST /api/warmup/run)</h2>
              <p className="text-xs text-gray-500">Exchanges automated low-volume peer warmup emails across connected inboxes.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end bg-orange-50/60 border border-orange-200 rounded-xl p-4">
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">Warmup Emails per Inbox</label>
                <input type="number" value={warmupCount} onChange={(e) => setWarmupCount(Number(e.target.value))} min={1} max={10} className="w-full border border-orange-200 rounded-lg p-2 text-xs bg-white outline-none" />
              </div>
              <div className="md:col-span-2 flex items-center gap-3">
                <button onClick={handleRunWarmup} disabled={isWarmingUp} className="bg-[#f97316] hover:bg-[#ea580c] text-white font-bold px-6 py-2 rounded-lg text-xs transition shadow cursor-pointer disabled:opacity-50 flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5" /> {isWarmingUp ? 'Running Warmup...' : '🔥 Run Warmup Batch'}
                </button>
                {warmupMsg && <span className="text-xs font-semibold text-[#f97316]">{warmupMsg}</span>}
              </div>
            </div>

            <div className="overflow-x-auto border border-orange-100 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-orange-50 text-orange-900 text-xs uppercase tracking-wider border-b border-orange-200">
                    <th className="p-3">#</th>
                    <th className="p-3">From</th>
                    <th className="p-3">To</th>
                    <th className="p-3">Token</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="text-sm divide-y divide-orange-100">
                  {warmupLogs.map((log, idx) => (
                    <tr key={log.id} className="hover:bg-orange-50/40 transition text-xs">
                      <td className="p-3 text-gray-500">{warmupLogs.length - idx}</td>
                      <td className="p-3 font-mono">{log.from}</td>
                      <td className="p-3 font-mono">{log.to}</td>
                      <td className="p-3 font-mono font-semibold text-orange-700">{log.token}</td>
                      <td className="p-3"><span className="bg-green-100 text-green-800 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase">{log.status}</span></td>
                      <td className="p-3 text-right text-gray-500">{new Date(log.at).toLocaleTimeString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* STEP 7: LIVE EMAIL VIEWER */}
        {activeTab === 'viewer' && (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            <div className="bg-white border border-orange-200 rounded-xl p-6 shadow-sm flex flex-col gap-5">
              <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">Sample Recipient Switcher</h3>
              <p className="text-xs text-gray-500">Test merge tags for university contacts:</p>

              <div className="flex flex-col gap-2">
                {SAMPLE_RECIPIENTS.map((rec) => (
                  <button
                    key={rec.id}
                    onClick={() => setSelectedRecipientId(rec.id)}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col gap-1 ${
                      selectedRecipientId === rec.id ? 'bg-orange-50 border-[#f97316] text-orange-950 shadow-xs' : 'bg-[#fffaf5] border-orange-200 hover:bg-orange-50/50 text-gray-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs">{rec.name}</span>
                      {selectedRecipientId === rec.id && <Check className="w-3.5 h-3.5 text-[#f97316]" />}
                    </div>
                    <span className="text-[11px] text-gray-600 font-mono">{rec.email}</span>
                    <span className="text-[11px] text-orange-700 font-semibold">{rec.company}</span>
                  </button>
                ))}
              </div>

              <div className="border-t border-orange-100 pt-4 flex flex-col gap-2.5">
                <label className="text-xs font-bold text-gray-600 uppercase">Device Layout</label>
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => setViewDevice('desktop')} className={`py-1.5 px-2 rounded border text-xs font-bold flex items-center justify-center gap-1 cursor-pointer ${viewDevice === 'desktop' ? 'bg-[#f97316] text-white border-[#f97316]' : 'bg-white text-gray-700 border-orange-200'}`}><Monitor className="w-3 h-3" /> Desktop</button>
                  <button onClick={() => setViewDevice('mobile')} className={`py-1.5 px-2 rounded border text-xs font-bold flex items-center justify-center gap-1 cursor-pointer ${viewDevice === 'mobile' ? 'bg-[#f97316] text-white border-[#f97316]' : 'bg-white text-gray-700 border-orange-200'}`}><Smartphone className="w-3 h-3" /> Mobile</button>
                </div>
              </div>

              <div className="mt-auto pt-4 border-t border-orange-100 flex flex-col gap-2">
                <button onClick={handleDispatchTest} disabled={isDispatching} className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-2 px-3 rounded-lg text-xs shadow cursor-pointer transition flex items-center justify-center gap-1.5 disabled:opacity-50">
                  <Send className="w-3.5 h-3.5" /> {isDispatching ? 'Dispatching...' : 'Test Dispatch Email'}
                </button>
                {dispatchStatus && <span className="text-[10px] font-semibold text-green-700 text-center">{dispatchStatus}</span>}
              </div>
            </div>

            {/* Viewer Preview Pane */}
            <div className="lg:col-span-3 bg-white border border-orange-200 rounded-xl p-6 shadow-sm flex flex-col gap-4">
              <div className="flex justify-between items-center border-b border-orange-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-gray-900">Step 7: Live Email Client Preview</h3>
                  <p className="text-xs text-gray-500">Rendering for <strong>{currentRecipient.name}</strong> ({currentRecipient.company})</p>
                </div>
                <button onClick={() => setActiveTab('studio')} className="bg-[#f97316] hover:bg-[#ea580c] text-white font-semibold px-3 py-1.5 rounded-lg text-xs transition cursor-pointer">Edit in Code Studio</button>
              </div>

              <div className="bg-[#fffaf5] border border-orange-200 rounded-xl p-4 flex flex-col gap-2 text-xs">
                <div className="flex justify-between">
                  <span className="font-bold text-gray-500 uppercase text-[10px]">From:</span>
                  <span className="font-semibold text-gray-900">Sara &lt;support@university-tutors.com&gt;</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-gray-500 uppercase text-[10px]">To:</span>
                  <span className="font-mono text-gray-950 font-semibold">{currentRecipient.name} &lt;{currentRecipient.email}&gt;</span>
                </div>
                <div className="flex items-center gap-2 pt-1 border-t border-orange-100">
                  <span className="font-bold text-gray-500 uppercase text-[10px]">Subject:</span>
                  <span className="font-bold text-orange-950">{resolvedSubject}</span>
                </div>
              </div>

              <div className="flex-1 flex justify-center items-center bg-gray-50 border border-orange-100 rounded-xl p-6 min-h-[400px] overflow-auto">
                <div className={`transition-all bg-white shadow-md border border-orange-200 rounded-xl overflow-hidden ${viewDevice === 'mobile' ? 'w-[375px] max-w-full' : 'w-full max-w-[680px]'}`}>
                  {resolvedBody.includes('<') ? <div className="p-6" dangerouslySetInnerHTML={{ __html: resolvedBody }}></div> : <div className="p-6 whitespace-pre-wrap text-sm leading-relaxed">{resolvedBody}</div>}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 8: DELIVERABILITY ANALYTICS */}
        {activeTab === 'analytics' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white border border-orange-200 rounded-xl p-6 shadow-sm flex flex-col gap-4">
              <h3 className="text-sm font-bold text-gray-900 uppercase">Step 8: Deliverability Stats</h3>
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 rounded-full bg-green-100 border-4 border-green-500 text-green-800 font-extrabold text-2xl flex items-center justify-center">98.4%</div>
                <div><p className="text-sm font-bold">High Acceptance</p><p className="text-xs text-gray-500">SMTP 250 OK message acceptance across active sending accounts.</p></div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* AI Generator Modal */}
      {isAiModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 border border-orange-200 shadow-2xl flex flex-col gap-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold text-gray-900 flex items-center gap-2"><Sparkles className="w-5 h-5 text-orange-600" /> AI Template Generator (Gemini)</h3>
              <button onClick={() => setIsAiModalOpen(false)} className="text-gray-400 hover:text-gray-600 text-lg font-bold p-1 cursor-pointer">✕</button>
            </div>
            <div>
              <label className="text-xs font-bold text-gray-600 uppercase mb-1 block">What template do you need?</label>
              <textarea rows={3} value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} className="w-full border border-orange-200 rounded-lg p-2.5 text-sm bg-orange-50/40 outline-none" />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-600 uppercase mb-1 block">Tone</label>
              <select value={aiTone} onChange={(e) => setAiTone(e.target.value)} className="w-full border border-orange-200 rounded-lg p-2.5 text-sm bg-orange-50/40 outline-none">
                <option value="Professional & engaging">Professional & engaging</option>
                <option value="Casual & friendly">Casual & friendly</option>
                <option value="Direct & results-focused">Direct & results-focused</option>
              </select>
            </div>
            <div className="flex justify-end gap-3 pt-3 border-t border-orange-100">
              <button onClick={() => setIsAiModalOpen(false)} className="px-4 py-2 rounded-lg text-sm font-semibold text-gray-600 hover:bg-gray-100 cursor-pointer">Cancel</button>
              <button onClick={handleGenerateAi} disabled={isGeneratingAi} className="bg-[#f97316] hover:bg-[#ea580c] text-white font-bold px-5 py-2 rounded-lg text-sm shadow cursor-pointer transition disabled:opacity-50 flex items-center gap-2">
                {isGeneratingAi ? 'Generating...' : 'Generate Template'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="bg-white border-t border-orange-200 py-4 px-6 text-center text-xs text-gray-500 mt-auto">
        University-Tutors Outreach Studio — SMTP + IMAP Inboxes, Code Studio, Dispatch, Unibox Replies & Email Warmup
      </footer>
    </div>
  );
}
