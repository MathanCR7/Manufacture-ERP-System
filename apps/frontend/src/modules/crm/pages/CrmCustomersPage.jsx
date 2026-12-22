import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  ExternalLink,
  Handshake,
  MapPin,
  Paperclip,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import {
  CrmDataTable,
  CrmKpiCard,
  CrmModal,
  CrmNotesAttachmentsModal,
  CrmStatusBadge,
} from '../components/CrmShared';
import { formatDateShort, formatINR } from '../utils/crmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const TABS_360 = [
  'Overview',
  'Contacts',
  'Addresses',
  'Opportunities',
  'Quotations',
  'Orders',
  'Dispatches & Invoices',
  'Complaints',
  'Activities',
  'Files & Suppliers',
];

function Customer360View({ customerId, bootstrap }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState('Overview');
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const [showAddressModal, setShowAddressModal] = useState(false);
  const [showFilesModal, setShowFilesModal] = useState(false);

  const [profileForm, setProfileForm] = useState({ pan: '', paymentTerms: '30 days', crmStatus: 'Active', region: '', industry: '' });
  const [contactForm, setContactForm] = useState({ name: '', role: '', phone: '', email: '', isPrimary: false });
  const [addrForm, setAddrForm] = useState({ plantName: '', addressType: 'Ship-to', line1: '', line2: '', line3: '', city: '', state: '', gstin: '' });

  const { data, isLoading } = useQuery({
    queryKey: ['crm-customer-360', customerId],
    queryFn: async () => (await api.get(`/crm/customers/${customerId}/360`)).data,
  });

  const saveProfile = useMutation({
    mutationFn: async () => (await api.put(`/crm/customers/${customerId}/profile`, profileForm)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-customer-360', customerId] });
      qc.invalidateQueries({ queryKey: ['crm-customers'] });
      setShowProfileModal(false);
      Swal.fire({ icon: 'success', title: 'CRM Profile Saved', timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
    },
  });

  const addContact = useMutation({
    mutationFn: async () => (await api.post(`/crm/customers/${customerId}/contacts`, contactForm)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-customer-360', customerId] });
      setContactForm({ name: '', role: '', phone: '', email: '', isPrimary: false });
      setShowContactModal(false);
    },
  });

  const addAddress = useMutation({
    mutationFn: async () => (await api.post(`/crm/customers/${customerId}/addresses`, addrForm)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-customer-360', customerId] });
      setAddrForm({ plantName: '', addressType: 'Ship-to', line1: '', line2: '', line3: '', city: '', state: '', gstin: '' });
      setShowAddressModal(false);
    },
  });

  if (isLoading) return <div className="py-12 text-center text-xs text-slate-400">Loading Customer 360° view...</div>;
  const cust = data?.customer;
  if (!cust) return <div className="py-12 text-center text-xs text-rose-500">Customer not found.</div>;
  const ar = data?.arAging || {};

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <button type="button" onClick={() => navigate('/crm/customers')} className="mt-1 p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer">
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">{cust.name}</h1>
              {cust.customer_code && <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700">{cust.customer_code}</span>}
              <CrmStatusBadge status={cust.effective_status} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              GSTIN: {cust.gstin || 'Unregistered'} · PAN: {cust.pan || '—'} · Region: {cust.state || '—'} · Terms: {cust.crm_payment_terms || '30 days'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setProfileForm({
                pan: cust.pan || '',
                paymentTerms: cust.crm_payment_terms || '30 days',
                crmStatus: cust.effective_status || 'Active',
                region: cust.region || cust.state || '',
                industry: cust.industry || '',
              });
              setShowProfileModal(true);
            }}
            className="h-9 px-3 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
          >
            Edit CRM Profile
          </button>
          <button type="button" onClick={() => setShowFilesModal(true)} className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1 cursor-pointer">
            <Paperclip className="h-3.5 w-3.5" /> Notes &amp; Files
          </button>
          <Link to={`/parties/customers/edit/${cust.id}`} className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1">
            Edit in Parties <ExternalLink className="h-3 w-3" />
          </Link>
        </div>
      </div>

      {/* Credit & AR Strip (Read-Only from Accounts module!) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <CrmKpiCard title="Credit Limit" value={formatINR(cust.credit_limit)} subtitle="From Customer Master" tone="indigo" />
        <CrmKpiCard title="Outstanding Dues (AR)" value={formatINR(cust.outstanding)} subtitle="Read-only from Accounts" tone={cust.outstanding > 0 ? 'rose' : 'emerald'} />
        <CrmKpiCard title="Available Credit" value={formatINR(cust.available_credit)} subtitle={cust.effective_status === 'On hold' ? 'BLOCKED: Customer On hold' : 'Limit minus outstanding'} tone={cust.available_credit < 0 ? 'rose' : 'emerald'} />
        <CrmKpiCard title="Live Orders / Invoices" value={`${(data?.erpSalesOrders || []).length} / ${(data?.erpInvoices || []).length}`} subtitle={`${(data?.opportunities || []).length} CRM opportunities`} tone="sky" />
      </div>

      {/* 10 PDF 360° Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {TABS_360.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
              tab === t ? 'bg-slate-900 text-white dark:bg-indigo-600' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs">
        {tab === 'Overview' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">Master Details (Live ERP)</h3>
              <dl className="grid grid-cols-2 gap-y-2 gap-x-3">
                <dt className="text-slate-500">Billing Address</dt><dd className="font-semibold">{cust.address || '—'}</dd>
                <dt className="text-slate-500">Delivery Address</dt><dd className="font-semibold">{cust.delivery_address || cust.address || '—'}</dd>
                <dt className="text-slate-500">Phone</dt><dd className="font-semibold">{cust.phone_country_code || ''} {cust.phone || '—'}</dd>
                <dt className="text-slate-500">Email</dt><dd className="font-semibold">{cust.email || '—'}</dd>
                <dt className="text-slate-500">Customer Type</dt><dd className="font-semibold">{cust.customer_type || '—'}</dd>
                <dt className="text-slate-500">Industry</dt><dd className="font-semibold">{cust.industry || '—'}</dd>
              </dl>
            </div>
            <div className="space-y-2">
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">AR Aging Buckets (Read-Only)</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[['Current', ar.current_due], ['0–30d', ar.bucket_0_30], ['31–60d', ar.bucket_31_60], ['61–90d', ar.bucket_61_90], ['90+d', ar.bucket_90_plus]].map(([lbl, v]) => (
                  <div key={lbl} className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5">
                    <span className="block text-[10px] font-bold text-slate-400 uppercase">{lbl}</span>
                    <span className="font-black text-slate-900 dark:text-white">{formatINR(v || 0)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'Contacts' && (
          <div className="space-y-3">
            <div className="flex justify-between items-center"><h3 className="font-extrabold text-sm">Contacts</h3>
              <button type="button" onClick={() => setShowContactModal(true)} className="h-8 px-3 rounded-xl bg-indigo-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"><UserPlus className="h-3.5 w-3.5" /> Add Contact</button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(data?.contacts || []).map((c) => (
                <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex justify-between items-start gap-2">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">{c.name} {c.is_primary ? <span className="text-[10px] text-emerald-600">(Primary)</span> : null}</p>
                    <p className="text-slate-500">{c.role || 'Contact'}</p>
                    <p className="mt-1 font-mono text-[11px]">{c.phone || '—'} · {c.email || '—'}</p>
                  </div>
                  <button type="button" onClick={async () => { await api.delete(`/crm/customers/${customerId}/contacts/${c.id}`); qc.invalidateQueries({ queryKey: ['crm-customer-360', customerId] }); }} className="text-slate-400 hover:text-rose-500 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              {(data?.contacts || []).length === 0 && <p className="text-slate-400">No extra CRM contacts yet.</p>}
            </div>
          </div>
        )}

        {tab === 'Addresses' && (
          <div className="space-y-3">
            <div className="flex justify-between items-center"><h3 className="font-extrabold text-sm">Plants &amp; Ship-To Addresses</h3>
              <button type="button" onClick={() => setShowAddressModal(true)} className="h-8 px-3 rounded-xl bg-indigo-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"><Plus className="h-3.5 w-3.5" /> Add Plant</button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(data?.addresses || []).map((a) => (
                <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5 text-emerald-500" /> {a.plant_name} ({a.address_type})</p>
                    <p className="text-slate-500 mt-0.5">{[a.address_line_1, a.address_line_2, a.address_line_3, a.city, a.state].filter(Boolean).join(', ')}</p>
                    {a.gstin && <p className="mt-1 font-mono text-[11px] font-bold text-indigo-600">GSTIN: {a.gstin}</p>}
                  </div>
                  <button type="button" onClick={async () => { await api.delete(`/crm/customers/${customerId}/addresses/${a.id}`); qc.invalidateQueries({ queryKey: ['crm-customer-360', customerId] }); }} className="text-slate-400 hover:text-rose-500 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              {(data?.addresses || []).length === 0 && <p className="text-slate-400">No extra ship-to plants saved yet (using default ERP delivery address).</p>}
            </div>
          </div>
        )}

        {tab === 'Opportunities' && (
          <div className="space-y-2">{(data?.opportunities || []).length === 0 ? <p className="text-slate-400">No opportunities yet.</p> : data.opportunities.map((o) => (
            <div key={o.id} className="flex justify-between items-center rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2">
              <div><span className="font-mono font-bold text-indigo-600">{o.opp_no}</span> · <span className="font-bold">{o.title}</span></div>
              <div className="flex items-center gap-2"><span className="font-black">{formatINR(o.value)}</span><CrmStatusBadge status={o.stage} /></div>
            </div>
          ))}</div>
        )}

        {tab === 'Quotations' && (
          <div className="space-y-3">
            <h4 className="font-bold text-slate-600">CRM Quotations ({(data?.crmQuotes || []).length})</h4>
            {(data?.crmQuotes || []).map((q) => (
              <div key={q.id} className="flex justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2">
                <span className="font-mono font-bold">{q.quote_no} rev {q.revision}</span>
                <div className="flex gap-2 items-center"><span className="font-bold">{formatINR(q.grand_total)}</span><CrmStatusBadge status={q.status} /></div>
              </div>
            ))}
            <h4 className="font-bold text-slate-600 pt-2">Live ERP Quotations ({(data?.erpQuotations || []).length})</h4>
            {(data?.erpQuotations || []).map((o) => (
              <div key={o.id} className="flex justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2">
                <span className="font-mono font-bold">{o.doc_no || o.reference_no}</span>
                <div className="flex gap-2 items-center"><span className="font-bold">{formatINR(o.grand_total)}</span><CrmStatusBadge status={o.status} /></div>
              </div>
            ))}
          </div>
        )}

        {tab === 'Orders' && (
          <div className="space-y-2">
            {(data?.erpSalesOrders || []).concat(data?.crmOrders || []).length === 0 ? <p className="text-slate-400">No sales orders yet.</p> : (
              <>
                {(data?.erpSalesOrders || []).map((o) => (
                  <div key={o.id} className="flex justify-between items-center rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2">
                    <div><span className="font-mono font-bold text-emerald-600">{o.doc_no || o.reference_no}</span> <span className="text-[10px] text-slate-400">(ERP Live)</span> · Due {formatDateShort(o.delivery_date)}</div>
                    <div className="flex items-center gap-2"><span className="font-bold">{formatINR(o.grand_total)}</span><CrmStatusBadge status={o.status} /></div>
                  </div>
                ))}
                {(data?.crmOrders || []).map((o) => (
                  <div key={o.id} className="flex justify-between items-center rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2">
                    <div><span className="font-mono font-bold text-indigo-600">{o.so_no}</span> <span className="text-[10px] text-slate-400">(CRM)</span></div>
                    <div className="flex items-center gap-2"><span className="font-bold">{formatINR(o.grand_total)}</span><CrmStatusBadge status={o.status} /></div>
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {tab === 'Dispatches & Invoices' && (
          <div className="space-y-2">
            {(data?.erpInvoices || []).length === 0 ? <p className="text-slate-400">No invoices posted yet for this customer.</p> : data.erpInvoices.map((inv) => (
              <div key={inv.id} className="flex justify-between items-center rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2">
                <div><span className="font-mono font-bold">{inv.doc_no || inv.reference_no}</span> ({inv.type}) · Vehicle: {inv.vehicle_no || '—'} · E-Way: {inv.eway_bill_no || '—'}</div>
                <div className="flex items-center gap-2"><span className="font-bold">{formatINR(inv.grand_total)}</span><CrmStatusBadge status={inv.payment_status} /></div>
              </div>
            ))}
          </div>
        )}

        {tab === 'Complaints' && (
          <div className="space-y-2">{(data?.complaints || []).length === 0 ? <p className="text-slate-400">No complaints recorded.</p> : data.complaints.map((cp) => (
            <div key={cp.id} className="flex justify-between items-center rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2">
              <div><span className="font-mono font-bold text-rose-600">{cp.cmp_no}</span> · Batch {cp.batch_no || '—'} · {cp.defect_type}</div>
              <CrmStatusBadge status={cp.status} />
            </div>
          ))}</div>
        )}

        {tab === 'Activities' && (
          <div className="space-y-2">{(data?.activities || []).length === 0 ? <p className="text-slate-400">No activities logged directly on this customer yet.</p> : data.activities.map((a) => (
            <div key={a.id} className="flex justify-between items-center rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2">
              <div><span className="font-mono font-bold">{a.act_no}</span> · {a.activity_type}: {a.subject}</div>
              <CrmStatusBadge status={a.status} />
            </div>
          ))}</div>
        )}

        {tab === 'Files & Suppliers' && (
          <div className="space-y-4">
            <div>
              <h4 className="font-bold mb-2">Attached Files ({(data?.attachments || []).length})</h4>
              {(data?.attachments || []).length === 0 ? <p className="text-slate-400">No files uploaded yet.</p> : (data.attachments).map((f) => (
                <a key={f.id} href={`/api${f.file_url}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 mr-3 text-indigo-600 hover:underline font-semibold"><Paperclip className="h-3 w-3" /> {f.file_name}</a>
              ))}
            </div>
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between mb-2">
                <h4 className="font-bold inline-flex items-center gap-1.5"><Handshake className="h-4 w-4 text-blue-500" /> Live Supplier Directory Interlink</h4>
                <Link to="/parties/suppliers" className="text-blue-600 font-bold hover:underline">Open Full Supplier List</Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {(data?.suppliers || []).slice(0, 6).map((s) => (
                  <div key={s.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/50 dark:bg-slate-950/50">
                    <p className="font-bold truncate">{s.name}</p>
                    <p className="text-[10.5px] text-slate-500 truncate">{s.phone || s.email || s.gstin || '—'}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {showProfileModal && (
        <CrmModal title="Edit CRM Profile" subtitle="Extends live ERP customer without modifying existing accounting rows" onClose={() => setShowProfileModal(false)} maxWidth="max-w-lg">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1"><span className="font-bold">PAN</span><input value={profileForm.pan} onChange={(e) => setProfileForm((p) => ({ ...p, pan: e.target.value.toUpperCase() }))} maxLength={10} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono uppercase" /></label>
            <label className="space-y-1"><span className="font-bold">Payment Terms</span>
              <SearchableSelect value={profileForm.paymentTerms} onChange={(e) => setProfileForm((p) => ({ ...p, paymentTerms: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                {['Advance', '30 days', '45 days', '60 days'].map((t) => <option key={t} value={t}>{t}</option>)}
              </SearchableSelect>
            </label>
            <label className="space-y-1"><span className="font-bold">CRM Status</span>
              <SearchableSelect value={profileForm.crmStatus} onChange={(e) => setProfileForm((p) => ({ ...p, crmStatus: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                {['Active', 'On hold', 'Inactive'].map((t) => <option key={t} value={t}>{t}</option>)}
              </SearchableSelect>
            </label>
            <label className="space-y-1"><span className="font-bold">Region / State</span>
              <SearchableSelect value={profileForm.region} onChange={(e) => setProfileForm((p) => ({ ...p, region: e.target.value }))} className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Select</option>
                {(bootstrap?.states || []).map((s) => <option key={s.code} value={s.name}>{s.name}</option>)}
              </SearchableSelect>
            </label>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setShowProfileModal(false)} className="h-9 px-4 rounded-xl border font-bold cursor-pointer">Cancel</button>
            <button type="button" onClick={() => saveProfile.mutate()} className="h-9 px-4 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Save</button>
          </div>
        </CrmModal>
      )}

      {showContactModal && (
        <CrmModal title="Add Customer Contact" onClose={() => setShowContactModal(false)} maxWidth="max-w-lg">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1"><span className="font-bold">Name *</span><input value={contactForm.name} onChange={(e) => setContactForm((p) => ({ ...p, name: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="space-y-1"><span className="font-bold">Role</span><input value={contactForm.role} onChange={(e) => setContactForm((p) => ({ ...p, role: e.target.value }))} placeholder="Purchase / Quality" className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="space-y-1"><span className="font-bold">Phone</span><input value={contactForm.phone} onChange={(e) => setContactForm((p) => ({ ...p, phone: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="space-y-1"><span className="font-bold">Email</span><input value={contactForm.email} onChange={(e) => setContactForm((p) => ({ ...p, email: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="col-span-2 inline-flex items-center gap-2 font-semibold"><input type="checkbox" checked={contactForm.isPrimary} onChange={(e) => setContactForm((p) => ({ ...p, isPrimary: e.target.checked }))} /> Primary Contact</label>
          </div>
          <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => addContact.mutate()} className="h-9 px-4 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Save Contact</button></div>
        </CrmModal>
      )}

      {showAddressModal && (
        <CrmModal title="Add Plant / Ship-To Address" onClose={() => setShowAddressModal(false)} maxWidth="max-w-lg">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1"><span className="font-bold">Plant Name *</span><input value={addrForm.plantName} onChange={(e) => setAddrForm((p) => ({ ...p, plantName: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="space-y-1"><span className="font-bold">GSTIN</span><input value={addrForm.gstin} onChange={(e) => setAddrForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))} maxLength={15} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950 font-mono uppercase" /></label>
            <label className="col-span-2 space-y-1"><span className="font-bold">1. Door / Flat, Building</span><input value={addrForm.line1} onChange={(e) => setAddrForm((p) => ({ ...p, line1: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="col-span-2 space-y-1"><span className="font-bold">2. Street, Area, Landmark</span><input value={addrForm.line2} onChange={(e) => setAddrForm((p) => ({ ...p, line2: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="col-span-2 space-y-1"><span className="font-bold">3. City, District, State, PIN</span><input value={addrForm.line3} onChange={(e) => setAddrForm((p) => ({ ...p, line3: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
          </div>
          <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => addAddress.mutate()} className="h-9 px-4 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Save Address</button></div>
        </CrmModal>
      )}

      {showFilesModal && <CrmNotesAttachmentsModal entityType="Customer" entityId={customerId} title={cust.name} onClose={() => setShowFilesModal(false)} />}
    </div>
  );
}

export default function CrmCustomersPage({ bootstrap }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [statusFilter, setStatusFilter] = useState('');

  const { data: customers = [], isLoading } = useQuery({
    queryKey: ['crm-customers', statusFilter],
    queryFn: async () => (await api.get('/crm/customers', { params: { status: statusFilter || undefined } })).data,
    enabled: !id,
  });

  if (id) return <Customer360View customerId={id} bootstrap={bootstrap} />;

  const columns = [
    { key: 'customer_code', label: 'Code', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-600">{r.customer_code || 'LIVE'}</span> },
    { key: 'name', label: 'Legal Name', render: (r) => <div><p className="font-bold text-slate-900 dark:text-white">{r.name}</p><p className="text-[10.5px] text-slate-400">{r.phone || r.email || '—'}</p></div> },
    { key: 'gstin', label: 'GSTIN', nowrap: true, render: (r) => <span className="font-mono text-[11px]">{r.gstin || '—'}</span> },
    { key: 'state', label: 'State / Region', nowrap: true },
    { key: 'credit_limit', label: 'Credit Limit', align: 'right', render: (r) => formatINR(r.credit_limit) },
    { key: 'outstanding', label: 'Outstanding (AR)', align: 'right', render: (r) => <span className={r.outstanding > 0 ? 'font-bold text-rose-600' : ''}>{formatINR(r.outstanding)}</span> },
    { key: 'erp_total_business', label: 'Live Orders', align: 'right', render: (r) => formatINR(r.erp_total_business) },
    { key: 'effective_status', label: 'Status', nowrap: true, render: (r) => <CrmStatusBadge status={r.effective_status} /> },
  ];

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">Customers &amp; 360° View</h1>
          <p className="text-xs text-slate-500">Powered live by ERP Customer Master &amp; Accounts Receivable aging · Click any row for 360° view</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/parties/suppliers" className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5">
            <Handshake className="h-3.5 w-3.5 text-blue-500" /> Live Suppliers ({(bootstrap?.suppliers || []).length})
          </Link>
          <Link to="/parties/customers/add" className="h-9 px-4 rounded-xl bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1.5">
            <Building2 className="h-3.5 w-3.5" /> Add Customer
          </Link>
        </div>
      </div>

      <CrmDataTable
        storageKey="customers"
        rows={customers}
        columns={columns}
        loading={isLoading}
        exportName="crm-customers-360"
        onRowClick={(r) => navigate(`/crm/customers/${r.id}`)}
        toolbarExtra={
          <SearchableSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold">
            <option value="">All Status</option>
            {['Active', 'On hold', 'Inactive'].map((s) => <option key={s} value={s}>{s}</option>)}
          </SearchableSelect>
        }
      />
    </div>
  );
}
