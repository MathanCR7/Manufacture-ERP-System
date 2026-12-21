import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import FinanceFilterBar from '../finance/FinanceFilterBar';
import FinanceKpiCardsGrid from '../finance/FinanceKpiCardsGrid';
import FinanceAlertsPanel from '../finance/FinanceAlertsPanel';
import {
  AgingTab,
  CashBankTab,
  DocumentsLedgerTab,
  ExpensesCapexTab,
  FinanceAccessBanner,
  GstTaxTab,
  OverviewFinanceTab,
  PaymentsAdvicesTab,
} from '../finance/FinanceTabs';
import {
  buildFinanceAlerts,
  buildFinanceSparklines,
  computeWorkingCapitalRatios,
  FINANCE_DASHBOARD_TABS,
  FINANCE_EXEC_ROLES,
  resolveFinancePresetParams,
  toExecPreset,
} from '../finance/financeFormatters';
import { downloadFinancePdf } from '../finance/financePdfExport';

const AUTO_REFRESH_MS = 30000;
const DIM_KEYS = ['direction', 'docType', 'paymentStatus', 'expenseCategory'];

function useGlobalDarkMode() {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains('dark'));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return isDark;
}

export default function FinanceDashboardPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const userRole = useAuthStore((s) => s.user?.role || '');
  const isDark = useGlobalDarkMode();
  const canUseExecApis = FINANCE_EXEC_ROLES.includes(userRole);

  // Core data bundle keyed by queryKey so tab switching never flashes empty states
  const [bundle, setBundle] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Lazy tab-specific data states
  const [tabData, setTabData] = useState({});
  const [tabLoading, setTabLoading] = useState({});

  const reqIdRef = useRef(0);
  const inFlightRef = useRef(false);
  const activeKeyRef = useRef('');

  const preset = searchParams.get('preset') || 'all';
  const from = searchParams.get('from') || '';
  const to = searchParams.get('to') || '';
  const compare = searchParams.get('compare') || 'previous';
  const groupBy = searchParams.get('groupBy') || 'month';
  const activeTab = searchParams.get('tab') || 'overview';

  const dims = useMemo(() => {
    const map = {};
    for (const k of DIM_KEYS) {
      const raw = searchParams.get(k) || '';
      map[k] = raw ? raw.split(',').filter(Boolean) : [];
    }
    return map;
  }, [searchParams]);

  const resolvedRange = useMemo(() => resolveFinancePresetParams(preset, from, to), [preset, from, to]);
  const queryKey = useMemo(
    () => JSON.stringify({
      preset,
      from: resolvedRange.from,
      to: resolvedRange.to,
      compare,
      groupBy,
      direction: dims.direction,
      paymentStatus: dims.paymentStatus,
      expenseCategory: dims.expenseCategory,
    }),
    [preset, resolvedRange.from, resolvedRange.to, compare, groupBy, dims.direction, dims.paymentStatus, dims.expenseCategory]
  );

  useEffect(() => {
    activeKeyRef.current = queryKey;
  }, [queryKey]);

  const updateUrl = useCallback((mutator) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      mutator(next);
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const setActiveTab = useCallback((tabKey) => updateUrl((p) => p.set('tab', tabKey)), [updateUrl]);

  const setPreset = useCallback((nextPreset) => {
    updateUrl((p) => {
      p.set('preset', nextPreset);
      if (nextPreset !== 'custom') {
        p.delete('from');
        p.delete('to');
      }
    });
  }, [updateUrl]);

  const setCustomRange = useCallback((nextFrom, nextTo) => {
    updateUrl((p) => {
      p.set('preset', 'custom');
      if (nextFrom) p.set('from', nextFrom);
      else p.delete('from');
      if (nextTo) p.set('to', nextTo);
      else p.delete('to');
    });
  }, [updateUrl]);

  const setCompare = useCallback((v) => updateUrl((p) => p.set('compare', v)), [updateUrl]);
  const setGroupBy = useCallback((v) => updateUrl((p) => p.set('groupBy', v)), [updateUrl]);

  const toggleDim = useCallback((dimKey, val) => {
    updateUrl((p) => {
      const cur = (p.get(dimKey) || '').split(',').filter(Boolean);
      const next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val];
      if (next.length === 0) p.delete(dimKey);
      else p.set(dimKey, next.join(','));
    });
  }, [updateUrl]);

  const removeChip = useCallback((dimKey, val) => {
    updateUrl((p) => {
      const next = (p.get(dimKey) || '').split(',').filter((x) => x && x !== val);
      if (next.length === 0) p.delete(dimKey);
      else p.set(dimKey, next.join(','));
    });
  }, [updateUrl]);

  // Core parallel fetcher across all live finance APIs
  const fetchCore = useCallback(async ({ silent = false } = {}) => {
    const rid = ++reqIdRef.current;
    const qk = queryKey;
    const finParams = {
      direction: dims.direction.length === 1 ? dims.direction[0] : 'ALL',
      ...(resolvedRange.from ? { from: resolvedRange.from } : {}),
      ...(resolvedRange.to ? { to: resolvedRange.to } : {}),
    };
    const execParams = {
      preset: toExecPreset(preset),
      ...(preset === 'custom' && resolvedRange.from ? { from: resolvedRange.from } : {}),
      ...(preset === 'custom' && resolvedRange.to ? { to: resolvedRange.to } : {}),
      compare,
      groupBy,
      ...(dims.expenseCategory.length ? { expenseCategory: dims.expenseCategory.join(',') } : {}),
      ...(dims.paymentStatus.length ? { paymentStatus: dims.paymentStatus.join(',') } : {}),
    };

    const requests = [
      api.get('/finance/dashboard', { params: finParams }),
      api.get('/dashboard/finance'),
      canUseExecApis
        ? api.get('/dashboard/executive/finance', { params: execParams })
        : Promise.resolve({ skipped: true }),
      canUseExecApis
        ? api.get('/dashboard/executive/expenses', { params: { ...execParams, pageSize: 200 } })
        : Promise.resolve({ skipped: true }),
    ];

    const [finRes, dashRes, execFinRes, expRes] = await Promise.allSettled(requests);
    if (rid !== reqIdRef.current || activeKeyRef.current !== qk) return;

    const finDash = finRes.status === 'fulfilled' && finRes.value?.data?.success ? finRes.value.data.data : null;
    const fallbackDash = dashRes.status === 'fulfilled' ? (dashRes.value?.data || null) : null;
    const execFin = execFinRes.status === 'fulfilled' && !execFinRes.value?.skipped ? (execFinRes.value?.data || null) : null;
    const expensesData = expRes.status === 'fulfilled' && !expRes.value?.skipped ? (expRes.value?.data || null) : null;

    if (!finDash && !fallbackDash && !execFin) {
      if (!silent) {
        const msg = finRes.reason?.response?.data?.message || finRes.reason?.message || 'Failed to load finance dashboard';
        setErrorMsg(msg);
      }
      return;
    }

    setBundle({ finDash, fallbackDash, execFin, expensesData, qk });
    setErrorMsg('');
    setLastUpdated(new Date());
  }, [queryKey, dims.direction, dims.expenseCategory, dims.paymentStatus, resolvedRange.from, resolvedRange.to, preset, compare, groupBy, canUseExecApis]);

  useEffect(() => {
    let cancelled = false;
    const rid = ++reqIdRef.current;
    const qk = queryKey;
    const finParams = {
      direction: dims.direction.length === 1 ? dims.direction[0] : 'ALL',
      ...(resolvedRange.from ? { from: resolvedRange.from } : {}),
      ...(resolvedRange.to ? { to: resolvedRange.to } : {}),
    };
    const execParams = {
      preset: toExecPreset(preset),
      ...(preset === 'custom' && resolvedRange.from ? { from: resolvedRange.from } : {}),
      ...(preset === 'custom' && resolvedRange.to ? { to: resolvedRange.to } : {}),
      compare,
      groupBy,
      ...(dims.expenseCategory.length ? { expenseCategory: dims.expenseCategory.join(',') } : {}),
      ...(dims.paymentStatus.length ? { paymentStatus: dims.paymentStatus.join(',') } : {}),
    };

    Promise.allSettled([
      api.get('/finance/dashboard', { params: finParams }),
      api.get('/dashboard/finance'),
      canUseExecApis
        ? api.get('/dashboard/executive/finance', { params: execParams })
        : Promise.resolve({ skipped: true }),
      canUseExecApis
        ? api.get('/dashboard/executive/expenses', { params: { ...execParams, pageSize: 200 } })
        : Promise.resolve({ skipped: true }),
    ]).then(([finRes, dashRes, execFinRes, expRes]) => {
      if (cancelled || rid !== reqIdRef.current || activeKeyRef.current !== qk) return;
      const finDash = finRes.status === 'fulfilled' && finRes.value?.data?.success ? finRes.value.data.data : null;
      const fallbackDash = dashRes.status === 'fulfilled' ? (dashRes.value?.data || null) : null;
      const execFin = execFinRes.status === 'fulfilled' && !execFinRes.value?.skipped ? (execFinRes.value?.data || null) : null;
      const expensesData = expRes.status === 'fulfilled' && !expRes.value?.skipped ? (expRes.value?.data || null) : null;

      if (!finDash && !fallbackDash && !execFin) {
        const msg = finRes.reason?.response?.data?.message || finRes.reason?.message || 'Failed to load finance dashboard';
        setErrorMsg(msg);
        return;
      }

      setBundle({ finDash, fallbackDash, execFin, expensesData, qk });
      setErrorMsg('');
      setLastUpdated(new Date());
    });

    return () => { cancelled = true; };
  }, [queryKey, dims.direction, dims.expenseCategory, dims.paymentStatus, resolvedRange.from, resolvedRange.to, preset, compare, groupBy, canUseExecApis]);

  // Lazy fetch tab-specific detailed datasets
  const fetchTabDetail = useCallback(async (tabKey) => {
    const qk = queryKey;
    const dateParams = {
      ...(resolvedRange.from ? { from: resolvedRange.from } : {}),
      ...(resolvedRange.to ? { to: resolvedRange.to } : {}),
    };

    const setSlot = (slotKey, value) => {
      if (activeKeyRef.current !== qk) return;
      setTabData((prev) => ({ ...prev, [slotKey]: { value, qk } }));
    };

    setTabLoading((prev) => ({ ...prev, [tabKey]: true }));
    try {
      if (tabKey === 'aging') {
        const [apRes, arRes] = await Promise.allSettled([
          api.get('/finance/aging', { params: { direction: 'PAYABLE' } }),
          api.get('/finance/aging', { params: { direction: 'RECEIVABLE' } }),
        ]);
        if (apRes.status === 'fulfilled') setSlot('apAging', apRes.value?.data || null);
        if (arRes.status === 'fulfilled') setSlot('arAging', arRes.value?.data || null);
      } else if (tabKey === 'cashbank') {
        const txnRes = await api.get('/finance/bank-statement/transactions', {
          params: { limit: 200, ...dateParams },
        }).catch(() => null);
        if (txnRes?.data?.success) setSlot('bankTxns', txnRes.data.data || null);
      } else if (tabKey === 'gst') {
        const gstRes = await api.get('/finance/gst-ledger/summary', { params: dateParams }).catch(() => null);
        if (gstRes?.data?.success) setSlot('gstLedgerSummary', gstRes.data.data || null);
      } else if (tabKey === 'documents') {
        const docRes = await api.get('/finance/documents', {
          params: { limit: 200, ...dateParams },
        }).catch(() => null);
        if (docRes?.data?.success) setSlot('docsData', docRes.data || null);
      } else if (tabKey === 'payments') {
        const [payRes, advRes, quoRes] = await Promise.allSettled([
          api.get('/finance/payments', { params: { limit: 200, ...dateParams } }),
          api.get('/finance/payment-advices', { params: { limit: 100 } }),
          api.get('/finance/quotations'),
        ]);
        if (payRes.status === 'fulfilled') setSlot('paymentsData', payRes.value?.data || null);
        if (advRes.status === 'fulfilled') setSlot('advicesData', advRes.value?.data || null);
        if (quoRes.status === 'fulfilled') setSlot('quotationsData', quoRes.value?.data || null);
      }
    } finally {
      setTabLoading((prev) => ({ ...prev, [tabKey]: false }));
    }
  }, [queryKey, resolvedRange.from, resolvedRange.to]);

  useEffect(() => {
    if (!['aging', 'cashbank', 'gst', 'documents', 'payments'].includes(activeTab)) return undefined;
    let cancelled = false;
    const qk = queryKey;
    const dateParams = {
      ...(resolvedRange.from ? { from: resolvedRange.from } : {}),
      ...(resolvedRange.to ? { to: resolvedRange.to } : {}),
    };

    const setSlot = (slotKey, value) => {
      if (cancelled || activeKeyRef.current !== qk) return;
      setTabData((prev) => ({ ...prev, [slotKey]: { value, qk } }));
    };

    const finish = () => {
      if (!cancelled) setTabLoading((prev) => ({ ...prev, [activeTab]: false }));
    };

    if (activeTab === 'aging') {
      Promise.allSettled([
        api.get('/finance/aging', { params: { direction: 'PAYABLE' } }),
        api.get('/finance/aging', { params: { direction: 'RECEIVABLE' } }),
      ]).then(([apRes, arRes]) => {
        if (apRes.status === 'fulfilled') setSlot('apAging', apRes.value?.data || null);
        if (arRes.status === 'fulfilled') setSlot('arAging', arRes.value?.data || null);
      }).finally(finish);
    } else if (activeTab === 'cashbank') {
      api.get('/finance/bank-statement/transactions', { params: { limit: 200, ...dateParams } })
        .then((res) => { if (res?.data?.success) setSlot('bankTxns', res.data.data || null); })
        .catch(() => null)
        .finally(finish);
    } else if (activeTab === 'gst') {
      api.get('/finance/gst-ledger/summary', { params: dateParams })
        .then((res) => { if (res?.data?.success) setSlot('gstLedgerSummary', res.data.data || null); })
        .catch(() => null)
        .finally(finish);
    } else if (activeTab === 'documents') {
      api.get('/finance/documents', { params: { limit: 200, ...dateParams } })
        .then((res) => { if (res?.data?.success) setSlot('docsData', res.data || null); })
        .catch(() => null)
        .finally(finish);
    } else if (activeTab === 'payments') {
      Promise.allSettled([
        api.get('/finance/payments', { params: { limit: 200, ...dateParams } }),
        api.get('/finance/payment-advices', { params: { limit: 100 } }),
        api.get('/finance/quotations'),
      ]).then(([payRes, advRes, quoRes]) => {
        if (payRes.status === 'fulfilled') setSlot('paymentsData', payRes.value?.data || null);
        if (advRes.status === 'fulfilled') setSlot('advicesData', advRes.value?.data || null);
        if (quoRes.status === 'fulfilled') setSlot('quotationsData', quoRes.value?.data || null);
      }).finally(finish);
    }

    return () => { cancelled = true; };
  }, [activeTab, queryKey, resolvedRange.from, resolvedRange.to]);

  // Silent auto-refresh every 30s + on window focus/visibility
  const refreshSilent = useCallback(async () => {
    if (document.visibilityState === 'hidden' || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      await fetchCore({ silent: true });
      if (['aging', 'cashbank', 'gst', 'documents', 'payments'].includes(activeTab)) {
        await fetchTabDetail(activeTab);
      }
    } finally {
      inFlightRef.current = false;
    }
  }, [fetchCore, fetchTabDetail, activeTab]);

  useEffect(() => {
    const id = setInterval(refreshSilent, AUTO_REFRESH_MS);
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshSilent();
    };
    window.addEventListener('focus', onVis);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', onVis);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refreshSilent]);

  const loadingCore = !bundle || bundle.qk !== queryKey;
  const finDash = bundle?.finDash || null;
  const execFin = bundle?.execFin || null;
  const expensesData = bundle?.expensesData || null;
  const fallbackDash = bundle?.fallbackDash || null;

  const ratios = useMemo(
    () => computeWorkingCapitalRatios({
      kpi: finDash?.kpi || {},
      splitDirection: finDash?.splitDirection || [],
      execMetrics: execFin?.metrics || null,
      bankLedgerSummary: finDash?.bankLedgerSummary || {},
    }),
    [finDash, execFin]
  );

  const sparklines = useMemo(() => buildFinanceSparklines({ finDash, execFin }), [finDash, execFin]);
  const financeAlerts = useMemo(
    () => buildFinanceAlerts({ finDash, execFin, expensesData }),
    [finDash, execFin, expensesData]
  );

  const expenseCategoryOptions = useMemo(() => {
    const names = new Set();
    (finDash?.expenseShares || []).forEach((e) => { if (e.category) names.add(e.category); });
    (expensesData?.categorySplitDonut || []).forEach((e) => { if (e.name) names.add(e.name); });
    return [...names].sort((a, b) => a.localeCompare(b)).map((n) => ({ value: n, label: n }));
  }, [finDash, expensesData]);

  const handleDownloadPdf = useCallback(() => {
    if (!finDash && !execFin) return;
    setExportingPdf(true);
    try {
      downloadFinancePdf({
        periodLabel: resolvedRange.label,
        resolvedFrom: resolvedRange.from,
        resolvedTo: resolvedRange.to,
        finDash,
        execFin,
        expensesData,
        alerts: financeAlerts.alerts,
        ratios,
      });
    } finally {
      setTimeout(() => setExportingPdf(false), 300);
    }
  }, [resolvedRange, finDash, execFin, expensesData, financeAlerts.alerts, ratios]);

  const getTabSlot = (k) => (tabData[k]?.qk === queryKey ? tabData[k].value : null);

  const renderTab = () => {
    switch (activeTab) {
      case 'aging':
        return (
          <AgingTab
            key={`aging-${queryKey}`}
            execFin={execFin}
            apAging={getTabSlot('apAging')}
            arAging={getTabSlot('arAging')}
            loading={loadingCore || Boolean(tabLoading.aging && !getTabSlot('apAging'))}
            isDark={isDark}
            onNavigate={navigate}
          />
        );
      case 'cashbank':
        return (
          <CashBankTab
            key={`cashbank-${queryKey}`}
            finDash={finDash}
            execFin={execFin}
            bankTxns={getTabSlot('bankTxns')}
            loading={loadingCore}
            isDark={isDark}
            onNavigate={navigate}
          />
        );
      case 'gst':
        return (
          <GstTaxTab
            key={`gst-${queryKey}`}
            finDash={finDash}
            execFin={execFin}
            gstLedgerSummary={getTabSlot('gstLedgerSummary')}
            loading={loadingCore}
            isDark={isDark}
            onNavigate={navigate}
          />
        );
      case 'expenses':
        return (
          <ExpensesCapexTab
            key={`expenses-${queryKey}`}
            finDash={finDash}
            expensesData={expensesData}
            dims={dims}
            loading={loadingCore}
            isDark={isDark}
            onNavigate={navigate}
          />
        );
      case 'documents':
        return (
          <DocumentsLedgerTab
            key={`documents-${queryKey}`}
            docsData={getTabSlot('docsData')}
            dims={dims}
            loading={Boolean(tabLoading.documents && !getTabSlot('docsData'))}
            onNavigate={navigate}
          />
        );
      case 'payments':
        return (
          <PaymentsAdvicesTab
            key={`payments-${queryKey}`}
            paymentsData={getTabSlot('paymentsData')}
            advicesData={getTabSlot('advicesData')}
            quotationsData={getTabSlot('quotationsData')}
            loading={Boolean(tabLoading.payments && !getTabSlot('paymentsData'))}
            isDark={isDark}
            onNavigate={navigate}
          />
        );
      case 'overview':
      default:
        return (
          <OverviewFinanceTab
            key={`overview-${queryKey}`}
            finDash={finDash}
            execFin={execFin}
            ratios={ratios}
            loading={loadingCore}
            isDark={isDark}
            onNavigate={navigate}
            onSelectTab={setActiveTab}
          />
        );
    }
  };

  return (
    <div className="-m-4 sm:-m-6 lg:-m-8 flex flex-col bg-slate-50 dark:bg-slate-950 h-[calc(100vh-4rem)] supports-[height:100dvh]:h-[calc(100dvh-4rem)] overflow-hidden">
      {/* 1. Pinned Filter Bar (flex sibling — never overlaps KPI cards) */}
      <FinanceFilterBar
        preset={preset}
        from={from}
        to={to}
        compare={compare}
        groupBy={groupBy}
        periodLabel={resolvedRange.label}
        resolvedFrom={resolvedRange.from}
        resolvedTo={resolvedRange.to}
        dims={dims}
        expenseCategoryOptions={expenseCategoryOptions}
        lastUpdated={lastUpdated}
        exportingPdf={exportingPdf}
        onPresetChange={setPreset}
        onCustomRange={setCustomRange}
        onCompareChange={setCompare}
        onGroupByChange={setGroupBy}
        onToggleDim={toggleDim}
        onRemoveChip={removeChip}
        onDownloadPdf={handleDownloadPdf}
        onNavigate={navigate}
      />

      {/* Scrollable Finance Dashboard Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-clip px-2.5 sm:px-4 lg:px-5 pt-2.5 pb-6 space-y-2.5 lg:space-y-3">
        {errorMsg && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!canUseExecApis && (
          <FinanceAccessBanner message="Showing core finance data for your role. Executive reconciliation metrics (Gross Profit, DSO, CapEx budgets) require ADMIN / MAIN_MASTER / SUPERVISOR access." />
        )}

        {/* 2. Ten Sleek Executive Finance KPI Cards */}
        <FinanceKpiCardsGrid
          finDash={finDash}
          execFin={execFin}
          expensesData={expensesData}
          fallbackDash={fallbackDash}
          ratios={ratios}
          sparklines={sparklines}
          loading={loadingCore}
          onSelectTab={setActiveTab}
        />

        {/* 3. Finance Alerts & Reconciliation Health Panel */}
        {!loadingCore && (
          <FinanceAlertsPanel
            alerts={financeAlerts.alerts}
            counts={financeAlerts.counts}
            onSelectTab={setActiveTab}
          />
        )}

        {/* 4. Tabs */}
        <div className="-mx-2.5 px-2.5 sm:mx-0 sm:px-0 flex items-center gap-1 overflow-x-auto overscroll-x-contain pb-1 border-b border-slate-200 dark:border-slate-800">
          {FINANCE_DASHBOARD_TABS.map((t) => {
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`px-2.5 sm:px-3 py-2 text-[11.5px] sm:text-xs font-bold whitespace-nowrap rounded-t-lg transition cursor-pointer border-b-2 shrink-0 ${
                  active
                    ? 'border-[#0A6ED1] text-[#0A6ED1] bg-white dark:bg-slate-900'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Active Tab Content */}
        <div className="pb-4">{renderTab()}</div>
      </div>
    </div>
  );
}
