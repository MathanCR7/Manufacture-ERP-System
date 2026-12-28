import { useEffect, useState } from 'react';
import { Plus, Search, Pencil, Power, Trash2, Server, CalendarX } from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { formatINR, paiseToRupeeInput } from '../lib/format';
import { Badge, statusTone } from '../components/Badge';
import { Modal } from '../components/Modal';
import { Pagination } from '../components/Pagination';
import { SearchableSelect } from '../components/SearchableSelect';
import { useToast } from '../context/ToastContext';

export function UsersPage() {
  const [users, setUsers] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [erps, setErps] = useState([]);
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [erpFilter, setErpFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    customerId: '',
    fullName: '',
    email: '',
    phone: '',
    inactiveFrom: '',
    notes: '',
    accesses: [],
  });

  const [manageUser, setManageUser] = useState(null);
  const [editProfile, setEditProfile] = useState({
    fullName: '',
    email: '',
    phone: '',
    inactiveFrom: '',
    notes: '',
  });
  const [newAccess, setNewAccess] = useState({
    erpInstanceId: '',
    roleId: '',
    externalUserId: '',
    overridePriceRupees: '',
  });
  const [saving, setSaving] = useState(false);

  const { showToast } = useToast();

  const loadMeta = async () => {
    const [cRes, eRes, rRes] = await Promise.all([
      api.get('/customers'),
      api.get('/erps'),
      api.get('/roles'),
    ]);
    setCompanies(cRes.data.customers || []);
    setErps(eRes.data.erps || []);
    setRoles(rRes.data.roles || []);
  };

  const loadUsers = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/users', {
        params: {
          search: search || undefined,
          customerId: customerId || undefined,
          erpInstanceId: erpFilter || undefined,
          status: statusFilter || undefined,
        },
      });
      setUsers(data.users || []);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load users'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMeta().catch((err) => showToast(getApiError(err), 'error'));
  }, []);

  useEffect(() => {
    setPage(1);
    const t = setTimeout(loadUsers, 200);
    return () => clearTimeout(t);
  }, [search, customerId, erpFilter, statusFilter]);

  const openCreateModal = () => {
    setCreateForm({
      customerId: companies[0]?.id || '',
      fullName: '',
      email: '',
      phone: '',
      inactiveFrom: '',
      notes: '',
      accesses:
        erps[0] && roles[0]
          ? [{ erpInstanceId: erps[0].id, roleId: roles[0].id, externalUserId: '', overridePriceRupees: '' }]
          : [],
    });
    setCreateOpen(true);
  };

  const addDraftAccess = () => {
    const usedIds = new Set(createForm.accesses.map((a) => a.erpInstanceId));
    const nextErp = erps.find((e) => !usedIds.has(e.id));
    if (!nextErp) {
      showToast('All ERPs are already added for this user', 'info');
      return;
    }
    setCreateForm((prev) => ({
      ...prev,
      accesses: [
        ...prev.accesses,
        { erpInstanceId: nextErp.id, roleId: roles[0]?.id || '', externalUserId: '', overridePriceRupees: '' },
      ],
    }));
  };

  const updateDraftAccess = (idx, key, val) => {
    setCreateForm((prev) => ({
      ...prev,
      accesses: prev.accesses.map((a, i) => (i === idx ? { ...a, [key]: val } : a)),
    }));
  };

  const removeDraftAccess = (idx) => {
    setCreateForm((prev) => ({
      ...prev,
      accesses: prev.accesses.filter((_, i) => i !== idx),
    }));
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const cleanAccesses = createForm.accesses
        .filter((a) => a.erpInstanceId && a.roleId && a.externalUserId.trim())
        .map((a) => ({
          erpInstanceId: a.erpInstanceId,
          roleId: a.roleId,
          externalUserId: a.externalUserId.trim(),
          overridePriceRupees: a.overridePriceRupees === '' ? null : Number(a.overridePriceRupees),
        }));
      await api.post('/users', {
        customerId: createForm.customerId,
        fullName: createForm.fullName,
        email: createForm.email || null,
        phone: createForm.phone || null,
        inactiveFrom: createForm.inactiveFrom || null,
        notes: createForm.notes || null,
        accesses: cleanAccesses,
      });
      showToast('User created');
      setCreateOpen(false);
      loadUsers();
      loadMeta();
    } catch (err) {
      showToast(getApiError(err, 'Could not create user'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const openManage = (u) => {
    setManageUser(u);
    setEditProfile({
      fullName: u.fullName || '',
      email: u.email || '',
      phone: u.phone || '',
      inactiveFrom: u.inactiveFromDate || '',
      notes: u.notes || '',
    });
    const usedIds = new Set((u.userAccesses || []).map((a) => a.erpInstanceId));
    const availableErp = erps.find((e) => !usedIds.has(e.id));
    setNewAccess({
      erpInstanceId: availableErp?.id || '',
      roleId: roles[0]?.id || '',
      externalUserId: '',
      overridePriceRupees: '',
    });
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    if (!manageUser) return;
    setSaving(true);
    try {
      const { data } = await api.put(`/users/${manageUser.id}`, {
        ...editProfile,
        inactiveFrom: editProfile.inactiveFrom || null,
      });
      setManageUser(data.user);
      setEditProfile((prev) => ({ ...prev, inactiveFrom: data.user.inactiveFromDate || '' }));
      showToast('User updated');
      loadUsers();
      loadMeta();
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const clearSchedule = async () => {
    if (!manageUser) return;
    setSaving(true);
    try {
      const { data } = await api.put(`/users/${manageUser.id}`, { inactiveFrom: null });
      setManageUser(data.user);
      setEditProfile((prev) => ({ ...prev, inactiveFrom: '' }));
      showToast('Scheduled deactivation cleared');
      loadUsers();
      loadMeta();
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleUserStatus = async (u) => {
    const activate = u.effectiveStatus === 'INACTIVE';
    try {
      await api.patch(`/users/${u.id}/status`, { isActive: activate });
      showToast(activate ? `${u.fullName} activated` : `${u.fullName} deactivated`);
      loadUsers();
      loadMeta();
    } catch (err) {
      showToast(getApiError(err), 'error');
    }
  };

  const handleAddAccess = async (e) => {
    e.preventDefault();
    if (!manageUser) return;
    setSaving(true);
    try {
      const { data } = await api.post(`/users/${manageUser.id}/access`, {
        erpInstanceId: newAccess.erpInstanceId,
        roleId: newAccess.roleId,
        externalUserId: newAccess.externalUserId,
        overridePriceRupees: newAccess.overridePriceRupees === '' ? null : Number(newAccess.overridePriceRupees),
      });
      setManageUser(data.user);
      setNewAccess({ erpInstanceId: '', roleId: roles[0]?.id || '', externalUserId: '', overridePriceRupees: '' });
      showToast('ERP access added');
      loadUsers();
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateAccess = async (accessId, patch) => {
    if (!manageUser) return;
    try {
      const { data } = await api.put(`/users/${manageUser.id}/access/${accessId}`, patch);
      setManageUser(data.user);
      showToast('Access updated');
      loadUsers();
    } catch (err) {
      showToast(getApiError(err), 'error');
    }
  };

  const handleRemoveAccess = async (accessId) => {
    if (!manageUser || !window.confirm('Remove this ERP access assignment?')) return;
    try {
      const { data } = await api.delete(`/users/${manageUser.id}/access/${accessId}`);
      setManageUser(data.user);
      showToast('ERP access removed');
      loadUsers();
    } catch (err) {
      showToast(getApiError(err), 'error');
    }
  };

  const renderAccessChip = (a) => {
    const hasOverride = a.overridePricePaise !== null && a.overridePricePaise !== undefined;
    const price = hasOverride ? a.overridePricePaise : a.role?.monthlyPricePaise || 0;
    return (
      <span
        key={a.id}
        className={`inline-flex flex-wrap items-center gap-1 rounded-lg border px-2 py-1 text-xs ${
          a.isActive
            ? 'border-slate-200 bg-white text-slate-800'
            : 'border-rose-200 bg-rose-50 text-rose-700 line-through'
        }`}
      >
        <Server className="h-3 w-3 shrink-0 text-slate-400" />
        <strong>{a.erpInstance?.name}</strong>
        <span className="text-slate-400">•</span>
        <span>{a.role?.name}</span>
        <span className={hasOverride ? 'font-semibold text-amber-700' : 'text-slate-500'}>
          ({price === 0 ? 'Free' : formatINR(price)}
          {hasOverride ? ' manual' : ''})
        </span>
        <code className="rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-600">
          ID:{a.externalUserId.length > 10 ? `${a.externalUserId.slice(0, 8)}…` : a.externalUserId}
        </code>
      </span>
    );
  };

  const renderStatus = (u) => {
    const st = u.effectiveStatus || (u.isActive ? 'ACTIVE' : 'INACTIVE');
    return (
      <div className="space-y-1">
        <Badge tone={statusTone(st)}>{st}</Badge>
        {u.inactiveFromDate && (
          <div className="text-[11px] text-slate-500">From {u.inactiveFromDate}</div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Users &amp; ERP Access</h2>
          <p className="text-sm text-slate-500">
            Manage per-ERP roles, manual price overrides, and scheduled deactivation (IST start of day)
          </p>
        </div>
        <button type="button" onClick={openCreateModal} className="btn-primary">
          <Plus className="h-4 w-4" />
          Add User
        </button>
      </div>

      <div className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            aria-label="Search users"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name, email, or ERP ID…"
            className="input-field pl-9"
          />
        </div>
        <SearchableSelect aria-label="Filter by company" className="input-field w-full" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
          <option value="">All companies</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.activeUsers}/{c.userLimit})
            </option>
          ))}
        </SearchableSelect>
        <SearchableSelect aria-label="Filter by ERP" className="input-field w-full" value={erpFilter} onChange={(e) => setErpFilter(e.target.value)}>
          <option value="">All ERPs</option>
          {erps.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </SearchableSelect>
        <SearchableSelect aria-label="Filter by status" className="input-field w-full" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="scheduled">Scheduled Inactive</option>
          <option value="inactive">Inactive</option>
        </SearchableSelect>
      </div>

      <div className="card overflow-hidden">
        {/* Desktop Table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[880px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">ERP Access &amp; Price</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                    Loading users…
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                    No users match your filters.
                  </td>
                </tr>
              ) : (
                users.slice((page - 1) * pageSize, page * pageSize).map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900">{u.fullName}</div>
                      <div className="text-xs text-slate-500">{u.email || u.phone || 'No contact set'}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-slate-800">{u.customer?.name}</div>
                      <div className="text-xs text-slate-500">
                        {u.customer?.billingMethod === 'PER_ERP' ? 'Per ERP' : 'Global'} billing
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      {(u.userAccesses || []).length === 0 ? (
                        <span className="text-xs text-slate-400">No ERP assigned</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">{u.userAccesses.map(renderAccessChip)}</div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">{renderStatus(u)}</td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openManage(u)}
                          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                          title="Edit user, schedule, price overrides"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleUserStatus(u)}
                          className={`rounded-lg p-2 ${
                            u.effectiveStatus === 'INACTIVE'
                              ? 'text-emerald-600 hover:bg-emerald-50'
                              : 'text-rose-600 hover:bg-rose-50'
                          }`}
                          title={u.effectiveStatus === 'INACTIVE' ? 'Activate user' : 'Deactivate user now'}
                        >
                          <Power className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="divide-y divide-slate-100 md:hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading users…</div>
          ) : users.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No users match your filters.</div>
          ) : (
            users.slice((page - 1) * pageSize, page * pageSize).map((u) => (
              <div key={u.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">{u.fullName}</div>
                    <div className="truncate text-xs text-slate-500">{u.email || u.phone || '—'}</div>
                    <div className="mt-0.5 text-xs font-medium text-slate-700">{u.customer?.name}</div>
                  </div>
                  {renderStatus(u)}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(u.userAccesses || []).map(renderAccessChip)}
                </div>
                <div className="flex gap-2 border-t border-slate-100 pt-2.5">
                  <button type="button" onClick={() => openManage(u)} className="btn-secondary flex-1 py-1.5 text-xs">
                    <Pencil className="h-3.5 w-3.5" />
                    Manage
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleUserStatus(u)}
                    className={`btn-secondary flex-1 py-1.5 text-xs ${
                      u.effectiveStatus === 'INACTIVE' ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    <Power className="h-3.5 w-3.5" />
                    {u.effectiveStatus === 'INACTIVE' ? 'Activate' : 'Deactivate'}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
        {!loading && users.length > 0 && (
          <Pagination
            totalItems={users.length}
            page={page}
            pageSize={pageSize}
            pageSizeOptions={[10, 20, 50]}
            onPageChange={setPage}
            onPageSizeChange={(n) => {
              setPageSize(n);
              setPage(1);
            }}
            label="users"
          />
        )}
      </div>

      {/* Create User Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Central User"
        subtitle="Leave manual price blank to use the role price, or enter 0 for free."
        footer={
          <>
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" form="create-user-form" disabled={saving} className="btn-primary">
              {saving ? 'Saving…' : 'Create User'}
            </button>
          </>
        }
      >
        <form id="create-user-form" onSubmit={handleCreateUser} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label-text">Company *</label>
              <SearchableSelect
                required
                className="input-field w-full"
                value={createForm.customerId}
                onChange={(e) => setCreateForm({ ...createForm, customerId: e.target.value })}
              >
                <option value="">Select company…</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.activeUsers}/{c.userLimit} active users
                  </option>
                ))}
              </SearchableSelect>
            </div>
            <div>
              <label className="label-text">Full Name *</label>
              <input
                required
                className="input-field"
                value={createForm.fullName}
                onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
              />
            </div>
            <div>
              <label className="label-text">Email</label>
              <input
                type="email"
                className="input-field"
                value={createForm.email}
                onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
              />
            </div>
            <div>
              <label className="label-text">Phone</label>
              <input
                className="input-field"
                value={createForm.phone}
                onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
              />
            </div>
            <div>
              <label className="label-text">Inactive From (IST, optional)</label>
              <input
                type="date"
                className="input-field"
                value={createForm.inactiveFrom}
                onChange={(e) => setCreateForm({ ...createForm, inactiveFrom: e.target.value })}
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">ERP Access Assignments</h3>
              <button type="button" onClick={addDraftAccess} className="btn-secondary px-3 py-1.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Add ERP
              </button>
            </div>
            <div className="space-y-2.5">
              {createForm.accesses.map((a, idx) => (
                <div key={idx} className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[11px] font-semibold text-slate-500">ERP</label>
                    <SearchableSelect
                      required
                      className="input-field w-full"
                      value={a.erpInstanceId}
                      onChange={(e) => updateDraftAccess(idx, 'erpInstanceId', e.target.value)}
                    >
                      {erps.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                    </SearchableSelect>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[11px] font-semibold text-slate-500">Role</label>
                    <SearchableSelect
                      required
                      className="input-field w-full"
                      value={a.roleId}
                      onChange={(e) => updateDraftAccess(idx, 'roleId', e.target.value)}
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.monthlyPricePaise === 0 ? 'Free' : formatINR(r.monthlyPricePaise)})
                        </option>
                      ))}
                    </SearchableSelect>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[11px] font-semibold text-slate-500">ERP User ID *</label>
                    <input
                      required
                      className="input-field"
                      placeholder="UUID or ID"
                      value={a.externalUserId}
                      onChange={(e) => updateDraftAccess(idx, 'externalUserId', e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-semibold text-slate-500">Manual ₹</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="input-field tabular-nums"
                      placeholder="Role"
                      value={a.overridePriceRupees}
                      onChange={(e) => updateDraftAccess(idx, 'overridePriceRupees', e.target.value)}
                    />
                  </div>
                  <div className="flex items-end justify-end sm:col-span-1">
                    <button
                      type="button"
                      onClick={() => removeDraftAccess(idx)}
                      className="rounded-lg p-2 text-rose-600 hover:bg-rose-100"
                      aria-label="Remove ERP row"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </form>
      </Modal>

      {/* Manage User & Access Modal */}
      <Modal
        open={Boolean(manageUser)}
        onClose={() => setManageUser(null)}
        title={manageUser ? `Manage ${manageUser.fullName}` : ''}
        subtitle={manageUser?.customer?.name}
      >
        {manageUser && (
          <div className="space-y-6">
            <form onSubmit={saveProfile} className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
              <div>
                <label className="label-text">Full Name</label>
                <input
                  required
                  className="input-field"
                  value={editProfile.fullName}
                  onChange={(e) => setEditProfile({ ...editProfile, fullName: e.target.value })}
                />
              </div>
              <div>
                <label className="label-text">Email</label>
                <input
                  type="email"
                  className="input-field"
                  value={editProfile.email}
                  onChange={(e) => setEditProfile({ ...editProfile, email: e.target.value })}
                />
              </div>
              <div>
                <label className="label-text">Phone</label>
                <input
                  className="input-field"
                  value={editProfile.phone}
                  onChange={(e) => setEditProfile({ ...editProfile, phone: e.target.value })}
                />
              </div>
              <div>
                <label className="label-text">Inactive From (Start of Day, IST)</label>
                <div className="flex gap-1.5">
                  <input
                    type="date"
                    className="input-field"
                    value={editProfile.inactiveFrom}
                    onChange={(e) => setEditProfile({ ...editProfile, inactiveFrom: e.target.value })}
                  />
                  {manageUser.inactiveFromDate && (
                    <button
                      type="button"
                      onClick={clearSchedule}
                      className="btn-secondary shrink-0 px-2.5 text-xs"
                      title="Clear scheduled deactivation"
                    >
                      <CalendarX className="h-4 w-4 text-rose-600" />
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
                <span className="text-xs text-slate-500">
                  Current status: <strong>{manageUser.effectiveStatus}</strong>
                  {manageUser.inactiveFromDate ? ` (inactive from ${manageUser.inactiveFromDate} 00:00 IST)` : ''}
                </span>
                <button type="submit" disabled={saving} className="btn-primary">
                  Save Profile &amp; Schedule
                </button>
              </div>
            </form>

            <div>
              <h3 className="mb-2 text-sm font-bold text-slate-900">
                Assigned ERP Accesses (leave Manual ₹ blank for role price, 0 for free)
              </h3>
              <div className="space-y-2">
                {(manageUser.userAccesses || []).map((a) => (
                  <div
                    key={a.id}
                    className="grid items-center gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-12"
                  >
                    <div className="sm:col-span-3">
                      <div className="text-sm font-semibold text-slate-900">{a.erpInstance?.name}</div>
                      <Badge tone={a.isActive ? 'green' : 'red'}>{a.isActive ? 'ACTIVE' : 'DISABLED'}</Badge>
                    </div>
                    <div className="sm:col-span-3">
                      <SearchableSelect
                        aria-label="ERP role"
                        className="input-field w-full py-1.5 text-xs"
                        value={a.roleId}
                        onChange={(e) => handleUpdateAccess(a.id, { roleId: e.target.value })}
                      >
                        {roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name} ({r.monthlyPricePaise === 0 ? 'Free' : formatINR(r.monthlyPricePaise)})
                          </option>
                        ))}
                      </SearchableSelect>
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        aria-label="ERP User ID"
                        className="input-field py-1.5 text-xs"
                        defaultValue={a.externalUserId}
                        onBlur={(e) => {
                          if (e.target.value.trim() && e.target.value.trim() !== a.externalUserId) {
                            handleUpdateAccess(a.id, { externalUserId: e.target.value.trim() });
                          }
                        }}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        aria-label="Manual monthly price in INR"
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="Role price"
                        className="input-field tabular-nums py-1.5 text-xs"
                        defaultValue={
                          a.overridePricePaise !== null && a.overridePricePaise !== undefined
                            ? paiseToRupeeInput(a.overridePricePaise)
                            : ''
                        }
                        onBlur={(e) => {
                          const raw = e.target.value.trim();
                          const nextVal = raw === '' ? null : Number(raw);
                          const currentVal =
                            a.overridePricePaise !== null && a.overridePricePaise !== undefined
                              ? a.overridePricePaise / 100
                              : null;
                          if (nextVal !== currentVal) {
                            handleUpdateAccess(a.id, { overridePriceRupees: nextVal });
                          }
                        }}
                      />
                    </div>
                    <div className="flex justify-end gap-1 sm:col-span-2">
                      <button
                        type="button"
                        onClick={() => handleUpdateAccess(a.id, { isActive: !a.isActive })}
                        className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                        title={a.isActive ? 'Disable access' : 'Enable access'}
                      >
                        <Power className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveAccess(a.id)}
                        className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                        title="Remove access"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleAddAccess} className="rounded-lg border border-dashed border-slate-300 p-4">
              <div className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                Assign Another ERP
              </div>
              <div className="grid gap-2 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <SearchableSelect
                    required
                    aria-label="New ERP"
                    className="input-field w-full"
                    value={newAccess.erpInstanceId}
                    onChange={(e) => setNewAccess({ ...newAccess, erpInstanceId: e.target.value })}
                  >
                    <option value="">Select ERP…</option>
                    {erps.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                  </SearchableSelect>
                </div>
                <div className="sm:col-span-3">
                  <SearchableSelect
                    required
                    aria-label="New ERP role"
                    className="input-field w-full"
                    value={newAccess.roleId}
                    onChange={(e) => setNewAccess({ ...newAccess, roleId: e.target.value })}
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.monthlyPricePaise === 0 ? 'Free' : formatINR(r.monthlyPricePaise)})
                      </option>
                    ))}
                  </SearchableSelect>
                </div>
                <div className="sm:col-span-2">
                  <input
                    required
                    aria-label="New ERP User ID"
                    className="input-field"
                    placeholder="ERP ID"
                    value={newAccess.externalUserId}
                    onChange={(e) => setNewAccess({ ...newAccess, externalUserId: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    aria-label="Manual monthly price"
                    className="input-field tabular-nums"
                    placeholder="Manual ₹"
                    value={newAccess.overridePriceRupees}
                    onChange={(e) => setNewAccess({ ...newAccess, overridePriceRupees: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <button type="submit" disabled={saving} className="btn-primary w-full">
                    Add
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </Modal>
    </div>
  );
}
