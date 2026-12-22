import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, FileDown, Plus, Send, ShoppingCart, Trash2 } from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import { CrmDataTable, CrmModal, CrmStatusBadge } from '../components/CrmShared';
import { addDaysYmd, downloadQuotationPdf, formatDateShort, formatINR } from '../utils/crmUtils';

export default function CrmQuotationsPage({ bootstrap }) {
  const qc = useQueryClient();
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({
    customerId: '',
    enquiryId: '',
    costingId: '',
    toolingCharge: 0,
    paymentTerms: '30 days',
    deliveryTerms: 'Ex-Works',
    leadTimeDays: 30,
    validUntil: addDaysYmd(30),
    lines: [{ item: '', hsnCode: '', qty: 100, rate: 0, unitCost: 0, discountPct: 0, gstRate: 18 }],
    priceBreaks: [{ qty: '', rate: '' }],
  });

  const { data: quotes = [], isLoading } = useQuery({
    queryKey: ['crm-quotations'],
    queryFn: async () => (await api.get('/crm/quotations')).data,
  });
  const { data: costings = [] } = useQuery({
    queryKey: ['crm-costings'],
    queryFn: async () => (await api.get('/crm/costings', { params: { approvalStatus: 'Approved' } })).data,
  });

  const createQuote = useMutation({
    mutationFn: async () => (await api.post('/crm/quotations', form)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-quotations'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
      setShowNew(false);
      Swal.fire({ icon: 'success', title: 'Quotation Created', timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message }),
  });

  const doAction = async (q, action, extra = {}) => {
    try {
      await api.put(`/crm/quotations/${q.id}/action`, { action, ...extra });
      qc.invalidateQueries({ queryKey: ['crm-quotations'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
      qc.invalidateQueries({ queryKey: ['crm-opportunities'] });
      Swal.fire({ icon: 'success', title: `Quotation ${action} done`, timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Action Failed', text: err.response?.data?.message || err.message });
    }
  };

  const convertToOrder = async (q) => {
    try {
      const res = await api.post('/crm/orders', {
        customerId: q.customer_id,
        quotationId: q.id,
        enquiryId: q.enquiry_id,
        lines: q.lines,
      });
      qc.invalidateQueries({ queryKey: ['crm-orders'] });
      Swal.fire({ icon: 'success', title: `Converted to ${res.data.so_no}`, timer: 1800, toast: true, position: 'top-end', showConfirmButton: false });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Convert Failed', text: err.response?.data?.message || err.message });
    }
  };

  const sub = form.lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.rate || 0) * (1 - Number(l.discountPct || 0) / 100), 0);
  const costSum = form.lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.unitCost || 0), 0);
  const liveMargin = sub > 0 && costSum > 0 ? ((sub - costSum) / sub) * 100 : 100;
  const requiredApprover = liveMargin >= 18 ? 'None (Auto)' : liveMargin >= 12 ? 'Sales head' : 'Director';

  const columns = [
    { key: 'quote_no', label: 'Quote #', nowrap: true, render: (r) => <div><span className="font-mono font-bold text-indigo-600">{r.quote_no}</span> <span className="text-[10px] font-bold text-slate-400">rev {r.revision}</span>{r.drawing_flagged && <span className="ml-1 text-[9.5px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">Rev Changed</span>}</div> },
    { key: 'customer_name', label: 'Customer' },
    { key: 'grand_total', label: 'Total (incl. GST)', align: 'right', render: (r) => <span className="font-black">{formatINR(r.grand_total)}</span> },
    { key: 'margin_pct', label: 'Margin %', align: 'right', render: (r) => <span className={r.margin_pct < 12 ? 'text-rose-600 font-bold' : r.margin_pct < 18 ? 'text-amber-600 font-bold' : 'text-emerald-600 font-bold'}>{Number(r.margin_pct || 0).toFixed(1)}%</span> },
    { key: 'required_approver', label: 'Approver', nowrap: true },
    { key: 'valid_until', label: 'Valid Until', nowrap: true, render: (r) => formatDateShort(r.valid_until) },
    { key: 'status', label: 'Status', nowrap: true, render: (r) => <CrmStatusBadge status={r.status} /> },
    {
      key: '_actions',
      label: 'Actions',
      nowrap: true,
      render: (r) => (
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => downloadQuotationPdf(r)} className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 cursor-pointer" title="Download PDF"><FileDown className="h-3.5 w-3.5" /></button>
          {r.status === 'Draft' && <button type="button" onClick={() => doAction(r, 'submit')} className="px-2 py-1 rounded-lg bg-sky-50 text-sky-700 font-bold text-[10.5px] cursor-pointer">Submit</button>}
          {r.status === 'Pending approval' && <button type="button" onClick={() => doAction(r, 'approve')} className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold text-[10.5px] inline-flex items-center gap-0.5 cursor-pointer"><Check className="h-3 w-3" /> Approve</button>}
          {r.status === 'Approved' && <button type="button" onClick={() => doAction(r, 'send')} className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[10.5px] inline-flex items-center gap-0.5 cursor-pointer"><Send className="h-3 w-3" /> Send</button>}
          {r.status === 'Sent' && (
            <>
              <button type="button" onClick={() => doAction(r, 'accept')} className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[10.5px] cursor-pointer">Accept</button>
              <button type="button" onClick={() => doAction(r, 'reject')} className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold text-[10.5px] cursor-pointer">Reject</button>
              <button type="button" onClick={() => doAction(r, 'revise')} className="p-1 rounded-lg bg-amber-50 text-amber-700 cursor-pointer" title="Revise (creates rev + 1)"><Copy className="h-3.5 w-3.5" /></button>
            </>
          )}
          {r.status === 'Accepted' && (
            <button type="button" onClick={() => convertToOrder(r)} className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold text-[10.5px] inline-flex items-center gap-0.5 cursor-pointer"><ShoppingCart className="h-3 w-3" /> To SO</button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">Quotations</h1>
          <p className="text-xs text-slate-500">Dynamic margin approval (&ge;18% auto · 12–18% Sales head · &lt;12% Director) · Sent quotes are locked — use Revise for rev 2</p>
        </div>
        <button type="button" onClick={() => setShowNew(true)} className="h-9 px-4 rounded-xl bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"><Plus className="h-3.5 w-3.5" /> New Quotation</button>
      </div>

      <CrmDataTable storageKey="quotations" rows={quotes} columns={columns} loading={isLoading} exportName="crm-quotations" />

      {showNew && (
        <CrmModal title="New Quotation" subtitle={`Margin: ${liveMargin.toFixed(1)}% · Approver: ${requiredApprover}`} onClose={() => setShowNew(false)} maxWidth="max-w-4xl">
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1"><span className="font-bold">Customer *</span>
                <select value={form.customerId} onChange={(e) => setForm((p) => ({ ...p, customerId: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">
                  <option value="">Select customer</option>
                  {(bootstrap?.customers || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="space-y-1"><span className="font-bold">Approved Costing (Optional)</span>
                <select value={form.costingId} onChange={(e) => {
                  const fc = costings.find((x) => x.id === e.target.value);
                  setForm((p) => ({
                    ...p,
                    costingId: e.target.value,
                    enquiryId: fc?.enquiry_id || p.enquiryId,
                    customerId: fc?.customer_id || p.customerId,
                    leadTimeDays: fc?.lead_time_days || p.leadTimeDays,
                    lines: fc ? [{ ...p.lines[0], qty: fc.order_qty, unitCost: fc.total_cost_per_piece, rate: Math.round(fc.total_cost_per_piece * 1.22) }] : p.lines,
                  }));
                }} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">
                  <option value="">Manual / Live Product</option>
                  {costings.map((fc) => <option key={fc.id} value={fc.id}>{fc.costing_no} — ₹{fc.total_cost_per_piece}/pc</option>)}
                </select>
              </label>
              <label className="space-y-1"><span className="font-bold">Valid Until</span><input type="date" value={form.validUntil} onChange={(e) => setForm((p) => ({ ...p, validUntil: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
              <label className="space-y-1"><span className="font-bold">Payment Terms</span><input value={form.paymentTerms} onChange={(e) => setForm((p) => ({ ...p, paymentTerms: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
              <label className="space-y-1"><span className="font-bold">Delivery Terms</span><input value={form.deliveryTerms} onChange={(e) => setForm((p) => ({ ...p, deliveryTerms: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
              <label className="space-y-1"><span className="font-bold">Tooling Charge (₹)</span><input type="number" value={form.toolingCharge} onChange={(e) => setForm((p) => ({ ...p, toolingCharge: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between"><h4 className="font-bold uppercase text-[10.5px] text-slate-500">Line Items</h4>
                <button type="button" onClick={() => setForm((p) => ({ ...p, lines: [...p.lines, { item: '', hsnCode: '', qty: 1, rate: 0, unitCost: 0, discountPct: 0, gstRate: 18 }] }))} className="text-indigo-600 font-bold cursor-pointer">+ Add Item</button>
              </div>
              {form.lines.map((l, idx) => (
                <div key={idx} className="grid grid-cols-2 md:grid-cols-7 gap-2">
                  <input list="crm-prod-list" placeholder="Item *" value={l.item} onChange={(e) => {
                    const prod = (bootstrap?.products || []).find((pr) => pr.name === e.target.value);
                    setForm((p) => ({ ...p, lines: p.lines.map((x, i) => i === idx ? { ...x, item: e.target.value, hsnCode: prod?.hsn_code || x.hsnCode, rate: prod?.sale_price || x.rate, unitCost: prod?.total_cost || x.unitCost } : x) }));
                  }} className="col-span-2 h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                  <input placeholder="HSN" value={l.hsnCode} onChange={(e) => setForm((p) => ({ ...p, lines: p.lines.map((x, i) => i === idx ? { ...x, hsnCode: e.target.value } : x) }))} className="h-8 px-2 rounded-lg border bg-white dark:bg-slate-950" />
                  <input type="number" placeholder="Qty" value={l.qty} onChange={(e) => setForm((p) => ({ ...p, lines: p.lines.map((x, i) => i === idx ? { ...x, qty: e.target.value } : x) }))} className="h-8 px-2 rounded-lg border bg-white dark:bg-slate-950" />
                  <input type="number" placeholder="Rate ₹" value={l.rate} onChange={(e) => setForm((p) => ({ ...p, lines: p.lines.map((x, i) => i === idx ? { ...x, rate: e.target.value } : x) }))} className="h-8 px-2 rounded-lg border bg-white dark:bg-slate-950" />
                  <input type="number" placeholder="Cost ₹" value={l.unitCost} onChange={(e) => setForm((p) => ({ ...p, lines: p.lines.map((x, i) => i === idx ? { ...x, unitCost: e.target.value } : x) }))} className="h-8 px-2 rounded-lg border bg-white dark:bg-slate-950" />
                  <div className="flex gap-1"><input type="number" placeholder="GST%" value={l.gstRate} onChange={(e) => setForm((p) => ({ ...p, lines: p.lines.map((x, i) => i === idx ? { ...x, gstRate: e.target.value } : x) }))} className="w-full h-8 px-2 rounded-lg border bg-white dark:bg-slate-950" />
                    {form.lines.length > 1 && <button type="button" onClick={() => setForm((p) => ({ ...p, lines: p.lines.filter((_, i) => i !== idx) }))} className="text-rose-500 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>}
                  </div>
                </div>
              ))}
              <datalist id="crm-prod-list">{(bootstrap?.products || []).map((pr) => <option key={pr.id} value={pr.name} />)}</datalist>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between"><h4 className="font-bold uppercase text-[10.5px] text-slate-500">Volume Price Breaks (Optional)</h4>
                <button type="button" onClick={() => setForm((p) => ({ ...p, priceBreaks: [...p.priceBreaks, { qty: '', rate: '' }] }))} className="text-indigo-600 font-bold cursor-pointer">+ Add Tier</button>
              </div>
              {form.priceBreaks.map((b, idx) => (
                <div key={idx} className="flex gap-2">
                  <input type="number" placeholder="Qty (e.g. 1000)" value={b.qty} onChange={(e) => setForm((p) => ({ ...p, priceBreaks: p.priceBreaks.map((x, i) => i === idx ? { ...x, qty: e.target.value } : x) }))} className="w-40 h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                  <input type="number" placeholder="Rate ₹/pc" value={b.rate} onChange={(e) => setForm((p) => ({ ...p, priceBreaks: p.priceBreaks.map((x, i) => i === idx ? { ...x, rate: e.target.value } : x) }))} className="w-40 h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                </div>
              ))}
            </div>

            <div className="flex justify-between items-center rounded-xl bg-indigo-50 dark:bg-indigo-950/50 p-3">
              <div><span className="font-bold">Taxable: {formatINR(sub)}</span> · <span className="font-bold">Margin: {liveMargin.toFixed(1)}%</span> · <span className="text-[11px] text-indigo-700 dark:text-indigo-300">Approver: {requiredApprover}</span></div>
              <button type="button" onClick={() => createQuote.mutate()} disabled={createQuote.isPending} className="h-9 px-4 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Save Quotation</button>
            </div>
          </div>
        </CrmModal>
      )}
    </div>
  );
}
