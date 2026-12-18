import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  X,
  Mail,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Copy,
  Check,
  Send,
  Monitor,
  Smartphone,
  FileCode2,
  FileText,
  RefreshCw,
  ExternalLink,
  Hash,
  ShieldCheck,
  History,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { Button } from '@/components/ui/button';
import {
  getSupplierMailBadgeMeta,
  formatMailTimestamp,
  formatTriggerLabel,
} from '@/utils/rmQuotationMailUtils';

export default function RMQuotationEmailPreviewModal({
  quotation,
  initialSupplierId = null,
  onClose,
  onResendSupplier,
  resendingSupplierId = null,
}) {
  const [selectedSupplierId, setSelectedSupplierId] = useState(initialSupplierId);
  const [viewMode, setViewMode] = useState('HTML'); // 'HTML' | 'TEXT'
  const [deviceWidth, setDeviceWidth] = useState('DESKTOP'); // 'DESKTOP' | 'MOBILE'
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    setSelectedSupplierId(initialSupplierId);
  }, [initialSupplierId, quotation?.id]);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['rmQuotationEmailPreview', quotation?.id],
    queryFn: async () => {
      const res = await api.get(`/rm-quotations/${quotation.id}/email-preview`);
      return res.data?.data || null;
    },
    enabled: Boolean(quotation?.id),
  });

  if (!quotation) return null;

  const previews = Array.isArray(data?.previews) ? data.previews : [];
  const activePreview =
    previews.find((p) => p.supplierId === selectedSupplierId) || previews[0] || null;
  const delivery = activePreview?.emailDelivery || {};
  const badgeMeta = getSupplierMailBadgeMeta(delivery);
  const attempts = Array.isArray(delivery.attempts) ? delivery.attempts : [];

  const handleCopy = async (key, text) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(String(text));
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch (_) {}
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[94vh] flex flex-col rounded-2xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        {/* TOP HEADER */}
        <header className="shrink-0 bg-gradient-to-r from-slate-900 via-indigo-950 to-purple-950 px-4 sm:px-6 py-3.5 sm:py-4 text-white flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-3">
            <div className="p-2 rounded-xl bg-white/10 border border-white/20 shrink-0">
              <Mail className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-extrabold tracking-tight truncate">
                  Mail Preview &amp; Delivery Acknowledgement
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-white/15 text-[10px] sm:text-[11px] font-mono font-bold text-indigo-100">
                  {quotation.quotationNo}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 truncate mt-0.5">
                Inspect exact sent HTML layout, SMTP send status, timestamp, and acknowledgement ID.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
            aria-label="Close mail preview"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </header>

        {/* SUPPLIER SWITCHER */}
        {previews.length > 0 && (
          <div className="shrink-0 px-4 sm:px-6 py-2.5 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              {previews.map((p) => {
                const isActive = activePreview?.supplierId === p.supplierId;
                const supBadge = getSupplierMailBadgeMeta(p.emailDelivery);
                return (
                  <button
                    key={p.supplierId}
                    type="button"
                    onClick={() => setSelectedSupplierId(p.supplierId)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                      isActive
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isActive ? 'bg-white' : supBadge.dotClass
                      }`}
                    />
                    <span className="truncate max-w-[160px]">{p.supplierName}</span>
                    <span
                      className={`text-[9.5px] px-1.5 py-0.2 rounded-full ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      {supBadge.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setViewMode('HTML')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                    viewMode === 'HTML'
                      ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span>HTML Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('TEXT')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                    viewMode === 'TEXT'
                      ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Plain Text</span>
                </button>
              </div>

              {viewMode === 'HTML' && (
                <div className="hidden sm:inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => setDeviceWidth('DESKTOP')}
                    title="Desktop Email Width"
                    className={`p-1.5 rounded-lg cursor-pointer ${
                      deviceWidth === 'DESKTOP'
                        ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeviceWidth('MOBILE')}
                    title="Mobile Email Width (390px)"
                    className={`p-1.5 rounded-lg cursor-pointer ${
                      deviceWidth === 'MOBILE'
                        ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SCROLLABLE BODY */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4 bg-slate-100/70 dark:bg-slate-950/60">
          {isLoading ? (
            <div className="py-16 text-center text-slate-500 space-y-2">
              <RefreshCw className="w-7 h-7 animate-spin text-indigo-500 mx-auto" />
              <p className="text-xs font-semibold">Loading email delivery status &amp; preview...</p>
            </div>
          ) : isError ? (
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center justify-between gap-3">
              <span>{error?.response?.data?.message || error?.message || 'Failed to load email preview.'}</span>
              <Button size="sm" variant="outline" onClick={() => refetch()}>
                Retry
              </Button>
            </div>
          ) : !activePreview ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No supplier recipients configured for this quotation.
            </div>
          ) : (
            <>
              {/* DELIVERY & ACKNOWLEDGEMENT PROOF CARD */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-extrabold border ${badgeMeta.badgeClass}`}
                    >
                      {badgeMeta.isDelivered ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      )}
                      <span>{badgeMeta.label}</span>
                    </span>
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      To: {activePreview.supplierName}
                    </span>
                    <span className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded-lg border border-indigo-200/70 dark:border-indigo-800/70">
                      {activePreview.supplierEmail}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>
                      {delivery.sentAt
                        ? `Sent: ${formatMailTimestamp(delivery.sentAt)}`
                        : delivery.lastAttemptAt
                        ? `Attempted: ${formatMailTimestamp(delivery.lastAttemptAt)}`
                        : 'No SMTP dispatch recorded'}
                    </span>
                  </div>
                </div>

                {/* STRUCTURED ACKNOWLEDGEMENT GRID */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px]">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400">Sent Timestamp</div>
                    <div className="font-mono font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                      {delivery.sentAt
                        ? formatMailTimestamp(delivery.sentAt)
                        : delivery.lastAttemptAt
                        ? formatMailTimestamp(delivery.lastAttemptAt)
                        : 'Not Sent'}
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center justify-between">
                      <span>Dispatch Log ID</span>
                      {delivery.logId && (
                        <button
                          type="button"
                          onClick={() => handleCopy('logId', delivery.logId)}
                          className="text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          {copiedKey === 'logId' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedKey === 'logId' ? 'Copied' : 'Copy'}</span>
                        </button>
                      )}
                    </div>
                    <div
                      className="font-mono font-bold text-slate-800 dark:text-slate-200 mt-0.5 truncate"
                      title={delivery.logId || 'No dispatch log record'}
                    >
                      {delivery.logId || '—'}
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center justify-between">
                      <span>SMTP Message ID</span>
                      {delivery.messageId && (
                        <button
                          type="button"
                          onClick={() => handleCopy('messageId', delivery.messageId)}
                          className="text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          {copiedKey === 'messageId' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedKey === 'messageId' ? 'Copied' : 'Copy'}</span>
                        </button>
                      )}
                    </div>
                    <div
                      className="font-mono font-bold text-indigo-700 dark:text-indigo-300 mt-0.5 truncate"
                      title={delivery.messageId || 'Not available'}
                    >
                      {delivery.messageId || '—'}
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400">SMTP Acknowledgement</div>
                    <div
                      className="font-mono font-semibold text-slate-700 dark:text-slate-300 mt-0.5 truncate"
                      title={delivery.smtpResponse || delivery.errorMessage || ''}
                    >
                      {delivery.smtpResponse
                        ? delivery.smtpResponse
                        : delivery.errorMessage
                        ? `Error: ${delivery.errorMessage}`
                        : delivery.status === 'NOT_LOGGED'
                        ? 'Awaiting Dispatch / Retry'
                        : '—'}
                    </div>
                  </div>
                </div>

                {delivery.errorMessage && (
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                    Delivery Failure Reason: {delivery.errorMessage}
                  </div>
                )}

                {delivery.status === 'NOT_LOGGED' && (
                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      No SMTP delivery log was recorded for this quotation request. Preview the message below and click &ldquo;Send Mail Now&rdquo; to dispatch and record its Message ID.
                    </span>
                  </div>
                )}

                {/* SUBJECT LINE & SECURE LINK BAR */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                  <div className="min-w-0 truncate text-slate-600 dark:text-slate-300">
                    <span className="font-bold text-slate-400 uppercase mr-1.5">Subject:</span>
                    <span className="font-bold">{delivery.subject || activePreview.subject}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopy('linkUrl', activePreview.linkUrl)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                    >
                      {copiedKey === 'linkUrl' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'linkUrl' ? 'Link Copied' : 'Copy Quote Link'}</span>
                    </button>
                    <a
                      href={activePreview.linkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold hover:underline"
                    >
                      <span>Open Form</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </div>

              {/* ACTUAL EMAIL PREVIEW FRAME */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
                {viewMode === 'HTML' ? (
                  <div className="flex justify-center bg-slate-200/70 dark:bg-slate-950 p-2 sm:p-4">
                    <div
                      className={`bg-white rounded-xl shadow-md border border-slate-200 overflow-hidden transition-all duration-200 ${
                        deviceWidth === 'MOBILE' ? 'w-[390px] max-w-full' : 'w-full'
                      }`}
                    >
                      <iframe
                        title={`Email preview for ${activePreview.supplierName}`}
                        srcDoc={activePreview.htmlBody}
                        sandbox=""
                        className="w-full h-[540px] border-0 bg-white"
                      />
                    </div>
                  </div>
                ) : (
                  <pre className="p-4 sm:p-5 text-xs font-mono whitespace-pre-wrap break-words text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 max-h-[540px] overflow-y-auto leading-relaxed">
                    {activePreview.textBody}
                  </pre>
                )}
              </div>

              {/* DISPATCH HISTORY TIMELINE */}
              {attempts.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    <History className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Email Dispatch Log History ({attempts.length})</span>
                  </div>
                  <div className="space-y-2">
                    {attempts.map((att) => {
                      const attBadge = getSupplierMailBadgeMeta({ status: att.status });
                      return (
                        <div
                          key={att.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 flex-wrap min-w-0">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${attBadge.badgeClass}`}>
                              {attBadge.label}
                            </span>
                            <span className="font-semibold text-slate-700 dark:text-slate-300">
                              {formatTriggerLabel(att.triggerType)}
                            </span>
                            <span className="font-mono text-slate-500">{att.recipient}</span>
                            {att.messageId && (
                              <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1">
                                <Hash className="w-3 h-3" />
                                {att.messageId}
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[10.5px] text-slate-500 shrink-0">
                            {formatMailTimestamp(att.createdAt)}
                          </div>
                          {att.errorMessage && (
                            <div className="w-full text-[10.5px] text-rose-600 dark:text-rose-400 font-medium">
                              {att.errorMessage}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* MODAL FOOTER */}
        <footer className="shrink-0 px-4 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Preview renders the exact HTML payload dispatched to supplier inbox.</span>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {activePreview && onResendSupplier && quotation.status !== 'CONVERTED' && (
              <Button
                type="button"
                disabled={resendingSupplierId === activePreview.supplierId}
                onClick={async () => {
                  await onResendSupplier(quotation.id, activePreview.supplierId);
                  await refetch();
                }}
                className="bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-bold text-xs rounded-xl px-4 h-9 flex items-center gap-1.5 cursor-pointer"
              >
                {resendingSupplierId === activePreview.supplierId ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Sending...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {delivery.status === 'SENT' ? 'Re-send Mail' : 'Send Mail Now'}
                    </span>
                  </>
                )}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="rounded-xl text-xs h-9 px-4 cursor-pointer"
            >
              Close
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
