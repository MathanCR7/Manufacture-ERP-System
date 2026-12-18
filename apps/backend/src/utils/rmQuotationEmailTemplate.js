/**
 * Shared RM Quotation Email Builder, Delivery Status Summarizer, and Log Meta Parser.
 * Used identically by outbound email dispatch (`communication.js`), quotation controllers,
 * and the Mail Preview API so rendered previews match dispatched emails 1:1.
 */

const { sanitizeEmailValue } = require('./emailSanitize');

const ACK_META_PREFIX = '[[RMQ_ACK_META:';
const ACK_META_SUFFIX = ']]';

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeUrlOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const first = rawUrl.split(',')[0].trim().replace(/\/+$/, '');
  if (!first) return '';
  if (/^https?:\/\//i.test(first)) return first;
  return '';
}

function resolvePublicBaseUrl(req = null) {
  const pub = normalizeUrlOrigin(process.env.PUBLIC_APP_URL);
  if (pub && !/localhost|127\.0\.0\.1/i.test(pub)) return pub;

  const front = normalizeUrlOrigin(process.env.FRONTEND_URL);
  if (front && !/localhost|127\.0\.0\.1/i.test(front)) return front;

  if (req && req.headers) {
    const reqOrigin = normalizeUrlOrigin(req.headers.origin);
    if (reqOrigin) return reqOrigin;

    const referer = req.headers.referer;
    if (referer) {
      try {
        const u = new URL(referer);
        if (u.origin && u.origin !== 'null') return u.origin;
      } catch (_) {}
    }
  }

  return pub || front || 'http://localhost:5173';
}

function serializeRMQuotationLogContent(textBody, meta = {}) {
  const baseText = String(textBody || '').trim();
  const cleanMeta = {};
  for (const [k, v] of Object.entries(meta || {})) {
    if (v !== undefined && v !== null && v !== '') {
      cleanMeta[k] = v;
    }
  }
  if (Object.keys(cleanMeta).length === 0) return baseText;
  return `${baseText}\n\n${ACK_META_PREFIX}${JSON.stringify(cleanMeta)}${ACK_META_SUFFIX}`;
}

function parseRMQuotationLogContent(rawContent) {
  const str = String(rawContent || '');
  const idx = str.lastIndexOf(ACK_META_PREFIX);
  if (idx === -1) {
    return { textBody: str, meta: {} };
  }
  const endIdx = str.indexOf(ACK_META_SUFFIX, idx + ACK_META_PREFIX.length);
  if (endIdx === -1) {
    return { textBody: str, meta: {} };
  }
  const jsonStr = str.slice(idx + ACK_META_PREFIX.length, endIdx);
  let meta = {};
  try {
    const parsed = JSON.parse(jsonStr);
    if (parsed && typeof parsed === 'object') meta = parsed;
  } catch (_) {
    meta = {};
  }
  const textBody = str.slice(0, idx).trim();
  return { textBody, meta };
}

function formatIndianDateTime(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function formatIndianDateOnly(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function buildRMQuotationEmailContent({ quotation = {}, supplier = {}, settings = {}, linkUrl = '' }) {
  const companyName = settings?.companyName || 'Leonex';
  const companyAddress = settings?.companyAddress || '';
  const companyGstin = settings?.companyGstin || settings?.taxRegNo || '';
  const companyMobile = settings?.companyMobile || settings?.mobile || '';
  const companyEmail = sanitizeEmailValue(settings?.email || settings?.companyEmail || process.env.SMTP_EMAIL || '');

  const quotationNo = quotation.quotationNo || 'N/A';
  const supplierName = supplier?.name || 'Valued Supplier';
  const requestDateFormatted = formatIndianDateOnly(quotation.quotationDate || quotation.createdAt || new Date());
  const expiryFormatted = formatIndianDateTime(quotation.expiryAt);
  const items = Array.isArray(quotation.items) ? quotation.items : [];

  const subject = `Request for Quotation ${quotationNo} — ${companyName}`;

  const itemsRowsText = items
    .map((item, idx) => {
      const codePart = item.materialCode ? ` [${item.materialCode}]` : '';
      const gstPart = item.gstApplicable === false ? 'Non-GST' : 'GST Applicable';
      return `  ${idx + 1}. ${item.materialName || 'Item'}${codePart} — ${item.quantity} ${item.unit || 'Kg'} (${gstPart})`;
    })
    .join('\n');

  const textBody = `Dear ${supplierName},

${companyName} invites your competitive quotation for the raw materials / items listed below.

QUOTATION REQUEST DETAILS
------------------------------------------
Quotation Ref  : ${quotationNo}
Request Date   : ${requestDateFormatted}
Response Cutoff: ${expiryFormatted}
Total Items    : ${items.length}

ITEMS REQUESTED
------------------------------------------
${itemsRowsText || '  No items specified.'}
${quotation.note ? `\nINSTRUCTIONS / REFERENCE NOTE:\n${quotation.note}\n` : ''}
SUBMIT YOUR QUOTATION ONLINE
------------------------------------------
Click the secure portal link below to enter unit rates, GST %, discount, and freight:
${linkUrl}

This link remains valid until ${expiryFormatted}.

Warm Regards,
${companyName}
${companyAddress ? `${companyAddress}\n` : ''}${companyGstin ? `GSTIN : ${companyGstin}\n` : ''}${companyMobile ? `Phone : ${companyMobile}\n` : ''}${companyEmail ? `Email : ${companyEmail}` : ''}`.trim();

  const tableRowsHtml = items
    .map((item, index) => {
      const isEven = index % 2 === 1;
      const bg = isEven ? '#f8fafc' : '#ffffff';
      const isNonInv = item.itemType === 'NON_INVENTORY';
      const typeLabel = isNonInv ? 'NON-INV' : 'RAW MAT';
      const typeBg = isNonInv ? '#f3e8ff' : '#e0e7ff';
      const typeColor = isNonInv ? '#7e22ce' : '#3730a3';
      const gstYes = item.gstApplicable !== false;
      const gstBg = gstYes ? '#dcfce7' : '#f1f5f9';
      const gstColor = gstYes ? '#15803d' : '#475569';

      return `
        <tr style="background-color: ${bg}; border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 13px 12px; text-align: center; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; font-weight: 700; color: #64748b; vertical-align: top;">
            ${String(index + 1).padStart(2, '0')}
          </td>
          <td style="padding: 13px 14px; vertical-align: top;">
            <div style="font-size: 13.5px; font-weight: 700; color: #0f172a; line-height: 1.35;">
              ${escapeHtml(item.materialName || 'Item')}
            </div>
            <div style="margin-top: 4px; font-size: 11px; color: #64748b; line-height: 1.4;">
              <span style="display: inline-block; background-color: ${typeBg}; color: ${typeColor}; font-weight: 800; font-size: 9.5px; padding: 2px 7px; border-radius: 999px; letter-spacing: 0.4px; margin-right: 6px;">${typeLabel}</span>
              ${item.materialCode ? `<span style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #475569; font-weight: 600;">${escapeHtml(item.materialCode)}</span>` : ''}
              ${item.category ? `<span> &bull; ${escapeHtml(item.category)}</span>` : ''}
            </div>
          </td>
          <td style="padding: 13px 14px; text-align: right; vertical-align: top; white-space: nowrap;">
            <span style="display: inline-block; background-color: #eef2ff; color: #3730a3; border: 1px solid #c7d2fe; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; font-weight: 800; padding: 4px 10px; border-radius: 8px;">
              ${escapeHtml(item.quantity)} ${escapeHtml(item.unit || 'Kg')}
            </span>
          </td>
          <td style="padding: 13px 12px; text-align: center; vertical-align: top;">
            <span style="display: inline-block; background-color: ${gstBg}; color: ${gstColor}; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 999px; white-space: nowrap;">
              ${gstYes ? 'GST Yes' : 'Non-GST'}
            </span>
          </td>
        </tr>
      `;
    })
    .join('');

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #eef2f7; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #eef2f7; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 650px; background-color: #ffffff; border-radius: 20px; overflow: hidden; border: 1px solid #cbd5e1; box-shadow: 0 18px 40px rgba(15, 23, 42, 0.10);">

          <!-- TOP ACCENT BAR -->
          <tr>
            <td style="height: 5px; background: linear-gradient(90deg, #4f46e5 0%, #7c3aed 50%, #0ea5e9 100%); font-size: 0; line-height: 0;">&nbsp;</td>
          </tr>

          <!-- LUXURY HEADER BANNER -->
          <tr>
            <td style="background: linear-gradient(135deg, #0f172a 0%, #1e1b4b 58%, #312e81 100%); padding: 28px 30px 26px 30px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="vertical-align: top;">
                    <div style="display: inline-block; background-color: rgba(99, 102, 241, 0.25); border: 1px solid rgba(165, 180, 252, 0.45); color: #e0e7ff; font-size: 10px; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; padding: 5px 12px; border-radius: 999px; margin-bottom: 12px;">
                      Official RFQ &bull; Supplier Portal
                    </div>
                    <h1 style="margin: 0 0 6px 0; font-size: 24px; font-weight: 800; color: #ffffff; letter-spacing: -0.4px; line-height: 1.2;">
                      Request for Quotation
                    </h1>
                    <p style="margin: 0; font-size: 13px; color: #c7d2fe;">
                      Issued by <strong style="color: #ffffff;">${escapeHtml(companyName)}</strong>${companyGstin ? ` &bull; GSTIN <span style="font-family: monospace; color: #e2e8f0;">${escapeHtml(companyGstin)}</span>` : ''}
                    </p>
                  </td>
                  <td align="right" style="vertical-align: top; padding-left: 12px;">
                    <div style="background-color: rgba(255, 255, 255, 0.10); border: 1px solid rgba(255, 255, 255, 0.22); border-radius: 12px; padding: 10px 14px; text-align: right;">
                      <span style="display: block; font-size: 9.5px; text-transform: uppercase; letter-spacing: 1px; color: #a5b4fc; font-weight: 700;">Reference No</span>
                      <span style="display: block; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 14px; font-weight: 800; color: #ffffff; margin-top: 2px; white-space: nowrap;">
                        ${escapeHtml(quotationNo)}
                      </span>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- GREETING -->
          <tr>
            <td style="padding: 26px 30px 10px 30px;">
              <p style="margin: 0 0 10px 0; font-size: 16px; font-weight: 800; color: #0f172a;">
                Dear ${escapeHtml(supplierName)},
              </p>
              <p style="margin: 0; font-size: 13.5px; color: #475569; line-height: 1.65;">
                <strong style="color: #0f172a;">${escapeHtml(companyName)}</strong> invites your best quotation for the items listed below. Submit your unit price, GST rate, freight, and payment terms directly using your dedicated portal link before the deadline.
              </p>
            </td>
          </tr>

          <!-- KPI METADATA CARDS -->
          <tr>
            <td style="padding: 16px 30px 6px 30px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td width="32%" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 14px; vertical-align: top;">
                    <span style="display: block; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: #64748b;">Request Date</span>
                    <strong style="display: block; font-size: 13px; color: #0f172a; margin-top: 4px; font-family: ui-monospace, monospace;">${escapeHtml(requestDateFormatted)}</strong>
                  </td>
                  <td width="2%">&nbsp;</td>
                  <td width="32%" style="background-color: #eef2ff; border: 1px solid #c7d2fe; border-radius: 12px; padding: 12px 14px; vertical-align: top;">
                    <span style="display: block; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: #4338ca;">Line Items</span>
                    <strong style="display: block; font-size: 13px; color: #312e81; margin-top: 4px; font-family: ui-monospace, monospace;">${items.length} Item${items.length === 1 ? '' : 's'}</strong>
                  </td>
                  <td width="2%">&nbsp;</td>
                  <td width="32%" style="background-color: #fef2f2; border: 1px solid #fecaca; border-radius: 12px; padding: 12px 14px; vertical-align: top;">
                    <span style="display: block; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: #b91c1c;">Quote Deadline</span>
                    <strong style="display: block; font-size: 12.5px; color: #991b1b; margin-top: 4px; font-family: ui-monospace, monospace;">${escapeHtml(expiryFormatted)}</strong>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          ${quotation.note ? `
          <!-- INSTRUCTIONS CALLOUT -->
          <tr>
            <td style="padding: 14px 30px 4px 30px;">
              <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #f59e0b; border-radius: 12px; padding: 12px 16px;">
                <span style="display: block; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.7px; color: #92400e; margin-bottom: 4px;">
                  Buyer Note / Reference Instructions
                </span>
                <div style="font-size: 13px; color: #78350f; line-height: 1.5; font-weight: 600;">
                  ${escapeHtml(quotation.note)}
                </div>
              </div>
            </td>
          </tr>
          ` : ''}

          <!-- MATERIALS REQUESTED TABLE -->
          <tr>
            <td style="padding: 18px 30px 10px 30px;">
              <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.9px; color: #475569; margin-bottom: 10px;">
                Items Requested for Quotation
              </div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse: collapse; border: 1px solid #cbd5e1; border-radius: 12px; overflow: hidden;">
                <thead>
                  <tr style="background-color: #0f172a; color: #ffffff;">
                    <th style="padding: 11px 12px; width: 42px; text-align: center; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px;">#</th>
                    <th style="padding: 11px 14px; text-align: left; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px;">Material / Item Details</th>
                    <th style="padding: 11px 14px; text-align: right; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px;">Required Qty</th>
                    <th style="padding: 11px 12px; text-align: center; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px;">Tax</th>
                  </tr>
                </thead>
                <tbody>
                  ${tableRowsHtml || `<tr><td colspan="4" style="padding: 18px; text-align: center; color: #64748b; font-size: 13px;">No line items specified.</td></tr>`}
                </tbody>
              </table>
            </td>
          </tr>

          <!-- PRIMARY CTA CARD -->
          <tr>
            <td style="padding: 20px 30px 26px 30px;">
              <div style="background: linear-gradient(135deg, #f8fafc 0%, #eef2ff 100%); border: 1px solid #c7d2fe; border-radius: 16px; padding: 22px 20px; text-align: center;">
                <p style="margin: 0 0 14px 0; font-size: 13px; color: #334155; font-weight: 600;">
                  Ready to submit your pricing? Use the button below to access your private vendor form:
                </p>
                <a href="${escapeHtml(linkUrl)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 800; padding: 14px 32px; border-radius: 12px; box-shadow: 0 8px 20px rgba(79, 70, 229, 0.30); letter-spacing: 0.2px;">
                  Submit Your Quotation Online &rarr;
                </a>
                <p style="margin: 14px 0 6px 0; font-size: 11px; color: #64748b;">
                  Or copy and open this secure link in your browser (valid until <strong style="color: #0f172a;">${escapeHtml(expiryFormatted)}</strong>):
                </p>
                <div style="background-color: #ffffff; border: 1px dashed #94a3b8; border-radius: 8px; padding: 8px 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: #4338ca; word-break: break-all;">
                  ${escapeHtml(linkUrl)}
                </div>
              </div>
            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 20px 30px; text-align: center;">
              <strong style="display: block; font-size: 13px; color: #0f172a; margin-bottom: 4px;">${escapeHtml(companyName)}</strong>
              ${companyAddress ? `<span style="display: block; font-size: 11.5px; color: #64748b; line-height: 1.5;">${escapeHtml(companyAddress)}</span>` : ''}
              <div style="margin-top: 6px; font-size: 11px; font-weight: 600; color: #475569;">
                ${companyGstin ? `GSTIN: ${escapeHtml(companyGstin)}` : ''}${companyGstin && companyMobile ? ' &bull; ' : ''}${companyMobile ? `Phone: ${escapeHtml(companyMobile)}` : ''}${(companyGstin || companyMobile) && companyEmail ? ' &bull; ' : ''}${companyEmail ? `Email: ${escapeHtml(companyEmail)}` : ''}
              </div>
              <div style="margin-top: 8px; font-size: 10px; color: #94a3b8;">
                Automated RFQ Dispatch &bull; Ref #${escapeHtml(quotationNo)}
              </div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, textBody, htmlBody };
}

function summarizeSupplierEmailDelivery(supplierRow = {}, logsForQuotation = []) {
  const targetEmail = sanitizeEmailValue(supplierRow.supplierEmail || supplierRow.supplier?.email || '');
  const normalizedTarget = targetEmail.toLowerCase();

  const matchingLogs = (Array.isArray(logsForQuotation) ? logsForQuotation : [])
    .filter((log) => {
      if (log.channel && log.channel !== 'EMAIL') return false;
      const parsed = parseRMQuotationLogContent(log.content);
      const logRecipient = sanitizeEmailValue(log.recipient || '').toLowerCase();
      if (normalizedTarget && logRecipient === normalizedTarget) return true;
      if (parsed.meta?.supplierId && parsed.meta.supplierId === supplierRow.supplierId) return true;
      return false;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const formattedAttempts = matchingLogs.map((log) => {
    const parsed = parseRMQuotationLogContent(log.content);
    return {
      id: log.id,
      status: log.status,
      recipient: log.recipient,
      subject: log.subject || null,
      errorMessage: log.errorMessage || null,
      createdAt: log.createdAt,
      messageId: parsed.meta?.messageId || null,
      smtpResponse: parsed.meta?.smtpResponse || null,
      accepted: Array.isArray(parsed.meta?.accepted) ? parsed.meta.accepted : [],
      rejected: Array.isArray(parsed.meta?.rejected) ? parsed.meta.rejected : [],
      triggerType: parsed.meta?.triggerType || null,
      linkUrl: parsed.meta?.linkUrl || null,
    };
  });

  const latest = formattedAttempts[0] || null;
  const lastSent = formattedAttempts.find((l) => l.status === 'SENT') || null;
  const sentCount = formattedAttempts.filter((l) => l.status === 'SENT').length;

  return {
    recipientEmail: targetEmail || 'N/A',
    hasEmailLog: formattedAttempts.length > 0,
    status: latest ? latest.status : 'NOT_LOGGED',
    lastAttemptAt: latest ? latest.createdAt : null,
    sentAt: lastSent ? lastSent.createdAt : null,
    recordSentAt: supplierRow.sentAt || null,
    logId: latest ? latest.id : null,
    messageId: latest?.messageId || lastSent?.messageId || null,
    smtpResponse: latest?.smtpResponse || lastSent?.smtpResponse || null,
    accepted: latest?.accepted || [],
    rejected: latest?.rejected || [],
    triggerType: latest?.triggerType || null,
    subject: latest?.subject || null,
    errorMessage: latest?.errorMessage || null,
    attemptsCount: formattedAttempts.length,
    sentCount,
    attempts: formattedAttempts,
  };
}

function summarizeQuotationEmailDelivery(suppliers = []) {
  const list = Array.isArray(suppliers) ? suppliers : [];
  let sentCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  let notLoggedCount = 0;
  let latestSentAt = null;
  let latestAttemptAt = null;
  let latestMessageId = null;
  let latestLogId = null;

  for (const sup of list) {
    const del = sup.emailDelivery || {};
    const st = del.status || 'NOT_LOGGED';
    if (st === 'SENT') sentCount += 1;
    else if (st === 'FAILED') failedCount += 1;
    else if (st === 'SKIPPED') skippedCount += 1;
    else notLoggedCount += 1;

    if (del.sentAt && (!latestSentAt || new Date(del.sentAt) > new Date(latestSentAt))) {
      latestSentAt = del.sentAt;
      latestMessageId = del.messageId || latestMessageId;
      latestLogId = del.logId || latestLogId;
    }
    if (del.lastAttemptAt && (!latestAttemptAt || new Date(del.lastAttemptAt) > new Date(latestAttemptAt))) {
      latestAttemptAt = del.lastAttemptAt;
      if (!latestLogId && del.logId) latestLogId = del.logId;
    }
  }

  let overallStatus = 'NOT_LOGGED';
  if (list.length > 0 && sentCount === list.length) {
    overallStatus = 'ALL_SENT';
  } else if (sentCount > 0) {
    overallStatus = 'PARTIAL_SENT';
  } else if (failedCount > 0) {
    overallStatus = 'FAILED';
  } else if (skippedCount > 0) {
    overallStatus = 'SKIPPED';
  }

  return {
    totalSuppliers: list.length,
    sentCount,
    failedCount,
    skippedCount,
    notLoggedCount,
    overallStatus,
    latestSentAt,
    latestAttemptAt,
    latestMessageId,
    latestLogId,
  };
}

module.exports = {
  ACK_META_PREFIX,
  ACK_META_SUFFIX,
  escapeHtml,
  normalizeUrlOrigin,
  resolvePublicBaseUrl,
  serializeRMQuotationLogContent,
  parseRMQuotationLogContent,
  buildRMQuotationEmailContent,
  summarizeSupplierEmailDelivery,
  summarizeQuotationEmailDelivery,
};
