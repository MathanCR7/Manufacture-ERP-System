import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  Loader2,
  Mail,
  MapPin,
  Users,
  Video,
  X,
} from 'lucide-react';
import { api } from '@/lib/axios';
import {
  MEETING_VENUE_OPTIONS,
  REMINDER_OPTIONS,
  TIME_SLOTS_15,
} from '../utils/crmOptions';
import {
  CrmAddParticipantsModal,
  CrmEntityLookupField,
  CrmOverlapAlert,
} from './CrmActivityPickers';
import { CrmLocationPickerModal } from './CrmLocationPickerModal';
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

const combineIstIso = (date, time, allDay = false, isEnd = false) => {
  if (!date) return '';
  if (allDay) return `${date}T${isEnd ? '23:59:00' : '00:00:00'}+05:30`;
  return `${date}T${time || '10:00'}:00+05:30`;
};

const labelCls = 'text-xs font-medium text-slate-600 dark:text-slate-300 sm:text-right sm:pr-3 sm:w-36 shrink-0';
const inputCls =
  'w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500';
const reqCls = `${inputCls} border-l-[3px] border-l-rose-500`;

export default function CrmMeetingModal({ meeting = null, bootstrap, onClose, onSaved }) {
  const isEdit = Boolean(meeting?.id);
  const qc = useQueryClient();

  const initFrom = toIstDateAndTime(meeting?.start_at, 1);
  const initTo = toIstDateAndTime(meeting?.end_at, 2);

  const [form, setForm] = useState({
    title: meeting?.title || 'New Meeting',
    meetingVenue: meeting?.meeting_venue || 'Client location',
    location: meeting?.location || '',
    meetingUrl: meeting?.meeting_url || '',
    latitude: meeting?.latitude ?? '',
    longitude: meeting?.longitude ?? '',
    allDay: Boolean(meeting?.all_day),
    fromDate: initFrom.date,
    fromTime: initFrom.time,
    toDate: initTo.date,
    toTime: initTo.time,
    hostId: meeting?.host_id || bootstrap?.currentUser?.id || '',
    participants: Array.isArray(meeting?.participants) ? meeting.participants : [],
    inviteEmails: Array.isArray(meeting?.invite_emails) ? meeting.invite_emails : [],
    sendInviteEmail: meeting ? Boolean(meeting.send_invite_email) : true,
    nameType: meeting?.name_type || 'Contact',
    nameId: meeting?.name_id || '',
    nameLabel: meeting?.name_label || '',
    relatedType: meeting?.related_type || 'Account',
    relatedId: meeting?.related_id || '',
    relatedLabel: meeting?.related_label || '',
    repeatEnabled: Boolean(meeting?.repeat_enabled),
    repeatFreq: meeting?.repeat_rule?.frequency || 'Weekly',
    repeatUntil: meeting?.repeat_rule?.until || '',
    reminderMinutes: meeting?.reminder_minutes ?? '',
    status: meeting?.status || 'Scheduled',
    description: meeting?.description || '',
  });

  const [showMore, setShowMore] = useState(Boolean(meeting?.description || isEdit));
  const [showParticipantsModal, setShowParticipantsModal] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);

  const setField = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  const startIso = useMemo(
    () => combineIstIso(form.fromDate, form.fromTime, form.allDay, false),
    [form.fromDate, form.fromTime, form.allDay]
  );
  const endIso = useMemo(
    () => combineIstIso(form.toDate, form.toTime, form.allDay, true),
    [form.toDate, form.toTime, form.allDay]
  );

  // Live overlap check querying BOTH meetings & calls for the selected Host!
  const { data: overlapRes } = useQuery({
    queryKey: ['crm-meeting-overlap', form.hostId, startIso, endIso, meeting?.id],
    queryFn: async () => (await api.get('/crm/meetings/check-overlap', {
      params: { hostId: form.hostId, from: startIso, to: endIso, excludeId: meeting?.id || undefined },
    })).data,
    enabled: Boolean(form.hostId && startIso && endIso),
    staleTime: 0,
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        title: form.title,
        meetingVenue: form.meetingVenue,
        location: form.meetingVenue === 'Online' ? form.meetingUrl : form.location,
        meetingUrl: form.meetingVenue === 'Online' ? form.meetingUrl : null,
        latitude: form.meetingVenue === 'Online' ? null : form.latitude,
        longitude: form.meetingVenue === 'Online' ? null : form.longitude,
        allDay: form.allDay,
        startAt: startIso,
        endAt: endIso,
        hostId: form.hostId,
        participants: form.participants,
        inviteEmails: form.inviteEmails,
        sendInviteEmail: form.sendInviteEmail,
        nameType: form.nameType,
        nameId: form.nameId,
        nameLabel: form.nameLabel,
        relatedType: form.relatedType,
        relatedId: form.relatedId,
        relatedLabel: form.relatedLabel,
        repeatEnabled: form.repeatEnabled,
        repeatRule: form.repeatEnabled ? { frequency: form.repeatFreq, until: form.repeatUntil } : null,
        reminderMinutes: form.reminderMinutes === '' ? null : Number(form.reminderMinutes),
        status: form.status,
        description: form.description,
      };
      return isEdit
        ? (await api.put(`/crm/meetings/${meeting.id}`, payload)).data
        : (await api.post('/crm/meetings', payload)).data;
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['crm-meetings'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
      qc.invalidateQueries({ queryKey: ['crm-leads'] });
      qc.invalidateQueries({ queryKey: ['crm-contacts'] });
      const inv = res?.inviteResult;
      const msg = inv?.sent
        ? `Meeting saved & ${inv.sent} invite email(s) sent!`
        : inv?.logged
          ? `Meeting saved (${inv.logged} invite(s) logged — configure SMTP on server to send live mail).`
          : isEdit ? 'Meeting updated.' : 'Meeting scheduled.';
      Swal.fire({ icon: 'success', title: msg, timer: 2000, toast: true, position: 'top-end', showConfirmButton: false });
      onSaved?.(res);
      onClose?.();
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Save Failed', text: err.response?.data?.message || err.message }),
  });

  const totalInvitees = form.participants.length + form.inviteEmails.length;

  return (
    <div className="fixed inset-0 z-[1200] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Meeting Information</h2>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 overflow-y-auto flex-1 text-xs">
          {/* Title */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Title</label>
            <input type="text" value={form.title} onChange={(e) => setField('title', e.target.value)} className={reqCls} />
          </div>

          {/* Meeting Venue */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Meeting Venue</label>
            <SearchableSelect value={form.meetingVenue} onChange={(e) => setField('meetingVenue', e.target.value)} className={reqCls}>
              {MEETING_VENUE_OPTIONS.map((v) => <option key={v} value={v}>{v}</option>)}
            </SearchableSelect>
          </div>

          {/* Location (URL for Online, Map Picker for Client location / Offline / In-office) */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>{form.meetingVenue === 'Online' ? 'Meeting Link' : 'Location'}</label>
            {form.meetingVenue === 'Online' ? (
              <div className="relative flex-1 min-w-0">
                <Video className="h-3.5 w-3.5 text-blue-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={form.meetingUrl}
                  onChange={(e) => setField('meetingUrl', e.target.value)}
                  placeholder="https://meet.google.com/... or Zoom link"
                  className={`${inputCls} pl-8`}
                />
              </div>
            ) : (
              <div className="flex flex-1 min-w-0 gap-1.5">
                <input
                  type="text"
                  value={form.location}
                  onChange={(e) => setField('location', e.target.value)}
                  placeholder="Enter client / office address"
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => setMapOpen(true)}
                  className="h-9 px-2.5 shrink-0 rounded-md border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <MapPin className="h-3.5 w-3.5 text-rose-500" /> Map
                </button>
              </div>
            )}
          </div>

          {/* All Day */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>All day</label>
            <input
              type="checkbox"
              checked={form.allDay}
              onChange={(e) => setField('allDay', e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
          </div>

          {/* From */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>From</label>
            <div className="flex flex-1 min-w-0 gap-1.5">
              <input type="date" value={form.fromDate} onChange={(e) => setField('fromDate', e.target.value)} className={reqCls} />
              {!form.allDay && (
                <SearchableSelect value={form.fromTime} onChange={(e) => setField('fromTime', e.target.value)} className={`${inputCls} w-32 shrink-0`}>
                  {TIME_SLOTS_15.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </SearchableSelect>
              )}
            </div>
          </div>

          {/* To */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>To</label>
            <div className="flex flex-1 min-w-0 gap-1.5">
              <input type="date" value={form.toDate} onChange={(e) => setField('toDate', e.target.value)} className={reqCls} />
              {!form.allDay && (
                <SearchableSelect value={form.toTime} onChange={(e) => setField('toTime', e.target.value)} className={`${inputCls} w-32 shrink-0`}>
                  {TIME_SLOTS_15.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </SearchableSelect>
              )}
            </div>
          </div>

          {/* Host */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Host</label>
            <SearchableSelect value={form.hostId} onChange={(e) => setField('hostId', e.target.value)} className={inputCls}>
              <option value="">Select host</option>
              {(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </SearchableSelect>
          </div>

          {/* Live Overlap Conflict Alert matching Screenshot 6! */}
          <CrmOverlapAlert overlaps={overlapRes?.overlaps || []} mode="meeting" />

          {/* Participants */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Participants</label>
            <div className="flex-1 min-w-0 rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1.5 flex flex-wrap items-center gap-2 min-h-[38px]">
              <button
                type="button"
                onClick={() => setShowParticipantsModal(true)}
                className="h-7 px-3 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <Users className="h-3.5 w-3.5 text-blue-600" /> Add Participants
              </button>
              {totalInvitees === 0 ? (
                <span className="text-slate-400">None</span>
              ) : (
                <span className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                  {form.participants.length} participant(s){form.inviteEmails.length > 0 ? ` + ${form.inviteEmails.length} email(s)` : ''}
                </span>
              )}
            </div>
          </div>

          {/* Name (Contact / Lead) */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Name</label>
            <CrmEntityLookupField
              mode="name"
              entityType={form.nameType}
              recordId={form.nameId}
              recordLabel={form.nameLabel}
              onChange={({ type, id, label }) => setForm((p) => ({ ...p, nameType: type, nameId: id, nameLabel: label }))}
            />
          </div>

          {/* Related To */}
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

          {/* Repeat Toggle */}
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

          {/* Participants Reminder */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Participants Reminder</label>
            <SearchableSelect value={form.reminderMinutes} onChange={(e) => setField('reminderMinutes', e.target.value)} className={inputCls}>
              {REMINDER_OPTIONS.map((r) => <option key={r.label} value={r.minutes}>{r.label}</option>)}
            </SearchableSelect>
          </div>

          {/* Expanded More Details */}
          {showMore && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Status</label>
                <SearchableSelect value={form.status} onChange={(e) => setField('status', e.target.value)} className={inputCls}>
                  {['Scheduled', 'Completed', 'Cancelled'].map((s) => <option key={s} value={s}>{s}</option>)}
                </SearchableSelect>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Email Invite</label>
                <label className="inline-flex items-center gap-2 cursor-pointer text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.sendInviteEmail}
                    onChange={(e) => setField('sendInviteEmail', e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <Mail className="h-3.5 w-3.5 text-blue-600" />
                  <span>Send email invitation to all participants &amp; invited emails on save</span>
                </label>
              </div>
              <div className="flex flex-col sm:flex-row gap-1">
                <label className={`${labelCls} sm:pt-2`}>Description</label>
                <textarea rows={3} value={form.description} onChange={(e) => setField('description', e.target.value)} className="w-full px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs" />
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-950/60">
          <button
            type="button"
            onClick={() => setShowMore((p) => !p)}
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            {showMore ? 'Hide extra details' : 'Add more details'}
          </button>
          <div className="flex items-center gap-2">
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

      {showParticipantsModal && (
        <CrmAddParticipantsModal
          initialParticipants={form.participants}
          initialInviteEmails={form.inviteEmails}
          onDone={({ participants, inviteEmails }) => {
            setForm((p) => ({ ...p, participants, inviteEmails }));
            setShowParticipantsModal(false);
          }}
          onClose={() => setShowParticipantsModal(false)}
        />
      )}

      {mapOpen && (
        <CrmLocationPickerModal
          title="Click to Pick Meeting Location"
          initialValue={{ formattedAddress: form.location, lat: form.latitude, lng: form.longitude }}
          onConfirm={(loc) => {
            setForm((p) => ({ ...p, location: loc.formattedAddress, latitude: loc.lat, longitude: loc.lng }));
            setMapOpen(false);
          }}
          onClose={() => setMapOpen(false)}
        />
      )}
    </div>
  );
}
