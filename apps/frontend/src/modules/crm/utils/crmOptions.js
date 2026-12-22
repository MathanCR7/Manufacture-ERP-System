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

export const resolveMediaUrl = (url) => {
  if (!url) return null;
  if (/^https?:\/\//i.test(url) || url.startsWith('data:')) return url;
  if (url.startsWith('/api/')) return url;
  if (url.startsWith('/uploads/')) return `/api${url}`;
  return url;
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
