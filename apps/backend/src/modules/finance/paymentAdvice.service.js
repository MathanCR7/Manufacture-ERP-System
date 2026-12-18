const prisma = require('../../database/prisma');
const { getIndianFinYear } = require('./gstLedger.service');
const { emitModuleEvent } = require('../../utils/auditAndNotify');
const { filterAndRankFuzzy } = require('../../utils/smartFuzzyMatch');
const { ensurePaymentAdviceSchema } = require('../../database/migrations/ensure_payment_advice_schema');

async function ensureAdviceTablesReady() {
  try {
    await ensurePaymentAdviceSchema(prisma);
  } catch (_) {
    // Allow unit tests mocking prisma.$queryRawUnsafe/$executeRawUnsafe without implementing them
  }
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Derives Indian FY strings from an ISO date or Date:
 * e.g. 2026-12-09 -> { fyDigits: '2627', financialYear: '26-27' }
 */
function computeFyInfo(dateInput = new Date()) {
  const iso = dateInput instanceof Date
    ? dateInput.toISOString().slice(0, 10)
    : String(dateInput || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const longFy = getIndianFinYear(iso); // e.g. '2026-27'
  const match = String(longFy).match(/^(\d{2})?(\d{2})-(\d{2})$/);
  const fyDigits = match ? `${match[2]}${match[3]}` : '2627';
  const financialYear = match ? `${match[2]}-${match[3]}` : '26-27';
  return { financialYear, fyDigits, isoDate: iso };
}

/**
 * Formats exact 9-digit Payment Advice Running Number:
 * 4-digit FY ('2627') + 5-digit zero-padded sequence ('00001') => '262700001'
 */
function format9DigitAdviceNo(fyDigits, seq) {
  const cleanFy = String(fyDigits || '2627').replace(/[^0-9]/g, '').padStart(4, '0').slice(0, 4);
  const n = Math.max(1, parseInt(seq, 10) || 1);
  return `${cleanFy}${String(n).padStart(5, '0')}`;
}

/**
 * Master Decision Table (Concept Guide Section 4):
 * Party + Direction + Purpose deterministically derives Advice Title, Voucher Prefix,
 * Debit/Credit accounting heads, Cash movement flag, and default narration.
 */
function resolveAdviceDecisionRule(partyType, direction, purpose, partyName = 'Party', bankAccountName = 'Bank / Cash A/c') {
  const pType = String(partyType || 'SUPPLIER').toUpperCase() === 'CUSTOMER' ? 'CUSTOMER' : 'SUPPLIER';
  const dir = String(direction || (pType === 'CUSTOMER' ? 'MONEY_IN' : 'PAY_OUT')).toUpperCase();
  const purp = String(purpose || 'AGAINST_BILL').toUpperCase();
  const bankLabel = bankAccountName || 'Bank / Cash A/c';

  if (pType === 'SUPPLIER') {
    if (dir === 'NO_CASH' || purp === 'CREDIT_DEBIT_ADJUSTMENT') {
      return {
        partyType: 'SUPPLIER',
        direction: 'NO_CASH',
        purpose: 'CREDIT_DEBIT_ADJUSTMENT',
        adviceTitle: 'ADJUSTMENT ADVICE',
        seriesCode: 'AA',
        voucherPrefix: 'JV',
        cashMoves: false,
        paymentDirection: null,
        debitAccount: `${partyName} (Supplier Ledger)`,
        creditAccount: 'Purchase Return / Vendor Credit Note A/c',
        defaultNarration: `Credit/Debit note adjustment in ${partyName} ledger (no cash movement).`,
      };
    }
    if (dir === 'MONEY_IN' || purp === 'REFUND_RECEIVED') {
      return {
        partyType: 'SUPPLIER',
        direction: 'MONEY_IN',
        purpose: 'REFUND_RECEIVED',
        adviceTitle: 'REFUND RECEIVED ADVICE',
        seriesCode: 'RFA',
        voucherPrefix: 'RV',
        cashMoves: true,
        paymentDirection: 'IN',
        debitAccount: bankLabel,
        creditAccount: `${partyName} (Supplier Refund / Debit Note)`,
        defaultNarration: `Refund received from supplier ${partyName} against returned goods / unused advance.`,
      };
    }
    if (purp === 'ADVANCE') {
      return {
        partyType: 'SUPPLIER',
        direction: 'PAY_OUT',
        purpose: 'ADVANCE',
        adviceTitle: 'PAYMENT ADVICE – ADVANCE',
        seriesCode: 'PA',
        voucherPrefix: 'PV',
        cashMoves: true,
        paymentDirection: 'OUT',
        debitAccount: `${partyName} (Supplier Advance Ledger)`,
        creditAccount: bankLabel,
        defaultNarration: `Advance paid to ${partyName}. Will be adjusted against upcoming supplier bills.`,
      };
    }
    if (purp === 'ON_ACCOUNT') {
      return {
        partyType: 'SUPPLIER',
        direction: 'PAY_OUT',
        purpose: 'ON_ACCOUNT',
        adviceTitle: 'PAYMENT ADVICE – ON ACCOUNT',
        seriesCode: 'PA',
        voucherPrefix: 'PV',
        cashMoves: true,
        paymentDirection: 'OUT',
        debitAccount: `${partyName} (Supplier Ledger - On Account)`,
        creditAccount: bankLabel,
        defaultNarration: `On-account payment to ${partyName} (without specific invoice allocation).`,
      };
    }
    return {
      partyType: 'SUPPLIER',
      direction: 'PAY_OUT',
      purpose: 'AGAINST_BILL',
      adviceTitle: 'PAYMENT ADVICE – AGAINST BILL',
      seriesCode: 'PA',
      voucherPrefix: 'PV',
      cashMoves: true,
      paymentDirection: 'OUT',
      debitAccount: `${partyName} (Supplier Ledger)`,
      creditAccount: bankLabel,
      defaultNarration: `Remittance paid to ${partyName} against supplier invoice(s) / bills.`,
    };
  }

  // CUSTOMER side
  if (dir === 'NO_CASH' || purp === 'CREDIT_DEBIT_ADJUSTMENT') {
    return {
      partyType: 'CUSTOMER',
      direction: 'NO_CASH',
      purpose: 'CREDIT_DEBIT_ADJUSTMENT',
      adviceTitle: 'ADJUSTMENT ADVICE',
      seriesCode: 'AA',
      voucherPrefix: 'JV',
      cashMoves: false,
      paymentDirection: null,
      debitAccount: 'Sales Return / Credit Note A/c',
      creditAccount: `${partyName} (Customer Ledger)`,
      defaultNarration: `Sales return / Credit note set-off against customer ${partyName} balance (no cash movement).`,
    };
  }
  if (dir === 'PAY_OUT' || purp === 'REFUND') {
    return {
      partyType: 'CUSTOMER',
      direction: 'PAY_OUT',
      purpose: 'REFUND',
      adviceTitle: 'REFUND PAYMENT ADVICE',
      seriesCode: 'RFA',
      voucherPrefix: 'PV',
      cashMoves: true,
      paymentDirection: 'OUT',
      debitAccount: `${partyName} (Customer Refund / CN)`,
      creditAccount: bankLabel,
      defaultNarration: `Refund paid to customer ${partyName} against sales return / cancelled advance.`,
    };
  }
  if (purp === 'ADVANCE') {
    return {
      partyType: 'CUSTOMER',
      direction: 'MONEY_IN',
      purpose: 'ADVANCE',
      adviceTitle: 'RECEIPT ADVICE – ADVANCE',
      seriesCode: 'RA',
      voucherPrefix: 'RV',
      cashMoves: true,
      paymentDirection: 'IN',
      debitAccount: bankLabel,
      creditAccount: `${partyName} (Customer Advance Liability)`,
      defaultNarration: `Advance received from customer ${partyName}. Will be adjusted against future sales invoice.`,
    };
  }
  if (purp === 'ON_ACCOUNT') {
    return {
      partyType: 'CUSTOMER',
      direction: 'MONEY_IN',
      purpose: 'ON_ACCOUNT',
      adviceTitle: 'RECEIPT ADVICE – ON ACCOUNT',
      seriesCode: 'RA',
      voucherPrefix: 'RV',
      cashMoves: true,
      paymentDirection: 'IN',
      debitAccount: bankLabel,
      creditAccount: `${partyName} (Customer Ledger - On Account)`,
      defaultNarration: `On-account receipt from ${partyName} (without specific invoice allocation).`,
    };
  }
  return {
    partyType: 'CUSTOMER',
    direction: 'MONEY_IN',
    purpose: 'AGAINST_BILL',
    adviceTitle: 'RECEIPT ADVICE – AGAINST INVOICE',
    seriesCode: 'RA',
    voucherPrefix: 'RV',
    cashMoves: true,
    paymentDirection: 'IN',
    debitAccount: bankLabel,
    creditAccount: `${partyName} (Customer Ledger)`,
    defaultNarration: `Receipt acknowledgement from ${partyName} against sales invoice(s).`,
  };
}

/**
 * Peeks next 9-digit advice number + voucher number without consuming the counter.
 */
async function peekNextAdviceNumber(dateInput = new Date(), voucherPrefix = 'PV', db = prisma) {
  if (db === prisma) await ensureAdviceTablesReady();
  const { financialYear, fyDigits } = computeFyInfo(dateInput);
  const series = await db.paymentAdviceSeries.findUnique({ where: { fyDigits } });
  const maxExisting = await db.paymentAdvice.aggregate({
    where: { fyDigits },
    _max: { runningSeq: true },
  });

  const nextSeq = Math.max(Number(series?.lastAdviceSeq || 0), Number(maxExisting?._max?.runningSeq || 0)) + 1;
  const adviceNo = format9DigitAdviceNo(fyDigits, nextSeq);

  const pfx = String(voucherPrefix || 'PV').toUpperCase();
  let vSeq = 1;
  if (pfx === 'PV') vSeq = Number(series?.lastPvSeq || 0) + 1;
  else if (pfx === 'RV') vSeq = Number(series?.lastRvSeq || 0) + 1;
  else vSeq = Number(series?.lastJvSeq || 0) + 1;

  return {
    adviceNo,
    voucherNo: `${pfx}-${String(vSeq).padStart(4, '0')}`,
    financialYear,
    fyDigits,
    runningSeq: nextSeq,
  };
}

/**
 * Atomically reserves and advances the 9-digit FY running counter inside a Prisma transaction.
 */
async function reserveNextAdviceSequence(tx, dateInput, voucherPrefix = 'PV', manualAdviceNo = null) {
  const { financialYear, fyDigits } = computeFyInfo(dateInput);
  let series = await tx.paymentAdviceSeries.findUnique({ where: { fyDigits } });
  if (!series) {
    series = await tx.paymentAdviceSeries.create({
      data: { fyDigits, financialYear, lastAdviceSeq: 0, lastPvSeq: 0, lastRvSeq: 0, lastJvSeq: 0 },
    });
  }

  const maxRow = await tx.paymentAdvice.aggregate({
    where: { fyDigits },
    _max: { runningSeq: true },
  });
  let nextSeq = Math.max(series.lastAdviceSeq, Number(maxRow?._max?.runningSeq || 0)) + 1;

  let finalAdviceNo = format9DigitAdviceNo(fyDigits, nextSeq);
  if (manualAdviceNo && /^[0-9]{9}$/.test(String(manualAdviceNo).trim())) {
    const clean = String(manualAdviceNo).trim();
    const dup = await tx.paymentAdvice.findUnique({ where: { adviceNo: clean } });
    if (!dup) {
      finalAdviceNo = clean;
      if (clean.startsWith(fyDigits)) {
        const parsedSeq = parseInt(clean.slice(4), 10);
        if (Number.isFinite(parsedSeq) && parsedSeq >= nextSeq) {
          nextSeq = parsedSeq;
        }
      }
    }
  } else {
    // Safety loop in case an imported 9-digit number already occupies that slot
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const candidate = format9DigitAdviceNo(fyDigits, nextSeq);
      const exists = await tx.paymentAdvice.findUnique({ where: { adviceNo: candidate } });
      if (!exists) {
        finalAdviceNo = candidate;
        break;
      }
      nextSeq += 1;
    }
  }

  const pfx = String(voucherPrefix || 'PV').toUpperCase();
  const nextPv = pfx === 'PV' ? series.lastPvSeq + 1 : series.lastPvSeq;
  const nextRv = pfx === 'RV' ? series.lastRvSeq + 1 : series.lastRvSeq;
  const nextJv = pfx === 'JV' ? series.lastJvSeq + 1 : series.lastJvSeq;
  const vSeq = pfx === 'PV' ? nextPv : (pfx === 'RV' ? nextRv : nextJv);

  await tx.paymentAdviceSeries.update({
    where: { id: series.id },
    data: {
      lastAdviceSeq: Math.max(series.lastAdviceSeq, nextSeq),
      lastPvSeq: nextPv,
      lastRvSeq: nextRv,
      lastJvSeq: nextJv,
    },
  });

  return {
    adviceNo: finalAdviceNo,
    voucherNo: `${pfx}-${String(vSeq).padStart(4, '0')}`,
    financialYear,
    fyDigits,
    runningSeq: nextSeq,
  };
}

/**
 * Unifies ERP Supplier Master, Customer Master, Finance `parties`, Ledger Balances,
 * and Open Advance balances so searchable dropdowns & emails always stay 100% rich and accurate.
 */
async function listUnifiedAdviceParties(search = '') {
  await ensureAdviceTablesReady();
  const [parties, suppliers, customers, advGroups, ledgerAgg] = await Promise.all([
    prisma.party.findMany({ orderBy: { name: 'asc' } }),
    prisma.supplier.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' } }),
    prisma.customer.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' } }),
    prisma.paymentAdviceAdvance.groupBy({
      by: ['partyId'],
      where: { balanceAmount: { gt: 0.01 }, status: { in: ['OPEN', 'PARTIAL'] } },
      _sum: { balanceAmount: true },
    }).catch(() => []),
    prisma.$queryRawUnsafe(`
      SELECT
        party_id,
        COUNT(*)::int AS txns_count,
        COALESCE(SUM(debit), 0)::numeric AS total_debit,
        COALESCE(SUM(credit), 0)::numeric AS total_credit,
        ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(TRIM(ref_no), '')), NULL) AS bill_refs
      FROM v_party_ledger
      GROUP BY party_id;
    `).catch(() => []),
  ]);

  const advMap = new Map();
  for (const g of advGroups || []) {
    advMap.set(g.partyId, round2(g._sum?.balanceAmount || 0));
  }

  const ledgerMap = new Map();
  for (const l of ledgerAgg || []) {
    ledgerMap.set(l.party_id, {
      txnsCount: Number(l.txns_count || 0),
      totalDebit: Number(l.total_debit || 0),
      totalCredit: Number(l.total_credit || 0),
      billRefs: Array.isArray(l.bill_refs) ? l.bill_refs : [],
    });
  }

  const supByName = new Map();
  const supById = new Map();
  for (const s of suppliers) {
    supById.set(s.id, s);
    supByName.set(String(s.name || '').trim().toUpperCase(), s);
  }

  const custByName = new Map();
  const custById = new Map();
  for (const c of customers) {
    custById.set(c.id, c);
    custByName.set(String(c.name || '').trim().toUpperCase(), c);
  }

  const unifiedMap = new Map();

  for (const p of parties) {
    const normName = String(p.name || '').trim().toUpperCase();
    const matchedSup = supById.get(p.id) || supByName.get(normName) || null;
    const matchedCust = custById.get(p.id) || custByName.get(normName) || null;

    const pType = String(p.type || '').toUpperCase() === 'CUSTOMER' ? 'CUSTOMER' : 'SUPPLIER';
    const email = p.email || matchedSup?.email || matchedCust?.email || '';
    const phone = p.phone || matchedSup?.phone || matchedCust?.phone || '';
    const gstin = p.gstin || matchedSup?.gstin || matchedCust?.gstin || '';
    const address = p.address || matchedSup?.address || matchedCust?.address || '';
    const pan = matchedSup?.pan || (gstin && gstin.length >= 12 ? gstin.slice(2, 12) : '') || '';

    const agg = ledgerMap.get(p.id) || { txnsCount: 0, totalDebit: 0, totalCredit: 0, billRefs: [] };
    const openingSigned = String(p.openingBalanceType || 'DR').toUpperCase() === 'CR'
      ? -Number(p.openingBalance || 0)
      : Number(p.openingBalance || 0);
    const closingBalance = round2(openingSigned + agg.totalDebit - agg.totalCredit);

    unifiedMap.set(p.id, {
      id: p.id,
      partyType: pType,
      isExpenseParty: String(p.id || '').startsWith('EXP-PARTY-'),
      name: p.name,
      email,
      phone,
      gstin,
      pan,
      address,
      supplierId: matchedSup?.id || null,
      customerId: matchedCust?.id || null,
      contactPerson: matchedSup?.contactPerson || matchedCust?.contactPerson || '',
      txnsCount: agg.txnsCount,
      closingBalance,
      openAdvanceBalance: advMap.get(p.id) || 0,
      billRefs: agg.billRefs,
    });
  }

  for (const s of suppliers) {
    const normName = String(s.name || '').trim().toUpperCase();
    const alreadyExists = Array.from(unifiedMap.values()).some(
      (u) => u.supplierId === s.id || u.name.trim().toUpperCase() === normName
    );
    if (!alreadyExists) {
      unifiedMap.set(s.id, {
        id: s.id,
        partyType: 'SUPPLIER',
        isExpenseParty: false,
        name: s.name,
        email: s.email || '',
        phone: s.phone || '',
        gstin: s.gstin || '',
        pan: s.pan || (s.gstin && s.gstin.length >= 12 ? s.gstin.slice(2, 12) : '') || '',
        address: s.address || '',
        supplierId: s.id,
        customerId: null,
        contactPerson: s.contactPerson || '',
        txnsCount: 0,
        closingBalance: 0,
        openAdvanceBalance: advMap.get(s.id) || 0,
        billRefs: [],
      });
    }
  }

  for (const c of customers) {
    const normName = String(c.name || '').trim().toUpperCase();
    const alreadyExists = Array.from(unifiedMap.values()).some(
      (u) => u.customerId === c.id || u.name.trim().toUpperCase() === normName
    );
    if (!alreadyExists) {
      unifiedMap.set(c.id, {
        id: c.id,
        partyType: 'CUSTOMER',
        isExpenseParty: false,
        name: c.name,
        email: c.email || '',
        phone: c.phone || '',
        gstin: c.gstin || '',
        pan: (c.gstin && c.gstin.length >= 12 ? c.gstin.slice(2, 12) : '') || '',
        address: c.address || '',
        supplierId: null,
        customerId: c.id,
        contactPerson: c.contactPerson || '',
        txnsCount: 0,
        closingBalance: 0,
        openAdvanceBalance: advMap.get(c.id) || 0,
        billRefs: [],
      });
    }
  }

  let list = Array.from(unifiedMap.values()).sort((a, b) => {
    if (b.txnsCount !== a.txnsCount) return b.txnsCount - a.txnsCount;
    return a.name.localeCompare(b.name);
  });
  if (search && String(search).trim()) {
    list = filterAndRankFuzzy(list, search, (p) => [
      p.name,
      p.email,
      p.phone,
      p.gstin,
      ...(p.billRefs || [])
    ]);
  }
  return list;
}

/**
 * Ensures a party exists in `parties` table (so payments FK/joins work even if newly chosen from Supplier/Customer master).
 */
async function ensurePartySyncedInDb(partyObj, tx = prisma) {
  if (!partyObj || !partyObj.id) return null;
  const existing = await tx.party.findUnique({ where: { id: partyObj.id } });
  if (existing) {
    // Backfill blank email/phone/gstin if master gained details
    if ((!existing.email && partyObj.email) || (!existing.phone && partyObj.phone) || (!existing.gstin && partyObj.gstin)) {
      await tx.party.update({
        where: { id: existing.id },
        data: {
          email: existing.email || partyObj.email || null,
          phone: existing.phone || partyObj.phone || null,
          gstin: existing.gstin || partyObj.gstin || null,
          address: existing.address || partyObj.address || null,
        },
      });
    }
    return existing;
  }
  return tx.party.create({
    data: {
      id: partyObj.id,
      type: partyObj.partyType || 'SUPPLIER',
      name: partyObj.name,
      email: partyObj.email || null,
      phone: partyObj.phone || null,
      gstin: partyObj.gstin || null,
      address: partyObj.address || null,
      openingBalanceType: partyObj.partyType === 'CUSTOMER' ? 'DR' : 'CR',
    },
  });
}

/**
 * Fetches pending bills/invoices, return notes, unadjusted advances, and ledger closing balance for a party.
 */
async function getPartyOpenContext(partyId, rawPartyType = '') {
  await ensureAdviceTablesReady();
  const allParties = await listUnifiedAdviceParties();
  const party = allParties.find((p) => p.id === partyId) || null;
  const pName = party?.name || '';
  const resolvedType = (rawPartyType || party?.partyType || 'SUPPLIER').toUpperCase();

  // 1. Open pending bills from v_finance_documents (oldest first per PDF Screen B)
  // Includes real invoice taxable subtotal & GST components from DB so payment advice never invents GST
  const pendingDocs = await prisma.$queryRawUnsafe(`
    SELECT
      doc_type,
      doc_id,
      doc_no,
      doc_date::text AS doc_date,
      direction,
      subtotal::numeric AS subtotal,
      tax_cgst::numeric AS tax_cgst,
      tax_sgst::numeric AS tax_sgst,
      tax_igst::numeric AS tax_igst,
      grand_total::numeric AS grand_total,
      paid_amount::numeric AS paid_amount,
      balance::numeric AS balance,
      payment_status
    FROM v_finance_documents
    WHERE (party_id = $1 OR ($2 <> '' AND LOWER(TRIM(party_name)) = LOWER(TRIM($2))))
      AND COALESCE(document_status, '') <> 'CANCELLED'
      AND balance > 0.5
    ORDER BY doc_date ASC, doc_no ASC;
  `, partyId, pName);

  // 2. Open Purchase/Sales Return Credit/Debit Notes
  let returnNotes = [];
  if (resolvedType === 'SUPPLIER') {
    const candidateSupplierIds = Array.from(new Set([party?.supplierId, partyId].filter(Boolean)));
    const prs = await prisma.purchaseReturn.findMany({
      where: {
        po: {
          OR: [
            ...(candidateSupplierIds.length > 0 ? [{ supplierId: { in: candidateSupplierIds } }] : []),
            ...(pName ? [{ supplier: { name: { equals: pName, mode: 'insensitive' } } }] : []),
          ],
        },
      },
      include: { po: { select: { referenceNo: true, grandTotal: true } } },
      orderBy: { returnDate: 'asc' },
    }).catch((e) => {
      console.warn('[paymentAdvice.getPartyOpenContext] PurchaseReturn lookup skipped:', e.message);
      return [];
    });
    returnNotes = prs.map((r) => ({
      docType: 'PURCHASE_RETURN',
      docId: r.id,
      docNo: r.debitNoteNumber || r.referenceNo,
      docDate: r.returnDate ? new Date(r.returnDate).toISOString().slice(0, 10) : '',
      details: `Debit Note / Purchase Return (${r.returnReason}) - PO ${r.po?.referenceNo || ''}`,
      docAmount: round2(r.returnQty),
      pendingBefore: round2(r.returnQty),
      isReturnNote: true,
    }));
  } else {
    const candidateCustomerIds = Array.from(new Set([party?.customerId, partyId].filter(Boolean)));
    const srs = await prisma.salesReturn.findMany({
      where: {
        order: {
          OR: [
            ...(candidateCustomerIds.length > 0 ? [{ customerId: { in: candidateCustomerIds } }] : []),
            ...(pName ? [{ customerName: { equals: pName, mode: 'insensitive' } }] : []),
          ],
        },
      },
      include: { order: { select: { docNo: true } } },
      orderBy: { createdAt: 'asc' },
    }).catch((e) => {
      console.warn('[paymentAdvice.getPartyOpenContext] SalesReturn lookup skipped:', e.message);
      return [];
    });
    returnNotes = srs.map((r) => ({
      docType: 'SALES_RETURN',
      docId: r.id,
      docNo: r.returnNo,
      docDate: r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : '',
      details: `Credit Note / Sales Return (${r.reason}) - Inv ${r.order?.docNo || ''}`,
      docAmount: round2(r.refundAmount || 0),
      pendingBefore: round2(r.refundAmount || 0),
      isReturnNote: true,
    }));
  }

  // 3. Unadjusted Open Advances (PDF Screen B Banner: "Mathan & Co has Rs 2,000 unadjusted advance - apply?")
  const openAdvances = await prisma.paymentAdviceAdvance.findMany({
    where: {
      partyId,
      balanceAmount: { gt: 0.01 },
      status: { in: ['OPEN', 'PARTIAL'] },
    },
    orderBy: { advanceDate: 'asc' },
  });

  const totalUnadjustedAdvance = round2(
    openAdvances.reduce((sum, a) => sum + Number(a.balanceAmount || 0), 0)
  );

  // 4. Recent Advice History & Party Ledger Preview (Concept Guide Page 6 Section 8)
  const [recentAdvices, ledgerRows] = await Promise.all([
    prisma.paymentAdvice.findMany({
      where: { partyId, isDeleted: false, status: { not: 'CANCELLED' } },
      orderBy: [{ adviceDate: 'desc' }, { runningSeq: 'desc' }],
      take: 10,
    }),
    prisma.$queryRawUnsafe(`
      SELECT
        txn_date::text AS txn_date,
        txn_type,
        ref_no,
        description,
        debit::numeric AS debit,
        credit::numeric AS credit
      FROM v_party_ledger
      WHERE party_id = $1
      ORDER BY txn_date DESC, ref_no DESC
      LIMIT 10;
    `, partyId).catch(() => []),
  ]);

  return {
    party,
    pendingDocuments: pendingDocs.map((d) => {
      const sub = round2(d.subtotal);
      const gst = round2(Number(d.tax_cgst || 0) + Number(d.tax_sgst || 0) + Number(d.tax_igst || 0));
      const taxSummary = gst > 0 ? `Taxable ₹${sub.toFixed(2)} + GST ₹${gst.toFixed(2)}` : '';
      return {
        docType: d.doc_type,
        docId: d.doc_id,
        docNo: d.doc_no,
        docDate: String(d.doc_date || '').slice(0, 10),
        details: `${d.doc_type.replace(/_/g, ' ')} (${d.payment_status})`,
        taxSummary,
        taxableAmount: sub,
        gstAmount: gst,
        cgst: round2(d.tax_cgst),
        sgst: round2(d.tax_sgst),
        igst: round2(d.tax_igst),
        docAmount: round2(d.grand_total),
        paidAmount: round2(d.paid_amount),
        pendingBefore: round2(d.balance),
        isReturnNote: false,
      };
    }),
    returnNotes,
    openAdvances: openAdvances.map((a) => ({
      id: a.id,
      adviceId: a.adviceId,
      adviceNo: a.adviceNo,
      voucherNo: a.voucherNo,
      advanceDate: a.advanceDate ? new Date(a.advanceDate).toISOString().slice(0, 10) : '',
      advanceAmount: round2(a.advanceAmount),
      adjustedAmount: round2(a.adjustedAmount),
      balanceAmount: round2(a.balanceAmount),
      status: a.status,
    })),
    totalUnadjustedAdvance,
    recentAdvices: recentAdvices.map(serializeAdvice),
    ledgerPreview: (ledgerRows || []).map((r) => ({
      txnDate: String(r.txn_date || '').slice(0, 10),
      txnType: r.txn_type,
      refNo: r.ref_no,
      description: r.description,
      debit: round2(r.debit),
      credit: round2(r.credit),
    })),
  };
}

function serializeAdvice(row) {
  if (!row) return null;
  return {
    ...row,
    adviceDate: row.adviceDate ? new Date(row.adviceDate).toISOString().slice(0, 10) : '',
    bankAccountId: row.bankAccountId !== null && row.bankAccountId !== undefined ? String(row.bankAccountId) : null,
    linkedPaymentId: row.linkedPaymentId !== null && row.linkedPaymentId !== undefined ? String(row.linkedPaymentId) : null,
    grossAmount: round2(row.grossAmount),
    taxableAmount: round2(row.taxableAmount),
    gstRate: round2(row.gstRate),
    gstAmount: round2(row.gstAmount),
    advanceAdjusted: round2(row.advanceAdjusted),
    tdsAmount: round2(row.tdsAmount),
    netAmount: round2(row.netAmount),
    unallocatedAdvance: round2(row.unallocatedAdvance),
    customerAdviceFileUrl: row.customerAdviceFileUrl || null,
    customerAdviceFileName: row.customerAdviceFileName || null,
    allocations: Array.isArray(row.allocations)
      ? row.allocations.map((a) => ({
          ...a,
          docAmount: round2(a.docAmount),
          pendingBefore: round2(a.pendingBefore),
          allocatedAmount: round2(a.allocatedAmount),
        }))
      : [],
    advances: Array.isArray(row.advances)
      ? row.advances.map((a) => ({
          ...a,
          advanceDate: a.advanceDate ? new Date(a.advanceDate).toISOString().slice(0, 10) : '',
          advanceAmount: round2(a.advanceAmount),
          adjustedAmount: round2(a.adjustedAmount),
          balanceAmount: round2(a.balanceAmount),
        }))
      : [],
  };
}

/**
 * Lists Payment Advices with KPI metrics & filtering
 */
async function listPaymentAdvices(query = {}) {
  await ensureAdviceTablesReady();
  const {
    search = '',
    partyType = 'ALL',
    direction = 'ALL',
    purpose = 'ALL',
    status = 'ALL',
    finYear = 'ALL',
    from = '',
    to = '',
    partyId = '',
    page = 1,
    limit = 25,
  } = query;

  const where = { isDeleted: false };
  if (partyType && partyType.toUpperCase() !== 'ALL') where.partyType = partyType.toUpperCase();
  if (direction && direction.toUpperCase() !== 'ALL') where.direction = direction.toUpperCase();
  if (purpose && purpose.toUpperCase() !== 'ALL') where.purpose = purpose.toUpperCase();
  if (status && status.toUpperCase() !== 'ALL') where.status = status.toUpperCase();
  if (finYear && finYear.toUpperCase() !== 'ALL') where.financialYear = finYear;
  if (partyId && String(partyId).trim()) where.partyId = String(partyId).trim();
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    where.adviceDate = { ...(where.adviceDate || {}), gte: new Date(`${from}T00:00:00Z`) };
  }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    where.adviceDate = { ...(where.adviceDate || {}), lte: new Date(`${to}T23:59:59Z`) };
  }
  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { adviceNo: { contains: q, mode: 'insensitive' } },
      { voucherNo: { contains: q, mode: 'insensitive' } },
      { partyName: { contains: q, mode: 'insensitive' } },
      { partyEmail: { contains: q, mode: 'insensitive' } },
      { partyGstin: { contains: q, mode: 'insensitive' } },
      { referenceNo: { contains: q, mode: 'insensitive' } },
      { adviceTitle: { contains: q, mode: 'insensitive' } },
    ];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 25));

  const [total, rows, allForSummary, openAdvSum, seriesRows] = await Promise.all([
    prisma.paymentAdvice.count({ where }),
    prisma.paymentAdvice.findMany({
      where,
      include: { allocations: { orderBy: { sortOrder: 'asc' } }, advances: true },
      orderBy: [{ adviceDate: 'desc' }, { runningSeq: 'desc' }, { createdAt: 'desc' }],
      skip: (pageNum - 1) * limitNum,
      take: limitNum,
    }),
    prisma.paymentAdvice.findMany({
      where: { isDeleted: false, status: { not: 'CANCELLED' } },
      select: { partyType: true, direction: true, netAmount: true, sentStatus: true, status: true },
    }),
    prisma.paymentAdviceAdvance.aggregate({
      where: { balanceAmount: { gt: 0 }, status: { in: ['OPEN', 'PARTIAL'] } },
      _sum: { balanceAmount: true },
    }),
    prisma.paymentAdviceSeries.findMany({ orderBy: { fyDigits: 'desc' } }),
  ]);

  let totalSupplierPaid = 0;
  let totalCustomerReceived = 0;
  let emailedCount = 0;
  let draftCount = 0;
  for (const r of allForSummary) {
    const amt = Number(r.netAmount || 0);
    if (r.partyType === 'SUPPLIER' && r.direction === 'PAY_OUT') totalSupplierPaid += amt;
    if (r.partyType === 'CUSTOMER' && r.direction === 'MONEY_IN') totalCustomerReceived += amt;
    if (r.sentStatus === 'SENT') emailedCount += 1;
    if (r.status === 'DRAFT') draftCount += 1;
  }

  return {
    rows: rows.map(serializeAdvice),
    summary: {
      totalCount: allForSummary.length,
      totalSupplierPaid: round2(totalSupplierPaid),
      totalCustomerReceived: round2(totalCustomerReceived),
      totalUnadjustedAdvance: round2(openAdvSum?._sum?.balanceAmount || 0),
      emailedCount,
      draftCount,
    },
    availableFinYears: seriesRows.map((s) => s.financialYear),
    meta: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.max(1, Math.ceil(total / limitNum)),
    },
  };
}

/**
 * Helper to clean/reverse linked Payment + PaymentAllocation + PaymentAdviceAdvance consumption inside a tx.
 */
async function teardownLinkedFinancialEffects(tx, existingAdvice) {
  if (!existingAdvice) return;

  // 1. Reverse adjustments made to prior PaymentAdviceAdvance records via `ADVANCE_ADJUST` allocation lines
  const adjLines = (existingAdvice.allocations || []).filter((a) => a.docType === 'ADVANCE_ADJUST' && a.docId);
  for (const line of adjLines) {
    const srcAdv = await tx.paymentAdviceAdvance.findUnique({ where: { id: line.docId } });
    if (srcAdv) {
      const restoreAmt = Math.abs(Number(line.allocatedAmount || 0));
      const newAdjusted = Math.max(0, round2(Number(srcAdv.adjustedAmount) - restoreAmt));
      const newBalance = Math.min(round2(srcAdv.advanceAmount), round2(Number(srcAdv.balanceAmount) + restoreAmt));
      await tx.paymentAdviceAdvance.update({
        where: { id: srcAdv.id },
        data: {
          adjustedAmount: newAdjusted,
          balanceAmount: newBalance,
          status: newBalance >= Number(srcAdv.advanceAmount) - 0.01 ? 'OPEN' : 'PARTIAL',
        },
      });
    }
  }

  // 2. Revert linked `payments` ledger entry + `bank_accounts` balance if previously synced
  if (existingAdvice.linkedPaymentId) {
    const pId = Number(existingAdvice.linkedPaymentId);
    const oldPay = await tx.$queryRawUnsafe(`SELECT id, direction, bank_account_id, amount FROM payments WHERE id = $1 LIMIT 1;`, pId);
    if (oldPay && oldPay[0]) {
      const row = oldPay[0];
      if (row.bank_account_id) {
        const revertDelta = row.direction === 'OUT' ? Number(row.amount) : -Number(row.amount);
        await tx.$executeRawUnsafe(`UPDATE bank_accounts SET current_balance = current_balance + $1 WHERE id = $2;`, revertDelta, Number(row.bank_account_id));
      }
      await tx.$executeRawUnsafe(`DELETE FROM payment_allocations WHERE payment_id = $1;`, pId);
      await tx.$executeRawUnsafe(`DELETE FROM payments WHERE id = $1;`, pId);
    }
  }
}

/**
 * Applies ledger sync + advance allocations when creating or updating a non-DRAFT Payment Advice.
 */
async function applyFinancialEffects(tx, {
  adviceId,
  adviceNo,
  voucherNo,
  adviceDateIso,
  partyId,
  partyType,
  direction,
  purpose,
  bankAccountId,
  paymentMode,
  referenceNo,
  netAmount,
  unallocatedAdvance,
  narration,
  allocations,
  advanceAdjustIds,
  syncToLedger,
  status,
  userId,
}) {
  let linkedPaymentId = null;

  // 1. If unallocatedAdvance / Advance purpose creates an advance credit
  await tx.paymentAdviceAdvance.deleteMany({ where: { adviceId } });
  const advCreatedAmt = round2(unallocatedAdvance);
  if (status !== 'CANCELLED' && status !== 'DRAFT' && advCreatedAmt > 0.01) {
    await tx.paymentAdviceAdvance.create({
      data: {
        adviceId,
        partyId,
        partyType,
        adviceNo,
        voucherNo,
        advanceDate: new Date(`${adviceDateIso}T00:00:00Z`),
        advanceAmount: advCreatedAmt,
        adjustedAmount: 0,
        balanceAmount: advCreatedAmt,
        status: 'OPEN',
      },
    });
  }

  // 2. Apply advance deductions from prior open advances (PDF Worked Example 1 Page 2)
  if (status !== 'CANCELLED' && status !== 'DRAFT' && Array.isArray(advanceAdjustIds)) {
    for (const item of advanceAdjustIds) {
      const amtToUse = round2(item.amount);
      if (!item.advanceId || amtToUse <= 0) continue;
      const srcAdv = await tx.paymentAdviceAdvance.findUnique({ where: { id: item.advanceId } });
      if (srcAdv && Number(srcAdv.balanceAmount) >= amtToUse - 0.01) {
        const nextAdjusted = round2(Number(srcAdv.adjustedAmount) + amtToUse);
        const nextBalance = Math.max(0, round2(Number(srcAdv.balanceAmount) - amtToUse));
        await tx.paymentAdviceAdvance.update({
          where: { id: srcAdv.id },
          data: {
            adjustedAmount: nextAdjusted,
            balanceAmount: nextBalance,
            status: nextBalance <= 0.01 ? 'ADJUSTED' : 'PARTIAL',
          },
        });
      }
    }
  }

  // 3. Sync cash payout / receipt to `payments` + `payment_allocations` + `bank_accounts`
  if (syncToLedger && status !== 'DRAFT' && status !== 'CANCELLED' && direction !== 'NO_CASH' && netAmount > 0.01) {
    const payDir = direction === 'MONEY_IN' ? 'IN' : 'OUT';
    const paymentNo = `PA-${adviceNo}`;
    const validModes = ['CASH', 'BANK', 'UPI', 'CHEQUE', 'NEFT', 'RTGS', 'IMPS'];
    const modeUpper = validModes.includes(String(paymentMode || '').toUpperCase())
      ? String(paymentMode).toUpperCase()
      : 'NEFT';

    const insertedPay = await tx.$queryRawUnsafe(`
      INSERT INTO payments (
        payment_no, direction, party_id, bank_account_id, pay_date,
        mode, reference_no, amount, notes, created_by, created_at
      ) VALUES (
        $1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10, now()
      )
      RETURNING id;
    `,
    paymentNo,
    payDir,
    partyId,
    bankAccountId ? Number(bankAccountId) : null,
    adviceDateIso,
    modeUpper,
    referenceNo || adviceNo,
    netAmount,
    narration || `${voucherNo} | Advice #${adviceNo}`,
    String(userId || 'SYSTEM')
    );

    linkedPaymentId = BigInt(insertedPay[0].id);

    for (const line of allocations) {
      if (!line.isDeduction && line.docId && Number(line.allocatedAmount) > 0 && ['PURCHASE_ORDER', 'ASSET_PO', 'EXPENSE', 'SALES_INVOICE', 'SALES_ORDER'].includes(line.docType)) {
        const storedDocType = line.docType === 'SALES_ORDER' ? 'SALES_INVOICE' : line.docType;
        const allocAmt = round2(line.allocatedAmount);
        await tx.$executeRawUnsafe(`
          INSERT INTO payment_allocations (payment_id, doc_type, doc_id, kind, amount, created_at)
          VALUES ($1, $2, $3, $4, $5, now());
        `, Number(linkedPaymentId), storedDocType, line.docId, purpose === 'ADVANCE' ? 'ADVANCE' : 'AGAINST_BILL', allocAmt);

        if (storedDocType === 'SALES_INVOICE' && purpose !== 'ADVANCE') {
          const invRows = await tx.$queryRawUnsafe(`
            SELECT grand_total, COALESCE(amount_paid, 0) AS amount_paid
            FROM customer_orders
            WHERE id = $1 AND deleted_at IS NULL AND type IN ('Invoice', 'Tax Invoice', 'POS')
            LIMIT 1;
          `, line.docId);
          if (invRows && invRows.length > 0) {
            const grandTotal = Number(invRows[0].grand_total || 0);
            const nextPaid = Math.max(0, round2(Number(invRows[0].amount_paid || 0) + allocAmt));
            const nextStatus = nextPaid >= grandTotal - 1 && grandTotal > 0 ? 'PAID' : (nextPaid > 0.01 ? 'PARTIAL' : 'PENDING');
            await tx.$executeRawUnsafe(`
              UPDATE customer_orders SET amount_paid = $1, payment_status = $2, updated_at = now() WHERE id = $3;
            `, nextPaid, nextStatus, line.docId);
          }
        }
      }
    }

    if (advCreatedAmt > 0.01) {
      await tx.$executeRawUnsafe(`
        INSERT INTO payment_allocations (payment_id, doc_type, doc_id, kind, amount, created_at)
        VALUES ($1, $2, NULL, 'ADVANCE', $3, now());
      `, Number(linkedPaymentId), partyType === 'CUSTOMER' ? 'SALES_INVOICE' : 'PURCHASE_ORDER', advCreatedAmt);
    }

    if (bankAccountId) {
      const delta = payDir === 'IN' ? netAmount : -netAmount;
      await tx.$executeRawUnsafe(`UPDATE bank_accounts SET current_balance = current_balance + $1 WHERE id = $2;`, delta, Number(bankAccountId));
    }
  }

  return linkedPaymentId;
}

/**
 * Normalizes and validates allocation rows with strict accounting separation:
 * - AGAINST_BILL: must allocate to >= 1 invoice/bill; excess > bills only becomes advance if overpaid.
 * - ADVANCE: ₹0 bill adjustment; full net payment becomes unadjusted pre-invoice advance.
 * - ON_ACCOUNT: ₹0 bill adjustment & ₹0 advance; directly settles party ledger balance without linking specific invoices.
 */
function buildValidatedAllocations({ rawAllocations = [], advanceAdjustIds = [], grossPaymentInput = 0, tdsInput = 0, purpose = 'AGAINST_BILL', partyType = 'SUPPLIER' }) {
  const billLines = [];
  let positiveAllocated = 0;
  let creditNoteOffset = 0;

  if (purpose !== 'ADVANCE' && purpose !== 'ON_ACCOUNT') {
    rawAllocations.forEach((raw, idx) => {
      const amt = round2(raw.allocatedAmount);
      if (amt <= 0) return;
      const docType = String(raw.docType || (partyType === 'CUSTOMER' ? 'SALES_INVOICE' : 'PURCHASE_ORDER')).toUpperCase();
      const isReturnDeduction = docType === 'SALES_RETURN' || docType === 'PURCHASE_RETURN';
      const maxCap = round2(raw.pendingBefore || raw.docAmount || amt);

      if (isReturnDeduction && purpose !== 'REFUND' && purpose !== 'REFUND_RECEIVED' && maxCap > 0 && amt > maxCap + 0.01) {
        throw new Error(`Credit/Debit Note ${raw.docNo} cannot be adjusted for more than its value (₹${maxCap.toFixed(2)}).`);
      }
      if (purpose === 'REFUND' || purpose === 'REFUND_RECEIVED') {
        if (maxCap > 0 && amt > maxCap + 0.01) {
          throw new Error(`Refund against ${raw.docNo} cannot exceed available credit/return balance (₹${maxCap.toFixed(2)}).`);
        }
      }

      billLines.push({
        docType,
        docId: raw.docId || null,
        docNo: String(raw.docNo || `DOC-${idx + 1}`),
        docDate: String(raw.docDate || ''),
        details: String(raw.details || docType.replace(/_/g, ' ')),
        docAmount: round2(raw.docAmount || maxCap),
        pendingBefore: round2(raw.pendingBefore || maxCap),
        allocatedAmount: amt,
        isDeduction: Boolean(raw.isDeduction || (isReturnDeduction && purpose === 'CREDIT_DEBIT_ADJUSTMENT')),
        sortOrder: idx,
      });

      if (isReturnDeduction && purpose === 'CREDIT_DEBIT_ADJUSTMENT') {
        creditNoteOffset += amt;
      } else {
        positiveAllocated += amt;
      }
    });
  }

  // Strictly block AGAINST_BILL when zero invoices/bills are allocated — prevent silent advance conversion!
  if (purpose === 'AGAINST_BILL' && positiveAllocated <= 0) {
    throw new Error(
      'For Against Bill settlement, allocate an amount to one or more invoice/bill rows — or change Purpose to Advance Payment or On Account.'
    );
  }

  // Add Prior Advance Adjusted rows (shown as "Less: advance already paid" in PDF Page 2!)
  let totalAdvAdjusted = 0;
  if (purpose !== 'ADVANCE' && Array.isArray(advanceAdjustIds)) {
    advanceAdjustIds.forEach((adv, aIdx) => {
      const useAmt = round2(adv.amount);
      if (useAmt <= 0) return;
      totalAdvAdjusted += useAmt;
      billLines.push({
        docType: 'ADVANCE_ADJUST',
        docId: adv.advanceId,
        docNo: adv.adviceNo || 'ADV',
        docDate: adv.advanceDate || '',
        details: 'Less: Advance already paid / adjusted',
        docAmount: round2(adv.balanceAmount || useAmt),
        pendingBefore: round2(adv.balanceAmount || useAmt),
        allocatedAmount: useAmt,
        isDeduction: true,
        sortOrder: billLines.length + aIdx,
      });
    });
  }

  const netPaid = round2(grossPaymentInput);
  const tds = round2(tdsInput);
  const effectivePool = round2(netPaid + totalAdvAdjusted + tds + creditNoteOffset);

  if (positiveAllocated > effectivePool + 0.5) {
    throw new Error(
      `Total allocations (₹${positiveAllocated.toFixed(2)}) exceed payment + advance/TDS pool (₹${effectivePool.toFixed(2)}).`
    );
  }

  // Advance calculation strictly separated per Purpose:
  let unallocatedAdvance = 0;
  if (purpose === 'ADVANCE') {
    unallocatedAdvance = netPaid;
    billLines.push({
      docType: 'ADVANCE_DEPOSIT',
      docId: null,
      docNo: 'ADVANCE',
      docDate: '',
      details: partyType === 'CUSTOMER' ? 'Advance received - against future invoice' : 'Advance paid - against future supply',
      docAmount: 0,
      pendingBefore: 0,
      allocatedAmount: netPaid,
      isDeduction: false,
      sortOrder: billLines.length,
    });
  } else if (purpose === 'ON_ACCOUNT') {
    unallocatedAdvance = 0;
    billLines.push({
      docType: 'ON_ACCOUNT',
      docId: null,
      docNo: 'ON-ACCOUNT',
      docDate: '',
      details: partyType === 'CUSTOMER' ? 'On-Account receipt (general ledger credit)' : 'On-Account payment (general ledger reduction)',
      docAmount: 0,
      pendingBefore: 0,
      allocatedAmount: netPaid,
      isDeduction: false,
      sortOrder: billLines.length,
    });
  } else if (purpose === 'AGAINST_BILL') {
    const excessOverBills = round2(Math.max(0, netPaid - Math.max(0, positiveAllocated - totalAdvAdjusted - creditNoteOffset)));
    if (excessOverBills > 0.01) {
      unallocatedAdvance = excessOverBills;
      billLines.push({
        docType: 'EXCESS_ADVANCE',
        docId: null,
        docNo: 'EXCESS-ADV',
        docDate: '',
        details: 'Excess paid above bills retained as Party Advance',
        docAmount: 0,
        pendingBefore: 0,
        allocatedAmount: excessOverBills,
        isDeduction: false,
        sortOrder: billLines.length,
      });
    }
  }

  const grossAmount = positiveAllocated > 0 ? round2(positiveAllocated) : round2(netPaid + totalAdvAdjusted);

  return {
    billLines,
    grossAmount,
    advanceAdjusted: round2(totalAdvAdjusted),
    tdsAmount: tds,
    netAmount: netPaid,
    unallocatedAdvance,
  };
}

const SYNTHETIC_ALLOC_DOC_TYPES = new Set([
  'ADVANCE_ADJUST',
  'ON_ACCOUNT',
  'ADVANCE_DEPOSIT',
  'EXCESS_ADVANCE',
]);

/**
 * Derives authoritative GST summary without generating fake GST on payments:
 * - AGAINST_BILL: pulls real invoice taxable base (subtotal) & GST (cgst+sgst+igst) from
 *   underlying v_finance_documents rows, pro-rated strictly by settled ratio per invoice.
 * - ADVANCE: only if an explicit GST % is provided, splits net advance INCLUSIVELY so
 *   taxableAmount + gstAmount === netAmount.
 * - ON_ACCOUNT / REFUND / ADJUSTMENT: zero payment-level tax (0, 0, 0).
 */
async function deriveAdviceTaxSummary(tx, { purpose = 'AGAINST_BILL', billLines = [], netAmount = 0, gstRateInput = 0 }) {
  if (purpose === 'ADVANCE') {
    const rate = round2(gstRateInput);
    const total = round2(netAmount);
    if (rate > 0 && total > 0) {
      const taxable = round2(total / (1 + rate / 100));
      const gst = round2(total - taxable);
      return { taxableAmount: taxable, gstRate: rate, gstAmount: gst };
    }
    return { taxableAmount: 0, gstRate: 0, gstAmount: 0 };
  }

  if (purpose !== 'AGAINST_BILL') {
    return { taxableAmount: 0, gstRate: 0, gstAmount: 0 };
  }

  const realBills = (billLines || []).filter(
    (b) => !b.isDeduction && !SYNTHETIC_ALLOC_DOC_TYPES.has(b.docType) && b.docId
  );
  if (realBills.length === 0) {
    return { taxableAmount: 0, gstRate: 0, gstAmount: 0 };
  }

  const docIds = [...new Set(realBills.map((b) => String(b.docId)))];
  let docRows = [];
  try {
    docRows = await tx.$queryRawUnsafe(`
      SELECT
        doc_type,
        doc_id::text AS doc_id,
        COALESCE(subtotal, 0)::float8 AS subtotal,
        COALESCE(tax_cgst, 0)::float8 AS tax_cgst,
        COALESCE(tax_sgst, 0)::float8 AS tax_sgst,
        COALESCE(tax_igst, 0)::float8 AS tax_igst,
        COALESCE(grand_total, 0)::float8 AS grand_total
      FROM v_finance_documents
      WHERE doc_id::text = ANY($1::text[]);
    `, docIds);
  } catch {
    docRows = [];
  }

  const docMap = new Map(
    (docRows || []).map((d) => [`${String(d.doc_type).toUpperCase()}::${d.doc_id}`, d])
  );

  let totalTaxable = 0;
  let totalGst = 0;

  for (const line of realBills) {
    const key = `${String(line.docType).toUpperCase()}::${String(line.docId)}`;
    const dbDoc = docMap.get(key) || (docRows || []).find((d) => d.doc_id === String(line.docId));
    if (!dbDoc) continue;

    const docGrand = round2(dbDoc.grand_total);
    const docTax = round2(Number(dbDoc.tax_cgst || 0) + Number(dbDoc.tax_sgst || 0) + Number(dbDoc.tax_igst || 0));
    const docSubtotal = round2(dbDoc.subtotal) > 0
      ? round2(dbDoc.subtotal)
      : round2(Math.max(0, docGrand - docTax));

    if (docGrand <= 0 || docTax <= 0) continue;
    const ratio = Math.min(1, Math.max(0, round2(line.allocatedAmount) / docGrand));
    totalTaxable = round2(totalTaxable + round2(docSubtotal * ratio));
    totalGst = round2(totalGst + round2(docTax * ratio));
  }

  const effRate = totalTaxable > 0 && totalGst > 0
    ? round2((totalGst / totalTaxable) * 100)
    : 0;

  return {
    taxableAmount: totalTaxable,
    gstRate: effRate,
    gstAmount: totalGst,
  };
}

/**
 * Creates and persists a new Payment / Receipt Advice + optional ledger sync.
 */
async function createPaymentAdvice(payload = {}, user = {}) {
  await ensureAdviceTablesReady();
  const {
    adviceNo: manualAdviceNo,
    adviceDate,
    partyId,
    partyType: rawPartyType,
    direction,
    purpose = 'AGAINST_BILL',
    paymentMode = 'NEFT',
    bankAccountId,
    bankAccountName,
    referenceNo,
    amount = 0,
    taxableAmount = 0,
    gstRate = 0,
    gstAmount = 0,
    tdsAmount = 0,
    narration,
    internalNotes,
    customerRefAdviceNo,
    customerAdviceFileUrl,
    customerAdviceFileName,
    status = 'ISSUED',
    syncToLedger = true,
    duplicateOfId = null,
    allocations = [],
    advanceAdjustIds = [],
  } = payload;

  if (!partyId) throw new Error('Party (Supplier or Customer) is required.');
  const netInput = round2(amount);
  if (String(direction).toUpperCase() !== 'NO_CASH' && netInput <= 0) {
    throw new Error('Payment / Receipt amount must be greater than zero.');
  }

  const allParties = await listUnifiedAdviceParties();
  const party = allParties.find((p) => p.id === partyId);
  if (!party) throw new Error('Selected Supplier / Customer record not found.');

  let resolvedBankName = bankAccountName || '';
  if (bankAccountId && !resolvedBankName) {
    const liveMatches = await prisma.$queryRawUnsafe(`
      SELECT account_name, bank_name, account_number
      FROM bank_statement_accounts
      WHERE (legacy_bank_account_id = $1::bigint OR id = $1::bigint)
        AND COALESCE(is_deleted, false) = false
      LIMIT 1;
    `, Number(bankAccountId)).catch(() => []);
    if (liveMatches?.[0]) {
      const m = liveMatches[0];
      resolvedBankName = `${m.account_name}${m.account_number ? ` (${m.account_number})` : ''}`;
    } else {
      const ba = await prisma.bankAccount.findUnique({ where: { id: BigInt(bankAccountId) } });
      if (ba) resolvedBankName = `${ba.name}${ba.accountNumber ? ` (${ba.accountNumber})` : ''}`;
    }
  }

  const rule = resolveAdviceDecisionRule(rawPartyType || party.partyType, direction, purpose, party.name, resolvedBankName || paymentMode);
  const { isoDate } = computeFyInfo(adviceDate || new Date());

  const calc = buildValidatedAllocations({
    rawAllocations: allocations,
    advanceAdjustIds,
    grossPaymentInput: netInput,
    tdsInput: tdsAmount,
    purpose: rule.purpose,
    partyType: rule.partyType,
  });

  const userId = String(user?.id || 'SYSTEM');

  const created = await prisma.$transaction(async (tx) => {
    const mergedParty = {
      ...party,
      email: payload.partyEmail || party.email || null,
      phone: payload.partyPhone || party.phone || null,
    };
    await ensurePartySyncedInDb(mergedParty, tx);

    const seqInfo = await reserveNextAdviceSequence(tx, isoDate, rule.voucherPrefix, manualAdviceNo);
    const derivedTax = await deriveAdviceTaxSummary(tx, {
      purpose: rule.purpose,
      billLines: calc.billLines,
      netAmount: calc.netAmount,
      gstRateInput: gstRate,
    });

    const createdRow = await tx.paymentAdvice.create({
      data: {
        adviceNo: seqInfo.adviceNo,
        voucherNo: seqInfo.voucherNo,
        seriesCode: rule.seriesCode,
        financialYear: seqInfo.financialYear,
        fyDigits: seqInfo.fyDigits,
        runningSeq: seqInfo.runningSeq,
        adviceDate: new Date(`${isoDate}T00:00:00Z`),
        partyId: party.id,
        partyType: rule.partyType,
        supplierId: party.supplierId,
        customerId: party.customerId,
        partyName: party.name,
        partyEmail: payload.partyEmail || party.email || null,
        partyPhone: payload.partyPhone || party.phone || null,
        partyGstin: party.gstin || null,
        partyPan: party.pan || null,
        partyAddress: party.address || null,
        direction: rule.direction,
        purpose: rule.purpose,
        adviceTitle: rule.adviceTitle,
        debitAccount: rule.debitAccount,
        creditAccount: rule.creditAccount,
        paymentMode: rule.cashMoves ? String(paymentMode || 'NEFT').toUpperCase() : 'ADJUSTMENT',
        bankAccountId: bankAccountId ? BigInt(bankAccountId) : null,
        bankAccountName: resolvedBankName || (paymentMode === 'CASH' ? 'Cash-in-Hand' : 'Bank Account'),
        referenceNo: referenceNo ? String(referenceNo).trim() : null,
        grossAmount: calc.grossAmount,
        taxableAmount: derivedTax.taxableAmount,
        gstRate: derivedTax.gstRate,
        gstAmount: derivedTax.gstAmount,
        advanceAdjusted: calc.advanceAdjusted,
        tdsAmount: calc.tdsAmount,
        netAmount: calc.netAmount,
        unallocatedAdvance: calc.unallocatedAdvance,
        narration: narration || rule.defaultNarration,
        internalNotes: internalNotes || null,
        customerRefAdviceNo: customerRefAdviceNo || null,
        customerAdviceFileUrl: customerAdviceFileUrl || null,
        customerAdviceFileName: customerAdviceFileName || null,
        status: String(status || 'ISSUED').toUpperCase(),
        syncToLedger: Boolean(syncToLedger),
        duplicateOfId: duplicateOfId || null,
        createdBy: userId,
        allocations: {
          create: calc.billLines,
        },
      },
      include: { allocations: { orderBy: { sortOrder: 'asc' } }, advances: true },
    });

    const linkedPaymentId = await applyFinancialEffects(tx, {
      adviceId: createdRow.id,
      adviceNo: createdRow.adviceNo,
      voucherNo: createdRow.voucherNo,
      adviceDateIso: isoDate,
      partyId: createdRow.partyId,
      partyType: createdRow.partyType,
      direction: createdRow.direction,
      purpose: createdRow.purpose,
      bankAccountId: createdRow.bankAccountId,
      paymentMode: createdRow.paymentMode,
      referenceNo: createdRow.referenceNo,
      netAmount: calc.netAmount,
      unallocatedAdvance: calc.unallocatedAdvance,
      narration: createdRow.narration,
      allocations: calc.billLines,
      advanceAdjustIds,
      syncToLedger: createdRow.syncToLedger,
      status: createdRow.status,
      userId,
    });

    if (linkedPaymentId) {
      return tx.paymentAdvice.update({
        where: { id: createdRow.id },
        data: { linkedPaymentId },
        include: { allocations: { orderBy: { sortOrder: 'asc' } }, advances: true },
      });
    }
    return createdRow;
  });

  await emitModuleEvent({
    req: { user },
    action: 'CREATE',
    tableName: 'PaymentAdvice',
    recordId: created.id,
    newValue: { adviceNo: created.adviceNo, partyName: created.partyName, netAmount: Number(created.netAmount) },
    notificationType: 'PAYMENT_ADVICE_CREATED',
    referenceType: 'PAYMENT_ADVICE',
    referenceId: created.id,
    message: `${created.adviceTitle} #${created.adviceNo} (${created.partyName}) created for ₹${Number(created.netAmount).toFixed(2)}.`,
  });

  return serializeAdvice(created);
}

/**
 * Edits an existing Payment Advice, reversing prior ledger/advance entries and reapplying atomically.
 */
async function updatePaymentAdvice(id, payload = {}, user = {}) {
  await ensureAdviceTablesReady();
  const existing = await prisma.paymentAdvice.findUnique({
    where: { id },
    include: { allocations: true, advances: true },
  });
  if (!existing || existing.isDeleted) {
    throw new Error('Payment Advice record not found.');
  }

  const allParties = await listUnifiedAdviceParties();
  const partyId = payload.partyId || existing.partyId;
  const party = allParties.find((p) => p.id === partyId) || {
    id: existing.partyId,
    partyType: existing.partyType,
    name: existing.partyName,
    email: existing.partyEmail,
    phone: existing.partyPhone,
    gstin: existing.partyGstin,
    pan: existing.partyPan,
    address: existing.partyAddress,
    supplierId: existing.supplierId,
    customerId: existing.customerId,
  };

  let resolvedBankName = payload.bankAccountName !== undefined ? payload.bankAccountName : (existing.bankAccountName || '');
  const nextBankAccountId = payload.bankAccountId !== undefined ? payload.bankAccountId : existing.bankAccountId;
  if (nextBankAccountId && !resolvedBankName) {
    const ba = await prisma.bankAccount.findUnique({ where: { id: BigInt(nextBankAccountId) } });
    if (ba) resolvedBankName = ba.name;
  }

  const rule = resolveAdviceDecisionRule(
    payload.partyType || party.partyType,
    payload.direction || existing.direction,
    payload.purpose || existing.purpose,
    party.name,
    resolvedBankName || payload.paymentMode || existing.paymentMode
  );

  const isoDate = payload.adviceDate
    ? computeFyInfo(payload.adviceDate).isoDate
    : new Date(existing.adviceDate).toISOString().slice(0, 10);

  const netInput = payload.amount !== undefined ? round2(payload.amount) : round2(existing.netAmount);
  const calc = buildValidatedAllocations({
    rawAllocations: payload.allocations !== undefined
      ? payload.allocations
      : existing.allocations.filter((a) => !SYNTHETIC_ALLOC_DOC_TYPES.has(a.docType)),
    advanceAdjustIds: payload.advanceAdjustIds || [],
    grossPaymentInput: netInput,
    tdsInput: payload.tdsAmount !== undefined ? payload.tdsAmount : existing.tdsAmount,
    purpose: rule.purpose,
    partyType: rule.partyType,
  });

  const nextStatus = String(payload.status || existing.status).toUpperCase();
  const nextSync = payload.syncToLedger !== undefined ? Boolean(payload.syncToLedger) : existing.syncToLedger;
  const userId = String(user?.id || 'SYSTEM');

  const updated = await prisma.$transaction(async (tx) => {
    await teardownLinkedFinancialEffects(tx, existing);
    await tx.paymentAdviceAllocation.deleteMany({ where: { adviceId: id } });

    const nextGstRateInput = payload.gstRate !== undefined ? payload.gstRate : existing.gstRate;
    const derivedTax = await deriveAdviceTaxSummary(tx, {
      purpose: rule.purpose,
      billLines: calc.billLines,
      netAmount: calc.netAmount,
      gstRateInput: nextGstRateInput,
    });

    await tx.paymentAdvice.update({
      where: { id },
      data: {
        adviceDate: new Date(`${isoDate}T00:00:00Z`),
        partyId: party.id,
        partyType: rule.partyType,
        supplierId: party.supplierId || null,
        customerId: party.customerId || null,
        partyName: party.name,
        partyEmail: payload.partyEmail !== undefined ? payload.partyEmail : (party.email || null),
        partyPhone: payload.partyPhone !== undefined ? payload.partyPhone : (party.phone || null),
        partyGstin: party.gstin || null,
        partyPan: party.pan || null,
        partyAddress: party.address || null,
        direction: rule.direction,
        purpose: rule.purpose,
        adviceTitle: rule.adviceTitle,
        seriesCode: rule.seriesCode,
        debitAccount: rule.debitAccount,
        creditAccount: rule.creditAccount,
        paymentMode: rule.cashMoves ? String(payload.paymentMode || existing.paymentMode || 'NEFT').toUpperCase() : 'ADJUSTMENT',
        bankAccountId: nextBankAccountId ? BigInt(nextBankAccountId) : null,
        bankAccountName: resolvedBankName,
        referenceNo: payload.referenceNo !== undefined ? payload.referenceNo : existing.referenceNo,
        grossAmount: calc.grossAmount,
        taxableAmount: derivedTax.taxableAmount,
        gstRate: derivedTax.gstRate,
        gstAmount: derivedTax.gstAmount,
        advanceAdjusted: calc.advanceAdjusted,
        tdsAmount: calc.tdsAmount,
        netAmount: calc.netAmount,
        unallocatedAdvance: calc.unallocatedAdvance,
        narration: payload.narration !== undefined ? payload.narration : existing.narration,
        internalNotes: payload.internalNotes !== undefined ? payload.internalNotes : existing.internalNotes,
        customerRefAdviceNo: payload.customerRefAdviceNo !== undefined ? payload.customerRefAdviceNo : existing.customerRefAdviceNo,
        customerAdviceFileUrl: payload.customerAdviceFileUrl !== undefined ? payload.customerAdviceFileUrl : existing.customerAdviceFileUrl,
        customerAdviceFileName: payload.customerAdviceFileName !== undefined ? payload.customerAdviceFileName : existing.customerAdviceFileName,
        status: nextStatus,
        syncToLedger: nextSync,
        linkedPaymentId: null,
        allocations: { create: calc.billLines },
      },
    });

    const newLinkedPayId = await applyFinancialEffects(tx, {
      adviceId: id,
      adviceNo: existing.adviceNo,
      voucherNo: existing.voucherNo,
      adviceDateIso: isoDate,
      partyId: party.id,
      partyType: rule.partyType,
      direction: rule.direction,
      purpose: rule.purpose,
      bankAccountId: nextBankAccountId,
      paymentMode: payload.paymentMode || existing.paymentMode,
      referenceNo: payload.referenceNo !== undefined ? payload.referenceNo : existing.referenceNo,
      netAmount: calc.netAmount,
      unallocatedAdvance: calc.unallocatedAdvance,
      narration: payload.narration !== undefined ? payload.narration : existing.narration,
      allocations: calc.billLines,
      advanceAdjustIds: payload.advanceAdjustIds || [],
      syncToLedger: nextSync,
      status: nextStatus,
      userId,
    });

    return tx.paymentAdvice.update({
      where: { id },
      data: { linkedPaymentId: newLinkedPayId },
      include: { allocations: { orderBy: { sortOrder: 'asc' } }, advances: true },
    });
  });

  await emitModuleEvent({
    req: { user },
    action: 'UPDATE',
    tableName: 'PaymentAdvice',
    recordId: id,
    newValue: { adviceNo: updated.adviceNo, netAmount: Number(updated.netAmount), status: updated.status },
    notificationType: 'PAYMENT_ADVICE_UPDATED',
    referenceType: 'PAYMENT_ADVICE',
    referenceId: id,
    message: `Payment Advice #${updated.adviceNo} updated.`,
  });

  return serializeAdvice(updated);
}

/**
 * Clones an existing Payment Advice cleanly into a NEW record with next 9-digit running number.
 */
async function duplicatePaymentAdvice(id, user = {}) {
  const source = await prisma.paymentAdvice.findUnique({
    where: { id },
    include: { allocations: { orderBy: { sortOrder: 'asc' } } },
  });
  if (!source || source.isDeleted) {
    throw new Error('Source Payment Advice not found.');
  }

  return createPaymentAdvice({
    adviceDate: new Date().toISOString().slice(0, 10),
    partyId: source.partyId,
    partyType: source.partyType,
    direction: source.direction,
    purpose: source.purpose,
    paymentMode: source.paymentMode,
    bankAccountId: source.bankAccountId ? String(source.bankAccountId) : null,
    bankAccountName: source.bankAccountName,
    referenceNo: source.referenceNo ? `${source.referenceNo}-COPY` : '',
    amount: Number(source.netAmount),
    taxableAmount: Number(source.taxableAmount || 0),
    gstRate: Number(source.gstRate || 0),
    gstAmount: Number(source.gstAmount || 0),
    tdsAmount: Number(source.tdsAmount),
    narration: source.narration,
    internalNotes: source.internalNotes ? `${source.internalNotes} (Duplicated from #${source.adviceNo})` : `Duplicated from #${source.adviceNo}`,
    customerRefAdviceNo: source.customerRefAdviceNo,
    customerAdviceFileUrl: source.customerAdviceFileUrl,
    customerAdviceFileName: source.customerAdviceFileName,
    status: 'DRAFT',
    syncToLedger: source.syncToLedger,
    duplicateOfId: source.id,
    partyEmail: source.partyEmail,
    partyPhone: source.partyPhone,
    allocations: source.allocations
      .filter((a) => !SYNTHETIC_ALLOC_DOC_TYPES.has(a.docType))
      .map((a) => ({
        docType: a.docType,
        docId: a.docId,
        docNo: a.docNo,
        docDate: a.docDate,
        details: a.details,
        docAmount: Number(a.docAmount),
        pendingBefore: Number(a.pendingBefore),
        allocatedAmount: Number(a.allocatedAmount),
        isDeduction: a.isDeduction,
      })),
  }, user);
}

/**
 * Deletes/cancels a Payment Advice cleanly and reverses all linked ledger/bank/advance effects.
 */
async function deletePaymentAdvice(id, user = {}) {
  await ensureAdviceTablesReady();
  const existing = await prisma.paymentAdvice.findUnique({
    where: { id },
    include: { allocations: true, advances: true },
  });
  if (!existing || existing.isDeleted) {
    throw new Error('Payment Advice record not found.');
  }

  await prisma.$transaction(async (tx) => {
    await teardownLinkedFinancialEffects(tx, existing);
    await tx.paymentAdviceAdvance.updateMany({
      where: { adviceId: id },
      data: { status: 'CANCELLED', balanceAmount: 0 },
    });
    await tx.paymentAdvice.update({
      where: { id },
      data: {
        isDeleted: true,
        status: 'CANCELLED',
        linkedPaymentId: null,
      },
    });
  });

  await emitModuleEvent({
    req: { user },
    action: 'DELETE',
    tableName: 'PaymentAdvice',
    recordId: id,
    oldValue: { adviceNo: existing.adviceNo, partyName: existing.partyName },
    notificationType: 'PAYMENT_ADVICE_DELETED',
    referenceType: 'PAYMENT_ADVICE',
    referenceId: id,
    message: `Payment Advice #${existing.adviceNo} deleted & ledger effects reversed.`,
  });

  return { deleted: true, adviceNo: existing.adviceNo };
}

async function getPaymentAdviceById(id) {
  await ensureAdviceTablesReady();
  const row = await prisma.paymentAdvice.findUnique({
    where: { id },
    include: {
      allocations: { orderBy: { sortOrder: 'asc' } },
      advances: true,
    },
  });
  if (!row || row.isDeleted) return null;

  // Enrich with remaining unadjusted advance across the party (Concept Guide Page 6 rule)
  const partyAdv = await prisma.paymentAdviceAdvance.aggregate({
    where: { partyId: row.partyId, balanceAmount: { gt: 0 }, status: { in: ['OPEN', 'PARTIAL'] } },
    _sum: { balanceAmount: true },
  });

  return {
    ...serializeAdvice(row),
    partyTotalOpenAdvance: round2(partyAdv?._sum?.balanceAmount || 0),
  };
}

/**
 * Loads ONLY live bank/cash accounts managed by the user in Bank Statement Master
 * (`bank_statement_accounts`), excluding legacy sample demo seeds (IDs 1-4 in `bank_accounts`),
 * while auto-ensuring `legacy_bank_account_id` so ledger payment FKs work seamlessly.
 */
async function listLiveBankAccounts(requestedCompanyId = '') {
  await ensureAdviceTablesReady();
  let companyId = requestedCompanyId ? String(requestedCompanyId) : '';
  if (!companyId) {
    const compRows = await prisma.$queryRawUnsafe(`SELECT id FROM company_details ORDER BY created_at ASC LIMIT 1;`).catch(() => []);
    companyId = compRows?.[0]?.id || 'default';
  }

  const rows = await prisma.$queryRawUnsafe(`
    SELECT
      a.id::text AS statement_account_id,
      a.company_id,
      a.legacy_bank_account_id::text AS legacy_bank_account_id,
      a.account_name,
      COALESCE(a.bank_name, '') AS bank_name,
      COALESCE(a.account_number, '') AS account_number,
      COALESCE(a.ifsc_code, '') AS ifsc_code,
      COALESCE(a.branch_name, '') AS branch_name,
      COALESCE(a.account_type, 'BANK') AS account_type,
      COALESCE(a.is_default, false) AS is_default,
      COALESCE(a.opening_balance, 0)::numeric AS opening_balance,
      (
        SELECT bt.balance::numeric
        FROM bank_txn bt
        WHERE bt.company_id = a.company_id
          AND bt.bank_account_id = a.id
          AND bt.is_deleted = false
          AND bt.balance IS NOT NULL
        ORDER BY bt.txn_date DESC, bt.sort_order DESC, bt.created_at DESC
        LIMIT 1
      ) AS latest_balance
    FROM bank_statement_accounts a
    WHERE (a.company_id = $1 OR $1 = 'default')
      AND COALESCE(a.is_deleted, false) = false
      AND COALESCE(a.is_active, true) = true
    ORDER BY COALESCE(a.is_default, false) DESC, COALESCE(a.sort_order, a.id::int) ASC, a.id ASC;
  `, companyId).catch(() => []);

  const enriched = [];
  for (const r of rows || []) {
    let legacyId = r.legacy_bank_account_id ? String(r.legacy_bank_account_id) : '';
    if (!legacyId) {
      try {
        const ins = await prisma.$queryRawUnsafe(`
          INSERT INTO bank_accounts (name, type, account_number, bank_name, ifsc_code, opening_balance, current_balance, is_active)
          VALUES ($1, $2, $3, $4, $5, $6::decimal, $6::decimal, true)
          RETURNING id::text AS id;
        `,
        String(r.account_name || 'Bank Account').trim(),
        String(r.account_type || 'BANK').trim().toUpperCase(),
        String(r.account_number || '').trim(),
        String(r.bank_name || '').trim(),
        String(r.ifsc_code || '').trim().toUpperCase(),
        String(Number(r.opening_balance || 0).toFixed(2))
        );
        if (ins?.[0]?.id) {
          legacyId = String(ins[0].id);
          await prisma.$executeRawUnsafe(
            `UPDATE bank_statement_accounts SET legacy_bank_account_id = $1::bigint WHERE id = $2::bigint;`,
            Number(legacyId),
            Number(r.statement_account_id)
          ).catch(() => {});
        }
      } catch (_) {}
    }

    const bal = r.latest_balance !== null && r.latest_balance !== undefined
      ? Number(r.latest_balance)
      : Number(r.opening_balance || 0);

    enriched.push({
      id: legacyId || r.statement_account_id,
      statement_account_id: r.statement_account_id,
      name: r.account_name,
      bank_name: r.bank_name,
      account_number: r.account_number,
      ifsc_code: r.ifsc_code,
      branch_name: r.branch_name,
      type: r.account_type,
      is_default: Boolean(r.is_default),
      current_balance: Number(bal.toFixed(2)),
    });
  }

  return enriched;
}

module.exports = {
  computeFyInfo,
  format9DigitAdviceNo,
  resolveAdviceDecisionRule,
  buildValidatedAllocations,
  deriveAdviceTaxSummary,
  peekNextAdviceNumber,
  reserveNextAdviceSequence,
  listUnifiedAdviceParties,
  listLiveBankAccounts,
  getPartyOpenContext,
  listPaymentAdvices,
  getPaymentAdviceById,
  createPaymentAdvice,
  updatePaymentAdvice,
  duplicatePaymentAdvice,
  deletePaymentAdvice,
};
