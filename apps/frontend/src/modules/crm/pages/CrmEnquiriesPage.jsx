import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Paperclip, Plus, Trash2 } from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import { CrmDataTable, CrmModal, CrmNotesAttachmentsModal, CrmStatusBadge } from '../components/CrmShared';
import { formatCrmNumberPreview, formatDateShort } from '../utils/crmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const EMPTY_ITEM = { description: '', partNo: '', drawingNo: '', revision: 'A', materialName: '', qty: 1, uom: 'PCS', annualVolume: '', deliveryDate: '', finishTests: '' };

export default function CrmEnquiriesPage({ bootstrap }) {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [showNew, setShowNew] = useState(Boolean(params.get('oppId')));
  const [metaTarget, setMetaTarget] = useState(null);
  const [form, setForm] = useState({
    customerId: params.get('customerId') || '',
    opportunityId: params.get('oppId') || '',
    supplierId: '',
    quoteDueDate: '',
    requiredDeliveryDate: '',
    drawingRevision: 'A',
    finishToleranceTests: '',
    notes: '',
    items: [{ ...EMPTY_ITEM }],
  });

  const { data: enquiries = [], isLoading } = useQuery({
    queryKey: ['crm-enquiries'],
    queryFn: async () => (await api.get('/crm/enquiries')).data,
  });

  const createEnq = useMutation({
    mutationFn: async () => (await api.post('/crm/enquiries', form)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-enquiries'] });
      qc.invalidateQueries({ queryKey: ['crm-opportunities'] });
      setShowNew(false);
      Swal.fire({ icon: 'success', title: 'Enquiry Created', timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message }),
  });

  const sendFeasibility = async (enq) => {
    try {
      const res = (await api.post(`/crm/enquiries/${enq.id}/send-feasibility`)).data;
      qc.invalidateQueries({ queryKey: ['crm-enquiries'] });
      qc.invalidateQueries({ queryKey: ['crm-costings'] });
      Swal.fire({ icon: 'success', title: 'Sent to Engineering', text: `Costing ${res.costingNo} logged successfully.`, confirmButtonColor: '#2563eb' });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Failed', text: err.response?.data?.message || err.message });
    }
  };

  const columns = [
    { key: 'enq_no', label: 'ENQ #', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-600">{r.enq_no}</span> },
    { key: 'customer_name', label: 'Customer', render: (r) => <div><p className="font-bold">{r.customer_name}</p><p className="text-[10.5px] text-slate-400">{r.opp_no || '—'}</p></div> },
    { key: 'items', label: 'Item / Drawing', render: (r) => { const first = (Array.isArray(r.items) ? r.items : [])[0] || {}; return <div><p className="font-semibold">{first.description || '—'}</p><p className="text-[10.5px] text-slate-400">{first.drawingNo || first.partNo || ''} Rev {r.drawing_revision} · Qty {first.qty || 0} {first.uom || ''}</p></div>; } },
    { key: 'supplier_name', label: 'Subcontract / Supplier', render: (r) => r.supplier_name || 'In-house' },
    { key: 'quote_due_date', label: 'Quote Due', nowrap: true, render: (r) => formatDateShort(r.quote_due_date) },
    { key: 'status', label: 'Status', nowrap: true, render: (r) => <CrmStatusBadge status={r.status} /> },
    {
      key: '_actions',
      label: 'Actions',
      nowrap: true,
      render: (r) => (
        <div className="flex gap-1">
          {r.status === 'Open' && (
            <button type="button" onClick={() => sendFeasibility(r)} className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[10.5px] inline-flex items-center gap-0.5 cursor-pointer">
              Feasibility <ArrowRight className="h-3 w-3" />
            </button>
          )}
          <button type="button" onClick={() => setMetaTarget({ id: r.id, title: `${r.enq_no} (Rev ${r.drawing_revision})` })} className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer" title="Upload PDF / DWG / STEP drawing">
            <Paperclip className="h-3.5 w-3.5" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">Enquiries / RFQs</h1>
          <p className="text-xs text-slate-500">Captures drawings, specs &amp; quantities · Auto-creates Opportunity if left blank · Interlinked with live Raw Materials &amp; Suppliers</p>
        </div>
        <button type="button" onClick={() => setShowNew(true)} className="h-9 px-4 rounded-xl bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"><Plus className="h-3.5 w-3.5" /> New Enquiry</button>
      </div>

      <CrmDataTable storageKey="enquiries" rows={enquiries} columns={columns} loading={isLoading} exportName="crm-enquiries" />

      {showNew && (
        <CrmModal title="New Enquiry / RFQ" subtitle={`Auto number ${formatCrmNumberPreview('ENQ')}`} onClose={() => setShowNew(false)} maxWidth="max-w-4xl">
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1"><span className="font-bold">Customer *</span>
                <SearchableSelect value={form.customerId} onChange={(e) => setForm((p) => ({ ...p, customerId: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">
                  <option value="">Select customer</option>
                  {(bootstrap?.customers || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </SearchableSelect>
              </label>
              <label className="space-y-1"><span className="font-bold">Subcontract / Raw Material Supplier</span>
                <SearchableSelect value={form.supplierId} onChange={(e) => setForm((p) => ({ ...p, supplierId: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">
                  <option value="">In-house / Optional supplier</option>
                  {(bootstrap?.suppliers || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </SearchableSelect>
              </label>
              <label className="space-y-1"><span className="font-bold">Drawing Rev</span>
                <input value={form.drawingRevision} onChange={(e) => setForm((p) => ({ ...p, drawingRevision: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" />
              </label>
              <label className="space-y-1"><span className="font-bold">Quote Due Date</span>
                <input type="date" value={form.quoteDueDate} onChange={(e) => setForm((p) => ({ ...p, quoteDueDate: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" />
              </label>
              <label className="space-y-1"><span className="font-bold">Required Delivery Date</span>
                <input type="date" value={form.requiredDeliveryDate} onChange={(e) => setForm((p) => ({ ...p, requiredDeliveryDate: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" />
              </label>
              <label className="space-y-1"><span className="font-bold">Finish / Tolerance / Tests</span>
                <input value={form.finishToleranceTests} onChange={(e) => setForm((p) => ({ ...p, finishToleranceTests: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <h4 className="font-extrabold uppercase text-[10.5px] text-slate-500">Enquiry Line Items</h4>
                <button type="button" onClick={() => setForm((p) => ({ ...p, items: [...p.items, { ...EMPTY_ITEM }] }))} className="text-xs font-bold text-indigo-600 cursor-pointer">+ Add Line</button>
              </div>
              {form.items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-1 md:grid-cols-6 gap-2 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/50 dark:bg-slate-950/50">
                  <input placeholder="Item description *" value={item.description} onChange={(e) => setForm((p) => ({ ...p, items: p.items.map((x, i) => i === idx ? { ...x, description: e.target.value } : x) }))} className="md:col-span-2 h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                  <input placeholder="Part / Drawing #" value={item.drawingNo} onChange={(e) => setForm((p) => ({ ...p, items: p.items.map((x, i) => i === idx ? { ...x, drawingNo: e.target.value } : x) }))} className="h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                  <input list="crm-rm-list" placeholder="Material / Grade" value={item.materialName} onChange={(e) => setForm((p) => ({ ...p, items: p.items.map((x, i) => i === idx ? { ...x, materialName: e.target.value } : x) }))} className="h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                  <input type="number" placeholder="Qty" value={item.qty} onChange={(e) => setForm((p) => ({ ...p, items: p.items.map((x, i) => i === idx ? { ...x, qty: e.target.value } : x) }))} className="h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                  <div className="flex gap-1">
                    <input placeholder="UOM" value={item.uom} onChange={(e) => setForm((p) => ({ ...p, items: p.items.map((x, i) => i === idx ? { ...x, uom: e.target.value } : x) }))} className="w-full h-8 px-2 rounded-lg border bg-white dark:bg-slate-950" />
                    {form.items.length > 1 && <button type="button" onClick={() => setForm((p) => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))} className="text-rose-500 px-1 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>}
                  </div>
                </div>
              ))}
              <datalist id="crm-rm-list">{(bootstrap?.rawMaterials || []).map((rm) => <option key={rm.id} value={`${rm.name} (${rm.code})`} />)}</datalist>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNew(false)} className="h-9 px-4 rounded-xl border font-bold cursor-pointer">Cancel</button>
              <button type="button" onClick={() => createEnq.mutate()} disabled={createEnq.isPending} className="h-9 px-4 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Save Enquiry</button>
            </div>
          </div>
        </CrmModal>
      )}

      {metaTarget && <CrmNotesAttachmentsModal entityType="Enquiry" entityId={metaTarget.id} title={metaTarget.title} onClose={() => setMetaTarget(null)} />}
    </div>
  );
}
