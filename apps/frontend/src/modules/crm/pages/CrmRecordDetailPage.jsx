import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  Activity,
  ArrowLeft,
  Briefcase,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  History,
  Loader2,
  Lock,
  MapPin,
  Megaphone,
  MessageSquarePlus,
  PanelLeft,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  Users,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { CrmStatusBadge } from '../components/CrmShared';
import { DEAL_STAGES, resolveMediaUrl } from '../utils/crmOptions';
import { formatDateShort, formatINR } from '../utils/crmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const LEAD_STATUS_BAR = [
  'New',
  'Contacted',
  'Attempted to Contact',
  'Contact in Future',
  'Pre-Qualified',
  'Qualified',
  'Not Qualified',
  'Junk Lead',
  'Lost Lead',
];

const CAMPAIGN_STATUS_BAR = [
  'Planning',
  'Active',
  'Inactive',
  'Complete',
  'Aborted',
];

const CLOSED_LOST_STAGES = ['lost', 'closed lost', 'closed lost to competition'];
const DEFAULT_LOST_REASONS = ['Price', 'Lead time', 'Quality', 'Competitor', 'Cancelled', 'Other'];

const ENTITY_CONFIG = {
  lead: {
    apiType: 'Lead',
    label: 'Lead',
    backPath: '/crm/leads',
    editBase: '/crm/leads',
    detailBase: '/crm/leads',
    updateEndpoint: (id) => `/crm/leads/${id}`,
    icon: Sparkles,
    accent: 'bg-indigo-600',
  },
  contact: {
    apiType: 'Contact',
    label: 'Contact',
    backPath: '/crm/contacts',
    editBase: '/crm/contacts',
    detailBase: '/crm/contacts',
    updateEndpoint: (id) => `/crm/contacts/${id}`,
    icon: UserRound,
    accent: 'bg-teal-600',
  },
  account: {
    apiType: 'Account',
    label: 'Account',
    backPath: '/crm/accounts',
    editBase: '/crm/accounts',
    detailBase: '/crm/accounts',
    updateEndpoint: (id) => `/crm/accounts/${id}`,
    icon: Building2,
    accent: 'bg-blue-600',
  },
  deal: {
    apiType: 'Opportunity',
    label: 'Deal',
    backPath: '/crm/deals',
    editBase: '/crm/deals',
    detailBase: '/crm/deals',
    updateEndpoint: (id) => `/crm/deals/${id}`,
    icon: Briefcase,
    accent: 'bg-violet-600',
  },
  campaign: {
    apiType: 'Campaign',
    label: 'Campaign',
    backPath: '/crm/activities',
    editBase: '/crm/activities',
    detailBase: '/crm/activities',
    updateEndpoint: (id) => `/crm/campaigns/${id}`,
    icon: Megaphone,
    accent: 'bg-amber-600',
  },
};

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

function fmtDateGroup(iso) {
  if (!iso) return 'Unknown Date';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown Date';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function DetailRow({ label, value, isLink = false, href = '', phone = false }) {
  const display = value === null || value === undefined || String(value).trim() === '' ? '—' : value;
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-1 py-1.5">
      <span className="text-xs text-slate-500 dark:text-slate-400 sm:w-40 sm:text-right sm:pr-4 shrink-0">
        {label}
      </span>
      <div className="flex-1 min-w-0 text-xs font-medium text-slate-800 dark:text-slate-100 break-words">
        {display === '—' ? (
          <span className="text-slate-400">—</span>
        ) : phone ? (
          <a href={`tel:${display}`} className="inline-flex items-center gap-1.5 hover:text-blue-600 dark:hover:text-blue-400">
            <span>{display}</span>
            <span className="h-5 w-5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 inline-flex items-center justify-center">
              <Phone className="h-3 w-3" />
            </span>
          </a>
        ) : isLink && href ? (
          href.startsWith('http') || href.startsWith('mailto:') ? (
            <a href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1">
              <span>{display}</span>
              {href.startsWith('http') && <ExternalLink className="h-3 w-3 shrink-0" />}
            </a>
          ) : (
            <Link to={href} className="text-blue-600 dark:text-blue-400 hover:underline">{display}</Link>
          )
        ) : (
          display
        )}
      </div>
    </div>
  );
}

function getTimelineNodeMeta(kind) {
  switch (kind) {
    case 'created':
      return { Icon: Sparkles, bg: 'bg-emerald-100 dark:bg-emerald-950/70', color: 'text-emerald-600 dark:text-emerald-400' };
    case 'status':
      return { Icon: CheckCircle2, bg: 'bg-blue-100 dark:bg-blue-950/70', color: 'text-blue-600 dark:text-blue-400' };
    case 'note':
      return { Icon: MessageSquarePlus, bg: 'bg-amber-100 dark:bg-amber-950/70', color: 'text-amber-600 dark:text-amber-400' };
    case 'attachment':
      return { Icon: Paperclip, bg: 'bg-violet-100 dark:bg-violet-950/70', color: 'text-violet-600 dark:text-violet-400' };
    case 'activity':
      return { Icon: CalendarClock, bg: 'bg-sky-100 dark:bg-sky-950/70', color: 'text-sky-600 dark:text-sky-400' };
    default:
      return { Icon: Pencil, bg: 'bg-slate-200 dark:bg-slate-800', color: 'text-slate-600 dark:text-slate-300' };
  }
}

function formatBytesCompact(bytes) {
  const b = Number(bytes || 0);
  if (!Number.isFinite(b) || b <= 0) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export default function CrmRecordDetailPage({ entityType = 'lead' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fileRef = useRef(null);

  const cfg = ENTITY_CONFIG[entityType] || ENTITY_CONFIG.lead;
  const HeaderIcon = cfg.icon;

  const [tab, setTab] = useState('overview'); // 'overview' | 'timeline'
  const [timelineTab, setTimelineTab] = useState('all'); // 'all' | 'history' | 'interaction'
  const [timelineFilter, setTimelineFilter] = useState('all');
  const [showRelated, setShowRelated] = useState(true);
  const [showFullDetails, setShowFullDetails] = useState(true);
  const [noteText, setNoteText] = useState('');
  const [showInlineNote, setShowInlineNote] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState(null);
  const [editingNoteBody, setEditingNoteBody] = useState('');
  const [editingAttId, setEditingAttId] = useState(null);
  const [editingAttForm, setEditingAttForm] = useState({ fileName: '', revision: '', file: null });

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['crm-record-detail', cfg.apiType, id],
    queryFn: async () => (await api.get(`/crm/records/${cfg.apiType}/${id}/detail`)).data,
    enabled: Boolean(id),
  });

  const rec = data?.record || null;
  const notes = data?.notes || [];
  const attachments = data?.attachments || [];
  const openActivities = data?.openActivities || [];
  const closedActivities = data?.closedActivities || [];
  const relatedContacts = data?.relatedContacts || [];
  const relatedDeals = data?.relatedDeals || [];
  const childCampaigns = data?.childCampaigns || [];
  const campaignMetrics = data?.campaignMetrics || null;
  const rawTimeline = useMemo(() => data?.timeline || [], [data]);

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['crm-record-detail'] });
    qc.invalidateQueries({ queryKey: ['crm-meta'] });
    qc.invalidateQueries({ queryKey: ['crm-leads'] });
    qc.invalidateQueries({ queryKey: ['crm-contacts'] });
    qc.invalidateQueries({ queryKey: ['crm-accounts'] });
    qc.invalidateQueries({ queryKey: ['crm-opportunities'] });
    qc.invalidateQueries({ queryKey: ['crm-campaigns'] });
    qc.invalidateQueries({ queryKey: ['crm-participants-source'] });
    qc.invalidateQueries({ queryKey: ['crm-related-lookup'] });
    qc.invalidateQueries({ queryKey: ['crm-meetings'] });
    qc.invalidateQueries({ queryKey: ['crm-calls'] });
    qc.invalidateQueries({ queryKey: ['crm-tasks'] });
    qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
  };

  const changeStatusMutation = useMutation({
    mutationFn: async (patch) => (await api.put(cfg.updateEndpoint(id), patch)).data,
    onSuccess: () => {
      invalidateAll();
      Swal.fire({
        icon: 'success',
        title: `${entityType === 'deal' ? 'Stage' : 'Status'} updated`,
        timer: 1100,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Update Failed', text: err.response?.data?.message || err.message }),
  });

  const addNoteMutation = useMutation({
    mutationFn: async (body) => (await api.post(`/crm/records/${cfg.apiType}/${id}/notes`, { body })).data,
    onSuccess: () => {
      setNoteText('');
      setShowInlineNote(false);
      invalidateAll();
      Swal.fire({ icon: 'success', title: 'Note added', timer: 1100, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message }),
  });

  const uploadMutation = useMutation({
    mutationFn: async (file) => {
      const fd = new FormData();
      fd.append('module', cfg.apiType);
      fd.append('file', file);
      return (await api.post(`/crm/records/${cfg.apiType}/${id}/attachments`, fd)).data;
    },
    onSuccess: () => {
      invalidateAll();
      Swal.fire({ icon: 'success', title: 'Attachment uploaded', timer: 1100, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Upload Failed', text: err.response?.data?.message || err.message }),
  });

  const updateNoteMutation = useMutation({
    mutationFn: async ({ noteId, body }) => (await api.put(`/crm/records/${cfg.apiType}/${id}/notes/${noteId}`, { body })).data,
    onSuccess: () => {
      setEditingNoteId(null);
      setEditingNoteBody('');
      invalidateAll();
      Swal.fire({ icon: 'success', title: 'Note updated', timer: 1100, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Update Failed', text: err.response?.data?.message || err.message }),
  });

  const deleteNoteMutation = useMutation({
    mutationFn: async (noteId) => (await api.delete(`/crm/records/${cfg.apiType}/${id}/notes/${noteId}`)).data,
    onSuccess: () => {
      if (editingNoteId) setEditingNoteId(null);
      invalidateAll();
      Swal.fire({ icon: 'success', title: 'Note deleted', timer: 1100, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Delete Failed', text: err.response?.data?.message || err.message }),
  });

  const updateAttMutation = useMutation({
    mutationFn: async ({ attachmentId, form }) => {
      const fd = new FormData();
      fd.append('module', cfg.apiType);
      fd.append('fileName', form.fileName.trim());
      fd.append('revision', form.revision.trim());
      if (form.file) fd.append('file', form.file);
      return (await api.put(`/crm/records/${cfg.apiType}/${id}/attachments/${attachmentId}`, fd)).data;
    },
    onSuccess: (res) => {
      setEditingAttId(null);
      setEditingAttForm({ fileName: '', revision: '', file: null });
      invalidateAll();
      const freed = res?.freedBytes ? ` · old file freed (${formatBytesCompact(res.freedBytes)})` : '';
      Swal.fire({ icon: 'success', title: `Attachment updated${freed}`, timer: 1700, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Update Failed', text: err.response?.data?.message || err.message }),
  });

  const deleteAttMutation = useMutation({
    mutationFn: async (attachmentId) => (await api.delete(`/crm/records/${cfg.apiType}/${id}/attachments/${attachmentId}`)).data,
    onSuccess: (res) => {
      if (editingAttId) setEditingAttId(null);
      invalidateAll();
      const msg = res?.storageDeleted && res?.freedBytes
        ? `Freed ${formatBytesCompact(res.freedBytes)} from storage`
        : 'Attachment deleted permanently';
      Swal.fire({ icon: 'success', title: msg, timer: 1700, toast: true, position: 'top-end', showConfirmButton: false });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Delete Failed', text: err.response?.data?.message || err.message }),
  });

  const confirmDeleteNote = async (n) => {
    const ok = await Swal.fire({
      icon: 'warning',
      title: 'Delete this note?',
      text: String(n.body || '').slice(0, 100),
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Delete',
    });
    if (ok.isConfirmed) deleteNoteMutation.mutate(n.id);
  };

  const confirmDeleteAtt = async (att) => {
    const sizeText = formatBytesCompact(att.size_bytes);
    const ok = await Swal.fire({
      icon: 'warning',
      title: 'Delete attachment permanently?',
      text: `This removes "${att.file_name}"${sizeText ? ` (${sizeText})` : ''} from both this record and server storage space.`,
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Delete Permanently',
    });
    if (ok.isConfirmed) deleteAttMutation.mutate(att.id);
  };

  const groupedTimeline = useMemo(() => {
    const filtered = rawTimeline.filter((item) => {
      if (timelineTab !== 'all' && item.category !== timelineTab) return false;
      if (timelineFilter !== 'all' && item.kind !== timelineFilter) return false;
      return true;
    });
    const map = new Map();
    for (const ev of filtered) {
      const key = fmtDateGroup(ev.createdAt);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(ev);
    }
    return Array.from(map.entries());
  }, [rawTimeline, timelineTab, timelineFilter]);

  const scrollToSection = (sectionId) => {
    setTab('overview');
    setTimeout(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  if (isLoading) {
    return (
      <div className="py-24 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Loading {cfg.label.toLowerCase()} record...
      </div>
    );
  }

  if (isError || !rec) {
    return (
      <div className="py-20 text-center space-y-3">
        <p className="text-sm font-bold text-rose-600">{error?.response?.data?.message || `${cfg.label} not found.`}</p>
        <button type="button" onClick={() => navigate(cfg.backPath)} className="h-9 px-4 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer">
          Back to {cfg.label}s
        </button>
      </div>
    );
  }

  // Derive display header values per entity type
  const recordNo = rec.lead_no || rec.contact_no || rec.account_no || rec.opp_no || rec.campaign_no || '';
  const recordTitle =
    entityType === 'lead'
      ? (rec.contact_person || rec.company_name)
      : entityType === 'contact'
        ? rec.name
        : entityType === 'account'
          ? rec.account_name
          : entityType === 'campaign'
            ? rec.campaign_name
            : rec.title;
  const recordSubtitle =
    entityType === 'lead'
      ? rec.company_name
      : entityType === 'contact'
        ? (rec.account_name || rec.resolved_vendor_name || rec.title || '')
        : entityType === 'account'
          ? (rec.website || rec.industry || rec.account_type || '')
          : entityType === 'campaign'
            ? [rec.campaign_type, rec.parent_campaign_name ? `Parent: ${rec.parent_campaign_name}` : ''].filter(Boolean).join(' · ')
            : `${rec.account_display_name || rec.customer_name || ''} · ${rec.stage || ''}`;
  const avatarUrl = resolveMediaUrl(rec.lead_image || rec.contact_image || rec.account_image);
  const primaryEmail = rec.email || rec.customer_email || '';
  const lastUpdated = rec.updated_at || rec.created_at;

  const isConvertedLead = Boolean(
    entityType === 'lead' && rec.status === 'Converted' && rec.converted_customer_id
  );
  const contactAccountHref = rec.account_id
    ? `/crm/accounts/${rec.account_id}`
    : (rec.customer_id ? `/crm/customers/${rec.customer_id}` : '');
  const dealAccountHref = rec.account_id
    ? `/crm/accounts/${rec.account_id}`
    : (rec.customer_id ? `/crm/customers/${rec.customer_id}` : '');

  const handleDealStageClick = async (stageKey) => {
    const active = String(rec.stage || '').toLowerCase() === stageKey.toLowerCase();
    if (active) return;
    if (CLOSED_LOST_STAGES.includes(stageKey.toLowerCase()) && !rec.lost_reason) {
      const pick = await Swal.fire({
        title: `Mark "${rec.title}" as ${stageKey}`,
        input: 'select',
        inputOptions: Object.fromEntries(DEFAULT_LOST_REASONS.map((r) => [r, r])),
        inputPlaceholder: 'Select lost reason',
        showCancelButton: true,
        confirmButtonColor: '#e11d48',
        confirmButtonText: 'Update Stage',
        inputValidator: (v) => (!v ? 'Please select a lost reason.' : undefined),
      });
      if (!pick.isConfirmed) return;
      changeStatusMutation.mutate({ stage: stageKey, lostReason: pick.value });
      return;
    }
    changeStatusMutation.mutate({ stage: stageKey });
  };

  // Top 5 Summary rows matching screenshots
  const summaryRows =
    entityType === 'lead'
      ? [
          { label: 'Lead Owner', value: rec.owner_name },
          { label: 'Email', value: rec.email, isLink: true, href: rec.email ? `mailto:${rec.email}` : '' },
          { label: 'Phone', value: rec.phone, phone: true },
          { label: 'Mobile', value: rec.mobile, phone: true },
          { label: 'Lead Status', value: rec.status },
        ]
      : entityType === 'contact'
        ? [
            { label: 'Contact Owner', value: rec.owner_name },
            { label: 'Account', value: rec.account_name || rec.resolved_vendor_name, isLink: Boolean(rec.account_name && contactAccountHref), href: rec.account_name ? contactAccountHref : '' },
            { label: 'Email', value: rec.email, isLink: true, href: rec.email ? `mailto:${rec.email}` : '' },
            { label: 'Phone', value: rec.phone || rec.mobile, phone: true },
            { label: 'Department', value: rec.department },
          ]
        : entityType === 'account'
          ? [
              { label: 'Account Owner', value: rec.owner_name },
              { label: 'Industry', value: rec.industry },
              { label: 'Employees', value: rec.employees },
              { label: 'Annual Revenue', value: rec.annual_revenue ? formatINR(rec.annual_revenue) : '' },
              { label: 'Phone', value: rec.phone, phone: true },
            ]
          : entityType === 'campaign'
            ? [
                { label: 'Campaign Owner', value: rec.owner_name },
                { label: 'Type', value: rec.campaign_type },
                { label: 'Status', value: rec.status },
                { label: 'Actual Cost', value: rec.actual_cost ? formatINR(rec.actual_cost) : '₹0' },
              ]
            : [
                { label: 'Deal Owner', value: rec.owner_name },
                { label: 'Account Name', value: rec.account_display_name || rec.customer_name, isLink: Boolean(dealAccountHref), href: dealAccountHref },
                { label: 'Amount', value: formatINR(rec.value) },
                { label: 'Closing Date', value: formatDateShort(rec.expected_close) },
                { label: 'Stage', value: `${rec.stage} (${rec.probability}%)` },
              ];

  const mapsLink = (lat, lng, addr) => {
    if (lat !== null && lat !== undefined && lng !== null && lng !== undefined) {
      return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
    }
    if (addr) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}`;
    return '';
  };

  return (
    <div className="pb-10 pt-2 space-y-3">
      {/* Top Record Header Bar (matches screenshots) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate(cfg.backPath)}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            title={`Back to ${cfg.label}s`}
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className={`h-10 w-10 rounded-xl ${avatarUrl ? 'bg-slate-100 dark:bg-slate-800' : cfg.accent} overflow-hidden flex items-center justify-center text-white shrink-0`}>
            {avatarUrl ? (
              <img src={avatarUrl} alt={recordTitle} className="w-full h-full object-cover" />
            ) : (
              <HeaderIcon className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white truncate">{recordTitle}</h1>
              {recordNo && (
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10.5px] font-bold text-indigo-600 dark:text-indigo-400">
                  {recordNo}
                </span>
              )}
              {(rec.status || rec.stage) && <CrmStatusBadge status={rec.status || rec.stage} />}
              {entityType === 'contact' && rec.is_primary && (
                <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10.5px] font-bold">
                  Primary Contact
                </span>
              )}
            </div>
            {recordSubtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{recordSubtitle}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {primaryEmail && (
            <a
              href={`mailto:${primaryEmail}`}
              className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Send className="h-3.5 w-3.5" /> Send Email
            </a>
          )}
          {entityType === 'lead' && !isConvertedLead && rec.status !== 'Converted' && (
            <button
              type="button"
              data-tour="lead-convert-btn"
              onClick={() => navigate(`/crm/leads?convert=${id}`)}
              className="h-8 px-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-xs font-bold cursor-pointer"
            >
              Convert
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate(`${cfg.editBase}/${id}/edit`)}
            className="h-8 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Edit3 className="h-3.5 w-3.5" /> Edit
          </button>
        </div>
      </div>

      {/* Main Split: Left Related List Sidebar + Right Overview/Timeline Canvas */}
      <div className="flex flex-col lg:flex-row gap-3 items-start">
        {showRelated && (
          <aside className="w-full lg:w-56 shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 lg:p-3 text-xs shadow-sm lg:sticky lg:top-3">
            <p className="hidden lg:block px-2 py-1 text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400">Related List</p>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0 lg:flex-col lg:items-stretch lg:gap-1 lg:overflow-visible">
            {[
              { id: 'sec-notes', label: 'Notes', count: notes.length, icon: MessageSquarePlus },
              { id: 'sec-attachments', label: 'Attachments', count: attachments.length, icon: Paperclip },
              ...(entityType === 'campaign'
                ? [{ id: 'sec-child-campaigns', label: 'Child Campaigns', count: childCampaigns.length, icon: Megaphone }]
                : []),
              ...(entityType === 'account' || entityType === 'contact' || entityType === 'campaign' || relatedDeals.length > 0
                ? [{ id: 'sec-related-deals', label: 'Deals', count: relatedDeals.length, icon: Briefcase }]
                : []),
              ...(entityType === 'account' || relatedContacts.length > 0
                ? [{ id: 'sec-related-contacts', label: 'Contacts', count: relatedContacts.length, icon: Users }]
                : []),
              { id: 'sec-activities', label: 'Open Activities', count: openActivities.length, icon: Activity },
              { id: 'sec-activities', label: 'Closed Activities', count: closedActivities.length, icon: Clock },
              { id: 'sec-details', label: entityType === 'campaign' ? 'Details' : 'Details & Map', count: null, icon: entityType === 'campaign' ? FileText : MapPin },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={`${item.id}-${item.label}`}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className="shrink-0 lg:w-full px-2.5 py-1.5 rounded-lg bg-slate-50 lg:bg-transparent dark:bg-slate-800/50 lg:dark:bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200 font-medium cursor-pointer whitespace-nowrap"
                >
                  <span className="inline-flex items-center gap-1.5 lg:gap-2 truncate">
                    <Icon className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.count !== null && item.count > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-[10px] font-bold tabular-nums">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setTab('timeline')}
              className="shrink-0 lg:w-full lg:mt-2 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 flex items-center justify-between gap-2 font-bold cursor-pointer whitespace-nowrap"
            >
              <span className="inline-flex items-center gap-1.5 lg:gap-2">
                <History className="h-3.5 w-3.5" /> Timeline
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold tabular-nums">
                {rawTimeline.length}
              </span>
            </button>
            </div>
          </aside>
        )}

        {/* Right Content Area */}
        <div className="flex-1 min-w-0 w-full space-y-3">
          {/* Overview / Timeline Pill Bar */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-sm">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRelated((p) => !p)}
                title="Toggle Related List"
                className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <PanelLeft className="h-4 w-4" />
              </button>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setTab('overview')}
                  className={`px-4 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                    tab === 'overview'
                      ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 border border-blue-400 dark:border-blue-500 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Overview
                </button>
                <button
                  type="button"
                  onClick={() => setTab('timeline')}
                  className={`px-4 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                    tab === 'timeline'
                      ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 border border-blue-400 dark:border-blue-500 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>Timeline</span>
                  <span className="px-1.5 py-0 rounded-full bg-slate-200 dark:bg-slate-700 text-[10px] tabular-nums">
                    {rawTimeline.length}
                  </span>
                </button>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <Clock className="h-3.5 w-3.5" />
              Last Update : <strong className="text-slate-700 dark:text-slate-200">{fmtDateTime(lastUpdated)}</strong>
            </span>
          </div>

          {tab === 'overview' ? (
            <div className="space-y-3">
              {/* Interactive Status / Stage Chevron Bar (Leads & Deals) */}
              {entityType === 'lead' && isConvertedLead && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/90 dark:bg-amber-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                    <Lock className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <div>
                      <p className="font-bold">Converted Lead · Read-Only History</p>
                      <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                        Edit the linked Account, Contact, or Deal below to keep all CRM views in sync.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {rec.converted_account_id && (
                      <Link to={`/crm/accounts/${rec.converted_account_id}`} className="h-7 px-2.5 rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 inline-flex items-center gap-1">
                        Account{rec.converted_account_no ? ` · ${rec.converted_account_no}` : ''} <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                    {rec.converted_customer_id && (
                      <Link to={`/crm/customers/${rec.converted_customer_id}`} className="h-7 px-2.5 rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 inline-flex items-center gap-1">
                        Customer 360° <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                    {rec.converted_contact_id && (
                      <Link to={`/crm/contacts/${rec.converted_contact_id}`} className="h-7 px-2.5 rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 inline-flex items-center gap-1">
                        Contact <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                    {rec.converted_opportunity_id && (
                      <Link to={`/crm/deals/${rec.converted_opportunity_id}`} className="h-7 px-2.5 rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 inline-flex items-center gap-1">
                        Deal <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                  </div>
                </div>
              )}

              {entityType === 'lead' && !isConvertedLead && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 overflow-x-auto shadow-sm">
                  <div className="flex items-center gap-1 min-w-max">
                    {LEAD_STATUS_BAR.map((st) => {
                      const active = String(rec.status || '').toLowerCase() === st.toLowerCase();
                      return (
                        <button
                          key={st}
                          type="button"
                          disabled={changeStatusMutation.isPending}
                          onClick={() => !active && changeStatusMutation.mutate({ status: st })}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                            active
                              ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/20'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-slate-700'
                          }`}
                        >
                          {st}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {entityType === 'deal' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 overflow-x-auto shadow-sm">
                  <div className="flex items-center gap-1 min-w-max">
                    {DEAL_STAGES.map((st) => {
                      const active = String(rec.stage || '').toLowerCase() === st.key.toLowerCase();
                      return (
                        <button
                          key={st.key}
                          type="button"
                          disabled={changeStatusMutation.isPending}
                          onClick={() => handleDealStageClick(st.key)}
                          style={active ? { background: st.color } : undefined}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                            active
                              ? 'text-white shadow-sm'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {st.label} ({st.probability}%)
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {entityType === 'campaign' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 overflow-x-auto shadow-sm">
                  <div className="flex items-center gap-1 min-w-max">
                    {CAMPAIGN_STATUS_BAR.map((st) => {
                      const active = String(rec.status || '').toLowerCase() === st.toLowerCase();
                      return (
                        <button
                          key={st}
                          type="button"
                          disabled={changeStatusMutation.isPending}
                          onClick={() => !active && changeStatusMutation.mutate({ status: st })}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                            active
                              ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/20'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-slate-700'
                          }`}
                        >
                          {st}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Summary Card */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 shadow-sm">
                <div className="max-w-xl">
                  {summaryRows.map((row) => (
                    <DetailRow key={row.label} {...row} />
                  ))}
                </div>
              </div>

              {/* Campaign KPI Metrics Strip (matches Screenshot 3) */}
              {entityType === 'campaign' && campaignMetrics && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm flex flex-wrap items-stretch gap-3">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-3 flex items-center gap-5 bg-slate-50/70 dark:bg-slate-950/60">
                    <div className="text-center">
                      <p className="text-[10.5px] font-semibold text-slate-500">Total Count</p>
                      <p className="text-xl font-black text-slate-900 dark:text-white tabular-nums">{campaignMetrics.totalCount}</p>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                      <p><span className="inline-block h-2 w-2 rounded-full bg-indigo-500 mr-1.5" />{campaignMetrics.leadsCount} Leads</p>
                      <p><span className="inline-block h-2 w-2 rounded-full bg-teal-500 mr-1.5" />{campaignMetrics.contactsCount} Contacts</p>
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 px-5 py-3 flex flex-wrap items-center gap-6 bg-slate-50/70 dark:bg-slate-950/60">
                    <div>
                      <p className="text-[10.5px] font-semibold text-slate-500">Actual Cost</p>
                      <p className="text-base font-black text-slate-900 dark:text-white tabular-nums">{formatINR(campaignMetrics.actualCost)}</p>
                    </div>
                    <div>
                      <p className="text-[10.5px] font-semibold text-slate-500">Revenue</p>
                      <p className="text-base font-black text-emerald-600 dark:text-emerald-400 tabular-nums">{formatINR(campaignMetrics.wonRevenue)}</p>
                      <p className="text-[10px] text-slate-400">From {campaignMetrics.closedDealCount} Closed Deal(s)</p>
                    </div>
                    <div>
                      <p className="text-[10.5px] font-semibold text-slate-500">In Pipeline</p>
                      <p className="text-base font-black text-blue-600 dark:text-blue-400 tabular-nums">{formatINR(campaignMetrics.pipelineValue)}</p>
                      <p className="text-[10px] text-slate-400">From {campaignMetrics.openDealCount} Open Deal(s)</p>
                    </div>
                  </div>
                </div>
              )}

              {/* Next Action + Related Contacts / Deals Split Card (matches Screenshot 3) */}
              <div id="sec-activities" className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-extrabold text-slate-800 dark:text-slate-100">Next Action (Open Activities)</h3>
                    <span className="text-[11px] font-semibold text-slate-400">{openActivities.length} open · {closedActivities.length} closed</span>
                  </div>
                  {openActivities.length === 0 ? (
                    <p className="text-xs text-slate-400 py-3">No open activities linked yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {openActivities.slice(0, 6).map((a) => (
                        <Link
                          key={`${a.kind}-${a.id}`}
                          to={a.path}
                          className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs"
                        >
                          <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[10px] font-bold shrink-0">
                            {formatDateShort(a.date)}
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-100 truncate flex-1">{a.subject}</span>
                          <span className="text-[10.5px] text-slate-400 shrink-0">{a.kind}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>

                <div id="sec-related" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                      {entityType === 'account' || (entityType === 'lead' && relatedContacts.length > 0)
                        ? 'Related Contacts & Deals'
                        : 'Related Deals'}
                    </h3>
                    {entityType === 'account' && (
                      <div className="flex items-center gap-1.5">
                        <Link
                          data-tour="account-add-contact"
                          to={`/crm/contacts/create?${new URLSearchParams({
                            accountId: id,
                            ...(rec.customer_id ? { customerId: rec.customer_id } : {}),
                            ...(rec.account_name ? { accountName: rec.account_name } : {}),
                          }).toString()}`}
                          className="h-6 px-2 rounded-md border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 text-[10.5px] font-bold inline-flex items-center gap-1 hover:bg-teal-100"
                        >
                          <Plus className="h-3 w-3" /> Contact
                        </Link>
                        <Link
                          data-tour="account-add-deal"
                          to={`/crm/deals/create?${new URLSearchParams({
                            accountId: id,
                            ...(rec.customer_id ? { customerId: rec.customer_id } : {}),
                            ...(rec.account_name ? { accountName: rec.account_name } : {}),
                          }).toString()}`}
                          className="h-6 px-2 rounded-md border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 text-[10.5px] font-bold inline-flex items-center gap-1 hover:bg-violet-100"
                        >
                          <Plus className="h-3 w-3" /> Deal
                        </Link>
                      </div>
                    )}
                    {entityType === 'contact' && (
                      <Link
                        to={`/crm/deals/create?${new URLSearchParams({
                          contactId: id,
                          ...(rec.name ? { contactName: rec.name } : {}),
                          ...(rec.account_id ? { accountId: rec.account_id } : {}),
                          ...(rec.customer_id ? { customerId: rec.customer_id } : {}),
                          ...(rec.account_name ? { accountName: rec.account_name } : {}),
                        }).toString()}`}
                        className="h-6 px-2 rounded-md border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 text-[10.5px] font-bold inline-flex items-center gap-1 hover:bg-violet-100"
                      >
                        <Plus className="h-3 w-3" /> New Deal
                      </Link>
                    )}
                  </div>
                  {relatedContacts.length === 0 && relatedDeals.length === 0 ? (
                    <p className="text-xs text-slate-400 py-3">No related records linked yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {relatedContacts.length > 0 && (
                        <div id="sec-related-contacts" className="space-y-2">
                          {relatedContacts.map((ct) => (
                            <Link
                              key={ct.id}
                              to={`/crm/contacts/${ct.id}`}
                              className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-bold text-blue-600 dark:text-blue-400 truncate inline-flex items-center gap-1.5">
                                  <span className="truncate">{ct.name}</span>
                                  {ct.is_primary && (
                                    <span className="px-1.5 py-0 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[9.5px] font-bold shrink-0">
                                      Primary
                                    </span>
                                  )}
                                </p>
                                <p className="text-[10.5px] text-slate-400 truncate">{ct.email || ct.phone || ct.title || 'Contact'}</p>
                              </div>
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 shrink-0">Contact</span>
                            </Link>
                          ))}
                        </div>
                      )}
                      {relatedDeals.length > 0 && (
                        <div id="sec-related-deals" className="space-y-2">
                          {relatedDeals.map((d) => (
                            <Link
                              key={d.id}
                              to={`/crm/deals/${d.id}`}
                              className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-bold text-blue-600 dark:text-blue-400 truncate">{d.title}</p>
                                <p className="text-[10.5px] text-slate-400">{d.opp_no} · {d.stage}</p>
                              </div>
                              <span className="font-bold text-slate-800 dark:text-slate-100 shrink-0">{formatINR(d.value)}</span>
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Collapsible Full Details Card (matches Hide Details in Screenshots 1 & 3) */}
              <div id="sec-details" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowFullDetails((p) => !p)}
                  className="w-full px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                >
                  <span>{showFullDetails ? 'Hide Details' : 'Show Details'}</span>
                  {showFullDetails ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
                </button>

                {showFullDetails && (
                  <div className="p-5 space-y-5">
                    <div>
                      <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100 mb-3">{cfg.label} Information</h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
                        {entityType === 'lead' && (
                          <>
                            <DetailRow label="Lead Owner" value={rec.owner_name} />
                            <DetailRow label="Company" value={rec.company_name} />
                            <DetailRow label="Title" value={rec.title} />
                            <DetailRow label="Lead Name" value={rec.contact_person} />
                            <DetailRow label="Phone" value={rec.phone} phone />
                            <DetailRow label="Email" value={rec.email} isLink href={rec.email ? `mailto:${rec.email}` : ''} />
                            <DetailRow label="Mobile" value={rec.mobile} phone />
                            <DetailRow label="Website" value={rec.website} isLink href={rec.website?.startsWith('http') ? rec.website : (rec.website ? `https://${rec.website}` : '')} />
                            <DetailRow label="Lead Source" value={rec.source} />
                            <DetailRow label="Lead Status" value={rec.status} />
                            <DetailRow label="Industry" value={rec.industry} />
                            <DetailRow label="No. of Employees" value={rec.no_of_employees} />
                            <DetailRow label="Annual Revenue" value={rec.annual_revenue ? formatINR(rec.annual_revenue) : ''} />
                            <DetailRow label="Rating" value={rec.rating} />
                            <DetailRow label="Created By" value={rec.created_by_name} />
                            <DetailRow label="Modified By" value={rec.updated_by_name} />
                          </>
                        )}
                        {entityType === 'contact' && (
                          <>
                            <DetailRow label="Contact Owner" value={rec.owner_name} />
                            <DetailRow label="Account Name" value={rec.account_name || rec.resolved_vendor_name} isLink={Boolean(rec.account_name && contactAccountHref)} href={rec.account_name ? contactAccountHref : ''} />
                            <DetailRow label="Title" value={rec.title} />
                            <DetailRow label="Department" value={rec.department} />
                            <DetailRow label="Email" value={rec.email} isLink href={rec.email ? `mailto:${rec.email}` : ''} />
                            <DetailRow label="Secondary Email" value={rec.secondary_email} />
                            <DetailRow label="Phone" value={rec.phone} phone />
                            <DetailRow label="Mobile" value={rec.mobile} phone />
                            <DetailRow label="Lead Source" value={rec.lead_source} />
                            <DetailRow label="Date of Birth" value={rec.dob ? formatDateShort(rec.dob) : ''} />
                            {rec.reporting_to && (
                              <DetailRow label="Reporting To" value={rec.reporting_to_name} isLink href={`/crm/contacts/${rec.reporting_to}`} />
                            )}
                            {rec.lead_id && (
                              <DetailRow label="Converted From" value={rec.lead_no || 'Lead'} isLink href={`/crm/leads/${rec.lead_id}`} />
                            )}
                            <DetailRow label="Created By" value={rec.created_by_name} />
                            <DetailRow label="Modified By" value={rec.updated_by_name} />
                          </>
                        )}
                        {entityType === 'account' && (
                          <>
                            <DetailRow label="Account Owner" value={rec.owner_name} />
                            <DetailRow label="Rating" value={rec.rating} />
                            <DetailRow label="Account Name" value={rec.account_name} />
                            <DetailRow label="Phone" value={rec.phone} phone />
                            <DetailRow label="Account Site" value={rec.account_site} />
                            <DetailRow label="Fax" value={rec.fax} />
                            <DetailRow label="Parent Account" value={rec.parent_account_name} isLink={Boolean(rec.parent_account_id)} href={rec.parent_account_id ? `/crm/accounts/${rec.parent_account_id}` : ''} />
                            {rec.customer_id && (
                              <DetailRow label="ERP Customer" value={rec.erp_customer_name || 'Open Customer 360°'} isLink href={`/crm/customers/${rec.customer_id}`} />
                            )}
                            <DetailRow label="Website" value={rec.website} isLink href={rec.website?.startsWith('http') ? rec.website : (rec.website ? `https://${rec.website}` : '')} />
                            <DetailRow label="Account Number" value={rec.account_number || rec.account_no} />
                            <DetailRow label="Ownership" value={rec.ownership} />
                            <DetailRow label="Account Type" value={rec.account_type} />
                            <DetailRow label="Employees" value={rec.employees} />
                            <DetailRow label="Industry" value={rec.industry} />
                            <DetailRow label="Annual Revenue" value={rec.annual_revenue ? formatINR(rec.annual_revenue) : ''} />
                            <DetailRow label="Created By" value={rec.created_by_name} />
                            <DetailRow label="Modified By" value={rec.updated_by_name} />
                          </>
                        )}
                        {entityType === 'deal' && (
                          <>
                            <DetailRow label="Deal Owner" value={rec.owner_name} />
                            <DetailRow label="Amount" value={formatINR(rec.value)} />
                            <DetailRow label="Deal Name" value={rec.title} />
                            <DetailRow label="Closing Date" value={formatDateShort(rec.expected_close)} />
                            <DetailRow label="Account Name" value={rec.account_display_name || rec.customer_name} isLink={Boolean(dealAccountHref)} href={dealAccountHref} />
                            <DetailRow label="Stage" value={rec.stage} />
                            {rec.lost_reason && <DetailRow label="Lost Reason" value={rec.lost_reason} />}
                            <DetailRow label="Type" value={rec.deal_type} />
                            <DetailRow label="Probability (%)" value={`${rec.probability}%`} />
                            <DetailRow label="Next Step" value={rec.next_step} />
                            <DetailRow label="Expected Revenue" value={formatINR(rec.weighted_value)} />
                            <DetailRow label="Lead Source" value={rec.lead_source} />
                            <DetailRow label="Campaign Source" value={rec.campaign_source} />
                            <DetailRow label="Contact Name" value={rec.contact_display_name || rec.contact_name} isLink={Boolean(rec.contact_id)} href={rec.contact_id ? `/crm/contacts/${rec.contact_id}` : ''} />
                            {rec.lead_id && (
                              <DetailRow label="Converted From" value={rec.lead_no || 'Lead'} isLink href={`/crm/leads/${rec.lead_id}`} />
                            )}
                            <DetailRow label="Created By" value={rec.created_by_name} />
                          </>
                        )}
                        {entityType === 'campaign' && (
                          <>
                            <DetailRow label="Campaign Owner" value={rec.owner_name} />
                            <DetailRow label="Type" value={rec.campaign_type} />
                            <DetailRow label="Campaign Name" value={rec.campaign_name} />
                            <DetailRow label="Status" value={rec.status} />
                            <DetailRow label="Start Date" value={rec.start_date ? formatDateShort(rec.start_date) : ''} />
                            <DetailRow label="End Date" value={rec.end_date ? formatDateShort(rec.end_date) : ''} />
                            <DetailRow label="Expected Revenue" value={rec.expected_revenue ? formatINR(rec.expected_revenue) : ''} />
                            <DetailRow label="Budgeted Cost" value={rec.budgeted_cost ? formatINR(rec.budgeted_cost) : ''} />
                            <DetailRow label="Actual Cost" value={rec.actual_cost ? formatINR(rec.actual_cost) : ''} />
                            <DetailRow label="Expected Response" value={rec.expected_response} />
                            <DetailRow label="Numbers Sent" value={rec.numbers_sent ?? ''} />
                            <DetailRow label="Parent Campaign" value={rec.parent_campaign_name} isLink={Boolean(rec.parent_campaign_id)} href={rec.parent_campaign_id ? `/crm/activities/${rec.parent_campaign_id}` : ''} />
                            <DetailRow label="Created By" value={rec.created_by_name} />
                            <DetailRow label="Modified By" value={rec.updated_by_name} />
                          </>
                        )}
                      </div>
                    </div>

                    {/* Address & Map Links */}
                    {entityType !== 'campaign' && (
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-4">
                      <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100 mb-3">Address Information</h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
                        {(entityType === 'lead' || entityType === 'deal') && (
                          <DetailRow
                            label={entityType === 'deal' ? 'Deal Location' : 'Address'}
                            value={rec.address_line || [rec.flat_no, rec.street, rec.city, rec.state, rec.zip_code].filter(Boolean).join(', ')}
                            isLink={Boolean(mapsLink(rec.latitude, rec.longitude, rec.address_line || rec.city))}
                            href={mapsLink(rec.latitude, rec.longitude, rec.address_line || rec.city)}
                          />
                        )}
                        {entityType === 'contact' && (
                          <>
                            <DetailRow
                              label="Mailing Address"
                              value={rec.mailing_address || [rec.mailing_city, rec.mailing_state, rec.mailing_zip].filter(Boolean).join(', ')}
                              isLink={Boolean(mapsLink(rec.mailing_lat, rec.mailing_lng, rec.mailing_address || rec.mailing_city))}
                              href={mapsLink(rec.mailing_lat, rec.mailing_lng, rec.mailing_address || rec.mailing_city)}
                            />
                            <DetailRow
                              label="Other Address"
                              value={rec.other_address || [rec.other_city, rec.other_state, rec.other_zip].filter(Boolean).join(', ')}
                              isLink={Boolean(mapsLink(rec.other_lat, rec.other_lng, rec.other_address || rec.other_city))}
                              href={mapsLink(rec.other_lat, rec.other_lng, rec.other_address || rec.other_city)}
                            />
                          </>
                        )}
                        {entityType === 'account' && (
                          <>
                            <DetailRow
                              label="Billing Address"
                              value={rec.billing_address || [rec.billing_city, rec.billing_state, rec.billing_zip].filter(Boolean).join(', ')}
                              isLink={Boolean(mapsLink(rec.billing_lat, rec.billing_lng, rec.billing_address || rec.billing_city))}
                              href={mapsLink(rec.billing_lat, rec.billing_lng, rec.billing_address || rec.billing_city)}
                            />
                            <DetailRow
                              label="Shipping Address"
                              value={rec.shipping_address || [rec.shipping_city, rec.shipping_state, rec.shipping_zip].filter(Boolean).join(', ')}
                              isLink={Boolean(mapsLink(rec.shipping_lat, rec.shipping_lng, rec.shipping_address || rec.shipping_city))}
                              href={mapsLink(rec.shipping_lat, rec.shipping_lng, rec.shipping_address || rec.shipping_city)}
                            />
                          </>
                        )}
                      </div>
                    </div>
                    )}

                    {/* Description & Notes */}
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-4">
                      <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100 mb-2">Description Information</h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                        {rec.description || rec.notes || '—'}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Child Campaigns Card (for Campaign detail view) */}
              {entityType === 'campaign' && (
                <div id="sec-child-campaigns" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-extrabold text-slate-800 dark:text-slate-100">Child Campaigns ({childCampaigns.length})</h3>
                    <Link
                      to={`/crm/activities/create?parentId=${id}`}
                      className="h-7 px-3 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Plus className="h-3 w-3" /> New Child Campaign
                    </Link>
                  </div>
                  {childCampaigns.length === 0 ? (
                    <p className="text-xs text-slate-400">No child campaigns linked yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {childCampaigns.map((ch) => (
                        <Link
                          key={ch.id}
                          to={`/crm/activities/${ch.id}`}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-blue-600 dark:text-blue-400 truncate">{ch.campaign_name}</p>
                            <p className="text-[10.5px] text-slate-400">{ch.campaign_no} · {ch.campaign_type || '—'}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {ch.status && <CrmStatusBadge status={ch.status} />}
                            <span className="font-semibold tabular-nums">{formatINR(ch.actual_cost)}</span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Notes Card */}
              <div id="sec-notes" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
                <h3 className="text-xs font-extrabold text-slate-800 dark:text-slate-100">Notes ({notes.length})</h3>
                <div className="flex gap-2">
                  <input
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && noteText.trim() && addNoteMutation.mutate(noteText)}
                    placeholder="Add a note (also logged in Timeline)..."
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={!noteText.trim() || addNoteMutation.isPending}
                    onClick={() => addNoteMutation.mutate(noteText)}
                    className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Add Note
                  </button>
                </div>
                {notes.length === 0 ? (
                  <p className="text-xs text-slate-400">No notes yet.</p>
                ) : (
                  <div className="space-y-2">
                    {notes.map((n) => {
                      const isEditing = editingNoteId === n.id;
                      return (
                        <div key={n.id} className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 text-xs space-y-1">
                          {isEditing ? (
                            <div className="space-y-2">
                              <input
                                value={editingNoteBody}
                                onChange={(e) => setEditingNoteBody(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && editingNoteBody.trim()) {
                                    updateNoteMutation.mutate({ noteId: n.id, body: editingNoteBody });
                                  } else if (e.key === 'Escape') {
                                    setEditingNoteId(null);
                                  }
                                }}
                                autoFocus
                                className="w-full h-8 px-2.5 rounded-lg border border-blue-400 bg-white dark:bg-slate-900 text-xs focus:outline-none"
                              />
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingNoteId(null)}
                                  className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={!editingNoteBody.trim() || updateNoteMutation.isPending}
                                  onClick={() => updateNoteMutation.mutate({ noteId: n.id, body: editingNoteBody })}
                                  className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                                >
                                  <Check className="h-3 w-3" /> Save
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1 space-y-1">
                                <p className="text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">{n.body}</p>
                                <p className="text-[10.5px] text-slate-400">by {n.created_by_name || 'User'} · {fmtDateTime(n.created_at)}</p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => { setEditingNoteId(n.id); setEditingNoteBody(n.body || ''); }}
                                  title="Edit note"
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={deleteNoteMutation.isPending}
                                  onClick={() => confirmDeleteNote(n)}
                                  title="Delete note"
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Attachments Card */}
              <div id="sec-attachments" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-extrabold text-slate-800 dark:text-slate-100">Attachments ({attachments.length})</h3>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploadMutation.isPending}
                    className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" /> Attach File
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) uploadMutation.mutate(f);
                    }}
                  />
                </div>
                {attachments.length === 0 ? (
                  <p className="text-xs text-slate-400">No attachments yet.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {attachments.map((att) => {
                      const isEditing = editingAttId === att.id;
                      const sizeText = formatBytesCompact(att.size_bytes);
                      return (
                        <div key={att.id} className={`p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs ${isEditing ? 'sm:col-span-2 bg-slate-50/70 dark:bg-slate-950/60' : 'hover:border-blue-400'}`}>
                          {isEditing ? (
                            <div className="space-y-2">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <input
                                  type="text"
                                  value={editingAttForm.fileName}
                                  onChange={(e) => setEditingAttForm((p) => ({ ...p, fileName: e.target.value }))}
                                  placeholder="File name"
                                  className="sm:col-span-2 h-8 px-2.5 rounded-lg border border-blue-400 bg-white dark:bg-slate-900 text-xs focus:outline-none"
                                />
                                <input
                                  type="text"
                                  value={editingAttForm.revision}
                                  onChange={(e) => setEditingAttForm((p) => ({ ...p, revision: e.target.value }))}
                                  placeholder="Rev (optional)"
                                  className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus:outline-none"
                                />
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold cursor-pointer hover:bg-indigo-100 max-w-full">
                                  <Upload className="h-3 w-3 shrink-0" />
                                  <span className="truncate">
                                    {editingAttForm.file ? editingAttForm.file.name : 'Replace file (deletes old from storage)'}
                                  </span>
                                  <input
                                    type="file"
                                    className="hidden"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      if (f) setEditingAttForm((p) => ({ ...p, file: f, fileName: f.name }));
                                      e.target.value = '';
                                    }}
                                  />
                                </label>
                                <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                                  <button
                                    type="button"
                                    onClick={() => { setEditingAttId(null); setEditingAttForm({ fileName: '', revision: '', file: null }); }}
                                    className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!editingAttForm.fileName.trim() || updateAttMutation.isPending}
                                    onClick={() => updateAttMutation.mutate({ attachmentId: att.id, form: editingAttForm })}
                                    className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                                  >
                                    <Check className="h-3 w-3" /> {updateAttMutation.isPending ? 'Saving...' : 'Save'}
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <FileText className="h-4 w-4 text-blue-600 shrink-0" />
                              <a
                                href={resolveMediaUrl(att.file_url)}
                                target="_blank"
                                rel="noreferrer"
                                className="min-w-0 flex-1"
                              >
                                <p className="font-semibold text-blue-600 dark:text-blue-400 hover:underline truncate">
                                  {att.file_name} {att.revision ? <span className="text-indigo-500">(Rev {att.revision})</span> : null}
                                </p>
                                <p className="text-[10px] text-slate-400 truncate">
                                  by {att.created_by_name || 'User'} · {fmtDateTime(att.created_at)}
                                  {sizeText ? ` · ${sizeText}` : ''}
                                </p>
                              </a>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <a
                                  href={resolveMediaUrl(att.file_url)}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="Open file"
                                  className="p-1 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-slate-800"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingAttId(att.id);
                                    setEditingAttForm({ fileName: att.file_name || '', revision: att.revision || '', file: null });
                                  }}
                                  title="Edit or replace file"
                                  className="p-1 rounded-md text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={deleteAttMutation.isPending}
                                  onClick={() => confirmDeleteAtt(att)}
                                  title="Delete permanently from storage"
                                  className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* TIMELINE TAB (matches Screenshot 2!) */
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
              {/* Sub-tabs: History | Interactions | All */}
              <div className="px-5 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-4 text-xs font-bold">
                  {[
                    { key: 'all', label: 'All Activity' },
                    { key: 'history', label: 'History' },
                    { key: 'interaction', label: 'Interactions' },
                  ].map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setTimelineTab(st.key)}
                      className={`pb-2.5 border-b-2 transition-colors cursor-pointer ${
                        timelineTab === st.key
                          ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                          : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 pb-2">
                  <SearchableSelect
                    value={timelineFilter}
                    onChange={(e) => setTimelineFilter(e.target.value)}
                    className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                  >
                    <option value="all">All Event Types</option>
                    <option value="status">Status / Stage Changes</option>
                    <option value="field_update">Field Updates</option>
                    <option value="note">Notes</option>
                    <option value="attachment">Attachments</option>
                    <option value="activity">Tasks / Meetings / Calls</option>
                    <option value="created">Created</option>
                  </SearchableSelect>
                  <button
                    type="button"
                    onClick={() => setShowInlineNote((p) => !p)}
                    className="h-8 px-3 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Note
                  </button>
                </div>
              </div>

              {showInlineNote && (
                <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex gap-2">
                  <input
                    autoFocus
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && noteText.trim() && addNoteMutation.mutate(noteText)}
                    placeholder="Write a timeline note..."
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                  <button
                    type="button"
                    disabled={!noteText.trim() || addNoteMutation.isPending}
                    onClick={() => addNoteMutation.mutate(noteText)}
                    className="h-9 px-4 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Save
                  </button>
                </div>
              )}

              <div className="p-5">
                <h3 className="text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-4">Timeline History</h3>
                {groupedTimeline.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">No timeline events match the current filter.</p>
                ) : (
                  <div className="space-y-6">
                    {groupedTimeline.map(([dateLabel, events]) => (
                      <div key={dateLabel} className="space-y-3">
                        <span className="inline-block px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                          {dateLabel}
                        </span>
                        <div className="relative space-y-4">
                          {/* Vertical timeline spine */}
                          <div className="hidden sm:block absolute left-[110px] top-3 bottom-3 w-px bg-slate-200 dark:bg-slate-800" />
                          {events.map((ev) => {
                            const meta = getTimelineNodeMeta(ev.kind);
                            const EvIcon = meta.Icon;
                            return (
                              <div key={ev.id} className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-4 relative">
                                <span className="sm:w-20 sm:text-right text-[11px] text-slate-400 tabular-nums shrink-0 sm:pt-1.5">
                                  {fmtTime(ev.createdAt)}
                                </span>
                                <span className={`h-7 w-7 rounded-full ${meta.bg} ${meta.color} border-2 border-white dark:border-slate-900 flex items-center justify-center shrink-0 z-10`}>
                                  <EvIcon className="h-3.5 w-3.5" />
                                </span>
                                <div className="flex-1 min-w-0 pt-0.5 text-xs space-y-0.5">
                                  <p className="text-slate-800 dark:text-slate-100 font-semibold leading-snug">
                                    {ev.summary}
                                  </p>
                                  <p className="text-[11px] text-slate-400">
                                    by <span className="font-medium text-slate-500 dark:text-slate-300">{ev.userName}</span> · {dateLabel}
                                  </p>
                                  {ev.path && (
                                    <Link to={ev.path} className="inline-block text-[11px] text-blue-600 dark:text-blue-400 hover:underline mt-0.5">
                                      Open Activity →
                                    </Link>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
