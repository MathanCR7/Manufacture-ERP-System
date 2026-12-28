const { formatINR } = require('../lib/money');
const { formatDateDisplay } = require('../lib/dates');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateTimeIST(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  })} IST`;
}

function formatDurationLabel(seconds) {
  const sec = Math.max(1, Number(seconds || 60));
  if (sec % 60 === 0) {
    const mins = sec / 60;
    return mins === 1 ? '1 minute' : `${mins} minutes`;
  }
  return `${sec} seconds`;
}

function parseDeviceLabel(userAgent) {
  const ua = String(userAgent || '');
  if (!ua) return 'Unknown device';

  let os = 'Device';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/CriOS|Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/FxiOS|Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';
  else if (/curl\//i.test(ua)) browser = 'curl';

  return `${os} • ${browser}`;
}

function wrapEmailLayout({ title, preheader, accentColor = '#2563eb', bodyHtml, footerNote }) {
  const safeTitle = escapeHtml(title);
  const safePreheader = escapeHtml(preheader || title);
  const safeFooter = escapeHtml(
    footerNote || 'Sent by ERP Billing Console. Do not forward or share security codes.'
  );

  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <meta name="x-apple-disable-message-reformatting" />
  <title>${safeTitle}</title>
  <!--[if mso]>
  <style type="text/css">
    body, table, td, div, span, p, a { font-family: Arial, Helvetica, sans-serif !important; }
  </style>
  <![endif]-->
  <style type="text/css">
    body { margin: 0; padding: 0; width: 100% !important; background-color: #eef2f7; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table { border-collapse: collapse; mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { border: 0; line-height: 100%; outline: none; text-decoration: none; }
    a { color: #2563eb; }
    @media only screen and (max-width: 620px) {
      .outer-pad { padding: 12px 8px !important; }
      .email-container { width: 100% !important; border-radius: 10px !important; }
      .px-mobile { padding-left: 18px !important; padding-right: 18px !important; }
      .header-title { font-size: 20px !important; line-height: 26px !important; }
      .otp-box { padding: 20px 10px !important; }
      .otp-code { font-size: 30px !important; letter-spacing: 6px !important; line-height: 36px !important; }
      .detail-label { display: block !important; width: 100% !important; padding-bottom: 2px !important; }
      .detail-val { display: block !important; width: 100% !important; text-align: left !important; padding-top: 0 !important; padding-bottom: 10px !important; }
      .stack-col { display: block !important; width: 100% !important; padding-bottom: 12px !important; text-align: left !important; }
      .amount-cell { text-align: left !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#eef2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#eef2f7;">${safePreheader}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#eef2f7;width:100%;">
    <tr>
      <td class="outer-pad" align="center" style="padding:28px 12px;">
        <!--[if mso]>
        <table role="presentation" align="center" border="0" cellspacing="0" cellpadding="0" width="600"><tr><td>
        <![endif]-->
        <table role="presentation" class="email-container" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #dbe2ea;box-shadow:0 4px 18px rgba(15,23,42,0.06);">
          <tr>
            <td style="height:5px;background-color:${accentColor};line-height:5px;font-size:5px;">&nbsp;</td>
          </tr>
          ${bodyHtml}
          <tr>
            <td class="px-mobile" style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 32px;text-align:center;">
              <p style="margin:0;font-size:11px;line-height:17px;color:#64748b;">${safeFooter}</p>
            </td>
          </tr>
        </table>
        <!--[if mso]>
        </td></tr></table>
        <![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildDetailRow(label, value, isLast = false) {
  const border = isLast ? 'none' : '1px solid #e2e8f0';
  return `
    <tr>
      <td class="detail-label" valign="top" style="padding:9px 0;border-bottom:${border};font-size:12px;font-weight:600;color:#64748b;width:40%;">${escapeHtml(label)}</td>
      <td class="detail-val" valign="top" align="right" style="padding:9px 0;border-bottom:${border};font-size:12px;font-weight:600;color:#0f172a;text-align:right;word-break:break-word;">${escapeHtml(value)}</td>
    </tr>`;
}

function buildOtpEmail({
  companyName,
  adminUsername,
  adminDisplayName,
  otpCode,
  expiresSeconds = 60,
  maxAttempts = 5,
  resendCooldownSeconds = 30,
  issuedAt = new Date(),
  expiresAt = new Date(Date.now() + expiresSeconds * 1000),
  portalUrl = '',
  ipAddress,
  userAgent,
  isResend = false,
}) {
  const brand = companyName || 'ERP Billing Console';
  const displayName = adminDisplayName || adminUsername;
  const durationLabel = formatDurationLabel(expiresSeconds);
  const deviceLabel = parseDeviceLabel(userAgent);
  const safeBrand = escapeHtml(brand);
  const safeDisplay = escapeHtml(displayName);
  const safeOtp = escapeHtml(otpCode);
  const safePortalUrl = portalUrl && /^https?:\/\//i.test(portalUrl) ? portalUrl : '';

  const bodyHtml = `
    <tr>
      <td class="px-mobile" style="padding:26px 32px 24px 32px;background-color:#0f172a;background-image:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td valign="middle" style="width:44px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" valign="middle" style="width:38px;height:38px;background-color:#2563eb;border-radius:9px;font-size:15px;font-weight:800;color:#ffffff;font-family:Arial,Helvetica,sans-serif;">EB</td>
                </tr>
              </table>
            </td>
            <td valign="middle" style="padding-left:6px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;color:#93c5fd;">${safeBrand}</div>
              <div style="font-size:11px;color:#cbd5e1;">One-Time Sign-In Security</div>
            </td>
            <td align="right" valign="middle">
              <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:rgba(255,255,255,0.12);border:1px solid rgba(147,197,253,0.35);font-size:10px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#ffffff;">${isResend ? 'Resent OTP' : 'Sign-In OTP'}</span>
            </td>
          </tr>
          <tr>
            <td colspan="3" class="header-title" style="padding-top:18px;font-size:23px;font-weight:800;line-height:30px;color:#ffffff;">Your ${escapeHtml(durationLabel)} verification code</td>
          </tr>
          <tr>
            <td colspan="3" style="padding-top:4px;font-size:13px;line-height:20px;color:#cbd5e1;">Hello <strong style="color:#ffffff;">${safeDisplay}</strong>, use the code below to finish signing in.</td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td class="px-mobile" style="padding:26px 32px 24px 32px;">
        <!-- OTP Card -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px 0;">
          <tr>
            <td class="otp-box" align="center" style="background-color:#eff6ff;border:2px dashed #2563eb;border-radius:12px;padding:24px 16px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#1d4ed8;margin-bottom:10px;">One-Time Password (6 Digits)</div>
              <div class="otp-code" style="font-family:'Courier New',Courier,monospace;font-size:40px;font-weight:800;letter-spacing:10px;color:#0f172a;line-height:46px;mso-line-height-rule:exactly;user-select:all;-webkit-user-select:all;">${safeOtp}</div>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;">
                <tr>
                  <td align="center" style="background-color:#fef3c7;border:1px solid #f59e0b;border-radius:999px;padding:5px 14px;font-size:12px;font-weight:700;color:#92400e;">
                    &#9201; Expires in ${escapeHtml(durationLabel)} &bull; Single use only
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>

        <!-- Full Sign-In Details -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;margin-bottom:18px;">
          <tr>
            <td style="padding:14px 18px;">
              <div style="font-size:10px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;color:#475569;margin-bottom:6px;">Sign-In Request Details</div>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                ${buildDetailRow('Admin Account', `${displayName} (@${adminUsername})`)}
                ${safePortalUrl ? buildDetailRow('Portal', safePortalUrl) : ''}
                ${buildDetailRow('Requested At', formatDateTimeIST(issuedAt))}
                ${buildDetailRow('Expires At', formatDateTimeIST(expiresAt))}
                ${buildDetailRow('IP Address', ipAddress || 'Unavailable')}
                ${buildDetailRow('Device / Browser', deviceLabel)}
                ${buildDetailRow('Security Rules', `Max ${maxAttempts} attempts • ${resendCooldownSeconds}s resend cooldown`, true)}
              </table>
            </td>
          </tr>
        </table>

        ${
          safePortalUrl
            ? `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:18px;">
          <tr>
            <td align="center">
              <a href="${escapeHtml(safePortalUrl)}" target="_blank" style="display:inline-block;padding:11px 24px;border-radius:8px;background-color:#2563eb;color:#ffffff;font-size:13px;font-weight:700;text-decoration:none;">Open Billing Console</a>
            </td>
          </tr>
        </table>`
            : ''
        }

        <!-- Security Alert -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#fef2f2;border:1px solid #fecaca;border-left:4px solid #dc2626;border-radius:6px;">
          <tr>
            <td style="padding:12px 16px;font-size:12px;line-height:19px;color:#991b1b;">
              <strong>Didn't request this code?</strong> Do not share it with anyone — our team will never ask for your OTP. This code automatically expires in <strong>${escapeHtml(durationLabel)}</strong>. Review the Audit Logs page after signing in if this looks unexpected.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  `;

  const html = wrapEmailLayout({
    title: `${brand} — Sign-In OTP`,
    preheader: `Your 6-digit code expires in ${durationLabel} (${formatDateTimeIST(expiresAt)}).`,
    accentColor: '#2563eb',
    bodyHtml,
    footerNote: `Automated security message from ${brand}. Single-use OTP valid until ${formatDateTimeIST(expiresAt)}.`,
  });

  const text = [
    `${brand} — ${isResend ? 'Resent ' : ''}Sign-In OTP`,
    '',
    `Hello ${displayName},`,
    '',
    `Your 6-digit one-time code: ${otpCode}`,
    `Valid for: ${durationLabel} (single use only)`,
    '',
    'Sign-In Request Details:',
    `  Account: ${displayName} (@${adminUsername})`,
    safePortalUrl ? `  Portal: ${safePortalUrl}` : '',
    `  Requested At: ${formatDateTimeIST(issuedAt)}`,
    `  Expires At: ${formatDateTimeIST(expiresAt)}`,
    `  IP Address: ${ipAddress || 'Unavailable'}`,
    `  Device / Browser: ${deviceLabel}`,
    `  Security Rules: Max ${maxAttempts} attempts, ${resendCooldownSeconds}s resend cooldown`,
    '',
    `Didn't request this code? Never share your OTP. It expires automatically in ${durationLabel}.`,
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  return {
    subject: `${otpCode} is your ${brand} login code (expires in ${durationLabel})`,
    html,
    text,
  };
}

function buildInvoiceEmail({ invoice, issuer }) {
  const snap = invoice.priceSnapshot || {};
  const customer = snap.customer || invoice.customer || {};
  const terms = snap.terms || {};
  const roleSummary = Array.isArray(snap.roleSummary) ? snap.roleSummary : [];
  const userLines = Array.isArray(snap.userLines) ? snap.userLines : [];
  const balancePaise = Math.max(0, Number(invoice.totalPaise || 0) - Number(invoice.paidPaise || 0));

  const issuerName = issuer?.name || snap.issuer?.name || 'ERP Billing Portal';
  const safeIssuerName = escapeHtml(issuerName);
  const safeCustomerName = escapeHtml(customer.name || 'Valued Customer');
  const safeInvoiceNo = escapeHtml(invoice.invoiceNumber);
  const statusColor =
    invoice.status === 'PAID'
      ? '#059669'
      : invoice.status === 'PARTIAL'
      ? '#d97706'
      : invoice.status === 'VOID'
      ? '#dc2626'
      : '#2563eb';
  const statusBg =
    invoice.status === 'PAID'
      ? '#ecfdf5'
      : invoice.status === 'PARTIAL'
      ? '#fffbeb'
      : invoice.status === 'VOID'
      ? '#fef2f2'
      : '#eff6ff';

  const roleRows = roleSummary
    .map(
      (r) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#0f172a;">${escapeHtml(r.roleName)}</td>
        <td align="center" style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#475569;">${Number(r.count || 0)}</td>
        <td align="right" style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#475569;">${escapeHtml(formatINR(r.periodUnitPricePaise ?? r.monthlyUnitPricePaise ?? 0))}</td>
        <td align="right" style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;font-weight:600;color:#0f172a;">${escapeHtml(formatINR(r.amountPaise || 0))}</td>
      </tr>`
    )
    .join('');

  const userRows = userLines
    .slice(0, 50)
    .map((u) => {
      const detail = (u.assignedAccesses || [])
        .map((a) => `${a.erpName}: ${a.roleName}${a.isCharged ? '' : ' (included)'}`)
        .join(', ');
      return `
      <tr>
        <td style="padding:9px 12px;border-bottom:1px solid #f1f5f9;font-size:13px;color:#0f172a;">
          <strong>${escapeHtml(u.fullName)}</strong><br />
          <span style="font-size:11px;color:#64748b;">${escapeHtml(detail)}</span>
        </td>
        <td align="right" valign="top" style="padding:9px 12px;border-bottom:1px solid #f1f5f9;font-size:13px;font-weight:600;color:#0f172a;white-space:nowrap;">${escapeHtml(formatINR(u.periodPricePaise || 0))}</td>
      </tr>`;
    })
    .join('');

  const extraUsersNote =
    userLines.length > 50
      ? `<p style="margin:8px 0 0 0;font-size:12px;color:#64748b;">Showing first 50 of ${userLines.length} users. See the attached PDF for the complete schedule.</p>`
      : '';

  const bodyHtml = `
    <tr>
      <td class="px-mobile" style="padding:26px 32px;background-color:#0f172a;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td class="stack-col" valign="top">
              <div style="font-size:12px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#93c5fd;">${safeIssuerName}</div>
              <div style="margin-top:6px;font-size:22px;font-weight:700;color:#ffffff;">Invoice ${safeInvoiceNo}</div>
              <div style="margin-top:4px;font-size:12px;color:#cbd5e1;">Billing Period: ${escapeHtml(formatDateDisplay(invoice.periodStart))} &ndash; ${escapeHtml(formatDateDisplay(invoice.periodEnd))}</div>
            </td>
            <td class="stack-col amount-cell" valign="top" align="right">
              <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:${statusBg};color:${statusColor};font-size:11px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;">${escapeHtml(invoice.status)}</span>
              <div style="margin-top:10px;font-size:11px;color:#94a3b8;text-transform:uppercase;">Total Amount</div>
              <div style="font-size:26px;font-weight:800;color:#ffffff;">${escapeHtml(formatINR(invoice.totalPaise, { showDecimals: true }))}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td class="px-mobile" style="padding:26px 32px 24px 32px;">
        <p style="margin:0 0 18px 0;font-size:14px;line-height:22px;color:#334155;">
          Dear <strong style="color:#0f172a;">${safeCustomerName}</strong>, please find your ERP subscription billing summary below. A printable PDF copy is attached to this email.
        </p>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:22px;">
          <tr>
            <td class="stack-col" width="50%" valign="top" style="padding:14px 16px;font-size:12px;line-height:20px;color:#475569;">
              <div style="font-weight:700;color:#0f172a;text-transform:uppercase;font-size:10px;letter-spacing:0.8px;margin-bottom:4px;">Billed To</div>
              <strong style="color:#0f172a;font-size:13px;">${safeCustomerName}</strong><br />
              ${customer.gstin ? `GSTIN: ${escapeHtml(customer.gstin)}<br />` : ''}
              ${escapeHtml(customer.email || '')}
            </td>
            <td class="stack-col" width="50%" valign="top" style="padding:14px 16px;font-size:12px;line-height:20px;color:#475569;">
              <div style="font-weight:700;color:#0f172a;text-transform:uppercase;font-size:10px;letter-spacing:0.8px;margin-bottom:4px;">Invoice Details</div>
              <strong>Issue Date:</strong> ${escapeHtml(formatDateDisplay(invoice.issueDate))}<br />
              <strong>Due Date:</strong> ${escapeHtml(formatDateDisplay(invoice.dueDate))}<br />
              <strong>Cycle / Method:</strong> ${escapeHtml(invoice.billingCycle)} &bull; ${escapeHtml(invoice.billingMethod === 'PER_ERP' ? 'Per ERP' : 'Global')}<br />
              <strong>Grace Days:</strong> ${Number(customer.graceDays ?? 7)} days
            </td>
          </tr>
        </table>

        ${
          roleSummary.length > 0
            ? `
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;color:#475569;margin-bottom:8px;">Role-wise Summary</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-radius:8px;margin-bottom:22px;">
          <thead>
            <tr style="background-color:#f8fafc;">
              <th align="left" style="padding:9px 12px;font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;border-bottom:1px solid #e2e8f0;">Role</th>
              <th align="center" style="padding:9px 12px;font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;border-bottom:1px solid #e2e8f0;">Qty</th>
              <th align="right" style="padding:9px 12px;font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;border-bottom:1px solid #e2e8f0;">Rate</th>
              <th align="right" style="padding:9px 12px;font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;border-bottom:1px solid #e2e8f0;">Amount</th>
            </tr>
          </thead>
          <tbody>${roleRows}</tbody>
        </table>`
            : ''
        }

        ${
          userLines.length > 0
            ? `
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;color:#475569;margin-bottom:8px;">User-wise Breakdown</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-radius:8px;margin-bottom:22px;">
          <tbody>${userRows}</tbody>
        </table>
        ${extraUsersNote}`
            : ''
        }

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;">
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#475569;">Base Platform Fee</td>
            <td align="right" style="padding:6px 0;font-size:13px;color:#0f172a;">${escapeHtml(formatINR(invoice.baseFeePaise, { showDecimals: true }))}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#475569;">User Charges (${Number(snap.counts?.billableUsers || userLines.length)} user(s))</td>
            <td align="right" style="padding:6px 0;font-size:13px;color:#0f172a;">${escapeHtml(formatINR(invoice.userChargesPaise, { showDecimals: true }))}</td>
          </tr>
          ${
            Number(invoice.discountPaise || 0) > 0
              ? `<tr>
                  <td style="padding:6px 0;font-size:13px;color:#059669;">Yearly Discount (${escapeHtml(terms.yearlyDiscountPercent || 0)}%)</td>
                  <td align="right" style="padding:6px 0;font-size:13px;color:#059669;">-${escapeHtml(formatINR(invoice.discountPaise, { showDecimals: true }))}</td>
                </tr>`
              : ''
          }
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#475569;border-top:1px solid #e2e8f0;">Subtotal</td>
            <td align="right" style="padding:6px 0;font-size:13px;font-weight:600;color:#0f172a;border-top:1px solid #e2e8f0;">${escapeHtml(formatINR(invoice.subtotalPaise, { showDecimals: true }))}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#475569;">GST (${escapeHtml(invoice.gstPercent)}%)</td>
            <td align="right" style="padding:6px 0;font-size:13px;color:#0f172a;">${escapeHtml(formatINR(invoice.gstAmountPaise, { showDecimals: true }))}</td>
          </tr>
          <tr>
            <td style="padding:10px 0 6px 0;font-size:15px;font-weight:800;color:#0f172a;border-top:2px solid #0f172a;">Total Payable</td>
            <td align="right" style="padding:10px 0 6px 0;font-size:16px;font-weight:800;color:#0f172a;border-top:2px solid #0f172a;">${escapeHtml(formatINR(invoice.totalPaise, { showDecimals: true }))}</td>
          </tr>
          <tr>
            <td style="padding:4px 0;font-size:13px;color:#475569;">Paid to Date</td>
            <td align="right" style="padding:4px 0;font-size:13px;color:#059669;">${escapeHtml(formatINR(invoice.paidPaise, { showDecimals: true }))}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;font-size:14px;font-weight:700;color:${balancePaise > 0 ? '#dc2626' : '#059669'};">Balance Due</td>
            <td align="right" style="padding:6px 0;font-size:14px;font-weight:700;color:${balancePaise > 0 ? '#dc2626' : '#059669'};">${escapeHtml(formatINR(balancePaise, { showDecimals: true }))}</td>
          </tr>
        </table>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;background-color:#eff6ff;border-radius:8px;">
          <tr>
            <td style="padding:14px 18px;font-size:12px;line-height:19px;color:#1e3a8a;">
              <strong>Important:</strong> Please complete payment before the due date to keep uninterrupted access across your connected ERPs. Access is automatically paused after the ${Number(customer.graceDays ?? 7)}-day grace window for overdue invoices.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  `;

  const html = wrapEmailLayout({
    title: `Invoice ${invoice.invoiceNumber} — ${issuerName}`,
    preheader: `Invoice ${invoice.invoiceNumber} for ${formatINR(invoice.totalPaise)} due ${formatDateDisplay(invoice.dueDate)}.`,
    accentColor: statusColor,
    bodyHtml,
    footerNote: `${issuerName}${issuer?.email ? ` • ${issuer.email}` : ''}${issuer?.phone ? ` • ${issuer.phone}` : ''} — Billing statement only; verify certified GST tax invoice requirements with your accountant.`,
  });

  const text = [
    `${issuerName} — Invoice ${invoice.invoiceNumber}`,
    `Billed To: ${customer.name || ''}`,
    `Period: ${formatDateDisplay(invoice.periodStart)} to ${formatDateDisplay(invoice.periodEnd)}`,
    `Due Date: ${formatDateDisplay(invoice.dueDate)}`,
    `Status: ${invoice.status}`,
    '',
    `Base Fee: ${formatINR(invoice.baseFeePaise, { showDecimals: true })}`,
    `User Charges: ${formatINR(invoice.userChargesPaise, { showDecimals: true })}`,
    Number(invoice.discountPaise || 0) > 0 ? `Yearly Discount: -${formatINR(invoice.discountPaise, { showDecimals: true })}` : '',
    `Subtotal: ${formatINR(invoice.subtotalPaise, { showDecimals: true })}`,
    `GST (${invoice.gstPercent}%): ${formatINR(invoice.gstAmountPaise, { showDecimals: true })}`,
    `Total: ${formatINR(invoice.totalPaise, { showDecimals: true })}`,
    `Paid: ${formatINR(invoice.paidPaise, { showDecimals: true })}`,
    `Balance Due: ${formatINR(balancePaise, { showDecimals: true })}`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    subject: `Invoice ${invoice.invoiceNumber} (${formatINR(invoice.totalPaise)}) — ${issuerName}`,
    html,
    text,
  };
}

function buildRenewalReminderEmail({
  companyName,
  issuerName,
  invoiceNumber = null,
  dueDate,
  finalDate,
  daysRemaining,
  amountPaise = 0,
  graceDays = 7,
  users = [],
  contactEmail = 'mathansethupathy@gmail.com',
  contactPhone = '9360163523',
  contactWhatsapp = '9360163523',
  portalUrl = '',
}) {
  const brand = issuerName || 'ERP Billing Console';
  const safeCompany = escapeHtml(companyName);
  const safeBrand = escapeHtml(brand);
  const isOverdue = Number(daysRemaining) < 0;
  const accent = isOverdue ? '#dc2626' : '#d97706';
  const badgeBg = isOverdue ? '#fef2f2' : '#fef3c7';
  const badgeText = isOverdue ? '#991b1b' : '#92400e';
  const urgencyLabel = isOverdue
    ? `Overdue by ${Math.abs(Number(daysRemaining))} day(s) — Action Required Immediately`
    : Number(daysRemaining) === 0
    ? 'Due Today — Renewal Action Required'
    : `Renewal Reminder — ${Number(daysRemaining)} day(s) remaining`;

  const waDigits = String(contactWhatsapp || contactPhone).replace(/\D/g, '');
  const waFull = waDigits.length === 10 ? `91${waDigits}` : waDigits;
  const waMessage = encodeURIComponent(
    `Hello, regarding ERP Subscription Renewal for ${companyName}${invoiceNumber ? ` (${invoiceNumber})` : ''}.`
  );
  const mailSubject = encodeURIComponent(
    `Account Renewal Request - ${companyName}`
  );
  const mailBody = encodeURIComponent(
    `Company Name: ${companyName}\nInvoice: ${invoiceNumber || 'Upcoming Renewal'}\nDue Date: ${formatDateDisplay(dueDate)}\nFinal Date: ${formatDateDisplay(finalDate)}\n\nPlease help us renew our ERP subscription.`
  );

  const userRows = (users || [])
    .map(
      (u) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#0f172a;">
          <strong>${escapeHtml(u.fullName || u.username || '-')}</strong>
          ${u.email ? `<br /><span style="font-size:11px;color:#64748b;">${escapeHtml(u.email)}</span>` : ''}
        </td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#334155;">${escapeHtml(u.roleName || '-')}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#475569;">${escapeHtml(u.erpName || '-')}</td>
      </tr>`
    )
    .join('');

  const bodyHtml = `
    <tr>
      <td class="px-mobile" style="padding:26px 32px;background-color:#0f172a;background-image:linear-gradient(135deg,#0f172a 0%,${isOverdue ? '#7f1d1d' : '#78350f'} 100%);">
        <div style="font-size:11px;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;color:#fde68a;">${safeBrand}</div>
        <div class="header-title" style="margin-top:8px;font-size:22px;font-weight:800;line-height:28px;color:#ffffff;">Subscription Renewal Required</div>
        <div style="margin-top:8px;display:inline-block;padding:4px 12px;border-radius:999px;background-color:${badgeBg};color:${badgeText};font-size:11px;font-weight:700;">${escapeHtml(urgencyLabel)}</div>
      </td>
    </tr>
    <tr>
      <td class="px-mobile" style="padding:24px 32px;">
        <p style="margin:0 0 16px 0;font-size:14px;line-height:22px;color:#334155;">
          Dear <strong style="color:#0f172a;">${safeCompany}</strong> team, your ERP subscription requires renewal to avoid automatic account deactivation across all connected users and browsers.
        </p>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;margin-bottom:20px;">
          <tr>
            <td style="padding:14px 18px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                ${buildDetailRow('Company Name', companyName)}
                ${invoiceNumber ? buildDetailRow('Invoice Number', invoiceNumber) : ''}
                ${buildDetailRow('Due Date', formatDateDisplay(dueDate))}
                ${buildDetailRow('Final Date (Auto-Deactivation)', `${formatDateDisplay(finalDate)} (after ${graceDays} grace days)`)}
                ${buildDetailRow('Amount Payable', formatINR(amountPaise, { showDecimals: true }), true)}
              </table>
            </td>
          </tr>
        </table>

        ${
          userRows
            ? `
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.9px;color:#475569;margin-bottom:8px;">Active Accounts Affected (${users.length})</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-radius:8px;margin-bottom:20px;">
          <thead>
            <tr style="background-color:#f1f5f9;">
              <th align="left" style="padding:8px 10px;font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;border-bottom:1px solid #e2e8f0;">User / Login</th>
              <th align="left" style="padding:8px 10px;font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;border-bottom:1px solid #e2e8f0;">Role</th>
              <th align="left" style="padding:8px 10px;font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;border-bottom:1px solid #e2e8f0;">ERP</th>
            </tr>
          </thead>
          <tbody>${userRows}</tbody>
        </table>`
            : ''
        }

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;margin-bottom:16px;">
          <tr>
            <td style="padding:16px 18px;font-size:13px;line-height:21px;color:#1e3a8a;">
              <strong>Need help renewing? Contact Administrator:</strong><br />
              <strong>Email:</strong> <a href="mailto:${escapeHtml(contactEmail)}?subject=${mailSubject}&body=${mailBody}" style="color:#1d4ed8;text-decoration:none;">${escapeHtml(contactEmail)}</a><br />
              <strong>Mobile / WhatsApp:</strong> <a href="tel:+91${escapeHtml(contactPhone.replace(/\D/g, '').slice(-10))}" style="color:#1d4ed8;text-decoration:none;">+91 ${escapeHtml(contactPhone)}</a>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;">
                <tr>
                  <td style="padding-right:8px;padding-bottom:6px;">
                    <a href="mailto:${escapeHtml(contactEmail)}?subject=${mailSubject}&body=${mailBody}" style="display:inline-block;padding:9px 16px;border-radius:7px;background-color:#2563eb;color:#ffffff;font-size:12px;font-weight:700;text-decoration:none;">Email Renewal Request</a>
                  </td>
                  <td style="padding-bottom:6px;">
                    <a href="https://wa.me/${waFull}?text=${waMessage}" target="_blank" style="display:inline-block;padding:9px 16px;border-radius:7px;background-color:#16a34a;color:#ffffff;font-size:12px;font-weight:700;text-decoration:none;">WhatsApp Administrator</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#fef2f2;border-left:4px solid #dc2626;border-radius:4px;">
          <tr>
            <td style="padding:11px 14px;font-size:12px;line-height:18px;color:#991b1b;">
              <strong>Important Notice:</strong> If payment is not received by <strong>${escapeHtml(formatDateDisplay(finalDate))}</strong>, all listed ERP accounts will be automatically deactivated until renewal is completed.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  `;

  const html = wrapEmailLayout({
    title: `Renewal Notice — ${companyName}`,
    preheader: `${urgencyLabel}. Final date: ${formatDateDisplay(finalDate)}.`,
    accentColor: accent,
    bodyHtml,
    footerNote: `${brand} • Contact: ${contactEmail} • Phone/WhatsApp: +91 ${contactPhone}${portalUrl ? ` • ${portalUrl}` : ''}`,
  });

  const text = [
    `${brand} — Subscription Renewal Required`,
    urgencyLabel,
    '',
    `Company: ${companyName}`,
    invoiceNumber ? `Invoice: ${invoiceNumber}` : '',
    `Due Date: ${formatDateDisplay(dueDate)}`,
    `Final Date (Auto-Deactivation): ${formatDateDisplay(finalDate)}`,
    `Amount Payable: ${formatINR(amountPaise, { showDecimals: true })}`,
    '',
    'Affected Users:',
    ...(users || []).map((u) => `  - ${u.fullName} | ${u.roleName} | ${u.erpName}`),
    '',
    `Contact Email: ${contactEmail}`,
    `Phone / WhatsApp: +91 ${contactPhone}`,
    `WhatsApp Link: https://wa.me/${waFull}?text=${waMessage}`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    subject: `${isOverdue ? 'OVERDUE' : 'Renewal Notice'}: ${companyName} ERP subscription (${formatDateDisplay(dueDate)})`,
    html,
    text,
  };
}

module.exports = {
  buildOtpEmail,
  buildInvoiceEmail,
  buildRenewalReminderEmail,
  escapeHtml,
  formatDateTimeIST,
  parseDeviceLabel,
};
