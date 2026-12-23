import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Send, Eye, Users, Shield, Globe, AtSign, Trash2, CalendarDays,
  Pin, X, Loader2, Check,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { HrmAvatar, HrmModal, HrmStatusBadge, HrmEmptyState } from './HrmUI';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { formatRole, toastSuccess, toastError, extractErrMsg } from '../utils/hrmUtils';

const ALL_ROLES = [
  'MAIN_MASTER',
  'SUPERVISOR',
  'PURCHASE_ACCOUNTANT',
  'MATERIALS_RECEIVER',
  'LAB_ASSISTANT',
  'PRODUCTION_STAFF',
  'SALES_TEAM',
  'DELIVERY_STAFF',
];

export function fmtDateTimeIst(dt) {
  if (!dt) return '—';
  const d = new Date(dt);
  if (Number.isNaN(d.getTime())) return String(dt);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

/**
 * Shared modal showing who viewed a Feed or Common Holiday with exact date & time.
 */
export function FeedViewsModal({ open, onClose, announcementId, title = 'Viewed By' }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [payload, setPayload] = useState({ count: 0, views: [] });

  useEffect(() => {
    if (!open || !announcementId) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    api.get(`/hrm/announcements/${announcementId}/views`)
      .then((res) => {
        if (!cancelled) setPayload(res.data || { count: 0, views: [] });
      })
      .catch((err) => {
        if (!cancelled) setError(extractErrMsg(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [open, announcementId]);

  return (
    <HrmModal
      open={open}
      onClose={onClose}
      title={`Viewed By (${payload.count ?? 0})`}
      subtitle={title}
      maxWidth="max-w-lg"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          Close
        </button>
      }
    >
      {loading ? (
        <div className="flex flex-col items-center justify-center py-10 gap-2 text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          <span className="text-xs font-medium">Loading viewer list...</span>
        </div>
      ) : error ? (
        <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </p>
      ) : !payload.views?.length ? (
        <HrmEmptyState
          icon={Eye}
          title="No views yet"
          description="When recipients open this feed or holiday, their name, role, date & time appear here."
        />
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800 -mx-1">
          {payload.views.map((v) => (
            <div key={v.id || v.userId} className="flex items-center justify-between gap-3 py-2.5 px-1">
              <div className="flex items-center gap-2.5 min-w-0">
                <HrmAvatar name={v.userName} photo={v.profilePhoto} size="sm" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {v.userName}
                    {v.empId && v.empId !== '—' && (
                      <span className="ml-1.5 font-mono text-[10px] font-semibold text-slate-400">{v.empId}</span>
                    )}
                  </p>
                  <p className="text-[10.5px] font-medium text-blue-600 dark:text-blue-400 truncate">
                    {formatRole(v.userRole)}
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                  {fmtDateTimeIst(v.viewedAt)}
                </p>
                <p className="text-[9.5px] text-slate-400">First viewed</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </HrmModal>
  );
}

function renderContentWithMentions(content = '', mentions = []) {
  const names = (Array.isArray(mentions) ? mentions : []).map((m) => m?.name).filter(Boolean);
  if (names.length === 0) return content;

  // Build regex matching @Name tokens longest-first
  const escaped = [...new Set(names)]
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(@(?:${escaped.join('|')}))`, 'gi');
  const parts = String(content).split(re);

  return parts.map((part, idx) => {
    if (part.startsWith('@') && re.test(part)) {
      re.lastIndex = 0;
      return (
        <span
          key={idx}
          className="inline-flex items-center rounded-md bg-blue-50 border border-blue-200/80 px-1.5 py-0 text-[11px] font-bold text-blue-700 dark:bg-blue-950/60 dark:border-blue-800/70 dark:text-blue-300"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function audienceBadgeLabel(ann) {
  const aud = String(ann.targetAudience || 'ALL').toUpperCase();
  if (ann.holidayId || String(ann.category || '').toUpperCase() === 'EVENT') {
    return aud === 'ALL' ? 'Holiday · All' : 'Holiday · Targeted';
  }
  if (aud === 'ALL') return 'Global · All';
  if (aud === 'ADMIN_ONLY') return 'To: Master Admin';
  const roles = Array.isArray(ann.targetRoles) ? ann.targetRoles : [];
  const users = Array.isArray(ann.targetUserIds) ? ann.targetUserIds : [];
  const parts = [];
  if (roles.length) parts.push(`${roles.length} Role${roles.length > 1 ? 's' : ''}`);
  if (users.length) parts.push(`${users.length} User${users.length > 1 ? 's' : ''}`);
  return parts.length ? `To: ${parts.join(' + ')}` : 'Targeted';
}

export default function HrmFeedsSection({
  user,
  initialAnnouncements = null,
  highlightFeedId = null,
  onFeedChanged,
}) {
  const isAdmin = user?.role === 'MAIN_MASTER';
  const isBroadSender = ['MAIN_MASTER', 'SUPERVISOR'].includes(user?.role);

  const [announcements, setAnnouncements] = useState(Array.isArray(initialAnnouncements) ? initialAnnouncements : []);
  const [mentionUsers, setMentionUsers] = useState([]);
  const [loading, setLoading] = useState(!Array.isArray(initialAnnouncements));
  const [filterMode, setFilterMode] = useState('all'); // all | feeds | holidays | mine

  // Composer state
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState('FEED');
  const [isPinned, setIsPinned] = useState(false);
  const [audienceMode, setAudienceMode] = useState(isBroadSender ? 'ALL' : 'ADMIN_ONLY'); // ALL | ROLES | USERS | ADMIN_ONLY
  const [selectedRoles, setSelectedRoles] = useState([]);
  const [selectedUsers, setSelectedUsers] = useState([]); // [{ id, name, empId, role }]
  const [mentions, setMentions] = useState([]); // [{ id, name, empId, role }]
  const [posting, setPosting] = useState(false);

  // @mention autocomplete state
  const textareaRef = useRef(null);
  const [mentionQuery, setMentionQuery] = useState(null); // null when closed, string when active
  const [mentionStartIdx, setMentionStartIdx] = useState(-1);
  const [mentionActiveIdx, setMentionActiveIdx] = useState(0);

  // Views modal
  const [viewsTarget, setViewsTarget] = useState(null);
  const markedIdsRef = useRef(new Set());

  const fetchAll = useCallback(async () => {
    try {
      const [annRes, usersRes] = await Promise.allSettled([
        api.get('/hrm/announcements'),
        api.get('/hrm/announcements/mention-users'),
      ]);
      if (annRes.status === 'fulfilled') {
        setAnnouncements(Array.isArray(annRes.value.data) ? annRes.value.data : []);
      }
      if (usersRes.status === 'fulfilled') {
        setMentionUsers(Array.isArray(usersRes.value.data) ? usersRes.value.data : []);
      }
    } catch (err) {
      toastError('Failed to load feeds', extractErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    if (Array.isArray(initialAnnouncements) && initialAnnouncements.length > 0 && announcements.length === 0) {
      setAnnouncements(initialAnnouncements);
    }
  }, [initialAnnouncements]);

  // Automatically mark visible feeds (not authored by current user) as viewed
  useEffect(() => {
    const unviewedIds = announcements
      .filter((a) => a?.id && a.authorId !== user?.id && !a.hasViewed && !markedIdsRef.current.has(a.id))
      .map((a) => a.id);

    if (unviewedIds.length === 0) return;
    unviewedIds.forEach((id) => markedIdsRef.current.add(id));

    api.post('/hrm/announcements/mark-viewed', { ids: unviewedIds })
      .then(() => {
        setAnnouncements((prev) =>
          prev.map((a) =>
            unviewedIds.includes(a.id)
              ? { ...a, hasViewed: true, viewCount: Number(a.viewCount || 0) + 1 }
              : a
          )
        );
      })
      .catch(() => {
        unviewedIds.forEach((id) => markedIdsRef.current.delete(id));
      });
  }, [announcements, user?.id]);

  // Mention dropdown matching
  const mentionMatches = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.trim().toLowerCase();
    const list = mentionUsers.filter((u) => {
      if (!q) return true;
      return (
        String(u.name || '').toLowerCase().includes(q) ||
        String(u.username || '').toLowerCase().includes(q) ||
        String(u.empId || '').toLowerCase().includes(q) ||
        String(u.role || '').toLowerCase().replace(/_/g, ' ').includes(q)
      );
    });
    // Prioritize prefix matches (e.g. @a puts ADMIN MASTER first)
    list.sort((a, b) => {
      const aPre = String(a.name || '').toLowerCase().startsWith(q) ? 0 : 1;
      const bPre = String(b.name || '').toLowerCase().startsWith(q) ? 0 : 1;
      if (aPre !== bPre) return aPre - bPre;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    return list.slice(0, 8);
  }, [mentionQuery, mentionUsers]);

  const handleContentChange = (e) => {
    const val = e.target.value;
    const caret = e.target.selectionStart ?? val.length;
    setContent(val);

    const beforeCaret = val.slice(0, caret);
    const match = beforeCaret.match(/(?:^|\s)@([^\s@]*)$/);
    if (match) {
      const query = match[1] || '';
      setMentionQuery(query);
      setMentionStartIdx(caret - query.length - 1);
      setMentionActiveIdx(0);
    } else {
      setMentionQuery(null);
      setMentionStartIdx(-1);
    }
  };

  const insertMention = (u) => {
    if (!u) return;
    const el = textareaRef.current;
    const caret = el?.selectionStart ?? content.length;
    const start = mentionStartIdx >= 0 ? mentionStartIdx : caret;
    const token = `@${u.name} `;
    const next = content.slice(0, start) + token + content.slice(caret);
    setContent(next);
    setMentionQuery(null);
    setMentionStartIdx(-1);

    setMentions((prev) => (prev.some((m) => m.id === u.id) ? prev : [...prev, u]));
    if (isBroadSender && audienceMode === 'USERS') {
      setSelectedUsers((prev) => (prev.some((su) => su.id === u.id) ? prev : [...prev, u]));
    }

    setTimeout(() => {
      if (el) {
        const nextPos = start + token.length;
        el.focus();
        el.setSelectionRange(nextPos, nextPos);
      }
    }, 10);
  };

  const handleTextareaKeyDown = (e) => {
    if (mentionQuery === null || mentionMatches.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setMentionActiveIdx((i) => (i + 1) % mentionMatches.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setMentionActiveIdx((i) => (i - 1 + mentionMatches.length) % mentionMatches.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      insertMention(mentionMatches[mentionActiveIdx] || mentionMatches[0]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setMentionQuery(null);
    }
  };

  const toggleRole = (role) => {
    setSelectedRoles((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]));
  };

  const addSpecificUser = (uid) => {
    if (!uid) return;
    const found = mentionUsers.find((u) => u.id === uid);
    if (!found) return;
    setSelectedUsers((prev) => (prev.some((u) => u.id === found.id) ? prev : [...prev, found]));
  };

  const handlePost = async (e) => {
    e.preventDefault();
    if (!content.trim()) return;

    let targetAudience = 'ADMIN_ONLY';
    let targetRoles = ['MAIN_MASTER'];
    let targetUserIds = [];

    if (isBroadSender) {
      if (audienceMode === 'ALL') {
        targetAudience = 'ALL';
        targetRoles = [];
        targetUserIds = [];
      } else if (audienceMode === 'ROLES') {
        targetAudience = 'TARGETED';
        targetRoles = selectedRoles;
        targetUserIds = mentions.map((m) => m.id);
        if (targetRoles.length === 0 && targetUserIds.length === 0) {
          toastError('Select at least one role or @mention a user');
          return;
        }
      } else if (audienceMode === 'USERS') {
        targetAudience = 'TARGETED';
        targetRoles = [];
        targetUserIds = [...new Set([...selectedUsers.map((u) => u.id), ...mentions.map((m) => m.id)])];
        if (targetUserIds.length === 0) {
          toastError('Select or @mention at least one user');
          return;
        }
      }
    }

    setPosting(true);
    try {
      await api.post('/hrm/announcements', {
        title: title.trim() || content.trim().slice(0, 60),
        content: content.trim(),
        category,
        isPinned: isAdmin ? isPinned : false,
        targetAudience,
        targetRoles,
        targetUserIds,
        mentions: mentions.map((m) => ({ id: m.id, name: m.name, empId: m.empId, role: m.role })),
      });
      toastSuccess(
        isBroadSender ? 'Feed posted & notifications sent' : 'Feed sent to Master Admin',
        'Recipients will see this in their notification bar.'
      );
      setTitle('');
      setContent('');
      setIsPinned(false);
      setSelectedRoles([]);
      setSelectedUsers([]);
      setMentions([]);
      setMentionQuery(null);
      await fetchAll();
      onFeedChanged?.();
    } catch (err) {
      toastError('Failed to post feed', extractErrMsg(err));
    } finally {
      setPosting(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      await api.delete(`/hrm/announcements/${id}`);
      toastSuccess('Feed deleted');
      setAnnouncements((prev) => prev.filter((a) => a.id !== id));
      onFeedChanged?.();
    } catch (err) {
      toastError('Delete failed', extractErrMsg(err));
    }
  };

  const filteredAnnouncements = useMemo(() => {
    return announcements.filter((a) => {
      if (filterMode === 'holidays') return Boolean(a.holidayId || String(a.category || '').toUpperCase() === 'EVENT');
      if (filterMode === 'feeds') return !a.holidayId && String(a.category || '').toUpperCase() !== 'EVENT';
      if (filterMode === 'mine') return a.authorId === user?.id;
      return true;
    });
  }, [announcements, filterMode, user?.id]);

  return (
    <div className="space-y-4">
      {/* Feed Composer */}
      <form
        onSubmit={handlePost}
        className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          {isBroadSender ? (
            <div className="inline-flex flex-wrap items-center gap-1 rounded-full bg-slate-100 p-0.5 dark:bg-slate-800 text-[11px]">
              {[
                { value: 'ALL', label: 'Global (All)', icon: Globe },
                { value: 'ROLES', label: 'Roles', icon: Shield },
                { value: 'USERS', label: 'Specific Users', icon: Users },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAudienceMode(opt.value)}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-bold cursor-pointer transition ${
                    audienceMode === opt.value
                      ? 'bg-white text-blue-600 shadow-xs dark:bg-slate-950 dark:text-blue-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <opt.icon className="h-3 w-3" /> {opt.label}
                </button>
              ))}
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
              <Shield className="h-3 w-3" /> Sending to: Master Admin only
            </span>
          )}

          <div className="flex items-center gap-2">
            {isBroadSender && (
              <SearchableSelect
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-8 text-[11px] font-semibold w-36"
              >
                <option value="FEED">Feed</option>
                <option value="ANNOUNCEMENT">Announcement</option>
                <option value="RECOGNITION">Recognition</option>
                <option value="POLICY">Policy</option>
                <option value="EVENT">Event / Holiday</option>
              </SearchableSelect>
            )}
            {isAdmin && (
              <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                />
                <Pin className="h-3 w-3 text-amber-500" /> Pin
              </label>
            )}
          </div>
        </div>

        {/* Role Picker */}
        {isBroadSender && audienceMode === 'ROLES' && (
          <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            {ALL_ROLES.map((r) => {
              const active = selectedRoles.includes(r);
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => toggleRole(r)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-bold cursor-pointer transition ${
                    active
                      ? 'border-blue-500 bg-blue-600 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {active && <Check className="h-3 w-3" />}
                  {formatRole(r)}
                </button>
              );
            })}
          </div>
        )}

        {/* Specific Users Picker */}
        {isBroadSender && audienceMode === 'USERS' && (
          <div className="space-y-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            <SearchableSelect
              value=""
              onChange={(e) => addSpecificUser(e.target.value)}
              searchPlaceholder="Search employee by name, ID or role..."
              className="w-full h-8 text-xs"
            >
              <option value="">+ Add employee recipient...</option>
              {mentionUsers
                .filter((u) => !selectedUsers.some((su) => su.id === u.id))
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.empId || '—'} · {formatRole(u.role)})
                  </option>
                ))}
            </SearchableSelect>
            {selectedUsers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedUsers.map((u) => (
                  <span
                    key={u.id}
                    className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] font-bold text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
                  >
                    @{u.name}
                    <button
                      type="button"
                      onClick={() => setSelectedUsers((p) => p.filter((x) => x.id !== u.id))}
                      className="hover:text-rose-600 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title (optional)..."
          className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-xs outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800/70 dark:text-white"
        />

        {/* Textarea with live @mention autocomplete */}
        <div className="relative">
          <textarea
            ref={textareaRef}
            rows={3}
            value={content}
            onChange={handleContentChange}
            onKeyDown={handleTextareaKeyDown}
            placeholder={
              isBroadSender
                ? 'Type @ to mention someone (e.g. @a)... Share an update, announcement, or holiday note.'
                : 'Type @ to mention Master Admin (e.g. @a)... Send a message directly to Master Admin.'
            }
            className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800/70 dark:text-white"
          />

          {mentionQuery !== null && (
            <div className="absolute left-0 right-0 sm:right-auto sm:w-80 top-full mt-1 z-[1050] rounded-xl border border-blue-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900 overflow-hidden">
              <div className="flex items-center justify-between px-3 py-1.5 bg-slate-50 border-b border-slate-100 text-[10.5px] font-bold text-slate-500 dark:bg-slate-950/60 dark:border-slate-800">
                <span className="inline-flex items-center gap-1">
                  <AtSign className="h-3 w-3 text-blue-600" />
                  Mention user {mentionQuery ? `matching "${mentionQuery}"` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => setMentionQuery(null)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <div className="max-h-56 overflow-y-auto p-1 scrollbar-thin">
                {mentionMatches.length === 0 ? (
                  <p className="px-3 py-3 text-center text-[11px] text-slate-400">No matching users found</p>
                ) : (
                  mentionMatches.map((u, idx) => (
                    <button
                      key={u.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        insertMention(u);
                      }}
                      onMouseEnter={() => setMentionActiveIdx(idx)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition cursor-pointer ${
                        idx === mentionActiveIdx
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <HrmAvatar name={u.name} photo={u.profilePhoto} size="xs" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold truncate">{u.name}</p>
                        <p className="text-[10px] text-slate-400 truncate">
                          {u.empId || '—'} · {formatRole(u.role)}
                        </p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Mentioned chips + Post button */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                const el = textareaRef.current;
                const sep = content && !content.endsWith(' ') ? ' @' : '@';
                const next = `${content}${sep}`;
                setContent(next);
                setMentionQuery('');
                setMentionStartIdx(next.length - 1);
                setMentionActiveIdx(0);
                setTimeout(() => el?.focus(), 10);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-blue-300 hover:text-blue-600 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <AtSign className="h-3 w-3" /> Mention
            </button>
            {mentions.map((m) => (
              <span
                key={m.id}
                className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10.5px] font-bold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
              >
                @{m.name}
                <button
                  type="button"
                  onClick={() => setMentions((p) => p.filter((x) => x.id !== m.id))}
                  className="hover:text-rose-600 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>

          <button
            type="submit"
            disabled={posting || !content.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer transition"
          >
            {posting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {posting ? 'Posting...' : 'Post Update'}
          </button>
        </div>
      </form>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {[
          { key: 'all', label: `All (${announcements.length})` },
          { key: 'feeds', label: 'Feeds' },
          { key: 'holidays', label: 'Common Holidays' },
          { key: 'mine', label: 'Sent by Me' },
        ].map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilterMode(f.key)}
            className={`rounded-full px-3 py-1 text-[11px] font-bold border cursor-pointer transition ${
              filterMode === f.key
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Feed Cards */}
      {loading ? (
        <div className="flex items-center justify-center py-10 text-slate-400 gap-2 text-xs">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Loading feeds...
        </div>
      ) : filteredAnnouncements.length === 0 ? (
        <HrmEmptyState
          icon={CalendarDays}
          title="No feeds yet"
          description="Updates, mentions, and common holidays shared with you will appear here."
        />
      ) : (
        <div className="space-y-3">
          {filteredAnnouncements.map((a) => {
            const isHoliday = Boolean(a.holidayId || String(a.category || '').toUpperCase() === 'EVENT');
            const isHighlighted = highlightFeedId && highlightFeedId === a.id;
            const canViewList = Boolean(a.canSeeViews || a.authorId === user?.id || isAdmin);
            return (
              <div
                key={a.id}
                className={`rounded-xl border p-3.5 sm:p-4 transition shadow-sm ${
                  isHighlighted
                    ? 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/30 dark:bg-blue-950/20'
                    : isHoliday
                      ? 'border-sky-200 bg-sky-50/30 dark:border-sky-900/60 dark:bg-sky-950/15'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {a.isPinned && <Pin className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                      <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white break-words">
                        {a.title}
                      </p>
                      <HrmStatusBadge status={isHoliday ? 'HOLIDAY' : 'IN_PROGRESS'} label={isHoliday ? 'HOLIDAY' : a.category} />
                      <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {audienceBadgeLabel(a)}
                      </span>
                    </div>
                    <p className="mt-1 text-[10.5px] sm:text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">{a.authorName || 'HR Admin'}</span>
                      {a.authorRole ? ` (${formatRole(a.authorRole)})` : ''} · {fmtDateTimeIst(a.createdAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {canViewList && (
                      <button
                        type="button"
                        onClick={() => setViewsTarget(a)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10.5px] font-bold text-slate-700 hover:border-blue-300 hover:text-blue-600 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition"
                        title="See who viewed this with date & time"
                      >
                        <Eye className="h-3 w-3" />
                        <span>Views ({a.viewCount ?? 0})</span>
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleDelete(a.id)}
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        title="Delete feed"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-2.5 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed break-words">
                  {renderContentWithMentions(a.content, a.mentions)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Viewed By Modal */}
      <FeedViewsModal
        open={Boolean(viewsTarget)}
        onClose={() => setViewsTarget(null)}
        announcementId={viewsTarget?.id}
        title={viewsTarget?.title || 'Viewed By'}
      />
    </div>
  );
}
