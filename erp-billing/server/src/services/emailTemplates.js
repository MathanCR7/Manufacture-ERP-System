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

function wrapEmailLayout({ title, preheader, accentColor = '#1e3a8a', bodyHtml, footerNote }) {
  const safeTitle = escapeHtml(title);
  const safePreheader = escapeHtml(preheader || title);
  const safeFooter = escapeHtml(footerNote || 'Sent by ERP Billing Portal. Please do not reply with sensitive credentials.');

  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="x-apple-disable-message-reformatting" />
  <title>${safeTitle}</title>
  <!--[if mso]>
  <style type="text/css">
    body, table, td { font-family: Arial, Helvetica, sans-serif !important; }
  </style>
  <![endif]-->
  <style type="text/css">
    body { margin: 0; padding: 0; width: 100% !important; background-color: #f1f5f9; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table { border-collapse: collapse; mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { border: 0; line-height: 100%; outline: none; text-decoration: none; }
    @media only screen and (max-width: 620px) {
      .email-container { width: 100% !important; }
      .px-mobile { padding-left: 18px !important; padding-right: 18px !important; }
      .otp-code { font-size: 28px !important; letter-spacing: 8px !important; }
      .stack-col { display: block !important; width: 100% !important; padding-bottom: 12px !important; text-align: left !important; }
      .amount-cell { text-align: left !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#f1f5f9;">${safePreheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f1f5f9;width:100%;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <!--[if mso]>
        <table role="presentation" align="center" border="0" cellspacing="0" cellpadding="0" width="600"><tr><td>
        <![endif]-->
        <table role="presentation" class="email-container" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="height:6px;background-color:${accentColor};line-height:6px;font-size:6px;">&nbsp;</td>
          </tr>
          ${bodyHtml}
          <tr>
            <td class="px-mobile" style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 32px;text-align:center;">
              <p style="margin:0;font-size:12px;line-height:18px;color:#64748b;">${safeFooter}</p>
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

function buildOtpEmail({ companyName, adminUsername, otpCode, expiresMinutes = 5, ipAddress }) {
  const safeCompany = escapeHtml(companyName || 'ERP Billing Portal');
  const safeAdmin = escapeHtml(adminUsername);
  const safeOtp = escapeHtml(otpCode);
  const safeIp = ipAddress ? escapeHtml(ipAddress) : 'Unavailable';

  const bodyHtml = `
    <tr>
      <td class="px-mobile" style="padding:28px 32px 16px 32px;background-color:#0f172a;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#93c5fd;">${safeCompany}</td>
            <td align="right" style="font-size:11px;font-weight:600;color:#cbd5e1;text-transform:uppercase;letter-spacing:0.8px;">Security Verification</td>
          </tr>
          <tr>
            <td colspan="2" style="padding-top:10px;font-size:22px;font-weight:700;line-height:28px;color:#ffffff;">Your one-time sign-in code</td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td class="px-mobile" style="padding:28px 32px 24px 32px;">
        <p style="margin:0 0 16px 0;font-size:15px;line-height:24px;color:#334155;">
          A sign-in attempt was initiated for administrator account <strong style="color:#0f172a;">${safeAdmin}</strong>. Enter the 6-digit verification code below to finish signing in.
        </p>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;">
          <tr>
            <td align="center" style="background-color:#eff6ff;border:2px dashed #2563eb;border-radius:10px;padding:22px 16px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#1d4ed8;margin-bottom:8px;">One-Time Password</div>
              <div class="otp-code" style="font-family:'Courier New',Courier,monospace;font-size:36px;font-weight:800;letter-spacing:10px;color:#0f172a;line-height:42px;mso-line-height-rule:exactly;">${safeOtp}</div>
              <div style="font-size:12px;color:#475569;margin-top:10px;">Expires in <strong>${expiresMinutes} minutes</strong> &bull; Single use only</div>
            </td>
          </tr>
        </table>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:20px;">
          <tr>
            <td style="padding:14px 18px;font-size:13px;line-height:20px;color:#475569;">
              <strong style="color:#0f172a;">Account:</strong> ${safeAdmin}<br />
              <strong style="color:#0f172a;">Request IP:</strong> ${safeIp}<br />
              <strong style="color:#0f172a;">Attempt limit:</strong> 5 attempts maximum
            </td>
          </tr>
        </table>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#fef2f2;border-left:4px solid #dc2626;border-radius:4px;">
          <tr>
            <td style="padding:12px 16px;font-size:13px;line-height:20px;color:#991b1b;">
              <strong>Didn't request this?</strong> Do not share this code with anyone. Change the admin password in your server <code>.env</code> and re-run <code>npm run db:seed</code> immediately.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  `;

  const html = wrapEmailLayout({
    title: `${companyName || 'ERP Billing'} Sign-In OTP`,
    preheader: `Your 6-digit verification code is valid for ${expiresMinutes} minutes.`,
    accentColor: '#2563eb',
    bodyHtml,
    footerNote: `This automated security email was sent by ${companyName || 'ERP Billing Portal'}. Never forward or share OTP codes.`,
  });

  const text = [
    `${companyName || 'ERP Billing Portal'} — Sign-In OTP`,
    '',
    `Account: ${adminUsername}`,
    `Your 6-digit verification code: ${otpCode}`,
    `Expires in: ${expiresMinutes} minutes (single use, max 5 attempts)`,
    `Request IP: ${ipAddress || 'Unavailable'}`,
    '',
    'If you did not request this sign-in, ignore this email and rotate your admin password immediately.',
  ].join('\n');

  return {
    subject: `${otpCode} is your ${companyName || 'ERP Billing'} sign-in code`,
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
    footerNote: `${issuerName}${issuer?.email ? ` • ${issuer.email}` : ''}${issuer?.phone ? ` • ${issuer.phone}` : ''} — Note: Billing statement only; verify certified GST tax invoice requirements with your accountant.`,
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

module.exports = { buildOtpEmail, buildInvoiceEmail, escapeHtml };
