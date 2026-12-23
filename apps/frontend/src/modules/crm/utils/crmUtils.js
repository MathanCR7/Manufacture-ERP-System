import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import {
  Activity,
  Briefcase,
  ClipboardList,
  Compass,
  LayoutDashboard,
  UserPlus,
  Users,
} from 'lucide-react';

export const CRM_NAV_ITEMS = [
  { key: 'dashboard', label: 'Dashboard', path: '/crm', icon: LayoutDashboard },
  { key: 'leads', label: 'Leads', path: '/crm/leads', icon: UserPlus },
  { key: 'contacts', label: 'Contacts', path: '/crm/contacts', icon: Users },
  { key: 'accounts', label: 'Accounts', path: '/crm/accounts', icon: Briefcase },
  { key: 'deals', label: 'Deals', path: '/crm/deals', icon: Briefcase },
  { key: 'documents', label: 'Documents', path: '/crm/documents', icon: ClipboardList },
  { key: 'activities', label: 'Campaigns', path: '/crm/activities', icon: Activity },
  { key: 'tasks', label: 'Tasks', path: '/crm/tasks', icon: ClipboardList },
  { key: 'meetings', label: 'Meetings', path: '/crm/meetings', icon: Compass },
  { key: 'calls', label: 'Calls', path: '/crm/calls', icon: Activity },
  { key: 'customers', label: 'Customers 360°', path: '/crm/customers', icon: Users },
  { key: 'enquiries', label: 'Enquiries / RFQs', path: '/crm/enquiries', icon: ClipboardList },
];

/**
 * Returns a live preview of the CRM running number format: <PREFIX>-<FY><MM><SEQ4>.
 * Example (Dec 2026): formatCrmNumberPreview('CUS') -> 'CUS-2627120001'
 */
export const formatCrmNumberPreview = (prefix, seqNum = 1, padding = 4, dateInput = new Date()) => {
  const cleanPrefix = String(prefix || 'CRM').trim().toUpperCase();
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = safe.getFullYear();
  const monthNum = safe.getMonth() + 1;
  const fyStart = monthNum >= 4 ? year : year - 1;
  const fyCode = `${String(fyStart).slice(-2)}${String(fyStart + 1).slice(-2)}`;
  const mm = String(monthNum).padStart(2, '0');
  const pad = Math.max(3, Math.min(8, Number(padding || 4)));
  const n = Math.max(1, Number(seqNum || 1));
  return `${cleanPrefix}-${fyCode}${mm}${String(n).padStart(pad, '0')}`;
};

/**
 * Invalidates every interconnected CRM React Query cache so edits on Leads,
 * Contacts, Accounts, Deals, Campaigns, and Meetings reflect everywhere immediately.
 */
export const invalidateAllCrmQueries = (qc) => {
  if (!qc) return;
  const keys = [
    'crm-leads',
    'crm-lead-detail',
    'crm-contacts',
    'crm-contacts-lookup',
    'crm-contact-detail',
    'crm-accounts',
    'crm-accounts-lookup',
    'crm-account-detail',
    'crm-customers',
    'crm-opportunities',
    'crm-deal-detail',
    'crm-campaigns',
    'crm-campaign',
    'crm-record-detail',
    'crm-participants-source',
    'crm-related-lookup',
    'crm-meetings',
    'crm-calls',
    'crm-tasks',
    'crm-dashboard',
  ];
  keys.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
};

export const formatINR = (val, decimals = 0) => {
  const n = Number(val);
  if (!Number.isFinite(n)) return '₹0';
  return `₹${n.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
};

export const formatDateShort = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const formatDateTimeShort = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const addDaysYmd = (days = 30) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const exportRowsToExcel = (rows, sheetName = 'CRM Data', fileName = 'crm-export.xlsx') => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows && rows.length ? rows : [{ Message: 'No records' }]);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
};

export const exportTableToPdf = (title, subtitle, columns, rows, fileName = 'crm-report.pdf') => {
  const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 36;

  // Header band
  doc.setFillColor(30, 41, 59);
  doc.rect(0, 0, pageW, 64, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text(title, margin, 28);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(subtitle || `Generated: ${new Date().toLocaleString('en-IN')}`, margin, 46);

  const usableW = pageW - margin * 2;
  const colW = usableW / Math.max(1, columns.length);
  let y = 88;

  const drawHeader = () => {
    doc.setFillColor(79, 70, 229);
    doc.rect(margin, y, usableW, 20, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    columns.forEach((col, i) => {
      doc.text(String(col.label).slice(0, 22), margin + i * colW + 4, y + 13);
    });
    y += 20;
  };

  drawHeader();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  (rows || []).forEach((row, rIdx) => {
    if (y > pageH - 40) {
      doc.addPage();
      y = 36;
      drawHeader();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
    }
    if (rIdx % 2 === 0) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, usableW, 18, 'F');
    }
    doc.setTextColor(30, 41, 59);
    columns.forEach((col, i) => {
      const val = typeof col.render === 'function' ? col.render(row) : row[col.key];
      const str = val === null || val === undefined ? '' : String(val);
      doc.text(str.slice(0, 26), margin + i * colW + 4, y + 12);
    });
    y += 18;
  });

  if (!rows || rows.length === 0) {
    doc.setTextColor(100, 116, 139);
    doc.text('No records match the current filter.', margin + 8, y + 18);
  }

  doc.save(fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`);
};

export const downloadQuotationPdf = (quote, companyName = 'Manufacturing ERP') => {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 40;

  // Indigo corporate banner
  doc.setFillColor(49, 46, 129);
  doc.rect(0, 0, pageW, 82, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('QUOTATION', margin, 36);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(companyName, margin, 56);
  doc.setFont('helvetica', 'bold');
  doc.text(`${quote.quote_no} (Rev ${quote.revision || 1})`, pageW - margin, 36, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(`Date: ${formatDateShort(quote.quote_date)}  |  Valid until: ${formatDateShort(quote.valid_until)}`, pageW - margin, 56, { align: 'right' });

  // Customer info block
  let y = 110;
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('Bill To / Customer:', margin, y);
  doc.setFont('helvetica', 'normal');
  doc.text(String(quote.customer_name || '-'), margin, y + 16);
  if (quote.customer_gstin) doc.text(`GSTIN: ${quote.customer_gstin}`, margin, y + 30);
  if (quote.customer_address) doc.text(String(quote.customer_address).slice(0, 80), margin, y + 44);

  doc.setFont('helvetica', 'bold');
  doc.text(`Payment Terms: ${quote.payment_terms || '30 days'}`, pageW - margin, y + 16, { align: 'right' });
  doc.text(`Delivery Terms: ${quote.delivery_terms || 'Ex-Works'}`, pageW - margin, y + 30, { align: 'right' });
  doc.text(`Lead Time: ${quote.lead_time_days || 30} days`, pageW - margin, y + 44, { align: 'right' });

  // Lines table
  y = 180;
  const cols = [
    { label: 'Item / Description', x: margin, w: 195 },
    { label: 'HSN', x: margin + 195, w: 55 },
    { label: 'Qty', x: margin + 250, w: 55 },
    { label: 'Rate (Rs)', x: margin + 305, w: 65 },
    { label: 'Disc %', x: margin + 370, w: 45 },
    { label: 'GST %', x: margin + 415, w: 40 },
    { label: 'Total (Rs)', x: margin + 455, w: 60 },
  ];
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, pageW - margin * 2, 22, 'F');
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  cols.forEach((c) => doc.text(c.label, c.x + 4, y + 14));
  y += 22;

  doc.setFont('helvetica', 'normal');
  const lines = Array.isArray(quote.lines) ? quote.lines : [];
  lines.forEach((l) => {
    doc.text(String(l.item || '-').slice(0, 36), cols[0].x + 4, y + 14);
    doc.text(String(l.hsnCode || '-'), cols[1].x + 4, y + 14);
    doc.text(String(l.qty || 0), cols[2].x + 4, y + 14);
    doc.text(Number(l.rate || 0).toFixed(2), cols[3].x + 4, y + 14);
    doc.text(String(l.discountPct || 0), cols[4].x + 4, y + 14);
    doc.text(String(l.gstRate ?? 18), cols[5].x + 4, y + 14);
    doc.text(Number(l.lineTotal || 0).toFixed(2), cols[6].x + 4, y + 14);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 20, pageW - margin, y + 20);
    y += 22;
  });

  // Totals block
  y += 16;
  const rx = pageW - margin - 200;
  doc.setFontSize(9.5);
  doc.text('Taxable Subtotal:', rx, y);
  doc.text(`Rs ${Number(quote.subtotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, pageW - margin, y, { align: 'right' });
  y += 16;
  doc.text('GST Total:', rx, y);
  doc.text(`Rs ${Number(quote.tax_total || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, pageW - margin, y, { align: 'right' });
  if (Number(quote.tooling_charge || 0) > 0) {
    y += 16;
    doc.text('Tooling Charge:', rx, y);
    doc.text(`Rs ${Number(quote.tooling_charge).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, pageW - margin, y, { align: 'right' });
  }
  y += 20;
  doc.setFillColor(238, 242, 255);
  doc.rect(rx - 8, y - 13, 212, 24, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(49, 46, 129);
  doc.text('GRAND TOTAL:', rx, y + 3);
  doc.text(`Rs ${Number(quote.grand_total || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, pageW - margin, y + 3, { align: 'right' });

  // Price breaks if present
  const breaks = Array.isArray(quote.price_breaks) ? quote.price_breaks.filter((b) => b.qty) : [];
  if (breaks.length > 0) {
    y += 42;
    doc.setTextColor(30, 41, 59);
    doc.setFontSize(9.5);
    doc.text('Volume Price Breaks', margin, y);
    y += 14;
    doc.setFont('helvetica', 'normal');
    breaks.forEach((b) => {
      doc.text(`• Qty ${Number(b.qty).toLocaleString('en-IN')} pcs  →  Rs ${Number(b.rate).toLocaleString('en-IN', { minimumFractionDigits: 2 })} / pc`, margin + 8, y);
      y += 14;
    });
  }

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Generated by Manufacturing ERP CRM Module. GST extra as applicable. Subject to standard terms.', margin, 790);
  doc.save(`${quote.quote_no}-rev${quote.revision || 1}.pdf`);
};

export const STATUS_TONES = {
  New: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  Contacted: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800',
  Qualified: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800',
  Converted: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  Dropped: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  Active: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  Planning: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  Complete: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  Aborted: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  'On hold': 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  Inactive: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  Qualification: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  Feasibility: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  'Quotation sent': 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800',
  Negotiation: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  Won: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  Lost: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  Open: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  'In feasibility': 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  Quoted: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  Regretted: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  Draft: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  Submitted: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  'Pending approval': 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  Returned: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  Sent: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800',
  Accepted: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  Expired: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  Confirmed: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
  Released: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800',
  'Part dispatched': 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  Completed: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  Delivered: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  'On track': 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  'At risk': 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  Late: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  Awaited: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  Rework: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800',
  Investigating: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  'Action taken': 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800',
  Closed: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  Done: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  Critical: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  Major: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  Minor: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  High: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  Normal: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  Low: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
};
