import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '@/lib/axios';
import { MAX_SAVED_LAYOUTS } from './sidebarLayoutUtils';

/**
 * Manages persisted per-user sidebar layouts from /api/layouts (max 3 per user).
 * Keeps unsaved edits intact whenever a save request fails.
 */
export function useUserSidebarLayouts(enabled = true) {
  const [layouts, setLayouts] = useState([]);
  const [activeLayoutId, setActiveLayoutId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null); // { tone: 'success'|'error'|'info', text }
  const timerRef = useRef(null);

  const showStatus = useCallback((text, tone = 'info', autoHideMs = 4000) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setStatusMessage({ text, tone, id: Date.now() });
    if (autoHideMs > 0 && tone !== 'error') {
      timerRef.current = setTimeout(() => {
        setStatusMessage(null);
      }, autoHideMs);
    }
  }, []);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  const fetchLayouts = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const { data } = await api.get('/layouts');
      setLayouts(Array.isArray(data?.layouts) ? data.layouts : []);
      setActiveLayoutId(data?.activeLayoutId || null);
    } catch {
      // Fail gracefully to Default layout without blocking ERP navigation
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    api
      .get('/layouts')
      .then(({ data }) => {
        if (cancelled) return;
        setLayouts(Array.isArray(data?.layouts) ? data.layouts : []);
        setActiveLayoutId(data?.activeLayoutId || null);
      })
      .catch(() => {
        // Fail gracefully to Default layout without blocking ERP navigation
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const switchActiveLayout = useCallback(
    async (layoutId) => {
      const nextId = layoutId || null;
      const targetName = nextId
        ? layouts.find((l) => l.id === nextId)?.name || 'layout'
        : 'Default';
      try {
        await api.put('/layouts/active', { layoutId: nextId });
        setActiveLayoutId(nextId);
        setLayouts((prev) =>
          prev.map((l) => ({ ...l, isActive: nextId ? l.id === nextId : false }))
        );
        showStatus(`Switched to "${targetName}"`, 'success', 2800);
        return { ok: true };
      } catch (err) {
        const msg = err.response?.data?.error || 'Failed to switch layout.';
        showStatus(msg, 'error', 0);
        return { ok: false, error: msg };
      }
    },
    [layouts, showStatus]
  );

  const createNewLayout = useCallback(
    async (name, layoutPayload) => {
      try {
        const { data } = await api.post('/layouts', {
          name,
          layout: layoutPayload,
          setActive: true,
        });
        const created = data.layout;
        setLayouts((prev) => [
          ...prev.map((l) => ({ ...l, isActive: false })),
          created,
        ]);
        setActiveLayoutId(created.id);
        showStatus(`Saved "${created.name}"`, 'success', 3200);
        return { ok: true, layout: created };
      } catch (err) {
        const code = err.response?.data?.code;
        const msg =
          code === 'LIMIT_REACHED'
            ? `Limit reached (${MAX_SAVED_LAYOUTS}/${MAX_SAVED_LAYOUTS}). Delete a layout first.`
            : code === 'DUPLICATE_NAME'
            ? err.response?.data?.error || 'Duplicate layout name.'
            : err.response?.data?.error || 'Save failed. Your unsaved changes are kept.';
        showStatus(msg, 'error', 0);
        return { ok: false, code, error: msg };
      }
    },
    [showStatus]
  );

  const updateExistingLayout = useCallback(
    async (id, name, layoutPayload) => {
      try {
        const { data } = await api.put(`/layouts/${id}`, {
          name,
          layout: layoutPayload,
          setActive: true,
        });
        const updated = data.layout;
        setLayouts((prev) =>
          prev.map((l) =>
            l.id === id ? updated : { ...l, isActive: false }
          )
        );
        setActiveLayoutId(updated.id);
        showStatus(`Saved "${updated.name}"`, 'success', 3200);
        return { ok: true, layout: updated };
      } catch (err) {
        const code = err.response?.data?.code;
        const msg =
          code === 'DUPLICATE_NAME'
            ? err.response?.data?.error || 'Duplicate layout name.'
            : err.response?.data?.error || 'Save failed. Your unsaved changes are kept.';
        showStatus(msg, 'error', 0);
        return { ok: false, code, error: msg };
      }
    },
    [showStatus]
  );

  const deleteSavedLayout = useCallback(
    async (id) => {
      try {
        const { data } = await api.delete(`/layouts/${id}`);
        setLayouts((prev) => prev.filter((l) => l.id !== id));
        if (data?.wasActive || activeLayoutId === id) {
          setActiveLayoutId(null);
        }
        showStatus(`Deleted "${data?.deletedName || 'layout'}"`, 'success', 3000);
        return { ok: true, wasActive: Boolean(data?.wasActive) };
      } catch (err) {
        const msg = err.response?.data?.error || 'Failed to delete layout.';
        showStatus(msg, 'error', 0);
        return { ok: false, error: msg };
      }
    },
    [activeLayoutId, showStatus]
  );

  return {
    layouts,
    activeLayoutId,
    loading,
    statusMessage,
    showStatus,
    clearStatus: () => setStatusMessage(null),
    fetchLayouts,
    switchActiveLayout,
    createNewLayout,
    updateExistingLayout,
    deleteSavedLayout,
  };
}
