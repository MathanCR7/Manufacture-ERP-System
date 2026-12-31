import { useState, useEffect, useRef } from 'react';
import {
  Pencil,
  RotateCcw,
  Save,
  X,
  Trash2,
  Check,
  Archive,
  ChevronDown,
  AlertCircle,
  CheckCircle2,
  Info,
  Star,
} from 'lucide-react';
import { MAX_SAVED_LAYOUTS } from './sidebarLayoutUtils';

/**
 * Icon-only customization toolbar rendered on the right side of the Layouts header.
 * Pencil toggles edit mode (no name field), RotateCcw loads Default into edit mode,
 * Save & Cancel appear only in edit mode.
 */
export function SidebarLayoutToolbar({
  isEditMode,
  onToggleEdit,
  onLoadDefault,
  onOpenSave,
  onCancelEdit,
}) {
  return (
    <div className="flex flex-shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={onToggleEdit}
        title={isEditMode ? 'Exit edit mode' : 'Edit sidebar layout'}
        aria-label={isEditMode ? 'Exit edit mode' : 'Edit sidebar layout'}
        aria-pressed={isEditMode}
        className={`inline-flex h-[26px] w-[26px] items-center justify-center rounded-lg border transition-colors ${
          isEditMode
            ? 'border-indigo-300 bg-indigo-600 text-white shadow-xs dark:border-indigo-500'
            : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:text-indigo-400'
        }`}
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={onLoadDefault}
        title="Load default menu in edit mode"
        aria-label="Load default menu in edit mode"
        className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-indigo-200 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:text-indigo-400"
      >
        <RotateCcw className="h-3.5 w-3.5" />
      </button>

      {isEditMode && (
        <>
          <button
            type="button"
            onClick={onOpenSave}
            title="Save layout"
            aria-label="Save layout"
            className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-lg border border-emerald-300 bg-emerald-600 text-white shadow-xs transition-colors hover:bg-emerald-700 dark:border-emerald-700"
          >
            <Save className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onCancelEdit}
            title="Cancel editing and discard unsaved changes"
            aria-label="Cancel editing"
            className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 transition-colors hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-400 dark:hover:bg-rose-950"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </div>
  );
}

/**
 * Compact saved layout switcher (Default + up to 3 user-saved layouts) with the
 * Edit / Restore / Save / Cancel icon toolbar aligned on the right side of the header.
 * Supports Edit & 2-click confirmed Delete; switching/Edit/Delete locked during edit mode.
 */
export function SidebarSavedLayoutsList({
  layouts = [],
  activeLayoutId = null,
  defaultLayoutId = null,
  isEditMode = false,
  onSelectLayout,
  onSetDefaultLayout,
  onEditLayout,
  onDeleteLayout,
  onToggleEdit,
  onLoadDefault,
  onOpenSave,
  onCancelEdit,
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const timerRef = useRef(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  const handleDeleteClick = (id) => {
    if (isEditMode) return;
    if (confirmDeleteId === id) {
      if (timerRef.current) clearTimeout(timerRef.current);
      setConfirmDeleteId(null);
      onDeleteLayout?.(id);
      return;
    }
    setConfirmDeleteId(id);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setConfirmDeleteId(null), 3500);
  };

  return (
    <div className="flex-shrink-0 border-b border-slate-100 bg-slate-50/40 px-3 pb-2 pt-3 dark:border-slate-800/80 dark:bg-slate-900/50">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
              Layouts
            </span>
            {isEditMode && (
              <span className="rounded bg-indigo-50 px-1 py-px text-[8.5px] font-bold uppercase tracking-wider text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
                Editing
              </span>
            )}
          </div>
          <span className="text-[9.5px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
            {layouts.length} of {MAX_SAVED_LAYOUTS} saved
          </span>
        </div>

        <SidebarLayoutToolbar
          isEditMode={isEditMode}
          onToggleEdit={onToggleEdit}
          onLoadDefault={onLoadDefault}
          onOpenSave={onOpenSave}
          onCancelEdit={onCancelEdit}
        />
      </div>

      <div className="flex flex-nowrap items-stretch gap-1.5 overflow-visible pt-1">
        {/* Built-in Default Layout (cannot be renamed or deleted, does not count toward 3) */}
        <div className="relative flex min-w-0 max-w-[74px] flex-1">
          <button
            type="button"
            disabled={isEditMode}
            onClick={() => onSelectLayout?.(null)}
            className={`flex min-h-[36px] w-full min-w-0 flex-col items-center justify-center rounded-md border px-1 pb-1 pt-1.5 text-[9.5px] font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-60 ${
              activeLayoutId === null
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700 shadow-2xs dark:border-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
            title="Apply built-in Default layout"
          >
            <span className="flex max-w-full items-center gap-0.5 leading-tight">
              {activeLayoutId === null && <Check className="h-2.5 w-2.5 flex-shrink-0" />}
              <span className="truncate">Default</span>
            </span>
          </button>
          <button
            type="button"
            disabled={isEditMode}
            onClick={(e) => {
              e.stopPropagation();
              if (defaultLayoutId !== null) onSetDefaultLayout?.(null);
            }}
            aria-label={defaultLayoutId === null ? 'Default is your default layout' : 'Set Default as default layout'}
            title={defaultLayoutId === null ? 'Default layout' : 'Set Default as default'}
            className={`absolute -right-1 -top-1 z-10 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
              defaultLayoutId === null
                ? 'border-amber-300 bg-amber-50 text-amber-500 shadow-2xs dark:border-amber-600 dark:bg-amber-950/90 dark:text-amber-400'
                : 'border-slate-200 bg-white text-slate-300 hover:border-amber-300 hover:text-amber-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-500 dark:hover:border-amber-500 dark:hover:text-amber-400'
            }`}
          >
            <Star
              className={`h-2 w-2 ${defaultLayoutId === null ? 'fill-amber-400 text-amber-500' : ''}`}
            />
          </button>
        </div>

        {layouts.map((lay) => {
          const isSelected = activeLayoutId === lay.id;
          const isDefault = defaultLayoutId === lay.id;
          const confirming = confirmDeleteId === lay.id;
          return (
            <div key={lay.id} className="relative flex min-w-0 max-w-[82px] flex-1">
              <div
                className={`flex min-h-[36px] w-full min-w-0 flex-col items-center justify-center rounded-md border px-1 pb-0.5 pt-1.5 text-[9.5px] transition-all ${
                  isSelected
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700 shadow-2xs dark:border-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                    : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                } ${isEditMode ? 'opacity-65' : ''}`}
              >
                <button
                  type="button"
                  disabled={isEditMode}
                  onClick={() => onSelectLayout?.(lay.id)}
                  className="flex w-full min-w-0 items-center justify-center gap-0.5 font-semibold leading-tight disabled:cursor-not-allowed"
                  title={`Apply "${lay.name}"${isDefault ? ' (Default)' : ''}`}
                >
                  {isSelected && <Check className="h-2.5 w-2.5 flex-shrink-0" />}
                  <span className="truncate">{lay.name}</span>
                </button>
                <div className="mt-0.5 flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    disabled={isEditMode}
                    onClick={() => onEditLayout?.(lay.id)}
                    title={`Edit "${lay.name}"`}
                    aria-label={`Edit ${lay.name}`}
                    className="rounded p-px text-slate-400 transition-colors hover:bg-indigo-100 hover:text-indigo-600 disabled:cursor-not-allowed disabled:hover:bg-transparent dark:hover:bg-indigo-900/50 dark:hover:text-indigo-300"
                  >
                    <Pencil className="h-2.5 w-2.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isEditMode}
                    onClick={() => handleDeleteClick(lay.id)}
                    title={confirming ? `Click again to confirm deleting "${lay.name}"` : `Delete "${lay.name}"`}
                    aria-label={confirming ? `Confirm delete ${lay.name}` : `Delete ${lay.name}`}
                    className={`rounded p-px transition-colors disabled:cursor-not-allowed ${
                      confirming
                        ? 'bg-rose-600 text-white hover:bg-rose-700'
                        : 'text-slate-400 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/70 dark:hover:text-rose-400'
                    }`}
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={isEditMode}
                onClick={(e) => {
                  e.stopPropagation();
                  onSetDefaultLayout?.(isDefault ? null : lay.id);
                }}
                aria-label={
                  isDefault
                    ? `${lay.name} is your default layout. Click to reset default.`
                    : `Set ${lay.name} as default layout`
                }
                title={
                  isDefault
                    ? `"${lay.name}" is default (click to reset)`
                    : `Set "${lay.name}" as default`
                }
                className={`absolute -right-1 -top-1 z-10 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  isDefault
                    ? 'border-amber-300 bg-amber-50 text-amber-500 shadow-2xs dark:border-amber-600 dark:bg-amber-950/90 dark:text-amber-400'
                    : 'border-slate-200 bg-white text-slate-300 hover:border-amber-300 hover:text-amber-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-500 dark:hover:border-amber-500 dark:hover:text-amber-400'
                }`}
              >
                <Star
                  className={`h-2 w-2 ${isDefault ? 'fill-amber-400 text-amber-500' : ''}`}
                />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Compact inline status banner for saved / switched / deleted / cancelled / error events.
 */
export function SidebarStatusBanner({ message, onDismiss }) {
  if (!message?.text) return null;
  const tone = message.tone || 'info';
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'error' ? AlertCircle : Info;
  const cls =
    tone === 'success'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
      : tone === 'error'
      ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
      : 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300';

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`mx-2.5 mb-2 flex flex-shrink-0 items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium ${cls}`}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <Icon className="h-3.5 w-3.5 flex-shrink-0" />
        <span className="truncate">{message.text}</span>
      </span>
      <button
        type="button"
        onClick={onDismiss}
        className="flex-shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
        aria-label="Dismiss message"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

/**
 * Collapsible Archived items tray at the bottom of the sidebar with per-item Restore buttons.
 */
export function SidebarArchivedList({
  items = [],
  onRestore,
}) {
  const [open, setOpen] = useState(true);
  if (!items || items.length === 0) return null;

  return (
    <div className="flex-shrink-0 border-t border-slate-200 bg-slate-50/80 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/40">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className="flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500 transition-colors hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-slate-800"
        aria-expanded={open}
      >
        <span className="inline-flex items-center gap-1.5">
          <Archive className="h-3 w-3 text-slate-400" />
          Archived ({items.length})
        </span>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="scrollbar-thin mt-1 max-h-36 space-y-1 overflow-y-auto pr-0.5">
          {items.map((entry) => (
            <div
              key={`${entry.kind}:${entry.id}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-slate-700 dark:text-slate-200">
                  {entry.label}
                </div>
                <div className="text-[9px] uppercase tracking-wider text-slate-400">
                  {entry.kind === 'section' ? 'Section' : entry.kind === 'entry' ? 'Menu' : 'Submenu'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onRestore?.(entry.kind, entry.id)}
                className="inline-flex flex-shrink-0 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                Restore
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
