import { useEffect, useState } from 'react';
import { Search, Eye } from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { useToast } from '../context/ToastContext';

export function AuditLogsPage() {
  const [logs, setLogs] = useState([]);
  const [actions, setActions] = useState([]);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const { showToast } = useToast();

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/audit-logs', {
        params: {
          search: search || undefined,
          action: actionFilter || undefined,
          limit: 200,
        },
      });
      setLogs(data.logs || []);
      setActions(data.actions || []);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load audit logs'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [search, actionFilter]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Audit Logs</h2>
        <p className="text-sm text-slate-500">Chronological trail of administrator sign-ins and changes</p>
      </div>

      <div className="card flex flex-wrap gap-3 p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search action, admin, entity…"
            className="input-field pl-9"
          />
        </div>
        <SearchableSelect
          className="input-field w-full sm:w-64"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
        >
          <option value="">All actions</option>
          {actions.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </SearchableSelect>
      </div>

      <div className="card overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Admin</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">IP Address</th>
                <th className="px-4 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Loading audit logs…
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    No audit entries found.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-600">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {log.admin?.displayName || log.adminUsername || 'System'}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          log.action.includes('FAILED') || log.action.includes('VOID') || log.action.includes('SUSPEND')
                            ? 'red'
                            : log.action.includes('PAYMENT') || log.action.includes('SUCCESS')
                            ? 'green'
                            : 'slate'
                        }
                      >
                        {log.action}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {log.entityType}
                      {log.entityId ? <span className="ml-1 font-mono text-slate-400">#{log.entityId.slice(-6)}</span> : null}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{log.ipAddress || '—'}</td>
                    <td className="px-4 py-3 text-right">
                      {log.details && (
                        <button
                          type="button"
                          onClick={() => setSelected(log)}
                          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                          title="Inspect details"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-slate-100 md:hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading audit logs…</div>
          ) : logs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No audit entries found.</div>
          ) : (
            logs.map((log) => (
              <div key={log.id} className="space-y-1.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <Badge
                    tone={
                      log.action.includes('FAILED') || log.action.includes('VOID') || log.action.includes('SUSPEND')
                        ? 'red'
                        : log.action.includes('PAYMENT') || log.action.includes('SUCCESS')
                        ? 'green'
                        : 'slate'
                    }
                  >
                    {log.action}
                  </Badge>
                  {log.details && (
                    <button type="button" onClick={() => setSelected(log)} className="text-xs font-semibold text-brand-600">
                      Details
                    </button>
                  )}
                </div>
                <div className="text-xs font-medium text-slate-800">
                  {log.admin?.displayName || log.adminUsername || 'System'} • {log.entityType}
                </div>
                <div className="text-[11px] text-slate-500">{formatDateTime(log.createdAt)}</div>
              </div>
            ))
          )}
        </div>
      </div>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        size="md"
        title={selected?.action || 'Audit Entry'}
        subtitle={selected ? `${formatDateTime(selected.createdAt)} • ${selected.adminUsername || 'System'}` : ''}
      >
        {selected && (
          <pre className="overflow-x-auto rounded-lg bg-slate-900 p-4 text-xs text-slate-100">
            {JSON.stringify(selected.details, null, 2)}
          </pre>
        )}
      </Modal>
    </div>
  );
}
