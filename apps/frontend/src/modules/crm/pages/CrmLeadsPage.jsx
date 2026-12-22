import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import Swal from 'sweetalert2';
import {
  ArrowRightCircle,
  Ban,
  Paperclip,
  Plus,
  Upload,
  UserCheck,
} from 'lucide-react';
import { api } from '@/lib/axios';
import {
  CrmDataTable,
  CrmModal,
  CrmNotesAttachmentsModal,
  CrmStatusBadge,
} from '../components/CrmShared';
import { formatDateShort } from '../utils/crmUtils';

const EMPTY_LEAD = {
  companyName: '',
  contactPerson: '',
  phone: '',
  email: '',
  city: '',
  state: '',
  industry: 'Pumps',
  source: 'Trade fair',
  productInterest: '',
  ownerId: '',
  status: 'New',
  nextFollowUp: '',
  dropReason: '',
  notes: '',
};

export default function CrmLeadsPage({ bootstrap }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [statusFilter, setStatusFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [modalMode, setModalMode] = useState(null); // 'create' | 'edit'
  const [form, setForm] = useState(EMPTY_LEAD);
  const [activeId, setActiveId] = useState(null);
  const [convertTarget, setConvertTarget] = useState(null);
  const [convertForm, setConvertForm] = useState({ opportunityTitle: '', estimatedValue: '', expectedClose: '', existingCustomerId: '' });
  const [metaTarget, setMetaTarget] = useState(null);

  const dropdowns = bootstrap?.settings?.dropdowns || {};
  const industries = dropdowns.industries || ['Pumps', 'Valves', 'Automotive', 'Agriculture', 'Other'];
  const sources = dropdowns.sources || ['Trade fair', 'Website', 'Referral', 'Cold call', 'Portal'];
  const dropReasons = dropdowns.dropReasons || ['No need', 'Budget', 'No capability', 'Duplicate'];

  const { data: leads = [], isLoading } = useQuery({
    queryKey: ['crm-leads', statusFilter, sourceFilter],
    queryFn: async () => (await api.get('/crm/leads', { params: { status: statusFilter || undefined, source: sourceFilter || undefined } })).data,
  });

  const saveLead = useMutation({
    mutationFn: async () =>
      modalMode === 'edit'
        ? (await api.put(`/crm/leads/${activeId}`, form)).data
        : (await api.post('/crm/leads', form)).data,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['crm-leads'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
      setModalMode(null);
      if (res?.duplicateWarning?.length) {
        Swal.fire({
          icon: 'warning',
          title: 'Saved — Duplicate Warning',
          text: `Similar company already exists: ${res.duplicateWarning.map((d) => `${d.lead_no} (${d.company_name})`).join(', ')}`,
          confirmButtonColor: '#4f46e5',
        });
      } else {
        Swal.fire({ icon: 'success', title: modalMode === 'edit' ? 'Lead Updated' : 'Lead Created', timer: 1400, toast: true, position: 'top-end', showConfirmButton: false });
      }
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message }),
  });

  const convertLead = useMutation({
    mutationFn: async () => (await api.post(`/crm/leads/${convertTarget.id}/convert`, convertForm)).data,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['crm-leads'] });
      qc.invalidateQueries({ queryKey: ['crm-opportunities'] });
      qc.invalidateQueries({ queryKey: ['crm-customers'] });
      qc.invalidateQueries({ queryKey: ['crm-bootstrap'] });
      setConvertTarget(null);
      Swal.fire({
        icon: 'success',
        title: 'Lead Converted!',
        text: `Created/linked Customer & Opportunity ${res.oppNo}.`,
        confirmButtonText: 'Open Customer 360°',
        showCancelButton: true,
        confirmButtonColor: '#4f46e5',
      }).then((r) => {
        if (r.isConfirmed) navigate(`/crm/customers/${res.customerId}`);
      });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Convert Failed', text: err.response?.data?.message || err.message }),
  });

  const handleDrop = async (lead) => {
    const res = await Swal.fire({
      title: `Drop ${lead.lead_no}?`,
      input: 'select',
      inputOptions: Object.fromEntries(dropReasons.map((r) => [r, r])),
      inputPlaceholder: 'Select drop reason',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
    });
    if (!res.isConfirmed || !res.value) return;
    await api.put(`/crm/leads/${lead.id}`, { status: 'Dropped', dropReason: res.value });
    qc.invalidateQueries({ queryKey: ['crm-leads'] });
  };

  const handleExcelImport = async (file) => {
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws);
      const res = await api.post('/crm/leads/import', { rows });
      qc.invalidateQueries({ queryKey: ['crm-leads'] });
      Swal.fire({
        icon: 'success',
        title: `Imported ${res.data.imported} lead(s)`,
        text: res.data.skipped?.length ? `${res.data.skipped.length} row(s) skipped.` : 'All rows imported cleanly.',
      });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Import Failed', text: err.response?.data?.message || err.message });
    }
  };

  const openEdit = (row) => {
    setActiveId(row.id);
    setForm({
      companyName: row.company_name || '',
      contactPerson: row.contact_person || '',
      phone: row.phone || '',
      email: row.email || '',
      city: row.city || '',
      state: row.state || '',
      industry: row.industry || 'Other',
      source: row.source || 'Website',
      productInterest: row.product_interest || '',
      ownerId: row.owner_id || '',
      status: row.status || 'New',
      nextFollowUp: row.next_follow_up ? String(row.next_follow_up).slice(0, 10) : '',
      dropReason: row.drop_reason || '',
      notes: row.notes || '',
    });
    setModalMode('edit');
  };

  const columns = [
    { key: 'lead_no', label: 'Lead #', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{r.lead_no}</span> },
    { key: 'company_name', label: 'Company', render: (r) => <div><p className="font-bold text-slate-900 dark:text-white">{r.company_name}</p><p className="text-[10.5px] text-slate-400">{r.industry}</p></div> },
    { key: 'contact_person', label: 'Contact', render: (r) => <div><p className="font-semibold">{r.contact_person}</p><p className="text-[10.5px] text-slate-400">{r.phone || r.email || '—'}</p></div> },
    { key: 'city', label: 'City / State', render: (r) => [r.city, r.state].filter(Boolean).join(', ') || '—' },
    { key: 'source', label: 'Source', nowrap: true },
    { key: 'owner_name', label: 'Owner', nowrap: true, render: (r) => r.owner_name || '—' },
    { key: 'status', label: 'Status', nowrap: true, render: (r) => <CrmStatusBadge status={r.status} /> },
    { key: 'next_follow_up', label: 'Follow-up', nowrap: true, render: (r) => formatDateShort(r.next_follow_up) },
    {
      key: '_actions',
      label: 'Actions',
      nowrap: true,
      render: (r) => (
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <button type="button" onClick={() => openEdit(r)} className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 text-[10.5px] font-bold cursor-pointer">Edit</button>
          {!['Converted', 'Dropped'].includes(r.status) && (
            <>
              <button
                type="button"
                onClick={() => {
                  setConvertTarget(r);
                  setConvertForm({
                    opportunityTitle: `${r.company_name} — ${r.product_interest || 'Requirement'}`,
                    estimatedValue: '',
                    expectedClose: '',
                    existingCustomerId: '',
                  });
                }}
                className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-[10.5px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                title="Convert to Customer, Contact & Opportunity"
              >
                <ArrowRightCircle className="h-3 w-3" /> Convert
              </button>
              <button
                type="button"
                onClick={() => handleDrop(r)}
                className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                title="Drop lead"
              >
                <Ban className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setMetaTarget({ type: 'Lead', id: r.id, title: r.lead_no })}
            className="p-1 rounded-lg text-slate-400 hover:text-indigo-600 cursor-pointer"
            title="Notes & Attachments"
          >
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
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">Leads</h1>
          <p className="text-xs text-slate-500">Unqualified prospects · Convert creates Customer, Contact &amp; Opportunity keeping history</p>
        </div>
        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold cursor-pointer hover:border-indigo-400">
            <Upload className="h-3.5 w-3.5 text-emerald-600" /> Import Excel
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleExcelImport(f); e.target.value = ''; }} />
          </label>
          <button
            type="button"
            onClick={() => { setForm({ ...EMPTY_LEAD, ownerId: bootstrap?.currentUser?.id || '' }); setModalMode('create'); }}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> New Lead
          </button>
        </div>
      </div>

      <CrmDataTable
        storageKey="leads"
        rows={leads}
        columns={columns}
        loading={isLoading}
        exportName="crm-leads"
        emptyText="No leads yet. Click 'New Lead' or 'Import Excel' to begin."
        toolbarExtra={
          <>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold">
              <option value="">All Status</option>
              {['New', 'Contacted', 'Qualified', 'Converted', 'Dropped'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold">
              <option value="">All Sources</option>
              {sources.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </>
        }
      />

      {modalMode && (
        <CrmModal
          title={modalMode === 'edit' ? 'Edit Lead' : 'New Lead'}
          subtitle="Auto number LD-XXXX · Adding next follow-up auto-schedules an Activity"
          onClose={() => setModalMode(null)}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="space-y-1"><span className="font-bold text-slate-600 dark:text-slate-300">Company Name *</span>
              <input value={form.companyName} onChange={(e) => setForm((p) => ({ ...p, companyName: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            <label className="space-y-1"><span className="font-bold text-slate-600 dark:text-slate-300">Contact Person *</span>
              <input value={form.contactPerson} onChange={(e) => setForm((p) => ({ ...p, contactPerson: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            <label className="space-y-1"><span className="font-bold text-slate-600 dark:text-slate-300">Phone</span>
              <input value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" placeholder="One of phone / email required" />
            </label>
            <label className="space-y-1"><span className="font-bold text-slate-600 dark:text-slate-300">Email</span>
              <input type="email" value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            <label className="space-y-1"><span className="font-bold text-slate-600 dark:text-slate-300">City</span>
              <input value={form.city} onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            <label className="space-y-1"><span className="font-bold text-slate-600 dark:text-slate-300">State</span>
              <select value={form.state} onChange={(e) => setForm((p) => ({ ...p, state: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Select state</option>
                {(bootstrap?.states || []).map((s) => <option key={s.code} value={s.name}>{s.name}</option>)}
              </select>
            </label>
            <label className="space-y-1"><span className="font-bold text-slate-600 dark:text-slate-300">Industry</span>
              <select value={form.industry} onChange={(e) => setForm((p) => ({ ...p, industry: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                {industries.map((i) => <option key={i} value={i}>{i}</option>)}
              </select>
            </label>
            <label className="space-y-1"><span className="font-bold text-slate-600 dark:text-slate-300">Source</span>
              <select value={form.source} onChange={(e) => setForm((p) => ({ ...p, source: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                {sources.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="space-y-1"><span className="font-bold text-slate-600 dark:text-slate-300">Product Interest</span>
              <input value={form.productInterest} onChange={(e) => setForm((p) => ({ ...p, productInterest: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            <label className="space-y-1"><span className="font-bold text-slate-600 dark:text-slate-300">Owner</span>
              <select value={form.ownerId} onChange={(e) => setForm((p) => ({ ...p, ownerId: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Assign owner</option>
                {(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </label>
            <label className="space-y-1"><span className="font-bold text-slate-600 dark:text-slate-300">Status</span>
              <select value={form.status} onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                {['New', 'Contacted', 'Qualified', 'Dropped'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="space-y-1"><span className="font-bold text-slate-600 dark:text-slate-300">Next Follow-up</span>
              <input type="date" value={form.nextFollowUp} onChange={(e) => setForm((p) => ({ ...p, nextFollowUp: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            {form.status === 'Dropped' && (
              <label className="space-y-1 md:col-span-2"><span className="font-bold text-rose-600">Drop Reason *</span>
                <select value={form.dropReason} onChange={(e) => setForm((p) => ({ ...p, dropReason: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-rose-300 bg-white dark:bg-slate-950">
                  <option value="">Select reason</option>
                  {dropReasons.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
            )}
            <label className="space-y-1 md:col-span-2"><span className="font-bold text-slate-600 dark:text-slate-300">Notes</span>
              <textarea rows={2} value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setModalMode(null)} className="h-9 px-4 rounded-xl border border-slate-200 font-bold cursor-pointer">Cancel</button>
            <button type="button" onClick={() => saveLead.mutate()} disabled={saveLead.isPending} className="h-9 px-5 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">
              {saveLead.isPending ? 'Saving...' : 'Save Lead'}
            </button>
          </div>
        </CrmModal>
      )}

      {convertTarget && (
        <CrmModal
          title={`Convert Lead ${convertTarget.lead_no}`}
          subtitle="Creates Customer (or links existing), Primary Contact, and Opportunity"
          onClose={() => setConvertTarget(null)}
          maxWidth="max-w-lg"
        >
          <div className="space-y-3">
            <label className="block space-y-1"><span className="font-bold">Link Existing Customer (optional)</span>
              <select value={convertForm.existingCustomerId} onChange={(e) => setConvertForm((p) => ({ ...p, existingCustomerId: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Create new Customer: {convertTarget.company_name}</option>
                {(bootstrap?.customers || []).map((c) => <option key={c.id} value={c.id}>{c.name} {c.gstin ? `(${c.gstin})` : ''}</option>)}
              </select>
            </label>
            <label className="block space-y-1"><span className="font-bold">Opportunity Title *</span>
              <input value={convertForm.opportunityTitle} onChange={(e) => setConvertForm((p) => ({ ...p, opportunityTitle: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1"><span className="font-bold">Estimated Value (₹)</span>
                <input type="number" value={convertForm.estimatedValue} onChange={(e) => setConvertForm((p) => ({ ...p, estimatedValue: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </label>
              <label className="block space-y-1"><span className="font-bold">Expected Close</span>
                <input type="date" value={convertForm.expectedClose} onChange={(e) => setConvertForm((p) => ({ ...p, expectedClose: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </label>
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setConvertTarget(null)} className="h-9 px-4 rounded-xl border border-slate-200 font-bold cursor-pointer">Cancel</button>
              <button type="button" onClick={() => convertLead.mutate()} disabled={convertLead.isPending} className="h-9 px-4 rounded-xl bg-emerald-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer">
                <UserCheck className="h-3.5 w-3.5" /> {convertLead.isPending ? 'Converting...' : 'Convert Now'}
              </button>
            </div>
          </div>
        </CrmModal>
      )}

      {metaTarget && (
        <CrmNotesAttachmentsModal entityType={metaTarget.type} entityId={metaTarget.id} title={metaTarget.title} onClose={() => setMetaTarget(null)} />
      )}
    </div>
  );
}
