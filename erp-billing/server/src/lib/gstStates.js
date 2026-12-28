const INDIAN_GST_STATES = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
  { code: '97', name: 'Other Territory' },
];

const STATE_MAP = new Map(INDIAN_GST_STATES.map((s) => [s.code, s.name]));

function extractStateFromGstin(gstin) {
  if (!gstin || typeof gstin !== 'string') return null;
  const clean = gstin.trim().toUpperCase();
  if (/^\d{2}/.test(clean)) {
    const code = clean.slice(0, 2);
    if (STATE_MAP.has(code)) return code;
  }
  return null;
}

function getStateName(code) {
  if (!code) return null;
  return STATE_MAP.get(String(code).padStart(2, '0')) || null;
}

/**
 * Determines GST supply type & tax split (CGST+SGST vs IGST vs Export zero-rated).
 * If customerStateCode is blank, tries extracting the 2-digit prefix from GSTIN.
 * Defaults to INTRA_STATE when both state codes match or customer state is unspecified.
 */
function determineGstSplit({
  subtotalPaise,
  gstPercent = 18,
  issuerStateCode = '33',
  customerStateCode = null,
  customerGstin = null,
  isExport = false,
}) {
  const safeSubtotal = Math.max(0, Math.round(Number(subtotalPaise || 0)));
  const safeIssuer = String(issuerStateCode || '33').padStart(2, '0');
  const resolvedCustomerState = customerStateCode
    ? String(customerStateCode).padStart(2, '0')
    : extractStateFromGstin(customerGstin);

  if (isExport) {
    return {
      supplyType: 'EXPORT_ZERO_RATED',
      placeOfSupplyStateCode: '97',
      placeOfSupplyLabel: 'Export (Zero-Rated under LUT)',
      gstPercent: 0,
      gstAmountPaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
    };
  }

  const gstAmountPaise = Math.round((safeSubtotal * Number(gstPercent || 0)) / 100);
  const isInterState = Boolean(resolvedCustomerState && resolvedCustomerState !== safeIssuer);

  if (isInterState) {
    return {
      supplyType: 'INTER_STATE',
      placeOfSupplyStateCode: resolvedCustomerState,
      placeOfSupplyLabel: `${resolvedCustomerState} - ${getStateName(resolvedCustomerState) || 'Other State'}`,
      gstPercent: Number(gstPercent || 0),
      gstAmountPaise,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: gstAmountPaise,
    };
  }

  const cgstPaise = Math.round(gstAmountPaise / 2);
  const sgstPaise = gstAmountPaise - cgstPaise;
  const posCode = resolvedCustomerState || safeIssuer;
  return {
    supplyType: 'INTRA_STATE',
    placeOfSupplyStateCode: posCode,
    placeOfSupplyLabel: `${posCode} - ${getStateName(posCode) || 'Same State'}`,
    gstPercent: Number(gstPercent || 0),
    gstAmountPaise,
    cgstPaise,
    sgstPaise,
    igstPaise: 0,
  };
}

/**
 * Recommends the RBI-compliant recurring collection rail for an invoice total.
 * Card & UPI AutoPay allow OTP-free debits up to ₹15,000; higher bills recommend eNACH.
 */
function recommendMandateRail(totalPaise, upiAutopayLimitPaise = 1500000) {
  return Number(totalPaise || 0) <= Number(upiAutopayLimitPaise || 1500000)
    ? 'UPI_AUTOPAY'
    : 'ENACH';
}

/**
 * Computes mid-cycle upgrade / downgrade / seat-change daily proration.
 */
function calculateProration({
  oldMonthlyPaise,
  newMonthlyPaise,
  cycleDays = 30,
  remainingDays = 20,
  gstPercent = 18,
  issuerStateCode = '33',
  customerStateCode = null,
  customerGstin = null,
  isExport = false,
}) {
  const safeCycle = Math.max(1, Math.min(366, Math.round(Number(cycleDays || 30))));
  const safeRemaining = Math.max(0, Math.min(safeCycle, Math.round(Number(remainingDays || 0))));
  const oldM = Math.max(0, Math.round(Number(oldMonthlyPaise || 0)));
  const newM = Math.max(0, Math.round(Number(newMonthlyPaise || 0)));

  const creditPaise = Math.round((oldM * safeRemaining) / safeCycle);
  const chargePaise = Math.round((newM * safeRemaining) / safeCycle);
  const netDeltaPaise = chargePaise - creditPaise;

  const absSplit = determineGstSplit({
    subtotalPaise: Math.abs(netDeltaPaise),
    gstPercent,
    issuerStateCode,
    customerStateCode,
    customerGstin,
    isExport,
  });

  const sign = netDeltaPaise < 0 ? -1 : 1;
  return {
    cycleDays: safeCycle,
    remainingDays: safeRemaining,
    oldMonthlyPaise: oldM,
    newMonthlyPaise: newM,
    creditPaise,
    chargePaise,
    netDeltaPaise,
    changeType: newM > oldM ? 'UPGRADE' : newM < oldM ? 'DOWNGRADE' : 'SEAT_ADD',
    supplyType: absSplit.supplyType,
    gstPercent: absSplit.gstPercent,
    gstPaise: absSplit.gstAmountPaise * sign,
    cgstPaise: absSplit.cgstPaise * sign,
    sgstPaise: absSplit.sgstPaise * sign,
    igstPaise: absSplit.igstPaise * sign,
    totalDeltaPaise: netDeltaPaise + absSplit.gstAmountPaise * sign,
  };
}

module.exports = {
  INDIAN_GST_STATES,
  extractStateFromGstin,
  getStateName,
  determineGstSplit,
  recommendMandateRail,
  calculateProration,
};
