import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@/lib/axios';
import { DIMENSION_META } from './formatters';

const DIM_KEYS = DIMENSION_META.filter((d) => !d.disabled).map((d) => d.key);
const AUTO_REFRESH_MS = 30000;

export function useExecutiveDashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTabState] = useState(() => searchParams.get('tab') || 'overview');
  const [filterOptions, setFilterOptions] = useState({});
  const [summaryState, setSummaryState] = useState(null); // { data, qk }
  const [tabData, setTabData] = useState({}); // { [tabKey]: { ...data, __qk } }
  const [tabErrors, setTabErrors] = useState({}); // { [tabKey]: { qk, status, message } }
  const [summaryError, setSummaryError] = useState(null); // { qk, status, message }
  const [exporting, setExporting] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const summaryReqIdRef = useRef(0);
  const tabReqIdRef = useRef(0);
  const activeQueryKeyRef = useRef('');

  const filters = useMemo(() => {
    const preset = searchParams.get('preset') || 'this_fy';
    const from = searchParams.get('from') || '';
    const to = searchParams.get('to') || '';
    const compare = searchParams.get('compare') || 'previous';
    const groupBy = searchParams.get('groupBy') || '';
    const dims = {};
    for (const k of DIM_KEYS) {
      const raw = searchParams.get(k) || '';
      dims[k] = raw ? raw.split(',').filter(Boolean) : [];
    }
    return { preset, from, to, compare, groupBy, dims };
  }, [searchParams]);

  const queryParams = useMemo(() => {
    const p = { preset: filters.preset, compare: filters.compare };
    if (filters.preset === 'custom' && filters.from) p.from = filters.from;
    if (filters.preset === 'custom' && filters.to) p.to = filters.to;
    if (filters.groupBy) p.groupBy = filters.groupBy;
    for (const k of DIM_KEYS) {
      if (filters.dims[k]?.length > 0) p[k] = filters.dims[k].join(',');
    }
    return p;
  }, [filters]);

  const queryKey = useMemo(() => JSON.stringify(queryParams), [queryParams]);
  useEffect(() => {
    activeQueryKeyRef.current = queryKey;
  }, [queryKey]);

  const updateUrl = useCallback((mutator) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      mutator(next);
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const setActiveTab = useCallback((tabKey) => {
    setActiveTabState(tabKey);
    updateUrl((p) => p.set('tab', tabKey));
  }, [updateUrl]);

  const setPreset = useCallback((presetKey, fallbackFrom = '', fallbackTo = '') => {
    updateUrl((p) => {
      p.set('preset', presetKey);
      if (presetKey === 'custom') {
        const curFrom = p.get('from') || fallbackFrom;
        const curTo = p.get('to') || fallbackTo;
        if (curFrom) p.set('from', curFrom);
        else p.delete('from');
        if (curTo) p.set('to', curTo);
        else p.delete('to');
      } else {
        p.delete('from');
        p.delete('to');
      }
      if (presetKey === 'all_time') {
        p.set('compare', 'none');
      } else if (p.get('compare') === 'none') {
        p.set('compare', 'previous');
      }
    });
  }, [updateUrl]);

  const setParam = useCallback((key, value) => {
    updateUrl((p) => {
      if (!value) p.delete(key);
      else p.set(key, value);
    });
  }, [updateUrl]);

  const setCustomRange = useCallback((from, to) => {
    updateUrl((p) => {
      p.set('preset', 'custom');
      if (from) p.set('from', from);
      else p.delete('from');
      if (to) p.set('to', to);
      else p.delete('to');
    });
  }, [updateUrl]);

  const toggleDimValue = useCallback((dimKey, val) => {
    updateUrl((p) => {
      const cur = (p.get(dimKey) || '').split(',').filter(Boolean);
      const next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val];
      if (next.length === 0) p.delete(dimKey);
      else p.set(dimKey, next.join(','));
    });
  }, [updateUrl]);

  const removeChip = useCallback((dimKey, val) => {
    updateUrl((p) => {
      if (!val) {
        p.delete(dimKey);
        return;
      }
      const next = (p.get(dimKey) || '').split(',').filter((x) => x && x !== val);
      if (next.length === 0) p.delete(dimKey);
      else p.set(dimKey, next.join(','));
    });
  }, [updateUrl]);

  // Fetch filter options once
  useEffect(() => {
    let mounted = true;
    api.get('/dashboard/executive/filters')
      .then((res) => { if (mounted) setFilterOptions(res.data || {}); })
      .catch(() => {});
    return () => { mounted = false; };
  }, []);

  const inFlightRef = useRef(false);

  const loadSummarySilent = useCallback(async () => {
    const qk = queryKey;
    const rid = ++summaryReqIdRef.current;
    try {
      const res = await api.get('/dashboard/executive/summary', { params: queryParams });
      if (rid === summaryReqIdRef.current && activeQueryKeyRef.current === qk) {
        setSummaryState({ data: res.data, qk });
        setSummaryError(null);
        setLastUpdated(new Date());
      }
    } catch (err) {
      if (rid === summaryReqIdRef.current && activeQueryKeyRef.current === qk) {
        setSummaryError({
          qk,
          status: err.response?.status,
          message: err.response?.data?.error || err.message || 'Failed to load executive summary.',
        });
      }
    }
  }, [queryParams, queryKey]);

  const loadTabSilent = useCallback(async (tabKey) => {
    if (!tabKey || tabKey === 'overview') return;
    const qk = queryKey;
    const rid = ++tabReqIdRef.current;
    try {
      const res = await api.get(`/dashboard/executive/${tabKey}`, { params: queryParams });
      if (rid === tabReqIdRef.current && activeQueryKeyRef.current === qk) {
        setTabData((prev) => ({ ...prev, [tabKey]: { ...res.data, __qk: qk } }));
        setTabErrors((prev) => {
          if (!prev[tabKey]) return prev;
          const next = { ...prev };
          delete next[tabKey];
          return next;
        });
      }
    } catch (err) {
      if (rid === tabReqIdRef.current && activeQueryKeyRef.current === qk) {
        setTabErrors((prev) => ({
          ...prev,
          [tabKey]: { qk, status: err.response?.status, message: err.response?.data?.error || err.message },
        }));
      }
    }
  }, [queryParams, queryKey]);

  // Initial load & re-load summary whenever filters change
  useEffect(() => {
    let cancelled = false;
    const qk = queryKey;
    const rid = ++summaryReqIdRef.current;
    api.get('/dashboard/executive/summary', { params: queryParams })
      .then((res) => {
        if (!cancelled && rid === summaryReqIdRef.current && activeQueryKeyRef.current === qk) {
          setSummaryState({ data: res.data, qk });
          setSummaryError(null);
          setLastUpdated(new Date());
        }
      })
      .catch((err) => {
        if (!cancelled && rid === summaryReqIdRef.current && activeQueryKeyRef.current === qk) {
          setSummaryError({
            qk,
            status: err.response?.status,
            message: err.response?.data?.error || err.message || 'Failed to load executive summary.',
          });
        }
      });
    return () => { cancelled = true; };
  }, [queryKey, queryParams]);

  // Lazy-load active tab whenever tab or filters change
  const cachedTabEntry = tabData[activeTab];
  const isTabFresh = activeTab === 'overview' || (cachedTabEntry && cachedTabEntry.__qk === queryKey);
  useEffect(() => {
    if (isTabFresh) return;
    let cancelled = false;
    const targetTab = activeTab;
    const qk = queryKey;
    const rid = ++tabReqIdRef.current;
    api.get(`/dashboard/executive/${targetTab}`, { params: queryParams })
      .then((res) => {
        if (!cancelled && rid === tabReqIdRef.current && activeQueryKeyRef.current === qk) {
          setTabData((prev) => ({ ...prev, [targetTab]: { ...res.data, __qk: qk } }));
          setTabErrors((prev) => {
            if (!prev[targetTab]) return prev;
            const next = { ...prev };
            delete next[targetTab];
            return next;
          });
        }
      })
      .catch((err) => {
        if (!cancelled && rid === tabReqIdRef.current && activeQueryKeyRef.current === qk) {
          setTabErrors((prev) => ({
            ...prev,
            [targetTab]: { qk, status: err.response?.status, message: err.response?.data?.error || err.message },
          }));
        }
      });
    return () => { cancelled = true; };
  }, [activeTab, isTabFresh, queryKey, queryParams]);

  // Silent auto-refresh every 30s + on tab visibility/focus (no skeleton flicker)
  useEffect(() => {
    const tick = async () => {
      if (document.visibilityState === 'hidden' || inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        await loadSummarySilent();
        if (activeTab !== 'overview') {
          await loadTabSilent(activeTab);
        }
      } finally {
        inFlightRef.current = false;
      }
    };

    const timer = window.setInterval(tick, AUTO_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeTab, loadSummarySilent, loadTabSilent]);

  const exportFile = useCallback(async () => {
    setExporting('pdf');
    try {
      const res = await api.get('/dashboard/executive/export', {
        params: { ...queryParams, format: 'pdf' },
        responseType: 'blob',
      });
      const hasDims = DIM_KEYS.some((k) => (filters.dims[k] || []).length > 0);
      const base = filters.preset === 'custom' && filters.from && filters.to
        ? `executive-dashboard-${filters.from}-to-${filters.to}`
        : `executive-dashboard-${filters.preset}`;
      const filename = `${base}${hasDims ? '-filtered' : ''}.pdf`;

      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      let msg = err.message;
      if (err.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await err.response.data.text());
          msg = parsed?.error || msg;
        } catch {
          // keep default message
        }
      }
      setSummaryError({ qk: queryKey, status: err.response?.status, message: `PDF export failed: ${msg}` });
    } finally {
      setExporting(null);
    }
  }, [queryParams, queryKey, filters.preset, filters.from, filters.to, filters.dims]);

  // Derived fresh state — guarantees skeletons render immediately on tab/filter switch (zero fake "No data yet" or stale data flash)
  const summary = summaryState?.qk === queryKey ? summaryState.data : null;
  const activeSummaryError = summaryError?.qk === queryKey ? summaryError : null;
  const activeTabError = activeTab !== 'overview' && tabErrors[activeTab]?.qk === queryKey ? tabErrors[activeTab] : null;
  const currentTabData = activeTab === 'overview' ? null : (isTabFresh ? cachedTabEntry : null);
  const loadingSummary = !summary && !activeSummaryError;
  const loadingTab = activeTab !== 'overview' && !currentTabData && !activeTabError;
  const error = activeTabError || activeSummaryError;

  return {
    activeTab,
    setActiveTab,
    filters,
    queryParams,
    queryKey,
    filterOptions,
    summary,
    tabData,
    currentTabData,
    loadingSummary,
    loadingTab,
    error,
    exporting,
    lastUpdated,
    setPreset,
    setParam,
    setCustomRange,
    toggleDimValue,
    removeChip,
    exportFile,
  };
}
