import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Info } from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { formatINR, paiseToRupeeInput } from '../lib/format';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { useToast } from '../context/ToastContext';

export function RolesPage() {
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', description: '', monthlyPriceRupees: '0', isActive: true });
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/roles');
      setRoles(data.roles || []);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load roles'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', description: '', monthlyPriceRupees: '0', isActive: true });
    setModalOpen(true);
  };

  const openEdit = (r) => {
    setEditing(r);
    setForm({
      name: r.name,
      description: r.description || '',
      monthlyPriceRupees: paiseToRupeeInput(r.monthlyPricePaise),
      isActive: r.isActive,
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        description: form.description || null,
        monthlyPriceRupees: Number(form.monthlyPriceRupees || 0),
        isActive: form.isActive,
      };
      if (editing) {
        await api.put(`/roles/${editing.id}`, payload);
        showToast('Role pricing updated');
      } else {
        await api.post('/roles', payload);
        showToast('Custom role created');
      }
      setModalOpen(false);
      load();
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (r) => {
    if (!window.confirm(`Delete custom role "${r.name}"?`)) return;
    try {
      await api.delete(`/roles/${r.id}`);
      showToast('Role deleted');
      load();
    } catch (err) {
      showToast(getApiError(err), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Roles &amp; Pricing</h2>
          <p className="text-sm text-slate-500">Monthly per-role pricing in INR. Set ₹0 to make a role free.</p>
        </div>
        <button type="button" onClick={openCreate} className="btn-primary">
          <Plus className="h-4 w-4" />
          Add Custom Role
        </button>
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
        <p>
          Price updates apply only to <strong>future invoices</strong>. Existing invoices keep an immutable price snapshot so historical bills never change.
        </p>
      </div>

      <div className="card overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Monthly Price</th>
                <th className="px-4 py-3">Yearly (12x base)</th>
                <th className="px-4 py-3">Active Seats</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Loading roles…
                  </td>
                </tr>
              ) : (
                roles.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{r.name}</span>
                        {r.isSystem && <Badge tone="indigo">Standard</Badge>}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">{r.description || r.code}</div>
                    </td>
                    <td className="px-4 py-3.5 tabular-nums">
                      {r.monthlyPricePaise === 0 ? (
                        <Badge tone="green">Free (₹0)</Badge>
                      ) : (
                        <span className="text-base font-bold text-slate-900">{formatINR(r.monthlyPricePaise)}</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 tabular-nums text-slate-600">
                      {formatINR((r.monthlyPricePaise || 0) * 12)}
                    </td>
                    <td className="px-4 py-3.5 tabular-nums font-semibold text-slate-800">
                      {r.activeAssignedCount ?? 0}
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge tone={r.isActive ? 'green' : 'red'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(r)}
                          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                          title="Edit role price"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        {!r.isSystem && (
                          <button
                            type="button"
                            onClick={() => handleDelete(r)}
                            className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"
                            title="Delete custom role"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-slate-100 md:hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading roles…</div>
          ) : (
            roles.map((r) => (
              <div key={r.id} className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{r.name}</div>
                    <div className="text-xs text-slate-500">{r.description || r.code}</div>
                  </div>
                  <Badge tone={r.isActive ? 'green' : 'red'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="tabular-nums font-bold text-slate-900">
                    {r.monthlyPricePaise === 0 ? 'Free (₹0)' : `${formatINR(r.monthlyPricePaise)} / mo`}
                  </span>
                  <span className="text-slate-500">{r.activeAssignedCount ?? 0} active seat(s)</span>
                </div>
                <div className="flex gap-2 border-t border-slate-100 pt-2">
                  <button type="button" onClick={() => openEdit(r)} className="btn-secondary flex-1 py-1.5 text-xs">
                    <Pencil className="h-3.5 w-3.5" /> Edit Price
                  </button>
                  {!r.isSystem && (
                    <button type="button" onClick={() => handleDelete(r)} className="btn-secondary px-3 py-1.5 text-xs text-rose-600">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        size="sm"
        title={editing ? `Edit Role: ${editing.name}` : 'Create Custom Role'}
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" form="role-form" disabled={saving} className="btn-primary">
              {saving ? 'Saving…' : 'Save Role'}
            </button>
          </>
        }
      >
        <form id="role-form" onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="label-text">Role Name *</label>
            <input
              required
              className="input-field"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Quality Auditor"
            />
          </div>
          <div>
            <label className="label-text">Monthly Price (INR) — 0 for Free *</label>
            <input
              required
              type="number"
              min="0"
              step="0.01"
              className="input-field tabular-nums"
              value={form.monthlyPriceRupees}
              onChange={(e) => setForm({ ...form, monthlyPriceRupees: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">Description</label>
            <textarea
              rows={2}
              className="input-field"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
          {editing && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-brand-600"
              />
              Role is active
            </label>
          )}
        </form>
      </Modal>
    </div>
  );
}
