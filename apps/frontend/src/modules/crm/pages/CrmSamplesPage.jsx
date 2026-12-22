import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Paperclip, Plus, RotateCcw, Truck } from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import { CrmDataTable, CrmModal, CrmNotesAttachmentsModal, CrmStatusBadge } from '../components/CrmShared';
import { formatDateShort } from '../utils/crmUtils';

export default function CrmSamplesPage({ bootstrap }) {
  const qc = useQueryClient();
  const [showNew, setShowNew] = useState(false);
  const [metaTarget, setMetaTarget] = useState(null);
  const [form, setForm] = useState({ customerId: '', enquiryId: '', partName: '', qty: 5, chargeType: 'Free', dueDate: '', notes: '' });

  const { data: samples = [], isLoading } = useQuery({
    queryKey: ['crm-samples'],
    queryFn: async () => (await api.get('/crm/samples')).data,
  });
  const { data: enquiries = [] } = useQuery({
    queryKey: ['crm-enquiries'],
    queryFn: async () => (await api.get('/crm/enquiries')).data,
  });

  const createSample = useMutation({
    mutationFn: async () => (await api.post('/crm/samples', form)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-samples'] });
      setShowNew(false);
      Swal.fire({ icon: 'success', title: 'Sample Requested', timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message }),
  });

  const handleDispatch = async (s) => {
    const res = await Swal.fire({
      title: `Dispatch ${s.sample_no}`,
      html: '<input id="sw-courier" class="swal2-input" placeholder="Courier name"><input id="sw-track" class="swal2-input" placeholder="Tracking number">',
      showCancelButton: true,
      preConfirm: () => ({ courier: document.getElementById('sw-courier').value, trackingNo: document.getElementById('sw-track').value }),
    });
    if (!res.isConfirmed) return;
    await api.put(`/crm/samples/${s.id}`, { action: 'dispatch', ...res.value });
    qc.invalidateQueries({ queryKey: ['crm-samples'] });
  };

  const handleResult = async (s) => {
    const res = await Swal.fire({
      title: `Record Result — ${s.sample_no}`,
      html: '<select id="sw-res" class="swal2-select"><option>Approved</option><option>Rework</option><option>Rejected</option></select><textarea id="sw-rem" class="swal2-textarea" placeholder="Customer remarks (required if not approved)"></textarea>',
      showCancelButton: true,
      preConfirm: () => ({ result: document.getElementById('sw-res').value, customerRemarks: document.getElementById('sw-rem').value }),
    });
    if (!res.isConfirmed) return;
    try {
      await api.put(`/crm/samples/${s.id}`, { action: 'record_result', ...res.value });
      qc.invalidateQueries({ queryKey: ['crm-samples'] });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Validation Error', text: err.response?.data?.message || err.message });
    }
  };

  const repeatSample = async (s) => {
    await api.post('/crm/samples', { customerId: s.customer_id, enquiryId: s.enquiry_id, partName: s.part_name, qty: s.qty, chargeType: s.charge_type, parentSampleId: s.id });
    qc.invalidateQueries({ queryKey: ['crm-samples'] });
    Swal.fire({ icon: 'success', title: 'Repeat sample created', timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
  };

  const columns = [
    { key: 'sample_no', label: 'Sample #', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-600">{r.sample_no}</span> },
    { key: 'customer_name', label: 'Customer' },
    { key: 'part_name', label: 'Part / Item', render: (r) => <div><p className="font-bold">{r.part_name}</p><p className="text-[10.5px] text-slate-400">{r.enq_no || '—'}</p></div> },
    { key: 'qty', label: 'Qty', align: 'right' },
    { key: 'charge_type', label: 'Charge', nowrap: true },
    { key: 'dispatched_at', label: 'Dispatched', nowrap: true, render: (r) => r.dispatched_at ? `${formatDateShort(r.dispatched_at)} ${r.tracking_no ? `(${r.tracking_no})` : ''}` : 'Not yet' },
    { key: 'result', label: 'Result', nowrap: true, render: (r) => <CrmStatusBadge status={r.result} /> },
    {
      key: '_actions',
      label: 'Actions',
      nowrap: true,
      render: (r) => (
        <div className="flex items-center gap-1">
          {r.status === 'Requested' && <button type="button" onClick={async () => { await api.put(`/crm/samples/${r.id}`, { action: 'start' }); qc.invalidateQueries({ queryKey: ['crm-samples'] }); }} className="px-2 py-1 rounded-lg bg-sky-50 text-sky-700 font-bold text-[10.5px] cursor-pointer">Start</button>}
          {['Requested', 'In progress'].includes(r.status) && <button type="button" onClick={() => handleDispatch(r)} className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[10.5px] inline-flex items-center gap-0.5 cursor-pointer"><Truck className="h-3 w-3" /> Dispatch</button>}
          {r.status === 'Dispatched' && <button type="button" onClick={() => handleResult(r)} className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold text-[10.5px] inline-flex items-center gap-0.5 cursor-pointer"><Check className="h-3 w-3" /> Result</button>}
          {['Rework', 'Rejected'].includes(r.result) && <button type="button" onClick={() => repeatSample(r)} className="px-2 py-1 rounded-lg bg-amber-50 text-amber-700 font-bold text-[10.5px] inline-flex items-center gap-0.5 cursor-pointer"><RotateCcw className="h-3 w-3" /> Repeat</button>}
          <button type="button" onClick={() => setMetaTarget({ id: r.id, title: r.sample_no })} className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer" title="Upload Inspection Report"><Paperclip className="h-3.5 w-3.5" /></button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">Samples / Prototypes</h1>
          <p className="text-xs text-slate-500">Tracks trial parts, inspection reports &amp; customer approval · Mass production release checks sample approval</p>
        </div>
        <button type="button" onClick={() => setShowNew(true)} className="h-9 px-4 rounded-xl bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"><Plus className="h-3.5 w-3.5" /> Request Sample</button>
      </div>

      <CrmDataTable storageKey="samples" rows={samples} columns={columns} loading={isLoading} exportName="crm-samples" />

      {showNew && (
        <CrmModal title="Request Sample / Prototype" subtitle="Auto number SMP-XXXX" onClose={() => setShowNew(false)} maxWidth="max-w-xl">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="space-y-1"><span className="font-bold">Customer *</span>
              <select value={form.customerId} onChange={(e) => setForm((p) => ({ ...p, customerId: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">
                <option value="">Select customer</option>
                {(bootstrap?.customers || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="space-y-1"><span className="font-bold">Enquiry (Optional)</span>
              <select value={form.enquiryId} onChange={(e) => setForm((p) => ({ ...p, enquiryId: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">
                <option value="">Link enquiry</option>
                {enquiries.map((e) => <option key={e.id} value={e.id}>{e.enq_no} — {e.customer_name}</option>)}
              </select>
            </label>
            <label className="md:col-span-2 space-y-1"><span className="font-bold">Part Name *</span><input value={form.partName} onChange={(e) => setForm((p) => ({ ...p, partName: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="space-y-1"><span className="font-bold">Qty</span><input type="number" value={form.qty} onChange={(e) => setForm((p) => ({ ...p, qty: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="space-y-1"><span className="font-bold">Charge</span><select value={form.chargeType} onChange={(e) => setForm((p) => ({ ...p, chargeType: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950"><option value="Free">Free</option><option value="Chargeable">Chargeable</option></select></label>
            <label className="md:col-span-2 space-y-1"><span className="font-bold">Due Date</span><input type="date" value={form.dueDate} onChange={(e) => setForm((p) => ({ ...p, dueDate: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
          </div>
          <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => createSample.mutate()} className="h-9 px-4 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Save Request</button></div>
        </CrmModal>
      )}
      {metaTarget && <CrmNotesAttachmentsModal entityType="Sample" entityId={metaTarget.id} title={metaTarget.title} onClose={() => setMetaTarget(null)} />}
    </div>
  );
}
