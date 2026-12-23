import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookmarkPlus,
  Check,
  Columns3,
  Download,
  ExternalLink,
  Paperclip,
  Pencil,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import {
  CRM_NAV_ITEMS,
  STATUS_TONES,
  exportRowsToExcel,
  formatDateTimeShort,
} from '../utils/crmUtils';
import { resolveMediaUrl } from '../utils/crmOptions';

export function CrmStatusBadge({ status }) {
  const label = status || '—';
  const cls =
    STATUS_TONES[label] ||
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  return (
    <span
      title={label}
      className={`inline-flex items-center max-w-full px-1.5 py-0.5 rounded-full text-[10px] font-bold border overflow-hidden ${cls}`}
    >
      <span className="truncate">{label}</span>
    </span>
  );
}

export function CrmKpiCard({ title, value, subtitle, icon: Icon, tone = 'indigo', onClick }) {
  const tones = {
    indigo: 'from-indigo-500/10 to-violet-500/5 border-indigo-200/70 dark:border-indigo-900/50 text-indigo-600 dark:text-indigo-400',
    emerald: 'from-emerald-500/10 to-teal-500/5 border-emerald-200/70 dark:border-emerald-900/50 text-emerald-600 dark:text-emerald-400',
    amber: 'from-amber-500/10 to-orange-500/5 border-amber-200/70 dark:border-amber-900/50 text-amber-600 dark:text-amber-400',
    rose: 'from-rose-500/10 to-pink-500/5 border-rose-200/70 dark:border-rose-900/50 text-rose-600 dark:text-rose-400',
    sky: 'from-sky-500/10 to-cyan-500/5 border-sky-200/70 dark:border-sky-900/50 text-sky-600 dark:text-sky-400',
    violet: 'from-violet-500/10 to-purple-500/5 border-violet-200/70 dark:border-violet-900/50 text-violet-600 dark:text-violet-400',
  };
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left w-full rounded-2xl border bg-gradient-to-br p-4 transition-all ${
        tones[tone] || tones.indigo
      } ${onClick ? 'hover:shadow-md hover:-translate-y-0.5 cursor-pointer' : ''} bg-white dark:bg-slate-900`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 truncate">
            {title}
          </p>
          <p className="mt-1.5 text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white tabular-nums">
            {value}
          </p>
          {subtitle && (
            <p className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
              {subtitle}
            </p>
          )}
        </div>
        {Icon && (
          <div className="h-9 w-9 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-200/60 dark:border-slate-700/60 flex items-center justify-center shrink-0">
            <Icon className="h-4.5 w-4.5" />
          </div>
        )}
      </div>
    </Wrapper>
  );
}

export function CrmTopNav() {
  const { pathname } = useLocation();
  return (
    <div className="sticky top-0 z-20 -mx-3 sm:-mx-5 lg:-mx-6 px-3 sm:px-5 lg:px-6 pt-2 pb-2 bg-[#F4F3FF]/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800">
      <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
        {CRM_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            item.path === '/crm'
              ? pathname === '/crm' || pathname === '/crm/'
              : pathname === item.path || pathname.startsWith(`${item.path}/`);
          return (
            <Link
              key={item.key}
              to={item.path}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all shrink-0 ${
                active
                  ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/25'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-300 hover:text-indigo-600 dark:hover:text-indigo-400'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export function CrmModal({ title, subtitle, onClose, maxWidth = 'max-w-3xl', children }) {
  return (
    <div className="fixed inset-0 z-[1000] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        className={`w-full ${maxWidth} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-h-[92vh] overflow-y-auto flex flex-col`}
      >
        <div className="sticky top-0 z-10 px-5 py-3.5 bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">{title}</h3>
            {subtitle && <p className="text-[11px] text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 text-xs">{children}</div>
      </div>
    </div>
  );
}

/**
 * Unified CRM List Table fulfilling the PDF requirement on every list page:
 * Search + Filters + Saved Views + Column Chooser + Excel Export.
 */
export function CrmDataTable({
  storageKey,
  rows = [],
  columns = [],
  loading = false,
  emptyText = 'No records yet.',
  exportName = 'crm-export',
  toolbarExtra = null,
  onRowClick = null,
  initialHiddenKeys = [],
}) {
  const [search, setSearch] = useState('');
  const [showColMenu, setShowColMenu] = useState(false);
  const [hiddenCols, setHiddenCols] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`crm_cols_${storageKey}`) || 'null');
      return Array.isArray(saved) ? saved : initialHiddenKeys;
    } catch {
      return initialHiddenKeys;
    }
  });
  const [savedViews, setSavedViews] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(`crm_views_${storageKey}`) || '[]');
    } catch {
      return [];
    }
  });

  const visibleColumns = useMemo(
    () => columns.filter((c) => !hiddenCols.includes(c.key)),
    [columns, hiddenCols]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      columns.some((col) => {
        const val = typeof col.searchValue === 'function' ? col.searchValue(row) : row[col.key];
        return String(val ?? '').toLowerCase().includes(q);
      })
    );
  }, [rows, columns, search]);

  const toggleColumn = (key) => {
    setHiddenCols((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      try { localStorage.setItem(`crm_cols_${storageKey}`, JSON.stringify(next)); } catch { /* ignore storage quota */ }
      return next;
    });
  };

  const handleSaveView = async () => {
    const res = await Swal.fire({
      title: 'Save Current View',
      input: 'text',
      inputPlaceholder: 'e.g. Open High Priority',
      showCancelButton: true,
      confirmButtonColor: '#4f46e5',
    });
    if (!res.isConfirmed || !res.value?.trim()) return;
    const view = { id: Date.now(), name: res.value.trim(), search, hiddenCols };
    const next = [...savedViews.filter((v) => v.name !== view.name), view];
    setSavedViews(next);
    try { localStorage.setItem(`crm_views_${storageKey}`, JSON.stringify(next)); } catch { /* ignore storage quota */ }
  };

  const applyView = (v) => {
    setSearch(v.search || '');
    setHiddenCols(Array.isArray(v.hiddenCols) ? v.hiddenCols : []);
  };

  const deleteView = (id) => {
    const next = savedViews.filter((v) => v.id !== id);
    setSavedViews(next);
    try { localStorage.setItem(`crm_views_${storageKey}`, JSON.stringify(next)); } catch { /* ignore storage quota */ }
  };

  const handleExport = () => {
    const payload = filteredRows.map((row) => {
      const obj = {};
      visibleColumns.forEach((col) => {
        if (col.key === '_actions') return;
        obj[col.label] =
          typeof col.exportValue === 'function'
            ? col.exportValue(row)
            : row[col.key] ?? '';
      });
      return obj;
    });
    exportRowsToExcel(payload, exportName, `${exportName}.xlsx`);
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
      {/* Toolbar */}
      <div className="p-3 sm:p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 justify-between">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search records..."
              className="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium focus:outline-none focus:border-indigo-500"
            />
          </div>
          {toolbarExtra}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={handleSaveView}
            className="inline-flex items-center gap-1 h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            title="Save current search & column view"
          >
            <BookmarkPlus className="h-3.5 w-3.5" /> Save View
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowColMenu((p) => !p)}
              className="inline-flex items-center gap-1 h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Columns3 className="h-3.5 w-3.5" /> Columns
            </button>
            {showColMenu && (
              <div className="absolute right-0 top-full mt-1 z-30 w-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-2 space-y-1">
                {columns.map((c) => (
                  <label
                    key={c.key}
                    className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={!hiddenCols.includes(c.key)}
                      onChange={() => toggleColumn(c.key)}
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    <span className="truncate">{c.label}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1 h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" /> Excel
          </button>
        </div>
      </div>

      {/* Saved views chips */}
      {savedViews.length > 0 && (
        <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5 bg-slate-50/60 dark:bg-slate-950/40">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">Views:</span>
          {savedViews.map((v) => (
            <span
              key={v.id}
              className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300"
            >
              <button type="button" onClick={() => applyView(v)} className="hover:underline cursor-pointer">
                {v.name}
              </button>
              <button type="button" onClick={() => deleteView(v.id)} className="text-indigo-400 hover:text-rose-500 cursor-pointer">
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800">
            <tr>
              {visibleColumns.map((col) => (
                <th
                  key={col.key}
                  className={`px-3 py-2.5 font-extrabold uppercase tracking-wider text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap ${
                    col.align === 'right' ? 'text-right' : 'text-left'
                  }`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {loading ? (
              <tr>
                <td colSpan={visibleColumns.length} className="px-4 py-10 text-center text-slate-400">
                  Loading records...
                </td>
              </tr>
            ) : filteredRows.length === 0 ? (
              <tr>
                <td colSpan={visibleColumns.length} className="px-4 py-10 text-center text-slate-400 font-medium">
                  {emptyText}
                </td>
              </tr>
            ) : (
              filteredRows.map((row, idx) => (
                <tr
                  key={row.id || row.orderId || idx}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`hover:bg-indigo-50/40 dark:hover:bg-slate-800/50 transition-colors ${
                    onRowClick ? 'cursor-pointer' : ''
                  }`}
                >
                  {visibleColumns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-3 py-2.5 text-slate-700 dark:text-slate-200 ${
                        col.align === 'right' ? 'text-right tabular-nums' : 'text-left'
                      } ${col.nowrap ? 'whitespace-nowrap' : ''}`}
                    >
                      {col.render ? col.render(row) : row[col.key] ?? '—'}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 flex items-center justify-between">
        <span>Showing {filteredRows.length} of {rows.length} record(s)</span>
        <span className="text-[10px] uppercase tracking-wider text-slate-400">Soft-delete enabled</span>
      </div>
    </div>
  );
}

function formatBytesCompact(bytes) {
  const b = Number(bytes || 0);
  if (!Number.isFinite(b) || b <= 0) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Shared Notes & Attachments panel available on every CRM entity (PDF rule).
 * Supports Add, Inline Edit/Update, File Replacement (auto-cleans old file),
 * and Permanent Delete (reclaims server disk storage space).
 */
export function CrmNotesAttachmentsModal({ entityType, entityId, title, onClose }) {
  const qc = useQueryClient();
  const [noteBody, setNoteBody] = useState('');
  const [revision, setRevision] = useState('');

  // Inline Note editing state
  const [editingNoteId, setEditingNoteId] = useState(null);
  const [editingNoteBody, setEditingNoteBody] = useState('');

  // Inline Attachment editing / replacement state
  const [editingAttId, setEditingAttId] = useState(null);
  const [editingAttForm, setEditingAttForm] = useState({ fileName: '', revision: '', file: null });

  const { data, isLoading } = useQuery({
    queryKey: ['crm-meta', entityType, entityId],
    queryFn: async () => (await api.get(`/crm/records/${entityType}/${entityId}/meta`)).data,
    enabled: Boolean(entityType && entityId),
  });

  const invalidateMeta = () => {
    qc.invalidateQueries({ queryKey: ['crm-meta', entityType, entityId] });
    qc.invalidateQueries({ queryKey: ['crm-record-detail'] });
  };

  const addNote = useMutation({
    mutationFn: async () => (await api.post(`/crm/records/${entityType}/${entityId}/notes`, { body: noteBody })).data,
    onSuccess: () => {
      setNoteBody('');
      invalidateMeta();
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Add Failed', text: err.response?.data?.message || err.message }),
  });

  const updateNote = useMutation({
    mutationFn: async ({ noteId, body }) => (await api.put(`/crm/records/${entityType}/${entityId}/notes/${noteId}`, { body })).data,
    onSuccess: () => {
      setEditingNoteId(null);
      setEditingNoteBody('');
      invalidateMeta();
      Swal.fire({ icon: 'success', title: 'Note Updated', timer: 1100, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Update Failed', text: err.response?.data?.message || err.message }),
  });

  const deleteNote = useMutation({
    mutationFn: async (noteId) => (await api.delete(`/crm/records/${entityType}/${entityId}/notes/${noteId}`)).data,
    onSuccess: () => {
      if (editingNoteId) setEditingNoteId(null);
      invalidateMeta();
      Swal.fire({ icon: 'success', title: 'Note Deleted', timer: 1100, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Delete Failed', text: err.response?.data?.message || err.message }),
  });

  const uploadFile = useMutation({
    mutationFn: async (file) => {
      const fd = new FormData();
      fd.append('module', entityType);
      if (title) fd.append('recordNo', title);
      fd.append('file', file);
      if (revision) fd.append('revision', revision);
      return (await api.post(`/crm/records/${entityType}/${entityId}/attachments`, fd)).data;
    },
    onSuccess: () => {
      setRevision('');
      invalidateMeta();
      Swal.fire({ icon: 'success', title: 'File Uploaded', timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Upload Failed', text: err.response?.data?.message || err.message }),
  });

  const updateAttachment = useMutation({
    mutationFn: async ({ attachmentId, form }) => {
      const fd = new FormData();
      fd.append('module', entityType);
      if (title) fd.append('recordNo', title);
      fd.append('fileName', form.fileName.trim());
      fd.append('revision', form.revision.trim());
      if (form.file) fd.append('file', form.file);
      return (await api.put(`/crm/records/${entityType}/${entityId}/attachments/${attachmentId}`, fd)).data;
    },
    onSuccess: (res) => {
      setEditingAttId(null);
      setEditingAttForm({ fileName: '', revision: '', file: null });
      invalidateMeta();
      const freedLabel = res?.freedBytes ? ` · old file freed (${formatBytesCompact(res.freedBytes)})` : '';
      Swal.fire({
        icon: 'success',
        title: `Attachment Updated${freedLabel}`,
        timer: 1800,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Update Failed', text: err.response?.data?.message || err.message }),
  });

  const deleteAttachment = useMutation({
    mutationFn: async (attachmentId) => (await api.delete(`/crm/records/${entityType}/${entityId}/attachments/${attachmentId}`)).data,
    onSuccess: (res) => {
      if (editingAttId) setEditingAttId(null);
      invalidateMeta();
      const freedLabel = res?.storageDeleted && res?.freedBytes
        ? `Freed ${formatBytesCompact(res.freedBytes)} from storage`
        : 'Removed permanently';
      Swal.fire({
        icon: 'success',
        title: freedLabel,
        timer: 1800,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Delete Failed', text: err.response?.data?.message || err.message }),
  });

  const confirmDeleteNote = async (n) => {
    const ok = await Swal.fire({
      icon: 'warning',
      title: 'Delete this note?',
      text: String(n.body || '').slice(0, 100),
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Delete',
    });
    if (ok.isConfirmed) deleteNote.mutate(n.id);
  };

  const confirmDeleteAttachment = async (att) => {
    const sizeText = formatBytesCompact(att.size_bytes);
    const ok = await Swal.fire({
      icon: 'warning',
      title: 'Delete attachment permanently?',
      text: `This removes "${att.file_name}"${sizeText ? ` (${sizeText})` : ''} from both the record and server storage space.`,
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Delete Permanently',
    });
    if (ok.isConfirmed) deleteAttachment.mutate(att.id);
  };

  const startEditAtt = (att) => {
    setEditingAttId(att.id);
    setEditingAttForm({
      fileName: att.file_name || '',
      revision: att.revision || '',
      file: null,
    });
  };

  return (
    <CrmModal title={`Notes & Attachments — ${title}`} subtitle={`${entityType} record collaboration`} onClose={onClose} maxWidth="max-w-2xl">
      <div className="space-y-5">
        {/* Notes */}
        <div className="space-y-2">
          <h4 className="font-extrabold uppercase text-[10.5px] tracking-wider text-slate-500">Notes</h4>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && noteBody.trim() && addNote.mutate()}
              placeholder="Write a note..."
              className="flex-1 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs focus:outline-none focus:border-blue-500"
            />
            <button
              type="button"
              disabled={!noteBody.trim() || addNote.isPending}
              onClick={() => addNote.mutate()}
              className="h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Send className="h-3.5 w-3.5" /> Add
            </button>
          </div>
          <div className="space-y-2 max-h-52 overflow-y-auto pr-0.5">
            {isLoading ? (
              <p className="text-slate-400">Loading...</p>
            ) : (data?.notes || []).length === 0 ? (
              <p className="text-slate-400">No notes yet.</p>
            ) : (
              data.notes.map((n) => {
                const isEditing = editingNoteId === n.id;
                return (
                  <div key={n.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-2.5 space-y-1.5">
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editingNoteBody}
                          onChange={(e) => setEditingNoteBody(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && editingNoteBody.trim()) {
                              updateNote.mutate({ noteId: n.id, body: editingNoteBody });
                            } else if (e.key === 'Escape') {
                              setEditingNoteId(null);
                            }
                          }}
                          autoFocus
                          className="w-full h-8 px-2.5 rounded-lg border border-blue-400 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={!editingNoteBody.trim() || updateNote.isPending}
                            onClick={() => updateNote.mutate({ noteId: n.id, body: editingNoteBody })}
                            className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                          >
                            <Check className="h-3 w-3" /> Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">{n.body}</p>
                          <p className="text-[10px] text-slate-400 mt-1">{n.created_by_name || 'User'} · {formatDateTimeShort(n.created_at)}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => { setEditingNoteId(n.id); setEditingNoteBody(n.body || ''); }}
                            title="Edit note"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={deleteNote.isPending}
                            onClick={() => confirmDeleteNote(n)}
                            title="Delete note"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Attachments */}
        <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <h4 className="font-extrabold uppercase text-[10.5px] tracking-wider text-slate-500 flex items-center gap-1.5">
            <Paperclip className="h-3.5 w-3.5" /> Attachments & Drawings (PDF / DWG / STEP / Images)
          </h4>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={revision}
              onChange={(e) => setRevision(e.target.value)}
              placeholder="Rev (optional, e.g. B)"
              className="w-full sm:w-40 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs focus:outline-none focus:border-blue-500"
            />
            <label className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold cursor-pointer hover:bg-indigo-100">
              <Upload className="h-3.5 w-3.5" />
              {uploadFile.isPending ? 'Uploading...' : 'Upload File'}
              <input
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadFile.mutate(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
            {(data?.attachments || []).length === 0 ? (
              <p className="text-slate-400">No files attached yet.</p>
            ) : (
              data.attachments.map((att) => {
                const isEditing = editingAttId === att.id;
                const sizeText = formatBytesCompact(att.size_bytes);
                return (
                  <div
                    key={att.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2.5 bg-white dark:bg-slate-950/60"
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={editingAttForm.fileName}
                            onChange={(e) => setEditingAttForm((p) => ({ ...p, fileName: e.target.value }))}
                            placeholder="File name"
                            className="sm:col-span-2 h-8 px-2.5 rounded-lg border border-blue-400 bg-white dark:bg-slate-900 text-xs focus:outline-none"
                          />
                          <input
                            type="text"
                            value={editingAttForm.revision}
                            onChange={(e) => setEditingAttForm((p) => ({ ...p, revision: e.target.value }))}
                            placeholder="Rev (optional)"
                            className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus:outline-none focus:border-blue-500"
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold cursor-pointer hover:bg-indigo-100 max-w-full">
                            <Upload className="h-3 w-3 shrink-0" />
                            <span className="truncate">
                              {editingAttForm.file ? editingAttForm.file.name : 'Replace file (deletes old from storage)'}
                            </span>
                            <input
                              type="file"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) setEditingAttForm((p) => ({ ...p, file: f, fileName: f.name }));
                                e.target.value = '';
                              }}
                            />
                          </label>
                          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                            <button
                              type="button"
                              onClick={() => { setEditingAttId(null); setEditingAttForm({ fileName: '', revision: '', file: null }); }}
                              className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={!editingAttForm.fileName.trim() || updateAttachment.isPending}
                              onClick={() => updateAttachment.mutate({ attachmentId: att.id, form: editingAttForm })}
                              className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                            >
                              <Check className="h-3 w-3" /> {updateAttachment.isPending ? 'Saving...' : 'Save'}
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <a
                          href={resolveMediaUrl(att.file_url)}
                          target="_blank"
                          rel="noreferrer"
                          className="min-w-0 flex-1 hover:text-blue-600 transition-colors"
                          title={`Open ${att.file_name}`}
                        >
                          <p className="font-bold text-slate-800 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 truncate">
                            {att.file_name} {att.revision ? <span className="text-indigo-600 dark:text-indigo-400">(Rev {att.revision})</span> : null}
                          </p>
                          <p className="text-[10px] text-slate-400 truncate">
                            {att.created_by_name || 'User'} · {formatDateTimeShort(att.created_at)}
                            {sizeText ? ` · ${sizeText}` : ''}
                          </p>
                        </a>
                        <div className="flex items-center gap-1 shrink-0">
                          <a
                            href={resolveMediaUrl(att.file_url)}
                            target="_blank"
                            rel="noreferrer"
                            title="Open file"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-colors"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => startEditAtt(att)}
                            title="Edit or replace file"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={deleteAttachment.isPending}
                            onClick={() => confirmDeleteAttachment(att)}
                            title="Delete permanently from storage"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </CrmModal>
  );
}
