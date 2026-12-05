import {
  X,
  Calendar,
  FileSpreadsheet,
  FileText,
  Download,
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  Eye,
  ExternalLink,
  Layers
} from 'lucide-react';
import { formatQty } from '../utils/productInOutUtils';

export function ProductDateCellModal({ cellContext, onClose, onNavigateSales, onOpenQuery }) {
  if (!cellContext) return null;
  const { product, dateStr, cell } = cellContext;
  const txs = cell?.transactions || [];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-slate-50 via-white to-indigo-50/40 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/30 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200 font-mono font-bold text-[10px]">
                <Calendar className="w-3 h-3" />
                {dateStr}
              </span>
              <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                {product.code}
              </span>
              <h3 className="font-black text-slate-900 dark:text-white text-sm truncate">
                {product.name}
              </h3>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {txs.length} movement{txs.length === 1 ? '' : 's'} on {dateStr} •{' '}
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">+{formatQty(cell.inQty)} IN</span>{' • '}
              <span className="text-rose-600 dark:text-rose-400 font-semibold">-{formatQty(cell.outQty)} OUT (Invoice)</span>{' • '}
              <span className="text-yellow-700 dark:text-yellow-300 font-semibold">🟡 {formatQty(cell.waitingQty)} Waiting (QT/SO)</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
          {txs.length === 0 ? (
            <div className="py-10 text-center text-slate-400">No transactions on this date.</div>
          ) : (
            txs.map((tx) => {
              const isIn = tx.flow === 'IN';
              const isOut = tx.flow === 'OUT';
              const isWait = tx.flow === 'WAITING_LIST';
              return (
                <div
                  key={tx.id}
                  className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                    isIn
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/70'
                      : isOut
                      ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/70'
                      : 'bg-yellow-50/70 dark:bg-yellow-950/25 border-yellow-300 dark:border-yellow-700/70'
                  }`}
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase ${
                          isIn
                            ? 'bg-emerald-600 text-white'
                            : isOut
                            ? 'bg-rose-600 text-white'
                            : 'bg-yellow-400 text-yellow-950'
                        }`}
                      >
                        {isIn ? <ArrowDownLeft className="w-3 h-3" /> : isOut ? <ArrowUpRight className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                        {isIn ? 'INWARD' : isOut ? 'OUT (INVOICE)' : 'WAITING LIST'}
                      </span>
                      <span className="font-mono font-black text-slate-900 dark:text-white">
                        #{tx.docNo || tx.referenceNo}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-semibold">
                        {tx.typeLabel}
                      </span>
                      {tx.orderStatus && (
                        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                          • {tx.orderStatus}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center flex-wrap gap-2">
                      <span>Party / Source: <strong className="text-slate-900 dark:text-white">{tx.partyName}</strong></span>
                      {tx.batchNo && tx.batchNo !== '—' && (
                        <span className="font-mono text-indigo-600 dark:text-indigo-400">Batch: {tx.batchNo}</span>
                      )}
                    </div>
                    {tx.notes && <p className="text-[10.5px] text-slate-500 dark:text-slate-400">{tx.notes}</p>}
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0">
                    <div
                      className={`font-mono font-black text-sm ${
                        isIn ? 'text-emerald-700 dark:text-emerald-400' : isOut ? 'text-rose-700 dark:text-rose-400' : 'text-yellow-900 dark:text-yellow-200'
                      }`}
                    >
                      {isIn ? '+' : isOut ? '-' : '⏳ '}
                      {formatQty(tx.quantity)} {tx.uom || product.uom}
                    </div>
                    <div className="text-[10.5px] font-mono text-slate-600 dark:text-slate-400">
                      ₹{Number(tx.amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                    </div>
                    {(isOut || isWait) && tx.docNo && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateSales(tx.orderId, tx.docNo);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 text-[10px] font-bold cursor-pointer"
                      >
                        <span>Open {tx.stageBadge}</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenQuery(product.id);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Open Full Product Query</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProductExportModal({
  isOpen,
  onClose,
  onExportMatrixExcel,
  onExportStreamExcel,
  onExportPdf,
  productCount,
  txCount,
  dateCount,
  periodLabel
}) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-md w-full overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-600 to-teal-700 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Download className="w-5 h-5" />
            <div>
              <h3 className="font-black text-sm">Export Product IN-OUT Report</h3>
              <p className="text-[11px] text-emerald-100">Period: {periodLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-2.5">
          <button
            type="button"
            onClick={onExportMatrixExcel}
            className="w-full p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/25 hover:border-emerald-400 flex items-center gap-3 text-left cursor-pointer transition-all"
          >
            <div className="p-2 rounded-lg bg-emerald-600 text-white shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-bold text-slate-900 dark:text-white">Date-Wise Movement Matrix (Excel)</div>
              <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                {productCount} products × {dateCount} dates with Green IN, Red Invoice OUT &amp; Yellow Waiting List
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onExportStreamExcel}
            className="w-full p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/25 hover:border-indigo-400 flex items-center gap-3 text-left cursor-pointer transition-all"
          >
            <div className="p-2 rounded-lg bg-indigo-600 text-white shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-bold text-slate-900 dark:text-white">Detailed Transaction Stream (Excel)</div>
              <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                {txCount} itemized ledger rows across Production IN, Invoices &amp; Pending QT/SO
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onExportPdf}
            className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 hover:border-slate-400 flex items-center gap-3 text-left cursor-pointer transition-all"
          >
            <div className="p-2 rounded-lg bg-slate-800 dark:bg-slate-700 text-white shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-bold text-slate-900 dark:text-white">Executive Summary Report (Landscape PDF)</div>
              <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                Print-ready A4 landscape audit sheet with Waiting List &amp; Invoice OUT totals
              </div>
            </div>
          </button>
        </div>

        <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
