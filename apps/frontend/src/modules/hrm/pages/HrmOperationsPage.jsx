import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  SlidersHorizontal, Building2, Clock, HelpCircle, Package, FileText,
  RefreshCw, Plus, Trash2, CheckCircle2, ExternalLink, ShieldCheck, ShieldOff,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import {
  HrmPageHeader, HrmUnderlineTabs, HrmStatusBadge, HrmModal, HrmEmptyState,
} from '../components/HrmUI';
import { fmtHHMMTo12, todayIstStr, toastSuccess, toastError, extractErrMsg } from '../utils/hrmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

export default function HrmOperationsPage() {
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'MAIN_MASTER';

  const [tab, setTab] = useState('departments'); // departments | shifts | requests | assets | documents | sync
  const [departments, setDepartments] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [requests, setRequests] = useState([]);
  const [assets, setAssets] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [syncing, setSyncing] = useState(false);

  // Forms
  const [deptForm, setDeptForm] = useState({ name: '', code: '', description: '' });
  const [shiftModal, setShiftModal] = useState(false);
  const [shiftForm, setShiftForm] = useState({ name: '', code: '', startTime: '09:00', endTime: '18:00', graceMinutes: 15, breakMinutes: 60, halfDayHours: 4, fullDayHours: 8, color: '#4F46E5', isDefault: false });
  const [reqModal, setReqModal] = useState(false);
  const [reqForm, setReqForm] = useState({ requestType: 'SHIFT_CHANGE', subject: '', description: '', priority: 'NORMAL' });
  const [assetModal, setAssetModal] = useState(false);
  const [assetForm, setAssetForm] = useState({ userId: '', assetName: '', assetCode: '', category: 'EQUIPMENT', serialNo: '', issuedDate: todayIstStr(), notes: '' });
  const [docModal, setDocModal] = useState(false);
  const [docForm, setDocForm] = useState({ title: '', category: 'POLICY', fileUrl: '', isCompanyWide: true, userId: '', notes: '' });

  const loadAll = useCallback(async () => {
    try {
      const [dRes, sRes, rRes, aRes, docRes, eRes] = await Promise.allSettled([
        api.get('/hrm/departments'),
        api.get('/hrm/shifts'),
        api.get('/hrm/requests'),
        api.get('/hrm/assets'),
        api.get('/hrm/documents'),
        api.get('/hrm/employees', { params: { includeInactive: 'true' } }),
      ]);
      if (dRes.status === 'fulfilled') setDepartments(dRes.value.data || []);
      if (sRes.status === 'fulfilled') setShifts(sRes.value.data || []);
      if (rRes.status === 'fulfilled') setRequests(rRes.value.data || []);
      if (aRes.status === 'fulfilled') setAssets(aRes.value.data || []);
      if (docRes.status === 'fulfilled') setDocuments(docRes.value.data || []);
      if (eRes.status === 'fulfilled') setEmployees(eRes.value.data || []);
    } catch (err) {
      toastError('Failed to load operations', extractErrMsg(err));
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAddDept = async (e) => {
    e.preventDefault();
    try {
      await api.post('/hrm/departments', deptForm);
      setDeptForm({ name: '', code: '', description: '' });
      toastSuccess('Department created');
      loadAll();
    } catch (err) { toastError('Create failed', extractErrMsg(err)); }
  };

  const handleSaveShift = async () => {
    try {
      await api.post('/hrm/shifts', shiftForm);
      setShiftModal(false);
      setShiftForm({ name: '', code: '', startTime: '09:00', endTime: '18:00', graceMinutes: 15, breakMinutes: 60, halfDayHours: 4, fullDayHours: 8, color: '#4F46E5', isDefault: false });
      toastSuccess('Shift created');
      loadAll();
    } catch (err) { toastError('Create failed', extractErrMsg(err)); }
  };

  const handleCreateReq = async () => {
    try {
      await api.post('/hrm/requests', reqForm);
      setReqModal(false);
      setReqForm({ requestType: 'SHIFT_CHANGE', subject: '', description: '', priority: 'NORMAL' });
      toastSuccess('HR Request submitted');
      loadAll();
    } catch (err) { toastError('Submit failed', extractErrMsg(err)); }
  };

  const handleResolveReq = async (id, status) => {
    try {
      await api.patch(`/hrm/requests/${id}`, { status });
      toastSuccess(`Request marked ${status}`);
      loadAll();
    } catch (err) { toastError('Update failed', extractErrMsg(err)); }
  };

  const handleSaveAsset = async () => {
    try {
      await api.post('/hrm/assets', assetForm);
      setAssetModal(false);
      setAssetForm({ userId: '', assetName: '', assetCode: '', category: 'EQUIPMENT', serialNo: '', issuedDate: todayIstStr(), notes: '' });
      toastSuccess('Asset allocated');
      loadAll();
    } catch (err) { toastError('Save failed', extractErrMsg(err)); }
  };

  const handleSaveDoc = async () => {
    try {
      await api.post('/hrm/documents', docForm);
      setDocModal(false);
      setDocForm({ title: '', category: 'POLICY', fileUrl: '', isCompanyWide: true, userId: '', notes: '' });
      toastSuccess('Document saved');
      loadAll();
    } catch (err) { toastError('Save failed', extractErrMsg(err)); }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await api.post('/hrm/sync-users', {});
      toastSuccess(`Synced ${res.data.totalUsers} users with HRM`);
      loadAll();
    } catch (err) { toastError('Sync failed', extractErrMsg(err)); }
    finally { setSyncing(false); }
  };

  const inputCls = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white';

  return (
    <div className="space-y-5">
      <HrmPageHeader
        icon={SlidersHorizontal}
        title="HR Operations"
        badge="HRM"
        subtitle="Manage departments, shifts, HR helpdesk requests, employee assets, policies & User Management sync."
      />

      <HrmUnderlineTabs
        tabs={[
          { value: 'departments', label: 'Departments', count: departments.length },
          { value: 'shifts', label: 'Shifts Master', count: shifts.length },
          { value: 'requests', label: 'HR Helpdesk', count: requests.filter((r) => r.status === 'OPEN').length },
          { value: 'assets', label: 'Assets Issued', count: assets.length },
          { value: 'documents', label: 'Policies & Docs', count: documents.length },
          { value: 'sync', label: 'User Sync' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {/* DEPARTMENTS */}
      {tab === 'departments' && (
        <div className="space-y-4">
          {isAdmin && (
            <form onSubmit={handleAddDept} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-wrap gap-2.5">
              <input required placeholder="Department name" value={deptForm.name} onChange={(e) => setDeptForm((p) => ({ ...p, name: e.target.value }))} className="flex-1 min-w-[180px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
              <input placeholder="Code (e.g. QC)" value={deptForm.code} onChange={(e) => setDeptForm((p) => ({ ...p, code: e.target.value }))} className="w-28 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
              <input placeholder="Description" value={deptForm.description} onChange={(e) => setDeptForm((p) => ({ ...p, description: e.target.value }))} className="flex-1 min-w-[180px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
              <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer"><Plus className="h-3.5 w-3.5" /> Add</button>
            </form>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {departments.map((d) => (
              <div key={d.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-slate-300 transition-colors dark:border-slate-800 dark:bg-slate-900 flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600 border border-slate-200/70 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
                      <Building2 className="h-3.5 w-3.5" />
                    </span>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{d.name}</p>
                    {d.code && <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">{d.code}</span>}
                  </div>
                  <p className="text-xs text-slate-500 mt-1.5">{d.description || '—'}</p>
                  <p className="text-[11px] font-bold text-blue-600 dark:text-blue-400 mt-2">{d.employeeCount || 0} employee(s)</p>
                </div>
                {isAdmin && (
                  <button onClick={async () => { await api.delete(`/hrm/departments/${d.id}`); loadAll(); }} className="text-rose-500 p-1 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SHIFTS MASTER */}
      {tab === 'shifts' && (
        <div className="space-y-4">
          {isAdmin && (
            <div className="flex justify-end">
              <button onClick={() => setShiftModal(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white cursor-pointer"><Plus className="h-3.5 w-3.5" /> Add Shift</button>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {shifts.map((s) => (
              <div key={s.id} className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:shadow-md transition-all dark:border-slate-800 dark:bg-slate-900 space-y-2">
                <div className="absolute top-0 left-0 right-0 h-1.5" style={{ backgroundColor: s.color }} />
                <div className="flex items-center justify-between pt-0.5">
                  <span className="inline-flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
                    <span className="h-3 w-3 rounded-full shadow-xs" style={{ backgroundColor: s.color }} />
                    {s.name}
                  </span>
                  {s.isDefault && <HrmStatusBadge status="APPROVED" label="Default" />}
                </div>
                <p className="text-xs font-extrabold" style={{ color: s.color }}>{fmtHHMMTo12(s.startTime)} – {fmtHHMMTo12(s.endTime)}</p>
                <p className="text-[11px] text-slate-500">Grace: {s.graceMinutes}m · Break: {s.breakMinutes}m · Full day: {s.fullDayHours}h</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* HR HELPDESK */}
      {tab === 'requests' && (
        <div className="space-y-4">
          {isAdmin && (
          <div className="flex justify-end">
            <button onClick={() => setReqModal(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white cursor-pointer"><Plus className="h-3.5 w-3.5" /> Raise Request</button>
          </div>
          )}
          {requests.length === 0 ? (
            <HrmEmptyState icon={HelpCircle} title="No HR requests" description="Raise shift change, regularization, document, or payroll queries here." />
          ) : (
            <div className="space-y-2.5">
              {requests.map((r) => (
                <div key={r.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-extrabold text-slate-900 dark:text-white">{r.subject}</p>
                      <HrmStatusBadge status={r.status} />
                      <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold">{r.requestType.replace(/_/g, ' ')}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{r.user?.name} ({r.user?.empId}) · {r.description || '—'}</p>
                  </div>
                  {isAdmin && r.status !== 'RESOLVED' && (
                    <div className="flex gap-1.5">
                      <button onClick={() => handleResolveReq(r.id, 'RESOLVED')} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer">Resolve</button>
                      <button onClick={() => handleResolveReq(r.id, 'REJECTED')} className="rounded-lg bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer">Reject</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ASSETS */}
      {tab === 'assets' && (
        <div className="space-y-4">
          {isAdmin && <div className="flex justify-end"><button onClick={() => setAssetModal(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white cursor-pointer"><Plus className="h-3.5 w-3.5" /> Issue Asset</button></div>}
          {assets.length === 0 ? <HrmEmptyState icon={Package} title="No assets allocated" description="Track PPE kits, ID cards, uniforms, laptops, and keys issued to staff." /> : (
            <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70">
                  <tr>
                    <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Employee</th>
                    <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Asset</th>
                    <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Category</th>
                    <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Issued Date</th>
                    <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Status</th>
                    {isAdmin && <th className="px-4 py-3 text-right text-[10px] font-bold uppercase text-slate-500">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {assets.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-3 font-bold">{a.user?.name}</td>
                      <td className="px-4 py-3"><p className="font-semibold">{a.assetName}</p><p className="text-[10px] text-slate-500">{a.assetCode || a.serialNo || '—'}</p></td>
                      <td className="px-4 py-3">{a.category}</td>
                      <td className="px-4 py-3">{a.issuedDate || '—'}</td>
                      <td className="px-4 py-3"><HrmStatusBadge status={a.status} /></td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-right">
                          <button onClick={async () => { await api.delete(`/hrm/assets/${a.id}`); loadAll(); }} className="text-rose-500 p-1 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* DOCUMENTS */}
      {tab === 'documents' && (
        <div className="space-y-4">
          {isAdmin && <div className="flex justify-end"><button onClick={() => setDocModal(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white cursor-pointer"><Plus className="h-3.5 w-3.5" /> Add Document</button></div>}
          {documents.length === 0 ? <HrmEmptyState icon={FileText} title="No policies or documents yet" description="Link employee handbooks, SOPs, offer letters, or safety policies." /> : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {documents.map((d) => (
                <div key={d.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-2">
                  <div className="flex items-start justify-between">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{d.title}</p>
                    <HrmStatusBadge status="OPEN" label={d.category} />
                  </div>
                  <p className="text-[11px] text-slate-500">{d.isCompanyWide ? 'Company-wide Policy' : `Employee: ${d.user?.name || ''}`}</p>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <a href={d.fileUrl} target="_blank" rel="noreferrer" className="text-xs font-bold text-indigo-600 hover:underline inline-flex items-center gap-1"><ExternalLink className="h-3 w-3" /> Open</a>
                    {isAdmin && <button onClick={async () => { await api.delete(`/hrm/documents/${d.id}`); loadAll(); }} className="text-rose-500 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* USER SYNC STATUS */}
      {tab === 'sync' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">User Management Live Sync</h3>
              <p className="text-xs text-slate-500 mt-0.5">Existing User Management code (/admin/users) is untouched. HRM reads & syncs directly from the Prisma User table.</p>
            </div>
            <div className="flex gap-2">
              <Link to="/admin/users" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                <ExternalLink className="h-3.5 w-3.5" /> Open /admin/users
              </Link>
              {isAdmin && (
                <button onClick={handleSync} disabled={syncing} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer">
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> Sync Now
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl bg-indigo-50 dark:bg-indigo-500/10 p-4"><p className="text-slate-500">Total Users</p><p className="text-2xl font-extrabold text-indigo-700 dark:text-indigo-300 mt-1">{employees.length}</p></div>
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-500/10 p-4"><p className="flex items-center gap-1 text-emerald-700 dark:text-emerald-300"><ShieldCheck className="h-3.5 w-3.5" /> With App Access</p><p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 mt-1">{employees.filter((e) => e.hasAppAccess).length}</p></div>
            <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 p-4"><p className="flex items-center gap-1 text-amber-700 dark:text-amber-300"><ShieldOff className="h-3.5 w-3.5" /> Without App Access</p><p className="text-2xl font-extrabold text-amber-700 dark:text-amber-300 mt-1">{employees.filter((e) => !e.hasAppAccess).length}</p></div>
          </div>
        </div>
      )}

      {/* Modals */}
      <HrmModal open={shiftModal} onClose={() => setShiftModal(false)} title="Create Shift" maxWidth="max-w-md"
        footer={<><button onClick={() => setShiftModal(false)} className="rounded-xl border px-4 py-2 text-xs font-bold cursor-pointer">Cancel</button><button onClick={handleSaveShift} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white cursor-pointer">Save Shift</button></>}>
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div><label className="block font-bold mb-1">Name *</label><input className={inputCls} value={shiftForm.name} onChange={(e) => setShiftForm((p) => ({ ...p, name: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Code *</label><input className={inputCls} value={shiftForm.code} onChange={(e) => setShiftForm((p) => ({ ...p, code: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Start Time</label><input type="time" className={inputCls} value={shiftForm.startTime} onChange={(e) => setShiftForm((p) => ({ ...p, startTime: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">End Time</label><input type="time" className={inputCls} value={shiftForm.endTime} onChange={(e) => setShiftForm((p) => ({ ...p, endTime: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Grace (min)</label><input type="number" className={inputCls} value={shiftForm.graceMinutes} onChange={(e) => setShiftForm((p) => ({ ...p, graceMinutes: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Full Day (hrs)</label><input type="number" step="0.5" className={inputCls} value={shiftForm.fullDayHours} onChange={(e) => setShiftForm((p) => ({ ...p, fullDayHours: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Badge Color</label><input type="color" className="h-9 w-full rounded-xl border border-slate-200" value={shiftForm.color} onChange={(e) => setShiftForm((p) => ({ ...p, color: e.target.value }))} /></div>
          <label className="flex items-center gap-2 font-semibold pt-5 cursor-pointer"><input type="checkbox" checked={shiftForm.isDefault} onChange={(e) => setShiftForm((p) => ({ ...p, isDefault: e.target.checked }))} /> Default Shift</label>
        </div>
      </HrmModal>

      <HrmModal open={reqModal} onClose={() => setReqModal(false)} title="Raise HR Request" maxWidth="max-w-md"
        footer={<><button onClick={() => setReqModal(false)} className="rounded-xl border px-4 py-2 text-xs font-bold cursor-pointer">Cancel</button><button onClick={handleCreateReq} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white cursor-pointer">Submit</button></>}>
        <div className="space-y-3 text-xs">
          <div><label className="block font-bold mb-1">Type</label><SearchableSelect className={inputCls} value={reqForm.requestType} onChange={(e) => setReqForm((p) => ({ ...p, requestType: e.target.value }))}>{['SHIFT_CHANGE', 'ATTENDANCE_REGULARIZATION', 'DOCUMENT', 'PAYROLL', 'GRIEVANCE', 'IT_ACCESS', 'OTHER'].map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}</SearchableSelect></div>
          <div><label className="block font-bold mb-1">Subject *</label><input className={inputCls} value={reqForm.subject} onChange={(e) => setReqForm((p) => ({ ...p, subject: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Description</label><textarea rows={3} className={inputCls} value={reqForm.description} onChange={(e) => setReqForm((p) => ({ ...p, description: e.target.value }))} /></div>
        </div>
      </HrmModal>

      <HrmModal open={assetModal} onClose={() => setAssetModal(false)} title="Issue Employee Asset" maxWidth="max-w-md"
        footer={<><button onClick={() => setAssetModal(false)} className="rounded-xl border px-4 py-2 text-xs font-bold cursor-pointer">Cancel</button><button onClick={handleSaveAsset} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white cursor-pointer">Save</button></>}>
        <div className="space-y-3 text-xs">
          <div><label className="block font-bold mb-1">Employee *</label><SearchableSelect className={inputCls} value={assetForm.userId} onChange={(e) => setAssetForm((p) => ({ ...p, userId: e.target.value }))}><option value="">Select Employee</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.empId} — {e.name}</option>)}</SearchableSelect></div>
          <div><label className="block font-bold mb-1">Asset Name *</label><input className={inputCls} value={assetForm.assetName} onChange={(e) => setAssetForm((p) => ({ ...p, assetName: e.target.value }))} placeholder="PPE Kit / Laptop / ID Card" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block font-bold mb-1">Asset Code</label><input className={inputCls} value={assetForm.assetCode} onChange={(e) => setAssetForm((p) => ({ ...p, assetCode: e.target.value }))} /></div>
            <div><label className="block font-bold mb-1">Category</label><SearchableSelect className={inputCls} value={assetForm.category} onChange={(e) => setAssetForm((p) => ({ ...p, category: e.target.value }))}>{['EQUIPMENT', 'PPE', 'UNIFORM', 'ID_CARD', 'LAPTOP', 'MOBILE', 'KEYS'].map((c) => <option key={c} value={c}>{c}</option>)}</SearchableSelect></div>
          </div>
          <div><label className="block font-bold mb-1">Issued Date</label><input type="date" className={inputCls} value={assetForm.issuedDate} onChange={(e) => setAssetForm((p) => ({ ...p, issuedDate: e.target.value }))} /></div>
        </div>
      </HrmModal>

      <HrmModal open={docModal} onClose={() => setDocModal(false)} title="Add Policy / Document" maxWidth="max-w-md"
        footer={<><button onClick={() => setDocModal(false)} className="rounded-xl border px-4 py-2 text-xs font-bold cursor-pointer">Cancel</button><button onClick={handleSaveDoc} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white cursor-pointer">Save</button></>}>
        <div className="space-y-3 text-xs">
          <div><label className="block font-bold mb-1">Title *</label><input className={inputCls} value={docForm.title} onChange={(e) => setDocForm((p) => ({ ...p, title: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Category</label><SearchableSelect className={inputCls} value={docForm.category} onChange={(e) => setDocForm((p) => ({ ...p, category: e.target.value }))}>{['POLICY', 'HANDBOOK', 'SOP', 'OFFER_LETTER', 'CONTRACT', 'ID_PROOF', 'OTHER'].map((c) => <option key={c} value={c}>{c}</option>)}</SearchableSelect></div>
          <div><label className="block font-bold mb-1">File URL / Link *</label><input className={inputCls} value={docForm.fileUrl} onChange={(e) => setDocForm((p) => ({ ...p, fileUrl: e.target.value }))} placeholder="https://..." /></div>
          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer"><input type="checkbox" checked={docForm.isCompanyWide} onChange={(e) => setDocForm((p) => ({ ...p, isCompanyWide: e.target.checked }))} /> Visible to all employees</label>
          {!docForm.isCompanyWide && (
            <div><label className="block font-bold mb-1">Employee</label><SearchableSelect className={inputCls} value={docForm.userId} onChange={(e) => setDocForm((p) => ({ ...p, userId: e.target.value }))}><option value="">Select</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.empId} — {e.name}</option>)}</SearchableSelect></div>
          )}
        </div>
      </HrmModal>
    </div>
  );
}
