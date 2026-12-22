import { useEffect } from 'react';
import {
  CheckCircle2, Clock, Edit3, Trash2, X, Loader2,
  AlertTriangle, RefreshCw, Plus, FileSpreadsheet
} from 'lucide-react';
import {
  IMS_STATUS_OPTION_ITEMS,
  formatINRBank,
  validateGstinClient
} from './bankStatementHelpers';
import SearchableSelect from '@/components/ui/SearchableSelect';

/**
 * GSTR-2B Portal Register view (Mobile Cards + Desktop Table),
 * plus Right Sidebar Drawer for Add Single / Edit GSTR-2B, and Delete Confirmation Modal.
 */
export function Gstr2bTableContent({
  loading,
  rows = [],
  summary = { count: 0, matchedCount: 0, unmatchedCount: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, invoiceValue: 0 },
  matchFilter = 'ALL',
  onMatchFilterChange,
  canReview = false,
  reconciling = false,
  onOpenAdd,
  onOpenEdit,
  onOpenDelete,
  onReconcileAll,
  onDownloadTemplate,
}) {
  const renderMatchBadge = (row) => {
    if (row.matched_in_erp && row.matched_in_bank) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border border-[#087A55]/25 dark:border-emerald-500/30">
          <CheckCircle2 className="w-3 h-3" /> Matched (Bank + ERP)
        </span>
      );
    }
    if (row.matched_in_erp) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-[#3646C9] dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
          <CheckCircle2 className="w-3 h-3" /> Matched in ERP
        </span>
      );
    }
    if (row.matched_in_bank) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-cyan-50 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800">
          <CheckCircle2 className="w-3 h-3" /> Matched in Bank Review
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#FEF4E6] dark:bg-amber-500/15 text-[#8A5300] dark:text-amber-300 border border-[#8A5300]/25 dark:border-amber-500/30">
        <Clock className="w-3 h-3" /> Missing in ERP Books
      </span>
    );
  };

  return (
    <>
      {/* GSTR-2B Controls & Quick Summary Strip */}
      <div className="px-3 sm:px-3.5 py-2 border-b border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'ALL', label: `All (${summary.count || 0})` },
            { id: 'MATCHED', label: `Matched (${summary.matchedCount || 0})` },
            { id: 'UNMATCHED', label: `Missing in Books (${summary.unmatchedCount || 0})` },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onMatchFilterChange(f.id)}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                matchFilter === f.id
                  ? 'bg-[#3646C9] text-white border-[#3646C9]'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-[#CBD5E1] dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onDownloadTemplate}
            className="h-7 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-[#14213D] dark:text-slate-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Template</span>
          </button>

          {canReview && (
            <>
              <button
                type="button"
                disabled={reconciling || summary.count === 0}
                onClick={onReconcileAll}
                className="h-7 px-2.5 rounded-lg border border-indigo-200 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 disabled:opacity-50 text-[11px] font-bold text-[#3646C9] dark:text-indigo-300 inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
                <span>{reconciling ? 'Cross-Matching...' : 'Auto Cross-Match'}</span>
              </button>

              <button
                type="button"
                onClick={onOpenAdd}
                className="h-7 px-2.5 rounded-lg bg-[#087A55] hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shadow-2xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Add GSTR-2B</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mobile Cards (< lg) */}
      <div className="lg:hidden divide-y divide-[#E3E8F0] dark:divide-slate-800 max-h-[60vh] overflow-y-auto">
        {loading ? (
          <div className="py-8 text-center text-xs text-slate-400">Loading GSTR-2B records...</div>
        ) : rows.length === 0 ? (
          <div className="py-8 px-4 text-center text-xs text-slate-400">
            No GSTR-2B records found. Use &ldquo;+ Add GSTR-2B&rdquo; or &ldquo;Import GSTR-2B&rdquo; to load portal invoices.
          </div>
        ) : (
          rows.map((r, idx) => (
            <div
              key={r.id}
              className={`p-3 space-y-2 ${idx % 2 === 0 ? 'bg-white dark:bg-slate-900' : 'bg-[#F3F6FB]/70 dark:bg-slate-800/35'}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono font-black text-xs text-[#14213D] dark:text-slate-100">{r.invoice_no}</div>
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                    {r.supplier_name || <span className="italic text-amber-600 dark:text-amber-400">Supplier Name Empty</span>}
                  </div>
                  <div className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                    GSTIN: {r.supplier_gstin} • {r.invoice_date_display}
                  </div>
                </div>
                {renderMatchBadge(r)}
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F4F6FA] dark:bg-slate-800/70 p-2 text-[11px] font-mono tabular-nums">
                <div>
                  <span className="block text-[9px] font-sans uppercase text-slate-400">Taxable</span>
                  <strong>{formatINRBank(r.taxable_amount)}</strong>
                </div>
                <div>
                  <span className="block text-[9px] font-sans uppercase text-slate-400">Total GST</span>
                  <strong className="text-[#087A55] dark:text-emerald-400">{formatINRBank(r.total_tax)}</strong>
                </div>
                <div className="text-right">
                  <span className="block text-[9px] font-sans uppercase text-slate-400">Inv Total</span>
                  <strong>{formatINRBank(r.invoice_value)}</strong>
                </div>
              </div>

              {canReview && (
                <div className="flex items-center justify-end gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onOpenEdit(r)}
                    className="h-7 px-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 text-[#3646C9] dark:text-indigo-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDelete(r)}
                    className="h-7 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" /> Delete
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Desktop Table (>= lg) */}
      <div className="hidden lg:block overflow-x-auto max-h-[60vh]">
        <table className="w-full text-left border-collapse min-w-[1100px] [&_th]:border-r [&_th]:border-[#CBD5E1] dark:border-slate-700 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-[#E2E8F0] dark:border-slate-800 [&_td:last-child]:border-r-0">
          <thead className="sticky top-0 z-10 bg-[#EEF2F8] dark:bg-slate-800/95 border-b-2 border-[#CBD5E1] dark:border-slate-700 text-[10.5px] font-bold uppercase text-[#14213D] dark:text-slate-100">
            <tr>
              <th className="py-2 px-2.5">Invoice No</th>
              <th className="py-2 px-2.5">Date</th>
              <th className="py-2 px-2.5">Supplier GSTIN</th>
              <th className="py-2 px-2.5">Supplier Name</th>
              <th className="py-2 px-2.5">Period / FY</th>
              <th className="py-2 px-2.5 text-right">Taxable</th>
              <th className="py-2 px-2.5 text-right">CGST</th>
              <th className="py-2 px-2.5 text-right">SGST</th>
              <th className="py-2 px-2.5 text-right">IGST</th>
              <th className="py-2 px-2.5 text-right">Inv Value</th>
              <th className="py-2 px-2.5 text-center">ITC / IMS</th>
              <th className="py-2 px-2.5 text-center">Cross-Match Status</th>
              <th className="py-2 px-2.5 text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs text-[#14213D] dark:text-slate-100">
            {loading ? (
              <tr><td colSpan={13} className="py-8 text-center text-slate-400">Loading GSTR-2B records...</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={13} className="py-8 text-center text-slate-400">No GSTR-2B entries found. Import an Excel/CSV/JSON file or click &ldquo;+ Add GSTR-2B&rdquo;.</td></tr>
            ) : (
              rows.map((r, idx) => (
                <tr
                  key={r.id}
                  className={`transition-colors hover:bg-[#E8EEFA]/75 dark:hover:bg-slate-800/90 ${
                    idx % 2 === 0 ? 'bg-white dark:bg-slate-900' : 'bg-[#F3F6FB] dark:bg-slate-800/45'
                  }`}
                >
                  <td className="py-1.5 px-2.5 font-mono font-bold whitespace-nowrap">{r.invoice_no}</td>
                  <td className="py-1.5 px-2.5 font-mono whitespace-nowrap text-[11.5px]">{r.invoice_date_display}</td>
                  <td className="py-1.5 px-2.5 font-mono text-[11px] whitespace-nowrap">{r.supplier_gstin}</td>
                  <td className="py-1.5 px-2.5 font-semibold max-w-[200px] truncate" title={r.supplier_name}>
                    {r.supplier_name || <span className="italic text-amber-600 dark:text-amber-400 font-normal">Needs update</span>}
                  </td>
                  <td className="py-1.5 px-2.5 whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400">
                    {[r.return_period, r.fin_year].filter(Boolean).join(' • ') || '—'}
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{formatINRBank(r.taxable_amount)}</td>
                  <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{formatINRBank(r.cgst_amount)}</td>
                  <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{formatINRBank(r.sgst_amount)}</td>
                  <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{formatINRBank(r.igst_amount)}</td>
                  <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-bold">{formatINRBank(r.invoice_value)}</td>
                  <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                    <div className="text-[10.5px] font-bold">ITC: {r.itc_availability}</div>
                    <div className="text-[10px] text-slate-400">IMS: {r.ims_status}</div>
                  </td>
                  <td className="py-1.5 px-2.5 text-center whitespace-nowrap">{renderMatchBadge(r)}</td>
                  <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                    {canReview ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenEdit(r)}
                          title="Edit GSTR-2B entry in right sidebar"
                          className="p-1.5 rounded-md bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900 text-[#3646C9] dark:text-indigo-300 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenDelete(r)}
                          title="Delete GSTR-2B entry"
                          className="p-1.5 rounded-md bg-[#FDECEC] hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-[#B4232F] dark:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] text-slate-400">Read-only</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="bg-[#EEF2F8] dark:bg-slate-800 border-t-2 border-[#CBD5E1] dark:border-slate-700 font-black text-xs">
              <tr>
                <td className="py-2 px-2.5" colSpan={5}>Total GSTR-2B Summary ({summary.count} records)</td>
                <td className="py-2 px-2.5 text-right font-mono tabular-nums">{formatINRBank(summary.taxable)}</td>
                <td className="py-2 px-2.5 text-right font-mono tabular-nums">{formatINRBank(summary.cgst)}</td>
                <td className="py-2 px-2.5 text-right font-mono tabular-nums">{formatINRBank(summary.sgst)}</td>
                <td className="py-2 px-2.5 text-right font-mono tabular-nums">{formatINRBank(summary.igst)}</td>
                <td className="py-2 px-2.5 text-right font-mono tabular-nums text-[#087A55] dark:text-emerald-400">{formatINRBank(summary.invoiceValue)}</td>
                <td className="py-2 px-2.5" colSpan={3} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </>
  );
}

/**
 * Right Sidebar Drawer for Adding Single GSTR-2B Record OR Editing an Existing Record.
 * Styled to mirror BankStatementTransactionsTab right sidebar UX cleanly.
 */
export function Gstr2bRightSidebar({
  sidebarMode,
  editingRow,
  setEditingRow,
  saving = false,
  error = '',
  onClose,
  onSave,
}) {
  useEffect(() => {
    if (!sidebarMode) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sidebarMode, saving, onClose]);

  if (!sidebarMode || !editingRow) return null;

  const cleanGstin = String(editingRow.supplierGstin || '').trim().toUpperCase();
  const formatValid = !cleanGstin || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin);
  const gstinCheck = validateGstinClient(cleanGstin);
  const autoTaxTotal = (
    Number(editingRow.taxableAmount || 0)
    + Number(editingRow.cgstAmount || 0)
    + Number(editingRow.sgstAmount || 0)
    + Number(editingRow.igstAmount || 0)
  ).toFixed(2);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex justify-end"
      onClick={() => !saving && onClose()}
    >
      <aside
        aria-label={sidebarMode === 'add' ? 'Add Single GSTR-2B Sidebar' : 'Edit GSTR-2B Sidebar'}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[460px] h-full bg-white dark:bg-slate-900 border-l border-[#CBD5E1] dark:border-slate-700 shadow-2xl flex flex-col"
      >
        <form onSubmit={(e) => onSave(e, false)} className="flex flex-col h-full">
          {/* Drawer Header */}
          <div className="bg-[#111A36] dark:bg-slate-950 text-white px-4 py-3 flex items-center justify-between gap-2 border-b border-slate-800 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black tracking-tight truncate">
                  {sidebarMode === 'add' ? 'Add Single GSTR-2B Record' : 'Edit GSTR-2B Record'}
                </h3>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  sidebarMode === 'add'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                    : 'bg-indigo-500/20 text-indigo-300 border-indigo-400/30'
                }`}>
                  {sidebarMode === 'add' ? 'Manual Entry' : 'Update Row'}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 truncate mt-0.5">
                {sidebarMode === 'add'
                  ? 'Add a GSTR-2B portal invoice directly for cross-matching'
                  : `${editingRow.invoiceNo || ''} • ${editingRow.supplierGstin || ''}`}
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
              title="Close right sidebar (Esc)"
              aria-label="Close right sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
            {error && (
              <div className="p-2.5 rounded-xl bg-[#FDECEC] dark:bg-rose-500/15 border border-[#B4232F]/30 dark:border-rose-500/30 text-[#B4232F] dark:text-rose-400 text-xs font-semibold flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Supplier GSTIN *</label>
              <input
                type="text"
                required
                maxLength={15}
                value={editingRow.supplierGstin}
                onChange={(e) => setEditingRow({ ...editingRow, supplierGstin: e.target.value.toUpperCase() })}
                placeholder="e.g. 33AAACC1206D1ZB"
                className={`w-full h-9 px-2.5 rounded-xl border font-mono uppercase dark:bg-slate-950 dark:text-slate-100 ${
                  cleanGstin && !formatValid ? 'border-[#B4232F]' : 'border-[#E3E8F0] dark:border-slate-800'
                }`}
              />
              {cleanGstin && !formatValid && (
                <div className="text-[10.5px] text-[#B4232F] dark:text-rose-400 mt-0.5 font-semibold">
                  Expected 15-character GSTIN format (e.g. 33AAJCK2896G1ZA)
                </div>
              )}
              {cleanGstin && formatValid && !gstinCheck.valid && (
                <div className="text-[10.5px] text-[#8A5300] dark:text-amber-300 mt-0.5 font-semibold">
                  Format OK • Notice: {gstinCheck.error}
                </div>
              )}
              {cleanGstin && gstinCheck.valid && !gstinCheck.isBlank && (
                <div className="text-[10.5px] text-[#087A55] dark:text-emerald-400 mt-0.5 font-semibold">
                  ✓ Valid GSTIN (State Code: {gstinCheck.stateCode})
                </div>
              )}
            </div>

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Supplier / Trade Name</label>
              <input
                type="text"
                value={editingRow.supplierName}
                onChange={(e) => setEditingRow({ ...editingRow, supplierName: e.target.value })}
                placeholder="e.g. ACME INGREDIENTS PVT LTD"
                className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-white dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Invoice No *</label>
                <input
                  type="text"
                  required
                  value={editingRow.invoiceNo}
                  onChange={(e) => setEditingRow({ ...editingRow, invoiceNo: e.target.value })}
                  placeholder="e.g. INV-2026-001"
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 font-mono dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Invoice Date</label>
                <input
                  type="date"
                  value={editingRow.invoiceDate}
                  onChange={(e) => setEditingRow({ ...editingRow, invoiceDate: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 font-mono dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Taxable Value (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editingRow.taxableAmount}
                  onChange={(e) => setEditingRow({ ...editingRow, taxableAmount: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 text-right font-mono tabular-nums dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Invoice Total (₹) <span className="font-normal text-slate-400">({autoTaxTotal})</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editingRow.invoiceValue}
                  onChange={(e) => setEditingRow({ ...editingRow, invoiceValue: e.target.value })}
                  placeholder={autoTaxTotal}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 text-right font-mono tabular-nums font-bold dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">CGST (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editingRow.cgstAmount}
                  onChange={(e) => setEditingRow({ ...editingRow, cgstAmount: e.target.value, igstAmount: '0' })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 text-right font-mono tabular-nums dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">SGST (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editingRow.sgstAmount}
                  onChange={(e) => setEditingRow({ ...editingRow, sgstAmount: e.target.value, igstAmount: '0' })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 text-right font-mono tabular-nums dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">IGST (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editingRow.igstAmount}
                  onChange={(e) => setEditingRow({ ...editingRow, igstAmount: e.target.value, cgstAmount: '0', sgstAmount: '0' })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 text-right font-mono tabular-nums dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Return Period</label>
                <input
                  type="text"
                  value={editingRow.returnPeriod}
                  onChange={(e) => setEditingRow({ ...editingRow, returnPeriod: e.target.value })}
                  placeholder="e.g. Nov-2026"
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-white dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Financial Year</label>
                <input
                  type="text"
                  value={editingRow.finYear}
                  onChange={(e) => setEditingRow({ ...editingRow, finYear: e.target.value })}
                  placeholder="e.g. 26-27 (auto from date)"
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 font-mono bg-white dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">ITC Availability</label>
                <SearchableSelect
                  value={editingRow.itcAvailability}
                  onChange={(e) => setEditingRow({ ...editingRow, itcAvailability: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-white dark:bg-slate-950 dark:text-slate-100 font-bold"
                >
                  <option value="Yes">Yes (Eligible)</option>
                  <option value="No">No (Ineligible)</option>
                </SearchableSelect>
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">IMS Status</label>
                <SearchableSelect
                  value={editingRow.imsStatus}
                  onChange={(e) => setEditingRow({ ...editingRow, imsStatus: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-white dark:bg-slate-950 dark:text-slate-100 font-bold"
                >
                  {IMS_STATUS_OPTION_ITEMS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </SearchableSelect>
              </div>
            </div>
          </div>

          {/* Sticky Drawer Footer */}
          <div className="px-4 py-3 border-t border-[#E3E8F0] dark:border-slate-800 bg-[#F4F6FA] dark:bg-slate-950 flex flex-wrap items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-[#14213D] dark:text-slate-100 cursor-pointer"
            >
              Close
            </button>
            {sidebarMode === 'add' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => onSave(null, true)}
                className="px-3.5 py-2 rounded-xl border border-[#087A55]/40 bg-[#E6F5EF] dark:bg-emerald-500/15 hover:bg-emerald-100 text-[#087A55] dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save &amp; Add Next</span>
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-[#3646C9] hover:bg-[#2b39ab] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{sidebarMode === 'add' ? 'Save GSTR-2B' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}

/**
 * Confirmation Modal for Deleting a GSTR-2B Entry.
 */
export function Gstr2bDeleteModal({ deletingRow, deleting = false, onCancel, onConfirm }) {
  if (!deletingRow) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4"
      onClick={() => !deleting && onCancel()}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#E3E8F0] dark:border-slate-800 w-full max-w-md p-4 space-y-3 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-sm font-black text-[#14213D] dark:text-slate-100">Delete this GSTR-2B entry?</h3>
        <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
          <div>
            <strong>Invoice:</strong> <span className="font-mono">{deletingRow.invoice_no}</span> • GSTIN: <span className="font-mono">{deletingRow.supplier_gstin}</span>
          </div>
          {deletingRow.supplier_name && <div><strong>Supplier:</strong> {deletingRow.supplier_name}</div>}
          <div><strong>Invoice Total:</strong> {formatINRBank(deletingRow.invoice_value)}</div>
        </div>
        <p className="text-xs text-[#8A5300] dark:text-amber-300 font-semibold">
          This removes the portal invoice from GSTR-2B cross-matching and logs the deletion in the audit log.
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            className="px-3.5 py-1.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 text-xs font-bold text-[#14213D] dark:text-slate-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={onConfirm}
            className="px-3.5 py-1.5 rounded-xl bg-[#B4232F] hover:bg-rose-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Delete GSTR-2B</span>
          </button>
        </div>
      </div>
    </div>
  );
}
