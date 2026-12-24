import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  MousePointerClick,
  PenLine,
  Sparkles,
  X,
} from 'lucide-react';

const LIVE_STEPS = [
  {
    key: 'create-lead',
    badge: 'Step 1 · Capture Enquiry',
    title: 'Click "Create Lead"',
    description: 'Start by capturing a new enquiry — like Mr. Ravi calling from ABC Dairy about bulk kulfi. Leads hold both company & person details until qualified.',
    route: '/crm/leads',
    selectors: ['[data-tour="lead-create-btn"]'],
    kind: 'click',
    actionHint: 'Click the highlighted Create Lead button to open the form.',
  },
  {
    key: 'fill-company',
    badge: 'Step 2 · Fill Data',
    title: 'Enter Company Name',
    description: 'Type the prospect company name in this required field, or click "Fill Example" to test with ABC Dairy Pvt Ltd.',
    route: '/crm/leads/create',
    selectors: ['[data-tour="lead-company-input"]'],
    kind: 'input',
    exampleValue: 'ABC Dairy Pvt Ltd',
    exampleLabel: 'Fill: ABC Dairy Pvt Ltd',
    actionHint: 'Type a Company Name right inside the highlighted box.',
  },
  {
    key: 'fill-lastname',
    badge: 'Step 3 · Fill Data',
    title: 'Enter Contact Last Name',
    description: 'Enter the person you spoke with (required). Later on Convert, this person becomes a linked Contact under the Account.',
    route: '/crm/leads/create',
    selectors: ['[data-tour="lead-lastname-input"]'],
    kind: 'input',
    exampleValue: 'Ravi',
    exampleLabel: 'Fill: Ravi',
    actionHint: 'Type a Last Name right inside the highlighted box.',
  },
  {
    key: 'fill-phone',
    badge: 'Step 4 · Fill Data',
    title: 'Add Phone & Email (Optional)',
    description: 'Adding a phone number lets your sales team call directly from the Lead, Contact, or Deal page.',
    route: '/crm/leads/create',
    selectors: ['[data-tour="lead-phone-input"]'],
    kind: 'input',
    exampleValue: '9876543210',
    exampleLabel: 'Fill: 9876543210',
    actionHint: 'Type a phone number (or skip ahead with Next).',
  },
  {
    key: 'save-lead',
    badge: 'Step 5 · Save Record',
    title: 'Click "Save" to Create the Lead',
    description: 'Saves the Lead to your live database with an auto-number (LD-*). Prefer not to create a test record right now? Click Next to continue exploring.',
    route: '/crm/leads/create',
    selectors: ['[data-tour="lead-save-btn"]'],
    kind: 'click',
    actionHint: 'Click Save to continue — or click Next to skip saving.',
  },
  {
    key: 'convert-lead',
    badge: 'Step 6 · Convert Once',
    title: 'Click "Convert" on a Lead',
    description: 'When the enquiry is serious, Convert creates or links an Account (company), adds the Contact (person), opens a Deal (money), and locks the Lead as read-only history.',
    route: '/crm/leads',
    selectors: ['[data-tour="lead-convert-btn"]', '[data-tour="lead-create-btn"]'],
    kind: 'click',
    actionHint: 'Click Convert on an unconverted Lead (or click Next).',
  },
  {
    key: 'confirm-convert',
    badge: 'Step 7 · Choose Company',
    title: 'Link Existing or Create New Account',
    description: 'In the Convert popup, pick an existing Account/Customer for repeat buyers (avoids duplicates) or create a new one, fill the Deal amount, then click Convert Now.',
    route: '/crm/leads',
    selectors: ['[data-tour="lead-convert-modal"]', '[data-tour="lead-convert-submit"]', '[data-tour="lead-convert-btn"]'],
    kind: 'click',
    actionHint: 'Adjust fields if needed, then click Convert Now (or Next).',
  },
  {
    key: 'account-quick-add',
    badge: 'Step 8 · Account Hub',
    title: 'Add Contacts & Repeat Deals Here',
    description: 'Never create a new Lead or Account for an existing company! Open the Account and use + Contact (e.g. Ms. Priya) or + Deal for repeat orders. Address edits sync straight to ERP Customer.',
    route: '/crm/accounts',
    stayIfMatch: /^\/crm\/accounts\/[^/]+$/,
    selectors: ['[data-tour="account-add-contact"]', '[data-tour="account-create-btn"]'],
    kind: 'info',
    actionHint: 'Click + Contact or Create Account to try it, or press Next.',
  },
  {
    key: 'contact-primary',
    badge: 'Step 9 · Primary Contact',
    title: 'Mark One Contact as Primary',
    description: 'An Account can have many Contacts. Tick Primary Contact on your main point of contact so name, phone & email edits sync automatically to the ERP Customer master.',
    route: '/crm/contacts/create',
    stayIfMatch: /^\/crm\/contacts(\/create|\/[^/]+\/edit)?$/,
    selectors: ['[data-tour="contact-primary-checkbox"]', '[data-tour="contact-create-btn"]'],
    kind: 'input',
    actionHint: 'Toggle Primary Contact (only one per Account) or press Next.',
  },
  {
    key: 'deal-stage',
    badge: 'Step 10 · Deal Pipeline',
    title: 'Track Every Sale Through Stages',
    description: 'Each Deal tracks one sales chance from Qualification → Closed Won or Closed Lost (which requires a Lost Reason). Losing a Deal never deletes the Account or Contacts!',
    route: '/crm/deals/create',
    stayIfMatch: /^\/crm\/deals(\/create|\/[^/]+\/edit)?$/,
    selectors: ['[data-tour="deal-stage-select"]', '[data-tour="deal-create-btn"]'],
    kind: 'info',
    actionHint: 'Explore Deal stages — click Finish when you are ready!',
  },
];

function setReactInputValue(el, value) {
  if (!el) return;
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) descriptor.set.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.focus?.();
}

function findFirstVisible(selectors = []) {
  for (const sel of selectors) {
    const nodes = document.querySelectorAll(sel);
    for (const el of nodes) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
}

/**
 * Real non-blocking spotlight live tour:
 * Uses 4 surrounding dim strips around the target element so the user can ACTUALLY click buttons,
 * type inside real form inputs, open modals, and watch steps advance automatically.
 */
export default function CrmLiveTour({ open, onClose, onOpenGuide }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState(null);
  const [inputFilled, setInputFilled] = useState(false);
  const [vp, setVp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const scrolledStepRef = useRef(-1);
  const targetRef = useRef(null);

  const step = LIVE_STEPS[stepIdx] || LIVE_STEPS[0];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === LIVE_STEPS.length - 1;
  const pct = Math.round(((stepIdx + 1) / LIVE_STEPS.length) * 100);

  const goToStep = useCallback((idx, shouldNavigate = true) => {
    const clamped = Math.max(0, Math.min(LIVE_STEPS.length - 1, idx));
    const next = LIVE_STEPS[clamped];
    scrolledStepRef.current = -1;
    setInputFilled(false);
    setStepIdx(clamped);
    if (shouldNavigate && next.route) {
      const stay = next.stayIfMatch && next.stayIfMatch.test(window.location.pathname);
      if (!stay && window.location.pathname !== next.route) {
        navigate(next.route);
      }
    }
  }, [navigate]);

  // Reset & jump to /crm/leads when tour opens
  useEffect(() => {
    if (!open) return;
    scrolledStepRef.current = -1;
    setStepIdx(0);
    setInputFilled(false);
    if (window.location.pathname !== '/crm/leads') {
      navigate('/crm/leads');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Track viewport size
  useEffect(() => {
    if (!open) return undefined;
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open]);

  // Auto-advance when user performs real navigation or opens Convert modal
  useEffect(() => {
    if (!open) return undefined;
    if (step.key === 'create-lead' && pathname === '/crm/leads/create') {
      goToStep(1, false);
    }
    return undefined;
  }, [open, pathname, step.key, goToStep]);

  // Auto-advance on real CRM action events (lead saved, lead converted, contact created, deal created)
  useEffect(() => {
    if (!open) return undefined;
    const onTourEvent = (e) => {
      const d = e.detail || {};
      if (d.type === 'lead-created') {
        goToStep(5, false); // Jump to Convert Lead on /crm/leads
      } else if (d.type === 'lead-converted') {
        scrolledStepRef.current = -1;
        setStepIdx(7); // Account hub
        if (d.accountId) navigate(`/crm/accounts/${d.accountId}`);
      } else if (d.type === 'contact-created' && step.key === 'contact-primary') {
        goToStep(9, true); // Deal pipeline
      } else if (d.type === 'deal-created' && step.key === 'deal-stage') {
        onClose();
      }
    };
    window.addEventListener('crm-tour:event', onTourEvent);
    return () => window.removeEventListener('crm-tour:event', onTourEvent);
  }, [open, step.key, goToStep, navigate, onClose]);

  // Continuously track the real target DOM element rect & input value
  useEffect(() => {
    if (!open) return undefined;
    let rafId = null;

    const update = () => {
      // Auto-advance from Step 6 -> Step 7 when user clicks Convert and modal opens
      if (step.key === 'convert-lead' && document.querySelector('[data-tour="lead-convert-modal"]')) {
        scrolledStepRef.current = -1;
        setStepIdx(6);
        return;
      }

      const el = findFirstVisible(step.selectors);
      targetRef.current = el;
      if (!el) {
        setRect(null);
        return;
      }
      if (scrolledStepRef.current !== stepIdx) {
        scrolledStepRef.current = stepIdx;
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      }
      const r = el.getBoundingClientRect();
      setRect({
        top: r.top,
        left: r.left,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      });

      if (step.kind === 'input') {
        const inp = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? el : el.querySelector('input, textarea');
        if (inp) {
          setInputFilled(inp.type === 'checkbox' ? inp.checked : String(inp.value || '').trim().length > 0);
        }
      }
    };

    const schedule = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(update);
    };

    update();
    const interval = setInterval(update, 260);
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    document.addEventListener('input', schedule, true);
    document.addEventListener('change', schedule, true);
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      clearInterval(interval);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('input', schedule, true);
      document.removeEventListener('change', schedule, true);
      mo.disconnect();
    };
  }, [open, step, stepIdx]);

  // Escape closes / skips
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleFillExample = () => {
    const el = targetRef.current || findFirstVisible(step.selectors);
    if (!el || !step.exampleValue) return;
    const inp = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? el : el.querySelector('input, textarea');
    if (inp) {
      setReactInputValue(inp, step.exampleValue);
      setInputFilled(true);
    }
  };

  // Compute safe non-overlapping popover coordinates (docked cleanly on mobile)
  const popoverStyle = useMemo(() => {
    const isMobile = vp.w < 640;
    if (isMobile) {
      const targetInBottom = rect && rect.bottom > vp.h * 0.52;
      return targetInBottom
        ? { position: 'fixed', top: 10, left: 10, right: 10, zIndex: 1210 }
        : { position: 'fixed', bottom: 10, left: 10, right: 10, zIndex: 1210 };
    }
    const cardW = Math.min(360, vp.w - 24);
    const estH = 265;
    if (!rect) {
      return {
        position: 'fixed',
        bottom: 20,
        right: 20,
        width: cardW,
        zIndex: 1210,
      };
    }
    const pad = 14;
    let top = rect.bottom + pad;
    let left = rect.left;
    if (top + estH > vp.h - 12) {
      const aboveTop = rect.top - estH - pad;
      if (aboveTop >= 12) top = aboveTop;
      else top = Math.max(12, Math.min(vp.h - estH - 12, rect.top));
    }
    left = Math.max(12, Math.min(vp.w - cardW - 12, left));
    return { position: 'fixed', top, left, width: cardW, zIndex: 1210 };
  }, [rect, vp]);

  if (!open) return null;

  const pad = 6;
  const cut = rect
    ? {
        top: Math.max(0, rect.top - pad),
        left: Math.max(0, rect.left - pad),
        right: Math.min(vp.w, rect.right + pad),
        bottom: Math.min(vp.h, rect.bottom + pad),
      }
    : null;

  return (
    <>
      {/* 4 non-blocking dim strips around the spotlight hole (pointer-events-none so real clicks, SearchableSelect portals & SweetAlert2 always work!) */}
      {cut ? (
        <div className="fixed inset-0 z-[1200] pointer-events-none">
          <div
            className="fixed left-0 right-0 top-0 bg-slate-950/50 transition-all duration-150"
            style={{ height: cut.top }}
          />
          <div
            className="fixed left-0 right-0 bottom-0 bg-slate-950/50 transition-all duration-150"
            style={{ top: cut.bottom }}
          />
          <div
            className="fixed left-0 bg-slate-950/50 transition-all duration-150"
            style={{ top: cut.top, width: cut.left, height: Math.max(0, cut.bottom - cut.top) }}
          />
          <div
            className="fixed right-0 bg-slate-950/50 transition-all duration-150"
            style={{ top: cut.top, left: cut.right, height: Math.max(0, cut.bottom - cut.top) }}
          />
          {/* Glowing cutout ring */}
          <div
            className="fixed rounded-lg ring-[3px] ring-blue-500 shadow-[0_0_0_5px_rgba(59,130,246,0.28)] pointer-events-none transition-all duration-150 animate-pulse"
            style={{
              top: cut.top,
              left: cut.left,
              width: Math.max(0, cut.right - cut.left),
              height: Math.max(0, cut.bottom - cut.top),
            }}
          />
        </div>
      ) : null}

      {/* Floating Live Step Card */}
      <div
        style={popoverStyle}
        role="dialog"
        aria-live="polite"
        aria-label={`Live CRM Tour: ${step.title}`}
        className="rounded-2xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden text-xs"
      >
        <div className="bg-gradient-to-r from-blue-600 to-indigo-600 px-3.5 py-2.5 text-white">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-white/90">
              <Sparkles className="h-3.5 w-3.5" />
              {step.badge} · {stepIdx + 1}/{LIVE_STEPS.length}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-[10.5px] font-bold text-white cursor-pointer inline-flex items-center gap-0.5"
              title="Skip tour"
            >
              Skip <X className="h-3 w-3" />
            </button>
          </div>
          <div className="mt-1.5 h-1 rounded-full bg-white/25 overflow-hidden">
            <div className="h-full bg-white rounded-full transition-all duration-300" style={{ width: `${pct}%` }} />
          </div>
        </div>

        <div className="p-3.5 space-y-2.5">
          <h3 className="text-sm font-black text-slate-900 dark:text-white leading-snug">{step.title}</h3>
          <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">{step.description}</p>

          <div className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold flex items-center gap-1.5 ${
            inputFilled
              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
              : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-900'
          }`}>
            {inputFilled ? (
              <><CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> Great! Filled in — click Next to continue.</>
            ) : step.kind === 'input' ? (
              <><PenLine className="h-3.5 w-3.5 shrink-0" /> {step.actionHint}</>
            ) : (
              <><MousePointerClick className="h-3.5 w-3.5 shrink-0" /> {step.actionHint}</>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {step.exampleValue && rect && (
              <button
                type="button"
                onClick={handleFillExample}
                className="h-7 px-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold hover:bg-emerald-100 cursor-pointer"
              >
                {step.exampleLabel || 'Fill Example'}
              </button>
            )}
            {!rect && step.route && pathname !== step.route && (
              <button
                type="button"
                onClick={() => navigate(step.route)}
                className="h-7 px-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                Open Page <ArrowRight className="h-3 w-3" />
              </button>
            )}
            {isLast && onOpenGuide && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenGuide('overview');
                }}
                className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <BookOpen className="h-3 w-3 text-blue-600" /> Full Guide
              </button>
            )}
          </div>
        </div>

        <div className="px-3.5 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
          >
            Skip Tour
          </button>
          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <button
                type="button"
                onClick={() => goToStep(stepIdx - 1)}
                className="h-7 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-0.5 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Back
              </button>
            )}
            <button
              type="button"
              onClick={() => (isLast ? onClose() : goToStep(stepIdx + 1))}
              className="h-7 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
            >
              {isLast ? 'Finish' : 'Next'} {!isLast && <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
