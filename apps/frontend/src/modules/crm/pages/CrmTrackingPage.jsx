import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Mail } from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import { CrmDataTable, CrmStatusBadge } from '../components/CrmShared';
import { formatDateShort } from '../utils/crmUtils';

export default function CrmTrackingPage() {
  const [healthFilter, setHealthFilter] = useState('');
  const { data: rows = [], isLoading } = useQuery({
    queryKey: ['crm-tracking'],
    queryFn: async () => (await api.get('/crm/tracking')).data,
  });

  const filtered = healthFilter ? rows.filter((r) => r.health === healthFilter) : rows;

  const notifyCustomer = (r) => {
    Swal.fire({
      icon: 'info',
      title: `Status Update — ${r.referenceNo}`,
      html: `<p style="font-size:12px;text-align:left"><strong>Customer:</strong> ${r.customerName}<br/><strong>Stage:</strong> ${r.workOrderStage}<br/><strong>Ordered / Produced / Dispatched:</strong> ${r.orderedQty} / ${r.producedQty} / ${r.dispatchedQty}<br/><strong>Promised Date:</strong> ${formatDateShort(r.promisedDate)}<br/><strong>Health:</strong> ${r.health}</p>`,
      confirmButtonColor: '#4f46e5',
    });
  };

  const columns = [
    { key: 'referenceNo', label: 'Order #', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-600">{r.referenceNo}</span> },
    { key: 'customerName', label: 'Customer', render: (r) => <div><p className="font-bold">{r.customerName}</p><p className="text-[10.5px] text-slate-400 truncate max-w-[200px]">{r.itemsSummary}</p></div> },
    { key: 'workOrderNo', label: 'Work Order / Stage', render: (r) => <div><p className="font-mono text-[11px] font-bold">{r.workOrderNo}</p><p className="text-[10.5px] text-slate-500">{r.workOrderStage}</p></div> },
    { key: 'qcStatus', label: 'Quality', nowrap: true },
    { key: 'orderedQty', label: 'Ord / Prod / Disp', align: 'right', nowrap: true, render: (r) => `${r.orderedQty} / ${r.producedQty} / ${r.dispatchedQty}` },
    { key: 'invoiceNo', label: 'Invoice / Pay', render: (r) => <div><p className="font-mono text-[11px]">{r.invoiceNo}</p><p className="text-[10px] text-slate-400">{r.paymentStatus}</p></div> },
    { key: 'promisedDate', label: 'Promised', nowrap: true, render: (r) => formatDateShort(r.promisedDate) },
    { key: 'health', label: 'Health', nowrap: true, render: (r) => <CrmStatusBadge status={r.health} /> },
    {
      key: '_actions',
      label: 'Actions',
      nowrap: true,
      render: (r) => (
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => notifyCustomer(r)} className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[10.5px] inline-flex items-center gap-0.5 cursor-pointer"><Mail className="h-3 w-3" /> Update</button>
          <Link to={`/sales/list?id=${r.orderId}`} className="p-1 text-slate-400 hover:text-indigo-600"><ExternalLink className="h-3.5 w-3.5" /></Link>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">Order Tracking (Live Read-Only)</h1>
          <p className="text-xs text-slate-500">Live progress from Production, Quality, Dispatch &amp; Accounts · Late = past promised · At risk = &le; 3 days margin</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          <Link to="/production/standard" className="h-9 px-3 rounded-xl border bg-white dark:bg-slate-900 inline-flex items-center gap-1">Production <ExternalLink className="h-3 w-3" /></Link>
          <Link to="/production/qc-queue" className="h-9 px-3 rounded-xl border bg-white dark:bg-slate-900 inline-flex items-center gap-1">QC Queue <ExternalLink className="h-3 w-3" /></Link>
        </div>
      </div>

      <CrmDataTable
        storageKey="tracking"
        rows={filtered}
        columns={columns}
        loading={isLoading}
        exportName="crm-order-tracking"
        toolbarExtra={
          <select value={healthFilter} onChange={(e) => setHealthFilter(e.target.value)} className="h-9 px-2.5 rounded-xl border bg-white dark:bg-slate-950 text-xs font-semibold">
            <option value="">All Health</option>
            {['Delivered', 'On track', 'At risk', 'Late'].map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
        }
      />
    </div>
  );
}
