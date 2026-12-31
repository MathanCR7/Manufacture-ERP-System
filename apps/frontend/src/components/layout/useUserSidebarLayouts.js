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
  const [defaultLayoutId, setDefaultLayoutId] = useState(null);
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
      setDefaultLayoutId(data?.defaultLayoutId || null);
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
        setDefaultLayoutId(data?.defaultLayoutId || null);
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

  const setDefaultLayout = useCallback(
    async (layoutId) => {
      const nextId = layoutId || null;
      const targetName = nextId
        ? layouts.find((l) => l.id === nextId)?.name || 'layout'
        : 'Default';
      try {
        await api.put('/layouts/default', { layoutId: nextId });
        setDefaultLayoutId(nextId);
        setLayouts((prev) =>
          prev.map((l) => ({ ...l, isDefault: nextId ? l.id === nextId : false }))
        );
        showStatus(`"${targetName}" set as default`, 'success', 2800);
        return { ok: true };
      } catch (err) {
        const msg = err.response?.data?.error || 'Failed to update default layout.';
        showStatus(msg, 'error', 0);
        return { ok: false, error: msg };
      }
    },
    [layouts, showStatus]
  );

  const createNewLayout = useCallback(
    async (name, layoutPayload, { setDefault = false } = {}) => {
      try {
        const { data } = await api.post('/layouts', {
          name,
          layout: layoutPayload,
          setActive: true,
          setDefault: Boolean(setDefault),
        });
        const created = data.layout;
        setLayouts((prev) => [
          ...prev.map((l) => ({
            ...l,
            isActive: false,
            isDefault: created.isDefault ? false : l.isDefault,
          })),
          created,
        ]);
        setActiveLayoutId(created.id);
        if (created.isDefault) setDefaultLayoutId(created.id);
        showStatus(
          created.isDefault ? `Saved "${created.name}" as default` : `Saved "${created.name}"`,
          'success',
          3200
        );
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
    async (id, name, layoutPayload, { setDefault } = {}) => {
      try {
        const body = {
          name,
          layout: layoutPayload,
          setActive: true,
        };
        if (typeof setDefault === 'boolean') {
          body.setDefault = setDefault;
        }
        const { data } = await api.put(`/layouts/${id}`, body);
        const updated = data.layout;
        setLayouts((prev) =>
          prev.map((l) => {
            if (l.id === id) return updated;
            return {
              ...l,
              isActive: false,
              isDefault: updated.isDefault ? false : l.isDefault,
            };
          })
        );
        setActiveLayoutId(updated.id);
        if (updated.isDefault) {
          setDefaultLayoutId(updated.id);
        } else if (defaultLayoutId === id) {
          setDefaultLayoutId(null);
        }
        showStatus(
          updated.isDefault ? `Saved "${updated.name}" as default` : `Saved "${updated.name}"`,
          'success',
          3200
        );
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
    [defaultLayoutId, showStatus]
  );

  const deleteSavedLayout = useCallback(
    async (id) => {
      try {
        const { data } = await api.delete(`/layouts/${id}`);
        setLayouts((prev) => prev.filter((l) => l.id !== id));
        if (data?.wasActive || activeLayoutId === id) {
          setActiveLayoutId(null);
        }
        if (data?.wasDefault || defaultLayoutId === id) {
          setDefaultLayoutId(null);
        }
        showStatus(`Deleted "${data?.deletedName || 'layout'}"`, 'success', 3000);
        return {
          ok: true,
          wasActive: Boolean(data?.wasActive),
          wasDefault: Boolean(data?.wasDefault),
        };
      } catch (err) {
        const msg = err.response?.data?.error || 'Failed to delete layout.';
        showStatus(msg, 'error', 0);
        return { ok: false, error: msg };
      }
    },
    [activeLayoutId, defaultLayoutId, showStatus]
  );

  return {
    layouts,
    activeLayoutId,
    defaultLayoutId,
    loading,
    statusMessage,
    showStatus,
    clearStatus: () => setStatusMessage(null),
    fetchLayouts,
    switchActiveLayout,
    setDefaultLayout,
    createNewLayout,
    updateExistingLayout,
    deleteSavedLayout,
  };
}
