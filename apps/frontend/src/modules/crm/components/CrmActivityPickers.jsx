import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  Check,
  Info,
  Loader2,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { NAME_ENTITY_TYPES, RELATED_ENTITY_TYPES } from '../utils/crmOptions';
import SearchableSelect from '@/components/ui/SearchableSelect';

/**
 * Dual selector: searchable entity-type dropdown (Account, Customer, Vendor,
 * Production Orders, Bill of Materials, Production Batches, Quality Checks, etc.)
 * paired with a live PostgreSQL record lookup modal.
 */
export function CrmEntityLookupField({
  mode = 'related', // 'name' | 'related'
  entityType,
  recordId,
  recordLabel,
  required = false,
  onChange,
}) {
  const options = mode === 'name' ? NAME_ENTITY_TYPES : RELATED_ENTITY_TYPES;
  const [showTypeMenu, setShowTypeMenu] = useState(false);
  const [typeSearch, setTypeSearch] = useState('');
  const [lookupOpen, setLookupOpen] = useState(false);
  const [recordSearch, setRecordSearch] = useState('');

  const filteredTypes = options.filter((o) => o.toLowerCase().includes(typeSearch.trim().toLowerCase()));

  const { data: records = [], isLoading } = useQuery({
    queryKey: ['crm-related-lookup', entityType, recordSearch],
    queryFn: async () => (await api.get('/crm/activities/related-lookup', {
      params: { type: entityType, search: recordSearch || undefined },
    })).data,
    enabled: lookupOpen && Boolean(entityType),
    staleTime: 0,
  });

  const Icon = mode === 'name' ? UserCheck : Building2;

  return (
    <div className={`relative flex flex-1 min-w-0 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ${required ? 'border-l-[3px] border-l-rose-500' : ''}`}>
      {/* Entity Type Dropdown with Search (matches Screenshot 4!) */}
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => { setShowTypeMenu((p) => !p); setTypeSearch(''); }}
          className="h-9 px-2.5 min-w-[96px] max-w-[140px] border-r border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 rounded-l-md text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center justify-between gap-1 cursor-pointer"
        >
          <span className="truncate">{entityType}</span>
          <span className="text-[10px] text-slate-400">▾</span>
        </button>
        {showTypeMenu && (
          <div className="absolute left-0 top-full mt-1 z-[1300] w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="p-2 border-b border-slate-100 dark:border-slate-800">
              <div className="relative">
                <Search className="h-3 w-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  autoFocus
                  type="text"
                  value={typeSearch}
                  onChange={(e) => setTypeSearch(e.target.value)}
                  placeholder="Search module..."
                  className="w-full h-7 pl-7 pr-2 rounded border border-blue-400 bg-white dark:bg-slate-950 text-xs focus:outline-none"
                />
              </div>
            </div>
            <div className="max-h-56 overflow-y-auto py-1">
              {filteredTypes.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    onChange?.({ type: opt, id: '', label: '' });
                    setShowTypeMenu(false);
                  }}
                  className={`w-full text-left px-3 py-1.5 text-xs hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer flex items-center justify-between ${
                    opt === entityType ? 'bg-blue-50/70 text-blue-700 font-semibold dark:bg-blue-950/40 dark:text-blue-300' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <span>{opt}</span>
                  {opt === entityType && <Check className="h-3 w-3" />}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Record Display & Lookup Trigger */}
      <input
        type="text"
        readOnly
        value={recordLabel || ''}
        onClick={() => { setRecordSearch(''); setLookupOpen(true); }}
        placeholder={`Select ${entityType}...`}
        className="flex-1 min-w-0 h-9 px-3 bg-transparent text-xs text-slate-900 dark:text-slate-100 focus:outline-none cursor-pointer truncate"
      />
      {recordLabel && (
        <button
          type="button"
          onClick={() => onChange?.({ type: entityType, id: '', label: '' })}
          className="px-1.5 text-slate-400 hover:text-rose-500 cursor-pointer"
          title="Clear"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={() => { setRecordSearch(''); setLookupOpen(true); }}
        className="h-9 w-9 shrink-0 rounded-r-md border-l border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 flex items-center justify-center text-slate-500 hover:text-blue-600 cursor-pointer"
        title={`Pick ${entityType}`}
      >
        <Icon className="h-4 w-4" />
      </button>

      {/* Searchable Live Record Picker Modal */}
      {lookupOpen && (
        <div className="fixed inset-0 z-[1400] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Select {entityType}</h3>
              <button type="button" onClick={() => setLookupOpen(false)} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-100 dark:border-slate-800">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  autoFocus
                  type="text"
                  value={recordSearch}
                  onChange={(e) => setRecordSearch(e.target.value)}
                  placeholder={`Search ${entityType}...`}
                  className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Loading {entityType}...
                </div>
              ) : records.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">No {entityType} records found.</p>
              ) : (
                records.map((rec) => {
                  const active = rec.id === recordId;
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => {
                        onChange?.({ type: entityType, id: rec.id, label: rec.label, email: rec.email || '' });
                        setLookupOpen(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer ${
                        active ? 'bg-blue-50/70 dark:bg-blue-950/40' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{rec.label}</p>
                        {(rec.sub || rec.email) && (
                          <p className="text-[11px] text-slate-500 truncate">{[rec.sub, rec.email].filter(Boolean).join(' · ')}</p>
                        )}
                      </div>
                      {active && <Check className="h-4 w-4 text-blue-600 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Live Overlap Warning Banner matching Zoho Screenshots 6 & 8.
 */
export function CrmOverlapAlert({ overlaps = [], mode = 'meeting', onOpenConflict }) {
  if (!Array.isArray(overlaps) || overlaps.length === 0) return null;
  const first = overlaps[0];
  const noun = first.entityType === 'call' ? 'call' : 'meeting';
  const tail = mode === 'call' ? 'this scheduled Call.' : "this meeting's start time.";

  return (
    <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 px-3 py-2.5 flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200">
      <Info className="h-4 w-4 text-slate-500 dark:text-blue-300 shrink-0 mt-0.5" />
      <div className="leading-snug">
        You have another {noun}{' '}
        &ldquo;
        <button
          type="button"
          onClick={() => onOpenConflict?.(first)}
          className="text-blue-600 dark:text-blue-400 font-semibold hover:underline cursor-pointer"
        >
          {first.title}
        </button>
        &rdquo;, ending at <strong>{first.endTimeFormatted}</strong>, that overlaps with {tail}
        {overlaps.length > 1 && (
          <span className="ml-1 text-[11px] text-slate-500">
            (+{overlaps.length - 1} more conflict{overlaps.length > 2 ? 's' : ''})
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Exact Zoho-style "Add Participants" Modal matching Screenshot 7:
 * Source dropdown (Contacts/Leads/Users/Customers), Search, All/Selected tabs,
 * checkboxes with emails, "Show without email" checkbox, and comma-separated
 * "Invite by Email Address" input.
 */
export function CrmAddParticipantsModal({
  initialParticipants = [],
  initialInviteEmails = [],
  onDone,
  onClose,
}) {
  const [source, setSource] = useState('Contacts');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('all'); // 'all' | 'selected'
  const [showWithoutEmail, setShowWithoutEmail] = useState(false);
  const [selected, setSelected] = useState(() => initialParticipants);
  const [emailInput, setEmailInput] = useState(() =>
    Array.isArray(initialInviteEmails) ? initialInviteEmails.join(', ') : ''
  );

  const { data: candidates = [], isLoading } = useQuery({
    queryKey: ['crm-participants-source', source],
    queryFn: async () => (await api.get('/crm/activities/related-lookup', { params: { type: source } })).data,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const selectedKeys = useMemo(() => new Set(selected.map((p) => `${p.type}:${p.id}`)), [selected]);

  const visibleList = useMemo(() => {
    if (tab === 'selected') {
      const q = search.trim().toLowerCase();
      return q
        ? selected.filter((p) => `${p.name} ${p.email}`.toLowerCase().includes(q))
        : selected;
    }
    const q = search.trim().toLowerCase();
    return candidates
      .filter((c) => showWithoutEmail || Boolean(String(c.email || '').trim()))
      .filter((c) => !q || `${c.label} ${c.email} ${c.sub}`.toLowerCase().includes(q))
      .map((c) => ({ type: source, id: c.id, name: c.label, email: c.email || '' }));
  }, [tab, selected, candidates, search, showWithoutEmail, source]);

  const toggleItem = (item) => {
    const key = `${item.type}:${item.id}`;
    setSelected((prev) =>
      selectedKeys.has(key)
        ? prev.filter((p) => `${p.type}:${p.id}` !== key)
        : [...prev, item]
    );
  };

  const parsedInviteEmails = emailInput
    .split(/[,;\n]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e));

  return (
    <div className="fixed inset-0 z-[1500] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Add Participants</h3>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Top Filters Row */}
          <div className="flex flex-wrap items-center gap-2">
            <SearchableSelect
              value={source}
              onChange={(e) => { setSource(e.target.value); setTab('all'); }}
              className="h-9 px-3 rounded-md border border-blue-400 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              {['Contacts', 'Leads', 'Users', 'Customer'].map((s) => <option key={s} value={s}>{s === 'Customer' ? 'Customers' : s}</option>)}
            </SearchableSelect>
            <div className="relative flex-1 min-w-[160px]">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search"
                className="w-full h-9 pl-8 pr-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="flex items-center gap-2 text-xs font-semibold ml-auto">
              <button
                type="button"
                onClick={() => setTab('all')}
                className={`cursor-pointer ${tab === 'all' ? 'text-slate-900 dark:text-white underline' : 'text-slate-500'}`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setTab('selected')}
                className={`cursor-pointer ${tab === 'selected' ? 'text-blue-600 dark:text-blue-400 underline' : 'text-slate-500'}`}
              >
                Selected ({selected.length})
              </button>
            </div>
          </div>

          {/* Checkbox List */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
            {isLoading && tab === 'all' ? (
              <div className="py-10 text-center text-xs text-slate-400 inline-flex w-full items-center justify-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Loading {source}...
              </div>
            ) : visibleList.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                {tab === 'selected' ? 'No participants selected yet.' : 'No matching participants found.'}
              </p>
            ) : (
              visibleList.map((item) => {
                const checked = selectedKeys.has(`${item.type}:${item.id}`);
                return (
                  <label
                    key={`${item.type}:${item.id}`}
                    className="flex items-start gap-3 px-3.5 py-2.5 hover:bg-blue-50/50 dark:hover:bg-slate-800/60 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleItem(item)}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-blue-600 dark:text-blue-400 truncate">{item.name}</p>
                      <p className="text-[11px] text-slate-500 truncate">{item.email || 'No email address'}</p>
                    </div>
                  </label>
                );
              })
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showWithoutEmail}
              onChange={(e) => setShowWithoutEmail(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            <span>Show Contacts without email addresses as well.</span>
          </label>

          {/* Invite by Email Address */}
          <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Invite by Email Address</p>
            <input
              type="text"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="Add Emails (e.g. buyer@company.com, ops@company.com)"
              className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs focus:outline-none focus:border-blue-500"
            />
            <p className="text-[11px] text-slate-400">
              Use commas to separate email addresses. {parsedInviteEmails.length > 0 && (
                <span className="text-emerald-600 font-semibold">{parsedInviteEmails.length} valid email(s) ready to invite.</span>
              )}
            </p>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50/70 dark:bg-slate-950/60">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onDone?.({ participants: selected, inviteEmails: parsedInviteEmails })}
            className="h-8 px-5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
