import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowRight,
  BookOpen,
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  HelpCircle,
  Lock,
  MousePointerClick,
  Play,
  RefreshCw,
  Sparkles,
  Star,
  UserRound,
  X,
} from 'lucide-react';
import { api } from '@/lib/axios';
import CrmLiveTour from './CrmLiveTour';

const TOUR_STEPS = [
  {
    key: 'welcome',
    badge: 'Welcome to CRM',
    title: 'How Lead, Contact, Account & Deal Work Together',
    subtitle: 'Your ERP follows the standard Zoho-style CRM flow — update each fact in one place.',
    icon: Sparkles,
    accent: 'from-blue-600 to-indigo-600',
    route: null,
    routeLabel: '',
    body: 'A company, the people in it, and each order change at different times. A dairy stays the same company when its purchase manager leaves, and it can order many times. Keeping these four records separate keeps your data clean and synced automatically.',
    highlights: [
      'Lead = maybe customer (temporary enquiry, convert once)',
      'Account = the company (linked 1:1 with ERP Customer)',
      'Contact = the human you speak to (many per Account)',
      'Deal = one sales chance or repeat order (many per Account)',
    ],
  },
  {
    key: 'leads',
    badge: 'Step 1 · Capture',
    title: 'Leads — Unqualified Enquiries',
    subtitle: 'Use a Lead whenever someone shows interest but you do not yet know if they will buy.',
    icon: Sparkles,
    accent: 'from-indigo-600 to-violet-600',
    route: '/crm/leads',
    routeLabel: 'Open Leads',
    body: 'Leads hold both person and company details together from phone calls, website enquiries, business cards, or trade fairs. Log calls, notes, tasks, and follow-ups here until the interest is real.',
    highlights: [
      'Click Convert once they are genuinely interested',
      'Choose an existing Account/Customer (no duplicates) or create a new one',
      'After conversion, the Lead locks as read-only history with links to all three records',
    ],
  },
  {
    key: 'accounts',
    badge: 'Step 2 · Company',
    title: 'Accounts — The Business Master',
    subtitle: 'Permanent record for the company, linked directly to your ERP Customer master.',
    icon: Building2,
    accent: 'from-blue-600 to-cyan-600',
    route: '/crm/accounts',
    routeLabel: 'Open Accounts',
    body: 'All people (Contacts) and sales chances (Deals) sit under the Account. In your ERP, editing an Account keeps billing, orders, and GST synced with the linked Customer master.',
    highlights: [
      'Company moved address? Edit the Account — ERP Customer updates automatically',
      'Company name changes reflect on linked Deals and Contacts',
      'Use + Contact and + Deal right inside an Account page for repeat buyers',
    ],
  },
  {
    key: 'contacts',
    badge: 'Step 3 · People',
    title: 'Contacts — People at That Company',
    subtitle: 'Owner, Purchase Manager, and Accounts Head can all be Contacts under one Account.',
    icon: UserRound,
    accent: 'from-teal-600 to-emerald-600',
    route: '/crm/contacts',
    routeLabel: 'Open Contacts',
    body: 'One Account can have many Contacts. Mark one of them as the Primary Contact so edits to their name, phone, or email automatically sync to the ERP Customer master.',
    highlights: [
      'Phone number changed? Edit the Contact, never the old converted Lead',
      'Contact name updates automatically on linked Deals and Meeting invites',
      'Only one Contact per Account is marked Primary at a time',
    ],
  },
  {
    key: 'deals',
    badge: 'Step 4 · Revenue',
    title: 'Deals — Track Every Sales Chance',
    subtitle: 'A Deal (Opportunity) is one possible sale — not the customer.',
    icon: Briefcase,
    accent: 'from-violet-600 to-purple-600',
    route: '/crm/deals',
    routeLabel: 'Open Deals',
    body: 'Move each Deal through pipeline stages from Qualification to Closed Won or Closed Lost. When a repeat order arrives next season, add a new Deal under the same Account — never create a new Account.',
    highlights: [
      'Changing Account or Contact on a Deal syncs the linked Customer & names automatically',
      'Marking a Deal Closed Lost requires a Lost Reason for reporting',
      'Losing a Deal never deletes the Account or Contacts',
    ],
  },
  {
    key: 'sync',
    badge: 'Auto-Sync Rules',
    title: 'What Updates Automatically After Conversion',
    subtitle: 'Always edit the live record — never go back to edit a converted Lead.',
    icon: RefreshCw,
    accent: 'from-emerald-600 to-teal-600',
    route: null,
    routeLabel: '',
    body: 'Your CRM keeps all linked records synchronized behind the scenes so your sales, billing, and dispatch teams always see the latest truth.',
    syncTable: [
      { edit: 'Account', effect: 'ERP Customer (name, phone, address) updates. Company name updates on Deals & Contacts. Converted Lead saved copy syncs.' },
      { edit: 'Contact', effect: 'Name updates on linked Deals & Meeting invites. If Primary Contact, ERP Customer contact details update too.' },
      { edit: 'Deal', effect: 'Changing Account syncs Customer & company name. Changing Contact syncs contact name. Closed Lost requires a Lost Reason.' },
      { edit: 'Lead (Converted)', effect: 'Locked as read-only history. Edit the Account, Contact, or Deal instead.' },
    ],
  },
  {
    key: 'done',
    badge: 'Ready!',
    title: 'You Are All Set',
    subtitle: 'Remember: Lead = maybe customer. Convert once. Then work in Account, Contact, and Deal.',
    icon: CheckCircle2,
    accent: 'from-blue-600 to-emerald-600',
    route: '/crm/leads',
    routeLabel: 'Go to Leads',
    body: 'You can replay this tour or open the complete CRM Guide (including the ABC Dairy worked example and FAQ) anytime using the Guide button in the bottom-right corner.',
    highlights: [
      'Same company enquires again? Add a new Deal under the existing Account',
      'New person joins at the company? Add a new Contact under that Account',
      'Access this playbook anytime via "? Guide & Tour"',
    ],
  },
];

const AT_A_GLANCE = [
  { record: 'Lead', meaning: 'A new enquiry, not yet checked. Holds person and company details together.', example: 'Mr. Ravi from ABC Dairy calls about bulk kulfi (LD-0001).', cls: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60' },
  { record: 'Account', meaning: 'The company you do business with. Linked to ERP Customer for billing, orders and GST.', example: 'ABC Dairy Pvt Ltd (ACC-0001).', cls: 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60' },
  { record: 'Contact', meaning: 'A person at that company. One Account can have many (one can be Primary).', example: 'Mr. Ravi (Purchase Manager), Ms. Priya (Accounts).', cls: 'text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60' },
  { record: 'Deal', meaning: 'One sales chance, with amount, closing date and stage. One Account can have many.', example: '₹2,50,000 Festival Kulfi Order, in Negotiation (75%).', cls: 'text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/60' },
];

const WORKED_EXAMPLE = [
  { stage: 'First call', what: 'Mr. Ravi asks about bulk kulfi. You create a Lead and note the call.', records: 'Lead LD-0001' },
  { stage: 'Follow-up', what: 'You add tasks and notes until you know the interest is real.', records: 'Lead LD-0001' },
  { stage: 'Convert', what: 'You click Convert and create the company (or pick it if it already exists).', records: 'Account ACC-0001, Contact Ravi, new Deal; Lead locked' },
  { stage: 'Selling', what: 'The ₹2,50,000 Festival Kulfi Order reaches Negotiation (75%).', records: 'Deal' },
  { stage: 'Result', what: 'The Deal ends as Won, or as Lost with a Lost Reason.', records: 'Deal' },
  { stage: 'Later on', what: 'Ms. Priya from Accounts joins the discussion. A new order comes up next season.', records: 'Add a Contact and a new Deal under ACC-0001. No new Lead or Account.' },
];

const AUTO_SYNC_ROWS = [
  { edit: 'Account', happens: "ERP Customer (name, phone, address) is updated. The company name changes on linked Deals and Contacts. The converted Lead's saved copy also stays in sync." },
  { edit: 'Contact', happens: 'The name changes on linked Deals. Meeting participant name and email are updated. For the primary contact, ERP Customer contact details are updated too.' },
  { edit: 'Deal', happens: 'Change the Account and the customer link and company name follow. Change the Contact and the contact name follows. Marking it Closed Lost needs a Lost Reason.' },
  { edit: 'Lead', happens: 'Not allowed after conversion. Edit the Account, Contact or Deal instead.' },
];

const FAQS = [
  { q: 'The same company enquires again. What do I do?', a: 'Add a new Deal to the existing Account. If it arrived as a new Lead, link the existing Account or Customer when converting.' },
  { q: 'Ravi changed his phone number. Where do I edit it?', a: 'On the Contact, not the old Lead. If he is the primary contact, the ERP Customer contact details update too.' },
  { q: 'The company moved to a new address. Where do I edit it?', a: 'Edit the Account. The ERP Customer is updated from it.' },
  { q: 'We lost the order. Is the customer deleted?', a: 'No. Only that Deal is marked Closed Lost, with a reason. The Account and Contacts remain.' },
];

function FlowDiagram({ compact = false }) {
  return (
    <div className={`rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/60 ${compact ? 'p-3' : 'p-4 sm:p-5'}`}>
      <div className="flex flex-col items-center gap-1.5">
        <div className="w-full max-w-[230px] rounded-xl border-2 border-indigo-400/70 bg-white dark:bg-slate-900 px-3 py-2 text-center shadow-2xs">
          <p className="text-xs font-black text-indigo-700 dark:text-indigo-300 tracking-wide">LEAD</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">maybe a customer</p>
        </div>
        <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-slate-500 dark:text-slate-400">
          <ArrowDown className="h-4 w-4 text-emerald-600" />
          <span>Convert (once)</span>
        </div>
        <div className="w-full max-w-[230px] rounded-xl border-2 border-blue-500/80 bg-white dark:bg-slate-900 px-3 py-2 text-center shadow-2xs">
          <p className="text-xs font-black text-blue-700 dark:text-blue-300 tracking-wide">ACCOUNT</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">the company (= ERP Customer)</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-2 w-full max-w-[500px] pt-2">
          <div className="rounded-xl border-2 border-teal-500/70 bg-white dark:bg-slate-900 px-3 py-2 text-center shadow-2xs">
            <p className="text-xs font-black text-teal-700 dark:text-teal-300 tracking-wide">CONTACT</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">the person</p>
          </div>
          <div className="flex flex-row sm:flex-col items-center justify-center gap-1 text-[10px] font-bold text-slate-500 dark:text-slate-400 px-1">
            <ArrowRight className="h-3.5 w-3.5 text-slate-400 rotate-90 sm:rotate-0" />
            <span className="whitespace-nowrap">linked to Deal</span>
          </div>
          <div className="rounded-xl border-2 border-violet-500/70 bg-white dark:bg-slate-900 px-3 py-2 text-center shadow-2xs">
            <p className="text-xs font-black text-violet-700 dark:text-violet-300 tracking-wide">DEAL</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">the sales chance</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * First-time interactive CRM Tour (skippable, synced per user via localStorage + /crm/tour-status)
 * plus a replayable Full CRM Guide modal matching the Zoho-style Lead → Account / Contact / Deal playbook.
 */
export default function CrmGuideTour({ bootstrap }) {
  const navigate = useNavigate();
  const userId = bootstrap?.currentUser?.id || '';
  const storageKey = useMemo(() => (userId ? `crm_tour_seen_${userId}` : 'crm_tour_seen_anon'), [userId]);

  const [liveTourOpen, setLiveTourOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideTab, setGuideTab] = useState('overview'); // 'overview' | 'flow' | 'sync'
  const [menuOpen, setMenuOpen] = useState(false);

  // Check per-user tour status once bootstrap resolves (skip if already seen in localStorage or DB)
  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    try {
      if (localStorage.getItem(storageKey) === '1') return undefined;
    } catch { /* ignore storage errors */ }

    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/crm/tour-status');
        if (cancelled) return;
        if (res.data?.seen) {
          try { localStorage.setItem(storageKey, '1'); } catch { /* ignore */ }
        } else {
          // Launch the LIVE spotlight click-and-fill tour directly on first visit
          setLiveTourOpen(true);
        }
      } catch {
        // Fallback: if API fails, do not block user; keep tour available via Guide button
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [userId, storageKey]);

  const persistSeen = useCallback(async () => {
    try { localStorage.setItem(storageKey, '1'); } catch { /* ignore */ }
    if (userId) {
      try { await api.post('/crm/tour-status', { seen: true }); } catch { /* ignore */ }
    }
  }, [storageKey, userId]);

  const closeTour = useCallback(() => {
    setTourOpen(false);
    setLiveTourOpen(false);
    persistSeen();
  }, [persistSeen]);

  const startLiveTour = useCallback(() => {
    setMenuOpen(false);
    setGuideOpen(false);
    setTourOpen(false);
    setLiveTourOpen(true);
  }, []);

  const startTour = useCallback(() => {
    setMenuOpen(false);
    setGuideOpen(false);
    setLiveTourOpen(false);
    setStepIdx(0);
    setTourOpen(true);
  }, []);

  const openGuide = useCallback((tab = 'overview') => {
    setMenuOpen(false);
    setTourOpen(false);
    setLiveTourOpen(false);
    setGuideTab(tab);
    setGuideOpen(true);
  }, []);

  // Keyboard shortcuts: Escape closes, arrows step tour
  useEffect(() => {
    if (!tourOpen && !guideOpen && !menuOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (tourOpen) closeTour();
        if (guideOpen) setGuideOpen(false);
        if (menuOpen) setMenuOpen(false);
      } else if (tourOpen && e.key === 'ArrowRight') {
        setStepIdx((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
      } else if (tourOpen && e.key === 'ArrowLeft') {
        setStepIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tourOpen, guideOpen, menuOpen, closeTour]);

  const step = TOUR_STEPS[stepIdx] || TOUR_STEPS[0];
  const StepIcon = step.icon;
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === TOUR_STEPS.length - 1;
  const pct = Math.round(((stepIdx + 1) / TOUR_STEPS.length) * 100);

  return (
    <>
      {/* Subtle floating Guide & Tour trigger pill (does not alter page headers or scroll bars) */}
      <div className="fixed bottom-4 right-4 z-[900] flex flex-col items-end gap-2">
        {menuOpen && (
          <div className="w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-1.5 text-xs space-y-0.5">
            <button
              type="button"
              onClick={startLiveTour}
              className="w-full px-3 py-2 rounded-lg text-left font-bold text-blue-700 dark:text-blue-300 bg-blue-50/70 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-950/70 flex items-center gap-2 cursor-pointer"
            >
              <MousePointerClick className="h-3.5 w-3.5 text-blue-600 shrink-0" />
              <span>Start Live Tour (Click &amp; Fill)</span>
            </button>
            <button
              type="button"
              onClick={startTour}
              className="w-full px-3 py-2 rounded-lg text-left font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span>Quick Overview Slides</span>
            </button>
            <button
              type="button"
              onClick={() => openGuide('overview')}
              className="w-full px-3 py-2 rounded-lg text-left font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
            >
              <BookOpen className="h-3.5 w-3.5 text-blue-600 shrink-0" />
              <span>Open Full CRM Guide</span>
            </button>
            <button
              type="button"
              onClick={() => openGuide('flow')}
              className="w-full px-3 py-2 rounded-lg text-left font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
            >
              <Compass className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
              <span>ABC Dairy Example</span>
            </button>
            <button
              type="button"
              onClick={() => openGuide('sync')}
              className="w-full px-3 py-2 rounded-lg text-left font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-teal-600 shrink-0" />
              <span>Auto-Sync &amp; FAQ</span>
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={() => setMenuOpen((p) => !p)}
          title="CRM Guide & Interactive Tour"
          className="h-9 px-3 rounded-full bg-slate-900 dark:bg-blue-600 hover:bg-blue-700 text-white shadow-lg border border-white/15 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <HelpCircle className="h-4 w-4 shrink-0" />
          <span className="hidden sm:inline">CRM Guide</span>
        </button>
      </div>

      {/* First-Time / Replayable Interactive Tour Modal */}
      {tourOpen && (
        <div
          className="fixed inset-0 z-[1250] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="CRM Interactive Tour"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Gradient header */}
            <div className={`bg-gradient-to-r ${step.accent} px-5 py-4 text-white relative`}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                    <StepIcon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-white/85">
                      {step.badge} · Step {stepIdx + 1} of {TOUR_STEPS.length}
                    </p>
                    <h2 className="text-base sm:text-lg font-black leading-snug mt-0.5">{step.title}</h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeTour}
                  className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white cursor-pointer shrink-0 inline-flex items-center gap-1"
                  title="Skip tour"
                >
                  Skip <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="text-xs text-white/90 mt-2 leading-relaxed">{step.subtitle}</p>
              {/* Progress bar */}
              <div className="mt-3 h-1.5 w-full rounded-full bg-white/25 overflow-hidden">
                <div className="h-full bg-white rounded-full transition-all duration-300" style={{ width: `${pct}%` }} />
              </div>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs text-slate-700 dark:text-slate-200">
              <p className="leading-relaxed">{step.body}</p>

              {step.key === 'welcome' && <FlowDiagram compact />}

              {step.highlights && (
                <ul className="space-y-2">
                  {step.highlights.map((h) => (
                    <li key={h} className="flex items-start gap-2 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-3 py-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              )}

              {step.syncTable && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <table className="w-full text-left text-[11.5px]">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2 font-bold w-28">When you edit</th>
                        <th className="px-3 py-2 font-bold">What updates automatically</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {step.syncTable.map((row) => (
                        <tr key={row.edit}>
                          <td className="px-3 py-2 font-bold text-slate-900 dark:text-white align-top">{row.edit}</td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{row.effect}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {step.route && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      navigate(step.route);
                      if (isLast) closeTour();
                    }}
                    className="h-8 px-3 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-blue-100"
                  >
                    {step.routeLabel} <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  {isLast && (
                    <button
                      type="button"
                      onClick={() => {
                        persistSeen();
                        openGuide('overview');
                      }}
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-50"
                    >
                      <BookOpen className="h-3.5 w-3.5 text-blue-600" /> Open Full Guide
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Footer Navigation */}
            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {TOUR_STEPS.map((s, idx) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setStepIdx(idx)}
                    aria-label={`Go to step ${idx + 1}: ${s.title}`}
                    className={`h-2 rounded-full transition-all cursor-pointer ${
                      idx === stepIdx ? 'w-6 bg-blue-600' : 'w-2 bg-slate-300 dark:bg-slate-700 hover:bg-slate-400'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeTour}
                  className="h-8 px-3 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                >
                  Skip Tour
                </button>
                {!isFirst && (
                  <button
                    type="button"
                    onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                    className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Back
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => (isLast ? closeTour() : setStepIdx((i) => i + 1))}
                  className="h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  {isLast ? 'Finish' : 'Next'} {!isLast && <ChevronRight className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full CRM Playbook Guide Modal (matches user PDF) */}
      {guideOpen && (
        <div
          className="fixed inset-0 z-[1250] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="CRM Guide"
        >
          <div className="w-full max-w-3xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/60">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <BookOpen className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                    Lead, Contact, Account &amp; Deal Guide
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Zoho-style CRM playbook — how an enquiry becomes a customer and how records stay in sync
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={startLiveTour}
                  className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <MousePointerClick className="h-3.5 w-3.5" /> Live Tour
                </button>
                <button
                  type="button"
                  onClick={startTour}
                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer hidden sm:inline-flex"
                >
                  <Play className="h-3.5 w-3.5" /> Overview
                </button>
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Close guide"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Guide Tabs */}
            <div className="px-5 pt-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto">
              {[
                { key: 'overview', label: 'Overview & Records' },
                { key: 'flow', label: 'Flow & ABC Dairy Example' },
                { key: 'sync', label: 'Auto-Sync & FAQ' },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setGuideTab(t.key)}
                  className={`px-3.5 py-2 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                    guideTab === t.key
                      ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Guide Body */}
            <div className="p-5 overflow-y-auto space-y-5 text-xs text-slate-700 dark:text-slate-200">
              {guideTab === 'overview' && (
                <>
                  <section className="space-y-1.5">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">Why four records and not one?</h3>
                    <p className="leading-relaxed text-slate-600 dark:text-slate-300">
                      A company, the people in it, and each order change at different times. A dairy stays the same company when its purchase manager leaves, and it can order many times. Keeping these apart means you update each fact in <strong>one place</strong>.
                    </p>
                  </section>

                  <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                      <p className="font-black text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5" /> Lead</p>
                      <p className="text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300">Use it when someone has shown interest but you do not yet know if they will buy (call, web form, business card, trade fair). It is temporary: its job ends at conversion.</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                      <p className="font-black text-blue-700 dark:text-blue-300 flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5" /> Account</p>
                      <p className="text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300">The business itself. It stays as long as you deal with them, and all their people and sales sit under it. Linked to the ERP Customer master for billing, orders and GST.</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                      <p className="font-black text-teal-700 dark:text-teal-300 flex items-center gap-1.5"><UserRound className="h-3.5 w-3.5" /> Contact</p>
                      <p className="text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300">The human you actually speak to (owner, purchase manager, accounts head). Mark one Contact as <span className="inline-flex items-center gap-0.5 font-bold text-amber-600"><Star className="h-3 w-3 fill-amber-400" /> Primary</span> so ERP Customer contact details stay synced.</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                      <p className="font-black text-violet-700 dark:text-violet-300 flex items-center gap-1.5"><Briefcase className="h-3.5 w-3.5" /> Deal (Opportunity)</p>
                      <p className="text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300">One possible sale, not the customer. Moves through pipeline stages from Qualification to Won or Lost. A repeat order is a new Deal under the same Account.</p>
                    </div>
                  </section>

                  <section className="space-y-2">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">At a glance</h3>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
                      <table className="w-full text-left text-[11.5px] min-w-[520px]">
                        <thead className="bg-slate-900 text-white">
                          <tr>
                            <th className="px-3 py-2 font-bold w-24">Record</th>
                            <th className="px-3 py-2 font-bold">What it means</th>
                            <th className="px-3 py-2 font-bold">Example</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {AT_A_GLANCE.map((r) => (
                            <tr key={r.record}>
                              <td className="px-3 py-2.5 align-top">
                                <span className={`px-2 py-0.5 rounded font-bold text-[11px] ${r.cls}`}>{r.record}</span>
                              </td>
                              <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">{r.meaning}</td>
                              <td className="px-3 py-2.5 font-medium text-slate-800 dark:text-slate-100">{r.example}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </>
              )}

              {guideTab === 'flow' && (
                <>
                  <section className="space-y-2">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">How they connect</h3>
                    <FlowDiagram />
                  </section>

                  <section className="space-y-2">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">Steps to follow</h3>
                    <ol className="space-y-2">
                      {[
                        ['Create a Lead.', 'Record calls, notes, tasks and follow-ups on it.'],
                        ['Click Convert', 'when they are really interested (from the Leads list or the Lead page).'],
                        ['Choose the company.', 'Create a new Account and ERP Customer, or pick an existing one to avoid duplicates for repeat buyers.'],
                        ['The system does the rest.', 'It creates or links the Account, adds the Contact, creates the Deal, and locks the Lead as read-only history with links to all three.'],
                      ].map(([bold, rest], i) => (
                        <li key={bold} className="flex items-start gap-2.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 px-3 py-2">
                          <span className="h-5 w-5 rounded-full bg-blue-600 text-white text-[10.5px] font-black flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>
                          <span><strong>{bold}</strong> {rest}</span>
                        </li>
                      ))}
                    </ol>
                  </section>

                  <section className="space-y-2">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">Worked example: ABC Dairy</h3>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
                      <table className="w-full text-left text-[11.5px] min-w-[520px]">
                        <thead className="bg-slate-900 text-white">
                          <tr>
                            <th className="px-3 py-2 font-bold w-24">Stage</th>
                            <th className="px-3 py-2 font-bold">What happens</th>
                            <th className="px-3 py-2 font-bold w-48">Records</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {WORKED_EXAMPLE.map((r) => (
                            <tr key={r.stage}>
                              <td className="px-3 py-2 font-bold text-slate-900 dark:text-white align-top">{r.stage}</td>
                              <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{r.what}</td>
                              <td className="px-3 py-2 font-medium text-blue-700 dark:text-blue-300">{r.records}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </>
              )}

              {guideTab === 'sync' && (
                <>
                  <section className="space-y-2">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">After conversion: what updates automatically</h3>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
                      <table className="w-full text-left text-[11.5px] min-w-[480px]">
                        <thead className="bg-slate-900 text-white">
                          <tr>
                            <th className="px-3 py-2 font-bold w-32">When you edit</th>
                            <th className="px-3 py-2 font-bold">What happens</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {AUTO_SYNC_ROWS.map((r) => (
                            <tr key={r.edit}>
                              <td className="px-3 py-2.5 font-bold text-slate-900 dark:text-white align-top">
                                <span className="inline-flex items-center gap-1">
                                  {r.edit === 'Lead' && <Lock className="h-3 w-3 text-amber-600" />}
                                  {r.edit}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">{r.happens}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="space-y-2.5">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">Common questions</h3>
                    <div className="space-y-2">
                      {FAQS.map((f) => (
                        <div key={f.q} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3">
                          <p className="font-bold text-slate-900 dark:text-white">{f.q}</p>
                          <p className="text-[11.5px] text-slate-600 dark:text-slate-300 mt-1">{f.a}</p>
                        </div>
                      ))}
                    </div>
                  </section>
                </>
              )}

              {/* Golden Rule Callout */}
              <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/40 px-4 py-3 text-[11.5px] text-blue-950 dark:text-blue-100">
                <strong>Remember:</strong> Lead = maybe customer. Convert once. Then work in <strong>Account</strong> (company), <strong>Contact</strong> (person) and <strong>Deal</strong> (money). Never go back to edit the old Lead.
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Non-blocking Live Spotlight Tour (click real buttons & fill real inputs) */}
      <CrmLiveTour
        open={liveTourOpen}
        onClose={closeTour}
        onOpenGuide={openGuide}
      />
    </>
  );
}
