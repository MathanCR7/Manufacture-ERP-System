import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import SalesFilterBar from '../sales/SalesFilterBar';
import SalesKpiCardsGrid from '../sales/SalesKpiCardsGrid';
import SalesAlertsPanel from '../sales/SalesAlertsPanel';
import {
  Analytics9Tab,
  ItemsCustomersTab,
  LedgerTab,
  OverviewSalesTab,
  SalesRoleFallbackView,
  SamplesReturnsTab,
  StagesTab,
} from '../sales/SalesTabs';
import {
  buildFilteredSalesModel,
  buildSalesAlerts,
  buildSalesSparklines,
  REPORT_ALLOWED_ROLES,
  resolveSalesPresetParams,
  SALES_DASHBOARD_TABS,
} from '../sales/salesFormatters';

const AUTO_REFRESH_MS = 30000;
const DIM_KEYS = ['customer', 'stage', 'payment', 'channel'];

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

export default function SalesDashboardPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const userRole = useAuthStore((s) => s.user?.role || '');
  const isDark = useGlobalDarkMode();
  const roleAllowedForReport = REPORT_ALLOWED_ROLES.includes(userRole);

  const [reportState, setReportState] = useState(null); // { data, qk }
  const [fallbackState, setFallbackState] = useState(null); // { data, ts }
  const [useFallback, setUseFallback] = useState(!roleAllowedForReport);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);

  const reqIdRef = useRef(0);
  const inFlightRef = useRef(false);
  const activeKeyRef = useRef('');

  const preset = searchParams.get('preset') || 'all';
  const from = searchParams.get('from') || '';
  const to = searchParams.get('to') || '';
  const activeTab = searchParams.get('tab') || 'overview';

  const dims = useMemo(() => {
    const map = {};
    for (const k of DIM_KEYS) {
      const raw = searchParams.get(k) || '';
      map[k] = raw ? raw.split(',').filter(Boolean) : [];
    }
    return map;
  }, [searchParams]);

  const resolvedRange = useMemo(() => resolveSalesPresetParams(preset, from, to), [preset, from, to]);
  const queryKey = useMemo(() => JSON.stringify(resolvedRange.params), [resolvedRange.params]);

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

  const setActiveTab = useCallback((tabKey) => {
    updateUrl((p) => p.set('tab', tabKey));
  }, [updateUrl]);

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

  // Initial & filter-driven data fetch
  useEffect(() => {
    let cancelled = false;
    const rid = ++reqIdRef.current;
    const qk = queryKey;
    if (!useFallback && roleAllowedForReport) {
      api.get('/reports/sales_reports', { params: resolvedRange.params })
        .then((res) => {
          if (!cancelled && rid === reqIdRef.current && activeKeyRef.current === qk) {
            setReportState({ data: res.data || {}, qk });
            setErrorMsg('');
            setLastUpdated(new Date());
          }
        })
        .catch((err) => {
          if (cancelled) return;
          if (err?.response?.status === 403) {
            setUseFallback(true);
          } else if (rid === reqIdRef.current && activeKeyRef.current === qk) {
            setErrorMsg(err?.response?.data?.message || err?.message || 'Failed to load sales data');
          }
        });
    } else {
      api.get('/dashboard/sales')
        .then((res) => {
          if (!cancelled && rid === reqIdRef.current) {
            setFallbackState({ data: res.data || {}, ts: Date.now() });
            setErrorMsg('');
            setLastUpdated(new Date());
          }
        })
        .catch((fbErr) => {
          if (!cancelled && rid === reqIdRef.current) {
            setErrorMsg(fbErr?.response?.data?.message || fbErr?.message || 'Failed to load sales dashboard');
          }
        });
    }
    return () => { cancelled = true; };
  }, [queryKey, resolvedRange.params, roleAllowedForReport, useFallback]);

  // Silent auto-refresh every 30s + on window focus/visibility
  const refreshSilent = useCallback(async () => {
    if (document.visibilityState === 'hidden' || inFlightRef.current) return;
    inFlightRef.current = true;
    const rid = ++reqIdRef.current;
    const qk = queryKey;
    try {
      if (!useFallback && roleAllowedForReport) {
        const res = await api.get('/reports/sales_reports', { params: resolvedRange.params });
        if (rid === reqIdRef.current && activeKeyRef.current === qk) {
          setReportState({ data: res.data || {}, qk });
          setErrorMsg('');
          setLastUpdated(new Date());
        }
      } else {
        const res = await api.get('/dashboard/sales');
        if (rid === reqIdRef.current) {
          setFallbackState({ data: res.data || {}, ts: Date.now() });
          setErrorMsg('');
          setLastUpdated(new Date());
        }
      }
    } catch {
      // Keep last good dashboard state during silent background refresh
    } finally {
      inFlightRef.current = false;
    }
  }, [queryKey, resolvedRange.params, roleAllowedForReport, useFallback]);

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

  const loadingReport = !useFallback && (!reportState || reportState.qk !== queryKey);
  const loadingFallback = useFallback && !fallbackState;

  const model = useMemo(() => {
    if (!reportState?.data) return null;
    return buildFilteredSalesModel(reportState.data, dims);
  }, [reportState, dims]);

  const sparklines = useMemo(() => (model ? buildSalesSparklines(model) : {}), [model]);
  const salesAlerts = useMemo(
    () => (model ? buildSalesAlerts(model) : { alerts: [], counts: { critical: 0, warning: 0, info: 0 } }),
    [model]
  );

  const customerOptions = useMemo(() => {
    const docs = reportState?.data?.documents || [];
    const unique = [...new Set(docs.map((d) => d.customerName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return unique.map((name) => ({ value: name, label: name }));
  }, [reportState]);

  const openOrderDetail = useCallback((row) => {
    const id = row?.orderId || row?.id;
    if (id && !row?.isDeleted) {
      navigate(`/sales/list?id=${encodeURIComponent(id)}`);
    } else if (row?.docNo) {
      navigate(`/sales/list?search=${encodeURIComponent(row.docNo)}`);
    }
  }, [navigate]);

  const canViewFullReport = !useFallback && roleAllowedForReport;

  const renderTab = () => {
    switch (activeTab) {
      case 'stages':
        return <StagesTab key={`stages-${queryKey}`} model={model} loading={loadingReport} isDark={isDark} onNavigate={navigate} />;
      case 'ledger':
        return <LedgerTab key={`ledger-${queryKey}`} model={model} loading={loadingReport} onOpenOrder={openOrderDetail} />;
      case 'products':
      case 'items':
        return <ItemsCustomersTab key={`products-${queryKey}`} model={model} loading={loadingReport} isDark={isDark} onOpenOrder={openOrderDetail} onNavigate={navigate} />;
      case 'samples':
      case 'returns':
        return <SamplesReturnsTab key={`samples-${queryKey}`} model={model} loading={loadingReport} isDark={isDark} onOpenOrder={openOrderDetail} />;
      case 'analytics':
        return <Analytics9Tab key={`analytics-${queryKey}`} model={model} loading={loadingReport} isDark={isDark} />;
      case 'overview':
      default:
        return (
          <OverviewSalesTab
            key={`overview-${queryKey}`}
            model={model}
            loading={loadingReport}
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
      <SalesFilterBar
        preset={preset}
        from={from}
        to={to}
        periodLabel={model?.periodLabel || resolvedRange.label}
        periodDateRange={model?.periodDateRange}
        dims={dims}
        customerOptions={customerOptions}
        canViewFullReport={canViewFullReport}
        lastUpdated={lastUpdated}
        onPresetChange={setPreset}
        onCustomRange={setCustomRange}
        onToggleDim={toggleDim}
        onRemoveChip={removeChip}
        onNavigate={navigate}
      />

      {/* Scrollable Sales Dashboard Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-clip px-2.5 sm:px-4 lg:px-5 pt-2.5 pb-6 space-y-2.5 lg:space-y-3">
        {errorMsg && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!canViewFullReport ? (
          <SalesRoleFallbackView fallbackData={fallbackState?.data} loading={loadingFallback} onNavigate={navigate} />
        ) : (
          <>
            {/* 2. Ten Sleek Executive Sales KPI Cards */}
            <SalesKpiCardsGrid
              model={model}
              sparklines={sparklines}
              loading={loadingReport}
              onSelectTab={setActiveTab}
            />

            {/* 3. Sales Alerts & Pipeline Health Panel */}
            {!loadingReport && (
              <SalesAlertsPanel
                alerts={salesAlerts.alerts}
                counts={salesAlerts.counts}
                onSelectTab={setActiveTab}
              />
            )}

            {/* 4. Tabs */}
            <div className="-mx-2.5 px-2.5 sm:mx-0 sm:px-0 flex items-center gap-1 overflow-x-auto overscroll-x-contain pb-1 border-b border-slate-200 dark:border-slate-800">
              {SALES_DASHBOARD_TABS.map((t) => {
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
          </>
        )}
      </div>
    </div>
  );
}
