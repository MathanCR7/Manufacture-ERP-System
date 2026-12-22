import { api } from '@/lib/axios';

export const SALUTATIONS = ['-None-', 'Mr.', 'Mrs.', 'Ms.', 'Dr.', 'Prof.'];

export const DEFAULT_LEAD_SOURCES = [
  '-None-',
  'Advertisement',
  'Cold Call',
  'Employee Referral',
  'External Referral',
  'Online Store',
  'Partner',
  'Public Relations',
  'Sales Email Alias',
  'Seminar Partner',
  'Internal Seminar',
  'Trade Show',
  'Trade fair',
  'Web Download',
  'Web Research',
  'Website',
  'Referral',
  'Portal',
  'Chat',
];

export const DEFAULT_INDUSTRIES = [
  '-None-',
  'Pumps',
  'Valves',
  'Automotive',
  'Agriculture',
  'Food & Dairy',
  'Cold Chain',
  'ASP (Application Service Provider)',
  'Data/Telecom OEM',
  'ERP (Enterprise Resource Planning)',
  'Government/Military',
  'Large Enterprise',
  'Management ISV',
  'Manufacturing',
  'MSP (Management Service Provider)',
  'Network Equipment Enterprise',
  'Optical Networking',
  'Service Provider',
  'Small/Medium Enterprise',
  'Storage Equipment',
  'System Integrator',
  'Wireless Industry',
  'Other',
];

export const LEAD_STATUS_OPTIONS = [
  '-None-',
  'New',
  'Contacted',
  'Attempted to Contact',
  'Contact in Future',
  'Pre-Qualified',
  'Qualified',
  'Not Qualified',
  'Junk Lead',
  'Lost Lead',
  'Dropped',
  'Converted',
];

export const LEAD_RATING_OPTIONS = [
  '-None-',
  'Acquired',
  'Active',
  'Hot',
  'Warm',
  'Cold',
  'Market Failed',
  'Project Cancelled',
  'Shut Down',
];

export const ACCOUNT_RATING_OPTIONS = [
  '-None-',
  'Acquired',
  'Active',
  'Market Failed',
  'Project Cancelled',
  'Shut Down',
];

export const ACCOUNT_TYPE_OPTIONS = [
  '-None-',
  'Analyst',
  'Competitor',
  'Customer',
  'Distributor',
  'Integrator',
  'Investor',
  'Other',
  'Partner',
  'Press',
  'Prospect',
  'Reseller',
  'Supplier',
];

export const ACCOUNT_OWNERSHIP_OPTIONS = [
  '-None-',
  'Other',
  'Private',
  'Public',
  'Subsidiary',
  'Partnership',
  'Government',
  'Privately Held',
  'Public Company',
];

export const TASK_STATUS_OPTIONS = [
  'Not Started',
  'Deferred',
  'In Progress',
  'Completed',
  'Waiting for input',
];

export const TASK_PRIORITY_OPTIONS = [
  'Highest',
  'High',
  'Normal',
  'Low',
  'Lowest',
];

export const MEETING_VENUE_OPTIONS = [
  'Client location',
  'Online',
  'Offline',
  'In-office',
];

export const CALL_TYPE_OPTIONS = ['Outbound', 'Inbound', 'Missed'];

export const CALL_STATUS_OPTIONS = ['Scheduled', 'Completed', 'Overdue', 'Missed', 'Cancelled'];

export const CALL_PURPOSE_OPTIONS = [
  '-None-',
  'Prospecting',
  'Administrative',
  'Negotiation',
  'Demo',
  'Project',
  'Desk',
  'Follow-up',
  'Payment Reminder',
  'Quality Issue',
];

export const REMINDER_OPTIONS = [
  { label: 'None', minutes: '' },
  { label: 'At time of event', minutes: 0 },
  { label: '5 minutes before', minutes: 5 },
  { label: '10 minutes before', minutes: 10 },
  { label: '15 minutes before', minutes: 15 },
  { label: '30 minutes before', minutes: 30 },
  { label: '1 hour before', minutes: 60 },
  { label: '2 hours before', minutes: 120 },
  { label: '1 day before', minutes: 1440 },
];

export const NAME_ENTITY_TYPES = ['Contact', 'Lead'];

export const RELATED_ENTITY_TYPES = [
  'Account',
  'Customer',
  'Vendor',
  'Opportunity',
  'Enquiry',
  'Quotation',
  'Sales Order',
  'Case',
  'Production Orders',
  'Bill of Materials',
  'Production Batches',
  'Quality Checks',
  'Distributors',
];

export const TIME_SLOTS_15 = (() => {
  const slots = [];
  for (let h = 0; h < 24; h += 1) {
    for (let m = 0; m < 60; m += 15) {
      const hour12 = h % 12 === 0 ? 12 : h % 12;
      const ampm = h < 12 ? 'AM' : 'PM';
      const label = `${String(hour12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`;
      const value = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      slots.push({ label, value });
    }
  }
  return slots;
})();

export const formatDateTimeIST = (val, allDay = false) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  if (allDay) {
    return d.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  const datePart = d.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });
  const timePart = d.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
  return `${datePart} ${timePart}`;
};

export const resolveMediaUrl = (url) => {
  if (!url) return null;
  const s = String(url).trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s) || s.startsWith('data:') || s.startsWith('blob:')) return s;

  const base = String(api?.defaults?.baseURL || '/api').replace(/\/+$/, '');
  const origin = /^https?:\/\//i.test(base)
    ? base.replace(/\/api$/i, '')
    : '';

  if (s.startsWith('/api/')) return origin ? `${origin}${s}` : s;
  if (s.startsWith('/uploads/')) return origin ? `${origin}/api${s}` : `/api${s}`;
  if (s.startsWith('uploads/')) return origin ? `${origin}/api/${s}` : `/api/${s}`;
  return s;
};

export const formatAddressSummary = (addr = {}) => {
  if (addr.addressLine) return addr.addressLine;
  return [addr.flatNo, addr.street, addr.city, addr.state, addr.zipCode, addr.country]
    .filter(Boolean)
    .join(', ');
};

export const mergeUniqueOptions = (primary = [], extras = []) => {
  const seen = new Set();
  const out = [];
  for (const raw of [...primary, ...extras]) {
    const val = String(raw || '').trim();
    if (!val) continue;
    const key = val.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(val);
    }
  }
  return out;
};
