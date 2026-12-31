import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Save, X, AlertCircle, Loader2, PlusSquare, Star } from 'lucide-react';
import { MAX_LAYOUT_NAME_LENGTH, MAX_SAVED_LAYOUTS } from './sidebarLayoutUtils';

/**
 * Modal popup to save the current customized sidebar layout.
 * Enforces 10-character name limit, unique names per user, and max 3 saved layouts.
 */
const SidebarSaveLayoutModalInner = ({
  onClose,
  initialName = '',
  initialIsDefault = false,
  currentDefaultName = null,
  suggestedName = 'Layout 1',
  editingExisting = false,
  savedCount = 0,
  maxLayouts = MAX_SAVED_LAYOUTS,
  saving = false,
  errorMessage = '',
  onSave,
  onSaveAsNew,
}) => {
  const [name, setName] = useState(initialName || '');
  const [setAsDefault, setSetAsDefault] = useState(Boolean(initialIsDefault));
  const [localError, setLocalError] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 40);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saving, onClose]);

  const trimmed = name.replace(/\s+/g, ' ').trim();
  const limitReached = savedCount >= maxLayouts;
  const shownError = localError || errorMessage;

  const validateBeforeSubmit = () => {
    if (trimmed.length > MAX_LAYOUT_NAME_LENGTH) {
      setLocalError(`Layout name must be ${MAX_LAYOUT_NAME_LENGTH} characters or fewer.`);
      return false;
    }
    if (trimmed.toLowerCase() === 'default') {
      setLocalError('"Default" is reserved. Please choose another name.');
      return false;
    }
    setLocalError('');
    return true;
  };

  const handlePrimarySave = (e) => {
    e?.preventDefault();
    if (!validateBeforeSubmit()) return;
    if (!editingExisting && limitReached) {
      setLocalError(`Maximum of ${maxLayouts} saved layouts reached. Delete one first.`);
      return;
    }
    onSave?.(trimmed, setAsDefault);
  };

  const handleSaveAsNewClick = () => {
    if (!validateBeforeSubmit()) return;
    if (limitReached) {
      setLocalError(`Maximum of ${maxLayouts} saved layouts reached. Delete one first.`);
      return;
    }
    onSaveAsNew?.(trimmed, setAsDefault);
  };

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!saving) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-layout-modal-title"
    >
      <motion.form
        onSubmit={handlePrimarySave}
        onClick={(e) => e.stopPropagation()}
        initial={{ opacity: 0, scale: 0.94, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 8 }}
        transition={{ duration: 0.16 }}
        className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-3 text-white dark:border-slate-800">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-white/15">
              <Save className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h3 id="save-layout-modal-title" className="truncate text-sm font-bold">
                {editingExisting ? 'Save Sidebar Layout' : 'Save New Layout'}
              </h3>
              <p className="text-[10px] text-indigo-100">
                {savedCount} of {maxLayouts} layouts saved
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg p-1 text-white/80 transition-colors hover:bg-white/15 hover:text-white disabled:opacity-40"
            aria-label="Close save layout popup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-3 p-4">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="sidebar-layout-name-input"
                className="text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Layout Name
              </label>
              <span
                className={`text-[10px] font-mono font-bold tabular-nums ${
                  name.length >= MAX_LAYOUT_NAME_LENGTH
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-400'
                }`}
              >
                {name.length}/{MAX_LAYOUT_NAME_LENGTH}
              </span>
            </div>
            <input
              ref={inputRef}
              id="sidebar-layout-name-input"
              type="text"
              value={name}
              maxLength={MAX_LAYOUT_NAME_LENGTH}
              disabled={saving}
              onChange={(e) => {
                setName(e.target.value.slice(0, MAX_LAYOUT_NAME_LENGTH));
                if (localError) setLocalError('');
              }}
              placeholder={`Leave empty for "${suggestedName}"`}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 placeholder-slate-400 transition-all focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-500"
            />
            <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
              Max {MAX_LAYOUT_NAME_LENGTH} characters. Empty uses <strong className="text-slate-700 dark:text-slate-200">{suggestedName}</strong>.
            </p>
          </div>

          {/* Default Layout Toggle (Only ONE layout can be default at a time) */}
          <label
            className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 transition-colors ${
              setAsDefault
                ? 'border-amber-300 bg-amber-50/80 dark:border-amber-700/70 dark:bg-amber-950/30'
                : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/70 dark:border-slate-700 dark:bg-slate-800/50 dark:hover:bg-slate-800'
            } ${saving ? 'pointer-events-none opacity-60' : ''}`}
          >
            <input
              type="checkbox"
              checked={setAsDefault}
              disabled={saving}
              onChange={(e) => setSetAsDefault(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-amber-500 focus:ring-amber-400 dark:border-slate-600"
            />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <Star
                  className={`h-3.5 w-3.5 flex-shrink-0 transition-colors ${
                    setAsDefault
                      ? 'fill-amber-400 text-amber-500'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                />
                Set as default layout
              </span>
              <span className="mt-0.5 block text-[10.5px] leading-snug text-slate-500 dark:text-slate-400">
                {setAsDefault
                  ? currentDefaultName && currentDefaultName !== initialName
                    ? `Only one default allowed. Replaces "${currentDefaultName}".`
                    : 'Only one layout can be default at a time.'
                  : initialIsDefault
                  ? 'Unchecking resets built-in "Default" as the default layout.'
                  : 'Starred layout appears as your default. You can also click the star icon anytime.'}
              </span>
            </span>
          </label>

          {shownError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
              <span>{shownError}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            Cancel
          </button>

          {editingExisting && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveAsNewClick}
              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                limitReached
                  ? 'border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500'
                  : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950'
              }`}
              title={
                limitReached
                  ? `Limit of ${maxLayouts} saved layouts reached`
                  : 'Save as a separate new layout'
              }
            >
              <PlusSquare className="h-3.5 w-3.5" />
              Save as new
            </button>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save
          </button>
        </div>
      </motion.form>
    </div>
  );
};

const SidebarSaveLayoutModal = (props) => (
  <AnimatePresence>
    {props.open && (
      <SidebarSaveLayoutModalInner
        key={`${props.editingExisting ? 'edit' : 'new'}:${props.initialName || ''}:${props.initialIsDefault ? '1' : '0'}`}
        {...props}
      />
    )}
  </AnimatePresence>
);

export default SidebarSaveLayoutModal;
