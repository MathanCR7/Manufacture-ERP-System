import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  UserPlus, RefreshCw, Download, Search, ShieldCheck, ShieldOff,
  CheckCircle2, Clock, Users, Edit3, ClipboardCheck, Trash2, Plus,
  ExternalLink, Camera, Sparkles, ArrowRight, ArrowLeft, Eye,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import {
  HrmPageHeader, HrmKpiCard, HrmStatusBadge, HrmAvatar, HrmModal, HrmEmptyState,
} from '../components/HrmUI';
import {
  ROLE_OPTIONS, EMPLOYMENT_TYPES, ONBOARDING_STATUSES, BGV_STATUSES,
  BLOOD_GROUPS, GENDERS, MARITAL_STATUSES,
  fmtDateDisplay, fmtDateInput, todayIstStr, formatRole,
  generateInitialsPhoto, fileToDataUrl, downloadHrmExcelReport,
  toastSuccess, toastError, extractErrMsg,
} from '../utils/hrmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const EMPTY_FORM = {
  hasAppAccess: true,
  empId: '',
  name: '',
  username: '',
  email: '',
  password: '',
  role: 'PRODUCTION_STAFF',
  contactNo: '+91 ',
  dob: '',
  doj: todayIstStr(),
  gender: 'Male',
  bloodGroup: 'O+',
  fatherName: '',
  fatherContact: '+91 ',
  motherName: '',
  spouseName: '',
  presentAddress: '',
  permanentAddress: '',
  aadhar: '',
  pan: '',
  epfoNo: '',
  esiNo: '',
  bankAccountName: '',
  bankName: '',
  bankAccountNo: '',
  bankBranch: '',
  bankIfsc: '',
  grossPay: '',
  yearlyCtc: '',
  workingHours: '8 hrs/day',
  profilePhoto: '',
  // Excess HRM Profile fields (stored in hrm_employee_profiles)
  department: 'Production',
  designation: '',
  employmentType: 'FULL_TIME',
  workLocation: 'Main Plant',
  reportingManagerId: '',
  defaultShiftId: '',
  probationEndDate: '',
  confirmationDate: '',
  noticePeriodDays: 30,
  maritalStatus: 'Single',
  nationality: 'Indian',
  personalEmail: '',
  emergencyContactName: '',
  emergencyContactRelation: '',
  emergencyContactPhone: '',
  badgeCode: '',
  biometricId: '',
  uanNumber: '',
  panVerified: false,
  aadharVerified: false,
  onboardingStatus: 'IN_PROGRESS',
  offerLetterNo: '',
  offerDate: '',
  bgvStatus: 'PENDING',
  assetIssuedNotes: '',
  hrRemarks: '',
  skillsText: '',
};

export default function HrmOnboardingPage() {
  const [searchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'MAIN_MASTER';

  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const [search, setSearch] = useState('');
  const [accessFilter, setAccessFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');

  // Onboarding / Edit Modal
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [step, setStep] = useState(1); // 1: Access & Identity | 2: Personal, Statutory & Bank | 3: HRM & Excess Details
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // Checklist Drawer / Modal
  const [checklistEmp, setChecklistEmp] = useState(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskCat, setNewTaskCat] = useState('DOCUMENTATION');

  // View Details Modal
  const [viewEmp, setViewEmp] = useState(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [empRes, deptRes, shiftRes] = await Promise.all([
        api.get('/hrm/employees', { params: { includeInactive: 'true' } }),
        api.get('/hrm/departments'),
        api.get('/hrm/shifts'),
      ]);
      setEmployees(Array.isArray(empRes.data) ? empRes.data : []);
      setDepartments(Array.isArray(deptRes.data) ? deptRes.data : []);
      setShifts(Array.isArray(shiftRes.data) ? shiftRes.data : []);
    } catch (err) {
      toastError('Failed to load employees', extractErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    if (searchParams.get('new') === '1' && isAdmin) {
      openCreateModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const openCreateModal = async () => {
    let nextId = '';
    try {
      const res = await api.get('/hrm/next-empid');
      nextId = res.data?.nextEmpId || '';
    } catch {}
    const defaultShift = shifts.find((s) => s.isDefault) || shifts[0];
    setEditingId(null);
    setStep(1);
    setForm({
      ...EMPTY_FORM,
      empId: nextId,
      badgeCode: nextId,
      defaultShiftId: defaultShift?.id || '',
    });
    setShowForm(true);
  };

  const openEditModal = (emp) => {
    setEditingId(emp.id);
    setStep(1);
    setForm({
      hasAppAccess: Boolean(emp.hasAppAccess),
      empId: emp.empId || '',
      name: emp.name || '',
      username: emp.username || '',
      email: emp.email || '',
      password: '',
      role: emp.role || 'PRODUCTION_STAFF',
      contactNo: emp.contactNo || '',
      dob: fmtDateInput(emp.dob),
      doj: fmtDateInput(emp.doj),
      gender: emp.gender || 'Male',
      bloodGroup: emp.bloodGroup || 'O+',
      fatherName: emp.fatherName || '',
      fatherContact: emp.fatherContact || '',
      motherName: emp.motherName || '',
      spouseName: emp.spouseName || '',
      presentAddress: emp.presentAddress || '',
      permanentAddress: emp.permanentAddress || '',
      aadhar: emp.aadhar || '',
      pan: emp.pan || '',
      epfoNo: emp.epfoNo || '',
      esiNo: emp.esiNo || '',
      bankAccountName: emp.bankAccountName || '',
      bankName: emp.bankName || '',
      bankAccountNo: emp.bankAccountNo || '',
      bankBranch: emp.bankBranch || '',
      bankIfsc: emp.bankIfsc || '',
      grossPay: emp.grossPay ?? '',
      yearlyCtc: emp.yearlyCtc ?? '',
      workingHours: emp.workingHours || '8 hrs/day',
      profilePhoto: emp.profilePhoto || '',
      department: emp.profile?.department || 'Production',
      designation: emp.profile?.designation || '',
      employmentType: emp.profile?.employmentType || 'FULL_TIME',
      workLocation: emp.profile?.workLocation || 'Main Plant',
      reportingManagerId: emp.profile?.reportingManagerId || '',
      defaultShiftId: emp.profile?.defaultShiftId || '',
      probationEndDate: fmtDateInput(emp.profile?.probationEndDate),
      confirmationDate: fmtDateInput(emp.profile?.confirmationDate),
      noticePeriodDays: emp.profile?.noticePeriodDays ?? 30,
      maritalStatus: emp.profile?.maritalStatus || 'Single',
      nationality: emp.profile?.nationality || 'Indian',
      personalEmail: emp.profile?.personalEmail || '',
      emergencyContactName: emp.profile?.emergencyContactName || '',
      emergencyContactRelation: emp.profile?.emergencyContactRelation || '',
      emergencyContactPhone: emp.profile?.emergencyContactPhone || '',
      badgeCode: emp.profile?.badgeCode || emp.empId || '',
      biometricId: emp.profile?.biometricId || '',
      uanNumber: emp.profile?.uanNumber || '',
      panVerified: Boolean(emp.profile?.panVerified),
      aadharVerified: Boolean(emp.profile?.aadharVerified),
      onboardingStatus: emp.profile?.onboardingStatus || 'IN_PROGRESS',
      offerLetterNo: emp.profile?.offerLetterNo || '',
      offerDate: fmtDateInput(emp.profile?.offerDate),
      bgvStatus: emp.profile?.bgvStatus || 'PENDING',
      assetIssuedNotes: emp.profile?.assetIssuedNotes || '',
      hrRemarks: emp.profile?.hrRemarks || '',
      skillsText: Array.isArray(emp.profile?.skills) ? emp.profile.skills.join(', ') : '',
    });
    setShowForm(true);
  };

  const handleSyncUsers = async () => {
    setSyncing(true);
    try {
      const res = await api.post('/hrm/sync-users', {});
      toastSuccess(`Synced ${res.data.totalUsers} users (${res.data.withAppAccess} with access, ${res.data.withoutAppAccess} without)`);
      await fetchAll();
    } catch (err) {
      toastError('Sync failed', extractErrMsg(err));
    } finally {
      setSyncing(false);
    }
  };

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      setForm((p) => ({ ...p, profilePhoto: dataUrl }));
    } catch {
      toastError('Could not read photo');
    }
  };

  const handleSaveEmployee = async () => {
    setSaving(true);
    try {
      const payload = {
        ...form,
        grossPay: form.grossPay === '' ? null : Number(form.grossPay),
        yearlyCtc: form.yearlyCtc === '' ? (form.grossPay ? Number(form.grossPay) * 12 : null) : Number(form.yearlyCtc),
        skills: form.skillsText ? form.skillsText.split(',').map((s) => s.trim()).filter(Boolean) : [],
      };
      if (!editingId && !payload.profilePhoto) {
        payload.profilePhoto = generateInitialsPhoto(form.name || 'Employee', form.hasAppAccess ? '#4F46E5' : '#0EA5E9');
      }
      if (editingId) {
        await api.patch(`/hrm/employees/${editingId}`, payload);
        toastSuccess('Employee updated & synced with User Management');
      } else {
        await api.post('/hrm/employees', payload);
        toastSuccess('Employee onboarded & synced to User Management');
      }
      setShowForm(false);
      await fetchAll();
    } catch (err) {
      toastError('Save failed', extractErrMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTask = async (empId, task) => {
    try {
      await api.patch(`/hrm/employees/${empId}/tasks/${task.id}`, { isCompleted: !task.isCompleted });
      const refreshed = await api.get(`/hrm/employees/${empId}`);
      setChecklistEmp(refreshed.data);
      fetchAll();
    } catch (err) {
      toastError('Failed to update task', extractErrMsg(err));
    }
  };

  const handleAddTask = async (e) => {
    e.preventDefault();
    if (!checklistEmp || !newTaskTitle.trim()) return;
    try {
      await api.post(`/hrm/employees/${checklistEmp.id}/tasks`, {
        title: newTaskTitle.trim(),
        category: newTaskCat,
      });
      setNewTaskTitle('');
      const refreshed = await api.get(`/hrm/employees/${checklistEmp.id}`);
      setChecklistEmp(refreshed.data);
      fetchAll();
    } catch (err) {
      toastError('Failed to add task', extractErrMsg(err));
    }
  };

  const handleDeleteTask = async (empId, taskId) => {
    try {
      await api.delete(`/hrm/employees/${empId}/tasks/${taskId}`);
      const refreshed = await api.get(`/hrm/employees/${empId}`);
      setChecklistEmp(refreshed.data);
      fetchAll();
    } catch (err) {
      toastError('Failed to delete task', extractErrMsg(err));
    }
  };

  const filtered = useMemo(() => {
    return employees.filter((e) => {
      if (accessFilter === 'WITH_ACCESS' && !e.hasAppAccess) return false;
      if (accessFilter === 'WITHOUT_ACCESS' && e.hasAppAccess) return false;
      if (statusFilter !== 'ALL' && e.profile?.onboardingStatus !== statusFilter) return false;
      if (deptFilter !== 'ALL' && e.profile?.department !== deptFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return [e.empId, e.name, e.email, e.contactNo, e.role, e.profile?.department, e.profile?.designation]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      }
      return true;
    });
  }, [employees, accessFilter, statusFilter, deptFilter, search]);

  const stats = useMemo(() => ({
    total: employees.length,
    withAccess: employees.filter((e) => e.hasAppAccess).length,
    withoutAccess: employees.filter((e) => !e.hasAppAccess).length,
    completed: employees.filter((e) => e.profile?.onboardingStatus === 'COMPLETED').length,
    inProgress: employees.filter((e) => ['IN_PROGRESS', 'PREBOARDING'].includes(e.profile?.onboardingStatus)).length,
  }), [employees]);

  const inputCls = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white';
  const labelCls = 'block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1';

  return (
    <div className="space-y-5">
      <HrmPageHeader
        icon={UserPlus}
        title="Onboarding"
        badge="Synced with User Management"
        subtitle="Onboard employees with or without app access. Core records sync live with /admin/users."
        rightContent={
          <>
            <Link
              to="/admin/users"
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition"
            >
              <ExternalLink className="h-3.5 w-3.5" /> User Management
            </Link>
            <button
              type="button"
              onClick={() => downloadHrmExcelReport('onboarding')}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer transition"
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </button>
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={handleSyncUsers}
                  disabled={syncing}
                  className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 cursor-pointer transition"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  Sync Users
                </button>
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-blue-600 px-3.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer transition"
                >
                  <UserPlus className="h-3.5 w-3.5" /> Onboard Employee
                </button>
              </>
            )}
          </>
        }
      />

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <HrmKpiCard label="Total Employees" value={stats.total} sub="Synced from User Mgmt" icon={Users} accent="indigo" />
        <HrmKpiCard label="With App Access" value={stats.withAccess} sub="ERP login enabled" icon={ShieldCheck} accent="emerald" />
        <HrmKpiCard label="Without App Access" value={stats.withoutAccess} sub="Shop-floor / Kiosk staff" icon={ShieldOff} accent="amber" />
        <HrmKpiCard label="Completed" value={stats.completed} sub="Onboarding finalized" icon={CheckCircle2} accent="sky" />
        <HrmKpiCard label="Pending / Active" value={stats.inProgress} sub="Checklist in progress" icon={Clock} accent="violet" />
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[210px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Emp ID, name, phone, department..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>
        <SearchableSelect value={accessFilter} onChange={(e) => setAccessFilter(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white">
          <option value="ALL">All Access Types</option>
          <option value="WITH_ACCESS">With App Access</option>
          <option value="WITHOUT_ACCESS">Without App Access</option>
        </SearchableSelect>
        <SearchableSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white">
          <option value="ALL">All Statuses</option>
          {ONBOARDING_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </SearchableSelect>
        <SearchableSelect value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white">
          <option value="ALL">All Departments</option>
          {departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
        </SearchableSelect>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
          <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{filtered.length} employee record(s)</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/70">
              <tr>
                <th className="px-4 py-3 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500">Employee</th>
                <th className="px-4 py-3 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500">Access Control</th>
                <th className="px-4 py-3 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500">Dept / Designation</th>
                <th className="px-4 py-3 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500">Default Shift</th>
                <th className="px-4 py-3 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500">Checklist</th>
                <th className="px-4 py-3 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500">BGV</th>
                <th className="px-4 py-3 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500">Status</th>
                <th className="px-4 py-3 text-right font-bold uppercase tracking-wider text-[10px] text-slate-500">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr><td colSpan={8} className="px-4 py-12 text-center text-slate-400">Loading employees...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-12 text-center text-slate-400">No matching employees found.</td></tr>
              ) : filtered.map((emp) => (
                <tr key={emp.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <HrmAvatar name={emp.name} photo={emp.profilePhoto} size="sm" />
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 dark:text-white truncate">{emp.name}</p>
                        <p className="text-[11px] text-slate-500">{emp.empId || '—'} · {emp.contactNo || emp.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                      emp.hasAppAccess
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                        : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                    }`}>
                      {emp.hasAppAccess ? <ShieldCheck className="h-3 w-3" /> : <ShieldOff className="h-3 w-3" />}
                      {emp.hasAppAccess ? 'With Access' : 'Without Access'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-800 dark:text-slate-200">{emp.profile?.department || '—'}</p>
                    <p className="text-[11px] text-slate-500">{emp.profile?.designation || formatRole(emp.role)}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                    {emp.profile?.defaultShift ? `${emp.profile.defaultShift.name} (${emp.profile.defaultShift.startTime}-${emp.profile.defaultShift.endTime})` : '—'}
                  </td>
                  <td className="px-4 py-3 min-w-[130px]">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${emp.onboardingProgress?.percent || 0}%` }} />
                      </div>
                      <span className="font-mono text-[10px] font-bold text-slate-600 dark:text-slate-300">
                        {emp.onboardingProgress?.completed || 0}/{emp.onboardingProgress?.total || 0}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <HrmStatusBadge status={emp.profile?.bgvStatus || 'PENDING'} />
                  </td>
                  <td className="px-4 py-3">
                    <HrmStatusBadge status={emp.profile?.onboardingStatus || 'PREBOARDING'} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => setViewEmp(emp)} title="View Profile" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"><Eye className="h-3.5 w-3.5" /></button>
                      <button onClick={() => setChecklistEmp(emp)} title="Onboarding Checklist" className="rounded-lg p-1.5 text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 cursor-pointer"><ClipboardCheck className="h-3.5 w-3.5" /></button>
                      {isAdmin && (
                        <button onClick={() => openEditModal(emp)} title="Edit & Sync" className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 cursor-pointer"><Edit3 className="h-3.5 w-3.5" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── ONBOARD / EDIT MULTI-STEP MODAL ────────────────────────────── */}
      <HrmModal
        open={showForm}
        onClose={() => setShowForm(false)}
        title={editingId ? `Edit Employee (${form.empId})` : 'Onboard New Employee'}
        subtitle="Core details sync directly into User Management (/admin/users); excess HR fields save to HRM Profile."
        maxWidth="max-w-4xl"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => (step > 1 ? setStep(step - 1) : setShowForm(false))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              {step > 1 ? <><ArrowLeft className="h-3.5 w-3.5" /> Back</> : 'Cancel'}
            </button>
            <div className="flex items-center gap-2">
              {step < 3 ? (
                <button
                  type="button"
                  onClick={() => setStep(step + 1)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer"
                >
                  Next Step <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSaveEmployee}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {saving ? 'Saving & Syncing...' : (editingId ? 'Save & Sync' : 'Complete Onboarding')}
                </button>
              )}
            </div>
          </div>
        }
      >
        {/* Stepper */}
        <div className="mb-5 grid grid-cols-3 gap-2">
          {[
            { n: 1, label: '1. Access & Identity' },
            { n: 2, label: '2. Personal & Statutory' },
            { n: 3, label: '3. HRM Excess Details' },
          ].map((s) => (
            <button
              key={s.n}
              type="button"
              onClick={() => setStep(s.n)}
              className={`rounded-xl border px-3 py-2 text-xs font-bold transition-all cursor-pointer ${
                step === s.n
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                  : 'border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-800/50'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* STEP 1: Access & Identity */}
        {step === 1 && (
          <div className="space-y-4">
            {/* App Access Toggle */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setForm((p) => ({ ...p, hasAppAccess: true }))}
                className={`rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                  form.hasAppAccess
                    ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/15 dark:bg-emerald-500/10'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <p className="flex items-center gap-2 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                  <ShieldCheck className="h-4 w-4" /> With App Access
                </p>
                <p className="mt-1 text-[11px] text-slate-500">Creates ERP login credentials (email, password & role).</p>
              </button>
              <button
                type="button"
                onClick={() => setForm((p) => ({ ...p, hasAppAccess: false }))}
                className={`rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                  !form.hasAppAccess
                    ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-500/15 dark:bg-amber-500/10'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <p className="flex items-center gap-2 text-xs font-extrabold text-amber-700 dark:text-amber-300">
                  <ShieldOff className="h-4 w-4" /> Without App Access
                </p>
                <p className="mt-1 text-[11px] text-slate-500">Plant / daily-wage worker tracked for shifts, attendance & payroll only.</p>
              </button>
            </div>

            {/* Photo row */}
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-800/40">
              <HrmAvatar name={form.name || 'New'} photo={form.profilePhoto} size="xl" />
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200">
                  <Camera className="h-3.5 w-3.5" /> Upload Photo
                  <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                </label>
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, profilePhoto: generateInitialsPhoto(p.name || 'EMP', p.hasAppAccess ? '#4F46E5' : '#0EA5E9') }))}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 border border-indigo-200 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer dark:bg-indigo-500/15 dark:border-indigo-500/30 dark:text-indigo-300"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Generate Initials Photo
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Employee ID *</label>
                <input className={inputCls} value={form.empId} onChange={(e) => setForm((p) => ({ ...p, empId: e.target.value, badgeCode: p.badgeCode || e.target.value }))} placeholder="VTE0014" />
              </div>
              <div>
                <label className={labelCls}>Full Name *</label>
                <input className={inputCls} value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder="EMPLOYEE NAME" />
              </div>
              <div>
                <label className={labelCls}>Contact No *</label>
                <input className={inputCls} value={form.contactNo} onChange={(e) => setForm((p) => ({ ...p, contactNo: e.target.value }))} placeholder="+91 98XXXXXXXX" />
              </div>
              <div>
                <label className={labelCls}>Role *</label>
                <SearchableSelect className={inputCls} value={form.role} onChange={(e) => setForm((p) => ({ ...p, role: e.target.value }))}>
                  {ROLE_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </SearchableSelect>
              </div>
              <div>
                <label className={labelCls}>Email {form.hasAppAccess ? '*' : '(optional)'}</label>
                <input type="email" className={inputCls} value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} placeholder="name@company.com" />
              </div>
              <div>
                <label className={labelCls}>Username (optional)</label>
                <input className={inputCls} value={form.username} onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))} placeholder="username" />
              </div>
              {form.hasAppAccess && (
                <div>
                  <label className={labelCls}>Password {editingId ? '(blank to keep)' : '*'}</label>
                  <input type="password" className={inputCls} value={form.password} onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))} placeholder="••••••••" />
                </div>
              )}
              <div>
                <label className={labelCls}>Date of Birth (DOB) *</label>
                <input type="date" className={inputCls} value={form.dob} onChange={(e) => setForm((p) => ({ ...p, dob: e.target.value }))} />
              </div>
              <div>
                <label className={labelCls}>Date of Joining (DOJ) *</label>
                <input type="date" className={inputCls} value={form.doj} onChange={(e) => setForm((p) => ({ ...p, doj: e.target.value }))} />
              </div>
              <div>
                <label className={labelCls}>Gender *</label>
                <SearchableSelect className={inputCls} value={form.gender} onChange={(e) => setForm((p) => ({ ...p, gender: e.target.value }))}>
                  {GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
                </SearchableSelect>
              </div>
              <div>
                <label className={labelCls}>Blood Group *</label>
                <SearchableSelect className={inputCls} value={form.bloodGroup} onChange={(e) => setForm((p) => ({ ...p, bloodGroup: e.target.value }))}>
                  {BLOOD_GROUPS.map((b) => <option key={b} value={b}>{b}</option>)}
                </SearchableSelect>
              </div>
              <div>
                <label className={labelCls}>Working Hours</label>
                <input className={inputCls} value={form.workingHours} onChange={(e) => setForm((p) => ({ ...p, workingHours: e.target.value }))} placeholder="8 hrs/day" />
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: Personal, Statutory & Bank (Synced to User Table) */}
        {step === 2 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div><label className={labelCls}>Father Name *</label><input className={inputCls} value={form.fatherName} onChange={(e) => setForm((p) => ({ ...p, fatherName: e.target.value }))} /></div>
            <div><label className={labelCls}>Father / Emergency Phone *</label><input className={inputCls} value={form.fatherContact} onChange={(e) => setForm((p) => ({ ...p, fatherContact: e.target.value }))} /></div>
            <div><label className={labelCls}>Mother Name</label><input className={inputCls} value={form.motherName} onChange={(e) => setForm((p) => ({ ...p, motherName: e.target.value }))} /></div>
            <div><label className={labelCls}>Spouse Name</label><input className={inputCls} value={form.spouseName} onChange={(e) => setForm((p) => ({ ...p, spouseName: e.target.value }))} /></div>
            <div><label className={labelCls}>Aadhaar No</label><input className={inputCls} value={form.aadhar} onChange={(e) => setForm((p) => ({ ...p, aadhar: e.target.value }))} /></div>
            <div><label className={labelCls}>PAN No</label><input className={inputCls} value={form.pan} onChange={(e) => setForm((p) => ({ ...p, pan: e.target.value }))} /></div>
            <div><label className={labelCls}>EPFO No</label><input className={inputCls} value={form.epfoNo} onChange={(e) => setForm((p) => ({ ...p, epfoNo: e.target.value }))} /></div>
            <div><label className={labelCls}>ESI No</label><input className={inputCls} value={form.esiNo} onChange={(e) => setForm((p) => ({ ...p, esiNo: e.target.value }))} /></div>
            <div><label className={labelCls}>Gross Pay (Monthly ₹)</label><input type="number" className={inputCls} value={form.grossPay} onChange={(e) => setForm((p) => ({ ...p, grossPay: e.target.value, yearlyCtc: e.target.value ? String(Number(e.target.value) * 12) : '' }))} /></div>
            <div><label className={labelCls}>Yearly CTC (₹)</label><input type="number" className={inputCls} value={form.yearlyCtc} onChange={(e) => setForm((p) => ({ ...p, yearlyCtc: e.target.value }))} /></div>
            <div><label className={labelCls}>Bank Account Holder</label><input className={inputCls} value={form.bankAccountName} onChange={(e) => setForm((p) => ({ ...p, bankAccountName: e.target.value }))} /></div>
            <div><label className={labelCls}>Bank Name</label><input className={inputCls} value={form.bankName} onChange={(e) => setForm((p) => ({ ...p, bankName: e.target.value }))} /></div>
            <div><label className={labelCls}>Bank Account No</label><input className={inputCls} value={form.bankAccountNo} onChange={(e) => setForm((p) => ({ ...p, bankAccountNo: e.target.value }))} /></div>
            <div><label className={labelCls}>Branch</label><input className={inputCls} value={form.bankBranch} onChange={(e) => setForm((p) => ({ ...p, bankBranch: e.target.value }))} /></div>
            <div><label className={labelCls}>IFSC Code</label><input className={inputCls} value={form.bankIfsc} onChange={(e) => setForm((p) => ({ ...p, bankIfsc: e.target.value }))} /></div>
            <div className="sm:col-span-2 lg:col-span-3"><label className={labelCls}>Present Address</label><textarea rows={2} className={inputCls} value={form.presentAddress} onChange={(e) => setForm((p) => ({ ...p, presentAddress: e.target.value }))} /></div>
            <div className="sm:col-span-2 lg:col-span-3"><label className={labelCls}>Permanent Address</label><textarea rows={2} className={inputCls} value={form.permanentAddress} onChange={(e) => setForm((p) => ({ ...p, permanentAddress: e.target.value }))} /></div>
          </div>
        )}

        {/* STEP 3: Excess HRM Data (Stored in hrm_employee_profiles) */}
        {step === 3 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Department</label>
              <SearchableSelect className={inputCls} value={form.department} onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))}>
                {departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
              </SearchableSelect>
            </div>
            <div><label className={labelCls}>Designation</label><input className={inputCls} value={form.designation} onChange={(e) => setForm((p) => ({ ...p, designation: e.target.value }))} placeholder="e.g. Line Operator" /></div>
            <div>
              <label className={labelCls}>Employment Type</label>
              <SearchableSelect className={inputCls} value={form.employmentType} onChange={(e) => setForm((p) => ({ ...p, employmentType: e.target.value }))}>
                {EMPLOYMENT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </SearchableSelect>
            </div>
            <div><label className={labelCls}>Work Location</label><input className={inputCls} value={form.workLocation} onChange={(e) => setForm((p) => ({ ...p, workLocation: e.target.value }))} /></div>
            <div>
              <label className={labelCls}>Default Shift</label>
              <SearchableSelect className={inputCls} value={form.defaultShiftId} onChange={(e) => setForm((p) => ({ ...p, defaultShiftId: e.target.value }))}>
                <option value="">Select Shift</option>
                {shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.startTime} - {s.endTime})</option>)}
              </SearchableSelect>
            </div>
            <div>
              <label className={labelCls}>Reporting Manager</label>
              <SearchableSelect className={inputCls} value={form.reportingManagerId} onChange={(e) => setForm((p) => ({ ...p, reportingManagerId: e.target.value }))}>
                <option value="">None</option>
                {employees.filter((e) => e.id !== editingId).map((e) => <option key={e.id} value={e.id}>{e.empId} — {e.name}</option>)}
              </SearchableSelect>
            </div>
            <div><label className={labelCls}>Onboarding Status</label><SearchableSelect className={inputCls} value={form.onboardingStatus} onChange={(e) => setForm((p) => ({ ...p, onboardingStatus: e.target.value }))}>{ONBOARDING_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</SearchableSelect></div>
            <div><label className={labelCls}>BGV Status</label><SearchableSelect className={inputCls} value={form.bgvStatus} onChange={(e) => setForm((p) => ({ ...p, bgvStatus: e.target.value }))}>{BGV_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</SearchableSelect></div>
            <div><label className={labelCls}>Marital Status</label><SearchableSelect className={inputCls} value={form.maritalStatus} onChange={(e) => setForm((p) => ({ ...p, maritalStatus: e.target.value }))}>{MARITAL_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</SearchableSelect></div>
            <div><label className={labelCls}>Offer Letter No</label><input className={inputCls} value={form.offerLetterNo} onChange={(e) => setForm((p) => ({ ...p, offerLetterNo: e.target.value }))} /></div>
            <div><label className={labelCls}>Offer Date</label><input type="date" className={inputCls} value={form.offerDate} onChange={(e) => setForm((p) => ({ ...p, offerDate: e.target.value }))} /></div>
            <div><label className={labelCls}>Probation End Date</label><input type="date" className={inputCls} value={form.probationEndDate} onChange={(e) => setForm((p) => ({ ...p, probationEndDate: e.target.value }))} /></div>
            <div><label className={labelCls}>Notice Period (days)</label><input type="number" className={inputCls} value={form.noticePeriodDays} onChange={(e) => setForm((p) => ({ ...p, noticePeriodDays: e.target.value }))} /></div>
            <div><label className={labelCls}>Badge / Biometric ID</label><input className={inputCls} value={form.biometricId} onChange={(e) => setForm((p) => ({ ...p, biometricId: e.target.value }))} /></div>
            <div><label className={labelCls}>UAN Number</label><input className={inputCls} value={form.uanNumber} onChange={(e) => setForm((p) => ({ ...p, uanNumber: e.target.value }))} /></div>
            <div><label className={labelCls}>Emergency Contact Name</label><input className={inputCls} value={form.emergencyContactName} onChange={(e) => setForm((p) => ({ ...p, emergencyContactName: e.target.value }))} /></div>
            <div><label className={labelCls}>Emergency Relation</label><input className={inputCls} value={form.emergencyContactRelation} onChange={(e) => setForm((p) => ({ ...p, emergencyContactRelation: e.target.value }))} /></div>
            <div><label className={labelCls}>Emergency Phone</label><input className={inputCls} value={form.emergencyContactPhone} onChange={(e) => setForm((p) => ({ ...p, emergencyContactPhone: e.target.value }))} /></div>
            <div className="sm:col-span-2 lg:col-span-3"><label className={labelCls}>Skills (comma separated)</label><input className={inputCls} value={form.skillsText} onChange={(e) => setForm((p) => ({ ...p, skillsText: e.target.value }))} placeholder="QC Testing, Dairy Processing, Forklift, SAP" /></div>
            <div className="sm:col-span-2 lg:col-span-3"><label className={labelCls}>Assets Issued Notes</label><input className={inputCls} value={form.assetIssuedNotes} onChange={(e) => setForm((p) => ({ ...p, assetIssuedNotes: e.target.value }))} placeholder="Uniform, PPE kit, ID badge, laptop..." /></div>
            <div className="sm:col-span-2 lg:col-span-3"><label className={labelCls}>HR Remarks</label><textarea rows={2} className={inputCls} value={form.hrRemarks} onChange={(e) => setForm((p) => ({ ...p, hrRemarks: e.target.value }))} /></div>
            <div className="flex items-center gap-4 sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input type="checkbox" checked={form.aadharVerified} onChange={(e) => setForm((p) => ({ ...p, aadharVerified: e.target.checked }))} /> Aadhaar Verified
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input type="checkbox" checked={form.panVerified} onChange={(e) => setForm((p) => ({ ...p, panVerified: e.target.checked }))} /> PAN Verified
              </label>
            </div>
          </div>
        )}
      </HrmModal>

      {/* Checklist Modal */}
      <HrmModal
        open={Boolean(checklistEmp)}
        onClose={() => setChecklistEmp(null)}
        title={`Onboarding Checklist — ${checklistEmp?.name || ''}`}
        subtitle={`${checklistEmp?.empId || ''} · ${checklistEmp?.onboardingProgress?.completed || 0} of ${checklistEmp?.onboardingProgress?.total || 0} tasks completed`}
        maxWidth="max-w-xl"
      >
        {checklistEmp && (
          <div className="space-y-4">
            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${checklistEmp.onboardingProgress?.percent || 0}%` }} />
            </div>
            <div className="space-y-2">
              {(checklistEmp.onboardingTasks || []).map((t) => (
                <div key={t.id} className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-xs ${t.isCompleted ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-500/30 dark:bg-emerald-500/10' : 'border-slate-200 dark:border-slate-800'}`}>
                  <label className="flex items-start gap-2.5 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isAdmin}
                      checked={Boolean(t.isCompleted)}
                      onChange={() => handleToggleTask(checklistEmp.id, t)}
                      className="mt-0.5 h-4 w-4 rounded accent-emerald-600"
                    />
                    <div>
                      <p className={`font-semibold ${t.isCompleted ? 'line-through text-slate-500' : 'text-slate-800 dark:text-slate-100'}`}>{t.title}</p>
                      <p className="text-[10px] text-slate-400">{t.category}{t.completedBy ? ` · Completed by ${t.completedBy}` : ''}</p>
                    </div>
                  </label>
                  {isAdmin && (
                    <button onClick={() => handleDeleteTask(checklistEmp.id, t.id)} className="rounded-lg p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                  )}
                </div>
              ))}
            </div>
            {isAdmin && (
              <form onSubmit={handleAddTask} className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <input
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="Add custom onboarding task..."
                  className="flex-1 min-w-[180px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <SearchableSelect value={newTaskCat} onChange={(e) => setNewTaskCat(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                  {['DOCUMENTATION', 'PAYROLL', 'COMPLIANCE', 'ASSETS', 'OPERATIONS', 'IT_ACCESS'].map((c) => <option key={c} value={c}>{c}</option>)}
                </SearchableSelect>
                <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer">
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </form>
            )}
          </div>
        )}
      </HrmModal>

      {/* View Profile Modal */}
      <HrmModal
        open={Boolean(viewEmp)}
        onClose={() => setViewEmp(null)}
        title={viewEmp?.name || ''}
        subtitle={`${viewEmp?.empId || ''} · ${viewEmp?.profile?.designation || ''}`}
        maxWidth="max-w-3xl"
      >
        {viewEmp && (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <HrmAvatar name={viewEmp.name} photo={viewEmp.profilePhoto} size="xl" />
              <div className="space-y-1">
                <HrmStatusBadge status={viewEmp.hasAppAccess ? 'APPROVED' : 'PENDING'} label={viewEmp.hasAppAccess ? 'With App Access' : 'Without App Access'} />
                <p className="text-xs text-slate-500">{viewEmp.profile?.department} · {viewEmp.profile?.workLocation} · Joined {fmtDateDisplay(viewEmp.doj)}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              {[
                ['Role', formatRole(viewEmp.role)],
                ['Email', viewEmp.email],
                ['Phone', viewEmp.contactNo],
                ['DOB', fmtDateDisplay(viewEmp.dob)],
                ['Blood Group', viewEmp.bloodGroup],
                ['Default Shift', viewEmp.profile?.defaultShift?.name],
                ['Manager', viewEmp.profile?.reportingManager?.name],
                ['Aadhaar', viewEmp.aadhar],
                ['PAN', viewEmp.pan],
                ['EPFO No', viewEmp.epfoNo],
                ['ESI No', viewEmp.esiNo],
                ['Bank', viewEmp.bankName ? `${viewEmp.bankName} (${viewEmp.bankAccountNo || ''})` : '—'],
                ['IFSC', viewEmp.bankIfsc],
                ['Gross Pay', viewEmp.grossPay ? `₹${Number(viewEmp.grossPay).toLocaleString('en-IN')}` : '—'],
                ['Yearly CTC', viewEmp.yearlyCtc ? `₹${Number(viewEmp.yearlyCtc).toLocaleString('en-IN')}` : '—'],
                ['Offer Letter', viewEmp.profile?.offerLetterNo],
                ['BGV Status', viewEmp.profile?.bgvStatus],
                ['Onboarding', viewEmp.profile?.onboardingStatus],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="text-[10px] font-bold uppercase text-slate-400">{k}</p>
                  <p className="mt-0.5 font-semibold text-slate-800 dark:text-slate-100 break-words">{v || '—'}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </HrmModal>
    </div>
  );
}
