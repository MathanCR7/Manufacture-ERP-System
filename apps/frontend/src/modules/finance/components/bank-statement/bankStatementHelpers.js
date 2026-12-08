import { api } from '@/lib/axios';

export const GST_TREATMENTS = [
  'Unreviewed',
  'Sales receipt',
  'Export / Zero-rated receipt (LUT / IGST)',
  'Advance received from customer',
  'Purchase: ITC to verify',
  'Asset / Capital Goods (ITC to verify)',
  'Import / BOE IGST (ITC to verify)',
  'Reverse charge check',
  'Advance paid to supplier',
  'Composition / Unregistered supplier (No ITC)',
  'ITC blocked / not eligible',
  'Supplier refund / Purchase return (Dr Note)',
  'Customer refund / Sales return (Cr Note)',
  'Salary / Wages / Payroll (Schedule III)',
  'Government fee / tax',
  'Exempt / Non-GST',
  'Not a supply (capital / loan / own transfer)'
];

export const GST_TREATMENT_OPTIONS = [
  {
    value: 'Unreviewed',
    label: 'Unreviewed',
    badge: 'Pending',
    category: 'Pending Review',
    tone: 'amber',
    subLabel: 'Yet to be classified for GST working paper',
    keywords: 'pending todo unreviewed blank check'
  },
  {
    value: 'Sales receipt',
    label: 'Sales receipt',
    badge: 'GSTR-1',
    category: 'Outward / Sales',
    tone: 'indigo',
    subLabel: 'Taxable domestic customer receipt / outward supply',
    keywords: 'customer receipt outward gstr1 sales revenue'
  },
  {
    value: 'Export / Zero-rated receipt (LUT / IGST)',
    label: 'Export / Zero-rated receipt (LUT / IGST)',
    badge: 'LUT / 0%',
    category: 'Outward / Sales',
    tone: 'indigo',
    subLabel: 'Export of goods/services under LUT or IGST refund',
    keywords: 'export forex zero rated lut shipping bill'
  },
  {
    value: 'Advance received from customer',
    label: 'Advance received from customer',
    badge: 'Advance',
    category: 'Outward / Sales',
    tone: 'teal',
    subLabel: 'Customer advance receipt before final tax invoice',
    keywords: 'customer advance booking token receipt'
  },
  {
    value: 'Purchase: ITC to verify',
    label: 'Purchase: ITC to verify',
    badge: 'ITC',
    category: 'Inward / ITC',
    tone: 'emerald',
    subLabel: 'Raw material, packing, or eligible vendor expense ITC',
    keywords: 'purchase po expense input tax credit gstr2b vendor'
  },
  {
    value: 'Asset / Capital Goods (ITC to verify)',
    label: 'Asset / Capital Goods (ITC to verify)',
    badge: 'Capex ITC',
    category: 'Inward / ITC',
    tone: 'emerald',
    subLabel: 'Plant, machinery, equipment, or fixed asset purchase ITC',
    keywords: 'asset po machinery equipment mould capex capital goods'
  },
  {
    value: 'Import / BOE IGST (ITC to verify)',
    label: 'Import / BOE IGST (ITC to verify)',
    badge: 'BOE IGST',
    category: 'Inward / ITC',
    tone: 'emerald',
    subLabel: 'Bill of Entry IGST & customs duty paid on imports',
    keywords: 'import customs boe bill of entry igst duty'
  },
  {
    value: 'Reverse charge check',
    label: 'Reverse charge check',
    badge: 'RCM',
    category: 'Inward / ITC',
    tone: 'violet',
    subLabel: 'GTA freight, advocate, import of services (9(3)/9(4))',
    keywords: 'rcm reverse charge gta freight legal advocate'
  },
  {
    value: 'Advance paid to supplier',
    label: 'Advance paid to supplier',
    badge: 'Supplier Adv',
    category: 'Inward / ITC',
    tone: 'teal',
    subLabel: 'Supplier advance — ITC allowed upon invoice & goods receipt',
    keywords: 'advance supplier vendor pre-payment po advance'
  },
  {
    value: 'Composition / Unregistered supplier (No ITC)',
    label: 'Composition / Unregistered supplier (No ITC)',
    badge: 'No ITC',
    category: 'No ITC / Blocked',
    tone: 'slate',
    subLabel: 'Bill of supply / unregistered vendor (zero ITC)',
    keywords: 'composition unregistered urd bill of supply no itc'
  },
  {
    value: 'ITC blocked / not eligible',
    label: 'ITC blocked / not eligible',
    badge: 'Sec 17(5)',
    category: 'No ITC / Blocked',
    tone: 'rose',
    subLabel: 'Blocked credit under Section 17(5) (food, motor car, etc.)',
    keywords: 'blocked 17 5 ineligible food motor car fuel club'
  },
  {
    value: 'Supplier refund / Purchase return (Dr Note)',
    label: 'Supplier refund / Purchase return (Dr Note)',
    badge: 'Dr Note',
    category: 'Returns & Notes',
    tone: 'violet',
    subLabel: 'ITC reversal / credit adjustment against supplier debit note',
    keywords: 'debit note dr note purchase return supplier refund reversal'
  },
  {
    value: 'Customer refund / Sales return (Cr Note)',
    label: 'Customer refund / Sales return (Cr Note)',
    badge: 'Cr Note',
    category: 'Returns & Notes',
    tone: 'violet',
    subLabel: 'Outward liability adjustment against customer credit note',
    keywords: 'credit note cr note sales return customer refund'
  },
  {
    value: 'Salary / Wages / Payroll (Schedule III)',
    label: 'Salary / Wages / Payroll (Schedule III)',
    badge: 'Sch III',
    category: 'Non-GST & Statutory',
    tone: 'slate',
    subLabel: 'Staff salary, labour wages, PF / ESIC — out of GST scope',
    keywords: 'salary wages payroll staff pf esic employee schedule 3'
  },
  {
    value: 'Government fee / tax',
    label: 'Government fee / tax',
    badge: 'Challan / Tax',
    category: 'Non-GST & Statutory',
    tone: 'amber',
    subLabel: 'PMT-06 GST challan, TDS, ROC, municipal or statutory fees',
    keywords: 'government challan pmt06 tds income tax roc stamp duty'
  },
  {
    value: 'Exempt / Non-GST',
    label: 'Exempt / Non-GST',
    badge: 'Exempt',
    category: 'Non-GST & Statutory',
    tone: 'slate',
    subLabel: '0% exempt goods, electricity bill, diesel/petrol, interest',
    keywords: 'exempt nil rated non gst diesel petrol electricity interest'
  },
  {
    value: 'Not a supply (capital / loan / own transfer)',
    label: 'Not a supply (capital / loan / own transfer)',
    badge: 'Contra / Loan',
    category: 'Non-GST & Statutory',
    tone: 'slate',
    subLabel: 'Self bank transfer, EMI principal, director loan or capital',
    keywords: 'contra self own transfer loan emi director capital'
  }
];

export const GSTR2B_MATCH_OPTIONS = [
  'Not Checked',
  'Yes',
  'No',
  'Mismatch (Amt / GSTIN)',
  'Deferred to Next Period'
];

export const GSTR2B_OPTION_ITEMS = [
  { value: 'Not Checked', label: 'Not Checked', badge: 'Pending', tone: 'slate', subLabel: 'Yet to reconcile against GSTR-2B' },
  { value: 'Yes', label: 'Yes', badge: 'Matched', tone: 'emerald', subLabel: 'Verified & available in GSTR-2B' },
  { value: 'No', label: 'No', badge: 'Missing', tone: 'rose', subLabel: 'Not appearing in GSTR-2B — follow up with vendor' },
  { value: 'Mismatch (Amt / GSTIN)', label: 'Mismatch (Amt / GSTIN)', badge: 'Mismatch', tone: 'amber', subLabel: 'Tax amount, invoice no, or GSTIN differs' },
  { value: 'Deferred to Next Period', label: 'Deferred to Next Period', badge: 'Deferred', tone: 'indigo', subLabel: 'Claim deferred to next return period' }
];

export const IMS_STATUS_OPTION_ITEMS = [
  { value: 'Pending', label: 'Pending', badge: 'Open', tone: 'amber', subLabel: 'No IMS action taken yet' },
  { value: 'Accepted', label: 'Accepted', badge: 'Accepted', tone: 'emerald', subLabel: 'Invoice accepted for eligible ITC' },
  { value: 'Rejected', label: 'Rejected', badge: 'Rejected', tone: 'rose', subLabel: 'Incorrect / duplicate invoice rejected' },
  { value: 'Not Applicable', label: 'Not Applicable', badge: 'N/A', tone: 'slate', subLabel: 'Outward / Non-GST / Schedule III entry' }
];

export const MONTHS_LIST = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatINRBank(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(num);
}

/**
 * Format YYYY-MM-DD (or date string) cleanly to 30-Apr-2026 without timezone shift
 */
export function formatBankDisplayDate(val) {
  if (!val) return '—';
  const s = String(val).trim();
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const yr = isoMatch[1];
    const mo = parseInt(isoMatch[2], 10);
    const dy = isoMatch[3];
    if (mo >= 1 && mo <= 12) {
      return `${dy}-${SHORT_MONTHS[mo - 1]}-${yr}`;
    }
  }
  return s;
}

/**
 * Derive Month & Financial Year (e.g. April, 26-27) from YYYY-MM-DD
 */
export function deriveMonthAndFY(isoDate) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { month: '', finYear: '' };
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const month = MONTHS_LIST[mo - 1] || '';
  const fyStart = mo >= 4 ? y : y - 1;
  return {
    month,
    finYear: `${String(fyStart).slice(-2)}-${String(fyStart + 1).slice(-2)}`
  };
}

/**
 * Live GSTIN format & Mod-36 checksum validation
 */
export function validateGstinClient(gstin) {
  if (!gstin || !String(gstin).trim()) return { valid: true, isBlank: true, cleaned: '' };
  const clean = String(gstin).trim().toUpperCase();
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(clean)) {
    return { valid: false, isBlank: false, cleaned: clean, error: 'Expected 15-character GSTIN (e.g. 33AABCU9603R1ZM)' };
  }
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const code = chars.indexOf(clean[i]);
    if (code === -1) return { valid: false, isBlank: false, cleaned: clean, error: 'Invalid character in GSTIN' };
    const prod = code * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(prod / 36) + (prod % 36);
  }
  const expected = chars[(36 - (sum % 36)) % 36];
  if (clean[14] !== expected) {
    return { valid: false, isBlank: false, cleaned: clean, error: `Invalid check digit (expected ${expected}, got ${clean[14]})` };
  }
  return { valid: true, isBlank: false, cleaned: clean };
}

/**
 * Trigger authenticated file download via axios blob (Excel, JSON, CSV, PDF).
 */
export async function downloadAuthenticatedFile(
  url,
  fallbackFilename,
  mimeType = 'application/octet-stream'
) {
  const res = await api.get(url, { responseType: 'blob' });
  const disposition = res.headers?.['content-disposition'] || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;

  const blob = new Blob([res.data], { type: mimeType });
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(objUrl);
}

/**
 * Trigger authenticated Excel download via axios blob
 */
export async function downloadAuthenticatedExcel(url, fallbackFilename) {
  return downloadAuthenticatedFile(
    url,
    fallbackFilename,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
}
