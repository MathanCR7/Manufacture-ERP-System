import { useEffect, useState } from 'react';
import { Plus, KeyRound, Pencil, Server, Copy, Check, ShieldAlert, ExternalLink, Search } from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Badge, statusTone } from '../components/Badge';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { Pagination } from '../components/Pagination';
import { useToast } from '../context/ToastContext';

export function ErpsPage() {
  const [erps, setErps] = useState([]);
  const [industries, setIndustries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(6);

  const [erpModalOpen, setErpModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [erpForm, setErpForm] = useState({
    name: '',
    code: '',
    industryId: '',
    hostingUrl: '',
    dbRefNote: '',
    status: 'ACTIVE',
  });

  const [industryModalOpen, setIndustryModalOpen] = useState(false);
  const [industryForm, setIndustryForm] = useState({ name: '', description: '' });

  const [revealedKey, setRevealedKey] = useState(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  const load = async () => {
    setLoading(true);
    try {
      const [eRes, iRes] = await Promise.all([api.get('/erps'), api.get('/erps/industries')]);
      setErps(eRes.data.erps || []);
      setIndustries(iRes.data.industries || []);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load ERP hostings'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreateErp = () => {
    setEditing(null);
    setErpForm({
      name: '',
      code: '',
      industryId: industries[0]?.id || '',
      hostingUrl: 'https://',
      dbRefNote: '',
      status: 'ACTIVE',
    });
    setErpModalOpen(true);
  };

  const openEditErp = (erp) => {
    setEditing(erp);
    setErpForm({
      name: erp.name,
      code: erp.code,
      industryId: erp.industryId,
      hostingUrl: erp.hostingUrl,
      dbRefNote: erp.dbRefNote || '',
      status: erp.status,
    });
    setErpModalOpen(true);
  };

  const handleSaveErp = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/erps/${editing.id}`, {
          name: erpForm.name,
          industryId: erpForm.industryId,
          hostingUrl: erpForm.hostingUrl,
          dbRefNote: erpForm.dbRefNote || null,
          status: erpForm.status,
        });
        showToast('ERP hosting updated');
      } else {
        const { data } = await api.post('/erps', erpForm);
        setRevealedKey({ erp: data.erp, apiKey: data.apiKey, warning: data.warning });
        setCopied(false);
        showToast('ERP registered — save the API key now!');
      }
      setErpModalOpen(false);
      load();
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateIndustry = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/erps/industries', industryForm);
      showToast('Industry added');
      setIndustryModalOpen(false);
      setIndustryForm({ name: '', description: '' });
      load();
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRotateKey = async (erp) => {
    const ok = window.confirm(
      `Rotate API key for "${erp.name}"? The old key will stop working IMMEDIATELY until you update that ERP's .env.`
    );
    if (!ok) return;
    try {
      const { data } = await api.post(`/erps/${erp.id}/rotate-key`);
      setRevealedKey({ erp: data.erp, apiKey: data.apiKey, warning: data.warning });
      setCopied(false);
      load();
    } catch (err) {
      showToast(getApiError(err), 'error');
    }
  };

  const copyKey = async (text) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    showToast('API key copied to clipboard');
    setTimeout(() => setCopied(false), 2500);
  };

  const filteredErps = erps.filter((erp) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [erp.name, erp.code, erp.hostingUrl, erp.industry?.name, erp.dbRefNote]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
  });
  const totalPages = Math.max(1, Math.ceil(filteredErps.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedErps = filteredErps.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">ERP Hosting &amp; API Keys</h2>
          <p className="text-sm text-slate-500">
            Manage isolated ERP deployments (add 2nd, 3rd, 4th or more anytime). Keys are stored hashed only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setIndustryModalOpen(true)} className="btn-secondary">
            <Plus className="h-4 w-4" />
            Add Industry
          </button>
          <button type="button" onClick={openCreateErp} className="btn-primary">
            <Plus className="h-4 w-4" />
            Register ERP
          </button>
        </div>
      </div>

      <div className="card p-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            aria-label="Search ERP hostings"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search ERP name, industry, code or URL…"
            className="input-field pl-9"
          />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {loading ? (
          <div className="card h-48 animate-pulse bg-slate-100 md:col-span-2 xl:col-span-3" />
        ) : pagedErps.length === 0 ? (
          <div className="card p-10 text-center text-sm text-slate-500 md:col-span-2 xl:col-span-3">
            No ERP hostings match your search.
          </div>
        ) : (
          pagedErps.map((erp) => (
            <div key={erp.id} className="card flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="rounded-xl bg-slate-900 p-2.5 text-white">
                    <Server className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900">{erp.name}</h3>
                    <div className="text-xs text-slate-500">
                      {erp.industry?.name} &bull; <code>{erp.code}</code>
                    </div>
                  </div>
                </div>
                <Badge tone={statusTone(erp.status)}>{erp.status}</Badge>
              </div>

              <div className="mt-4 space-y-2.5 text-xs text-slate-600">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-500">Hosting URL</span>
                  <a
                    href={erp.hostingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex max-w-[200px] items-center gap-1 truncate font-medium text-brand-600 hover:underline"
                  >
                    {erp.hostingUrl}
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-500">Active Users</span>
                  <span className="tabular-nums font-bold text-slate-900">{erp.activeUserCount ?? 0}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-500">API Key Prefix</span>
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-800">
                    {erp.apiKeyPrefix}…
                  </code>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-500">Last License Check</span>
                  <span>{formatDateTime(erp.lastCheckedAt)}</span>
                </div>
                {erp.dbRefNote && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
                    <span className="font-semibold text-slate-700">DB Note:</span> {erp.dbRefNote}
                  </div>
                )}
              </div>

              <div className="mt-auto flex items-center gap-2 border-t border-slate-100 pt-4">
                <button type="button" onClick={() => openEditErp(erp)} className="btn-secondary flex-1 py-1.5 text-xs">
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleRotateKey(erp)}
                  className="btn-secondary flex-1 py-1.5 text-xs text-amber-800 hover:bg-amber-50"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Rotate Key
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {!loading && filteredErps.length > 0 && (
        <div className="card overflow-hidden">
          <Pagination
            totalItems={filteredErps.length}
            page={safePage}
            pageSize={pageSize}
            pageSizeOptions={[3, 6, 12]}
            onPageChange={setPage}
            onPageSizeChange={(n) => {
              setPageSize(n);
              setPage(1);
            }}
            label="ERP hostings"
          />
        </div>
      )}

      {/* Add/Edit ERP Modal */}
      <Modal
        open={erpModalOpen}
        onClose={() => setErpModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Register ERP Hosting'}
        subtitle="Never paste database passwords into the reference note."
        footer={
          <>
            <button type="button" onClick={() => setErpModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" form="erp-form" disabled={saving} className="btn-primary">
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create & Generate Key'}
            </button>
          </>
        }
      >
        <form id="erp-form" onSubmit={handleSaveErp} className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label-text">ERP Name *</label>
            <input
              required
              className="input-field"
              value={erpForm.name}
              onChange={(e) => setErpForm({ ...erpForm, name: e.target.value })}
              placeholder="e.g. Textile ERP"
            />
          </div>
          <div>
            <label className="label-text">Code * (unique)</label>
            <input
              required
              disabled={Boolean(editing)}
              className="input-field uppercase"
              value={erpForm.code}
              onChange={(e) => setErpForm({ ...erpForm, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })}
              placeholder="TEXTILE_ERP"
            />
          </div>
          <div>
            <label className="label-text">Industry *</label>
            <SearchableSelect
              required
              className="input-field w-full"
              value={erpForm.industryId}
              onChange={(e) => setErpForm({ ...erpForm, industryId: e.target.value })}
            >
              {industries.map((ind) => (
                <option key={ind.id} value={ind.id}>
                  {ind.name}
                </option>
              ))}
            </SearchableSelect>
          </div>
          <div>
            <label className="label-text">Status</label>
            <SearchableSelect
              className="input-field w-full"
              value={erpForm.status}
              onChange={(e) => setErpForm({ ...erpForm, status: e.target.value })}
            >
              <option value="ACTIVE">Active</option>
              <option value="MAINTENANCE">Maintenance (blocks access)</option>
              <option value="INACTIVE">Inactive (blocks access)</option>
            </SearchableSelect>
          </div>
          <div className="sm:col-span-2">
            <label className="label-text">Hosting URL *</label>
            <input
              required
              type="url"
              className="input-field"
              value={erpForm.hostingUrl}
              onChange={(e) => setErpForm({ ...erpForm, hostingUrl: e.target.value })}
              placeholder="https://erp4.yourdomain.com"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="label-text">Database Reference Note (NO passwords!)</label>
            <textarea
              rows={2}
              className="input-field"
              value={erpForm.dbRefNote}
              onChange={(e) => setErpForm({ ...erpForm, dbRefNote: e.target.value })}
              placeholder="e.g. Hostinger VPS #4 — database name textile_erp_prod (managed separately)"
            />
          </div>
        </form>
      </Modal>

      {/* Add Industry Modal */}
      <Modal
        open={industryModalOpen}
        onClose={() => setIndustryModalOpen(false)}
        size="sm"
        title="Add Industry"
        footer={
          <>
            <button type="button" onClick={() => setIndustryModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" form="industry-form" disabled={saving} className="btn-primary">
              Save Industry
            </button>
          </>
        }
      >
        <form id="industry-form" onSubmit={handleCreateIndustry} className="space-y-4">
          <div>
            <label className="label-text">Industry Name *</label>
            <input
              required
              className="input-field"
              value={industryForm.name}
              onChange={(e) => setIndustryForm({ ...industryForm, name: e.target.value })}
              placeholder="e.g. Textiles"
            />
          </div>
          <div>
            <label className="label-text">Description</label>
            <textarea
              rows={2}
              className="input-field"
              value={industryForm.description}
              onChange={(e) => setIndustryForm({ ...industryForm, description: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* One-time API Key Reveal Modal */}
      <Modal
        open={Boolean(revealedKey)}
        onClose={() => setRevealedKey(null)}
        size="md"
        title={`API Key for ${revealedKey?.erp?.name || ''}`}
        footer={
          <button type="button" onClick={() => setRevealedKey(null)} className="btn-primary">
            I Have Saved This Key
          </button>
        }
      >
        {revealedKey && (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <p>{revealedKey.warning || 'Copy this API key now. Only its SHA-256 hash is stored and it cannot be shown again.'}</p>
            </div>
            <div>
              <label className="label-text">x-api-key Value</label>
              <div className="flex gap-2">
                <input readOnly value={revealedKey.apiKey} className="input-field font-mono text-xs" />
                <button type="button" onClick={() => copyKey(revealedKey.apiKey)} className="btn-secondary shrink-0">
                  {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
            <div className="rounded-lg bg-slate-900 p-4 font-mono text-xs text-slate-100">
              <div className="mb-1 text-slate-400"># Add to {revealedKey.erp?.name} backend .env</div>
              <div>BILLING_URL=https://billing.yourdomain.com</div>
              <div className="break-all">BILLING_API_KEY={revealedKey.apiKey}</div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
