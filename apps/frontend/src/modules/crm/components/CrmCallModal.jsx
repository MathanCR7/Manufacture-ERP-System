import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import { Loader2, X } from 'lucide-react';
import { api } from '@/lib/axios';
import {
  CALL_PURPOSE_OPTIONS,
  CALL_STATUS_OPTIONS,
  CALL_TYPE_OPTIONS,
  REMINDER_OPTIONS,
  TIME_SLOTS_15,
} from '../utils/crmOptions';
import { CrmEntityLookupField, CrmOverlapAlert } from './CrmActivityPickers';
import SearchableSelect from '@/components/ui/SearchableSelect';

const toIstDateAndTime = (iso, fallbackHourOffset = 1) => {
  const base = iso ? new Date(iso) : new Date(Date.now() + fallbackHourOffset * 3600000);
  if (Number.isNaN(base.getTime())) return { date: '2026-12-22', time: '18:00' };
  const ist = new Date(base.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const y = ist.getFullYear();
  const m = String(ist.getMonth() + 1).padStart(2, '0');
  const d = String(ist.getDate()).padStart(2, '0');
  const hh = String(ist.getHours()).padStart(2, '0');
  const mm = String(Math.floor(ist.getMinutes() / 15) * 15).padStart(2, '0');
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
};

const labelCls = 'text-xs font-medium text-slate-600 dark:text-slate-300 sm:text-right sm:pr-3 sm:w-40 shrink-0';
const inputCls =
  'w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500';
const reqCls = `${inputCls} border-l-[3px] border-l-rose-500`;

export default function CrmCallModal({ call = null, bootstrap, onClose, onSaved }) {
  const isEdit = Boolean(call?.id);
  const qc = useQueryClient();
  const initStart = toIstDateAndTime(call?.start_at, 1);

  const [form, setForm] = useState({
    callForType: call?.call_for_type || 'Contact',
    callForId: call?.call_for_id || '',
    callForLabel: call?.call_for_label || '',
    relatedType: call?.related_type || 'Account',
    relatedId: call?.related_id || '',
    relatedLabel: call?.related_label || '',
    callType: call?.call_type || 'Outbound',
    callStatus: call?.call_status || 'Scheduled',
    startDate: initStart.date,
    startTime: initStart.time,
    durationMinutes: call?.duration_minutes ?? 30,
    ownerId: call?.owner_id || bootstrap?.currentUser?.id || '',
    subject: call?.subject || 'Call scheduled with Unknown',
    subjectEdited: Boolean(call?.subject),
    reminderMinutes: call?.reminder_minutes ?? '',
    callPurpose: call?.call_purpose || '-None-',
    callAgenda: call?.call_agenda || '',
    callResult: call?.call_result || '',
    description: call?.description || '',
  });

  const setField = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  const startIso = useMemo(
    () => (form.startDate ? `${form.startDate}T${form.startTime || '10:00'}:00+05:30` : ''),
    [form.startDate, form.startTime]
  );

  // Live overlap check against Meetings & Calls for the selected Call Owner!
  const { data: overlapRes } = useQuery({
    queryKey: ['crm-call-overlap', form.ownerId, startIso, form.durationMinutes, call?.id],
    queryFn: async () => (await api.get('/crm/calls/check-overlap', {
      params: { ownerId: form.ownerId, startAt: startIso, durationMinutes: form.durationMinutes, excludeId: call?.id || undefined },
    })).data,
    enabled: Boolean(form.ownerId && startIso),
    staleTime: 0,
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        callForType: form.callForType,
        callForId: form.callForId,
        callForLabel: form.callForLabel,
        relatedType: form.relatedType,
        relatedId: form.relatedId,
        relatedLabel: form.relatedLabel,
        callType: form.callType,
        callStatus: form.callStatus,
        startAt: startIso,
        durationMinutes: Number(form.durationMinutes) || 30,
        ownerId: form.ownerId,
        subject: form.subject,
        reminderMinutes: form.reminderMinutes === '' ? null : Number(form.reminderMinutes),
        callPurpose: form.callPurpose,
        callAgenda: form.callAgenda,
        callResult: form.callResult,
        description: form.description,
      };
      return isEdit
        ? (await api.put(`/crm/calls/${call.id}`, payload)).data
        : (await api.post('/crm/calls', payload)).data;
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['crm-calls'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
      qc.invalidateQueries({ queryKey: ['crm-leads'] });
      qc.invalidateQueries({ queryKey: ['crm-contacts'] });
      Swal.fire({ icon: 'success', title: isEdit ? 'Call Updated' : 'Call Scheduled', timer: 1300, toast: true, position: 'top-end', showConfirmButton: false });
      onSaved?.(res);
      onClose?.();
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Save Failed', text: err.response?.data?.message || err.message }),
  });

  return (
    <div className="fixed inset-0 z-[1200] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{isEdit ? 'Edit Call' : 'Schedule a Call'}</h2>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">Call Information</h3>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Call For</label>
              <CrmEntityLookupField
                mode="name"
                required
                entityType={form.callForType}
                recordId={form.callForId}
                recordLabel={form.callForLabel}
                onChange={({ type, id, label }) =>
                  setForm((p) => ({
                    ...p,
                    callForType: type,
                    callForId: id,
                    callForLabel: label,
                    subject: p.subjectEdited ? p.subject : `Call scheduled with ${label || 'Unknown'}`,
                  }))
                }
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Related To</label>
              <CrmEntityLookupField
                mode="related"
                entityType={form.relatedType}
                recordId={form.relatedId}
                recordLabel={form.relatedLabel}
                onChange={({ type, id, label }) => setForm((p) => ({ ...p, relatedType: type, relatedId: id, relatedLabel: label }))}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Call Type</label>
              <SearchableSelect value={form.callType} onChange={(e) => setField('callType', e.target.value)} className={reqCls}>
                {CALL_TYPE_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
              </SearchableSelect>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Outgoing Call Status</label>
              <SearchableSelect value={form.callStatus} onChange={(e) => setField('callStatus', e.target.value)} className={inputCls}>
                {CALL_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
              </SearchableSelect>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Call Start Time</label>
              <div className="flex flex-1 min-w-0 gap-1.5">
                <input type="date" value={form.startDate} onChange={(e) => setField('startDate', e.target.value)} className={reqCls} />
                <SearchableSelect value={form.startTime} onChange={(e) => setField('startTime', e.target.value)} className={`${inputCls} w-32 shrink-0`}>
                  {TIME_SLOTS_15.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </SearchableSelect>
              </div>
            </div>

            {/* Live Overlap Conflict Alert matching Screenshot 8! */}
            <CrmOverlapAlert overlaps={overlapRes?.overlaps || []} mode="call" />

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Call Owner</label>
              <SearchableSelect value={form.ownerId} onChange={(e) => setField('ownerId', e.target.value)} className={inputCls}>
                <option value="">Select owner</option>
                {(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </SearchableSelect>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Subject</label>
              <input
                type="text"
                value={form.subject}
                onChange={(e) => setForm((p) => ({ ...p, subject: e.target.value, subjectEdited: true }))}
                className={inputCls}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Reminder</label>
              <SearchableSelect value={form.reminderMinutes} onChange={(e) => setField('reminderMinutes', e.target.value)} className={inputCls}>
                {REMINDER_OPTIONS.map((r) => <option key={r.label} value={r.minutes}>{r.label}</option>)}
              </SearchableSelect>
            </div>
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">Purpose Of Outgoing Call</h3>
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Call Purpose</label>
              <SearchableSelect value={form.callPurpose} onChange={(e) => setField('callPurpose', e.target.value)} className={inputCls}>
                {CALL_PURPOSE_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
              </SearchableSelect>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Call Agenda</label>
              <input type="text" value={form.callAgenda} onChange={(e) => setField('callAgenda', e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Duration (mins)</label>
              <input type="number" min="1" value={form.durationMinutes} onChange={(e) => setField('durationMinutes', e.target.value)} className={inputCls} />
            </div>
            {form.callStatus === 'Completed' && (
              <div className="flex flex-col sm:flex-row gap-1">
                <label className={`${labelCls} sm:pt-2`}>Call Result / Notes</label>
                <textarea rows={2} value={form.callResult} onChange={(e) => setField('callResult', e.target.value)} className="w-full px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs" />
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50/70 dark:bg-slate-950/60">
          <button type="button" onClick={onClose} className="h-8 px-4 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer">
            Cancel
          </button>
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
            className="h-8 px-5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {saveMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
