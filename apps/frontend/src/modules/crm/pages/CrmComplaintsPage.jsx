import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, Paperclip, Plus } from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import { CrmDataTable, CrmModal, CrmNotesAttachmentsModal, CrmStatusBadge } from '../components/CrmShared';
import { formatDateShort, formatINR } from '../utils/crmUtils';

export default function CrmComplaintsPage({ bootstrap }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState('complaints');
  const [showNew, setShowNew] = useState(false);
  const [metaTarget, setMetaTarget] = useState(null);
  const [form, setForm] = useState({ customerId: '', orderRef: '', invoiceRef: '', productName: '', batchNo: '', defectType: 'Dimension', defectQty: 1, severity: 'Major', containmentNote: '' });

  const defectTypes = bootstrap?.settings?.dropdowns?.defectTypes || ['Dimension', 'Surface', 'Material', 'Packing', 'Short supply'];

  const { data, isLoading } = useQuery({
    queryKey: ['crm-complaints'],
    queryFn: async () => (await api.get('/crm/complaints')).data,
  });

  const createComplaint = useMutation({
    mutationFn: async () => (await api.post('/crm/complaints', form)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-complaints'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
      setShowNew(false);
      Swal.fire({ icon: 'success', title: 'Complaint Registered', timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message }),
  });

  const handleClose = async (cp) => {
    const res = await Swal.fire({
      title: `Close ${cp.cmp_no} (CAPA Required)`,
      html: `<input id="sw-rc" class="swal2-input" placeholder="Root cause *" value="${cp.root_cause || ''}">
             <input id="sw-capa" class="swal2-input" placeholder="Corrective / Preventive Action *" value="${cp.capa || ''}">
             <select id="sw-res" class="swal2-select"><option>Rework</option><option>Replace</option><option>Credit note</option><option>Rejected claim</option></select>`,
      showCancelButton: true,
      preConfirm: () => ({
        status: 'Closed',
        rootCause: document.getElementById('sw-rc').value,
        capa: document.getElementById('sw-capa').value,
        resolution: document.getElementById('sw-res').value,
      }),
    });
    if (!res.isConfirmed) return;
    try {
      await api.put(`/crm/complaints/${cp.id}`, res.value);
      qc.invalidateQueries({ queryKey: ['crm-complaints'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Cannot Close', text: err.response?.data?.message || err.message });
    }
  };

  const columns = [
    { key: 'cmp_no', label: 'CMP #', nowrap: true, render: (r) => <span className="font-mono font-bold text-rose-600">{r.cmp_no}</span> },
    { key: 'customer_name', label: 'Customer' },
    { key: 'batch_no', label: 'Batch / Order', render: (r) => <div><p className="font-mono font-bold text-[11px]">{r.batch_no || '—'}</p><p className="text-[10px] text-slate-400">{r.order_ref || r.invoice_ref || ''}</p></div> },
    { key: 'defect_type', label: 'Defect', render: (r) => `${r.defect_type} (${r.defect_qty})` },
    { key: 'severity', label: 'Severity', nowrap: true, render: (r) => <CrmStatusBadge status={r.severity} /> },
    { key: 'resolution', label: 'Resolution', render: (r) => r.resolution || '—' },
    { key: 'status', label: 'Status', nowrap: true, render: (r) => <CrmStatusBadge status={r.status} /> },
    {
      key: '_actions',
      label: 'Actions',
      nowrap: true,
      render: (r) => (
        <div className="flex items-center gap-1">
          {r.status !== 'Closed' && (
            <button type="button" onClick={() => handleClose(r)} className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold text-[10.5px] inline-flex items-center gap-0.5 cursor-pointer"><CheckCircle2 className="h-3 w-3" /> Close</button>
          )}
          <button type="button" onClick={() => setMetaTarget({ id: r.id, title: r.cmp_no })} className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer" title="Upload Photos / Reports"><Paperclip className="h-3.5 w-3.5" /></button>
        </div>
      ),
    },
  ];

  const retCols = [
    { key: 'return_no', label: 'Return #' },
    { key: 'customer_name', label: 'Customer' },
    { key: 'invoice_no', label: 'Invoice #' },
    { key: 'reason', label: 'Reason' },
    { key: 'refund_method', label: 'Method' },
    { key: 'refund_amount', label: 'Amount', align: 'right', render: (r) => formatINR(r.refund_amount) },
    { key: 'created_at', label: 'Date', render: (r) => formatDateShort(r.created_at) },
    { key: 'status', label: 'Status', render: (r) => <CrmStatusBadge status={r.status} /> },
  ];

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">Complaints &amp; Returns</h1>
          <p className="text-xs text-slate-500">Batch-traced quality complaints · Closed only after Root Cause, CAPA &amp; Resolution</p>
        </div>
        <div className="flex gap-2">
          <Link to="/sales/return" className="h-9 px-3 rounded-xl border bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1">ERP Returns <ExternalLink className="h-3 w-3" /></Link>
          <button type="button" onClick={() => setShowNew(true)} className="h-9 px-4 rounded-xl bg-rose-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"><Plus className="h-3.5 w-3.5" /> Register Complaint</button>
        </div>
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={() => setTab('complaints')} className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${tab === 'complaints' ? 'bg-slate-900 text-white dark:bg-indigo-600' : 'bg-white dark:bg-slate-900 border'}`}>Complaints ({(data?.complaints || []).length})</button>
        <button type="button" onClick={() => setTab('returns')} className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${tab === 'returns' ? 'bg-slate-900 text-white dark:bg-indigo-600' : 'bg-white dark:bg-slate-900 border'}`}>Live ERP Returns ({(data?.liveReturns || []).length})</button>
      </div>

      {tab === 'complaints' ? (
        <CrmDataTable storageKey="complaints" rows={data?.complaints || []} columns={columns} loading={isLoading} exportName="crm-complaints" />
      ) : (
        <CrmDataTable storageKey="erp_returns" rows={data?.liveReturns || []} columns={retCols} loading={isLoading} exportName="crm-live-returns" emptyText="No sales returns posted yet in ERP." />
      )}

      {showNew && (
        <CrmModal title="Register Complaint" subtitle="Auto number CMP-XXXX · Linked to live Production Batches" onClose={() => setShowNew(false)} maxWidth="max-w-xl">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="space-y-1"><span className="font-bold">Customer *</span>
              <select value={form.customerId} onChange={(e) => setForm((p) => ({ ...p, customerId: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">
                <option value="">Select customer</option>
                {(bootstrap?.customers || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="space-y-1"><span className="font-bold">Batch / Serial #</span>
              <input list="crm-batch-list" value={form.batchNo} onChange={(e) => setForm((p) => ({ ...p, batchNo: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" />
              <datalist id="crm-batch-list">{(bootstrap?.batches || []).map((b) => <option key={b.id} value={b.batch_no || b.reference_no}>{b.product_name}</option>)}</datalist>
            </label>
            <label className="space-y-1"><span className="font-bold">Order / Invoice Ref</span><input value={form.orderRef} onChange={(e) => setForm((p) => ({ ...p, orderRef: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="space-y-1"><span className="font-bold">Product Name</span><input value={form.productName} onChange={(e) => setForm((p) => ({ ...p, productName: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="space-y-1"><span className="font-bold">Defect Type</span><select value={form.defectType} onChange={(e) => setForm((p) => ({ ...p, defectType: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">{defectTypes.map((d) => <option key={d}>{d}</option>)}</select></label>
            <label className="space-y-1"><span className="font-bold">Qty / Severity</span>
              <div className="flex gap-2">
                <input type="number" value={form.defectQty} onChange={(e) => setForm((p) => ({ ...p, defectQty: e.target.value }))} className="w-24 h-9 px-2 rounded-xl border bg-white dark:bg-slate-950" />
                <select value={form.severity} onChange={(e) => setForm((p) => ({ ...p, severity: e.target.value }))} className="flex-1 h-9 px-2 rounded-xl border bg-white dark:bg-slate-950">{['Critical', 'Major', 'Minor'].map((s) => <option key={s}>{s}</option>)}</select>
              </div>
            </label>
            <label className="md:col-span-2 space-y-1"><span className="font-bold">Containment Action</span><textarea rows={2} value={form.containmentNote} onChange={(e) => setForm((p) => ({ ...p, containmentNote: e.target.value }))} className="w-full px-3 py-2 rounded-xl border bg-white dark:bg-slate-950" placeholder="E.g. Batch held for inspection" /></label>
          </div>
          <div className="mt-4 flex justify-end"><button type="button" onClick={() => createComplaint.mutate()} className="h-9 px-4 rounded-xl bg-rose-600 text-white font-bold cursor-pointer">Register</button></div>
        </CrmModal>
      )}
      {metaTarget && <CrmNotesAttachmentsModal entityType="Complaint" entityId={metaTarget.id} title={metaTarget.title} onClose={() => setMetaTarget(null)} />}
    </div>
  );
}
