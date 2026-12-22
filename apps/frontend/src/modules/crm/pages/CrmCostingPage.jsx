import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import { CrmDataTable, CrmModal, CrmStatusBadge } from '../components/CrmShared';
import { formatINR } from '../utils/crmUtils';

export default function CrmCostingPage({ bootstrap }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    enquiryId: '',
    feasible: 'Yes',
    orderQty: 1000,
    bomLines: [{ material: '', weight: 1, scrapPct: 5, rate: 0 }],
    routingLines: [{ operation: '', machine: '', cycleTimeMin: 10, hourlyRate: 400 }],
    finishingCost: 0,
    toolingCost: 0,
    toolingMode: 'Amortized',
    overheadCost: 0,
    packingCost: 0,
    capacityCheck: 'Available',
    leadTimeDays: 30,
  });

  const { data: costings = [], isLoading } = useQuery({
    queryKey: ['crm-costings'],
    queryFn: async () => (await api.get('/crm/costings')).data,
  });
  const { data: enquiries = [] } = useQuery({
    queryKey: ['crm-enquiries'],
    queryFn: async () => (await api.get('/crm/enquiries')).data,
  });

  const saveCosting = useMutation({
    mutationFn: async (approvalStatus) =>
      editing
        ? (await api.put(`/crm/costings/${editing.id}`, { ...form, approvalStatus })).data
        : (await api.post('/crm/costings', form)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-costings'] });
      setEditing(null);
      Swal.fire({ icon: 'success', title: 'Costing Saved', timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message }),
  });

  const openEditor = (row) => {
    setEditing(row);
    setForm({
      enquiryId: row.enquiry_id,
      feasible: row.feasible || 'Yes',
      orderQty: Number(row.order_qty || 1),
      bomLines: Array.isArray(row.bom_lines) && row.bom_lines.length ? row.bom_lines : [{ material: '', weight: 1, scrapPct: 5, rate: 0 }],
      routingLines: Array.isArray(row.routing_lines) && row.routing_lines.length ? row.routing_lines : [{ operation: '', machine: '', cycleTimeMin: 10, hourlyRate: 400 }],
      finishingCost: Number(row.finishing_cost || 0),
      toolingCost: Number(row.tooling_cost || 0),
      toolingMode: row.tooling_mode || 'Amortized',
      overheadCost: Number(row.overhead_cost || 0),
      packingCost: Number(row.packing_cost || 0),
      capacityCheck: row.capacity_check || 'Available',
      leadTimeDays: Number(row.lead_time_days || 30),
    });
  };

  const matCost = form.bomLines.reduce((s, l) => s + Number(l.weight || 0) * (1 + Number(l.scrapPct || 0) / 100) * Number(l.rate || 0), 0);
  const machCost = form.routingLines.reduce((s, l) => s + (Number(l.cycleTimeMin || 0) / 60) * Number(l.hourlyRate || 0), 0);
  const toolPerPc = form.toolingMode === 'Amortized' ? Number(form.toolingCost || 0) / Math.max(1, Number(form.orderQty || 1)) : 0;
  const totalPerPc = matCost + machCost + Number(form.finishingCost || 0) + toolPerPc + Number(form.overheadCost || 0) + Number(form.packingCost || 0);

  const columns = [
    { key: 'costing_no', label: 'Costing #', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-600">{r.costing_no}</span> },
    { key: 'enq_no', label: 'Enquiry', nowrap: true },
    { key: 'customer_name', label: 'Customer' },
    { key: 'feasible', label: 'Feasible', nowrap: true, render: (r) => <CrmStatusBadge status={r.feasible === 'Yes' ? 'Approved' : r.feasible} /> },
    { key: 'capacity_check', label: 'Capacity', nowrap: true },
    { key: 'total_cost_per_piece', label: 'Cost / pc', align: 'right', render: (r) => <span className="font-black">{formatINR(r.total_cost_per_piece, 2)}</span> },
    { key: 'lead_time_days', label: 'Lead Time', align: 'right', render: (r) => `${r.lead_time_days}d` },
    { key: 'approval_status', label: 'Approval', nowrap: true, render: (r) => <CrmStatusBadge status={r.approval_status} /> },
    {
      key: '_actions',
      label: 'Actions',
      nowrap: true,
      render: (r) => (
        <div className="flex gap-1">
          <button type="button" onClick={() => openEditor(r)} className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10.5px] font-bold cursor-pointer">Open</button>
          {r.approval_status !== 'Approved' && (
            <button type="button" onClick={async () => { await api.put(`/crm/costings/${r.id}`, { approvalStatus: 'Approved' }); qc.invalidateQueries({ queryKey: ['crm-costings'] }); }} className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[10.5px] font-bold inline-flex items-center gap-0.5 cursor-pointer"><CheckCircle2 className="h-3 w-3" /> Approve</button>
          )}
          {r.approval_status !== 'Returned' && (
            <button type="button" onClick={async () => { const res = await Swal.fire({ title: 'Return Comment', input: 'text', showCancelButton: true }); if (res.isConfirmed) { await api.put(`/crm/costings/${r.id}`, { approvalStatus: 'Returned', returnComment: res.value }); qc.invalidateQueries({ queryKey: ['crm-costings'] }); } }} className="p-1 text-rose-500 cursor-pointer" title="Return with comment"><RotateCcw className="h-3.5 w-3.5" /></button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">Feasibility &amp; Costing</h1>
          <p className="text-xs text-slate-500">BOM (live Raw Materials) + Process Routing + Tooling + Overhead · Only Approved costings can feed Quotations</p>
        </div>
        <button type="button" onClick={() => setEditing({ isNew: true })} className="h-9 px-4 rounded-xl bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"><Plus className="h-3.5 w-3.5" /> New Costing</button>
      </div>

      <CrmDataTable storageKey="costings" rows={costings} columns={columns} loading={isLoading} exportName="crm-costings" />

      {editing && (
        <CrmModal title={editing.isNew ? 'New Costing Sheet' : `Costing ${editing.costing_no}`} subtitle={`Live Computed Total: ${formatINR(totalPerPc, 2)} / piece`} onClose={() => setEditing(null)} maxWidth="max-w-4xl">
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {editing.isNew && (
                <label className="col-span-2 space-y-1"><span className="font-bold">Enquiry *</span>
                  <select value={form.enquiryId} onChange={(e) => setForm((p) => ({ ...p, enquiryId: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">
                    <option value="">Select enquiry</option>
                    {enquiries.map((e) => <option key={e.id} value={e.id}>{e.enq_no} · {e.customer_name}</option>)}
                  </select>
                </label>
              )}
              <label className="space-y-1"><span className="font-bold">Feasible</span>
                <select value={form.feasible} onChange={(e) => setForm((p) => ({ ...p, feasible: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">
                  {['Yes', 'Yes with deviation', 'No'].map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </label>
              <label className="space-y-1"><span className="font-bold">Capacity Check</span>
                <select value={form.capacityCheck} onChange={(e) => setForm((p) => ({ ...p, capacityCheck: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">
                  {['Available', 'Needs extra shift', 'Not available'].map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </label>
              <label className="space-y-1"><span className="font-bold">Order Qty</span><input type="number" value={form.orderQty} onChange={(e) => setForm((p) => ({ ...p, orderQty: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
              <label className="space-y-1"><span className="font-bold">Lead Time (days)</span><input type="number" value={form.leadTimeDays} onChange={(e) => setForm((p) => ({ ...p, leadTimeDays: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            </div>

            {/* BOM */}
            <div className="space-y-2">
              <div className="flex justify-between"><h4 className="font-bold uppercase text-[10.5px] text-slate-500">Bill of Material ({formatINR(matCost, 2)}/pc)</h4>
                <button type="button" onClick={() => setForm((p) => ({ ...p, bomLines: [...p.bomLines, { material: '', weight: 1, scrapPct: 0, rate: 0 }] }))} className="text-indigo-600 font-bold cursor-pointer">+ Add RM</button>
              </div>
              {form.bomLines.map((l, idx) => (
                <div key={idx} className="grid grid-cols-5 gap-2">
                  <input list="crm-cost-rm" placeholder="Material" value={l.material} onChange={(e) => {
                    const rm = (bootstrap?.rawMaterials || []).find((r) => r.name === e.target.value);
                    setForm((p) => ({ ...p, bomLines: p.bomLines.map((x, i) => i === idx ? { ...x, material: e.target.value, rate: rm ? rm.rate : x.rate } : x) }));
                  }} className="col-span-2 h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                  <input type="number" placeholder="Wt" value={l.weight} onChange={(e) => setForm((p) => ({ ...p, bomLines: p.bomLines.map((x, i) => i === idx ? { ...x, weight: e.target.value } : x) }))} className="h-8 px-2 rounded-lg border bg-white dark:bg-slate-950" />
                  <input type="number" placeholder="Scrap %" value={l.scrapPct} onChange={(e) => setForm((p) => ({ ...p, bomLines: p.bomLines.map((x, i) => i === idx ? { ...x, scrapPct: e.target.value } : x) }))} className="h-8 px-2 rounded-lg border bg-white dark:bg-slate-950" />
                  <div className="flex gap-1"><input type="number" placeholder="Rate ₹" value={l.rate} onChange={(e) => setForm((p) => ({ ...p, bomLines: p.bomLines.map((x, i) => i === idx ? { ...x, rate: e.target.value } : x) }))} className="w-full h-8 px-2 rounded-lg border bg-white dark:bg-slate-950" />
                    {form.bomLines.length > 1 && <button type="button" onClick={() => setForm((p) => ({ ...p, bomLines: p.bomLines.filter((_, i) => i !== idx) }))} className="text-rose-500 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>}
                  </div>
                </div>
              ))}
              <datalist id="crm-cost-rm">{(bootstrap?.rawMaterials || []).map((r) => <option key={r.id} value={r.name} />)}</datalist>
            </div>

            {/* Process Routing */}
            <div className="space-y-2">
              <div className="flex justify-between"><h4 className="font-bold uppercase text-[10.5px] text-slate-500">Process Routing ({formatINR(machCost, 2)}/pc)</h4>
                <button type="button" onClick={() => setForm((p) => ({ ...p, routingLines: [...p.routingLines, { operation: '', machine: '', cycleTimeMin: 10, hourlyRate: 400 }] }))} className="text-indigo-600 font-bold cursor-pointer">+ Add Op</button>
              </div>
              {form.routingLines.map((l, idx) => (
                <div key={idx} className="grid grid-cols-4 gap-2">
                  <input placeholder="Operation" value={l.operation} onChange={(e) => setForm((p) => ({ ...p, routingLines: p.routingLines.map((x, i) => i === idx ? { ...x, operation: e.target.value } : x) }))} className="h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                  <input placeholder="Machine" value={l.machine} onChange={(e) => setForm((p) => ({ ...p, routingLines: p.routingLines.map((x, i) => i === idx ? { ...x, machine: e.target.value } : x) }))} className="h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                  <input type="number" placeholder="Cycle min" value={l.cycleTimeMin} onChange={(e) => setForm((p) => ({ ...p, routingLines: p.routingLines.map((x, i) => i === idx ? { ...x, cycleTimeMin: e.target.value } : x) }))} className="h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                  <input type="number" placeholder="₹/hr" value={l.hourlyRate} onChange={(e) => setForm((p) => ({ ...p, routingLines: p.routingLines.map((x, i) => i === idx ? { ...x, hourlyRate: e.target.value } : x) }))} className="h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-950" />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <label className="space-y-1"><span className="font-bold">Finishing ₹/pc</span><input type="number" value={form.finishingCost} onChange={(e) => setForm((p) => ({ ...p, finishingCost: e.target.value }))} className="w-full h-9 px-2.5 rounded-xl border bg-white dark:bg-slate-950" /></label>
              <label className="space-y-1"><span className="font-bold">Tooling ₹</span><input type="number" value={form.toolingCost} onChange={(e) => setForm((p) => ({ ...p, toolingCost: e.target.value }))} className="w-full h-9 px-2.5 rounded-xl border bg-white dark:bg-slate-950" /></label>
              <label className="space-y-1"><span className="font-bold">Tooling Mode</span><select value={form.toolingMode} onChange={(e) => setForm((p) => ({ ...p, toolingMode: e.target.value }))} className="w-full h-9 px-2.5 rounded-xl border bg-white dark:bg-slate-950"><option value="Amortized">Amortized</option><option value="Separate">Separate</option></select></label>
              <label className="space-y-1"><span className="font-bold">Overhead ₹/pc</span><input type="number" value={form.overheadCost} onChange={(e) => setForm((p) => ({ ...p, overheadCost: e.target.value }))} className="w-full h-9 px-2.5 rounded-xl border bg-white dark:bg-slate-950" /></label>
              <label className="space-y-1"><span className="font-bold">Packing ₹/pc</span><input type="number" value={form.packingCost} onChange={(e) => setForm((p) => ({ ...p, packingCost: e.target.value }))} className="w-full h-9 px-2.5 rounded-xl border bg-white dark:bg-slate-950" /></label>
            </div>

            <div className="flex flex-wrap justify-between items-center gap-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 p-3">
              <span className="font-bold text-indigo-800 dark:text-indigo-200">Total Cost / Piece: <span className="text-lg font-black">{formatINR(totalPerPc, 2)}</span></span>
              <div className="flex gap-2">
                <button type="button" onClick={() => saveCosting.mutate('Draft')} className="h-9 px-3 rounded-xl border border-slate-300 bg-white dark:bg-slate-900 font-bold cursor-pointer">Save Draft</button>
                {!editing.isNew && <button type="button" onClick={() => saveCosting.mutate('Submitted')} className="h-9 px-3 rounded-xl bg-sky-600 text-white font-bold cursor-pointer">Submit</button>}
                {!editing.isNew && <button type="button" onClick={() => saveCosting.mutate('Approved')} className="h-9 px-4 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">Approve</button>}
              </div>
            </div>
          </div>
        </CrmModal>
      )}
    </div>
  );
}
