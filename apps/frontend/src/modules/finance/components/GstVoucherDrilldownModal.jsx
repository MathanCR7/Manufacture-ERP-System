import { useEffect } from 'react';
import {
  X, ExternalLink, Printer, ShieldCheck, CheckCircle2,
  Building2, FileText, Layers, CreditCard, ArrowRightLeft
} from 'lucide-react';
import { formatINR, renderPaymentStatusChip } from '@/utils/financeFormatters';
import { formatTallyDate, getRateBadgeTone } from '../utils/gstRateLedgerUtils';

/**
 * TallyPrime-Style Voucher Zoom & Double-Entry Accounting Proof Modal.
 * Renders header, party tax territory, multi-rate breakdown, line items, Dr=Cr journal lines & settlements.
 */
export default function GstVoucherDrilldownModal({
  isOpen,
  loading,
  error,
  detail,
  onClose,
  onOpenOriginal,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const drTotal = (detail?.accountingVoucher || []).reduce((sum, l) => sum + Number(l.debit || 0), 0);
  const crTotal = (detail?.accountingVoucher || []).reduce((sum, l) => sum + Number(l.credit || 0), 0);
  const isBalanced = Math.abs(drTotal - crTotal) < 0.05;

  const handlePrintVoucher = () => {
    if (!detail) return;
    const w = window.open('', '_blank', 'width=960,height=720');
    if (!w) {
      window.print();
      return;
    }
    const escHtml = (val) => String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const itemRowsHtml = (detail.lineItems || []).map((it, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>${escHtml(it.itemName)}</td>
        <td>${escHtml(it.hsnSac || '-')}</td>
        <td style="text-align:right">${Number(it.quantity || 0)} ${escHtml(it.uom || '')}</td>
        <td style="text-align:right">${formatINR(it.taxableAmount)}</td>
        <td>${escHtml(it.rateLabel)}</td>
        <td style="text-align:right">${formatINR(it.cgstAmount)}</td>
        <td style="text-align:right">${formatINR(it.sgstAmount)}</td>
        <td style="text-align:right">${formatINR(it.igstAmount)}</td>
        <td style="text-align:right"><strong>${formatINR(it.lineTotal)}</strong></td>
      </tr>
    `).join('');

    const journalRowsHtml = (detail.accountingVoucher || []).map((j) => `
      <tr>
        <td>${escHtml(j.ledger)}</td>
        <td style="text-align:right">${j.debit > 0 ? formatINR(j.debit) : '—'}</td>
        <td style="text-align:right">${j.credit > 0 ? formatINR(j.credit) : '—'}</td>
      </tr>
    `).join('');

    w.document.write(`
      <!doctype html>
      <html>
      <head>
        <title>Voucher ${escHtml(detail.voucherNo)}</title>
        <style>
          body { font-family: Arial, sans-serif; color: #0f172a; padding: 24px; font-size: 12px; }
          h2 { margin: 0 0 4px; color: #111a36; }
          .meta { color: #475569; margin-bottom: 16px; }
          .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
          .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; }
          table { width: 100%; border-collapse: collapse; margin-top: 8px; margin-bottom: 16px; }
          th, td { border: 1px solid #cbd5e1; padding: 6px 8px; }
          th { background: #f1f5f9; text-align: left; font-size: 11px; }
          .tot { background: #e2e8f0; font-weight: bold; }
        </style>
      </head>
      <body>
        <h2>${escHtml(detail.voucherType)} — ${escHtml(detail.voucherNo)}</h2>
        <div class="meta">Date: ${escHtml(formatTallyDate(detail.date))} &nbsp;|&nbsp; FY: ${escHtml(detail.finYear)} &nbsp;|&nbsp; Invoice Ref: ${escHtml(detail.invoiceNo || '-')} &nbsp;|&nbsp; Territory: ${escHtml(detail.taxTerritory)}</div>
        <div class="grid">
          <div class="box">
            <strong>Party Details</strong><br/>
            ${escHtml(detail.party?.name)}<br/>
            GSTIN: ${escHtml(detail.party?.gstin || '-')}<br/>
            Place of Supply: ${escHtml(detail.party?.placeOfSupply || '-')}<br/>
            Address: ${escHtml(detail.party?.address || '-')}
          </div>
          <div class="box">
            <strong>Tax &amp; Invoice Totals</strong><br/>
            Taxable Value: ${formatINR(detail.taxableAmount)}<br/>
            CGST: ${formatINR(detail.cgstAmount)} &nbsp;|&nbsp; SGST: ${formatINR(detail.sgstAmount)} &nbsp;|&nbsp; IGST: ${formatINR(detail.igstAmount)}<br/>
            Total GST: ${formatINR(detail.totalGst)}<br/>
            <strong>Grand Total: ${formatINR(detail.grandTotal)}</strong>
          </div>
        </div>
        <strong>Item &amp; Tax Classification Details</strong>
        <table>
          <thead><tr><th>#</th><th>Item / Service</th><th>HSN/SAC</th><th>Qty</th><th>Taxable</th><th>Rate</th><th>CGST</th><th>SGST</th><th>IGST</th><th>Total</th></tr></thead>
          <tbody>${itemRowsHtml}</tbody>
        </table>
        <strong>Tally Accounting Voucher (Double-Entry Proof)</strong>
        <table>
          <thead><tr><th>Particulars (Ledger Account)</th><th style="text-align:right">Debit</th><th style="text-align:right">Credit</th></tr></thead>
          <tbody>
            ${journalRowsHtml}
            <tr class="tot"><td>Total</td><td style="text-align:right">${formatINR(drTotal)}</td><td style="text-align:right">${formatINR(crTotal)}</td></tr>
          </tbody>
        </table>
      </body>
      </html>
    `);
    w.document.close();
    w.focus();
    w.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="GST Voucher Transaction Detail"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Bar */}
        <div className="bg-[#111A36] dark:bg-slate-950 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <FileText className="w-4.5 h-4.5 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black tracking-tight truncate">
                  {detail ? `${detail.voucherNo}` : 'Loading Voucher...'}
                </h2>
                {detail && (
                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold text-slate-200 border border-white/15">
                    {detail.voucherType}
                  </span>
                )}
                {detail && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-[10px] font-bold text-emerald-200 border border-emerald-400/30">
                    FY {detail.finYear}
                  </span>
                )}
              </div>
              {detail && (
                <p className="text-[11px] text-slate-300 truncate">
                  Voucher Date: {formatTallyDate(detail.date)} &nbsp;•&nbsp; Invoice Ref: {detail.invoiceNo || '-'} &nbsp;•&nbsp; {detail.taxTerritory}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {detail && (
              <>
                <button
                  type="button"
                  onClick={handlePrintVoucher}
                  className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Print Voucher</span>
                </button>
                {detail.drilldownPath && (
                  <button
                    type="button"
                    onClick={() => onOpenOriginal(detail.drilldownPath)}
                    className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Original Doc</span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close voucher modal"
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-rose-500/80 border border-white/15 flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4">
          {loading && (
            <div className="py-16 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400">
              <div className="w-8 h-8 rounded-full border-3 border-emerald-500 border-t-transparent animate-spin mb-3" />
              <p className="text-xs font-bold uppercase tracking-wider">Fetching Live Voucher &amp; GST Audit Trail...</p>
            </div>
          )}

          {!loading && error && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
              {error}
            </div>
          )}

          {!loading && !error && detail && (
            <>
              {/* Party + Tax Summary Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 text-xs font-black text-slate-700 dark:text-slate-200 uppercase tracking-wide">
                      <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Party &amp; Tax Jurisdiction</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {renderPaymentStatusChip(detail.paymentStatus)}
                      <span className="px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200">
                        {detail.status}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm font-black text-[#14213D] dark:text-white">{detail.party?.name}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                    <div>
                      <span className="font-bold text-slate-500 dark:text-slate-400">GSTIN: </span>
                      <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{detail.party?.gstin || 'Unregistered / Unavailable'}</span>
                    </div>
                    <div>
                      <span className="font-bold text-slate-500 dark:text-slate-400">Place of Supply: </span>
                      <span className="font-semibold">{detail.party?.placeOfSupply || '-'}</span>
                    </div>
                    <div>
                      <span className="font-bold text-slate-500 dark:text-slate-400">Territory: </span>
                      <span className="font-semibold">{detail.taxTerritory}</span>
                    </div>
                    <div>
                      <span className="font-bold text-slate-500 dark:text-slate-400">Reverse Charge: </span>
                      <span className="font-semibold">{detail.isReverseCharge ? 'Applicable' : 'No'}</span>
                    </div>
                  </div>
                  {detail.party?.address && detail.party.address !== '-' && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 pt-0.5">
                      Address: {detail.party.address}
                    </p>
                  )}
                </div>

                {/* Amount Summary Card */}
                <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/25 flex flex-col justify-between space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-black text-emerald-900 dark:text-emerald-300 uppercase tracking-wide">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Invoice Financial Summary</span>
                  </div>
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Taxable Value</span>
                      <span className="font-bold tabular-nums">{formatINR(detail.taxableAmount)}</span>
                    </div>
                    {detail.cgstAmount > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600 dark:text-slate-400">CGST</span>
                        <span className="font-semibold tabular-nums">{formatINR(detail.cgstAmount)}</span>
                      </div>
                    )}
                    {detail.sgstAmount > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600 dark:text-slate-400">SGST</span>
                        <span className="font-semibold tabular-nums">{formatINR(detail.sgstAmount)}</span>
                      </div>
                    )}
                    {detail.igstAmount > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600 dark:text-slate-400">IGST</span>
                        <span className="font-semibold tabular-nums">{formatINR(detail.igstAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-emerald-200 dark:border-emerald-800 pt-1">
                      <span className="font-bold text-slate-700 dark:text-slate-200">Total GST</span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">{formatINR(detail.totalGst)}</span>
                    </div>
                  </div>
                  <div className="pt-1.5 border-t border-emerald-300 dark:border-emerald-700 flex items-baseline justify-between">
                    <span className="text-[11px] font-black uppercase text-slate-700 dark:text-slate-200">Grand Total</span>
                    <span className="text-lg font-black text-[#14213D] dark:text-white tabular-nums">{formatINR(detail.grandTotal)}</span>
                  </div>
                </div>
              </div>

              {/* Rate-Wise Split Pills (For Multi-Rate Invoices) */}
              {Array.isArray(detail.rateBreakdown) && detail.rateBreakdown.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <div className="px-3 py-2 bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-black text-[#14213D] dark:text-slate-100">
                      <Layers className="w-3.5 h-3.5 text-indigo-500" />
                      <span>GST Rate Breakdown ({detail.rateBreakdown.length} {detail.rateBreakdown.length > 1 ? 'Slabs — Multi-Rate Invoice' : 'Slab'})</span>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 dark:bg-slate-900/60 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="px-3 py-2">Rate Slab</th>
                          <th className="px-3 py-2">Classification</th>
                          <th className="px-3 py-2 text-right">Taxable Value</th>
                          <th className="px-3 py-2 text-right">CGST</th>
                          <th className="px-3 py-2 text-right">SGST</th>
                          <th className="px-3 py-2 text-right">IGST</th>
                          <th className="px-3 py-2 text-right">Total GST</th>
                          <th className="px-3 py-2 text-right">Slab Share Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {detail.rateBreakdown.map((rb) => {
                          const tone = getRateBadgeTone(rb.rateKey);
                          return (
                            <tr key={rb.rateKey}>
                              <td className="px-3 py-2">
                                <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${tone.pill}`}>{rb.rateLabel}</span>
                              </td>
                              <td className="px-3 py-2 text-slate-600 dark:text-slate-300 font-medium">{rb.classification}</td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatINR(rb.taxableAmount)}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{formatINR(rb.cgstAmount)}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{formatINR(rb.sgstAmount)}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{formatINR(rb.igstAmount)}</td>
                              <td className="px-3 py-2 text-right font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">{formatINR(rb.totalGst)}</td>
                              <td className="px-3 py-2 text-right font-black tabular-nums">{formatINR(rb.shareTotal)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Line Items & Tax Classification Audit */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="px-3 py-2 bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                  <span className="text-xs font-black text-[#14213D] dark:text-slate-100">
                    Line-by-Line Items &amp; HSN/SAC Audit ({(detail.lineItems || []).length})
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-900/60 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-2.5 py-2">#</th>
                        <th className="px-2.5 py-2">Item / Service</th>
                        <th className="px-2.5 py-2">HSN/SAC</th>
                        <th className="px-2.5 py-2 text-right">Qty</th>
                        <th className="px-2.5 py-2 text-right">Rate</th>
                        <th className="px-2.5 py-2 text-right">Taxable</th>
                        <th className="px-2.5 py-2">GST Rate &amp; Reason</th>
                        <th className="px-2.5 py-2 text-right">CGST</th>
                        <th className="px-2.5 py-2 text-right">SGST</th>
                        <th className="px-2.5 py-2 text-right">IGST</th>
                        <th className="px-2.5 py-2 text-right">Line Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {(detail.lineItems || []).map((item, idx) => {
                        const tone = getRateBadgeTone(item.rateKey);
                        return (
                          <tr key={`${item.itemCode || 'line'}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="px-2.5 py-2 text-slate-400 tabular-nums">{idx + 1}</td>
                            <td className="px-2.5 py-2 min-w-[160px]">
                              <div className="font-bold text-slate-800 dark:text-slate-100">{item.itemName}</div>
                              {item.itemCode && <div className="text-[10px] font-mono text-slate-400">{item.itemCode}</div>}
                            </td>
                            <td className="px-2.5 py-2 font-mono text-[11px]">{item.hsnSac || '-'}</td>
                            <td className="px-2.5 py-2 text-right whitespace-nowrap tabular-nums">{Number(item.quantity || 0)} {item.uom}</td>
                            <td className="px-2.5 py-2 text-right whitespace-nowrap tabular-nums">{formatINR(item.unitPrice)}</td>
                            <td className="px-2.5 py-2 text-right whitespace-nowrap font-semibold tabular-nums">{formatINR(item.taxableAmount)}</td>
                            <td className="px-2.5 py-2 min-w-[140px]">
                              <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${tone.pill}`}>{item.rateLabel}</span>
                              {item.classificationReason && (
                                <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">{item.classificationReason}</div>
                              )}
                            </td>
                            <td className="px-2.5 py-2 text-right whitespace-nowrap tabular-nums">{formatINR(item.cgstAmount)}</td>
                            <td className="px-2.5 py-2 text-right whitespace-nowrap tabular-nums">{formatINR(item.sgstAmount)}</td>
                            <td className="px-2.5 py-2 text-right whitespace-nowrap tabular-nums">{formatINR(item.igstAmount)}</td>
                            <td className="px-2.5 py-2 text-right whitespace-nowrap font-black tabular-nums">{formatINR(item.lineTotal)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Tally Double-Entry Accounting Voucher Proof + Payment Settlements */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <div className="px-3 py-2 bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-black text-[#14213D] dark:text-slate-100">
                      <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Tally Accounting Voucher (Dr = Cr)</span>
                    </div>
                    {isBalanced && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" />
                        Balanced
                      </span>
                    )}
                  </div>
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900/60 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 text-left">Particulars</th>
                        <th className="px-3 py-2 text-right">Debit (₹)</th>
                        <th className="px-3 py-2 text-right">Credit (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {(detail.accountingVoucher || []).map((entry, idx) => (
                        <tr key={`${entry.ledger}-${idx}`}>
                          <td className="px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200">{entry.ledger}</td>
                          <td className="px-3 py-1.5 text-right font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {entry.debit > 0 ? formatINR(entry.debit) : '—'}
                          </td>
                          <td className="px-3 py-1.5 text-right font-semibold text-indigo-700 dark:text-indigo-400 tabular-nums">
                            {entry.credit > 0 ? formatINR(entry.credit) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-100 dark:bg-slate-800 font-black border-t border-slate-300 dark:border-slate-700">
                      <tr>
                        <td className="px-3 py-2">Total Accounting Proof</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatINR(drTotal)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatINR(crTotal)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Payment Allocations */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <div className="px-3 py-2 bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center gap-1.5 text-xs font-black text-[#14213D] dark:text-slate-100">
                    <CreditCard className="w-3.5 h-3.5 text-amber-500" />
                    <span>Settlements &amp; Payment Allocations ({(detail.paymentAllocations || []).length})</span>
                  </div>
                  {(detail.paymentAllocations || []).length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400 dark:text-slate-500">
                      No direct bank/cash payment allocations linked to this voucher yet.
                    </div>
                  ) : (
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-900/60 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="px-3 py-2 text-left">Payment No &amp; Date</th>
                          <th className="px-3 py-2 text-left">Mode / Account</th>
                          <th className="px-3 py-2 text-right">Allocated</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {detail.paymentAllocations.map((pa) => (
                          <tr key={pa.allocation_id}>
                            <td className="px-3 py-2">
                              <div className="font-bold text-slate-800 dark:text-slate-100">{pa.payment_no}</div>
                              <div className="text-[10px] text-slate-400">{formatTallyDate(pa.pay_date)}</div>
                            </td>
                            <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                              <div>{pa.payment_mode}</div>
                              <div className="text-[10px] text-slate-400">{pa.account_name || pa.reference_no || '-'}</div>
                            </td>
                            <td className="px-3 py-2 text-right font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                              {formatINR(pa.allocated_amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
