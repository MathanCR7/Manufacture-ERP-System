import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  ArrowUpDown,
  Building2,
  Calendar,
  Download,
  ExternalLink,
  Filter,
  LayoutGrid,
  List,
  Mail,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { api } from '@/lib/axios';
import CrmMeetingModal from '../components/CrmMeetingModal';
import { CrmLocationPickerModal } from '../components/CrmLocationPickerModal';
import { CrmStatusBadge } from '../components/CrmShared';
import { MEETING_VENUE_OPTIONS, formatDateTimeIST } from '../utils/crmOptions';
import { exportRowsToExcel } from '../utils/crmUtils';

const SYSTEM_FILTERS = [
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'past', label: 'Past Meetings' },
  { key: 'online', label: 'Online' },
  { key: 'client_location', label: 'Client Location' },
  { key: 'offline', label: 'Offline / In-office' },
  { key: 'all_day', label: 'All Day' },
  { key: 'with_participants', label: 'With Participants' },
];

export default function CrmMeetingsPage({ bootstrap }) {
  const qc = useQueryClient();
  const [showFilter, setShowFilter] = useState(true);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('start_desc');
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'tile' | 'calendar'
  const [activeSystemFilter, setActiveSystemFilter] = useState('');
  const [venueFilter, setVenueFilter] = useState('');
  const [hostFilter, setHostFilter] = useState('');
  const [modalMeeting, setModalMeeting] = useState(null); // {} for create, row for edit
  const [mapPreview, setMapPreview] = useState(null);

  const queryParams = useMemo(() => {
    const p = { sort };
    if (search.trim()) p.search = search.trim();
    if (activeSystemFilter) p.systemFilter = activeSystemFilter;
    if (venueFilter) p.venue = venueFilter;
    if (hostFilter) p.hostId = hostFilter;
    return p;
  }, [sort, search, activeSystemFilter, venueFilter, hostFilter]);

  const { data: meetings = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['crm-meetings', queryParams],
    queryFn: async () => (await api.get('/crm/meetings', { params: queryParams })).data,
  });

  const sendInvitesMutation = useMutation({
    mutationFn: async (id) => (await api.post(`/crm/meetings/${id}/send-invites`)).data,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['crm-meetings'] });
      const msg = res.sent
        ? `Sent email invite to ${res.sent} recipient(s)!`
        : res.logged
          ? `Logged ${res.logged} invite(s). Configure SMTP credentials on server to deliver live emails.`
          : 'No participant emails found on this meeting.';
      Swal.fire({ icon: res.status === 'NO_RECIPIENTS' ? 'info' : 'success', title: msg, timer: 2200, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Invite Failed', text: err.response?.data?.message || err.message }),
  });

  const handleDelete = async (m) => {
    const ok = await Swal.fire({
      icon: 'warning',
      title: `Archive meeting "${m.title}"?`,
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Archive',
    });
    if (!ok.isConfirmed) return;
    await api.delete(`/crm/meetings/${m.id}`);
    qc.invalidateQueries({ queryKey: ['crm-meetings'] });
  };

  const handleExport = () => {
    exportRowsToExcel(
      meetings.map((m) => ({
        'Meeting #': m.meeting_no,
        Title: m.title,
        Venue: m.meeting_venue,
        Location: m.meeting_url || m.location || '',
        From: formatDateTimeIST(m.start_at, m.all_day),
        To: formatDateTimeIST(m.end_at, m.all_day),
        'Related To': m.related_label ? `${m.related_type}: ${m.related_label}` : '',
        'Contact Name': m.name_label || '',
        Host: m.host_name || '',
        Status: m.status,
      })),
      'Meetings',
      'crm-meetings.xlsx'
    );
  };

  const hasFilters = Boolean(search || activeSystemFilter || venueFilter || hostFilter);

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2">
          <span className="px-3 py-1 rounded-md bg-slate-200/80 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100">
            All Meetings
          </span>
          {hasFilters && (
            <button type="button" onClick={() => { setSearch(''); setActiveSystemFilter(''); setVenueFilter(''); setHostFilter(''); }} className="text-[11px] font-semibold text-blue-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer">
              <X className="h-3 w-3" /> Clear filters
            </button>
          )}
        </div>
        <span className="text-[11px] text-slate-400 hidden sm:inline">Overlap conflict detection &amp; live email invites enabled</span>
      </div>

      {/* Toolbar */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFilter((p) => !p)}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs font-semibold cursor-pointer ${
              showFilter ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300' : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            <Filter className="h-3.5 w-3.5" /> Filter
          </button>

          <div className="relative inline-flex items-center">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="h-8 pl-7 pr-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold">
              <option value="start_desc">Sort: Latest First</option>
              <option value="start_asc">Upcoming Soonest</option>
              <option value="title_asc">Title A–Z</option>
              <option value="newest">Created Newest</option>
            </select>
          </div>

          <div className="flex items-center gap-1">
            {[
              { id: 'list', label: 'List View', Icon: List },
              { id: 'tile', label: 'Tile View', Icon: LayoutGrid },
              { id: 'calendar', label: 'Schedule View', Icon: Calendar },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                title={label}
                onClick={() => setViewMode(id)}
                className={`h-8 w-8 rounded-md flex items-center justify-center cursor-pointer ${
                  viewMode === id ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            ))}
            <button type="button" onClick={() => refetch()} title="Refresh" className="h-8 w-8 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer">
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={handleExport} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer">
            <Download className="h-3.5 w-3.5 text-blue-600" /> Export
          </button>
          <button type="button" onClick={() => setModalMeeting({})} className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer">
            <Plus className="h-3.5 w-3.5" /> Create Meeting
          </button>
        </div>
      </div>

      {/* Main Split */}
      <div className="flex flex-col lg:flex-row gap-3 items-start">
        {showFilter && (
          <aside className="w-full lg:w-56 shrink-0 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-4 lg:sticky lg:top-2 shadow-xs">
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">Filter Meetings by</h3>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search meetings..." className="w-full h-8 pl-8 pr-2 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs" />
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">System Defined Filters</p>
              {SYSTEM_FILTERS.map((sf) => (
                <label key={sf.key} className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 py-0.5 cursor-pointer">
                  <input type="checkbox" checked={activeSystemFilter === sf.key} onChange={() => setActiveSystemFilter(activeSystemFilter === sf.key ? '' : sf.key)} className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600" />
                  <span>{sf.label}</span>
                </label>
              ))}
            </div>
            <div className="space-y-2.5 border-t border-slate-100 dark:border-slate-800 pt-3 text-xs">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500">Meeting Venue</span>
                <select value={venueFilter} onChange={(e) => setVenueFilter(e.target.value)} className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="">All Venues</option>
                  {MEETING_VENUE_OPTIONS.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500">Host</span>
                <select value={hostFilter} onChange={(e) => setHostFilter(e.target.value)} className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="">All Hosts</option>
                  {(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
            </div>
          </aside>
        )}

        <div className="flex-1 min-w-0 w-full">
          {viewMode === 'tile' || viewMode === 'calendar' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {isLoading ? (
                <div className="col-span-full py-16 text-center text-xs text-slate-400">Loading meetings...</div>
              ) : meetings.length === 0 ? (
                <div className="col-span-full py-16 text-center text-xs text-slate-400 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                  No meetings scheduled yet. Click &ldquo;Create Meeting&rdquo;.
                </div>
              ) : (
                meetings.map((m) => {
                  const pCount = (Array.isArray(m.participants) ? m.participants.length : 0) + (Array.isArray(m.invite_emails) ? m.invite_emails.length : 0);
                  return (
                    <div key={m.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2 shadow-xs hover:border-blue-300 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <button type="button" onClick={() => setModalMeeting(m)} className="font-bold text-sm text-blue-600 hover:underline text-left cursor-pointer">
                          {m.title}
                        </button>
                        <CrmStatusBadge status={m.status} />
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 font-medium">
                        {formatDateTimeIST(m.start_at, m.all_day)} → {formatDateTimeIST(m.end_at, m.all_day)}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className={`px-2 py-0.5 rounded-full font-bold ${m.meeting_venue === 'Online' ? 'bg-blue-50 text-blue-700' : 'bg-amber-50 text-amber-700'}`}>
                          {m.meeting_venue}
                        </span>
                        {pCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <Users className="h-3 w-3" /> {pCount}
                          </span>
                        )}
                        <span className="text-slate-400 ml-auto">{m.host_name || '—'}</span>
                      </div>
                      {m.related_label && <p className="text-[11px] text-slate-500 truncate">{m.related_type}: {m.related_label}</p>}
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Title</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">From</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">To</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Venue / Location</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Related To</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Contact Name</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Host</th>
                      <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {isLoading ? (
                      <tr><td colSpan={8} className="px-4 py-12 text-center text-slate-400">Loading meetings...</td></tr>
                    ) : meetings.length === 0 ? (
                      <tr><td colSpan={8} className="px-4 py-12 text-center text-slate-400">No meetings yet. Click &ldquo;Create Meeting&rdquo; to schedule one.</td></tr>
                    ) : (
                      meetings.map((m) => {
                        const pCount = (Array.isArray(m.participants) ? m.participants.length : 0) + (Array.isArray(m.invite_emails) ? m.invite_emails.length : 0);
                        return (
                          <tr key={m.id} className="hover:bg-blue-50/40 dark:hover:bg-slate-800/50">
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <button type="button" onClick={() => setModalMeeting(m)} className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer">
                                {m.title}
                              </button>
                              {pCount > 0 && (
                                <span className="ml-2 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                  <Users className="h-2.5 w-2.5" /> {pCount}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">{formatDateTimeIST(m.start_at, m.all_day)}</td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">{formatDateTimeIST(m.end_at, m.all_day)}</td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              {m.meeting_venue === 'Online' && m.meeting_url ? (
                                <a href={/^https?:\/\//i.test(m.meeting_url) ? m.meeting_url : `https://${m.meeting_url}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium">
                                  <Video className="h-3.5 w-3.5" /> Online <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : m.location ? (
                                <button
                                  type="button"
                                  onClick={() => setMapPreview({ title: m.title, formattedAddress: m.location, lat: m.latitude, lng: m.longitude })}
                                  className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 hover:text-blue-600 cursor-pointer max-w-[180px]"
                                >
                                  <MapPin className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                                  <span className="truncate">{m.meeting_venue}</span>
                                </button>
                              ) : (
                                <span className="text-slate-500">{m.meeting_venue}</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">
                              {m.related_label ? (
                                <span className="inline-flex items-center gap-1">
                                  <Building2 className="h-3.5 w-3.5 text-slate-400" /> {m.related_label}
                                </span>
                              ) : '—'}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">{m.name_label || '—'}</td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">{m.host_name || '—'}</td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                {pCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => sendInvitesMutation.mutate(m.id)}
                                    className="px-2 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                    title="Send email invite to participants"
                                  >
                                    <Mail className="h-3 w-3" /> Invite
                                  </button>
                                )}
                                <button type="button" onClick={() => setModalMeeting(m)} className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10.5px] font-bold cursor-pointer">
                                  Edit
                                </button>
                                <button type="button" onClick={() => handleDelete(m)} className="p-1 rounded text-rose-500 hover:bg-rose-50 cursor-pointer" title="Archive">
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                Total Records <strong className="text-slate-900 dark:text-white">{meetings.length}</strong>
              </div>
            </div>
          )}
        </div>
      </div>

      {modalMeeting !== null && (
        <CrmMeetingModal
          meeting={modalMeeting.id ? modalMeeting : null}
          bootstrap={bootstrap}
          onClose={() => setModalMeeting(null)}
        />
      )}

      {mapPreview && (
        <CrmLocationPickerModal
          title={mapPreview.title}
          initialValue={mapPreview}
          readOnly
          onClose={() => setMapPreview(null)}
        />
      )}
    </div>
  );
}
