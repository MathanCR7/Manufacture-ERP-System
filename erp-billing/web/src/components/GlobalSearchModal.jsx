import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Building2, Users, Server, Tags, FileText, X } from 'lucide-react';
import { api } from '../lib/api';
import { formatINR } from '../lib/format';
import { Badge, statusTone } from './Badge';

export function GlobalSearchModal({ open, onClose }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState({ companies: [], users: [], erps: [], roles: [], invoices: [] });
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) {
      setQuery('');
      setResults({ companies: [], users: [], erps: [], roles: [], invoices: [] });
      return;
    }
    setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults({ companies: [], users: [], erps: [], roles: [], invoices: [] });
      return;
    }
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/search', { params: { q: trimmed } });
        setResults(data);
      } catch (_) {
        // silent in quick search
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [query, open]);

  if (!open) return null;

  const go = (path) => {
    onClose();
    navigate(path);
  };

  const totalCount =
    results.companies.length +
    results.users.length +
    results.erps.length +
    results.roles.length +
    results.invoices.length;

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-4 pt-[12vh]">
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 flex max-h-[75vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <Search className="h-5 w-5 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search companies, users, ERP IDs, roles, invoices…"
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            aria-label="Close global search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {!query.trim() ? (
            <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
              Type to search across companies, users, ERP hostings, roles, and invoices.
            </div>
          ) : loading ? (
            <div className="p-6 text-center text-sm text-slate-500">Searching…</div>
          ) : totalCount === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              No matches found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="space-y-3 p-1">
              {results.users.length > 0 && (
                <div>
                  <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Users
                  </div>
                  {results.users.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => go('/users')}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Users className="h-4 w-4 shrink-0 text-indigo-500" />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {u.fullName}
                          </div>
                          <div className="truncate text-xs text-slate-500">
                            {u.companyName} {u.roles.length ? `• ${u.roles.join(', ')}` : ''}
                          </div>
                        </div>
                      </div>
                      <Badge tone={statusTone(u.status)}>{u.status}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {results.companies.length > 0 && (
                <div>
                  <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Companies
                  </div>
                  {results.companies.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => go(`/billing?customerId=${c.id}`)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Building2 className="h-4 w-4 shrink-0 text-brand-500" />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {c.name}
                          </div>
                          <div className="truncate text-xs text-slate-500">{c.email}</div>
                        </div>
                      </div>
                      <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {results.erps.length > 0 && (
                <div>
                  <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    ERP Hostings
                  </div>
                  {results.erps.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => go('/erps')}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Server className="h-4 w-4 shrink-0 text-slate-500" />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {e.name}
                          </div>
                          <div className="truncate text-xs text-slate-500">{e.hostingUrl}</div>
                        </div>
                      </div>
                      <Badge tone={statusTone(e.status)}>{e.status}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {results.roles.length > 0 && (
                <div>
                  <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Roles &amp; Pricing
                  </div>
                  {results.roles.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => go('/roles')}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <div className="flex items-center gap-2.5">
                        <Tags className="h-4 w-4 shrink-0 text-emerald-500" />
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {r.name}
                        </span>
                      </div>
                      <span className="tabular-nums text-xs font-bold text-slate-600 dark:text-slate-300">
                        {r.monthlyPricePaise === 0 ? 'Free' : `${formatINR(r.monthlyPricePaise)}/mo`}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {results.invoices.length > 0 && (
                <div>
                  <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Invoices
                  </div>
                  {results.invoices.map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => go('/billing')}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <FileText className="h-4 w-4 shrink-0 text-amber-500" />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {inv.invoiceNumber}
                          </div>
                          <div className="truncate text-xs text-slate-500">{inv.customer?.name}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums text-xs font-bold text-slate-700 dark:text-slate-300">
                          {formatINR(inv.totalPaise, { decimals: 2 })}
                        </span>
                        <Badge tone={statusTone(inv.status)}>{inv.status}</Badge>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
