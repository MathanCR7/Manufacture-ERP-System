import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, Factory, Plus } from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import { CrmDataTable, CrmModal, CrmStatusBadge } from '../components/CrmShared';
import { formatDateShort, formatINR } from '../utils/crmUtils';

export default function CrmOrdersPage({ bootstrap }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState('erp');
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({ customerId: '', customerPoNo: '', customerPoDate: '', shipToAddress: '', lines: [{ item: '', qty: 1, rate: 0, gstRate: 18 }] });

  const { data, isLoading } = useQuery({
    queryKey: ['crm-orders'],
    queryFn: async () => (await api.get('/crm/orders')).data,
  });

  const createOrder = useMutation({
    mutationFn: async () => (await api.post('/crm/orders', form)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-orders'] });
      setShowNew(false);
      setTab('crm');
      Swal.fire({ icon: 'success', title: 'CRM Sales Order Created', timer: 1300, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message }),
  });

  const doAction = async (so, action) => {
    try {
      await api.put(`/crm/orders/${so.id}/action`, { action });
      qc.invalidateQueries({ queryKey: ['crm-orders'] });
      Swal.fire({ icon: 'success', title: `${so.so_no} → ${action}`, timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Gate Blocked', text: err.response?.data?.message || err.message });
    }
  };

  const erpCols = [
    { key: 'doc_no', label: 'Order #', nowrap: true, render: (r) => <span className="font-mono font-bold text-emerald-600">{r.doc_no || r.reference_no}</span> },
    { key: 'customer_name', label: 'Customer' },
    { key: 'ordered_qty', label: 'Ordered', align: 'right' },
    { key: 'dispatched_qty', label: 'Dispatched', align: 'right' },
    { key: 'pending_qty', label: 'Pending', align: 'right', render: (r) => <span className={r.pending_qty > 0 ? 'font-bold text-amber-600' : ''}>{r.pending_qty}</span> },
    { key: 'grand_total', label: 'Value', align: 'right', render: (r) => <span className="font-black">{formatINR(r.grand_total)}</span> },
    { key: 'delivery_date', label: 'Due Date', nowrap: true, render: (r) => formatDateShort(r.delivery_date) },
    { key: 'status', label: 'Status', nowrap: true, render: (r) => <CrmStatusBadge status={r.status} /> },
    { key: '_actions', label: 'Open', nowrap: true, render: (r) => <Link to={`/sales/list?id=${r.id}`} className="text-indigo-600 font-bold inline-flex items-center gap-0.5 hover:underline">ERP <ExternalLink className="h-3 w-3" /></Link> },
  ];

  const crmCols = [
    { key: 'so_no', label: 'SO #', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-600">{r.so_no}</span> },
    { key: 'customer_name', label: 'Customer' },
    { key: 'customer_po_no', label: 'Customer PO #' },
    { key: 'grand_total', label: 'Total (incl. GST)', align: 'right', render: (r) => <span className="font-black">{formatINR(r.grand_total)}</span> },
    { key: 'status', label: 'Status', nowrap: true, render: (r) => <CrmStatusBadge status={r.status} /> },
    {
      key: '_actions',
      label: 'Actions',
      nowrap: true,
      render: (r) => (
        <div className="flex gap-1">
          {r.status === 'Draft' && <button type="button" onClick={() => doAction(r, 'confirm')} className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 font-bold text-[10.5px] inline-flex items-center gap-0.5 cursor-pointer"><CheckCircle2 className="h-3 w-3" /> Confirm</button>}
          {r.status === 'Confirmed' && <button type="button" onClick={() => doAction(r, 'release')} className="px-2 py-1 rounded-lg bg-violet-50 text-violet-700 font-bold text-[10.5px] inline-flex items-center gap-0.5 cursor-pointer"><Factory className="h-3 w-3" /> Release</button>}
          {r.status === 'Released' && <button type="button" onClick={() => doAction(r, 'part_dispatch')} className="px-2 py-1 rounded-lg bg-amber-50 text-amber-700 font-bold text-[10.5px] cursor-pointer">Part Ship</button>}
          {['Released', 'Part dispatched'].includes(r.status) && <button type="button" onClick={() => doAction(r, 'complete')} className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold text-[10.5px] cursor-pointer">Complete</button>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">Sales Orders</h1>
          <p className="text-xs text-slate-500">Live ERP orders + CRM orders with duplicate PO check, credit limit gate &amp; sample approval check</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/sales/order" className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1">Create in ERP <ExternalLink className="h-3 w-3" /></Link>
          <button type="button" onClick={() => setShowNew(true)} className="h-9 px-4 rounded-xl bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"><Plus className="h-3.5 w-3.5" /> New CRM Order</button>
        </div>
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={() => setTab('erp')} className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${tab === 'erp' ? 'bg-slate-900 text-white dark:bg-indigo-600' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>Live ERP Sales Orders ({(data?.erpOrders || []).length})</button>
        <button type="button" onClick={() => setTab('crm')} className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${tab === 'crm' ? 'bg-slate-900 text-white dark:bg-indigo-600' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>CRM Sales Orders ({(data?.crmOrders || []).length})</button>
      </div>

      {tab === 'erp' ? (
        <CrmDataTable storageKey="orders_erp" rows={data?.erpOrders || []} columns={erpCols} loading={isLoading} exportName="erp-sales-orders" />
      ) : (
        <CrmDataTable storageKey="orders_crm" rows={data?.crmOrders || []} columns={crmCols} loading={isLoading} exportName="crm-sales-orders" />
      )}

      {showNew && (
        <CrmModal title="New CRM Sales Order" subtitle="Auto number SO-XXXX · Checks On-hold, Credit Limit & Sample approval" onClose={() => setShowNew(false)} maxWidth="max-w-2xl">
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="space-y-1"><span className="font-bold">Customer *</span>
                <select value={form.customerId} onChange={(e) => setForm((p) => ({ ...p, customerId: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">
                  <option value="">Select customer</option>
                  {(bootstrap?.customers || []).map((c) => <option key={c.id} value={c.id}>{c.name} ({c.effective_status})</option>)}
                </select>
              </label>
              <label className="space-y-1"><span className="font-bold">Customer PO #</span><input value={form.customerPoNo} onChange={(e) => setForm((p) => ({ ...p, customerPoNo: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
              <label className="space-y-1"><span className="font-bold">Customer PO Date</span><input type="date" value={form.customerPoDate} onChange={(e) => setForm((p) => ({ ...p, customerPoDate: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
              <label className="space-y-1"><span className="font-bold">Ship-To Address</span><input value={form.shipToAddress} onChange={(e) => setForm((p) => ({ ...p, shipToAddress: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            </div>
            {form.lines.map((l, idx) => (
              <div key={idx} className="grid grid-cols-4 gap-2">
                <input placeholder="Item *" value={l.item} onChange={(e) => setForm((p) => ({ ...p, lines: p.lines.map((x, i) => i === idx ? { ...x, item: e.target.value } : x) }))} className="col-span-2 h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                <input type="number" placeholder="Qty" value={l.qty} onChange={(e) => setForm((p) => ({ ...p, lines: p.lines.map((x, i) => i === idx ? { ...x, qty: e.target.value } : x) }))} className="h-8 px-2 rounded-lg border bg-white dark:bg-slate-950" />
                <input type="number" placeholder="Rate ₹" value={l.rate} onChange={(e) => setForm((p) => ({ ...p, lines: p.lines.map((x, i) => i === idx ? { ...x, rate: e.target.value } : x) }))} className="h-8 px-2 rounded-lg border bg-white dark:bg-slate-950" />
              </div>
            ))}
            <div className="flex justify-end"><button type="button" onClick={() => createOrder.mutate()} className="h-9 px-4 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Save Order</button></div>
          </div>
        </CrmModal>
      )}
    </div>
  );
}
