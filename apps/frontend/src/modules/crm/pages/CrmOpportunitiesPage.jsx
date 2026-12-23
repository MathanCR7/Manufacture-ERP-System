import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Columns3, Edit3, List, MapPin, Paperclip, Plus } from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import {
  CrmDataTable,
  CrmModal,
  CrmNotesAttachmentsModal,
  CrmStatusBadge,
} from '../components/CrmShared';
import {
  CrmLocationPickerModal,
  CrmRecordsMapView,
} from '../components/CrmLocationPickerModal';
import { formatDateShort, formatINR } from '../utils/crmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const DEFAULT_STAGES = [
  { key: 'Qualification', probability: 10, color: '#64748b' },
  { key: 'Feasibility', probability: 25, color: '#0284c7' },
  { key: 'Quotation sent', probability: 50, color: '#6366f1' },
  { key: 'Negotiation', probability: 75, color: '#f59e0b' },
  { key: 'Won', probability: 100, color: '#10b981' },
  { key: 'Lost', probability: 0, color: '#ef4444' },
];

const EMPTY_FORM = {
  id: '',
  customerId: '',
  title: '',
  value: '',
  stage: 'Qualification',
  expectedClose: '',
  region: '',
  productGroup: '',
  competitor: '',
  addressLine: '',
  city: '',
  state: '',
  country: 'India',
  zipCode: '',
  latitude: '',
  longitude: '',
  notes: '',
};

export default function CrmOpportunitiesPage({ bootstrap }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [view, setView] = useState('kanban'); // 'kanban' | 'list' | 'map'
  const [showModal, setShowModal] = useState(false);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [metaTarget, setMetaTarget] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const stages = Array.isArray(bootstrap?.settings?.stages) && bootstrap.settings.stages.length > 0 ? bootstrap.settings.stages : DEFAULT_STAGES;
  const lostReasons = bootstrap?.settings?.dropdowns?.lostReasons || ['Price', 'Lead time', 'Quality', 'Cancelled', 'Other'];

  const { data: opps = [], isLoading } = useQuery({
    queryKey: ['crm-opportunities'],
    queryFn: async () => (await api.get('/crm/opportunities')).data,
  });

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const openEdit = (opp) => {
    setForm({
      id: opp.id,
      customerId: opp.customer_id || '',
      title: opp.title || '',
      value: opp.value ?? '',
      stage: opp.stage || 'Qualification',
      expectedClose: opp.expected_close ? String(opp.expected_close).slice(0, 10) : '',
      region: opp.region || '',
      productGroup: opp.product_group || '',
      competitor: opp.competitor || '',
      addressLine: opp.address_line || '',
      city: opp.city || '',
      state: opp.state || '',
      country: opp.country || 'India',
      zipCode: opp.zip_code || '',
      latitude: opp.latitude ?? '',
      longitude: opp.longitude ?? '',
      notes: opp.notes || '',
    });
    setShowModal(true);
  };

  const saveOpp = useMutation({
    mutationFn: async () => {
      const payload = {
        customerId: form.customerId,
        title: form.title,
        value: form.value,
        stage: form.stage,
        expectedClose: form.expectedClose,
        region: form.region,
        productGroup: form.productGroup,
        competitor: form.competitor,
        addressLine: form.addressLine,
        city: form.city,
        state: form.state,
        country: form.country,
        zipCode: form.zipCode,
        latitude: form.latitude === '' ? null : form.latitude,
        longitude: form.longitude === '' ? null : form.longitude,
        notes: form.notes,
      };
      if (form.id) {
        return (await api.put(`/crm/opportunities/${form.id}`, payload)).data;
      }
      return (await api.post('/crm/opportunities', payload)).data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-opportunities'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
      setShowModal(false);
      setForm(EMPTY_FORM);
      Swal.fire({
        icon: 'success',
        title: form.id ? 'Deal Updated' : 'Opportunity Created',
        timer: 1200,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message }),
  });

  const moveStage = async (opp, nextStage) => {
    if (opp.stage === nextStage) return;
    let lostReason;
    if (nextStage === 'Lost') {
      const res = await Swal.fire({
        title: `Mark ${opp.opp_no} Lost`,
        input: 'select',
        inputOptions: Object.fromEntries(lostReasons.map((r) => [r, r])),
        inputPlaceholder: 'Select lost reason',
        showCancelButton: true,
        confirmButtonColor: '#e11d48',
      });
      if (!res.isConfirmed || !res.value) return;
      lostReason = res.value;
    }
    try {
      await api.put(`/crm/opportunities/${opp.id}`, { stage: nextStage, lostReason });
      qc.invalidateQueries({ queryKey: ['crm-opportunities'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Update Failed', text: err.response?.data?.message || err.message });
    }
  };

  const columns = [
    { key: 'opp_no', label: 'Opp #', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-600">{r.opp_no}</span> },
    { key: 'customer_name', label: 'Customer' },
    {
      key: 'title',
      label: 'Title',
      render: (r) => (
        <button type="button" onClick={() => openEdit(r)} className="font-bold text-blue-600 dark:text-blue-400 hover:underline text-left cursor-pointer">
          {r.title}
        </button>
      ),
    },
    { key: 'value', label: 'Value', align: 'right', render: (r) => formatINR(r.value) },
    { key: 'probability', label: 'Prob %', align: 'right', render: (r) => `${r.probability}%` },
    { key: 'weighted_value', label: 'Weighted', align: 'right', render: (r) => formatINR(r.weighted_value) },
    { key: 'stage', label: 'Stage', nowrap: true, render: (r) => <CrmStatusBadge status={r.stage} /> },
    {
      key: 'address_line',
      label: 'Location',
      render: (r) => {
        const text = r.address_line || [r.city, r.state].filter(Boolean).join(', ');
        if (!text) return '—';
        const hasPin = r.latitude !== null && r.latitude !== undefined && r.longitude !== null && r.longitude !== undefined;
        return (
          <button
            type="button"
            onClick={() => openEdit(r)}
            className="inline-flex items-center gap-1 text-left text-blue-600 dark:text-blue-400 hover:underline max-w-[180px] cursor-pointer"
          >
            <MapPin className={`h-3.5 w-3.5 shrink-0 ${hasPin ? 'text-rose-500' : 'text-slate-400'}`} />
            <span className="truncate">{text}</span>
          </button>
        );
      },
    },
    { key: 'expected_close', label: 'Expected Close', nowrap: true, render: (r) => formatDateShort(r.expected_close) },
    {
      key: '_actions',
      label: 'Actions',
      nowrap: true,
      render: (r) => (
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => openEdit(r)} className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer">
            <Edit3 className="h-3 w-3" /> Edit
          </button>
          <button type="button" onClick={() => navigate(`/crm/enquiries?oppId=${r.id}&customerId=${r.customer_id}`)} className="px-2 py-1 rounded-lg bg-sky-50 text-sky-700 text-[10.5px] font-bold cursor-pointer">Enquiry</button>
          <button type="button" onClick={() => setMetaTarget({ id: r.id, title: r.opp_no })} className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"><Paperclip className="h-3.5 w-3.5" /></button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">Opportunities / Deals</h1>
          <p className="text-xs text-slate-500">Drag cards between stages on Kanban · Click Map to visualize deals with directions</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
            <button type="button" onClick={() => setView('kanban')} className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${view === 'kanban' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}><Columns3 className="h-3.5 w-3.5" /> Kanban</button>
            <button type="button" onClick={() => setView('list')} className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${view === 'list' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}><List className="h-3.5 w-3.5" /> List</button>
            <button type="button" onClick={() => setView('map')} className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${view === 'map' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}><MapPin className="h-3.5 w-3.5" /> Map</button>
          </div>
          <button type="button" onClick={openCreate} className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"><Plus className="h-3.5 w-3.5" /> New Deal</button>
        </div>
      </div>

      {view === 'map' ? (
        <CrmRecordsMapView
          entityLabel="Deal"
          records={opps.map((o) => ({
            id: o.id,
            name: o.title,
            subtitle: `${o.opp_no} · ${o.stage}`,
            addressLabel: 'Deal Location',
            address: o.address_line || [o.city, o.state, o.zip_code ? `Pin-${o.zip_code}` : ''].filter(Boolean).join(', '),
            infoRows: [
              { label: 'Deal Owner', value: o.owner_name || '—' },
              { label: 'Account', value: o.customer_name || '—' },
              { label: 'Stage', value: `${o.stage} (${o.probability}%)` },
              { label: 'Deal Value', value: formatINR(o.value) },
              { label: 'Expected Close', value: formatDateShort(o.expected_close) },
            ],
            lat: o.latitude,
            lng: o.longitude,
            raw: o,
          }))}
          onSelect={(o) => openEdit(o)}
        />
      ) : view === 'kanban' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3">
          {stages.map((st) => {
            const stKey = st.key || st.label;
            const cards = opps.filter((o) => String(o.stage).toLowerCase() === String(stKey).toLowerCase());
            const totalVal = cards.reduce((s, o) => s + Number(o.value || 0), 0);
            return (
              <div
                key={stKey}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  const dragged = opps.find((o) => o.id === dragId);
                  if (dragged) moveStage(dragged, stKey);
                  setDragId(null);
                }}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-2.5 flex flex-col gap-2 min-h-[260px]"
              >
                <div className="flex items-center justify-between px-1 pb-1.5 border-b border-slate-200/70 dark:border-slate-800">
                  <div>
                    <p className="text-xs font-extrabold text-slate-800 dark:text-white flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full" style={{ background: st.color || '#6366f1' }} />
                      {st.label || stKey}
                    </p>
                    <p className="text-[10px] text-slate-500">{st.probability}% · {formatINR(totalVal)}</p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 text-[10px] font-bold">{cards.length}</span>
                </div>
                <div className="space-y-2 flex-1">
                  {cards.map((o) => (
                    <div
                      key={o.id}
                      draggable
                      onDragStart={() => setDragId(o.id)}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-2.5 shadow-2xs cursor-grab active:cursor-grabbing hover:border-blue-400 transition-all text-xs space-y-1.5"
                    >
                      <div className="flex justify-between items-center">
                        <span className="font-mono text-[10px] font-bold text-indigo-600">{o.opp_no}</span>
                        <span className="text-[10px] text-slate-400">{formatDateShort(o.expected_close)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => openEdit(o)}
                        className="font-bold text-slate-900 dark:text-white hover:text-blue-600 leading-tight text-left cursor-pointer"
                      >
                        {o.title}
                      </button>
                      <p className="text-[11px] text-slate-500 truncate">{o.customer_name}</p>
                      {(o.address_line || o.city) && (
                        <p className="text-[10.5px] text-blue-600 dark:text-blue-400 inline-flex items-center gap-1 truncate max-w-full">
                          <MapPin className="h-3 w-3 text-rose-500 shrink-0" />
                          <span className="truncate">{o.city || o.address_line}</span>
                        </p>
                      )}
                      <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
                        <span className="font-black text-slate-900 dark:text-white">{formatINR(o.value)}</span>
                        <span className="text-[10px] text-emerald-600 font-semibold">W: {formatINR(o.weighted_value)}</span>
                      </div>
                    </div>
                  ))}
                  {cards.length === 0 && <p className="text-[11px] text-slate-400 text-center py-6">Drop deals here</p>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <CrmDataTable storageKey="opportunities" rows={opps} columns={columns} loading={isLoading} exportName="crm-opportunities" />
      )}

      {showModal && (
        <CrmModal
          title={form.id ? 'Edit Opportunity / Deal' : 'New Opportunity / Deal'}
          subtitle={form.id ? 'Update deal details, stage, or map location' : 'Auto number OPP-XXXX'}
          onClose={() => setShowModal(false)}
          maxWidth="max-w-xl"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="md:col-span-2 space-y-1"><span className="font-bold">Customer *</span>
              <SearchableSelect value={form.customerId} onChange={(e) => setForm((p) => ({ ...p, customerId: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Select live ERP customer</option>
                {(bootstrap?.customers || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </SearchableSelect>
            </label>
            <label className="md:col-span-2 space-y-1"><span className="font-bold">Title *</span>
              <input value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} placeholder="e.g. Pump Housing Bracket — 5,000 pcs" className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            <label className="space-y-1"><span className="font-bold">Value (₹)</span>
              <input type="number" value={form.value} onChange={(e) => setForm((p) => ({ ...p, value: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            <label className="space-y-1"><span className="font-bold">Stage</span>
              <SearchableSelect value={form.stage} onChange={(e) => setForm((p) => ({ ...p, stage: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                {stages.map((s) => <option key={s.key} value={s.key}>{s.label || s.key} ({s.probability}%)</option>)}
              </SearchableSelect>
            </label>
            <label className="space-y-1"><span className="font-bold">Expected Close</span>
              <input type="date" value={form.expectedClose} onChange={(e) => setForm((p) => ({ ...p, expectedClose: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            <label className="space-y-1"><span className="font-bold">Competitor</span>
              <input value={form.competitor} onChange={(e) => setForm((p) => ({ ...p, competitor: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            <div className="md:col-span-2 space-y-1">
              <span className="font-bold block">Deal Location (Map)</span>
              <div className="flex items-center gap-2">
                <input
                  value={form.addressLine}
                  onChange={(e) => setForm((p) => ({ ...p, addressLine: e.target.value }))}
                  onClick={() => !form.addressLine && setShowMapPicker(true)}
                  placeholder="Enter Location or click Locate on Map..."
                  className="flex-1 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => setShowMapPicker(true)}
                  className="h-9 px-3 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 hover:bg-blue-100"
                >
                  <MapPin className="h-3.5 w-3.5 text-rose-500" /> Locate on Map
                </button>
              </div>
              {form.latitude !== '' && form.longitude !== '' && (
                <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                  Pinned: {Number(form.latitude).toFixed(6)}, {Number(form.longitude).toFixed(6)}
                  {form.city ? ` · ${form.city}` : ''}
                </p>
              )}
            </div>
            <label className="md:col-span-2 space-y-1"><span className="font-bold">Notes</span>
              <textarea rows={2} value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setShowModal(false)} className="h-9 px-4 rounded-xl border font-bold cursor-pointer">Cancel</button>
            <button type="button" onClick={() => saveOpp.mutate()} disabled={saveOpp.isPending} className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer">
              {saveOpp.isPending ? 'Saving...' : form.id ? 'Update Deal' : 'Save Deal'}
            </button>
          </div>
        </CrmModal>
      )}

      {showMapPicker && (
        <CrmLocationPickerModal
          title="Locate Deal on Map"
          initialValue={{
            formattedAddress: form.addressLine,
            city: form.city,
            state: form.state,
            country: form.country,
            zipCode: form.zipCode,
            lat: form.latitude,
            lng: form.longitude,
          }}
          onConfirm={(loc) => {
            setForm((p) => ({
              ...p,
              addressLine: loc.formattedAddress || p.addressLine,
              city: loc.city || p.city,
              state: loc.state || p.state,
              country: loc.country || p.country || 'India',
              zipCode: loc.zipCode || p.zipCode,
              latitude: loc.lat ?? p.latitude,
              longitude: loc.lng ?? p.longitude,
            }));
            setShowMapPicker(false);
          }}
          onClose={() => setShowMapPicker(false)}
        />
      )}

      {metaTarget && <CrmNotesAttachmentsModal entityType="Opportunity" entityId={metaTarget.id} title={metaTarget.title} onClose={() => setMetaTarget(null)} />}
    </div>
  );
}
