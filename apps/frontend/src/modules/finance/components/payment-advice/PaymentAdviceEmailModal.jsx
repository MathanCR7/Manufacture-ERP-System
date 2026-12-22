import { useState } from 'react';
import { X, Mail, Send, Loader2, FileText, AlertTriangle } from 'lucide-react';
import { formatINR } from '@/utils/financeFormatters';
import { formatBankDisplayDate } from '../bank-statement/bankStatementHelpers';
import SearchableSelect from '@/components/ui/SearchableSelect';

/**
 * Interactive Modal to dispatch Payment / Receipt / Refund Advice PDF
 * directly to a Supplier or Customer email address from master data.
 */
export default function PaymentAdviceEmailModal({
  advice,
  sending = false,
  error = '',
  onClose,
  onSend,
}) {
  const [toEmail, setToEmail] = useState(advice?.partyEmail || '');
  const [ccEmails, setCcEmails] = useState('');
  const [copyType, setCopyType] = useState(advice?.printCount > 0 ? 'DUPLICATE' : 'ORIGINAL');
  const [subject, setSubject] = useState(
    advice
      ? `${advice.adviceTitle} #${advice.adviceNo} (${formatINR(advice.netAmount)})`
      : ''
  );
  const [message, setMessage] = useState(
    advice
      ? `Please find attached our official ${String(advice.adviceTitle || 'Payment Advice').toLowerCase()} (#${advice.adviceNo}, Voucher ${advice.voucherNo}) dated ${formatBankDisplayDate(advice.adviceDate)} with complete document settlement details.`
      : ''
  );

  if (!advice) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!toEmail.trim() || sending) return;
    onSend?.({
      adviceId: advice.id,
      toEmail: toEmail.trim(),
      ccEmails: ccEmails.trim(),
      subject: subject.trim(),
      message: message.trim(),
      copyType,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-2xs flex items-center justify-center p-3"
      onClick={() => !sending && onClose?.()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 shadow-2xl overflow-hidden"
      >
        <header className="px-4 py-3 bg-[#111A36] dark:bg-slate-950 text-white flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2">
            <Mail className="w-4 h-4 text-emerald-300 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-black truncate">
                Email {advice.adviceTitle} PDF
              </h3>
              <p className="text-[11px] text-slate-300 font-mono truncate">
                Advice #{advice.adviceNo} • {advice.partyName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
          {error && (
            <div className="p-2.5 rounded-xl bg-[#FDECEC] dark:bg-rose-500/15 border border-[#B4232F]/30 text-[#B4232F] dark:text-rose-300 font-semibold">
              {error}
            </div>
          )}

          {!advice.partyEmail && (
            <div className="p-2.5 rounded-xl bg-[#FEF4E6] dark:bg-amber-950/30 border border-[#8A5300]/30 text-[#8A5300] dark:text-amber-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                No email saved in <strong>{advice.partyType}</strong> master for {advice.partyName}. Enter the recipient email below to send &amp; save.
              </span>
            </div>
          )}

          <div className="rounded-xl bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#E3E8F0] dark:border-slate-800 p-2.5 flex flex-wrap items-center justify-between gap-2 font-mono">
            <span>Net: <strong className="text-[#087A55] dark:text-emerald-400">{formatINR(advice.netAmount)}</strong></span>
            <span>Mode: <strong>{advice.paymentMode}</strong></span>
            <span>Ref: <strong>{advice.referenceNo || 'N/A'}</strong></span>
          </div>

          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
              Recipient Email ({advice.partyType === 'CUSTOMER' ? 'Customer' : 'Supplier'} Data) *
            </label>
            <input
              required
              type="email"
              value={toEmail}
              onChange={(e) => setToEmail(e.target.value)}
              placeholder="party@company.com"
              className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">CC Emails (Optional)</label>
              <input
                type="text"
                value={ccEmails}
                onChange={(e) => setCcEmails(e.target.value)}
                placeholder="accounts@company.com, cfo@..."
                className="w-full h-8.5 px-3 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">PDF Stamp Copy</label>
              <SearchableSelect
                value={copyType}
                onChange={(e) => setCopyType(e.target.value)}
                className="w-full h-8.5 px-2.5 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
              >
                <option value="ORIGINAL">Original for Recipient</option>
                <option value="DUPLICATE">Duplicate Copy</option>
              </SearchableSelect>
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Email Subject</label>
            <input
              required
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full h-8.5 px-3 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Email Cover Message</label>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full p-2.5 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E3E8F0] dark:border-slate-800">
            <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-[#3646C9]" /> Attaches PDF ({advice.seriesCode}_{advice.adviceNo}.pdf)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={sending}
                onClick={onClose}
                className="h-8.5 px-3.5 rounded-xl border border-[#CBD5E1] dark:border-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sending || !toEmail.trim()}
                className="h-8.5 px-4 rounded-xl bg-[#087A55] hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>Send Email with PDF</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
