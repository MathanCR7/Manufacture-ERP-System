import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import { Loader2, UserCog } from 'lucide-react';
import { api } from '@/lib/axios';
import { CrmEntityLookupField } from '../components/CrmActivityPickers';
import { TASK_PRIORITY_OPTIONS, TASK_STATUS_OPTIONS } from '../utils/crmOptions';
import SearchableSelect from '@/components/ui/SearchableSelect';

const buildEmptyTask = (defaultOwnerId = '') => ({
  ownerId: defaultOwnerId,
  sendNotificationEmail: false,
  subject: '',
  dueDate: '',
  nameType: 'Contact',
  nameId: '',
  nameLabel: '',
  relatedType: 'Account',
  relatedId: '',
  relatedLabel: '',
  status: 'Not Started',
  priority: 'High',
  repeatEnabled: false,
  repeatFreq: 'Weekly',
  repeatUntil: '',
  reminderEnabled: false,
  reminderAt: '',
  reminderType: 'Pop-up',
  description: '',
});

const mapTaskToForm = (t, defaultOwnerId = '') => {
  if (!t) return buildEmptyTask(defaultOwnerId);
  return {
    ownerId: t.owner_id || '',
    sendNotificationEmail: Boolean(t.send_notification_email),
    subject: t.subject || '',
    dueDate: t.due_date ? String(t.due_date).slice(0, 10) : '',
    nameType: t.name_type || 'Contact',
    nameId: t.name_id || '',
    nameLabel: t.name_label || '',
    relatedType: t.related_type || 'Account',
    relatedId: t.related_id || '',
    relatedLabel: t.related_label || '',
    status: t.status || 'Not Started',
    priority: t.priority || 'High',
    repeatEnabled: Boolean(t.repeat_enabled),
    repeatFreq: t.repeat_rule?.frequency || 'Weekly',
    repeatUntil: t.repeat_rule?.until || '',
    reminderEnabled: Boolean(t.reminder_enabled),
    reminderAt: t.reminder_at ? String(t.reminder_at).slice(0, 16) : '',
    reminderType: t.reminder_type || 'Pop-up',
    description: t.description || '',
  };
};

const labelCls = 'text-xs font-medium text-slate-600 dark:text-slate-300 sm:text-right sm:pr-4 sm:w-40 shrink-0';
const inputCls =
  'w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500';
const reqCls = `${inputCls} border-l-[3px] border-l-rose-500`;

export default function CrmTaskFormPage({ bootstrap }) {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const { data: existingTask, isLoading } = useQuery({
    queryKey: ['crm-task-detail', id],
    queryFn: async () => (await api.get(`/crm/tasks/${id}`)).data,
    enabled: isEdit,
  });

  if (isEdit && isLoading) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Loading task...
      </div>
    );
  }

  return (
    <CrmTaskFormInner
      key={isEdit ? (existingTask?.id || id) : 'create'}
      id={id}
      isEdit={isEdit}
      existingTask={existingTask}
      bootstrap={bootstrap}
    />
  );
}

function CrmTaskFormInner({ id, isEdit, existingTask, bootstrap }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form, setForm] = useState(() => mapTaskToForm(existingTask, bootstrap?.currentUser?.id || ''));
  const [saveAndNew, setSaveAndNew] = useState(false);

  const effectiveOwnerId = form.ownerId || (!isEdit ? (bootstrap?.currentUser?.id || '') : '');
  const setField = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  const saveMutation = useMutation({
    mutationFn: async (payload) =>
      isEdit
        ? (await api.put(`/crm/tasks/${id}`, payload)).data
        : (await api.post('/crm/tasks', payload)).data,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['crm-tasks'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
      qc.invalidateQueries({ queryKey: ['crm-leads'] });
      qc.invalidateQueries({ queryKey: ['crm-contacts'] });
      const msg = res?.emailResult?.sent
        ? 'Task saved & notification email sent!'
        : isEdit ? 'Task Updated' : 'Task Created';
      Swal.fire({ icon: 'success', title: msg, timer: 1400, toast: true, position: 'top-end', showConfirmButton: false });
      if (saveAndNew && !isEdit) {
        setForm(buildEmptyTask(bootstrap?.currentUser?.id || ''));
        setSaveAndNew(false);
      } else {
        navigate('/crm/tasks');
      }
    },
    onError: (err) => {
      setSaveAndNew(false);
      Swal.fire({ icon: 'error', title: 'Save Failed', text: err.response?.data?.message || err.message });
    },
  });

  const handleSubmit = (andNew = false) => {
    if (!form.subject.trim()) {
      Swal.fire({ icon: 'warning', title: 'Subject is required', text: 'Please enter a task subject.' });
      return;
    }
    setSaveAndNew(andNew);
    saveMutation.mutate({
      ...form,
      ownerId: effectiveOwnerId,
      repeatRule: form.repeatEnabled ? { frequency: form.repeatFreq, until: form.repeatUntil } : null,
      reminderAt: form.reminderEnabled && form.reminderAt ? new Date(form.reminderAt).toISOString() : null,
    });
  };

  return (
    <div className="pb-10 pt-2">
      <div className="sticky top-0 z-20 -mx-1 sm:-mx-1.5 lg:-mx-2 px-3 sm:px-5 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
          {isEdit ? `Edit Task${existingTask?.task_no ? ` · ${existingTask.task_no}` : ''}` : 'Create Task'}
        </h1>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => navigate('/crm/tasks')} className="h-8 px-4 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer">
            Cancel
          </button>
          {!isEdit && (
            <button type="button" disabled={saveMutation.isPending} onClick={() => handleSubmit(true)} className="h-8 px-4 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold cursor-pointer disabled:opacity-50">
              Save and New
            </button>
          )}
          <button type="button" disabled={saveMutation.isPending} onClick={() => handleSubmit(false)} className="h-8 px-5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
            {saveMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save
          </button>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs p-5 sm:p-7 space-y-8">
        <section className="space-y-3.5 max-w-2xl">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 pb-1.5 border-b border-slate-100 dark:border-slate-800">
            Task Information
          </h2>

          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Task Owner</label>
            <div className="flex flex-1 min-w-0">
              <SearchableSelect value={effectiveOwnerId} onChange={(e) => setField('ownerId', e.target.value)} className={`${inputCls} rounded-r-none border-r-0`}>
                <option value="">Select owner</option>
                {(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </SearchableSelect>
              <span className="h-9 w-9 shrink-0 rounded-r-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-500">
                <UserCog className="h-4 w-4" />
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Send Notification Email</label>
            <input type="checkbox" checked={form.sendNotificationEmail} onChange={(e) => setField('sendNotificationEmail', e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-blue-600" />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Subject</label>
            <input type="text" required value={form.subject} onChange={(e) => setField('subject', e.target.value)} className={reqCls} />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Due Date</label>
            <input type="date" value={form.dueDate} onChange={(e) => setField('dueDate', e.target.value)} className={inputCls} />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Name</label>
            <CrmEntityLookupField
              mode="name"
              entityType={form.nameType}
              recordId={form.nameId}
              recordLabel={form.nameLabel}
              onChange={({ type, id: recId, label }) => setForm((p) => ({ ...p, nameType: type, nameId: recId, nameLabel: label }))}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Related To</label>
            <CrmEntityLookupField
              mode="related"
              entityType={form.relatedType}
              recordId={form.relatedId}
              recordLabel={form.relatedLabel}
              onChange={({ type, id: recId, label }) => setForm((p) => ({ ...p, relatedType: type, relatedId: recId, relatedLabel: label }))}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Status</label>
            <SearchableSelect value={form.status} onChange={(e) => setField('status', e.target.value)} className={inputCls}>
              {TASK_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
            </SearchableSelect>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Priority</label>
            <SearchableSelect value={form.priority} onChange={(e) => setField('priority', e.target.value)} className={inputCls}>
              {TASK_PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
            </SearchableSelect>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Repeat</label>
            <div className="flex items-center gap-3 flex-wrap">
              <label className="inline-flex items-center cursor-pointer">
                <input type="checkbox" checked={form.repeatEnabled} onChange={(e) => setField('repeatEnabled', e.target.checked)} className="sr-only peer" />
                <div className="w-9 h-5 bg-slate-200 dark:bg-slate-700 rounded-full peer peer-checked:bg-blue-600 relative after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-4" />
              </label>
              {form.repeatEnabled && (
                <>
                  <SearchableSelect value={form.repeatFreq} onChange={(e) => setField('repeatFreq', e.target.value)} className={`${inputCls} w-28`}>
                    {['Daily', 'Weekly', 'Monthly', 'Yearly'].map((f) => <option key={f} value={f}>{f}</option>)}
                  </SearchableSelect>
                  <input type="date" value={form.repeatUntil} onChange={(e) => setField('repeatUntil', e.target.value)} className={`${inputCls} w-36`} />
                </>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Reminder</label>
            <div className="flex items-center gap-3 flex-wrap">
              <label className="inline-flex items-center cursor-pointer">
                <input type="checkbox" checked={form.reminderEnabled} onChange={(e) => setField('reminderEnabled', e.target.checked)} className="sr-only peer" />
                <div className="w-9 h-5 bg-slate-200 dark:bg-slate-700 rounded-full peer peer-checked:bg-blue-600 relative after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-4" />
              </label>
              {form.reminderEnabled && (
                <>
                  <input type="datetime-local" value={form.reminderAt} onChange={(e) => setField('reminderAt', e.target.value)} className={`${inputCls} w-48`} />
                  <SearchableSelect value={form.reminderType} onChange={(e) => setField('reminderType', e.target.value)} className={`${inputCls} w-28`}>
                    {['Pop-up', 'Email', 'Both'].map((t) => <option key={t} value={t}>{t}</option>)}
                  </SearchableSelect>
                </>
              )}
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 pb-1.5 border-b border-slate-100 dark:border-slate-800">
            Description Information
          </h2>
          <div className="flex flex-col sm:flex-row gap-1">
            <label className={`${labelCls} sm:pt-2`}>Description</label>
            <textarea rows={3} value={form.description} onChange={(e) => setField('description', e.target.value)} className="w-full max-w-2xl px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs" />
          </div>
        </section>
      </div>
    </div>
  );
}
