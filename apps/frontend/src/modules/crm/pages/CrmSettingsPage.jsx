import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import { formatDateTimeShort } from '../utils/crmUtils';

export default function CrmSettingsPage({ bootstrap }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState('stages');
  const isAdmin = ['MAIN_MASTER', 'ADMIN'].includes(String(bootstrap?.currentUser?.role || '').toUpperCase());

  const { data, isLoading } = useQuery({
    queryKey: ['crm-settings'],
    queryFn: async () => (await api.get('/crm/settings')).data,
  });

  const saveKey = async (key, value) => {
    try {
      await api.put(`/crm/settings/${key}`, { value });
      qc.invalidateQueries({ queryKey: ['crm-settings'] });
      qc.invalidateQueries({ queryKey: ['crm-bootstrap'] });
      Swal.fire({ icon: 'success', title: 'Setting Saved', timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Save Failed', text: err.response?.data?.message || err.message });
    }
  };

  if (isLoading) return <div className="py-12 text-center text-xs text-slate-400">Loading settings...</div>;
  const s = data?.settings || {};

  return (
    <div className="space-y-4 py-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">CRM Settings</h1>
        <p className="text-xs text-slate-500">
          {isAdmin ? 'Administrator mode — every change is logged in the CRM audit log.' : 'Read-only view — only Administrators can edit CRM settings.'}
        </p>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {[['stages', 'Stages & Probabilities'], ['roles', 'Users & Roles'], ['series', 'Number Series'], ['margin', 'Margin Approvals'], ['priceLists', 'Price Lists'], ['alerts', 'Alerts & Templates'], ['audit', 'Audit Log']].map(([k, lbl]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${tab === k ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>{lbl}</button>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs">
        {tab === 'stages' && (
          <div className="space-y-2">
            {(s.stages || []).map((st, idx) => (
              <div key={idx} className="grid grid-cols-3 gap-3 items-center rounded-xl border border-slate-200 dark:border-slate-800 p-2.5">
                <span className="font-bold flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: st.color }} />{st.label}</span>
                <span className="font-mono">{st.probability}% probability</span>
                <span className="text-slate-400">Order {st.order}</span>
              </div>
            ))}
          </div>
        )}

        {tab === 'roles' && (
          <div className="space-y-2">
            {(s.role_matrix || []).map((rm, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap justify-between gap-2">
                <div><p className="font-bold text-slate-900 dark:text-white">{rm.role}</p><p className="text-slate-500">{rm.scope}</p></div>
                <div className="flex flex-wrap gap-1.5 items-center">{Object.entries(rm.permissions || {}).map(([p, ok]) => (
                  <span key={p} className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>{p}</span>
                ))}</div>
              </div>
            ))}
          </div>
        )}

        {tab === 'series' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {(data?.sequences || []).map((seq) => (
              <div key={seq.prefix} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2">
                <div>
                  <p className="font-mono font-bold text-indigo-600">{seq.prefix}-{String(seq.next_num).padStart(seq.padding, '0')}</p>
                  <p className="text-slate-500">{seq.label} · {seq.yearly_reset ? 'Yearly reset' : 'Continuous'}</p>
                </div>
                {isAdmin && (
                  <button type="button" onClick={async () => {
                    const res = await Swal.fire({ title: `Update ${seq.prefix} padding/reset`, input: 'number', inputValue: seq.next_num, showCancelButton: true });
                    if (res.isConfirmed && res.value) {
                      await api.put(`/crm/settings/sequences/${seq.prefix}`, { nextNum: Number(res.value) });
                      qc.invalidateQueries({ queryKey: ['crm-settings'] });
                    }
                  }} className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold cursor-pointer">Edit</button>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'margin' && (
          <div className="space-y-2">
            {(s.margin_rules || []).map((m, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex justify-between items-center">
                <span className="font-bold">{m.label}</span>
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold">{m.approver}</span>
              </div>
            ))}
          </div>
        )}

        {tab === 'priceLists' && (
          <div className="space-y-2">
            {(data?.priceLists || []).map((pl) => (
              <div key={pl.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex justify-between items-center">
                <div><p className="font-bold">{pl.name} {pl.is_default ? <span className="text-emerald-600 text-[10px]">(Default)</span> : null}</p><p className="text-slate-500">{pl.financial_year} · {String(pl.valid_from || '').slice(0, 10)} to {String(pl.valid_to || '').slice(0, 10)}</p></div>
                <span className="font-bold text-slate-600">{(pl.items || []).length} items</span>
              </div>
            ))}
          </div>
        )}

        {tab === 'alerts' && (
          <div className="space-y-3">
            <p className="font-bold text-slate-700 dark:text-slate-200">Quote Expiring Warning: {s.alerts?.quoteExpiringDays ?? 7} days · Order At-Risk Margin: {s.alerts?.orderAtRiskDays ?? 3} days</p>
            <p className="text-slate-500 whitespace-pre-line">{s.templates?.quoteFooterNote}</p>
            {isAdmin && (
              <button type="button" onClick={() => saveKey('alerts', { ...(s.alerts || {}), quoteExpiringDays: s.alerts?.quoteExpiringDays === 7 ? 10 : 7 })} className="h-8 px-3 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">
                Toggle Expiring Window ({s.alerts?.quoteExpiringDays ?? 7}d)
              </button>
            )}
          </div>
        )}

        {tab === 'audit' && (
          <div className="space-y-1.5 max-h-96 overflow-y-auto">
            {(data?.auditLogs || []).length === 0 ? <p className="text-slate-400">No CRM changes logged yet.</p> : data.auditLogs.map((l) => (
              <div key={l.id} className="rounded-xl border border-slate-100 dark:border-slate-800 px-3 py-2 flex justify-between gap-2">
                <div><span className="font-bold text-indigo-600">[{l.entity_type}:{l.action}]</span> {l.summary}</div>
                <span className="text-[10.5px] text-slate-400 shrink-0">{l.user_name} · {formatDateTimeShort(l.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
