import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Search,
  Pencil,
  Power,
  Trash2,
  Server,
  CalendarX,
  History,
  Copy,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Receipt,
  RefreshCw,
  Mail,
  ShieldCheck,
  ShieldAlert,
  Calendar,
} from 'lucide-react';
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

  // User-wise Invoice, Renewal & Timeline modal state
  const [detailUserId, setDetailUserId] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState(null);
  const [detailTab, setDetailTab] = useState('timeline');
  const [renewForm, setRenewForm] = useState({
    periodStart: '',
    billingCycleOverride: 'MONTHLY',
    notes: '',
  });
  const [schedDate, setSchedDate] = useState('');
  const [renewing, setRenewing] = useState(false);
  const [reminding, setReminding] = useState(false);

  const { showToast } = useToast();

  const loadUserDetails = async (userId, switchTab) => {
    setDetailUserId(userId);
    if (switchTab) setDetailTab(switchTab);
    setDetailLoading(true);
    try {
      const { data } = await api.get(`/users/${userId}/details`);
      setDetailData(data);
      setRenewForm({
        periodStart: data.summary?.nextRenewalDate || new Date().toISOString().slice(0, 10),
        billingCycleOverride: data.user?.customer?.billingCycle || 'MONTHLY',
        notes: `User-wise renewal for ${data.user?.fullName || ''}`.trim(),
      });
      setSchedDate(data.user?.inactiveFromDate || '');
    } catch (err) {
      showToast(getApiError(err, 'Failed to load user details'), 'error');
      setDetailUserId(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCopyId = (val) => {
    navigator.clipboard?.writeText(val);
    showToast('External ERP User ID copied');
  };

  const handleGenerateUserRenewal = async (e) => {
    e.preventDefault();
    if (!detailData?.user) return;
    setRenewing(true);
    try {
      const { data } = await api.post(`/billing/invoices/generate/${detailData.user.customerId}`, {
        periodStart: renewForm.periodStart || undefined,
        billingCycleOverride: renewForm.billingCycleOverride || undefined,
        selectedUserIds: [detailData.user.id],
        notes: renewForm.notes || undefined,
      });
      showToast(`Generated ${data.invoice?.invoiceNumber || 'renewal invoice'} for ${detailData.user.fullName}`);
      await Promise.all([loadUserDetails(detailData.user.id, 'invoices'), loadUsers(), loadMeta()]);
    } catch (err) {
      showToast(getApiError(err, 'Could not generate renewal invoice'), 'error');
    } finally {
      setRenewing(false);
    }
  };

  const handleSendUserReminder = async () => {
    if (!detailData?.user) return;
    setReminding(true);
    try {
      const { data } = await api.post(`/billing/reminders/send/${detailData.user.customerId}`, {
        invoiceId: detailData.summary?.oldestOpenInvoice?.id || null,
      });
      showToast(data.message || 'Renewal reminder sent');
    } catch (err) {
      showToast(getApiError(err, 'Failed to send renewal reminder'), 'error');
    } finally {
      setReminding(false);
    }
  };

  const handleSaveDetailSchedule = async (nextDate) => {
    if (!detailData?.user) return;
    setSaving(true);
    try {
      await api.put(`/users/${detailData.user.id}`, { inactiveFrom: nextDate || null });
      showToast(nextDate ? `Scheduled deactivation for ${nextDate}` : 'Scheduled deactivation cleared');
      await Promise.all([loadUserDetails(detailData.user.id), loadUsers(), loadMeta()]);
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFromDetail = async () => {
    if (!detailData?.user) return;
    const activate = detailData.user.effectiveStatus === 'INACTIVE';
    try {
      await api.patch(`/users/${detailData.user.id}/status`, { isActive: activate });
      showToast(activate ? `${detailData.user.fullName} activated` : `${detailData.user.fullName} deactivated`);
      await Promise.all([loadUserDetails(detailData.user.id), loadUsers(), loadMeta()]);
    } catch (err) {
      showToast(getApiError(err), 'error');
    }
  };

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

  const renderAccessChip = (a, userId) => {
    const hasOverride = a.overridePricePaise !== null && a.overridePricePaise !== undefined;
    const price = hasOverride ? a.overridePricePaise : a.role?.monthlyPricePaise || 0;
    return (
      <span
        key={a.id}
        className={`inline-flex flex-wrap items-center gap-1 rounded-lg border px-2 py-1 text-xs ${
          a.isActive
            ? 'border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
            : 'border-rose-200 bg-rose-50 text-rose-700 line-through dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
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
        <button
          type="button"
          onClick={() => loadUserDetails(userId, 'timeline')}
          className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
          title="Click to view invoice paid, deactivation date, renewal & timeline"
        >
          ID:{a.externalUserId.length > 10 ? `${a.externalUserId.slice(0, 8)}…` : a.externalUserId}
        </button>
      </span>
    );
  };

  const renderBillingMini = (u) => {
    const bs = u.billingSummary;
    if (!bs) return <span className="text-xs text-slate-400">—</span>;
    const toneClass =
      bs.deactivation?.tone === 'red'
        ? 'text-rose-700 dark:text-rose-400'
        : bs.deactivation?.tone === 'amber'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-emerald-700 dark:text-emerald-400';
    return (
      <button
        type="button"
        onClick={() => loadUserDetails(u.id, 'timeline')}
        className="group space-y-0.5 text-left text-[11px] leading-snug"
        title="Click to open full renewal & timeline details"
      >
        <div className="text-slate-700 group-hover:text-indigo-600 dark:text-slate-200">
          <strong>Paid:</strong>{' '}
          {bs.lastPaidInvoice ? (
            <>
              {bs.lastPaidInvoice.invoiceNumber}{' '}
              <span className="text-slate-400">({bs.paidThroughDate || '—'})</span>
            </>
          ) : (
            <span className="text-slate-400">None</span>
          )}
        </div>
        <div className="text-slate-600 dark:text-slate-400">
          <strong>Renews:</strong> {bs.nextRenewalDate || '—'}
        </div>
        <div className={`font-semibold ${toneClass}`}>{bs.deactivation?.label || 'Active'}</div>
      </button>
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
                <th className="px-4 py-3">ERP Access &amp; User ID</th>
                <th className="px-4 py-3">Paid / Renewal / Deactivates</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Loading users…
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    No users match your filters.
                  </td>
                </tr>
              ) : (
                users.slice((page - 1) * pageSize, page * pageSize).map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => loadUserDetails(u.id, 'timeline')}
                        className="text-left font-semibold text-indigo-700 hover:underline dark:text-indigo-400"
                        title="Click for invoices, renewal date, deactivation & timeline"
                      >
                        {u.fullName}
                      </button>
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
                        <div className="flex flex-wrap gap-1.5">
                          {u.userAccesses.map((a) => renderAccessChip(a, u.id))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">{renderBillingMini(u)}</td>
                    <td className="px-4 py-3.5">{renderStatus(u)}</td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => loadUserDetails(u.id, 'timeline')}
                          className="rounded-lg p-2 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                          title="Invoices, renewal & timeline"
                        >
                          <History className="h-4 w-4" />
                        </button>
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
                    <button
                      type="button"
                      onClick={() => loadUserDetails(u.id, 'timeline')}
                      className="text-left font-semibold text-indigo-700 hover:underline dark:text-indigo-400"
                    >
                      {u.fullName}
                    </button>
                    <div className="truncate text-xs text-slate-500">{u.email || u.phone || '—'}</div>
                    <div className="mt-0.5 text-xs font-medium text-slate-700">{u.customer?.name}</div>
                  </div>
                  {renderStatus(u)}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(u.userAccesses || []).map((a) => renderAccessChip(a, u.id))}
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">{renderBillingMini(u)}</div>
                <div className="flex gap-2 border-t border-slate-100 pt-2.5">
                  <button
                    type="button"
                    onClick={() => loadUserDetails(u.id, 'timeline')}
                    className="btn-secondary flex-1 py-1.5 text-xs text-indigo-700 dark:text-indigo-300"
                  >
                    <History className="h-3.5 w-3.5" />
                    Timeline
                  </button>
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

      {/* User-Wise Invoice, Renewal, Deactivation & Timeline Modal */}
      <Modal
        open={Boolean(detailUserId)}
        onClose={() => {
          setDetailUserId(null);
          setDetailData(null);
        }}
        size="xl"
        title={detailData?.user ? `${detailData.user.fullName} — Invoices, Renewal & Timeline` : 'Loading user…'}
        subtitle={
          detailData?.user
            ? `${detailData.user.customer?.name} • ${detailData.user.email || detailData.user.phone || 'No contact'}`
            : ''
        }
      >
        {detailLoading && !detailData ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading user history &amp; renewal timeline…</div>
        ) : detailData?.user ? (
          <div className="space-y-5">
            {/* Live License & Identity Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/60">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-sm font-black text-white">
                  {detailData.user.fullName.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900">{detailData.user.fullName}</span>
                    <Badge tone={statusTone(detailData.user.effectiveStatus)}>
                      {detailData.user.effectiveStatus}
                    </Badge>
                    <Badge tone={detailData.summary.licenseCheck?.allowed ? 'green' : 'red'}>
                      {detailData.summary.licenseCheck?.allowed ? (
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="h-3 w-3" /> ERP ALLOWED
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <ShieldAlert className="h-3 w-3" /> {detailData.summary.licenseCheck?.reason || 'BLOCKED'}
                        </span>
                      )}
                    </Badge>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {detailData.summary.licenseCheck?.message}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] uppercase tracking-wide text-slate-500">Monthly Rate</div>
                <div className="tabular-nums text-lg font-extrabold text-slate-900">
                  {formatINR(detailData.summary.monthlyChargePaise)}/mo
                </div>
              </div>
            </div>

            {/* 4 Key Dates & Billing Cards */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Last Invoice Paid
                </div>
                {detailData.summary.lastPaidInvoice ? (
                  <>
                    <div className="mt-1 text-sm font-extrabold text-emerald-950 dark:text-emerald-100">
                      {detailData.summary.lastPaidInvoice.invoiceNumber}
                    </div>
                    <div className="mt-0.5 text-[11px] text-emerald-800 dark:text-emerald-300">
                      Share: <strong>{formatINR(detailData.summary.lastPaidInvoice.userSharePaise)}</strong>
                      {detailData.summary.lastPaidInvoice.paymentMethod && (
                        <> • {detailData.summary.lastPaidInvoice.paymentMethod}</>
                      )}
                    </div>
                    <div className="text-[10.5px] text-emerald-700/80 dark:text-emerald-400">
                      Paid {detailData.summary.lastPaidInvoice.paymentDate || '—'}
                    </div>
                  </>
                ) : (
                  <div className="mt-1.5 text-xs font-medium text-emerald-800/80">No paid invoice yet</div>
                )}
              </div>

              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 dark:border-blue-900/60 dark:bg-blue-950/30">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-blue-800 dark:text-blue-300">
                  <Calendar className="h-3.5 w-3.5" /> Paid Through
                </div>
                <div className="tabular-nums mt-1 text-sm font-extrabold text-blue-950 dark:text-blue-100">
                  {detailData.summary.paidThroughDate || 'Not covered'}
                </div>
                <div className="mt-0.5 text-[11px] text-blue-800 dark:text-blue-300">
                  Grace period: {detailData.summary.graceDays} days
                </div>
              </div>

              <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/30">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-indigo-800 dark:text-indigo-300">
                  <Clock className="h-3.5 w-3.5" /> Next Renewal Date
                </div>
                <div className="tabular-nums mt-1 text-sm font-extrabold text-indigo-950 dark:text-indigo-100">
                  {detailData.summary.nextRenewalDate || '—'}
                </div>
                <div className="mt-0.5 text-[11px] text-indigo-800 dark:text-indigo-300">
                  {detailData.summary.daysUntilRenewal !== null
                    ? detailData.summary.daysUntilRenewal >= 0
                      ? `In ${detailData.summary.daysUntilRenewal} day(s)`
                      : `${Math.abs(detailData.summary.daysUntilRenewal)} day(s) past due`
                    : '—'}
                </div>
              </div>

              <div
                className={`rounded-xl border p-3.5 ${
                  detailData.summary.deactivation?.tone === 'red'
                    ? 'border-rose-200 bg-rose-50/80 dark:border-rose-900/60 dark:bg-rose-950/30'
                    : detailData.summary.deactivation?.tone === 'amber'
                    ? 'border-amber-200 bg-amber-50/80 dark:border-amber-900/60 dark:bg-amber-950/30'
                    : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-700 dark:text-slate-200">
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-600" /> Deactivation Date
                </div>
                <div className="mt-1 text-sm font-extrabold text-slate-900">
                  {detailData.summary.deactivation?.label || 'Active'}
                </div>
                <div className="mt-0.5 text-[10.5px] leading-snug text-slate-600">
                  {detailData.summary.deactivation?.detail}
                </div>
              </div>
            </div>

            {/* External ERP User IDs (full copyable) */}
            {(detailData.user.userAccesses || []).length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Assigned ERP User IDs
                </div>
                <div className="flex flex-wrap gap-2">
                  {detailData.user.userAccesses.map((a) => (
                    <div
                      key={a.id}
                      className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <Server className="h-3.5 w-3.5 text-slate-400" />
                      <strong>{a.erpInstance?.name}</strong>
                      <span className="text-slate-400">•</span>
                      <span>{a.role?.name}</span>
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        {a.externalUserId}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyId(a.externalUserId)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600"
                        title="Copy ERP User ID"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Tabs */}
            <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
              {[
                ['timeline', `Timeline (${(detailData.timeline || []).length})`, History],
                ['invoices', `Invoices (${(detailData.invoices || []).length})`, Receipt],
                ['renew', 'User Renewal & Schedule', RefreshCw],
              ].map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDetailTab(key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    detailTab === key
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {/* Tab 1: Visual Chronological Timeline */}
            {detailTab === 'timeline' && (
              <div className="relative space-y-3 pl-6 before:absolute before:bottom-2 before:left-[9px] before:top-2 before:w-px before:bg-slate-200 dark:before:bg-slate-700">
                {(detailData.timeline || []).length === 0 ? (
                  <div className="py-6 text-center text-sm text-slate-500">No timeline events yet.</div>
                ) : (
                  detailData.timeline.map((ev) => {
                    const dotColor =
                      ev.tone === 'green'
                        ? 'bg-emerald-500'
                        : ev.tone === 'red'
                        ? 'bg-rose-500'
                        : ev.tone === 'amber'
                        ? 'bg-amber-500'
                        : ev.tone === 'blue'
                        ? 'bg-blue-500'
                        : ev.tone === 'indigo'
                        ? 'bg-indigo-500'
                        : 'bg-slate-400';
                    return (
                      <div
                        key={ev.id}
                        className={`relative rounded-xl border p-3 text-xs ${
                          ev.isFuture
                            ? 'border-dashed border-indigo-300 bg-indigo-50/40 dark:border-indigo-700 dark:bg-indigo-950/20'
                            : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'
                        }`}
                      >
                        <span
                          className={`absolute -left-[22px] top-3.5 h-3 w-3 rounded-full ring-4 ring-white dark:ring-slate-900 ${dotColor}`}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-bold text-slate-900">
                            <span>{ev.title}</span>
                            {ev.isFuture && <Badge tone="indigo">UPCOMING</Badge>}
                          </div>
                          <span className="tabular-nums text-[11px] text-slate-500">
                            {String(ev.date).slice(0, 10)}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-600">{ev.description}</p>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Tab 2: User-Wise Invoices */}
            {detailTab === 'invoices' && (
              <div className="space-y-3">
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                  <table className="w-full min-w-[680px] text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">Invoice #</th>
                        <th className="px-3 py-2.5">Period</th>
                        <th className="px-3 py-2.5">Due</th>
                        <th className="px-3 py-2.5 text-right">User Share</th>
                        <th className="px-3 py-2.5 text-right">Invoice Total</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5">Payment</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(detailData.invoices || []).length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-3 py-6 text-center text-slate-500">
                            No invoices found for this company.
                          </td>
                        </tr>
                      ) : (
                        detailData.invoices.map((inv) => (
                          <tr key={inv.id}>
                            <td className="px-3 py-2.5 font-semibold text-slate-900">
                              <Link to="/billing" className="hover:text-indigo-600 hover:underline">
                                {inv.invoiceNumber}
                              </Link>
                            </td>
                            <td className="px-3 py-2.5 tabular-nums text-slate-600">
                              {inv.periodStart} → {inv.periodEnd}
                            </td>
                            <td className="px-3 py-2.5 tabular-nums text-slate-600">{inv.dueDate}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {inv.includedUser ? (
                                <div>
                                  <strong className="text-slate-900">{formatINR(inv.userChargePaise)}</strong>
                                  <div className="text-[10px] text-slate-500">{inv.userRoleCharged || '—'}</div>
                                </div>
                              ) : (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800">
                                  Excluded ({inv.skippedReason || 'not selected'})
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                              {formatINR(inv.totalPaise, { decimals: 2 })}
                            </td>
                            <td className="px-3 py-2.5">
                              <Badge tone={statusTone(inv.status)}>{inv.status}</Badge>
                            </td>
                            <td className="px-3 py-2.5 text-[11px] text-slate-600">
                              {(inv.payments || []).length > 0 ? (
                                inv.payments.map((p) => (
                                  <div key={p.id}>
                                    {p.method} • {p.paymentDate}
                                  </div>
                                ))
                              ) : inv.status === 'VOID' ? (
                                <span className="text-slate-400">Voided</span>
                              ) : (
                                <Link to="/payments" className="font-semibold text-indigo-600 hover:underline">
                                  Record Payment
                                </Link>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Tab 3: User-Wise Renewal & Deactivation Controls */}
            {detailTab === 'renew' && (
              <div className="grid gap-4 lg:grid-cols-2">
                <form
                  onSubmit={handleGenerateUserRenewal}
                  className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/20"
                >
                  <div className="text-sm font-bold text-slate-900">Create User-Wise Renewal Invoice</div>
                  <p className="text-xs text-slate-600">
                    Generates a selective invoice billing only <strong>{detailData.user.fullName}</strong> (est.{' '}
                    <strong>{formatINR(detailData.summary.monthlyChargePaise)}/mo</strong> ex-GST).
                  </p>
                  <div>
                    <label className="label-text">Period Start Date</label>
                    <input
                      type="date"
                      required
                      className="input-field"
                      value={renewForm.periodStart}
                      onChange={(e) => setRenewForm({ ...renewForm, periodStart: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label-text">Renewal Cycle</label>
                    <SearchableSelect
                      className="input-field w-full"
                      value={renewForm.billingCycleOverride}
                      onChange={(e) => setRenewForm({ ...renewForm, billingCycleOverride: e.target.value })}
                    >
                      <option value="MONTHLY">Monthly (1 mo)</option>
                      <option value="QUARTERLY">Quarterly (3 mo • 3% off)</option>
                      <option value="HALF_YEARLY">Half-Yearly (6 mo • 6% off)</option>
                      <option value="YEARLY">Yearly (12 mo • 12% off)</option>
                      <option value="TWO_YEARLY">2 Years (24 mo • 18% off)</option>
                      <option value="THREE_YEARLY">3 Years (36 mo • 22% off)</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="label-text">Notes</label>
                    <input
                      className="input-field"
                      value={renewForm.notes}
                      onChange={(e) => setRenewForm({ ...renewForm, notes: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button type="submit" disabled={renewing} className="btn-primary flex-1 text-xs">
                      <RefreshCw className={`h-3.5 w-3.5 ${renewing ? 'animate-spin' : ''}`} />
                      {renewing ? 'Generating…' : 'Generate User Renewal'}
                    </button>
                    <button
                      type="button"
                      disabled={reminding}
                      onClick={handleSendUserReminder}
                      className="btn-secondary text-xs"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      {reminding ? 'Sending…' : 'Send Notice'}
                    </button>
                  </div>
                </form>

                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/40">
                  <div className="text-sm font-bold text-slate-900">Deactivation Schedule (IST)</div>
                  <p className="text-xs text-slate-600">
                    Schedule an automatic stop date (00:00 IST) for this user, or deactivate/reactivate immediately.
                  </p>
                  <div>
                    <label className="label-text">Inactive From (IST)</label>
                    <input
                      type="date"
                      className="input-field"
                      value={schedDate}
                      onChange={(e) => setSchedDate(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveDetailSchedule(schedDate)}
                      className="btn-primary flex-1 text-xs"
                    >
                      Save Deactivation Date
                    </button>
                    {detailData.user.inactiveFromDate && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSaveDetailSchedule(null)}
                        className="btn-secondary text-xs"
                      >
                        <CalendarX className="h-3.5 w-3.5 text-rose-600" />
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={handleToggleFromDetail}
                      className={`w-full ${
                        detailData.user.effectiveStatus === 'INACTIVE' ? 'btn-primary' : 'btn-danger'
                      } text-xs`}
                    >
                      <Power className="h-3.5 w-3.5" />
                      {detailData.user.effectiveStatus === 'INACTIVE'
                        ? 'Reactivate User Now'
                        : 'Deactivate User Immediately'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : null}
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
