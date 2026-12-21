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
  const [summary, setSummary] = useState(null);
  const [tabData, setTabData] = useState({});
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [loadingTab, setLoadingTab] = useState(false);
  const [error, setError] = useState(null);
  const [exporting, setExporting] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const reqIdRef = useRef(0);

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

  const queryKey = useMemo(() => JSON.stringify(queryParams), [queryParams]);
  const inFlightRef = useRef(false);

  const loadSummarySilent = useCallback(async (isInitial = false) => {
    const rid = ++reqIdRef.current;
    try {
      const res = await api.get('/dashboard/executive/summary', { params: queryParams });
      if (rid === reqIdRef.current) {
        setSummary(res.data);
        if (isInitial) setTabData({});
        setLastUpdated(new Date());
        setError(null);
      }
    } catch (err) {
      if (rid === reqIdRef.current) {
        setError({ status: err.response?.status, message: err.response?.data?.error || err.message || 'Failed to load executive summary.' });
      }
    } finally {
      if (rid === reqIdRef.current && isInitial) setLoadingSummary(false);
    }
  }, [queryParams]);

  const loadTabSilent = useCallback(async (tabKey) => {
    if (!tabKey || tabKey === 'overview') return;
    try {
      const res = await api.get(`/dashboard/executive/${tabKey}`, { params: queryParams });
      setTabData((prev) => ({ ...prev, [tabKey]: { ...res.data, __qk: queryKey } }));
    } catch (err) {
      setError({ status: err.response?.status, message: err.response?.data?.error || err.message });
    } finally {
      setLoadingTab(false);
    }
  }, [queryParams, queryKey]);

  // Initial load & re-load when filters change
  useEffect(() => {
    let cancelled = false;
    const rid = ++reqIdRef.current;
    api.get('/dashboard/executive/summary', { params: queryParams })
      .then((res) => {
        if (!cancelled && rid === reqIdRef.current) {
          setSummary(res.data);
          setTabData({});
          setLastUpdated(new Date());
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled && rid === reqIdRef.current) {
          setError({ status: err.response?.status, message: err.response?.data?.error || err.message || 'Failed to load executive summary.' });
        }
      })
      .finally(() => {
        if (!cancelled && rid === reqIdRef.current) setLoadingSummary(false);
      });
    return () => { cancelled = true; };
  }, [queryKey, queryParams]);

  // Lazy-load active tab whenever tab or filters change
  const cachedTabEntry = tabData[activeTab];
  useEffect(() => {
    if (activeTab === 'overview' || (cachedTabEntry && cachedTabEntry.__qk === queryKey)) return;
    let cancelled = false;
    api.get(`/dashboard/executive/${activeTab}`, { params: queryParams })
      .then((res) => {
        if (!cancelled) {
          setTabData((prev) => ({ ...prev, [activeTab]: { ...res.data, __qk: queryKey } }));
          setLoadingTab(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError({ status: err.response?.status, message: err.response?.data?.error || err.message });
          setLoadingTab(false);
        }
      });
    return () => { cancelled = true; };
  }, [activeTab, cachedTabEntry, queryKey, queryParams]);

  // Silent auto-refresh every 30s + on tab visibility/focus (no skeleton flicker)
  useEffect(() => {
    const tick = async () => {
      if (document.visibilityState === 'hidden' || inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        await loadSummarySilent(false);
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
      setError({ status: err.response?.status, message: `PDF export failed: ${msg}` });
    } finally {
      setExporting(null);
    }
  }, [queryParams, filters.preset, filters.from, filters.to, filters.dims]);

  return {
    activeTab,
    setActiveTab,
    filters,
    queryParams,
    filterOptions,
    summary,
    tabData,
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
