import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, List, Plus } from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import { CrmDataTable, CrmModal, CrmStatusBadge } from '../components/CrmShared';
import { formatCrmNumberPreview, formatDateTimeShort, todayYmd } from '../utils/crmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

export default function CrmActivitiesPage({ bootstrap }) {
  const qc = useQueryClient();
  const [view, setView] = useState('list'); // list | day | week | month
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({ activityType: 'Call', relatedType: 'Customer', relatedId: '', relatedLabel: '', subject: '', dueAt: `${todayYmd()}T11:00`, assignedTo: bootstrap?.currentUser?.id || '', priority: 'Normal' });

  const { data: activities = [], isLoading } = useQuery({
    queryKey: ['crm-activities'],
    queryFn: async () => (await api.get('/crm/activities')).data,
  });

  const createAct = useMutation({
    mutationFn: async () => (await api.post('/crm/activities', form)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-activities'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
      setShowNew(false);
      Swal.fire({ icon: 'success', title: 'Activity Scheduled', timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message }),
  });

  const completeAndNext = async (a) => {
    const res = await Swal.fire({
      title: `Complete ${a.act_no}`,
      html: `<textarea id="sw-out" class="swal2-textarea" placeholder="Outcome notes (required)"></textarea>
             <input id="sw-next-subj" class="swal2-input" placeholder="Next follow-up subject (optional)">
             <input id="sw-next-due" type="datetime-local" class="swal2-input">`,
      showCancelButton: true,
      preConfirm: () => ({
        outcomeNotes: document.getElementById('sw-out').value,
        nextSubject: document.getElementById('sw-next-subj').value,
        nextDueAt: document.getElementById('sw-next-due').value,
      }),
    });
    if (!res.isConfirmed) return;
    try {
      await api.put(`/crm/activities/${a.id}`, {
        status: 'Done',
        outcomeNotes: res.value.outcomeNotes,
        createNext: Boolean(res.value.nextSubject && res.value.nextDueAt),
        nextSubject: res.value.nextSubject,
        nextDueAt: res.value.nextDueAt,
      });
      qc.invalidateQueries({ queryKey: ['crm-activities'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message });
    }
  };

  const periodFiltered = useMemo(() => {
    const now = new Date();
    const todayStr = todayYmd();
    if (view === 'day') return activities.filter((a) => String(a.due_at).slice(0, 10) === todayStr);
    if (view === 'week') {
      const end = new Date(now);
      end.setDate(end.getDate() + 7);
      return activities.filter((a) => {
        const d = new Date(a.due_at);
        return d >= new Date(todayStr) && d <= end;
      });
    }
    if (view === 'month') {
      const ym = todayStr.slice(0, 7);
      return activities.filter((a) => String(a.due_at).slice(0, 7) === ym);
    }
    return activities;
  }, [activities, view]);

  const columns = [
    { key: 'act_no', label: 'Act #', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-600">{r.act_no}</span> },
    { key: 'activity_type', label: 'Type', nowrap: true },
    { key: 'related_label', label: 'Related To', render: (r) => r.related_label || r.related_type },
    { key: 'subject', label: 'Subject', render: (r) => <span className="font-bold">{r.subject}</span> },
    { key: 'due_at', label: 'Due', nowrap: true, render: (r) => formatDateTimeShort(r.due_at) },
    { key: 'assigned_name', label: 'Owner', nowrap: true },
    { key: 'priority', label: 'Priority', nowrap: true, render: (r) => <CrmStatusBadge status={r.priority} /> },
    { key: 'status', label: 'Status', nowrap: true, render: (r) => <CrmStatusBadge status={r.status} /> },
    {
      key: '_actions',
      label: 'Actions',
      nowrap: true,
      render: (r) => r.status === 'Open' ? (
        <button type="button" onClick={() => completeAndNext(r)} className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold text-[10.5px] inline-flex items-center gap-0.5 cursor-pointer">
          <CheckCircle2 className="h-3 w-3" /> Complete
        </button>
      ) : null,
    },
  ];

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">Activities</h1>
          <p className="text-xs text-slate-500">Calls, visits, meetings, emails &amp; tasks · List, Day, Week &amp; Month views · Complete &amp; schedule next</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
            {[['list', 'List', List], ['day', 'Day', CalendarDays], ['week', 'Week', CalendarDays], ['month', 'Month', CalendarDays]].map(([k, lbl, Icon]) => (
              <button key={k} type="button" onClick={() => setView(k)} className={`px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${view === k ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}>
                <Icon className="h-3 w-3" /> {lbl}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setShowNew(true)} className="h-9 px-4 rounded-xl bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"><Plus className="h-3.5 w-3.5" /> Log Activity</button>
        </div>
      </div>

      <CrmDataTable storageKey="activities" rows={periodFiltered} columns={columns} loading={isLoading} exportName="crm-activities" />

      {showNew && (
        <CrmModal title="Log / Schedule Activity" subtitle={`Auto number ${formatCrmNumberPreview('ACT')}`} onClose={() => setShowNew(false)} maxWidth="max-w-lg">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1"><span className="font-bold">Type</span><SearchableSelect value={form.activityType} onChange={(e) => setForm((p) => ({ ...p, activityType: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">{['Call', 'Visit', 'Meeting', 'Email', 'Task'].map((t) => <option key={t}>{t}</option>)}</SearchableSelect></label>
            <label className="space-y-1"><span className="font-bold">Priority</span><SearchableSelect value={form.priority} onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">{['High', 'Normal', 'Low'].map((t) => <option key={t}>{t}</option>)}</SearchableSelect></label>
            <label className="space-y-1"><span className="font-bold">Related Type</span><SearchableSelect value={form.relatedType} onChange={(e) => setForm((p) => ({ ...p, relatedType: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">{['Lead', 'Customer', 'Opportunity', 'Enquiry', 'Quotation', 'Order', 'Complaint'].map((t) => <option key={t}>{t}</option>)}</SearchableSelect></label>
            <label className="space-y-1"><span className="font-bold">Related Customer / Label</span>
              <input list="crm-act-cust" value={form.relatedLabel} onChange={(e) => {
                const c = (bootstrap?.customers || []).find((x) => x.name === e.target.value);
                setForm((p) => ({ ...p, relatedLabel: e.target.value, relatedId: c ? c.id : p.relatedId || 'general' }));
              }} placeholder={`e.g. Customer or ${formatCrmNumberPreview('LD')}`} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" />
              <datalist id="crm-act-cust">{(bootstrap?.customers || []).map((c) => <option key={c.id} value={c.name} />)}</datalist>
            </label>
            <label className="col-span-2 space-y-1"><span className="font-bold">Subject *</span><input value={form.subject} onChange={(e) => setForm((p) => ({ ...p, subject: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="space-y-1"><span className="font-bold">Due Date &amp; Time *</span><input type="datetime-local" value={form.dueAt} onChange={(e) => setForm((p) => ({ ...p, dueAt: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950" /></label>
            <label className="space-y-1"><span className="font-bold">Assigned To</span><SearchableSelect value={form.assignedTo} onChange={(e) => setForm((p) => ({ ...p, assignedTo: e.target.value }))} className="w-full h-9 px-3 rounded-xl border bg-white dark:bg-slate-950">{(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SearchableSelect></label>
          </div>
          <div className="mt-4 flex justify-end"><button type="button" onClick={() => createAct.mutate()} className="h-9 px-4 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Schedule</button></div>
        </CrmModal>
      )}
    </div>
  );
}
