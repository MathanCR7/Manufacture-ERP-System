/**
 * Shared frontend formatters & status descriptors for RM Quotation email delivery
 * status, timestamps, SMTP acknowledgement IDs, and summary chips.
 */

export function getSupplierMailBadgeMeta(emailDelivery = {}) {
  const status = String(emailDelivery?.status || 'NOT_LOGGED').toUpperCase();
  if (status === 'SENT') {
    return {
      status,
      label: 'Mail Sent',
      shortLabel: 'Sent',
      badgeClass:
        'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
      dotClass: 'bg-emerald-500',
      isDelivered: true,
    };
  }
  if (status === 'FAILED') {
    return {
      status,
      label: 'Send Failed',
      shortLabel: 'Failed',
      badgeClass:
        'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
      dotClass: 'bg-rose-500',
      isDelivered: false,
    };
  }
  if (status === 'SKIPPED') {
    return {
      status,
      label: 'Skipped (No Email)',
      shortLabel: 'No Email',
      badgeClass:
        'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
      dotClass: 'bg-amber-500',
      isDelivered: false,
    };
  }
  return {
    status: 'NOT_LOGGED',
    label: 'Not Sent / Unlogged',
    shortLabel: 'Not Sent',
    badgeClass:
      'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    dotClass: 'bg-slate-400',
    isDelivered: false,
  };
}

export function getQuotationMailSummaryMeta(emailSummary = {}, totalSentFallback = 0) {
  const total = Number(emailSummary?.totalSuppliers ?? totalSentFallback ?? 0);
  const sent = Number(emailSummary?.sentCount ?? 0);
  const failed = Number(emailSummary?.failedCount ?? 0);
  const skipped = Number(emailSummary?.skippedCount ?? 0);
  const overall = String(emailSummary?.overallStatus || 'NOT_LOGGED').toUpperCase();

  if (overall === 'ALL_SENT' && total > 0) {
    return {
      overall,
      label: `${sent}/${total} Mail Sent`,
      badgeClass:
        'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
      dotClass: 'bg-emerald-500',
      isDelivered: true,
    };
  }
  if (overall === 'PARTIAL_SENT') {
    return {
      overall,
      label: `${sent}/${total} Sent`,
      badgeClass:
        'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
      dotClass: 'bg-amber-500',
      isDelivered: true,
    };
  }
  if (overall === 'FAILED' || failed > 0) {
    return {
      overall: 'FAILED',
      label: `${failed}/${total} Failed`,
      badgeClass:
        'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
      dotClass: 'bg-rose-500',
      isDelivered: false,
    };
  }
  if (overall === 'SKIPPED' || skipped > 0) {
    return {
      overall: 'SKIPPED',
      label: 'Email Missing',
      badgeClass:
        'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
      dotClass: 'bg-amber-500',
      isDelivered: false,
    };
  }
  return {
    overall: 'NOT_LOGGED',
    label: `0/${total} Not Sent`,
    badgeClass:
      'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    dotClass: 'bg-slate-400',
    isDelivered: false,
  };
}

export function formatMailTimestamp(val, includeSeconds = true) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
    hour12: true,
  });
}

export function formatCompactAckId(messageId, logId) {
  const raw = String(messageId || logId || '').trim();
  if (!raw) return '—';
  const cleaned = raw.replace(/^<|>$/g, '');
  if (cleaned.length <= 18) return cleaned;
  return `${cleaned.slice(0, 10)}…${cleaned.slice(-6)}`;
}

export function escapeHtmlText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatTriggerLabel(triggerType) {
  switch (String(triggerType || '').toUpperCase()) {
    case 'INITIAL_REQUEST':
      return 'Initial Request';
    case 'RESEND_LINK':
      return 'Manual Resend';
    case 'APPROVE_RESUBMISSION':
      return 'Resubmission Approved';
    default:
      return 'RFQ Dispatch';
  }
}
