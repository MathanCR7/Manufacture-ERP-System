import React, { useState, useEffect, useCallback } from 'react';
import {
  FileSpreadsheet, Download, RefreshCw, Layers,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { HrmPageHeader } from '../components/HrmUI';
import {
  monthStartIstStr, todayIstStr, downloadHrmExcelReport, toastSuccess, toastError, extractErrMsg,
} from '../utils/hrmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

export default function HrmReportsPage() {
  const [catalog, setCatalog] = useState([]);
  const [selectedKey, setSelectedKey] = useState('employees');
  const [reportData, setReportData] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [exportingKey, setExportingKey] = useState('');

  const [fromDate, setFromDate] = useState(monthStartIstStr());
  const [toDate, setToDate] = useState(todayIstStr());
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [access, setAccess] = useState('ALL');
  const [department, setDepartment] = useState('ALL');

  useEffect(() => {
    Promise.allSettled([
      api.get('/hrm/reports/catalog'),
      api.get('/hrm/departments'),
    ]).then(([catRes, deptRes]) => {
      if (catRes.status === 'fulfilled') setCatalog(catRes.value.data || []);
      if (deptRes.status === 'fulfilled') setDepartments(deptRes.value.data || []);
    });
  }, []);

  const fetchReport = useCallback(async () => {
    if (!selectedKey) return;
    setLoading(true);
    try {
      const res = await api.get(`/hrm/reports/${selectedKey}`, {
        params: { fromDate, toDate, year, access, department },
      });
      setReportData(res.data);
    } catch (err) {
      toastError('Failed to load report', extractErrMsg(err));
      setReportData(null);
    } finally {
      setLoading(false);
    }
  }, [selectedKey, fromDate, toDate, year, access, department]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const handleExport = async (key) => {
    setExportingKey(key);
    try {
      const filename = await downloadHrmExcelReport(key, { fromDate, toDate, year, access, department });
      toastSuccess(`Downloaded ${filename}`);
    } finally {
      setExportingKey('');
    }
  };

  const inputCls = 'rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white';

  return (
    <div className="space-y-5">
      <HrmPageHeader
        icon={FileSpreadsheet}
        title="HR Reports"
        badge="Excel (.xlsx)"
        subtitle="Preview and download every HR report as formatted Excel workbooks powered by live PostgreSQL data."
        rightContent={
          <button
            type="button"
            onClick={() => handleExport('all')}
            disabled={Boolean(exportingKey)}
            className="inline-flex items-center gap-2 h-8 rounded-lg bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer transition"
          >
            <Layers className="h-3.5 w-3.5" />
            {exportingKey === 'all' ? 'Building Workbook...' : 'Export Full HR Workbook (.xlsx)'}
          </button>
        }
      />

      {/* Clean CRM-Style Report Selector Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {catalog.map((r) => {
          const active = r.key === selectedKey;
          return (
            <button
              key={r.key}
              type="button"
              onClick={() => setSelectedKey(r.key)}
              className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer flex items-start justify-between gap-3 ${
                active
                  ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/20 dark:border-blue-600 dark:bg-blue-950/40'
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
              }`}
            >
              <div className="min-w-0">
                <p className={`text-xs font-bold truncate ${active ? 'text-blue-700 dark:text-blue-300' : 'text-slate-900 dark:text-white'}`}>{r.name}</p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{r.description}</p>
              </div>
              <span
                onClick={(e) => { e.stopPropagation(); handleExport(r.key); }}
                title="Download Excel"
                className="shrink-0 rounded-lg border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                <Download className="h-3.5 w-3.5" />
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-end gap-3">
        <div><label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">From Date</label><input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={inputCls} /></div>
        <div><label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">To Date</label><input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={inputCls} /></div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Year</label>
          <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value) || new Date().getFullYear())} className={`${inputCls} w-24`} />
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Access Control</label>
          <SearchableSelect value={access} onChange={(e) => setAccess(e.target.value)} className={inputCls}>
            <option value="ALL">All Employees</option>
            <option value="WITH_ACCESS">With App Access</option>
            <option value="WITHOUT_ACCESS">Without App Access</option>
          </SearchableSelect>
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Department</label>
          <SearchableSelect value={department} onChange={(e) => setDepartment(e.target.value)} className={inputCls}>
            <option value="ALL">All Departments</option>
            {departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
          </SearchableSelect>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={fetchReport} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 cursor-pointer">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            onClick={() => handleExport(selectedKey)}
            disabled={Boolean(exportingKey)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            {exportingKey === selectedKey ? 'Exporting...' : 'Download Excel'}
          </button>
        </div>
      </div>

      {/* Live Preview Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{reportData?.title || 'Report Preview'}</h3>
            <p className="text-[11px] text-slate-500">{reportData?.rows?.length ?? 0} record(s)</p>
          </div>
        </div>
        <div className="overflow-x-auto max-h-[540px]">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0 z-10">
              <tr>
                {(reportData?.columns || []).map((c) => (
                  <th key={c.key} className="whitespace-nowrap px-3.5 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr><td colSpan={Math.max(1, reportData?.columns?.length || 1)} className="px-4 py-12 text-center text-slate-400">Generating preview...</td></tr>
              ) : !reportData?.rows?.length ? (
                <tr><td colSpan={Math.max(1, reportData?.columns?.length || 1)} className="px-4 py-12 text-center text-slate-400">No records match the current filters.</td></tr>
              ) : reportData.rows.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                  {reportData.columns.map((c) => (
                    <td key={c.key} className="whitespace-nowrap px-3.5 py-2.5 text-slate-700 dark:text-slate-200 max-w-[260px] truncate">
                      {row[c.key] === null || row[c.key] === undefined || row[c.key] === '' ? '—' : String(row[c.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
