import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@/lib/axios';
import { DIMENSION_META } from './formatters';

const DIM_KEYS = DIMENSION_META.filter((d) => !d.disabled).map((d) => d.key);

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

  const resetAll = useCallback(() => {
    setSearchParams({ preset: 'this_fy', compare: 'previous', tab: activeTab }, { replace: true });
  }, [setSearchParams, activeTab]);

  // Fetch filter options once
  useEffect(() => {
    let mounted = true;
    api.get('/dashboard/executive/filters')
      .then((res) => { if (mounted) setFilterOptions(res.data || {}); })
      .catch(() => {});
    return () => { mounted = false; };
  }, []);

  const fetchSummary = useCallback(async () => {
    const rid = ++reqIdRef.current;
    setLoadingSummary(true);
    setError(null);
    try {
      const res = await api.get('/dashboard/executive/summary', { params: queryParams });
      if (rid === reqIdRef.current) {
        setSummary(res.data);
        setLastUpdated(new Date());
      }
    } catch (err) {
      if (rid === reqIdRef.current) {
        const msg = err.response?.data?.error || err.message || 'Failed to load executive summary.';
        setError({ status: err.response?.status, message: msg });
      }
    } finally {
      if (rid === reqIdRef.current) setLoadingSummary(false);
    }
  }, [queryParams]);

  const fetchTab = useCallback(async (tabKey, extraParams = {}) => {
    if (!tabKey || tabKey === 'overview') return;
    setLoadingTab(true);
    try {
      const res = await api.get(`/dashboard/executive/${tabKey}`, {
        params: { ...queryParams, ...extraParams },
      });
      setTabData((prev) => ({ ...prev, [tabKey]: res.data }));
    } catch (err) {
      setError({ status: err.response?.status, message: err.response?.data?.error || err.message });
    } finally {
      setLoadingTab(false);
    }
  }, [queryParams]);

  // Re-fetch summary & lazily reset cached tabs via query-keyed map when filters change
  const queryKey = useMemo(() => JSON.stringify(queryParams), [queryParams]);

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

  const refreshAll = useCallback(() => {
    setTabData({});
    fetchSummary();
    if (activeTab !== 'overview') fetchTab(activeTab);
  }, [activeTab, fetchSummary, fetchTab]);

  const exportFile = useCallback(async (format) => {
    setExporting(format);
    try {
      const res = await api.get('/dashboard/executive/export', {
        params: { ...queryParams, format },
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type: format === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `executive-dashboard-${filters.preset}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError({ status: err.response?.status, message: `Export failed: ${err.message}` });
    } finally {
      setExporting(null);
    }
  }, [queryParams, filters.preset]);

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
    setParam,
    setCustomRange,
    toggleDimValue,
    removeChip,
    resetAll,
    refreshAll,
    fetchTab,
    exportFile,
  };
}
