const crypto = require('crypto');
const ExcelJS = require('exceljs');
const prisma = require('../../database/prisma');
const { compactNormalize, filterAndRankFuzzy } = require('../../utils/smartFuzzyMatch');
const { emitModuleEvent } = require('../../utils/auditAndNotify');
const {
  MONTH_NAMES,
  VALID_TREATMENTS,
  ITC_ELIGIBLE_TREATMENTS,
  SALES_RECEIPT_TREATMENTS,
  parseStatementDate,
  formatDisplayDate,
  getMonthAndFY,
  parseAmountToPaise,
  paiseToDecimalString,
  paiseToNumber,
  extractPaymentMetadata,
  suggestGstTreatment,
  validateGstin,
  computeTransactionKeys,
  parseFileBufferToGrid,
  parsePastedTextToGrid,
  normalizeAndValidateRow,
  parseGridWithMapping,
  evaluatePreviewState,
  resolvePresetDateRange,
  sanitizeSpreadsheetCell,
  normalizeErpPaymentStatus,
  parseErpInvoiceAttachments
} = require('./bankStatement.utils');

let cachedDefaultCompanyId = null;

async function resolveCompanyId(req) {
  if (req.user && req.user.companyId) {
    return String(req.user.companyId);
  }
  if (cachedDefaultCompanyId) {
    return cachedDefaultCompanyId;
  }
  const rows = await prisma.$queryRawUnsafe(`SELECT id FROM company_details ORDER BY created_at ASC LIMIT 1;`);
  cachedDefaultCompanyId = rows?.[0]?.id || 'default';
  return cachedDefaultCompanyId;
}

function resolveUserPermissions(user) {
  const role = String(user?.role || '').toUpperCase();
  if (['MAIN_MASTER', 'ADMIN', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT'].includes(role)) {
    return { view: true, upload: true, edit: true, delete: true, gstReview: true };
  }
  if (['SUPERVISOR', 'MATERIALS_RECEIVER', 'PRODUCTION_STAFF', 'SALES_TEAM', 'LAB_ASSISTANT', 'OPERATOR'].includes(role)) {
    return { view: true, upload: false, edit: false, delete: false, gstReview: false };
  }
  return { view: false, upload: false, edit: false, delete: false, gstReview: false };
}

function requirePermission(permKey) {
  return (req, res, next) => {
    const perms = resolveUserPermissions(req.user);
    if (!perms[permKey]) {
      return res.status(403).json({
        success: false,
        error: `Permission denied: "${permKey}" permission is required for this action.`
      });
    }
    return next();
  };
}

/**
 * Load existing saved keys & latest balance for an account (company-isolated)
 */
async function loadAccountExistingState(txOrPrisma, companyId, bankAccountId) {
  const savedRows = await txOrPrisma.$queryRawUnsafe(`
    SELECT
      id::text as id,
      txn_date::text as txn_date,
      description,
      ref_no,
      debit::text as debit,
      credit::text as credit,
      balance::text as balance,
      dedupe_key,
      source_key,
      sort_order
    FROM bank_txn
    WHERE company_id = $1 AND bank_account_id = $2::bigint AND is_deleted = false
    ORDER BY txn_date DESC, sort_order DESC, created_at DESC;
  `, companyId, Number(bankAccountId));

  const savedDedupeSet = new Set();
  const savedSourceSet = new Set();
  const savedPossibleMap = new Map();

  let lastSavedBalancePaise = null;
  let lastSavedDateIso = null;

  for (let i = 0; i < savedRows.length; i++) {
    const r = savedRows[i];
    savedDedupeSet.add(r.dedupe_key);
    savedSourceSet.add(r.source_key);

    const drP = parseAmountToPaise(r.debit).paise;
    const crP = parseAmountToPaise(r.credit).paise;
    const balP = r.balance !== null && r.balance !== undefined ? parseAmountToPaise(r.balance, { allowNegative: true }).paise : null;

    if (i === 0 && balP !== null) {
      lastSavedBalancePaise = balP;
      lastSavedDateIso = String(r.txn_date).slice(0, 10);
    }

    const keys = computeTransactionKeys({
      bankAccountId,
      txnDate: String(r.txn_date).slice(0, 10),
      debitPaise: drP,
      creditPaise: crP,
      balancePaise: balP,
      description: r.description,
      refNo: r.ref_no
    });

    if (!savedPossibleMap.has(keys.possibleKey)) {
      savedPossibleMap.set(keys.possibleKey, []);
    }
    savedPossibleMap.get(keys.possibleKey).push({
      id: r.id,
      txnDate: String(r.txn_date).slice(0, 10),
      description: r.description,
      refNo: r.ref_no
    });
  }

  return {
    savedDedupeSet,
    savedSourceSet,
    savedPossibleMap,
    lastSavedBalancePaise,
    lastSavedDateIso
  };
}

/**
 * GET /permissions
 */
async function getPermissions(req, res) {
  const companyId = await resolveCompanyId(req);
  return res.json({
    success: true,
    data: {
      permissions: resolveUserPermissions(req.user),
      role: req.user?.role || '',
      companyId
    }
  });
}

/**
 * GET /accounts
 */
async function getAccounts(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const includeInactive = String(req.query.includeInactive || 'false') === 'true';
    const activeCond = includeInactive ? '' : 'AND a.is_active = true';

    const rows = await prisma.$queryRawUnsafe(`
      SELECT
        a.id::text as id,
        a.company_id,
        a.legacy_bank_account_id::text as legacy_bank_account_id,
        a.account_name,
        a.bank_name,
        a.account_number,
        a.ifsc_code,
        a.account_type,
        COALESCE(a.branch_name, '') as branch_name,
        COALESCE(a.sort_order, a.id::int) as sort_order,
        COALESCE(a.is_default, false) as is_default,
        COALESCE(a.notes, '') as notes,
        a.opening_balance::text as opening_balance,
        a.is_active,
        a.created_at,
        a.updated_at,
        COUNT(t.id) FILTER (WHERE t.is_deleted = false)::int as txn_count,
        COALESCE(SUM(t.debit) FILTER (WHERE t.is_deleted = false), 0)::text as total_debit,
        COALESCE(SUM(t.credit) FILTER (WHERE t.is_deleted = false), 0)::text as total_credit,
        (
          SELECT bt.balance::text
          FROM bank_txn bt
          WHERE bt.company_id = a.company_id AND bt.bank_account_id = a.id AND bt.is_deleted = false AND bt.balance IS NOT NULL
          ORDER BY bt.txn_date DESC, bt.sort_order DESC, bt.created_at DESC
          LIMIT 1
        ) as latest_balance
      FROM bank_statement_accounts a
      LEFT JOIN bank_txn t ON t.bank_account_id = a.id AND t.company_id = a.company_id
      WHERE a.company_id = $1 AND COALESCE(a.is_deleted, false) = false ${activeCond}
      GROUP BY a.id
      ORDER BY COALESCE(a.sort_order, a.id::int) ASC, a.id ASC;
    `, companyId);

    return res.json({
      success: true,
      data: rows.map((r) => ({
        ...r,
        opening_balance: Number(r.opening_balance || 0),
        total_debit: Number(r.total_debit || 0),
        total_credit: Number(r.total_credit || 0),
        latest_balance: r.latest_balance !== null ? Number(r.latest_balance) : Number(r.opening_balance || 0)
      }))
    });
  } catch (err) {
    console.error('[bankStatement.getAccounts]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load bank accounts.' });
  }
}

/**
 * POST /accounts
 */
async function createAccount(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const {
      accountName,
      bankName = '',
      accountNumber = '',
      ifscCode = '',
      branchName = '',
      accountType = 'BANK',
      openingBalance = 0,
      isDefault = false,
      isActive = true,
      notes = ''
    } = req.body || {};

    if (!accountName || !String(accountName).trim()) {
      return res.status(400).json({ success: false, error: 'Account name is required.' });
    }
    const openAmt = parseAmountToPaise(openingBalance, { allowBlank: true, allowZero: true, allowNegative: true });
    if (!openAmt.ok) {
      return res.status(400).json({ success: false, error: `Opening balance: ${openAmt.error}` });
    }

    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const created = await prisma.$transaction(async (tx) => {
      const maxOrderRows = await tx.$queryRawUnsafe(`
        SELECT COALESCE(MAX(sort_order), 0)::int as max_order
        FROM bank_statement_accounts
        WHERE company_id = $1 AND COALESCE(is_deleted, false) = false;
      `, companyId);
      const nextOrder = (maxOrderRows?.[0]?.max_order || 0) + 1;

      if (Boolean(isDefault)) {
        await tx.$executeRawUnsafe(`
          UPDATE bank_statement_accounts SET is_default = false WHERE company_id = $1;
        `, companyId);
      }

      // Sync to legacy bank_accounts when default company so payments module sees it too
      let legacyId = null;
      try {
        const compRows = await tx.$queryRawUnsafe(`SELECT id FROM company_details ORDER BY created_at ASC LIMIT 1;`);
        const primaryCompanyId = compRows?.[0]?.id || 'default';
        if (companyId === primaryCompanyId || companyId === 'default') {
          const legacyInserted = await tx.$queryRawUnsafe(`
            INSERT INTO bank_accounts (name, type, account_number, bank_name, ifsc_code, opening_balance, current_balance, is_active)
            VALUES ($1, $2, $3, $4, $5, $6::decimal, $6::decimal, $7)
            RETURNING id;
          `,
          String(accountName).trim(),
          String(accountType || 'BANK').trim().toUpperCase(),
          String(accountNumber).trim(),
          String(bankName).trim(),
          String(ifscCode).trim().toUpperCase(),
          openAmt.decimalStr,
          Boolean(isActive)
          );
          legacyId = legacyInserted?.[0]?.id || null;
        }
      } catch (_) {}

      const inserted = await tx.$queryRawUnsafe(`
        INSERT INTO bank_statement_accounts (
          company_id, legacy_bank_account_id, account_name, bank_name, account_number, ifsc_code,
          branch_name, account_type, sort_order, is_default, is_active, notes, opening_balance, created_by
        ) VALUES ($1, $2::bigint, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::decimal, $14)
        RETURNING id::text as id, account_name, bank_name, account_number, ifsc_code, branch_name, account_type, sort_order, is_default, is_active, notes, opening_balance::text as opening_balance;
      `,
      companyId,
      legacyId,
      String(accountName).trim(),
      String(bankName).trim(),
      String(accountNumber).trim(),
      String(ifscCode).trim().toUpperCase(),
      String(branchName).trim(),
      String(accountType || 'BANK').trim().toUpperCase(),
      nextOrder,
      Boolean(isDefault),
      Boolean(isActive),
      String(notes).trim(),
      openAmt.decimalStr,
      userId
      );

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (company_id, action, entity_type, entity_id, after_data, changed_by, changed_by_name)
        VALUES ($1, 'ACCOUNT_CREATE', 'bank_statement_accounts', $2, $3::jsonb, $4, $5);
      `, companyId, inserted[0].id, JSON.stringify(inserted[0]), userId, userName);

      return inserted[0];
    });

    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    console.error('[bankStatement.createAccount]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to create bank account.' });
  }
}

/**
 * PUT /accounts/:id (Edit / Update bank account & sync with bank_accounts)
 */
async function updateAccount(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { id } = req.params;
    const {
      accountName,
      bankName,
      accountNumber,
      ifscCode,
      branchName,
      accountType,
      openingBalance,
      isDefault,
      isActive,
      notes,
      sortOrder
    } = req.body || {};

    if (accountName !== undefined && !String(accountName).trim()) {
      return res.status(400).json({ success: false, error: 'Account name cannot be empty.' });
    }

    let openAmt = null;
    if (openingBalance !== undefined) {
      openAmt = parseAmountToPaise(openingBalance, { allowBlank: true, allowZero: true, allowNegative: true });
      if (!openAmt.ok) {
        return res.status(400).json({ success: false, error: `Opening balance: ${openAmt.error}` });
      }
    }

    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const updated = await prisma.$transaction(async (tx) => {
      const prevRows = await tx.$queryRawUnsafe(`
        SELECT id::text as id, legacy_bank_account_id::text as legacy_id, account_name, bank_name, account_number,
               ifsc_code, branch_name, account_type, opening_balance::text as opening_balance,
               is_default, is_active, sort_order, notes
        FROM bank_statement_accounts
        WHERE id = $1::bigint AND company_id = $2 AND COALESCE(is_deleted, false) = false
        FOR UPDATE;
      `, Number(id), companyId);

      if (!prevRows || prevRows.length === 0) {
        const err = new Error('Bank account not found.');
        err.statusCode = 404;
        throw err;
      }

      const prev = prevRows[0];
      const nextDefault = isDefault !== undefined ? Boolean(isDefault) : Boolean(prev.is_default);
      if (nextDefault) {
        await tx.$executeRawUnsafe(`
          UPDATE bank_statement_accounts SET is_default = false WHERE company_id = $1 AND id <> $2::bigint;
        `, companyId, Number(id));
      }

      const nextName = accountName !== undefined ? String(accountName).trim() : prev.account_name;
      const nextBank = bankName !== undefined ? String(bankName).trim() : (prev.bank_name || '');
      const nextAccNo = accountNumber !== undefined ? String(accountNumber).trim() : (prev.account_number || '');
      const nextIfsc = ifscCode !== undefined ? String(ifscCode).trim().toUpperCase() : (prev.ifsc_code || '');
      const nextBranch = branchName !== undefined ? String(branchName).trim() : (prev.branch_name || '');
      const nextType = accountType !== undefined ? String(accountType).trim().toUpperCase() : prev.account_type;
      const nextOpen = openAmt ? openAmt.decimalStr : prev.opening_balance;
      const nextActive = isActive !== undefined ? Boolean(isActive) : Boolean(prev.is_active);
      const nextNotes = notes !== undefined ? String(notes).trim() : (prev.notes || '');
      const nextOrder = sortOrder !== undefined ? Number(sortOrder) : Number(prev.sort_order || 0);

      const savedRows = await tx.$queryRawUnsafe(`
        UPDATE bank_statement_accounts SET
          account_name = $1,
          bank_name = $2,
          account_number = $3,
          ifsc_code = $4,
          branch_name = $5,
          account_type = $6,
          opening_balance = $7::decimal,
          is_default = $8,
          is_active = $9,
          notes = $10,
          sort_order = $11,
          updated_at = now()
        WHERE id = $12::bigint AND company_id = $13
        RETURNING id::text as id, account_name, bank_name, account_number, ifsc_code, branch_name, account_type, opening_balance::text as opening_balance, is_default, is_active, sort_order, notes;
      `,
      nextName, nextBank, nextAccNo, nextIfsc, nextBranch, nextType, nextOpen,
      nextDefault, nextActive, nextNotes, nextOrder, Number(id), companyId
      );

      if (prev.legacy_id) {
        try {
          await tx.$executeRawUnsafe(`
            UPDATE bank_accounts SET
              name = $1,
              type = $2,
              account_number = $3,
              bank_name = $4,
              ifsc_code = $5,
              opening_balance = $6::decimal,
              is_active = $7
            WHERE id = $8::bigint;
          `, nextName, nextType, nextAccNo, nextBank, nextIfsc, nextOpen, nextActive, Number(prev.legacy_id));
        } catch (_) {}
      }

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (company_id, action, entity_type, entity_id, before_data, after_data, changed_by, changed_by_name)
        VALUES ($1, 'ACCOUNT_UPDATE', 'bank_statement_accounts', $2, $3::jsonb, $4::jsonb, $5, $6);
      `, companyId, String(id), JSON.stringify(prev), JSON.stringify(savedRows[0]), userId, userName);

      return savedRows[0];
    });

    await emitModuleEvent({
      req,
      action: 'UPDATE',
      tableName: 'BankAccount',
      recordId: String(id),
      newValue: { id, accountName: updated?.account_name },
      notificationType: 'BANK_TXN_UPDATED',
      referenceType: 'BANK_ACCOUNT',
      referenceId: String(id),
      message: `Bank account ${updated?.account_name || id} updated.`,
      metadata: { accountName: updated?.account_name },
    });

    return res.json({ success: true, data: updated });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Failed to update bank account.' });
  }
}

/**
 * POST /accounts/reorder (Persist Bank Master display order)
 */
async function reorderAccounts(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { orderedIds = [] } = req.body || {};
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return res.status(400).json({ success: false, error: 'orderedIds array is required.' });
    }

    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    await prisma.$transaction(async (tx) => {
      for (let i = 0; i < orderedIds.length; i++) {
        await tx.$executeRawUnsafe(`
          UPDATE bank_statement_accounts
          SET sort_order = $1, updated_at = now()
          WHERE id = $2::bigint AND company_id = $3;
        `, i + 1, Number(orderedIds[i]), companyId);
      }
      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (company_id, action, entity_type, after_data, changed_by, changed_by_name)
        VALUES ($1, 'ACCOUNT_REORDER', 'bank_statement_accounts', $2::jsonb, $3, $4);
      `, companyId, JSON.stringify({ orderedIds }), userId, userName);
    });

    return res.json({ success: true, message: 'Account order updated.' });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to reorder bank accounts.' });
  }
}

/**
 * Internal helper to move active transactions from sourceAccountId -> targetAccountId inside tx
 */
async function moveTransactionsBetweenAccountsTx(tx, companyId, sourceAccountId, targetAccountId, txnIds = null) {
  const filterSql = Array.isArray(txnIds) && txnIds.length > 0
    ? `AND id = ANY($3::uuid[])`
    : '';
  const queryParams = Array.isArray(txnIds) && txnIds.length > 0
    ? [companyId, Number(sourceAccountId), txnIds]
    : [companyId, Number(sourceAccountId)];

  const txns = await tx.$queryRawUnsafe(`
    SELECT id::text as id, txn_date::text as txn_date, debit::text as debit, credit::text as credit,
           balance::text as balance, description, ref_no
    FROM bank_txn
    WHERE company_id = $1 AND bank_account_id = $2::bigint AND is_deleted = false ${filterSql}
    FOR UPDATE;
  `, ...queryParams);

  let movedCount = 0;
  for (const t of txns) {
    const drP = parseAmountToPaise(t.debit).paise;
    const crP = parseAmountToPaise(t.credit).paise;
    const balP = t.balance !== null ? parseAmountToPaise(t.balance, { allowNegative: true }).paise : null;
    const newKeys = computeTransactionKeys({
      bankAccountId: targetAccountId,
      txnDate: String(t.txn_date).slice(0, 10),
      debitPaise: drP,
      creditPaise: crP,
      balancePaise: balP,
      description: t.description,
      refNo: t.ref_no
    });

    // Ensure destination doesn't already hold identical transaction
    const dup = await tx.$queryRawUnsafe(`
      SELECT id::text as id FROM bank_txn
      WHERE company_id = $1 AND bank_account_id = $2::bigint AND dedupe_key = $3 AND is_deleted = false
      LIMIT 1;
    `, companyId, Number(targetAccountId), newKeys.dedupeKey);

    if (dup && dup.length > 0) {
      const err = new Error(`Target account already contains duplicate transaction (${String(t.txn_date).slice(0, 10)} - ${t.description.slice(0, 30)}).`);
      err.statusCode = 409;
      throw err;
    }

    await tx.$executeRawUnsafe(`
      UPDATE bank_txn SET
        bank_account_id = $1::bigint,
        dedupe_key = $2,
        version = version + 1,
        updated_at = now()
      WHERE id = $3::uuid AND company_id = $4;
    `, Number(targetAccountId), newKeys.dedupeKey, t.id, companyId);
    movedCount++;
  }

  return movedCount;
}

/**
 * POST /accounts/:id/move-transactions (Move all or selected transactions from one account to another)
 */
async function moveAccountTransactions(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { id } = req.params;
    const { targetAccountId, txnIds = null } = req.body || {};

    if (!targetAccountId || String(targetAccountId) === String(id)) {
      return res.status(400).json({ success: false, error: 'Please select a different destination bank account.' });
    }

    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const movedCount = await prisma.$transaction(async (tx) => {
      const src = await assertAccountBelongsToCompany(tx, companyId, id);
      const dst = await assertAccountBelongsToCompany(tx, companyId, targetAccountId);
      if (!src || !dst) {
        const err = new Error('Source or target bank account not found.');
        err.statusCode = 404;
        throw err;
      }

      const count = await moveTransactionsBetweenAccountsTx(tx, companyId, id, targetAccountId, txnIds);

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (company_id, action, entity_type, entity_id, before_data, after_data, changed_by, changed_by_name)
        VALUES ($1, 'ACCOUNT_MOVE_TXNS', 'bank_statement_accounts', $2, $3::jsonb, $4::jsonb, $5, $6);
      `,
      companyId,
      String(id),
      JSON.stringify({ sourceAccountId: id, sourceName: src.account_name }),
      JSON.stringify({ targetAccountId, targetName: dst.account_name, movedCount: count }),
      userId,
      userName
      );

      return count;
    });

    return res.json({ success: true, movedCount });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Failed to move transactions.' });
  }
}

/**
 * DELETE /accounts/:id (Delete/archive account, either moving its transactions to moveToAccountId OR soft-deleting them when deleteTransactions=true)
 */
async function deleteAccount(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { id } = req.params;
    const moveToAccountId = req.body?.moveToAccountId || req.query?.moveToAccountId || null;
    const deleteTransactions =
      Boolean(req.body?.deleteTransactions) || String(req.query?.deleteTransactions || '') === 'true';

    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const result = await prisma.$transaction(async (tx) => {
      const existingRows = await tx.$queryRawUnsafe(`
        SELECT id::text as id, legacy_bank_account_id::text as legacy_id, account_name, account_number
        FROM bank_statement_accounts
        WHERE id = $1::bigint AND company_id = $2 AND COALESCE(is_deleted, false) = false
        FOR UPDATE;
      `, Number(id), companyId);

      if (!existingRows || existingRows.length === 0) {
        const err = new Error('Bank account not found.');
        err.statusCode = 404;
        throw err;
      }

      const acct = existingRows[0];
      const countRows = await tx.$queryRawUnsafe(`
        SELECT COUNT(*)::int as cnt FROM bank_txn
        WHERE company_id = $1 AND bank_account_id = $2::bigint AND is_deleted = false;
      `, companyId, Number(id));
      const txnCount = countRows?.[0]?.cnt || 0;

      let movedCount = 0;
      let deletedTxnCount = 0;
      if (txnCount > 0) {
        if (moveToAccountId && String(moveToAccountId) !== String(id)) {
          const dst = await assertAccountBelongsToCompany(tx, companyId, moveToAccountId);
          if (!dst) {
            const err = new Error('Destination account for moving transactions was not found.');
            err.statusCode = 404;
            throw err;
          }
          movedCount = await moveTransactionsBetweenAccountsTx(tx, companyId, id, moveToAccountId, null);
        } else if (deleteTransactions) {
          await tx.$executeRawUnsafe(`
            UPDATE bank_txn_invoice_allocations SET is_deleted = true, updated_at = now()
            WHERE company_id = $1 AND txn_id IN (
              SELECT id FROM bank_txn WHERE company_id = $1 AND bank_account_id = $2::bigint AND is_deleted = false
            );
          `, companyId, Number(id));
          await tx.$executeRawUnsafe(`
            UPDATE bank_txn SET
              is_deleted = true,
              deleted_at = now(),
              deleted_by = $3,
              updated_at = now()
            WHERE company_id = $1 AND bank_account_id = $2::bigint AND is_deleted = false;
          `, companyId, Number(id), userId);
          deletedTxnCount = txnCount;
        } else {
          const err = new Error(`Cannot delete "${acct.account_name}" because it has ${txnCount} transaction(s). Move transactions to another account or choose delete with transactions.`);
          err.statusCode = 400;
          throw err;
        }
      }

      await tx.$executeRawUnsafe(`
        UPDATE bank_statement_accounts SET
          is_deleted = true,
          is_active = false,
          is_default = false,
          updated_at = now()
        WHERE id = $1::bigint AND company_id = $2;
      `, Number(id), companyId);

      if (acct.legacy_id) {
        try {
          await tx.$executeRawUnsafe(`UPDATE bank_accounts SET is_active = false WHERE id = $1::bigint;`, Number(acct.legacy_id));
        } catch (_) {}
      }

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (company_id, action, entity_type, entity_id, before_data, after_data, changed_by, changed_by_name)
        VALUES ($1, 'ACCOUNT_DELETE', 'bank_statement_accounts', $2, $3::jsonb, $4::jsonb, $5, $6);
      `, companyId, String(id), JSON.stringify(acct), JSON.stringify({ moveToAccountId, movedCount, deletedTxnCount }), userId, userName);

      return { id, movedCount, deletedTxnCount };
    });

    return res.json({ success: true, data: result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Failed to delete bank account.' });
  }
}

/**
 * Verify bank account belongs to active company
 */
async function assertAccountBelongsToCompany(txOrPrisma, companyId, bankAccountId) {
  const rows = await txOrPrisma.$queryRawUnsafe(`
    SELECT id::text as id, account_name, account_number, bank_name
    FROM bank_statement_accounts
    WHERE id = $1::bigint AND company_id = $2 AND COALESCE(is_deleted, false) = false
    LIMIT 1;
  `, Number(bankAccountId), companyId);
  return rows?.[0] || null;
}

/**
 * POST /preview (Step 1 & Step 2: Upload Excel/CSV or Paste rows -> return editable preview, save nothing!)
 */
async function previewUpload(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const bankAccountId = req.body?.bankAccountId;

    if (!bankAccountId) {
      return res.status(400).json({ success: false, error: 'Bank account is required.' });
    }

    const account = await assertAccountBelongsToCompany(prisma, companyId, bankAccountId);
    if (!account) {
      return res.status(404).json({ success: false, error: 'Selected bank account was not found for this company.' });
    }

    let grid = [];
    let fileName = 'pasted-rows.csv';
    let fileType = 'paste';

    if (req.file) {
      fileName = req.file.originalname || 'statement.xlsx';
      const ext = fileName.toLowerCase().split('.').pop();
      if (!['xlsx', 'xls', 'csv'].includes(ext)) {
        return res.status(400).json({ success: false, error: 'Invalid file type. Only .xlsx, .xls, and .csv files are accepted.' });
      }
      if (req.file.size > 10 * 1024 * 1024) {
        return res.status(400).json({ success: false, error: 'File exceeds the 10 MB limit.' });
      }
      fileType = ext;
      grid = parseFileBufferToGrid(req.file.buffer, fileName);
    } else if (req.body?.pastedText && String(req.body.pastedText).trim()) {
      grid = parsePastedTextToGrid(req.body.pastedText);
      fileName = 'pasted-statement';
      fileType = 'paste';
    } else {
      return res.status(400).json({ success: false, error: 'Please select a .xlsx/.xls/.csv file or paste copied rows from Excel.' });
    }

    const parsed = parseGridWithMapping(grid, account.id);
    const existingState = await loadAccountExistingState(prisma, companyId, account.id);
    const evaluated = evaluatePreviewState(parsed.rows, existingState);

    return res.json({
      success: true,
      data: {
        fileName,
        fileType,
        account,
        columnMapping: parsed.mappingInfo,
        rows: evaluated.rows,
        summary: evaluated.summary
      }
    });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message || 'Could not parse statement.' });
  }
}

/**
 * POST /recheck (Step 2: Re-run validation, Month/FY, extraction, duplicate check, balance gap after any row edit/add/delete)
 */
async function recheckPreview(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { bankAccountId, rows = [] } = req.body || {};

    if (!bankAccountId) {
      return res.status(400).json({ success: false, error: 'Bank account is required.' });
    }

    const account = await assertAccountBelongsToCompany(prisma, companyId, bankAccountId);
    if (!account) {
      return res.status(404).json({ success: false, error: 'Bank account not found for this company.' });
    }

    const normalized = (Array.isArray(rows) ? rows : []).map((r, idx) =>
      normalizeAndValidateRow(r, account.id, idx)
    );
    const existingState = await loadAccountExistingState(prisma, companyId, account.id);
    const evaluated = evaluatePreviewState(normalized, existingState);

    return res.json({
      success: true,
      data: {
        account,
        rows: evaluated.rows,
        summary: evaluated.summary
      }
    });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message || 'Recheck failed.' });
  }
}

/**
 * POST /commit (Step 3: Atomic database save of batch + rows + initial GST + audit log)
 */
async function commitBatch(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { bankAccountId, fileName = 'bank-statement', fileType = 'xlsx', rows = [], simulateError = false } = req.body || {};

    if (!bankAccountId) {
      return res.status(400).json({ success: false, error: 'Bank account is required.' });
    }

    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ success: false, error: 'No rows provided to save.' });
    }

    const account = await assertAccountBelongsToCompany(prisma, companyId, bankAccountId);
    if (!account) {
      return res.status(404).json({ success: false, error: 'Bank account not found for this company.' });
    }

    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const result = await prisma.$transaction(async (tx) => {
      // Advisory lock per (company_id, bank_account_id) prevents concurrent race conditions
      const lockKey = `${companyId}:${account.id}`;
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1));`, lockKey);

      const normalized = rows.map((r, idx) => normalizeAndValidateRow(r, account.id, idx));
      const existingState = await loadAccountExistingState(tx, companyId, account.id);
      const evaluated = evaluatePreviewState(normalized, existingState);

      const toSave = evaluated.rows.filter((r) => r.willSave);
      const unsavedRows = evaluated.rows.filter((r) => !r.willSave);

      if (toSave.length === 0) {
        return {
          savedCount: 0,
          duplicateCount: evaluated.summary.duplicateCount,
          possibleSkipped: evaluated.rows.filter((r) => r.status === 'Possible' && !r.keepPossible).length,
          errorCount: evaluated.summary.errorCount,
          unsavedRows,
          batchId: null,
          totalDebit: 0,
          totalCredit: 0
        };
      }

      const batchId = crypto.randomUUID();
      let batchDebitPaise = 0;
      let batchCreditPaise = 0;

      for (const r of toSave) {
        batchDebitPaise += r.debitPaise;
        batchCreditPaise += r.creditPaise;
      }

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_import_batches (
          id, company_id, bank_account_id, file_name, file_type, uploaded_by, uploaded_by_name,
          total_rows, saved_rows, duplicate_rows, possible_rows, error_rows, total_debit, total_credit
        ) VALUES ($1::uuid, $2, $3::bigint, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::decimal, $14::decimal);
      `,
      batchId,
      companyId,
      Number(account.id),
      String(fileName).slice(0, 255),
      String(fileType).slice(0, 20),
      userId,
      userName,
      evaluated.summary.totalRows,
      toSave.length,
      evaluated.summary.duplicateCount,
      evaluated.summary.possibleCount,
      evaluated.summary.errorCount,
      paiseToDecimalString(batchDebitPaise),
      paiseToDecimalString(batchCreditPaise)
      );

      for (const r of toSave) {
        const txnId = crypto.randomUUID();
        await tx.$executeRawUnsafe(`
          INSERT INTO bank_txn (
            id, company_id, bank_account_id, batch_id, sort_order,
            txn_date, value_date, description, ref_no, branch_code,
            debit, credit, balance, remarks, txn_month, fin_year, txn_type,
            mode, utr, party_name, dedupe_key, source_key,
            possible_duplicate, keep_possible, balance_gap_flag, balance_gap_diff, created_by
          ) VALUES (
            $1::uuid, $2, $3::bigint, $4::uuid, $5,
            $6::date, $7::date, $8, $9, $10,
            $11::decimal, $12::decimal, $13::decimal, $14, $15, $16, $17,
            $18, $19, $20, $21, $22,
            $23, $24, $25, $26::decimal, $27
          );
        `,
        txnId,
        companyId,
        Number(account.id),
        batchId,
        r.sortOrder,
        r.txnDate,
        r.valueDate || null,
        r.description,
        r.refNo || '',
        r.branchCode || '',
        paiseToDecimalString(r.debitPaise),
        paiseToDecimalString(r.creditPaise),
        r.balancePaise !== null ? paiseToDecimalString(r.balancePaise) : null,
        r.remarks || '',
        r.month,
        r.year,
        r.type || '',
        r.mode || '',
        r.utr || '',
        r.partyName || '',
        r.dedupeKey,
        r.sourceKey,
        r.status === 'Possible',
        Boolean(r.keepPossible),
        Boolean(r.balanceGap),
        paiseToDecimalString(r.balanceGapDiffPaise || 0),
        userId
        );

        await tx.$executeRawUnsafe(`
          INSERT INTO bank_txn_gst (
            company_id, txn_id, treatment, suggested_treatment, suggestion_reason
          ) VALUES ($1, $2::uuid, 'Unreviewed', $3, $4);
        `,
        companyId,
        txnId,
        r.suggestedTreatment || 'Unreviewed',
        r.suggestionReason || ''
        );
      }

      if (simulateError === true && process.env.NODE_ENV !== 'production') {
        throw new Error('Simulated transaction failure for rollback verification');
      }

      // Audit log (summary only, NEVER logging full statement contents)
      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, batch_id, after_data, changed_by, changed_by_name
        ) VALUES ($1, 'BATCH_IMPORT', 'bank_import_batches', $2, $2::uuid, $3::jsonb, $4, $5);
      `,
      companyId,
      batchId,
      JSON.stringify({
        accountId: account.id,
        accountName: account.account_name,
        fileName,
        savedRows: toSave.length,
        duplicateRows: evaluated.summary.duplicateCount,
        totalDebit: paiseToDecimalString(batchDebitPaise),
        totalCredit: paiseToDecimalString(batchCreditPaise)
      }),
      userId,
      userName
      );

      return {
        savedCount: toSave.length,
        duplicateCount: evaluated.summary.duplicateCount,
        possibleSkipped: evaluated.rows.filter((r) => r.status === 'Possible' && !r.keepPossible).length,
        errorCount: evaluated.summary.errorCount,
        unsavedRows,
        batchId,
        totalDebit: paiseToNumber(batchDebitPaise),
        totalCredit: paiseToNumber(batchCreditPaise)
      };
    });

    await emitModuleEvent({
      req,
      action: 'CREATE',
      tableName: 'BankStatementBatch',
      recordId: String(result.batchId || 'BATCH'),
      newValue: {
        savedCount: result.savedCount,
        duplicateCount: result.duplicateCount,
        totalDebit: result.totalDebit,
        totalCredit: result.totalCredit,
      },
      notificationType: 'BANK_STATEMENT_IMPORTED',
      referenceType: 'BANK_STATEMENT',
      referenceId: String(result.batchId || 'BATCH'),
      message: `Bank statement imported: ${result.savedCount} transactions saved (Dr ₹${result.totalDebit}, Cr ₹${result.totalCredit}).`,
      metadata: { savedCount: result.savedCount, totalDebit: result.totalDebit, totalCredit: result.totalCredit },
    });

    return res.status(result.savedCount > 0 ? 201 : 200).json({
      success: true,
      data: result
    });
  } catch (err) {
    console.error('[bankStatement.commitBatch]', err.message);
    if (err.code === '23505' || String(err.message).includes('uq_bank_txn')) {
      return res.status(409).json({ success: false, error: 'Duplicate transaction blocked by database unique index.' });
    }
    return res.status(500).json({ success: false, error: err.message || 'Failed to save bank transactions.' });
  }
}

/**
 * Shared filtered WHERE builder for Step 4 & Step 7 exports
 */
function buildTransactionFilterWhere(companyId, query = {}) {
  const {
    preset = 'all',
    from,
    to,
    accountId,
    dcFilter = 'ALL',
    txnType = 'ALL',
    search = ''
  } = query;

  const { from: resolvedFrom, to: resolvedTo } = resolvePresetDateRange(preset, from, to);

  const conditions = ['t.company_id = $1', 't.is_deleted = false'];
  const params = [companyId];
  let idx = 2;

  if (resolvedFrom) {
    conditions.push(`t.txn_date >= $${idx}::date`);
    params.push(resolvedFrom);
    idx++;
  }
  if (resolvedTo) {
    conditions.push(`t.txn_date <= $${idx}::date`);
    params.push(resolvedTo);
    idx++;
  }
  if (accountId && accountId !== 'ALL') {
    conditions.push(`t.bank_account_id = $${idx}::bigint`);
    params.push(Number(accountId));
    idx++;
  }
  if (dcFilter && dcFilter.toUpperCase() === 'DEBIT') {
    conditions.push(`t.debit > 0`);
  } else if (dcFilter && dcFilter.toUpperCase() === 'CREDIT') {
    conditions.push(`t.credit > 0`);
  }
  if (txnType && txnType !== 'ALL') {
    conditions.push(`LOWER(COALESCE(t.txn_type, '')) = LOWER($${idx})`);
    params.push(String(txnType).trim());
    idx++;
  }
  const compactQ = compactNormalize(search);
  if (search && String(search).trim()) {
    const trimmed = String(search).trim();
    const numericSearch = trimmed.replace(/[₹,\s]/g, '');
    const likeParam = `%${trimmed}%`;
    const compactLike = `%${compactQ}%`;
    if (/^\d+(\.\d+)?$/.test(numericSearch)) {
      conditions.push(`(
        t.description ILIKE $${idx} OR
        t.remarks ILIKE $${idx} OR
        t.ref_no ILIKE $${idx} OR
        t.utr ILIKE $${idx} OR
        t.party_name ILIKE $${idx} OR
        REGEXP_REPLACE(LOWER(COALESCE(t.description, '') || ' ' || COALESCE(t.remarks, '') || ' ' || COALESCE(t.ref_no, '') || ' ' || COALESCE(t.utr, '') || ' ' || COALESCE(t.party_name, '')), '[^a-z0-9]+', '', 'g') LIKE $${idx + 2} OR
        t.debit = $${idx + 1}::decimal OR
        t.credit = $${idx + 1}::decimal
      )`);
      params.push(likeParam, numericSearch, compactLike);
      idx += 3;
    } else {
      conditions.push(`(
        t.description ILIKE $${idx} OR
        t.remarks ILIKE $${idx} OR
        t.ref_no ILIKE $${idx} OR
        t.utr ILIKE $${idx} OR
        t.party_name ILIKE $${idx} OR
        REGEXP_REPLACE(LOWER(COALESCE(t.description, '') || ' ' || COALESCE(t.remarks, '') || ' ' || COALESCE(t.ref_no, '') || ' ' || COALESCE(t.utr, '') || ' ' || COALESCE(t.party_name, '')), '[^a-z0-9]+', '', 'g') LIKE $${idx + 1}
      )`);
      params.push(likeParam, compactLike);
      idx += 2;
    }
  }

  return {
    whereSql: conditions.join(' AND '),
    params,
    resolvedFrom,
    resolvedTo
  };
}

/**
 * GET /transactions (Step 4: Saved transactions, filters, totals across ALL filtered rows, pagination, sorting)
 */
async function listTransactions(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const {
      page = 1,
      limit = 25,
      sortBy = 'txn_date',
      sortDir = 'DESC'
    } = req.query;

    const { whereSql, params, resolvedFrom, resolvedTo } = buildTransactionFilterWhere(companyId, req.query);

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 25));
    const offset = (pageNum - 1) * limitNum;

    const sortColumns = {
      txn_date: 't.txn_date',
      debit: 't.debit',
      credit: 't.credit',
      balance: 't.balance',
      party_name: 't.party_name',
      txn_type: 't.txn_type',
      created_at: 't.created_at'
    };
    const orderCol = sortColumns[sortBy] || 't.txn_date';
    const orderDirection = String(sortDir).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    // 1. All-filtered-rows summary (NOT just current page!)
    const summaryRows = await prisma.$queryRawUnsafe(`
      SELECT
        COUNT(*)::int as total_count,
        COALESCE(SUM(t.debit), 0)::text as total_debit,
        COALESCE(SUM(t.credit), 0)::text as total_credit
      FROM bank_txn t
      WHERE ${whereSql};
    `, ...params);

    let totalCount = summaryRows[0]?.total_count || 0;
    let totalDebitPaise = parseAmountToPaise(summaryRows[0]?.total_debit || '0').paise;
    let totalCreditPaise = parseAmountToPaise(summaryRows[0]?.total_credit || '0').paise;
    let netPaise = totalCreditPaise - totalDebitPaise;

    // 2. Paginated rows (with typo-tolerant fuzzy fallback when SQL LIKE/compact finds 0 matches)
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;
    let rows = await prisma.$queryRawUnsafe(`
      SELECT
        t.id::text as id,
        t.bank_account_id::text as bank_account_id,
        a.account_name,
        a.account_number,
        t.txn_date::text as txn_date,
        t.value_date::text as value_date,
        t.description,
        t.ref_no,
        t.branch_code,
        t.debit::text as debit,
        t.credit::text as credit,
        t.balance::text as balance,
        t.remarks,
        t.txn_month,
        t.fin_year,
        t.txn_type,
        t.mode,
        t.utr,
        t.party_name,
        t.version,
        t.balance_gap_flag,
        t.balance_gap_diff::text as balance_gap_diff,
        COALESCE(g.treatment, 'Unreviewed') as gst_treatment,
        COALESCE(g.is_reviewed, false) as gst_reviewed,
        COALESCE(g.needs_recheck, false) as gst_needs_recheck
      FROM bank_txn t
      JOIN bank_statement_accounts a ON a.id = t.bank_account_id
      LEFT JOIN bank_txn_gst g ON g.txn_id = t.id
      WHERE ${whereSql}
      ORDER BY ${orderCol} ${orderDirection}, t.sort_order ${orderDirection}, t.created_at DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx};
    `, ...params, limitNum, offset);

    if (totalCount === 0 && req.query.search && String(req.query.search).trim()) {
      const noSearchQuery = { ...req.query, search: '' };
      const baseWhere = buildTransactionFilterWhere(companyId, noSearchQuery);
      const allCandidateRows = await prisma.$queryRawUnsafe(`
        SELECT
          t.id::text as id,
          t.bank_account_id::text as bank_account_id,
          a.account_name,
          a.account_number,
          t.txn_date::text as txn_date,
          t.value_date::text as value_date,
          t.description,
          t.ref_no,
          t.branch_code,
          t.debit::text as debit,
          t.credit::text as credit,
          t.balance::text as balance,
          t.remarks,
          t.txn_month,
          t.fin_year,
          t.txn_type,
          t.mode,
          t.utr,
          t.party_name,
          t.version,
          t.balance_gap_flag,
          t.balance_gap_diff::text as balance_gap_diff,
          COALESCE(g.treatment, 'Unreviewed') as gst_treatment,
          COALESCE(g.is_reviewed, false) as gst_reviewed,
          COALESCE(g.needs_recheck, false) as gst_needs_recheck
        FROM bank_txn t
        JOIN bank_statement_accounts a ON a.id = t.bank_account_id
        LEFT JOIN bank_txn_gst g ON g.txn_id = t.id
        WHERE ${baseWhere.whereSql}
        ORDER BY ${orderCol} ${orderDirection}, t.sort_order ${orderDirection}, t.created_at DESC
        LIMIT 1500;
      `, ...baseWhere.params);

      const fuzzyMatched = filterAndRankFuzzy(allCandidateRows, req.query.search, (r) => [
        r.description,
        r.remarks,
        r.ref_no,
        r.utr,
        r.party_name,
        r.account_name,
        r.txn_type,
        r.mode,
        r.debit,
        r.credit
      ]);
      totalCount = fuzzyMatched.length;
      totalDebitPaise = fuzzyMatched.reduce((acc, r) => acc + parseAmountToPaise(r.debit || '0').paise, 0);
      totalCreditPaise = fuzzyMatched.reduce((acc, r) => acc + parseAmountToPaise(r.credit || '0').paise, 0);
      netPaise = totalCreditPaise - totalDebitPaise;
      rows = fuzzyMatched.slice(offset, offset + limitNum);
    }

    // Batch-load active invoice link summaries for the current page rows (for Link/Partial/Tallied UI)
    const linkSummaryByTxnId = new Map();
    const pageTxnIds = rows.map((r) => r.id).filter(Boolean);
    if (pageTxnIds.length > 0) {
      try {
        const linkRows = await prisma.$queryRawUnsafe(`
          SELECT
            txn_id::text as txn_id,
            id::text as id,
            invoice_source,
            invoice_id,
            invoice_no,
            party_name,
            invoice_total::text as invoice_total,
            allocated_amount::text as allocated_amount
          FROM bank_txn_invoice_allocations
          WHERE company_id = $1 AND is_deleted = false AND txn_id = ANY($2::uuid[])
          ORDER BY created_at ASC;
        `, companyId, pageTxnIds);
        for (const lr of linkRows || []) {
          if (!linkSummaryByTxnId.has(lr.txn_id)) linkSummaryByTxnId.set(lr.txn_id, []);
          linkSummaryByTxnId.get(lr.txn_id).push({
            id: lr.id,
            invoice_source: lr.invoice_source,
            invoice_id: lr.invoice_id || '',
            invoice_no: lr.invoice_no || '',
            party_name: lr.party_name || '',
            invoice_total: Number(lr.invoice_total || 0),
            allocated_amount: Number(lr.allocated_amount || 0)
          });
        }
      } catch (_) {
        // Non-fatal fallback if link summary table is unavailable in isolated unit tests
      }
    }

    // Distinct types for filter dropdown
    const typeRows = await prisma.$queryRawUnsafe(`
      SELECT DISTINCT txn_type FROM bank_txn
      WHERE company_id = $1 AND is_deleted = false AND COALESCE(txn_type, '') <> ''
      ORDER BY txn_type ASC;
    `, companyId);

    return res.json({
      success: true,
      data: {
        rows: rows.map((r) => {
          const debitNum = Number(r.debit);
          const creditNum = Number(r.credit);
          const debitP = parseAmountToPaise(r.debit || '0').paise;
          const creditP = parseAmountToPaise(r.credit || '0').paise;
          const linkedInvoices = linkSummaryByTxnId.get(r.id) || [];
          const bankAmtP = creditP > 0 ? creditP : debitP;
          const linkedTotalP = linkedInvoices.reduce(
            (sum, al) => sum + parseAmountToPaise(al.allocated_amount, { allowBlank: true, allowZero: true, allowNegative: true }).paise,
            0
          );
          const deviationP = linkedTotalP - bankAmtP;
          let linkTallyStatus = 'UNLINKED';
          if (linkedInvoices.length > 0) {
            if (Math.abs(deviationP) <= 1) linkTallyStatus = 'TALLIED';
            else if (deviationP < -1) linkTallyStatus = 'PARTIAL';
            else linkTallyStatus = 'OVER_ALLOCATED';
          }
          return {
            ...r,
            txn_date: String(r.txn_date).slice(0, 10),
            txn_date_display: formatDisplayDate(String(r.txn_date).slice(0, 10)),
            value_date: r.value_date ? String(r.value_date).slice(0, 10) : '',
            value_date_display: r.value_date ? formatDisplayDate(String(r.value_date).slice(0, 10)) : '',
            debit: debitNum,
            credit: creditNum,
            balance: r.balance !== null ? Number(r.balance) : null,
            link_direction: creditP > 0 ? 'CREDIT' : debitP > 0 ? 'DEBIT' : 'NONE',
            linked_count: linkedInvoices.length,
            linked_total: paiseToNumber(linkedTotalP),
            link_deviation: paiseToNumber(deviationP),
            link_tally_status: linkTallyStatus,
            linked_invoices: linkedInvoices
          };
        }),
        summary: {
          count: totalCount,
          totalDebit: paiseToNumber(totalDebitPaise),
          totalCredit: paiseToNumber(totalCreditPaise),
          net: paiseToNumber(netPaise)
        },
        filterMeta: {
          resolvedFrom,
          resolvedTo,
          availableTypes: typeRows.map((tr) => tr.txn_type)
        },
        meta: {
          total: totalCount,
          page: pageNum,
          limit: limitNum,
          totalPages: Math.max(1, Math.ceil(totalCount / limitNum))
        }
      }
    });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message || 'Failed to fetch transactions.' });
  }
}

/**
 * POST /transactions (Add single manual bank transaction entry atomically with duplicate check, GST row, and audit log)
 */
async function createSingleTransaction(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const payload = req.body || {};
    const targetAccountId = Number(payload.bankAccountId || payload.bank_account_id);

    if (!targetAccountId) {
      return res.status(400).json({ success: false, error: 'Bank account is required.' });
    }

    const account = await assertAccountBelongsToCompany(prisma, companyId, targetAccountId);
    if (!account) {
      return res.status(404).json({ success: false, error: 'Bank account not found for this company.' });
    }

    const validated = normalizeAndValidateRow({
      txnDate: payload.txnDate ?? payload.txn_date ?? '',
      valueDate: payload.valueDate ?? payload.value_date ?? '',
      description: payload.description ?? '',
      refNo: payload.refNo ?? payload.ref_no ?? '',
      branchCode: payload.branchCode ?? payload.branch_code ?? '',
      debit: payload.debit !== undefined && payload.debit !== '' ? payload.debit : 0,
      credit: payload.credit !== undefined && payload.credit !== '' ? payload.credit : 0,
      balance: payload.balance !== undefined ? payload.balance : '',
      remarks: payload.remarks ?? '',
      type: payload.type ?? payload.txn_type ?? '',
      month: '',
      year: ''
    }, account.id, 0);

    if (!validated.isValid) {
      return res.status(400).json({ success: false, error: validated.errors.join('; ') });
    }

    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const created = await prisma.$transaction(async (tx) => {
      const lockKey = `${companyId}:${account.id}`;
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1));`, lockKey);

      const dupCheck = await tx.$queryRawUnsafe(`
        SELECT id::text as id FROM bank_txn
        WHERE company_id = $1 AND bank_account_id = $2::bigint AND is_deleted = false
          AND (dedupe_key = $3 OR source_key = $4)
        LIMIT 1;
      `, companyId, Number(account.id), validated.dedupeKey, validated.sourceKey);

      if (dupCheck && dupCheck.length > 0) {
        const err = new Error('A transaction with these exact details already exists in this account.');
        err.statusCode = 409;
        throw err;
      }

      const txnId = crypto.randomUUID();
      await tx.$executeRawUnsafe(`
        INSERT INTO bank_txn (
          id, company_id, bank_account_id, batch_id, sort_order,
          txn_date, value_date, description, ref_no, branch_code,
          debit, credit, balance, remarks, txn_month, fin_year, txn_type,
          mode, utr, party_name, dedupe_key, source_key,
          possible_duplicate, keep_possible, balance_gap_flag, balance_gap_diff, created_by
        ) VALUES (
          $1::uuid, $2, $3::bigint, NULL, 0,
          $4::date, $5::date, $6, $7, $8,
          $9::decimal, $10::decimal, $11::decimal, $12, $13, $14, $15,
          $16, $17, $18, $19, $20,
          false, false, false, 0.00, $21
        );
      `,
      txnId,
      companyId,
      Number(account.id),
      validated.txnDate,
      validated.valueDate || null,
      validated.description,
      validated.refNo || '',
      validated.branchCode || '',
      paiseToDecimalString(validated.debitPaise),
      paiseToDecimalString(validated.creditPaise),
      validated.balancePaise !== null ? paiseToDecimalString(validated.balancePaise) : null,
      validated.remarks || '',
      validated.month,
      validated.year,
      validated.type || '',
      validated.mode || '',
      validated.utr || '',
      validated.partyName || '',
      validated.dedupeKey,
      validated.sourceKey,
      userId
      );

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_txn_gst (
          company_id, txn_id, treatment, suggested_treatment, suggestion_reason
        ) VALUES ($1, $2::uuid, 'Unreviewed', $3, $4);
      `,
      companyId,
      txnId,
      validated.suggestedTreatment || 'Unreviewed',
      validated.suggestionReason || ''
      );

      const afterObj = {
        bankAccountId: account.id,
        accountName: account.account_name,
        txnDate: validated.txnDate,
        valueDate: validated.valueDate,
        description: validated.description,
        refNo: validated.refNo,
        branchCode: validated.branchCode,
        debit: paiseToDecimalString(validated.debitPaise),
        credit: paiseToDecimalString(validated.creditPaise),
        balance: validated.balancePaise !== null ? paiseToDecimalString(validated.balancePaise) : null,
        remarks: validated.remarks,
        month: validated.month,
        year: validated.year,
        type: validated.type
      };

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, txn_id, after_data, changed_by, changed_by_name
        ) VALUES ($1, 'TXN_CREATE', 'bank_txn', $2, $2::uuid, $3::jsonb, $4, $5);
      `, companyId, txnId, JSON.stringify(afterObj), userId, userName);

      return { id: txnId, ...afterObj };
    });

    await emitModuleEvent({
      req,
      action: 'CREATE',
      tableName: 'BankTransaction',
      recordId: String(created.id),
      newValue: created,
      notificationType: 'BANK_TXN_UPDATED',
      referenceType: 'BANK_TXN',
      referenceId: String(created.id),
      message: `Manual bank transaction added for ${created.accountName} (${created.txnDate}).`,
      metadata: { txnId: created.id, debit: created.debit, credit: created.credit }
    });

    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    console.error('[bankStatement.createSingleTransaction]', err.message);
    if (err.code === '23505' || String(err.message).includes('uq_bank_txn')) {
      return res.status(409).json({ success: false, error: 'Duplicate transaction blocked by database unique index.' });
    }
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Failed to add bank transaction.' });
  }
}

/**
 * PUT /transactions/:id (Step 5: Edit saved row with optimistic locking, duplicate protection, GST unreview if date/amt changes, audit log)
 */
async function updateTransaction(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { id } = req.params;
    const payload = req.body || {};
    const expectedVersion = Number(payload.version);

    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      return res.status(400).json({ success: false, error: 'Valid record version is required for concurrency protection.' });
    }

    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const updated = await prisma.$transaction(async (tx) => {
      const existingRows = await tx.$queryRawUnsafe(`
        SELECT
          id::text as id,
          bank_account_id::text as bank_account_id,
          txn_date::text as txn_date,
          value_date::text as value_date,
          description,
          ref_no,
          branch_code,
          debit::text as debit,
          credit::text as credit,
          balance::text as balance,
          remarks,
          txn_month,
          fin_year,
          txn_type,
          dedupe_key,
          source_key,
          version
        FROM bank_txn
        WHERE id = $1::uuid AND company_id = $2 AND is_deleted = false
        FOR UPDATE;
      `, id, companyId);

      if (!existingRows || existingRows.length === 0) {
        const err = new Error('Transaction not found.');
        err.statusCode = 404;
        throw err;
      }

      const prev = existingRows[0];
      if (Number(prev.version) !== expectedVersion) {
        const err = new Error('This transaction was updated by another user. Refresh and try again.');
        err.statusCode = 409;
        throw err;
      }

      const targetAccountId = payload.bankAccountId ? Number(payload.bankAccountId) : Number(prev.bank_account_id);
      const acct = await assertAccountBelongsToCompany(tx, companyId, targetAccountId);
      if (!acct) {
        const err = new Error('Target bank account not found.');
        err.statusCode = 404;
        throw err;
      }

      const validated = normalizeAndValidateRow({
        txnDate: payload.txnDate ?? payload.txn_date ?? String(prev.txn_date).slice(0, 10),
        valueDate: payload.valueDate ?? payload.value_date ?? (prev.value_date ? String(prev.value_date).slice(0, 10) : ''),
        description: payload.description ?? prev.description,
        refNo: payload.refNo ?? payload.ref_no ?? prev.ref_no,
        branchCode: payload.branchCode ?? payload.branch_code ?? prev.branch_code,
        debit: payload.debit !== undefined ? payload.debit : prev.debit,
        credit: payload.credit !== undefined ? payload.credit : prev.credit,
        balance: payload.balance !== undefined ? payload.balance : prev.balance,
        remarks: payload.remarks !== undefined ? payload.remarks : prev.remarks,
        type: payload.type !== undefined ? payload.type : (payload.txn_type !== undefined ? payload.txn_type : prev.txn_type),
        // Force recalculation of month and year from updated Txn Date
        month: '',
        year: '',
        sourceKey: prev.source_key // NEVER change source_key!
      }, targetAccountId);

      if (!validated.isValid) {
        const err = new Error(validated.errors.join('; '));
        err.statusCode = 400;
        throw err;
      }

      // Check duplicate excluding self
      const dupCheck = await tx.$queryRawUnsafe(`
        SELECT id::text as id FROM bank_txn
        WHERE company_id = $1 AND bank_account_id = $2::bigint AND dedupe_key = $3 AND is_deleted = false AND id <> $4::uuid
        LIMIT 1;
      `, companyId, targetAccountId, validated.dedupeKey, id);

      if (dupCheck && dupCheck.length > 0) {
        const err = new Error('A transaction with these exact details already exists in this account.');
        err.statusCode = 409;
        throw err;
      }

      const prevDateIso = String(prev.txn_date).slice(0, 10);
      const prevDebitPaise = parseAmountToPaise(prev.debit).paise;
      const prevCreditPaise = parseAmountToPaise(prev.credit).paise;

      const dateOrAmountChanged =
        validated.txnDate !== prevDateIso ||
        validated.debitPaise !== prevDebitPaise ||
        validated.creditPaise !== prevCreditPaise;

      await tx.$executeRawUnsafe(`
        UPDATE bank_txn SET
          bank_account_id = $1::bigint,
          txn_date = $2::date,
          value_date = $3::date,
          description = $4,
          ref_no = $5,
          branch_code = $6,
          debit = $7::decimal,
          credit = $8::decimal,
          balance = $9::decimal,
          remarks = $10,
          txn_month = $11,
          fin_year = $12,
          txn_type = $13,
          mode = $14,
          utr = $15,
          party_name = $16,
          dedupe_key = $17,
          version = version + 1,
          updated_by = $18,
          updated_at = now()
        WHERE id = $19::uuid AND company_id = $20;
      `,
      targetAccountId,
      validated.txnDate,
      validated.valueDate || null,
      validated.description,
      validated.refNo,
      validated.branchCode,
      paiseToDecimalString(validated.debitPaise),
      paiseToDecimalString(validated.creditPaise),
      validated.balancePaise !== null ? paiseToDecimalString(validated.balancePaise) : null,
      validated.remarks,
      validated.month,
      validated.year,
      validated.type,
      validated.mode,
      validated.utr,
      validated.partyName,
      validated.dedupeKey,
      userId,
      id,
      companyId
      );

      if (dateOrAmountChanged) {
        await tx.$executeRawUnsafe(`
          UPDATE bank_txn_gst SET
            is_reviewed = false,
            needs_recheck = true,
            updated_at = now()
          WHERE txn_id = $1::uuid AND company_id = $2;
        `, id, companyId);

        await tx.$executeRawUnsafe(`
          UPDATE bank_txn_invoice_allocations SET
            needs_recheck = true,
            updated_at = now()
          WHERE txn_id = $1::uuid AND company_id = $2 AND is_deleted = false;
        `, id, companyId);
      }

      const afterObj = {
        bankAccountId: targetAccountId,
        txnDate: validated.txnDate,
        valueDate: validated.valueDate,
        description: validated.description,
        refNo: validated.refNo,
        branchCode: validated.branchCode,
        debit: paiseToDecimalString(validated.debitPaise),
        credit: paiseToDecimalString(validated.creditPaise),
        balance: validated.balancePaise !== null ? paiseToDecimalString(validated.balancePaise) : null,
        remarks: validated.remarks,
        month: validated.month,
        year: validated.year,
        type: validated.type,
        dateOrAmountChanged
      };

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, txn_id, before_data, after_data, changed_by, changed_by_name
        ) VALUES ($1, 'TXN_EDIT', 'bank_txn', $2, $2::uuid, $3::jsonb, $4::jsonb, $5, $6);
      `, companyId, id, JSON.stringify(prev), JSON.stringify(afterObj), userId, userName);

      return { id, version: expectedVersion + 1, dateOrAmountChanged };
    });

    await emitModuleEvent({
      req,
      action: 'UPDATE',
      tableName: 'BankTransaction',
      recordId: String(id),
      newValue: { id, version: updated.version, dateOrAmountChanged: updated.dateOrAmountChanged },
      notificationType: 'BANK_TXN_UPDATED',
      referenceType: 'BANK_TXN',
      referenceId: String(id),
      message: `Bank transaction ${id} updated.`,
      metadata: { version: updated.version, dateOrAmountChanged: updated.dateOrAmountChanged },
    });

    return res.json({ success: true, data: updated });
  } catch (err) {
    const code = err.statusCode || 500;
    return res.status(code).json({ success: false, error: err.message || 'Failed to update transaction.' });
  }
}

/**
 * DELETE /transactions/:id (Step 5: Soft delete + audit log in one transaction)
 */
async function deleteTransaction(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { id } = req.params;
    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    await prisma.$transaction(async (tx) => {
      const existingRows = await tx.$queryRawUnsafe(`
        SELECT id::text as id, txn_date::text as txn_date, description, debit::text as debit, credit::text as credit
        FROM bank_txn
        WHERE id = $1::uuid AND company_id = $2 AND is_deleted = false
        FOR UPDATE;
      `, id, companyId);

      if (!existingRows || existingRows.length === 0) {
        const err = new Error('Transaction not found.');
        err.statusCode = 404;
        throw err;
      }

      await tx.$executeRawUnsafe(`
        UPDATE bank_txn SET
          is_deleted = true,
          deleted_at = now(),
          deleted_by = $1,
          updated_at = now()
        WHERE id = $2::uuid AND company_id = $3;
      `, userId, id, companyId);

      await tx.$executeRawUnsafe(`
        UPDATE bank_txn_invoice_allocations SET
          is_deleted = true,
          updated_at = now()
        WHERE txn_id = $1::uuid AND company_id = $2;
      `, id, companyId);

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, txn_id, before_data, changed_by, changed_by_name
        ) VALUES ($1, 'TXN_DELETE', 'bank_txn', $2, $2::uuid, $3::jsonb, $4, $5);
      `, companyId, id, JSON.stringify(existingRows[0]), userId, userName);
    });

    return res.json({ success: true, message: 'Transaction deleted.' });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Failed to delete transaction.' });
  }
}

/**
 * POST /transactions/:id/restore (Undo accidental soft-delete atomically)
 */
async function restoreTransaction(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { id } = req.params;
    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe(`
        SELECT id::text as id, bank_account_id::text as bank_account_id, txn_date::text as txn_date,
               description, debit::text as debit, credit::text as credit, dedupe_key, source_key
        FROM bank_txn
        WHERE id = $1::uuid AND company_id = $2 AND is_deleted = true
        FOR UPDATE;
      `, id, companyId);

      if (!rows || rows.length === 0) {
        const err = new Error('Deleted transaction not found or already active.');
        err.statusCode = 404;
        throw err;
      }
      const row = rows[0];

      const conflict = await tx.$queryRawUnsafe(`
        SELECT id::text as id FROM bank_txn
        WHERE company_id = $1 AND bank_account_id = $2::bigint AND is_deleted = false
          AND (dedupe_key = $3 OR source_key = $4)
        LIMIT 1;
      `, companyId, Number(row.bank_account_id), row.dedupe_key, row.source_key);

      if (conflict && conflict.length > 0) {
        const err = new Error('An identical active transaction already exists in this account.');
        err.statusCode = 409;
        throw err;
      }

      await tx.$executeRawUnsafe(`
        UPDATE bank_txn SET
          is_deleted = false,
          deleted_at = null,
          deleted_by = null,
          version = version + 1,
          updated_by = $1,
          updated_at = now()
        WHERE id = $2::uuid AND company_id = $3;
      `, userId, id, companyId);

      await tx.$executeRawUnsafe(`
        UPDATE bank_txn_invoice_allocations SET is_deleted = false, updated_at = now()
        WHERE txn_id = $1::uuid AND company_id = $2;
      `, id, companyId);

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, txn_id, after_data, changed_by, changed_by_name
        ) VALUES ($1, 'TXN_RESTORE', 'bank_txn', $2, $2::uuid, $3::jsonb, $4, $5);
      `, companyId, id, JSON.stringify({
        id: row.id,
        txn_date: row.txn_date,
        description: row.description,
        debit: row.debit,
        credit: row.credit
      }), userId, userName);
    });

    return res.json({ success: true, message: 'Transaction restored.' });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Failed to restore transaction.' });
  }
}

/**
 * POST /transactions/bulk-delete (Soft-delete multiple selected transactions atomically)
 */
async function bulkDeleteTransactions(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { txnIds = [] } = req.body || {};
    if (!Array.isArray(txnIds) || txnIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Please select at least one transaction to delete.' });
    }

    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const deletedCount = await prisma.$transaction(async (tx) => {
      const existing = await tx.$queryRawUnsafe(`
        SELECT id::text as id, txn_date::text as txn_date, debit::text as debit, credit::text as credit
        FROM bank_txn
        WHERE company_id = $1 AND id = ANY($2::uuid[]) AND is_deleted = false
        FOR UPDATE;
      `, companyId, txnIds);

      if (!existing || existing.length === 0) return 0;

      const targetIds = existing.map((x) => x.id);
      await tx.$executeRawUnsafe(`
        UPDATE bank_txn SET
          is_deleted = true,
          deleted_at = now(),
          deleted_by = $1,
          updated_at = now()
        WHERE company_id = $2 AND id = ANY($3::uuid[]);
      `, userId, companyId, targetIds);

      await tx.$executeRawUnsafe(`
        UPDATE bank_txn_invoice_allocations SET is_deleted = true, updated_at = now()
        WHERE company_id = $1 AND txn_id = ANY($2::uuid[]);
      `, companyId, targetIds);

      const drSum = existing.reduce((s, r) => s + Number(r.debit || 0), 0).toFixed(2);
      const crSum = existing.reduce((s, r) => s + Number(r.credit || 0), 0).toFixed(2);

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, before_data, changed_by, changed_by_name
        ) VALUES ($1, 'TXN_BULK_DELETE', 'bank_txn', $2::jsonb, $3, $4);
      `, companyId, JSON.stringify({
        deletedRows: existing.length,
        totalDebit: drSum,
        totalCredit: crSum,
        txnIds: targetIds.slice(0, 50)
      }), userId, userName);

      return existing.length;
    });

    await emitModuleEvent({
      req,
      action: 'DELETE',
      tableName: 'BankTransaction',
      recordId: `BULK_${deletedCount}`,
      newValue: { deletedCount },
      notificationType: 'BANK_TXN_UPDATED',
      referenceType: 'BANK_TXN',
      referenceId: `BULK_${deletedCount}`,
      message: `${deletedCount} bank transactions moved to trash.`,
      metadata: { deletedCount },
    });

    return res.json({ success: true, deletedCount });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message || 'Failed to delete selected transactions.' });
  }
}

/**
 * GET /batches (List uploaded Excel/CSV/paste import batches with live active/deleted counts)
 */
async function getImportBatches(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const rows = await prisma.$queryRawUnsafe(`
      SELECT
        b.id::text as id,
        b.bank_account_id::text as bank_account_id,
        COALESCE(a.account_name, 'Deleted Account') as account_name,
        COALESCE(a.account_number, '') as account_number,
        b.file_name,
        b.file_type,
        b.uploaded_by,
        b.uploaded_by_name,
        b.uploaded_at,
        b.total_rows,
        b.saved_rows,
        b.duplicate_rows,
        b.total_debit::text as total_debit,
        b.total_credit::text as total_credit,
        COUNT(t.id) FILTER (WHERE t.is_deleted = false)::int as active_rows,
        COUNT(t.id) FILTER (WHERE t.is_deleted = true)::int as deleted_rows
      FROM bank_import_batches b
      LEFT JOIN bank_statement_accounts a ON a.id = b.bank_account_id AND a.company_id = b.company_id
      LEFT JOIN bank_txn t ON t.batch_id = b.id AND t.company_id = b.company_id
      WHERE b.company_id = $1
      GROUP BY b.id, a.account_name, a.account_number
      ORDER BY b.uploaded_at DESC
      LIMIT 100;
    `, companyId);

    return res.json({
      success: true,
      data: rows.map((r) => ({
        ...r,
        total_debit: Number(r.total_debit || 0),
        total_credit: Number(r.total_credit || 0)
      }))
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to load import batches.' });
  }
}

/**
 * DELETE /batches/:batchId (Remove / undo ALL active transactions uploaded from a specific Excel/paste batch)
 */
async function deleteImportBatch(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { batchId } = req.params;
    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const result = await prisma.$transaction(async (tx) => {
      const batchRows = await tx.$queryRawUnsafe(`
        SELECT b.id::text as id, b.file_name, b.bank_account_id::text as bank_account_id,
               COALESCE(a.account_name, '') as account_name
        FROM bank_import_batches b
        LEFT JOIN bank_statement_accounts a ON a.id = b.bank_account_id
        WHERE b.id = $1::uuid AND b.company_id = $2
        FOR UPDATE OF b;
      `, batchId, companyId);

      if (!batchRows || batchRows.length === 0) {
        const err = new Error('Upload batch not found.');
        err.statusCode = 404;
        throw err;
      }
      const batch = batchRows[0];

      const activeTxns = await tx.$queryRawUnsafe(`
        SELECT id::text as id, debit::text as debit, credit::text as credit
        FROM bank_txn
        WHERE company_id = $1 AND batch_id = $2::uuid AND is_deleted = false
        FOR UPDATE;
      `, companyId, batchId);

      if (!activeTxns || activeTxns.length === 0) {
        return { batchId, fileName: batch.file_name, removedCount: 0 };
      }

      const drSum = activeTxns.reduce((s, t) => s + Number(t.debit || 0), 0).toFixed(2);
      const crSum = activeTxns.reduce((s, t) => s + Number(t.credit || 0), 0).toFixed(2);

      await tx.$executeRawUnsafe(`
        UPDATE bank_txn_invoice_allocations SET is_deleted = true, updated_at = now()
        WHERE company_id = $1 AND txn_id IN (
          SELECT id FROM bank_txn WHERE company_id = $1 AND batch_id = $2::uuid AND is_deleted = false
        );
      `, companyId, batchId);

      await tx.$executeRawUnsafe(`
        UPDATE bank_txn SET
          is_deleted = true,
          deleted_at = now(),
          deleted_by = $3,
          updated_at = now()
        WHERE company_id = $1 AND batch_id = $2::uuid AND is_deleted = false;
      `, companyId, batchId, userId);

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, batch_id, before_data, changed_by, changed_by_name
        ) VALUES ($1, 'BATCH_UNDO', 'bank_import_batches', $2, $2::uuid, $3::jsonb, $4, $5);
      `, companyId, batchId, JSON.stringify({
        fileName: batch.file_name,
        accountId: batch.bank_account_id,
        accountName: batch.account_name,
        removedRows: activeTxns.length,
        totalDebit: drSum,
        totalCredit: crSum
      }), userId, userName);

      return { batchId, fileName: batch.file_name, removedCount: activeTxns.length };
    });

    return res.json({ success: true, data: result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Failed to remove upload batch.' });
  }
}

/**
 * POST /batches/:batchId/restore (Restore all deleted transactions from an undone Excel batch)
 */
async function restoreImportBatch(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { batchId } = req.params;
    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const result = await prisma.$transaction(async (tx) => {
      const batchRows = await tx.$queryRawUnsafe(`
        SELECT b.id::text as id, b.file_name, b.bank_account_id::text as bank_account_id,
               COALESCE(a.account_name, '') as account_name
        FROM bank_import_batches b
        LEFT JOIN bank_statement_accounts a ON a.id = b.bank_account_id
        WHERE b.id = $1::uuid AND b.company_id = $2
        FOR UPDATE OF b;
      `, batchId, companyId);

      if (!batchRows || batchRows.length === 0) {
        const err = new Error('Upload batch not found.');
        err.statusCode = 404;
        throw err;
      }
      const batch = batchRows[0];

      const delTxns = await tx.$queryRawUnsafe(`
        SELECT id::text as id, bank_account_id::text as bank_account_id, debit::text as debit, credit::text as credit, dedupe_key, source_key
        FROM bank_txn
        WHERE company_id = $1 AND batch_id = $2::uuid AND is_deleted = true
        FOR UPDATE;
      `, companyId, batchId);

      if (!delTxns || delTxns.length === 0) {
        return { batchId, fileName: batch.file_name, restoredCount: 0 };
      }

      const conflicts = await tx.$queryRawUnsafe(`
        SELECT id::text as id FROM bank_txn
        WHERE company_id = $1 AND bank_account_id = $2::bigint AND is_deleted = false
          AND (dedupe_key = ANY($3::text[]) OR source_key = ANY($4::text[]))
        LIMIT 1;
      `, companyId, Number(batch.bank_account_id), delTxns.map((x) => x.dedupe_key), delTxns.map((x) => x.source_key));

      if (conflicts && conflicts.length > 0) {
        const err = new Error('Cannot restore batch: one or more identical transactions already exist in active rows.');
        err.statusCode = 409;
        throw err;
      }

      const drSum = delTxns.reduce((s, t) => s + Number(t.debit || 0), 0).toFixed(2);
      const crSum = delTxns.reduce((s, t) => s + Number(t.credit || 0), 0).toFixed(2);

      await tx.$executeRawUnsafe(`
        UPDATE bank_txn SET
          is_deleted = false,
          deleted_at = null,
          deleted_by = null,
          version = version + 1,
          updated_by = $3,
          updated_at = now()
        WHERE company_id = $1 AND batch_id = $2::uuid AND is_deleted = true;
      `, companyId, batchId, userId);

      await tx.$executeRawUnsafe(`
        UPDATE bank_txn_invoice_allocations SET is_deleted = false, updated_at = now()
        WHERE company_id = $1 AND txn_id = ANY($2::uuid[]);
      `, companyId, delTxns.map((x) => x.id));

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, batch_id, after_data, changed_by, changed_by_name
        ) VALUES ($1, 'BATCH_RESTORE', 'bank_import_batches', $2, $2::uuid, $3::jsonb, $4, $5);
      `, companyId, batchId, JSON.stringify({
        fileName: batch.file_name,
        accountId: batch.bank_account_id,
        accountName: batch.account_name,
        restoredRows: delTxns.length,
        totalDebit: drSum,
        totalCredit: crSum
      }), userId, userName);

      return { batchId, fileName: batch.file_name, restoredCount: delTxns.length };
    });

    return res.json({ success: true, data: result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Failed to restore upload batch.' });
  }
}

/**
 * GET /audit-logs (Step 4 & Step 5: Change log history with live restore availability)
 */
async function getAuditLogs(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const limit = Math.min(200, Math.max(10, parseInt(req.query.limit, 10) || 100));
    const rows = await prisma.$queryRawUnsafe(`
      SELECT
        l.id::text as id,
        l.action,
        l.entity_type,
        l.entity_id,
        l.txn_id::text as txn_id,
        l.batch_id::text as batch_id,
        l.before_data,
        l.after_data,
        l.changed_by,
        l.changed_by_name,
        l.changed_at,
        COALESCE(t.is_deleted, false) as txn_is_deleted,
        CASE WHEN l.batch_id IS NOT NULL THEN (
          SELECT COUNT(*)::int FROM bank_txn bt WHERE bt.company_id = l.company_id AND bt.batch_id = l.batch_id AND bt.is_deleted = false
        ) ELSE 0 END as batch_active_rows,
        CASE WHEN l.batch_id IS NOT NULL THEN (
          SELECT COUNT(*)::int FROM bank_txn bt WHERE bt.company_id = l.company_id AND bt.batch_id = l.batch_id AND bt.is_deleted = true
        ) ELSE 0 END as batch_deleted_rows
      FROM bank_audit_log l
      LEFT JOIN bank_txn t ON t.id = l.txn_id AND t.company_id = l.company_id
      WHERE l.company_id = $1
      ORDER BY l.changed_at DESC
      LIMIT $2;
    `, companyId, limit);

    return res.json({ success: true, data: rows });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to load change log.' });
  }
}

/**
 * Internal helper to compute GST review dataset (used by both UI GET /gst-review & GST Excel export)
 * Ensures one invoice paid in multiple transactions counts invoice tax ONCE!
 */
async function computeGstWorkingPaper(companyId, { finYear = 'ALL', month = 'ALL', accountId = 'ALL', pendingOnly = false } = {}) {
  const cond = ['t.company_id = $1', 't.is_deleted = false'];
  const params = [companyId];
  let idx = 2;

  if (finYear && finYear !== 'ALL') {
    cond.push(`t.fin_year = $${idx}`);
    params.push(finYear);
    idx++;
  }
  if (month && month !== 'ALL') {
    cond.push(`LOWER(t.txn_month) = LOWER($${idx})`);
    params.push(String(month).trim());
    idx++;
  }
  if (accountId && accountId !== 'ALL') {
    cond.push(`t.bank_account_id = $${idx}::bigint`);
    params.push(Number(accountId));
    idx++;
  }

  const rows = await prisma.$queryRawUnsafe(`
    SELECT
      t.id::text as id,
      t.bank_account_id::text as bank_account_id,
      a.account_name,
      t.txn_date::text as txn_date,
      t.description,
      t.ref_no,
      t.debit::text as debit,
      t.credit::text as credit,
      t.balance::text as balance,
      t.remarks,
      t.txn_month,
      t.fin_year,
      t.txn_type,
      t.mode,
      t.utr,
      t.party_name,
      COALESCE(g.treatment, 'Unreviewed') as treatment,
      COALESCE(g.suggested_treatment, 'Unreviewed') as suggested_treatment,
      COALESCE(g.suggestion_reason, '') as suggestion_reason,
      COALESCE(g.invoice_no, '') as invoice_no,
      g.invoice_date::text as invoice_date,
      COALESCE(g.gstin, '') as gstin,
      COALESCE(g.hsn_sac, '') as hsn_sac,
      COALESCE(g.taxable_amount, 0)::text as taxable_amount,
      COALESCE(g.cgst_amount, 0)::text as cgst_amount,
      COALESCE(g.sgst_amount, 0)::text as sgst_amount,
      COALESCE(g.igst_amount, 0)::text as igst_amount,
      COALESCE(g.total_tax, 0)::text as total_tax,
      COALESCE(g.found_in_gstr2b, 'Not Checked') as found_in_gstr2b,
      COALESCE(g.ims_status, 'Pending') as ims_status,
      COALESCE(g.is_reviewed, false) as is_reviewed,
      COALESCE(g.needs_recheck, false) as needs_recheck,
      COALESCE(g.notes, '') as notes,
      g.reviewed_by_name,
      g.reviewed_at
    FROM bank_txn t
    JOIN bank_statement_accounts a ON a.id = t.bank_account_id
    LEFT JOIN bank_txn_gst g ON g.txn_id = t.id
    WHERE ${cond.join(' AND ')}
    ORDER BY t.txn_date DESC, t.sort_order DESC;
  `, ...params);

  // Fetch allocations for these transactions
  const txnIds = rows.map((r) => r.id);
  let allocRows = [];
  if (txnIds.length > 0) {
    allocRows = await prisma.$queryRawUnsafe(`
      SELECT
        id::text as id,
        txn_id::text as txn_id,
        invoice_source,
        invoice_id,
        invoice_no,
        invoice_date::text as invoice_date,
        party_name,
        party_gstin,
        invoice_taxable::text as invoice_taxable,
        invoice_cgst::text as invoice_cgst,
        invoice_sgst::text as invoice_sgst,
        invoice_igst::text as invoice_igst,
        invoice_total::text as invoice_total,
        allocated_amount::text as allocated_amount,
        needs_recheck
      FROM bank_txn_invoice_allocations
      WHERE company_id = $1 AND is_deleted = false AND txn_id = ANY($2::uuid[])
      ORDER BY created_at ASC;
    `, companyId, txnIds);
  }

  const allocMap = new Map();
  for (const a of allocRows) {
    if (!allocMap.has(a.txn_id)) allocMap.set(a.txn_id, []);
    allocMap.get(a.txn_id).push({
      ...a,
      invoice_date: a.invoice_date ? String(a.invoice_date).slice(0, 10) : '',
      invoice_taxable: Number(a.invoice_taxable),
      invoice_cgst: Number(a.invoice_cgst),
      invoice_sgst: Number(a.invoice_sgst),
      invoice_igst: Number(a.invoice_igst),
      invoice_total: Number(a.invoice_total),
      allocated_amount: Number(a.allocated_amount)
    });
  }

  // Enrich linked ERP invoices (PO, Sales, Expense, Asset) with live payment status & uploaded invoice files
  const erpBySourceId = new Map();
  const erpBySourceNo = new Map();
  const erpByNo = new Map();
  try {
    const erpList = await fetchUnifiedErpInvoices(companyId);
    for (const inv of erpList || []) {
      const src = String(inv.invoice_source || '').toUpperCase();
      const idKey = `${src}|${String(inv.invoice_id || '')}`;
      const noUpper = String(inv.invoice_no || '').trim().toUpperCase();
      if (inv.invoice_id) erpBySourceId.set(idKey, inv);
      if (noUpper) {
        erpBySourceNo.set(`${src}|${noUpper}`, inv);
        if (!erpByNo.has(noUpper)) erpByNo.set(noUpper, inv);
      }
    }
  } catch (_) {
    // Non-fatal fallback if any optional ERP table is absent in isolated unit tests
  }

  const resolveMatchedErpInvoice = ({ invoice_source = '', invoice_id = '', invoice_no = '' }) => {
    const src = String(invoice_source || '').toUpperCase();
    const idStr = String(invoice_id || '').trim();
    const noUpper = String(invoice_no || '').trim().toUpperCase();
    return (
      (src && idStr ? erpBySourceId.get(`${src}|${idStr}`) : null) ||
      (src && noUpper ? erpBySourceNo.get(`${src}|${noUpper}`) : null) ||
      (noUpper ? erpByNo.get(noUpper) : null) ||
      null
    );
  };

  for (const [, list] of allocMap.entries()) {
    for (const a of list) {
      const matched = resolveMatchedErpInvoice(a);
      a.payment_status = matched?.payment_status || null;
      a.paid_amount = matched?.paid_amount ?? null;
      a.due_amount = matched?.due_amount ?? null;
      a.invoice_files = matched?.invoice_files || [];
      a.has_invoice_file = Boolean(matched?.invoice_files?.length);
    }
  }

  // Track seen unique ITC invoices so tax is counted ONCE per unique invoice across split payments!
  const seenItcInvoicesComplete = new Set();
  const seenItcInvoicesPending = new Set();
  const itcRegisterMap = new Map();

  let needsReviewCount = 0;
  let docsPendingCount = 0;
  let itcCompletePaise = 0;
  let itcPendingPaise = 0;
  let salesReceiptsPaise = 0;

  const monthlyMap = new Map();

  const enrichedEntries = rows.map((r) => {
    const debitPaise = parseAmountToPaise(r.debit).paise;
    const creditPaise = parseAmountToPaise(r.credit).paise;
    const cgstPaise = parseAmountToPaise(r.cgst_amount).paise;
    const sgstPaise = parseAmountToPaise(r.sgst_amount).paise;
    const igstPaise = parseAmountToPaise(r.igst_amount).paise;
    const taxablePaise = parseAmountToPaise(r.taxable_amount).paise;
    const totalTaxPaise = cgstPaise + sgstPaise + igstPaise;

    const allocs = allocMap.get(r.id) || [];
    const gstinCheck = r.gstin ? validateGstin(r.gstin) : { valid: false, isBlank: true };

    const isItcVerify = ITC_ELIGIBLE_TREATMENTS.includes(r.treatment);
    const isDocsComplete = Boolean(
      r.is_reviewed &&
      isItcVerify &&
      r.invoice_no.trim() !== '' &&
      Boolean(r.invoice_date) &&
      !gstinCheck.isBlank &&
      gstinCheck.valid &&
      totalTaxPaise > 0 &&
      r.found_in_gstr2b === 'Yes'
    );

    const needsReview = !r.is_reviewed || r.treatment === 'Unreviewed' || Boolean(r.needs_recheck);
    const docsPending = isItcVerify && !isDocsComplete;

    if (needsReview) needsReviewCount++;
    if (docsPending) docsPendingCount++;

    if (r.is_reviewed && SALES_RECEIPT_TREATMENTS.includes(r.treatment)) {
      salesReceiptsPaise += creditPaise;
    }

    // Deduplicate invoice tax across multiple payments
    let rowItcTaxPaise = 0;
    if (allocs.length > 0 && (isItcVerify || isDocsComplete)) {
      for (const al of allocs) {
        const invKey = `${al.invoice_source || 'INV'}|${(al.party_gstin || r.gstin || '').toUpperCase()}|${al.invoice_no.trim().toUpperCase()}`;
        const invTaxP =
          parseAmountToPaise(al.invoice_cgst).paise +
          parseAmountToPaise(al.invoice_sgst).paise +
          parseAmountToPaise(al.invoice_igst).paise;

        if (!itcRegisterMap.has(invKey)) {
          const matchedErp = resolveMatchedErpInvoice(al);
          itcRegisterMap.set(invKey, {
            invoice_source: al.invoice_source,
            invoice_id: al.invoice_id || matchedErp?.invoice_id || null,
            invoice_no: al.invoice_no,
            invoice_date: al.invoice_date,
            party_name: al.party_name || r.party_name,
            gstin: al.party_gstin || r.gstin,
            hsn_sac: r.hsn_sac,
            taxable: al.invoice_taxable,
            cgst: al.invoice_cgst,
            sgst: al.invoice_sgst,
            igst: al.invoice_igst,
            total_tax: paiseToNumber(invTaxP),
            invoice_total: al.invoice_total,
            found_in_gstr2b: r.found_in_gstr2b,
            ims_status: r.ims_status,
            docs_complete: isDocsComplete,
            payments_count: 1,
            allocated_total: al.allocated_amount,
            payment_status: al.payment_status || matchedErp?.payment_status || null,
            invoice_files: al.invoice_files || matchedErp?.invoice_files || [],
            has_invoice_file: Boolean((al.invoice_files || matchedErp?.invoice_files || []).length),
            txn_refs: [r.utr || r.ref_no || formatDisplayDate(r.txn_date)]
          });
        } else {
          const existingReg = itcRegisterMap.get(invKey);
          existingReg.payments_count += 1;
          existingReg.allocated_total = paiseToNumber(
            parseAmountToPaise(existingReg.allocated_total).paise + parseAmountToPaise(al.allocated_amount).paise
          );
          existingReg.txn_refs.push(r.utr || r.ref_no || formatDisplayDate(r.txn_date));
        }

        if (isDocsComplete) {
          if (!seenItcInvoicesComplete.has(invKey)) {
            seenItcInvoicesComplete.add(invKey);
            itcCompletePaise += invTaxP;
            rowItcTaxPaise += invTaxP;
          }
        } else if (isItcVerify) {
          if (!seenItcInvoicesPending.has(invKey)) {
            seenItcInvoicesPending.add(invKey);
            itcPendingPaise += invTaxP > 0 ? invTaxP : totalTaxPaise;
            rowItcTaxPaise += invTaxP > 0 ? invTaxP : totalTaxPaise;
          }
        }
      }
    } else if (isItcVerify) {
      const invKey = r.invoice_no.trim()
        ? `SINGLE|${r.gstin.trim().toUpperCase()}|${r.invoice_no.trim().toUpperCase()}`
        : `TXN|${r.id}`;
      if (!itcRegisterMap.has(invKey) && (r.invoice_no.trim() || totalTaxPaise > 0)) {
        const matchedDirect = resolveMatchedErpInvoice({ invoice_no: r.invoice_no });
        itcRegisterMap.set(invKey, {
          invoice_source: matchedDirect?.invoice_source || 'DIRECT',
          invoice_id: matchedDirect?.invoice_id || null,
          invoice_no: r.invoice_no || 'N/A',
          invoice_date: r.invoice_date ? String(r.invoice_date).slice(0, 10) : '',
          party_name: r.party_name,
          gstin: r.gstin,
          hsn_sac: r.hsn_sac,
          taxable: paiseToNumber(taxablePaise),
          cgst: paiseToNumber(cgstPaise),
          sgst: paiseToNumber(sgstPaise),
          igst: paiseToNumber(igstPaise),
          total_tax: paiseToNumber(totalTaxPaise),
          invoice_total: paiseToNumber(taxablePaise + totalTaxPaise),
          found_in_gstr2b: r.found_in_gstr2b,
          ims_status: r.ims_status,
          docs_complete: isDocsComplete,
          payments_count: 1,
          allocated_total: paiseToNumber(debitPaise),
          payment_status: matchedDirect?.payment_status || null,
          invoice_files: matchedDirect?.invoice_files || [],
          has_invoice_file: Boolean(matchedDirect?.invoice_files?.length),
          txn_refs: [r.utr || r.ref_no || formatDisplayDate(r.txn_date)]
        });
      }

      if (isDocsComplete) {
        if (!seenItcInvoicesComplete.has(invKey)) {
          seenItcInvoicesComplete.add(invKey);
          itcCompletePaise += totalTaxPaise;
          rowItcTaxPaise = totalTaxPaise;
        }
      } else {
        if (!seenItcInvoicesPending.has(invKey)) {
          seenItcInvoicesPending.add(invKey);
          itcPendingPaise += totalTaxPaise;
          rowItcTaxPaise = totalTaxPaise;
        }
      }
    }

    // Monthly Aggregation
    const monthKey = `${r.txn_month} (${r.fin_year})`;
    if (!monthlyMap.has(monthKey)) {
      monthlyMap.set(monthKey, {
        month: r.txn_month,
        finYear: r.fin_year,
        monthOrder: MONTH_NAMES.indexOf(r.txn_month),
        entries: 0,
        creditPaise: 0,
        debitPaise: 0,
        salesReceiptsPaise: 0,
        itcCompletePaise: 0,
        itcPendingPaise: 0,
        needsReviewCount: 0
      });
    }
    const mAgg = monthlyMap.get(monthKey);
    mAgg.entries += 1;
    mAgg.creditPaise += creditPaise;
    mAgg.debitPaise += debitPaise;
    if (r.is_reviewed && SALES_RECEIPT_TREATMENTS.includes(r.treatment)) mAgg.salesReceiptsPaise += creditPaise;
    if (isDocsComplete) mAgg.itcCompletePaise += rowItcTaxPaise;
    else if (isItcVerify) mAgg.itcPendingPaise += rowItcTaxPaise;
    if (needsReview) mAgg.needsReviewCount += 1;

    // Aggregate linked ERP payment status & invoice attachment files for this entry
    const directMatchedInv = allocs.length === 0 && r.invoice_no.trim()
      ? resolveMatchedErpInvoice({ invoice_no: r.invoice_no })
      : null;
    const statusSet = new Set();
    const entryInvFiles = [];
    const seenEntryFileUrls = new Set();
    for (const al of allocs) {
      if (al.payment_status && ['PAID', 'PARTIAL', 'UNPAID'].includes(al.payment_status)) {
        statusSet.add(al.payment_status);
      }
      for (const f of al.invoice_files || []) {
        const key = f.url || f.dataUrl;
        if (key && !seenEntryFileUrls.has(key)) {
          seenEntryFileUrls.add(key);
          entryInvFiles.push(f);
        }
      }
    }
    if (directMatchedInv) {
      if (directMatchedInv.payment_status && ['PAID', 'PARTIAL', 'UNPAID'].includes(directMatchedInv.payment_status)) {
        statusSet.add(directMatchedInv.payment_status);
      }
      for (const f of directMatchedInv.invoice_files || []) {
        const key = f.url || f.dataUrl;
        if (key && !seenEntryFileUrls.has(key)) {
          seenEntryFileUrls.add(key);
          entryInvFiles.push(f);
        }
      }
    }
    let linkedPaymentStatus = null;
    if (statusSet.size === 1) {
      linkedPaymentStatus = Array.from(statusSet)[0];
    } else if (statusSet.size > 1) {
      linkedPaymentStatus = 'PARTIAL';
    }

    return {
      ...r,
      txn_date: String(r.txn_date).slice(0, 10),
      txn_date_display: formatDisplayDate(String(r.txn_date).slice(0, 10)),
      invoice_date: r.invoice_date ? String(r.invoice_date).slice(0, 10) : '',
      debit: paiseToNumber(debitPaise),
      credit: paiseToNumber(creditPaise),
      taxable_amount: paiseToNumber(taxablePaise),
      cgst_amount: paiseToNumber(cgstPaise),
      sgst_amount: paiseToNumber(sgstPaise),
      igst_amount: paiseToNumber(igstPaise),
      total_tax: paiseToNumber(totalTaxPaise),
      allocations: allocs,
      linked_payment_status: linkedPaymentStatus,
      linked_invoice_files: entryInvFiles,
      has_linked_erp_invoice: Boolean(allocs.length > 0 || directMatchedInv),
      needs_review: needsReview,
      docs_complete: isDocsComplete,
      docs_pending: docsPending
    };
  });

  // Sort months in FY order (Apr..Mar)
  const fyMonthRank = (mIdx) => (mIdx >= 3 ? mIdx - 3 : mIdx + 9);
  const monthlySummary = Array.from(monthlyMap.values())
    .sort((a, b) => a.finYear.localeCompare(b.finYear) || fyMonthRank(a.monthOrder) - fyMonthRank(b.monthOrder))
    .map((m) => ({
      month: m.month,
      finYear: m.finYear,
      entries: m.entries,
      credit: paiseToNumber(m.creditPaise),
      debit: paiseToNumber(m.debitPaise),
      salesReceipts: paiseToNumber(m.salesReceiptsPaise),
      itcComplete: paiseToNumber(m.itcCompletePaise),
      itcPending: paiseToNumber(m.itcPendingPaise),
      needsReviewCount: m.needsReviewCount
    }));

  const filteredEntries = pendingOnly
    ? enrichedEntries.filter((e) => e.needs_review || e.docs_pending)
    : enrichedEntries;

  // Distinct available FYs
  const fyRows = await prisma.$queryRawUnsafe(`
    SELECT DISTINCT fin_year FROM bank_txn
    WHERE company_id = $1 AND is_deleted = false AND COALESCE(fin_year, '') <> ''
    ORDER BY fin_year DESC;
  `, companyId);

  const monthParams = [companyId];
  let monthFyClause = '';
  if (finYear && finYear !== 'ALL') {
    monthFyClause = ' AND fin_year = $2';
    monthParams.push(finYear);
  }
  const monthRows = await prisma.$queryRawUnsafe(`
    SELECT DISTINCT txn_month FROM bank_txn
    WHERE company_id = $1 AND is_deleted = false AND COALESCE(txn_month, '') <> ''${monthFyClause};
  `, ...monthParams);
  const availableMonths = monthRows
    .map((x) => x.txn_month)
    .sort((a, b) => fyMonthRank(MONTH_NAMES.indexOf(a)) - fyMonthRank(MONTH_NAMES.indexOf(b)));

  const itcRegisterList = Array.from(itcRegisterMap.values());
  let cgstTotalPaise = 0;
  let sgstTotalPaise = 0;
  let igstTotalPaise = 0;
  let itcCompleteTaxPaise = 0;
  let itcPendingTaxPaise = 0;
  for (const inv of itcRegisterList) {
    const cP = parseAmountToPaise(inv.cgst).paise;
    const sP = parseAmountToPaise(inv.sgst).paise;
    const iP = parseAmountToPaise(inv.igst).paise;
    const tP = parseAmountToPaise(inv.total_tax).paise;
    cgstTotalPaise += cP;
    sgstTotalPaise += sP;
    igstTotalPaise += iP;
    if (inv.docs_complete) itcCompleteTaxPaise += tP;
    else itcPendingTaxPaise += tP;
  }

  return {
    kpis: {
      entries: enrichedEntries.length,
      needsReview: needsReviewCount,
      docsPending: docsPendingCount,
      itcDocsComplete: paiseToNumber(itcCompletePaise),
      itcDocsPending: paiseToNumber(itcPendingPaise),
      salesReceipts: paiseToNumber(salesReceiptsPaise)
    },
    taxBreakup: {
      cgst: paiseToNumber(cgstTotalPaise),
      sgst: paiseToNumber(sgstTotalPaise),
      igst: paiseToNumber(igstTotalPaise),
      totalTax: paiseToNumber(cgstTotalPaise + sgstTotalPaise + igstTotalPaise),
      itcCompleteTax: paiseToNumber(itcCompleteTaxPaise),
      itcPendingTax: paiseToNumber(itcPendingTaxPaise)
    },
    monthlySummary,
    entries: filteredEntries,
    allEntries: enrichedEntries,
    itcRegister: itcRegisterList,
    availableFinYears: fyRows.map((x) => x.fin_year),
    availableMonths
  };
}

/**
 * GET /gst-review
 */
async function getGstReview(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { finYear = 'ALL', month = 'ALL', accountId = 'ALL', pendingOnly = 'false' } = req.query;
    const data = await computeGstWorkingPaper(companyId, {
      finYear,
      month,
      accountId,
      pendingOnly: String(pendingOnly) === 'true'
    });
    return res.json({ success: true, data });
  } catch (err) {
    console.error('[bankStatement.getGstReview]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load GST review data.' });
  }
}

/**
 * PUT /gst-review/:txnId (Step 6: Save GST treatment, invoice details, allocations & audit log atomically)
 */
async function updateGstReview(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { txnId } = req.params;
    const {
      treatment = 'Unreviewed',
      invoiceNo = '',
      invoiceDate = '',
      gstin = '',
      hsnSac = '',
      taxableAmount = 0,
      cgstAmount = 0,
      sgstAmount = 0,
      igstAmount = 0,
      foundInGstr2b = 'Not Checked',
      imsStatus = 'Pending',
      notes = '',
      allocations = []
    } = req.body || {};

    if (!VALID_TREATMENTS.includes(treatment)) {
      return res.status(400).json({ success: false, error: `Invalid GST treatment "${treatment}".` });
    }

    // GSTIN format & check digit validation
    const gstCheck = validateGstin(gstin);
    if (!gstCheck.valid) {
      return res.status(400).json({ success: false, error: gstCheck.error });
    }

    let parsedInvDate = null;
    if (invoiceDate && String(invoiceDate).trim()) {
      const dRes = parseStatementDate(invoiceDate);
      if (!dRes.ok) {
        return res.status(400).json({ success: false, error: `Invoice date: ${dRes.error}` });
      }
      parsedInvDate = dRes.iso;
    }

    const taxRes = parseAmountToPaise(taxableAmount, { allowBlank: true, allowZero: true, allowNegative: false });
    const cgstRes = parseAmountToPaise(cgstAmount, { allowBlank: true, allowZero: true, allowNegative: false });
    const sgstRes = parseAmountToPaise(sgstAmount, { allowBlank: true, allowZero: true, allowNegative: false });
    const igstRes = parseAmountToPaise(igstAmount, { allowBlank: true, allowZero: true, allowNegative: false });

    if (!taxRes.ok || !cgstRes.ok || !sgstRes.ok || !igstRes.ok) {
      return res.status(400).json({ success: false, error: 'GST tax and taxable amounts must be non-negative valid numbers.' });
    }

    if (igstRes.paise > 0 && (cgstRes.paise > 0 || sgstRes.paise > 0)) {
      return res.status(400).json({ success: false, error: 'Use either IGST OR CGST + SGST, not both.' });
    }

    if (cgstRes.paise !== sgstRes.paise) {
      return res.status(400).json({ success: false, error: 'CGST must equal SGST.' });
    }

    const totalTaxPaise = cgstRes.paise + sgstRes.paise + igstRes.paise;
    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const saved = await prisma.$transaction(async (tx) => {
      const txnRows = await tx.$queryRawUnsafe(`
        SELECT id::text as id, debit::text as debit, credit::text as credit
        FROM bank_txn
        WHERE id = $1::uuid AND company_id = $2 AND is_deleted = false
        FOR UPDATE;
      `, txnId, companyId);

      if (!txnRows || txnRows.length === 0) {
        const err = new Error('Transaction not found.');
        err.statusCode = 404;
        throw err;
      }

      const prevGstRows = await tx.$queryRawUnsafe(`
        SELECT * FROM bank_txn_gst WHERE txn_id = $1::uuid AND company_id = $2 LIMIT 1;
      `, txnId, companyId);

      const isReviewed = treatment !== 'Unreviewed';

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_txn_gst (
          company_id, txn_id, treatment, invoice_no, invoice_date, gstin, hsn_sac,
          taxable_amount, cgst_amount, sgst_amount, igst_amount, total_tax,
          found_in_gstr2b, ims_status, is_reviewed, needs_recheck, notes,
          reviewed_by, reviewed_by_name, reviewed_at, updated_at
        ) VALUES (
          $1, $2::uuid, $3, $4, $5::date, $6, $7,
          $8::decimal, $9::decimal, $10::decimal, $11::decimal, $12::decimal,
          $13, $14, $15, false, $16,
          $17, $18, now(), now()
        )
        ON CONFLICT (txn_id) DO UPDATE SET
          treatment = EXCLUDED.treatment,
          invoice_no = EXCLUDED.invoice_no,
          invoice_date = EXCLUDED.invoice_date,
          gstin = EXCLUDED.gstin,
          hsn_sac = EXCLUDED.hsn_sac,
          taxable_amount = EXCLUDED.taxable_amount,
          cgst_amount = EXCLUDED.cgst_amount,
          sgst_amount = EXCLUDED.sgst_amount,
          igst_amount = EXCLUDED.igst_amount,
          total_tax = EXCLUDED.total_tax,
          found_in_gstr2b = EXCLUDED.found_in_gstr2b,
          ims_status = EXCLUDED.ims_status,
          is_reviewed = EXCLUDED.is_reviewed,
          needs_recheck = false,
          notes = EXCLUDED.notes,
          reviewed_by = EXCLUDED.reviewed_by,
          reviewed_by_name = EXCLUDED.reviewed_by_name,
          reviewed_at = now(),
          updated_at = now();
      `,
      companyId,
      txnId,
      treatment,
      String(invoiceNo).trim(),
      parsedInvDate,
      gstCheck.cleaned,
      String(hsnSac).trim(),
      taxRes.decimalStr,
      cgstRes.decimalStr,
      sgstRes.decimalStr,
      igstRes.decimalStr,
      paiseToDecimalString(totalTaxPaise),
      String(foundInGstr2b || 'Not Checked'),
      String(imsStatus || 'Pending'),
      isReviewed,
      String(notes).trim(),
      userId,
      userName
      );

      // Replace active invoice allocations in link table
      await tx.$executeRawUnsafe(`
        UPDATE bank_txn_invoice_allocations SET is_deleted = true, updated_at = now()
        WHERE txn_id = $1::uuid AND company_id = $2 AND is_deleted = false;
      `, txnId, companyId);

      if (Array.isArray(allocations)) {
        for (const al of allocations) {
          if (!al.invoiceNo && !al.invoice_no) continue;
          const invDateRes = (al.invoiceDate || al.invoice_date)
            ? parseStatementDate(al.invoiceDate || al.invoice_date)
            : { ok: true, iso: null };

          const alAmt = parseAmountToPaise(al.allocatedAmount ?? al.allocated_amount ?? 0, { allowBlank: true, allowZero: true, allowNegative: false });
          const invTaxable = parseAmountToPaise(al.invoiceTaxable ?? al.invoice_taxable ?? 0);
          const invCgst = parseAmountToPaise(al.invoiceCgst ?? al.invoice_cgst ?? 0);
          const invSgst = parseAmountToPaise(al.invoiceSgst ?? al.invoice_sgst ?? 0);
          const invIgst = parseAmountToPaise(al.invoiceIgst ?? al.invoice_igst ?? 0);
          const invTotal = parseAmountToPaise(al.invoiceTotal ?? al.invoice_total ?? 0);

          await tx.$executeRawUnsafe(`
            INSERT INTO bank_txn_invoice_allocations (
              company_id, txn_id, invoice_source, invoice_id, invoice_no, invoice_date,
              party_name, party_gstin, invoice_taxable, invoice_cgst, invoice_sgst, invoice_igst,
              invoice_total, allocated_amount, needs_recheck, created_by
            ) VALUES (
              $1, $2::uuid, $3, $4, $5, $6::date,
              $7, $8, $9::decimal, $10::decimal, $11::decimal, $12::decimal,
              $13::decimal, $14::decimal, false, $15
            );
          `,
          companyId,
          txnId,
          String(al.invoiceSource || al.invoice_source || 'MANUAL'),
          al.invoiceId || al.invoice_id || null,
          String(al.invoiceNo || al.invoice_no).trim(),
          invDateRes.ok ? invDateRes.iso : null,
          String(al.partyName || al.party_name || '').trim(),
          String(al.partyGstin || al.party_gstin || gstCheck.cleaned).trim().toUpperCase(),
          invTaxable.decimalStr,
          invCgst.decimalStr,
          invSgst.decimalStr,
          invIgst.decimalStr,
          invTotal.decimalStr,
          alAmt.decimalStr,
          userId
          );
        }
      }

      const afterData = {
        treatment,
        invoiceNo,
        invoiceDate: parsedInvDate,
        gstin: gstCheck.cleaned,
        hsnSac,
        taxableAmount: taxRes.decimalStr,
        cgstAmount: cgstRes.decimalStr,
        sgstAmount: sgstRes.decimalStr,
        igstAmount: igstRes.decimalStr,
        foundInGstr2b,
        imsStatus,
        allocationsCount: Array.isArray(allocations) ? allocations.length : 0
      };

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, txn_id, before_data, after_data, changed_by, changed_by_name
        ) VALUES ($1, 'GST_REVIEW', 'bank_txn_gst', $2, $2::uuid, $3::jsonb, $4::jsonb, $5, $6);
      `, companyId, txnId, JSON.stringify(prevGstRows?.[0] || {}), JSON.stringify(afterData), userId, userName);

      return afterData;
    });

    return res.json({ success: true, data: saved });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Failed to save GST review.' });
  }
}

/**
 * Query unified ERP Invoices (Sales, Purchases, Asset PO & AP Invoices, Expenses, Credit/Debit Notes, GSTR-2B)
 * Supports searching by Supplier/Customer Name, Phone Number, GSTIN, PO/SO/Asset/Expense Running Nos, HSN/SAC, and Amount.
 */
async function fetchUnifiedErpInvoices(companyId, { search = '', source = 'ALL', from = null, to = null, withMeta = false } = {}) {
  const searchTrim = String(search || '').trim();
  const hasSearch = searchTrim.length > 0;
  const sourceFilter = String(source || 'ALL').trim().toUpperCase();

  const rows = await prisma.$queryRawUnsafe(`
    WITH erp_inv AS (
      -- Sales Tax Invoices & POS Bills ONLY (excludes Quotations, Sales Orders, Sample Orders, Cancelled/Deleted)
      SELECT
        'SALES_INVOICE'::text as invoice_source,
        co.id as invoice_id,
        COALESCE(co.doc_no, co.reference_no) as invoice_no,
        CONCAT_WS(' | ', NULLIF(co.reference_no, ''), NULLIF(co.doc_no, ''), NULLIF(co.customer_ref_no, ''), NULLIF(co.eway_bill_no, '')) as running_ref,
        co.created_at::date as invoice_date,
        COALESCE(c.name, co.customer_name, 'Customer') as party_name,
        COALESCE(NULLIF(c.phone, ''), NULLIF(co.customer_phone, ''), NULLIF(p.phone, ''), '') as party_phone,
        COALESCE(NULLIF(c.gstin, ''), NULLIF(p.gstin, ''), '') as party_gstin,
        ''::text as hsn_sac,
        'Sales / Output'::text as nature,
        ROUND(COALESCE(co.total_subtotal, 0), 2) as taxable_amount,
        ROUND(COALESCE(co.cgst, 0), 2) as cgst_amount,
        ROUND(COALESCE(co.sgst, 0), 2) as sgst_amount,
        ROUND(COALESCE(co.igst, 0), 2) as igst_amount,
        ROUND(COALESCE(co.grand_total, 0), 2) as invoice_total,
        ROUND(COALESCE(co.amount_paid, 0), 2) as paid_amount,
        COALESCE(co.payment_status, 'UNPAID') as payment_status,
        COALESCE(co.attachment_url, '')::text as raw_attachment,
        COALESCE(co.internal_note, '')::text as attachment_note,
        CONCAT_WS(' ',
          co.doc_no, co.reference_no, co.customer_ref_no, co.eway_bill_no, co.lr_no, co.vehicle_no,
          c.name, co.customer_name, c."contactPerson", c.phone, co.customer_phone, p.phone, c.gstin, p.gstin, co.internal_note
        ) as search_blob
      FROM customer_orders co
      LEFT JOIN "Customer" c ON c.id = co.customer_id
      LEFT JOIN parties p ON p.id = co.customer_id
      WHERE co.deleted_at IS NULL
        AND co.type IN ('Invoice', 'Tax Invoice', 'POS')
        AND COALESCE(co.is_sample, false) = false
        AND COALESCE(co.order_mode, '') <> 'SAMPLE'
        AND UPPER(COALESCE(co.status, '')) NOT IN ('CANCELLED', 'VOID', 'DELETED')

      UNION ALL

      -- Raw Material Purchase Orders / Supplier Invoices (search by referenceNo, supplier_invoice_no, phone, payment_ref, item name)
      SELECT
        'PURCHASE_ORDER'::text as invoice_source,
        po.id as invoice_id,
        COALESCE(NULLIF(po.supplier_invoice_no, ''), po."referenceNo") as invoice_no,
        CONCAT_WS(' | ', NULLIF(po."referenceNo", ''), NULLIF(po.supplier_invoice_no, ''), NULLIF(po.payment_ref, ''), NULLIF(po.eway_bill_no, '')) as running_ref,
        COALESCE(po.supplier_invoice_date::date, po."createdAt"::date) as invoice_date,
        COALESCE(s.name, p.name, 'Supplier') as party_name,
        COALESCE(NULLIF(s.phone, ''), NULLIF(p.phone, ''), '') as party_phone,
        COALESCE(NULLIF(s.gstin, ''), NULLIF(p.gstin, ''), '') as party_gstin,
        ''::text as hsn_sac,
        'Purchase / Input'::text as nature,
        ROUND(COALESCE(po.subtotal, 0), 2) as taxable_amount,
        ROUND(COALESCE(po.cgst, 0), 2) as cgst_amount,
        ROUND(COALESCE(po.sgst, 0), 2) as sgst_amount,
        ROUND(COALESCE(po.igst, 0), 2) as igst_amount,
        ROUND(COALESCE(po.grand_total, 0), 2) as invoice_total,
        ROUND(COALESCE(po.paid_amount, 0), 2) as paid_amount,
        COALESCE(po."paymentStatus", 'UNPAID') as payment_status,
        COALESCE(po.supplier_invoice_file, '')::text as raw_attachment,
        ''::text as attachment_note,
        CONCAT_WS(' ',
          po."referenceNo", po.supplier_invoice_no, po.name, po.payment_ref, po.eway_bill_no, po.mfg_batch_no, po.notes,
          s.name, p.name, s."contactPerson", s.phone, p.phone, s.gstin, p.gstin, po."supplierId"
        ) as search_blob
      FROM "RawMaterialPO" po
      LEFT JOIN "Supplier" s ON s.id = po."supplierId"
      LEFT JOIN parties p ON p.id = po."supplierId"
      WHERE po."deletedAt" IS NULL

      UNION ALL

      -- Asset Purchase Orders (search by po_no, pq_no, pr_no, vendor_code, vendor_name, phone)
      SELECT
        'ASSET_PO'::text as invoice_source,
        ap.id::text as invoice_id,
        ap.po_no as invoice_no,
        CONCAT_WS(' | ', NULLIF(ap.po_no, ''), NULLIF(ap.pq_no, ''), NULLIF(ap.pr_no, ''), NULLIF(ap.vendor_code, ''), NULLIF(ap.supplier_quote_ref, '')) as running_ref,
        ap.po_date::date as invoice_date,
        COALESCE(ap.vendor_name, 'Asset Vendor') as party_name,
        COALESCE(NULLIF(s.phone, ''), NULLIF(p.phone, ''), '') as party_phone,
        COALESCE(ap.vendor_gstin, '') as party_gstin,
        ''::text as hsn_sac,
        'Asset PO / Input'::text as nature,
        ROUND(COALESCE(ap.subtotal, 0), 2) as taxable_amount,
        ROUND(COALESCE(ap.cgst, 0), 2) as cgst_amount,
        ROUND(COALESCE(ap.sgst, 0), 2) as sgst_amount,
        ROUND(COALESCE(ap.igst, 0), 2) as igst_amount,
        ROUND(COALESCE(ap.grand_total, 0), 2) as invoice_total,
        0::decimal as paid_amount,
        COALESCE(ap.status, 'UNPAID') as payment_status,
        ''::text as raw_attachment,
        ''::text as attachment_note,
        CONCAT_WS(' ',
          ap.po_no, ap.pq_no, ap.pr_no, ap.vendor_code, ap.vendor_name, ap.vendor_gstin, ap.supplier_quote_ref,
          ap.po_type, ap.purchase_type, ap.gl_account, ap.cost_center, ap.project_code, s.phone, p.phone
        ) as search_blob
      FROM asset_pos ap
      LEFT JOIN LATERAL (
        SELECT phone FROM "Supplier" sp WHERE LOWER(TRIM(sp.name)) = LOWER(TRIM(ap.vendor_name)) LIMIT 1
      ) s ON true
      LEFT JOIN LATERAL (
        SELECT phone FROM parties pt WHERE LOWER(TRIM(pt.name)) = LOWER(TRIM(ap.vendor_name)) LIMIT 1
      ) p ON true

      UNION ALL

      -- Asset A/P Invoices
      SELECT
        'ASSET_AP_INVOICE'::text as invoice_source,
        ai.id as invoice_id,
        COALESCE(NULLIF(ai.vendor_invoice_no, ''), ai.invoice_no) as invoice_no,
        CONCAT_WS(' | ', NULLIF(ai.invoice_no, ''), NULLIF(ai.vendor_invoice_no, '')) as running_ref,
        ai.vendor_invoice_date::date as invoice_date,
        ai.vendor_name as party_name,
        COALESCE(NULLIF(p.phone, ''), '') as party_phone,
        COALESCE(ai.vendor_gstin, '') as party_gstin,
        ''::text as hsn_sac,
        'Asset Invoice / Input'::text as nature,
        ROUND(COALESCE(ai.taxable_amount, 0), 2) as taxable_amount,
        ROUND(COALESCE(ai.total_cgst, 0), 2) as cgst_amount,
        ROUND(COALESCE(ai.total_sgst, 0), 2) as sgst_amount,
        ROUND(COALESCE(ai.total_igst, 0), 2) as igst_amount,
        ROUND(COALESCE(ai.invoice_total, 0), 2) as invoice_total,
        CASE WHEN UPPER(COALESCE(ai.status, '')) = 'PAID' THEN ROUND(COALESCE(ai.invoice_total, 0), 2) ELSE 0 END as paid_amount,
        COALESCE(ai.status, 'UNPAID') as payment_status,
        ''::text as raw_attachment,
        ''::text as attachment_note,
        CONCAT_WS(' ', ai.invoice_no, ai.vendor_invoice_no, ai.vendor_name, ai.vendor_gstin, p.phone) as search_blob
      FROM asset_ap_invoices ai
      LEFT JOIN LATERAL (
        SELECT phone FROM parties pt WHERE LOWER(TRIM(pt.name)) = LOWER(TRIM(ai.vendor_name)) LIMIT 1
      ) p ON true

      UNION ALL

      -- Operating / Supplier Expenses with GST (search by expenseNumber, invoiceNo, title, category, supplierName, phone, HSN/SAC, paymentRef)
      SELECT
        'EXPENSE'::text as invoice_source,
        e.id as invoice_id,
        COALESCE(NULLIF(TRIM(e."invoiceNo"), ''), NULLIF(TRIM(e."expenseNumber"), ''), 'EXP-' || UPPER(LEFT(e.id, 8))) as invoice_no,
        CONCAT_WS(' | ', NULLIF(TRIM(e."expenseNumber"), ''), NULLIF(TRIM(e."invoiceNo"), ''), NULLIF(TRIM(e."paymentRef"), '')) as running_ref,
        COALESCE(e."invoiceDate"::date, e.date::date) as invoice_date,
        COALESCE(NULLIF(e."supplierName", ''), NULLIF(e.title, ''), e.category) as party_name,
        COALESCE(NULLIF(s.phone, ''), NULLIF(p.phone, ''), '') as party_phone,
        COALESCE(e."supplierGstin", '') as party_gstin,
        COALESCE(e."hsnSacCode", '') as hsn_sac,
        'Expense / Input'::text as nature,
        ROUND(COALESCE(e."taxableAmount", e.amount, 0), 2) as taxable_amount,
        ROUND(COALESCE(e."cgstAmount", 0), 2) as cgst_amount,
        ROUND(COALESCE(e."sgstAmount", 0), 2) as sgst_amount,
        ROUND(COALESCE(e."igstAmount", 0), 2) as igst_amount,
        ROUND(COALESCE(e."totalAmount", e.amount, 0), 2) as invoice_total,
        ROUND(COALESCE(e."paidAmount", CASE WHEN UPPER(COALESCE(e."paymentStatus", 'PAID')) = 'PAID' THEN COALESCE(e."totalAmount", e.amount, 0) ELSE 0 END), 2) as paid_amount,
        COALESCE(e."paymentStatus", 'PAID') as payment_status,
        COALESCE(e.attachments, '')::text as raw_attachment,
        ''::text as attachment_note,
        CONCAT_WS(' ',
          e."expenseNumber", e."invoiceNo", e."supplierName", e.title, e.category, e."supplierGstin",
          e."hsnSacCode", e."paymentRef", e.notes, s.phone, p.phone
        ) as search_blob
      FROM "Expense" e
      LEFT JOIN "Supplier" s ON s.id = e."supplierId"
      LEFT JOIN parties p ON p.id = e."supplierId"

      UNION ALL

      -- Sales Returns (Credit Notes)
      SELECT
        'SALES_RETURN'::text as invoice_source,
        sr.id as invoice_id,
        sr.return_no as invoice_no,
        CONCAT_WS(' | ', NULLIF(sr.return_no, ''), NULLIF(co.doc_no, ''), NULLIF(co.reference_no, '')) as running_ref,
        sr.created_at::date as invoice_date,
        COALESCE(co.customer_name, 'Customer Return') as party_name,
        COALESCE(co.customer_phone, '') as party_phone,
        ''::text as party_gstin,
        ''::text as hsn_sac,
        'Credit Note'::text as nature,
        ROUND(COALESCE(sr.refund_amount, 0), 2) as taxable_amount,
        0::decimal as cgst_amount,
        0::decimal as sgst_amount,
        0::decimal as igst_amount,
        ROUND(COALESCE(sr.refund_amount, 0), 2) as invoice_total,
        0::decimal as paid_amount,
        sr.status as payment_status,
        ''::text as raw_attachment,
        ''::text as attachment_note,
        CONCAT_WS(' ', sr.return_no, co.customer_name, co.customer_phone, co.doc_no, co.reference_no) as search_blob
      FROM sales_returns sr
      LEFT JOIN customer_orders co ON co.id = sr.invoice_id

      UNION ALL

      -- Purchase Returns (Debit Notes)
      SELECT
        'PURCHASE_RETURN'::text as invoice_source,
        pr.id as invoice_id,
        COALESCE(NULLIF(pr."debitNoteNumber", ''), pr."referenceNo") as invoice_no,
        CONCAT_WS(' | ', NULLIF(pr."referenceNo", ''), NULLIF(pr."debitNoteNumber", ''), NULLIF(po."referenceNo", '')) as running_ref,
        pr."returnDate"::date as invoice_date,
        COALESCE(s.name, 'Supplier Return') as party_name,
        COALESCE(s.phone, '') as party_phone,
        COALESCE(s.gstin, '') as party_gstin,
        ''::text as hsn_sac,
        'Debit Note'::text as nature,
        0::decimal as taxable_amount,
        0::decimal as cgst_amount,
        0::decimal as sgst_amount,
        0::decimal as igst_amount,
        0::decimal as invoice_total,
        0::decimal as paid_amount,
        pr.status as payment_status,
        ''::text as raw_attachment,
        ''::text as attachment_note,
        CONCAT_WS(' ', pr."debitNoteNumber", pr."referenceNo", po."referenceNo", s.name, s.phone, s.gstin) as search_blob
      FROM "PurchaseReturn" pr
      LEFT JOIN "RawMaterialPO" po ON po.id = pr."poId"
      LEFT JOIN "Supplier" s ON s.id = po."supplierId"

      UNION ALL

      -- Imported GSTR-2B Entries
      SELECT
        'GSTR2B'::text as invoice_source,
        g2.id::text as invoice_id,
        g2.invoice_no,
        g2.invoice_no as running_ref,
        g2.invoice_date,
        COALESCE(NULLIF(TRIM(g2.supplier_name), ''), g2.supplier_gstin) as party_name,
        ''::text as party_phone,
        g2.supplier_gstin as party_gstin,
        ''::text as hsn_sac,
        'GSTR-2B Portal'::text as nature,
        g2.taxable_amount,
        g2.cgst_amount,
        g2.sgst_amount,
        g2.igst_amount,
        g2.invoice_value as invoice_total,
        0::decimal as paid_amount,
        g2.itc_availability as payment_status,
        ''::text as raw_attachment,
        ''::text as attachment_note,
        CONCAT_WS(' ', g2.invoice_no, g2.supplier_name, g2.supplier_gstin, g2.return_period) as search_blob
      FROM bank_gstr2b_entries g2
      WHERE g2.company_id = $1
    )
    SELECT
      invoice_source,
      invoice_id,
      invoice_no,
      running_ref,
      invoice_date::text as invoice_date,
      party_name,
      party_phone,
      party_gstin,
      hsn_sac,
      nature,
      taxable_amount,
      cgst_amount,
      sgst_amount,
      igst_amount,
      invoice_total,
      paid_amount,
      payment_status,
      raw_attachment,
      attachment_note,
      search_blob,
      EXISTS (
        SELECT 1 FROM bank_gstr2b_entries gb
        WHERE gb.company_id = $1
          AND UPPER(TRIM(gb.invoice_no)) = UPPER(TRIM(erp_inv.invoice_no))
          AND (TRIM(COALESCE(erp_inv.party_gstin, '')) = '' OR UPPER(TRIM(gb.supplier_gstin)) = UPPER(TRIM(erp_inv.party_gstin)))
      ) as in_gstr2b
    FROM erp_inv
    WHERE ($2::date IS NULL OR invoice_date >= $2::date)
      AND ($3::date IS NULL OR invoice_date <= $3::date)
    ORDER BY invoice_date DESC NULLS LAST, invoice_no ASC
    LIMIT 1000;
  `, companyId, from || null, to || null);

  const normalized = rows.map((r) => {
    const invTotal = Number(r.invoice_total || 0);
    const paidAmt = Number(r.paid_amount || 0);
    const dueAmt = Math.max(0, Number((invTotal - paidAmt).toFixed(2)));
    const normalizedStatus = normalizeErpPaymentStatus({
      rawStatus: r.payment_status,
      paidAmount: paidAmt,
      totalAmount: invTotal,
      source: r.invoice_source
    });
    const invoiceFiles = parseErpInvoiceAttachments({
      rawAttachment: r.raw_attachment,
      extraNote: r.attachment_note,
      fallbackName: r.invoice_no || 'Invoice'
    });

    return {
      invoice_source: r.invoice_source,
      invoice_id: r.invoice_id,
      invoice_no: r.invoice_no,
      running_ref: r.running_ref,
      invoice_date: r.invoice_date ? String(r.invoice_date).slice(0, 10) : '',
      party_name: r.party_name,
      party_phone: r.party_phone,
      party_gstin: r.party_gstin,
      hsn_sac: r.hsn_sac,
      nature: r.nature,
      taxable_amount: Number(r.taxable_amount || 0),
      cgst_amount: Number(r.cgst_amount || 0),
      sgst_amount: Number(r.sgst_amount || 0),
      igst_amount: Number(r.igst_amount || 0),
      invoice_total: invTotal,
      paid_amount: paidAmt,
      due_amount: dueAmt,
      payment_status: normalizedStatus,
      invoice_files: invoiceFiles,
      has_invoice_file: invoiceFiles.length > 0,
      in_gstr2b: Boolean(r.in_gstr2b),
      _searchBlob: r.search_blob || ''
    };
  });

  // Typo-tolerant, space-in/out & case-insensitive filtering across ALL records
  const searchMatched = hasSearch
    ? filterAndRankFuzzy(normalized, searchTrim, (r) => [
        r.invoice_no,
        r.running_ref,
        r.party_name,
        r.party_phone,
        r.party_gstin,
        r.hsn_sac,
        r.nature,
        r.invoice_total,
        r._searchBlob
      ])
    : normalized;

  const sourceCounts = {
    ALL: searchMatched.length,
    PURCHASE_ORDER: 0,
    EXPENSE: 0,
    SALES_INVOICE: 0,
    ASSET: 0,
    GSTR2B: 0
  };
  for (const r of searchMatched) {
    if (r.invoice_source === 'PURCHASE_ORDER') sourceCounts.PURCHASE_ORDER += 1;
    else if (r.invoice_source === 'EXPENSE') sourceCounts.EXPENSE += 1;
    else if (r.invoice_source === 'SALES_INVOICE' || r.invoice_source === 'SALES_ORDER') sourceCounts.SALES_INVOICE += 1;
    else if (r.invoice_source === 'ASSET_PO' || r.invoice_source === 'ASSET_AP_INVOICE') sourceCounts.ASSET += 1;
    else if (r.invoice_source === 'GSTR2B') sourceCounts.GSTR2B += 1;
  }

  const finalRows = searchMatched
    .filter((r) => {
      if (sourceFilter === 'ALL') return true;
      if (sourceFilter === 'ASSET') return r.invoice_source === 'ASSET_PO' || r.invoice_source === 'ASSET_AP_INVOICE';
      if (sourceFilter === 'SALES_ORDER' || sourceFilter === 'SALES_INVOICE') {
        return r.invoice_source === 'SALES_INVOICE' || r.invoice_source === 'SALES_ORDER';
      }
      return r.invoice_source === sourceFilter;
    })
    .map(({ _searchBlob, ...clean }) => clean);

  if (withMeta) {
    return {
      rows: finalRows,
      totalRecords: normalized.length,
      totalMatched: searchMatched.length,
      sourceCounts
    };
  }
  return finalRows;
}

/**
 * GET /erp-invoices
 */
async function searchErpInvoices(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { search = '', source = 'ALL', from = null, to = null } = req.query;
    const result = await fetchUnifiedErpInvoices(companyId, { search, source, from, to, withMeta: true });
    return res.json({
      success: true,
      data: result.rows,
      totalRecords: result.totalRecords,
      totalMatched: result.totalMatched,
      sourceCounts: result.sourceCounts
    });
  } catch (err) {
    console.error('[bankStatement.searchErpInvoices]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to search ERP invoices.' });
  }
}

const VALID_ITC_AVAILABILITY = ['Yes', 'No'];
const VALID_IMS_STATUS = ['Pending', 'Accepted', 'Rejected', 'Not Applicable'];
const GSTIN_FORMAT_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/**
 * Validates and normalizes one GSTR-2B entry payload for both single Add/Edit and Excel/CSV/JSON import.
 */
function normalizeGstr2bPayload(raw = {}) {
  const supplierGstin = String(raw.supplierGstin ?? raw.supplier_gstin ?? '').trim().toUpperCase();
  const invoiceNo = String(raw.invoiceNo ?? raw.invoice_no ?? '').trim();
  const rawName = String(raw.supplierName ?? raw.supplier_name ?? '').trim();
  // Guard against mistakenly passing the GSTIN itself into supplier_name
  const supplierName = rawName && rawName.toUpperCase() !== supplierGstin ? rawName : '';

  if (!supplierGstin) {
    return { error: 'Supplier GSTIN is required.' };
  }
  if (!GSTIN_FORMAT_REGEX.test(supplierGstin)) {
    return { error: `Invalid Supplier GSTIN "${supplierGstin}": expected 15 alphanumeric characters (e.g. 33AABCU9603R1ZM).` };
  }
  if (!invoiceNo) {
    return { error: 'Invoice No is required.' };
  }

  let invoiceDateIso = null;
  let derivedFy = '';
  let derivedMonth = '';
  const rawDate = raw.invoiceDate ?? raw.invoice_date;
  if (rawDate !== null && rawDate !== undefined && String(rawDate).trim() !== '') {
    const dtRes = parseStatementDate(rawDate);
    if (!dtRes.ok) {
      return { error: `Invalid Invoice Date "${rawDate}": ${dtRes.error}` };
    }
    invoiceDateIso = dtRes.iso;
    const fyInfo = getMonthAndFY(invoiceDateIso);
    derivedFy = fyInfo.finYear || '';
    derivedMonth = fyInfo.month || '';
  }

  const taxableP = parseAmountToPaise(raw.taxableAmount ?? raw.taxable_amount ?? 0);
  const cgstP = parseAmountToPaise(raw.cgstAmount ?? raw.cgst_amount ?? 0);
  const sgstP = parseAmountToPaise(raw.sgstAmount ?? raw.sgst_amount ?? 0);
  const igstP = parseAmountToPaise(raw.igstAmount ?? raw.igst_amount ?? 0);

  if (igstP.paise > 0 && (cgstP.paise > 0 || sgstP.paise > 0)) {
    return { error: 'Use either IGST OR CGST + SGST for a single GSTR-2B invoice, not both.' };
  }
  if (Math.abs(cgstP.paise - sgstP.paise) > 5) {
    return { error: 'CGST and SGST amounts must match within rounding tolerance.' };
  }

  const rawInvVal = raw.invoiceValue ?? raw.invoice_value;
  let valP = parseAmountToPaise(rawInvVal !== undefined && rawInvVal !== null && String(rawInvVal).trim() !== '' ? rawInvVal : 0);
  const computedTotalPaise = taxableP.paise + cgstP.paise + sgstP.paise + igstP.paise;
  if (valP.paise === 0 && computedTotalPaise > 0) {
    valP = { ok: true, paise: computedTotalPaise, decimalStr: paiseToDecimalString(computedTotalPaise) };
  }

  const rawItc = String(raw.itcAvailability ?? raw.itc_availability ?? 'Yes').trim().toUpperCase();
  const itcAvailability = (rawItc === 'N' || rawItc === 'NO' || rawItc === 'FALSE') ? 'No' : (
    VALID_ITC_AVAILABILITY.includes(String(raw.itcAvailability ?? raw.itc_availability ?? '').trim())
      ? String(raw.itcAvailability ?? raw.itc_availability).trim()
      : 'Yes'
  );

  const rawIms = String(raw.imsStatus ?? raw.ims_status ?? 'Pending').trim();
  const imsStatus = VALID_IMS_STATUS.find((s) => s.toLowerCase() === rawIms.toLowerCase()) || 'Pending';

  const finYear = String(raw.finYear ?? raw.fin_year ?? '').trim() || derivedFy;
  const returnPeriod = String(raw.returnPeriod ?? raw.return_period ?? '').trim() || derivedMonth;

  return {
    data: {
      finYear,
      returnPeriod,
      supplierGstin,
      supplierName,
      invoiceNo,
      invoiceDateIso,
      taxableAmount: taxableP.decimalStr,
      cgstAmount: cgstP.decimalStr,
      sgstAmount: sgstP.decimalStr,
      igstAmount: igstP.decimalStr,
      invoiceValue: valP.decimalStr,
      itcAvailability,
      imsStatus,
    }
  };
}

/**
 * Parses uploaded GST Portal JSON (.json) or tabular Excel/CSV (.xlsx/.xls/.csv) GSTR-2B exports.
 * Fixes multi-row portal headers and prevents matching "Supplier GSTIN" as supplier_name.
 */
function parseGstr2bUploadedFile(file) {
  const origName = String(file.originalname || '').toLowerCase();
  const rawText = file.buffer ? file.buffer.toString('utf8').trim() : '';

  // 1. Official GST Portal JSON format or JSON array
  if (origName.endsWith('.json') || rawText.startsWith('{') || rawText.startsWith('[')) {
    let parsedJson;
    try {
      parsedJson = JSON.parse(rawText);
    } catch (_) {
      throw new Error('Invalid JSON file for GSTR-2B import.');
    }

    const out = [];
    if (Array.isArray(parsedJson)) {
      for (const row of parsedJson) {
        const norm = normalizeGstr2bPayload(row);
        if (norm.data) out.push(norm.data);
      }
      return out;
    }

    const rtnPeriod = String(parsedJson?.data?.rtnprd || parsedJson?.rtnprd || '').trim();
    const docData = parsedJson?.data?.docdata || parsedJson?.docdata || {};
    const collectSupplierSections = (suppliers = [], invKey = 'inv', numField = 'inum', dtField = 'dt', valField = 'val') => {
      for (const sup of suppliers || []) {
        const ctin = String(sup.ctin || sup.gstin || '').trim().toUpperCase();
        const trdnm = String(sup.trdnm || sup.supplierName || '').trim();
        for (const doc of sup[invKey] || []) {
          const itemTax = (doc.items || []).reduce(
            (acc, it) => ({
              tx: acc.tx + Number(it.txval || 0),
              c: acc.c + Number(it.cgst || 0),
              s: acc.s + Number(it.sgst || 0),
              i: acc.i + Number(it.igst || 0),
            }),
            { tx: 0, c: 0, s: 0, i: 0 }
          );
          const candidate = {
            supplierGstin: ctin,
            supplierName: trdnm,
            invoiceNo: doc[numField] || doc.inum || doc.ntnum,
            invoiceDate: doc[dtField] || doc.dt,
            taxableAmount: doc.txval ?? itemTax.tx,
            cgstAmount: doc.cgst ?? itemTax.c,
            sgstAmount: doc.sgst ?? itemTax.s,
            igstAmount: doc.igst ?? itemTax.i,
            invoiceValue: doc[valField] ?? doc.val,
            itcAvailability: doc.itcavl || 'Yes',
            returnPeriod: doc.supprd || rtnPeriod,
          };
          const norm = normalizeGstr2bPayload(candidate);
          if (norm.data) out.push(norm.data);
        }
      }
    };

    collectSupplierSections(docData.b2b, 'inv', 'inum', 'dt', 'val');
    collectSupplierSections(docData.b2ba, 'inv', 'inum', 'dt', 'val');
    collectSupplierSections(docData.cdnr, 'nt', 'ntnum', 'dt', 'val');
    collectSupplierSections(docData.cdnra, 'nt', 'ntnum', 'dt', 'val');
    return out;
  }

  // 2. Excel (.xlsx/.xls) or CSV (.csv) — scan up to first 12 rows to locate the real header row
  const grid = parseFileBufferToGrid(file.buffer, file.originalname || 'gstr2b.xlsx');
  if (!Array.isArray(grid) || grid.length < 2) return [];

  const normCol = (cell) => String(cell || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  let headerRowIdx = -1;
  let idxGstin = -1;
  let idxInv = -1;

  for (let r = 0; r < Math.min(12, grid.length - 1); r++) {
    const cols = (grid[r] || []).map(normCol);
    const gIdx = cols.findIndex((h) => h.includes('gstin') || h.includes('gstno') || h === 'ctin');
    const iIdx = cols.findIndex((h) =>
      h.includes('invoiceno') || h === 'invno' || h.includes('invoicenumber')
      || h.includes('docno') || h.includes('documentno') || h.includes('documentnumber')
      || h.includes('noteno') || h.includes('notenumber')
    );
    if (gIdx >= 0 && iIdx >= 0) {
      headerRowIdx = r;
      idxGstin = gIdx;
      idxInv = iIdx;
      break;
    }
  }

  if (headerRowIdx < 0) return [];

  const header = grid[headerRowIdx].map(normCol);
  // IMPORTANT: Exclude GSTIN/PAN/Code/ID columns before matching supplier/trade/party name!
  const idxName = header.findIndex((h) =>
    !h.includes('gstin') && !h.includes('gstno') && !h.includes('pan') && !h.includes('code') && !h.includes('state')
    && (
      h.includes('suppliername') || h.includes('tradename') || h.includes('legalname')
      || h.includes('partyname') || h.includes('vendorname') || h.includes('supplier') || h.includes('trade') || h === 'name'
    )
  );
  const idxDate = header.findIndex((h) =>
    h.includes('invoicedate') || h.includes('invdate') || h.includes('docdate')
    || h.includes('documentdate') || h.includes('notedate') || h.includes('date')
  );
  const idxTaxable = header.findIndex((h) => h.includes('taxable'));
  const idxCgst = header.findIndex((h) => h.includes('cgst') || h.includes('centraltax'));
  const idxSgst = header.findIndex((h) => h.includes('sgst') || h.includes('statetax') || h.includes('uttax'));
  const idxIgst = header.findIndex((h) => h.includes('igst') || h.includes('integratedtax'));
  const idxVal = header.findIndex((h) =>
    h.includes('invoicevalue') || h.includes('invoicetotal') || h.includes('notevalue')
    || h.includes('totalvalue') || h === 'value' || h === 'val' || h === 'total'
  );
  const idxPeriod = header.findIndex((h) => h.includes('returnperiod') || h.includes('rtnprd') || h === 'period');
  const idxItc = header.findIndex((h) => h.includes('itcavail') || h.includes('itcavl') || h.includes('itc'));
  const idxIms = header.findIndex((h) => h.includes('imsstatus') || h.includes('ims'));

  const out = [];
  for (let i = headerRowIdx + 1; i < grid.length; i++) {
    const row = grid[i] || [];
    const gstinRaw = String(row[idxGstin] || '').trim().toUpperCase();
    const invRaw = String(row[idxInv] || '').trim();
    if (!gstinRaw || !invRaw || gstinRaw === 'TOTAL' || invRaw.toUpperCase() === 'TOTAL') continue;

    const norm = normalizeGstr2bPayload({
      supplierGstin: gstinRaw,
      supplierName: idxName >= 0 ? String(row[idxName] || '').trim() : '',
      invoiceNo: invRaw,
      invoiceDate: idxDate >= 0 ? row[idxDate] : null,
      taxableAmount: idxTaxable >= 0 ? row[idxTaxable] : 0,
      cgstAmount: idxCgst >= 0 ? row[idxCgst] : 0,
      sgstAmount: idxSgst >= 0 ? row[idxSgst] : 0,
      igstAmount: idxIgst >= 0 ? row[idxIgst] : 0,
      invoiceValue: idxVal >= 0 ? row[idxVal] : 0,
      returnPeriod: idxPeriod >= 0 ? String(row[idxPeriod] || '').trim() : '',
      itcAvailability: idxItc >= 0 ? String(row[idxItc] || 'Yes').trim() : 'Yes',
      imsStatus: idxIms >= 0 ? String(row[idxIms] || 'Pending').trim() : 'Pending',
    });
    if (norm.data) out.push(norm.data);
  }
  return out;
}

/**
 * GET /gstr2b
 * Lists imported and manual GSTR-2B records with live ERP & Bank cross-match status.
 */
async function listGstr2bEntries(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { finYear = 'ALL', search = '', matchStatus = 'ALL' } = req.query;

    const rows = await prisma.$queryRawUnsafe(`
      SELECT
        g.id::text as id,
        g.company_id,
        g.fin_year,
        g.return_period,
        g.supplier_gstin,
        g.supplier_name,
        g.invoice_no,
        g.invoice_date::text as invoice_date,
        g.taxable_amount::text as taxable_amount,
        g.cgst_amount::text as cgst_amount,
        g.sgst_amount::text as sgst_amount,
        g.igst_amount::text as igst_amount,
        g.invoice_value::text as invoice_value,
        g.itc_availability,
        g.ims_status,
        g.uploaded_by,
        g.uploaded_at::text as uploaded_at,
        EXISTS (
          SELECT 1 FROM "RawMaterialPO" po
          WHERE po."deletedAt" IS NULL
            AND (
              UPPER(TRIM(COALESCE(po.supplier_invoice_no, ''))) = UPPER(TRIM(g.invoice_no))
              OR UPPER(TRIM(po."referenceNo")) = UPPER(TRIM(g.invoice_no))
            )
        ) AS matched_rm_po,
        EXISTS (
          SELECT 1 FROM "Expense" e
          WHERE UPPER(TRIM(COALESCE(e."invoiceNo", ''))) = UPPER(TRIM(g.invoice_no))
             OR UPPER(TRIM(COALESCE(e."expenseNumber", ''))) = UPPER(TRIM(g.invoice_no))
        ) AS matched_expense,
        EXISTS (
          SELECT 1 FROM asset_ap_invoices ai
          WHERE UPPER(TRIM(COALESCE(ai.vendor_invoice_no, ''))) = UPPER(TRIM(g.invoice_no))
             OR UPPER(TRIM(ai.invoice_no)) = UPPER(TRIM(g.invoice_no))
        ) AS matched_asset_inv,
        EXISTS (
          SELECT 1 FROM bank_txn_gst btg
          WHERE btg.company_id = $1
            AND UPPER(TRIM(btg.invoice_no)) = UPPER(TRIM(g.invoice_no))
            AND (TRIM(btg.gstin) = '' OR UPPER(TRIM(btg.gstin)) = UPPER(TRIM(g.supplier_gstin)))
        ) OR EXISTS (
          SELECT 1 FROM bank_txn_invoice_allocations btia
          WHERE btia.company_id = $1 AND btia.is_deleted = false
            AND UPPER(TRIM(btia.invoice_no)) = UPPER(TRIM(g.invoice_no))
        ) AS matched_bank_review
      FROM bank_gstr2b_entries g
      WHERE g.company_id = $1
        AND ($2 = 'ALL' OR COALESCE(NULLIF(TRIM(g.fin_year), ''), '') = $2)
      ORDER BY g.invoice_date DESC NULLS LAST, g.uploaded_at DESC, g.invoice_no ASC;
    `, companyId, String(finYear || 'ALL'));

    const normalized = rows.map((r) => {
      const matchedInErp = Boolean(r.matched_rm_po || r.matched_expense || r.matched_asset_inv);
      const matchedInBank = Boolean(r.matched_bank_review);
      const matchBadge = matchedInErp && matchedInBank
        ? 'Matched (Bank + ERP)'
        : matchedInErp
          ? 'Matched in ERP'
          : matchedInBank
            ? 'Matched in Bank Review'
            : 'Missing in ERP Books';

      return {
        id: r.id,
        fin_year: r.fin_year || '',
        return_period: r.return_period || '',
        supplier_gstin: r.supplier_gstin,
        supplier_name: r.supplier_name || '',
        invoice_no: r.invoice_no,
        invoice_date: r.invoice_date ? String(r.invoice_date).slice(0, 10) : '',
        invoice_date_display: r.invoice_date ? formatDisplayDate(r.invoice_date) : '—',
        taxable_amount: Number(r.taxable_amount || 0),
        cgst_amount: Number(r.cgst_amount || 0),
        sgst_amount: Number(r.sgst_amount || 0),
        igst_amount: Number(r.igst_amount || 0),
        total_tax: Number((Number(r.cgst_amount || 0) + Number(r.sgst_amount || 0) + Number(r.igst_amount || 0)).toFixed(2)),
        invoice_value: Number(r.invoice_value || 0),
        itc_availability: r.itc_availability || 'Yes',
        ims_status: r.ims_status || 'Pending',
        matched_in_erp: matchedInErp,
        matched_in_bank: matchedInBank,
        match_status: matchBadge,
        uploaded_at: r.uploaded_at,
      };
    });

    const filteredByStatus = normalized.filter((r) => {
      if (matchStatus === 'MATCHED') return r.matched_in_erp || r.matched_in_bank;
      if (matchStatus === 'UNMATCHED') return !r.matched_in_erp && !r.matched_in_bank;
      return true;
    });

    const finalRows = search && String(search).trim()
      ? filterAndRankFuzzy(filteredByStatus, search, (r) => [
          r.supplier_gstin,
          r.supplier_name,
          r.invoice_no,
          r.return_period,
          r.fin_year,
          r.match_status,
          r.invoice_value,
        ])
      : filteredByStatus;

    const totals = normalized.reduce(
      (acc, r) => ({
        count: acc.count + 1,
        matchedCount: acc.matchedCount + (r.matched_in_erp || r.matched_in_bank ? 1 : 0),
        unmatchedCount: acc.unmatchedCount + (!r.matched_in_erp && !r.matched_in_bank ? 1 : 0),
        taxable: Number((acc.taxable + r.taxable_amount).toFixed(2)),
        cgst: Number((acc.cgst + r.cgst_amount).toFixed(2)),
        sgst: Number((acc.sgst + r.sgst_amount).toFixed(2)),
        igst: Number((acc.igst + r.igst_amount).toFixed(2)),
        invoiceValue: Number((acc.invoiceValue + r.invoice_value).toFixed(2)),
      }),
      { count: 0, matchedCount: 0, unmatchedCount: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, invoiceValue: 0 }
    );

    return res.json({ success: true, data: { entries: finalRows, summary: totals } });
  } catch (err) {
    console.error('[bankStatement.listGstr2bEntries]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load imported GSTR-2B register.' });
  }
}

/**
 * GET /gstr2b/template
 * Downloads a clean sample .xlsx template with exact column headers for GSTR-2B import.
 */
async function downloadGstr2bTemplate(req, res) {
  try {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('GSTR-2B Import Template');
    const headers = [
      'Supplier GSTIN', 'Supplier Name', 'Invoice No', 'Invoice Date (DD-MMM-YYYY)',
      'Taxable Value', 'CGST', 'SGST', 'IGST', 'Invoice Value',
      'Return Period', 'ITC Availability', 'IMS Status',
    ];
    const hRow = sheet.addRow(headers);
    hRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    hRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF111A36' } };

    sheet.addRow([
      '33AAACC1206D1ZB', 'ACME INGREDIENTS PVT LTD', 'INV-2026-001', '05-Nov-2026',
      10000, 900, 900, 0, 11800, 'Nov-2026', 'Yes', 'Pending',
    ]);
    sheet.addRow([
      '29AABCB5512K1Z4', 'BENGALURU PACKAGINGS', 'BL/26-27/104', '12-Nov-2026',
      10000, 0, 0, 1800, 11800, 'Nov-2026', 'Yes', 'Accepted',
    ]);
    sheet.columns.forEach((c) => { c.width = 22; });

    const buffer = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="gstr2b-import-template.xlsx"');
    return res.send(Buffer.from(buffer));
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to generate GSTR-2B template.' });
  }
}

/**
 * POST /gstr2b
 * Adds one single GSTR-2B invoice entry manually (from Right Sidebar Drawer).
 */
async function createGstr2bEntry(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const norm = normalizeGstr2bPayload(req.body || {});
    if (norm.error) {
      return res.status(400).json({ success: false, error: norm.error });
    }
    const d = norm.data;
    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const created = await prisma.$transaction(async (tx) => {
      const inserted = await tx.$queryRawUnsafe(`
        INSERT INTO bank_gstr2b_entries (
          company_id, fin_year, return_period, supplier_gstin, supplier_name, invoice_no, invoice_date,
          taxable_amount, cgst_amount, sgst_amount, igst_amount, invoice_value, itc_availability, ims_status, uploaded_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::decimal, $9::decimal, $10::decimal, $11::decimal, $12::decimal, $13, $14, $15)
        RETURNING id::text as id, fin_year, return_period, supplier_gstin, supplier_name, invoice_no, invoice_date::text as invoice_date,
                  taxable_amount::text as taxable_amount, cgst_amount::text as cgst_amount, sgst_amount::text as sgst_amount,
                  igst_amount::text as igst_amount, invoice_value::text as invoice_value, itc_availability, ims_status, uploaded_at::text as uploaded_at;
      `,
      companyId, d.finYear, d.returnPeriod, d.supplierGstin, d.supplierName, d.invoiceNo, d.invoiceDateIso,
      d.taxableAmount, d.cgstAmount, d.sgstAmount, d.igstAmount, d.invoiceValue, d.itcAvailability, d.imsStatus, userId);

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, after_data, changed_by, changed_by_name
        ) VALUES ($1, 'GSTR2B_CREATE', 'bank_gstr2b_entries', $2, $3::jsonb, $4, $5);
      `, companyId, inserted[0].id, JSON.stringify(inserted[0]), userId, userName);

      return inserted[0];
    });

    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    if (err.code === '23505' || String(err.message).includes('uq_gstr2b_inv')) {
      return res.status(409).json({
        success: false,
        error: 'A GSTR-2B entry with this Supplier GSTIN and Invoice No already exists.',
      });
    }
    return res.status(400).json({ success: false, error: err.message || 'Failed to add GSTR-2B record.' });
  }
}

/**
 * PUT /gstr2b/:id
 * Edits/updates one single GSTR-2B record from the Right Sidebar Drawer.
 */
async function updateGstr2bEntry(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { id } = req.params;
    const norm = normalizeGstr2bPayload(req.body || {});
    if (norm.error) {
      return res.status(400).json({ success: false, error: norm.error });
    }
    const d = norm.data;
    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const updated = await prisma.$transaction(async (tx) => {
      const existingRows = await tx.$queryRawUnsafe(`
        SELECT id::text as id, fin_year, return_period, supplier_gstin, supplier_name, invoice_no, invoice_date::text as invoice_date,
               taxable_amount::text as taxable_amount, cgst_amount::text as cgst_amount, sgst_amount::text as sgst_amount,
               igst_amount::text as igst_amount, invoice_value::text as invoice_value, itc_availability, ims_status
        FROM bank_gstr2b_entries
        WHERE id::text = $1 AND company_id = $2
        LIMIT 1;
      `, id, companyId);

      if (!existingRows || existingRows.length === 0) return null;
      const before = existingRows[0];

      const rows = await tx.$queryRawUnsafe(`
        UPDATE bank_gstr2b_entries
        SET fin_year = $1,
            return_period = $2,
            supplier_gstin = $3,
            supplier_name = $4,
            invoice_no = $5,
            invoice_date = $6::date,
            taxable_amount = $7::decimal,
            cgst_amount = $8::decimal,
            sgst_amount = $9::decimal,
            igst_amount = $10::decimal,
            invoice_value = $11::decimal,
            itc_availability = $12,
            ims_status = $13,
            uploaded_at = now()
        WHERE id::text = $14 AND company_id = $15
        RETURNING id::text as id, fin_year, return_period, supplier_gstin, supplier_name, invoice_no, invoice_date::text as invoice_date,
                  taxable_amount::text as taxable_amount, cgst_amount::text as cgst_amount, sgst_amount::text as sgst_amount,
                  igst_amount::text as igst_amount, invoice_value::text as invoice_value, itc_availability, ims_status, uploaded_at::text as uploaded_at;
      `,
      d.finYear, d.returnPeriod, d.supplierGstin, d.supplierName, d.invoiceNo, d.invoiceDateIso,
      d.taxableAmount, d.cgstAmount, d.sgstAmount, d.igstAmount, d.invoiceValue, d.itcAvailability, d.imsStatus, id, companyId);

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, before_data, after_data, changed_by, changed_by_name
        ) VALUES ($1, 'GSTR2B_UPDATE', 'bank_gstr2b_entries', $2, $3::jsonb, $4::jsonb, $5, $6);
      `, companyId, id, JSON.stringify(before), JSON.stringify(rows[0]), userId, userName);

      return rows[0];
    });

    if (!updated) {
      return res.status(404).json({ success: false, error: 'GSTR-2B record not found.' });
    }
    return res.json({ success: true, data: updated });
  } catch (err) {
    if (err.code === '23505' || String(err.message).includes('uq_gstr2b_inv')) {
      return res.status(409).json({
        success: false,
        error: 'Another GSTR-2B entry already has that Supplier GSTIN and Invoice No.',
      });
    }
    return res.status(400).json({ success: false, error: err.message || 'Failed to update GSTR-2B record.' });
  }
}

/**
 * DELETE /gstr2b/:id
 * Removes an imported or manual GSTR-2B record cleanly and logs audit history.
 */
async function deleteGstr2bEntry(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { id } = req.params;
    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const deleted = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe(`
        DELETE FROM bank_gstr2b_entries
        WHERE id::text = $1 AND company_id = $2
        RETURNING id::text as id, supplier_gstin, supplier_name, invoice_no, invoice_value::text as invoice_value;
      `, id, companyId);
      if (!rows || rows.length === 0) return null;

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, before_data, changed_by, changed_by_name
        ) VALUES ($1, 'GSTR2B_DELETE', 'bank_gstr2b_entries', $2, $3::jsonb, $4, $5);
      `, companyId, id, JSON.stringify(rows[0]), userId, userName);

      return rows[0];
    });

    if (!deleted) {
      return res.status(404).json({ success: false, error: 'GSTR-2B record not found.' });
    }
    return res.json({ success: true, data: deleted });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to delete GSTR-2B record.' });
  }
}

/**
 * POST /gstr2b/reconcile
 * Automatically cross-matches imported GSTR-2B records against reviewed bank GST entries & allocations.
 */
async function reconcileGstr2b(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const result = await prisma.$transaction(async (tx) => {
      const gstrRows = await tx.$queryRawUnsafe(`
        SELECT id::text as id, supplier_gstin, supplier_name, invoice_no, invoice_date::text as invoice_date,
               taxable_amount::text as taxable_amount, cgst_amount::text as cgst_amount,
               sgst_amount::text as sgst_amount, igst_amount::text as igst_amount,
               invoice_value::text as invoice_value, itc_availability
        FROM bank_gstr2b_entries
        WHERE company_id = $1;
      `, companyId);

      const gByKey = new Map();
      const gByInv = new Map();
      for (const g of gstrRows) {
        const invKey = String(g.invoice_no || '').trim().toUpperCase();
        const gstinKey = String(g.supplier_gstin || '').trim().toUpperCase();
        if (!invKey) continue;
        gByKey.set(`${gstinKey}|${invKey}`, g);
        if (!gByInv.has(invKey)) gByInv.set(invKey, []);
        gByInv.get(invKey).push(g);
      }

      const reviews = await tx.$queryRawUnsafe(`
        SELECT g.txn_id::text as txn_id, g.invoice_no, g.gstin,
               g.taxable_amount::text as taxable_amount, g.cgst_amount::text as cgst_amount,
               g.sgst_amount::text as sgst_amount, g.igst_amount::text as igst_amount,
               g.found_in_gstr2b
        FROM bank_txn_gst g
        JOIN bank_txn t ON t.id = g.txn_id
        WHERE g.company_id = $1 AND t.is_deleted = false;
      `, companyId);

      const allocRows = await tx.$queryRawUnsafe(`
        SELECT txn_id::text as txn_id, invoice_no, party_gstin,
               invoice_taxable::text as invoice_taxable, invoice_cgst::text as invoice_cgst,
               invoice_sgst::text as invoice_sgst, invoice_igst::text as invoice_igst
        FROM bank_txn_invoice_allocations
        WHERE company_id = $1 AND is_deleted = false;
      `, companyId);

      const allocsByTxn = new Map();
      for (const a of allocRows) {
        if (!allocsByTxn.has(a.txn_id)) allocsByTxn.set(a.txn_id, []);
        allocsByTxn.get(a.txn_id).push(a);
      }

      let matchedCount = 0;
      let mismatchCount = 0;

      for (const rv of reviews) {
        const candidates = [
          { invNo: rv.invoice_no, gstin: rv.gstin, taxable: rv.taxable_amount, cgst: rv.cgst_amount, sgst: rv.sgst_amount, igst: rv.igst_amount },
          ...(allocsByTxn.get(rv.txn_id) || []).map((a) => ({
            invNo: a.invoice_no, gstin: a.party_gstin, taxable: a.invoice_taxable, cgst: a.invoice_cgst, sgst: a.invoice_sgst, igst: a.invoice_igst,
          })),
        ];

        let targetStatus = null;
        for (const c of candidates) {
          const invNorm = String(c.invNo || '').trim().toUpperCase();
          if (!invNorm) continue;
          const gstinNorm = String(c.gstin || '').trim().toUpperCase();
          const matchedG = (gstinNorm ? gByKey.get(`${gstinNorm}|${invNorm}`) : null) || gByInv.get(invNorm)?.[0];
          if (!matchedG) continue;

          const gTaxPaise = parseAmountToPaise(matchedG.cgst_amount).paise
            + parseAmountToPaise(matchedG.sgst_amount).paise
            + parseAmountToPaise(matchedG.igst_amount).paise;
          const rvTaxPaise = parseAmountToPaise(c.cgst).paise
            + parseAmountToPaise(c.sgst).paise
            + parseAmountToPaise(c.igst).paise;
          const gstinDiffers = Boolean(gstinNorm && gstinNorm !== String(matchedG.supplier_gstin || '').trim().toUpperCase());
          const taxDiffers = gTaxPaise > 0 && rvTaxPaise > 0 && Math.abs(gTaxPaise - rvTaxPaise) > 100;

          if (gstinDiffers || taxDiffers) {
            targetStatus = 'Mismatch (Amt / GSTIN)';
          } else if (String(matchedG.itc_availability || '').toLowerCase() === 'no') {
            targetStatus = 'No';
          } else {
            targetStatus = 'Yes';
            break;
          }
        }

        if (targetStatus && targetStatus !== rv.found_in_gstr2b) {
          await tx.$executeRawUnsafe(`
            UPDATE bank_txn_gst
            SET found_in_gstr2b = $1, updated_at = now()
            WHERE txn_id = $2::uuid AND company_id = $3;
          `, targetStatus, rv.txn_id, companyId);
        }
        if (targetStatus === 'Yes') matchedCount += 1;
        else if (targetStatus === 'Mismatch (Amt / GSTIN)') mismatchCount += 1;
      }

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, after_data, changed_by, changed_by_name
        ) VALUES ($1, 'GSTR2B_RECONCILE', 'bank_gstr2b_entries', $2::jsonb, $3, $4);
      `, companyId, JSON.stringify({ gstrCount: gstrRows.length, checkedReviews: reviews.length, matchedCount, mismatchCount }), userId, userName);

      return { gstrCount: gstrRows.length, checkedReviews: reviews.length, matchedCount, mismatchCount };
    });

    return res.json({ success: true, data: result });
  } catch (err) {
    console.error('[bankStatement.reconcileGstr2b]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to cross-match GSTR-2B entries.' });
  }
}

/**
 * POST /gstr2b/import
 */
async function importGstr2b(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { entries = [] } = req.body || {};
    let parsedEntries = [];

    if (req.file) {
      parsedEntries = parseGstr2bUploadedFile(req.file);
    } else if (Array.isArray(entries)) {
      for (const raw of entries) {
        const norm = normalizeGstr2bPayload(raw);
        if (norm.data) parsedEntries.push(norm.data);
      }
    }

    if (parsedEntries.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No valid GSTR-2B rows found to import. Check GSTIN and Invoice No columns (download the GSTR-2B Template if unsure).',
      });
    }

    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    await prisma.$transaction(async (tx) => {
      for (const e of parsedEntries) {
        await tx.$executeRawUnsafe(`
          INSERT INTO bank_gstr2b_entries (
            company_id, fin_year, return_period, supplier_gstin, supplier_name, invoice_no, invoice_date,
            taxable_amount, cgst_amount, sgst_amount, igst_amount, invoice_value, itc_availability, ims_status, uploaded_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::decimal, $9::decimal, $10::decimal, $11::decimal, $12::decimal, $13, $14, $15)
          ON CONFLICT (company_id, supplier_gstin, invoice_no) DO UPDATE SET
            fin_year = COALESCE(NULLIF(EXCLUDED.fin_year, ''), bank_gstr2b_entries.fin_year),
            return_period = COALESCE(NULLIF(EXCLUDED.return_period, ''), bank_gstr2b_entries.return_period),
            supplier_name = CASE WHEN TRIM(EXCLUDED.supplier_name) <> '' THEN EXCLUDED.supplier_name ELSE bank_gstr2b_entries.supplier_name END,
            invoice_date = COALESCE(EXCLUDED.invoice_date, bank_gstr2b_entries.invoice_date),
            taxable_amount = EXCLUDED.taxable_amount,
            cgst_amount = EXCLUDED.cgst_amount,
            sgst_amount = EXCLUDED.sgst_amount,
            igst_amount = EXCLUDED.igst_amount,
            invoice_value = EXCLUDED.invoice_value,
            itc_availability = EXCLUDED.itc_availability,
            ims_status = EXCLUDED.ims_status,
            uploaded_at = now();
        `,
        companyId,
        e.finYear,
        e.returnPeriod,
        e.supplierGstin,
        e.supplierName,
        e.invoiceNo,
        e.invoiceDateIso,
        e.taxableAmount,
        e.cgstAmount,
        e.sgstAmount,
        e.igstAmount,
        e.invoiceValue,
        e.itcAvailability,
        e.imsStatus,
        userId
        );
      }

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, after_data, changed_by, changed_by_name
        ) VALUES ($1, 'GSTR2B_IMPORT', 'bank_gstr2b_entries', $2::jsonb, $3, $4);
      `, companyId, JSON.stringify({ importedRows: parsedEntries.length }), userId, userName);
    });

    return res.json({ success: true, importedCount: parsedEntries.length });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message || 'Failed to import GSTR-2B.' });
  }
}

/**
 * GET /export/transactions (Step 7: Export all filtered rows + 12 original columns + Account + Total row)
 */
async function exportTransactionsExcel(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { whereSql, params } = buildTransactionFilterWhere(companyId, req.query);

    const rows = await prisma.$queryRawUnsafe(`
      SELECT
        a.account_name,
        a.account_number,
        t.txn_date::text as txn_date,
        t.value_date::text as value_date,
        t.description,
        t.ref_no,
        t.branch_code,
        t.debit::text as debit,
        t.credit::text as credit,
        t.balance::text as balance,
        t.remarks,
        t.txn_month,
        t.fin_year,
        t.txn_type
      FROM bank_txn t
      JOIN bank_statement_accounts a ON a.id = t.bank_account_id
      WHERE ${whereSql}
      ORDER BY t.txn_date ASC, t.sort_order ASC, t.created_at ASC;
    `, ...params);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Manufacturing ERP';
    const ws = wb.addWorksheet('Bank Transactions');

    ws.columns = [
      { header: 'Account', key: 'account', width: 28 },
      { header: 'Txn Date', key: 'txnDate', width: 14 },
      { header: 'Value Date', key: 'valueDate', width: 14 },
      { header: 'Description', key: 'description', width: 42 },
      { header: 'Ref No./Cheque No.', key: 'refNo', width: 26 },
      { header: 'Branch Code', key: 'branchCode', width: 14 },
      { header: 'Debit', key: 'debit', width: 16 },
      { header: 'Credit', key: 'credit', width: 16 },
      { header: 'Balance', key: 'balance', width: 18 },
      { header: 'Remarks', key: 'remarks', width: 26 },
      { header: 'Month', key: 'month', width: 12 },
      { header: 'Year', key: 'year', width: 10 },
      { header: 'Type', key: 'type', width: 14 }
    ];

    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF111A36' } };

    let totalDebitPaise = 0;
    let totalCreditPaise = 0;

    for (const r of rows) {
      const drP = parseAmountToPaise(r.debit).paise;
      const crP = parseAmountToPaise(r.credit).paise;
      const balP = r.balance !== null ? parseAmountToPaise(r.balance, { allowNegative: true }).paise : null;
      totalDebitPaise += drP;
      totalCreditPaise += crP;

      const added = ws.addRow({
        account: sanitizeSpreadsheetCell(`${r.account_name}${r.account_number ? ` (${r.account_number})` : ''}`),
        txnDate: formatDisplayDate(String(r.txn_date).slice(0, 10)),
        valueDate: r.value_date ? formatDisplayDate(String(r.value_date).slice(0, 10)) : '',
        description: sanitizeSpreadsheetCell(r.description),
        refNo: sanitizeSpreadsheetCell(String(r.ref_no || '')),
        branchCode: sanitizeSpreadsheetCell(String(r.branch_code || '')),
        debit: drP > 0 ? paiseToNumber(drP) : null,
        credit: crP > 0 ? paiseToNumber(crP) : null,
        balance: balP !== null ? paiseToNumber(balP) : null,
        remarks: sanitizeSpreadsheetCell(r.remarks),
        month: sanitizeSpreadsheetCell(r.txn_month),
        year: sanitizeSpreadsheetCell(r.fin_year),
        type: sanitizeSpreadsheetCell(r.txn_type)
      });

      // Keep Account & Ref columns strictly text
      added.getCell('refNo').numFmt = '@';
      added.getCell('branchCode').numFmt = '@';
      added.getCell('account').numFmt = '@';
      added.getCell('debit').numFmt = '#,##,##0.00';
      added.getCell('credit').numFmt = '#,##,##0.00';
      added.getCell('balance').numFmt = '#,##,##0.00';
    }

    const totalRow = ws.addRow({
      account: 'TOTAL',
      debit: paiseToNumber(totalDebitPaise),
      credit: paiseToNumber(totalCreditPaise)
    });
    totalRow.font = { bold: true };
    totalRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F6FA' } };
    totalRow.getCell('debit').numFmt = '#,##,##0.00';
    totalRow.getCell('credit').numFmt = '#,##,##0.00';

    const buffer = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="bank-transactions_${new Date().toISOString().slice(0, 10)}.xlsx"`);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('[bankStatement.exportTransactionsExcel]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to export bank transactions.' });
  }
}

/**
 * GET /export/gst (Step 7: 6-Sheet GST Working Paper Excel export)
 */
async function exportGstExcel(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { finYear = 'ALL', month = 'ALL', accountId = 'ALL' } = req.query;

    const wp = await computeGstWorkingPaper(companyId, { finYear, month, accountId, pendingOnly: false });

    // Resolve FY/Month date bounds for ERP Invoice Register filtering
    let fyFrom = null;
    let fyTo = null;
    if (finYear && finYear !== 'ALL' && /^\d{2}-\d{2}$/.test(finYear)) {
      const startYr = 2000 + parseInt(finYear.slice(0, 2), 10);
      fyFrom = `${startYr}-04-01`;
      fyTo = `${startYr + 1}-03-31`;
      if (month && month !== 'ALL') {
        const mIdx = MONTH_NAMES.findIndex((m) => m.toLowerCase() === String(month).trim().toLowerCase());
        if (mIdx !== -1) {
          const calYear = mIdx >= 3 ? startYr : startYr + 1;
          const mNum = String(mIdx + 1).padStart(2, '0');
          const lastDay = new Date(Date.UTC(calYear, mIdx + 1, 0)).getUTCDate();
          fyFrom = `${calYear}-${mNum}-01`;
          fyTo = `${calYear}-${mNum}-${String(lastDay).padStart(2, '0')}`;
        }
      }
    }
    const invoiceRegister = await fetchUnifiedErpInvoices(companyId, { from: fyFrom, to: fyTo });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Manufacturing ERP';

    const addBanner = (ws, sheetTitle) => {
      const r1 = ws.addRow([`Working paper - not a GST return | ${sheetTitle} | Period: ${month !== 'ALL' ? `${month} ` : ''}FY ${finYear} | Generated: ${new Date().toISOString().slice(0, 10)}`]);
      r1.font = { bold: true, color: { argb: 'FF8A5300' } };
      r1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
    };

    const styleHeader = (row) => {
      row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF111A36' } };
    };

    // Sheet 1: Monthly Summary
    const s1 = wb.addWorksheet('Monthly Summary');
    addBanner(s1, 'Monthly Summary');
    styleHeader(s1.addRow(['Month', 'Financial Year', 'Entries', 'Credit', 'Debit', 'Sales Receipts', 'ITC Docs Complete', 'ITC Docs Pending', 'Needs Review']));
    for (const m of wp.monthlySummary) {
      const row = s1.addRow([
        sanitizeSpreadsheetCell(m.month),
        sanitizeSpreadsheetCell(m.finYear),
        m.entries,
        m.credit,
        m.debit,
        m.salesReceipts,
        m.itcComplete,
        m.itcPending,
        m.needsReviewCount
      ]);
      [4, 5, 6, 7, 8].forEach((c) => { row.getCell(c).numFmt = '#,##,##0.00'; });
    }
    s1.columns.forEach((col) => { col.width = 18; });

    // Sheet 2: All Entries
    const s2 = wb.addWorksheet('All Entries');
    addBanner(s2, 'All Entries');
    styleHeader(s2.addRow([
      'Account', 'Txn Date', 'Description', 'Party', 'UTR', 'Ref No', 'Debit', 'Credit',
      'Treatment', 'Invoice No', 'Invoice Date', 'GSTIN', 'HSN/SAC', 'Taxable', 'CGST', 'SGST', 'IGST', 'GSTR-2B', 'IMS Status'
    ]));
    for (const e of wp.allEntries) {
      const row = s2.addRow([
        sanitizeSpreadsheetCell(e.account_name),
        e.txn_date_display,
        sanitizeSpreadsheetCell(e.description),
        sanitizeSpreadsheetCell(e.party_name),
        sanitizeSpreadsheetCell(e.utr),
        sanitizeSpreadsheetCell(e.ref_no),
        e.debit || 0,
        e.credit || 0,
        sanitizeSpreadsheetCell(e.treatment),
        sanitizeSpreadsheetCell(e.invoice_no),
        e.invoice_date ? formatDisplayDate(e.invoice_date) : '',
        sanitizeSpreadsheetCell(e.gstin),
        sanitizeSpreadsheetCell(e.hsn_sac),
        e.taxable_amount || 0,
        e.cgst_amount || 0,
        e.sgst_amount || 0,
        e.igst_amount || 0,
        sanitizeSpreadsheetCell(e.found_in_gstr2b),
        sanitizeSpreadsheetCell(e.ims_status)
      ]);
      row.getCell(5).numFmt = '@';
      row.getCell(6).numFmt = '@';
      [7, 8, 14, 15, 16, 17].forEach((c) => { row.getCell(c).numFmt = '#,##,##0.00'; });
    }
    s2.columns.forEach((col, i) => { col.width = i === 2 ? 38 : 16; });

    // Sheet 3: ITC Register (one line per invoice, tax counted once)
    const s3 = wb.addWorksheet('ITC Register');
    addBanner(s3, 'ITC Register (Unique Invoice Level - Tax Counted Once)');
    styleHeader(s3.addRow([
      'Source', 'Invoice No', 'Invoice Date', 'Party Name', 'GSTIN', 'HSN/SAC',
      'Taxable', 'CGST', 'SGST', 'IGST', 'Total Tax', 'Invoice Total', 'Allocated Paid', 'Payments Count', 'GSTR-2B', 'Docs Complete', 'UTR / Refs'
    ]));
    for (const inv of wp.itcRegister) {
      const row = s3.addRow([
        sanitizeSpreadsheetCell(inv.invoice_source),
        sanitizeSpreadsheetCell(inv.invoice_no),
        inv.invoice_date ? formatDisplayDate(inv.invoice_date) : '',
        sanitizeSpreadsheetCell(inv.party_name),
        sanitizeSpreadsheetCell(inv.gstin),
        sanitizeSpreadsheetCell(inv.hsn_sac),
        inv.taxable || 0,
        inv.cgst || 0,
        inv.sgst || 0,
        inv.igst || 0,
        inv.total_tax || 0,
        inv.invoice_total || 0,
        inv.allocated_total || 0,
        inv.payments_count || 1,
        sanitizeSpreadsheetCell(inv.found_in_gstr2b),
        inv.docs_complete ? 'Yes' : 'No',
        sanitizeSpreadsheetCell((inv.txn_refs || []).join(', '))
      ]);
      row.getCell(2).numFmt = '@';
      [7, 8, 9, 10, 11, 12, 13].forEach((c) => { row.getCell(c).numFmt = '#,##,##0.00'; });
    }
    s3.columns.forEach((col) => { col.width = 18; });

    // Sheet 4: Sales Receipts
    const s4 = wb.addWorksheet('Sales Receipts');
    addBanner(s4, 'Sales Receipts');
    styleHeader(s4.addRow(['Account', 'Txn Date', 'Party', 'UTR', 'Credit', 'Invoice No', 'GSTIN', 'Taxable', 'CGST', 'SGST', 'IGST', 'Notes']));
    for (const e of wp.allEntries.filter((x) => x.is_reviewed && SALES_RECEIPT_TREATMENTS.includes(x.treatment))) {
      const row = s4.addRow([
        sanitizeSpreadsheetCell(e.account_name),
        e.txn_date_display,
        sanitizeSpreadsheetCell(e.party_name),
        sanitizeSpreadsheetCell(e.utr),
        e.credit || 0,
        sanitizeSpreadsheetCell(e.invoice_no),
        sanitizeSpreadsheetCell(e.gstin),
        e.taxable_amount || 0,
        e.cgst_amount || 0,
        e.sgst_amount || 0,
        e.igst_amount || 0,
        sanitizeSpreadsheetCell(e.notes)
      ]);
      row.getCell(4).numFmt = '@';
      [5, 8, 9, 10, 11].forEach((c) => { row.getCell(c).numFmt = '#,##,##0.00'; });
    }
    s4.columns.forEach((col) => { col.width = 18; });

    // Sheet 5: Pending
    const s5 = wb.addWorksheet('Pending');
    addBanner(s5, 'Pending Review or Pending Docs');
    styleHeader(s5.addRow(['Account', 'Txn Date', 'Description', 'Remarks', 'Debit', 'Credit', 'Treatment', 'Suggested Type', 'Status Note']));
    for (const e of wp.allEntries.filter((x) => x.needs_review || x.docs_pending)) {
      const row = s5.addRow([
        sanitizeSpreadsheetCell(e.account_name),
        e.txn_date_display,
        sanitizeSpreadsheetCell(e.description),
        sanitizeSpreadsheetCell(e.remarks),
        e.debit || 0,
        e.credit || 0,
        sanitizeSpreadsheetCell(e.treatment),
        sanitizeSpreadsheetCell(e.suggested_treatment),
        e.needs_review ? 'Needs Review' : 'Docs Pending'
      ]);
      [5, 6].forEach((c) => { row.getCell(c).numFmt = '#,##,##0.00'; });
    }
    s5.columns.forEach((col, i) => { col.width = i === 2 ? 38 : 18; });

    // Sheet 6: Invoice Register (ERP Sales, Purchases, Credit and Debit Notes)
    const s6 = wb.addWorksheet('Invoice Register');
    addBanner(s6, 'ERP Invoice Register (Sales, Purchases, Expenses, Credit/Debit Notes)');
    styleHeader(s6.addRow([
      'Source', 'Nature', 'Invoice No', 'Date', 'Party Name', 'GSTIN',
      'Taxable', 'CGST', 'SGST', 'IGST', 'Invoice Total', 'Payment Status', 'In GSTR-2B'
    ]));
    for (const inv of invoiceRegister) {
      const row = s6.addRow([
        sanitizeSpreadsheetCell(inv.invoice_source),
        sanitizeSpreadsheetCell(inv.nature),
        sanitizeSpreadsheetCell(inv.invoice_no),
        inv.invoice_date ? formatDisplayDate(inv.invoice_date) : '',
        sanitizeSpreadsheetCell(inv.party_name),
        sanitizeSpreadsheetCell(inv.party_gstin),
        inv.taxable_amount || 0,
        inv.cgst_amount || 0,
        inv.sgst_amount || 0,
        inv.igst_amount || 0,
        inv.invoice_total || 0,
        sanitizeSpreadsheetCell(inv.payment_status),
        inv.in_gstr2b ? 'Yes' : 'No'
      ]);
      row.getCell(3).numFmt = '@';
      [7, 8, 9, 10, 11].forEach((c) => { row.getCell(c).numFmt = '#,##,##0.00'; });
    }
    s6.columns.forEach((col) => { col.width = 18; });

    const buffer = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const safeMonthSlug = month && month !== 'ALL' ? `${String(month).replace(/[^A-Za-z0-9_-]/g, '')}_` : '';
    res.setHeader('Content-Disposition', `attachment; filename="gst-working-paper_${finYear}_${safeMonthSlug}${new Date().toISOString().slice(0, 10)}.xlsx"`);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('[bankStatement.exportGstExcel]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to export GST working paper.' });
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LINK_SOURCE_META = {
  SALES_INVOICE: { canonical: 'SALES_INVOICE', module: 'sales', isReturn: false },
  POS: { canonical: 'SALES_INVOICE', module: 'sales', isReturn: false },
  SALES_ORDER: { canonical: 'SALES_INVOICE', module: 'sales', isReturn: false },
  SALES_RETURN: { canonical: 'SALES_RETURN', module: 'sales', isReturn: true },
  PURCHASE_ORDER: { canonical: 'PURCHASE_ORDER', module: 'purchase', isReturn: false },
  PURCHASE_PO: { canonical: 'PURCHASE_ORDER', module: 'purchase', isReturn: false },
  PURCHASE_RETURN: { canonical: 'PURCHASE_RETURN', module: 'purchase', isReturn: true },
  EXPENSE: { canonical: 'EXPENSE', module: 'expense', isReturn: false },
  ASSET_AP_INVOICE: { canonical: 'ASSET_AP_INVOICE', module: 'asset', isReturn: false },
  ASSET_PO: { canonical: 'ASSET_PO', module: 'asset', isReturn: false }
};

function computeLinkTally(bankAmountPaise, linkItems = []) {
  const linkedTotalPaise = linkItems.reduce(
    (sum, item) => sum + (Number.isFinite(item.allocatedPaise) ? item.allocatedPaise : 0),
    0
  );
  const deviationPaise = linkedTotalPaise - bankAmountPaise;
  let status = 'UNLINKED';
  if (linkItems.length > 0) {
    if (Math.abs(deviationPaise) <= 1) status = 'TALLIED';
    else if (deviationPaise < -1) status = 'PARTIAL';
    else status = 'OVER_ALLOCATED';
  }
  return {
    bankAmount: paiseToNumber(bankAmountPaise),
    linkedTotal: paiseToNumber(linkedTotalPaise),
    deviation: paiseToNumber(deviationPaise),
    remainingAmount: deviationPaise < 0 ? paiseToNumber(Math.abs(deviationPaise)) : 0,
    overAmount: deviationPaise > 0 ? paiseToNumber(deviationPaise) : 0,
    status,
    count: linkItems.length
  };
}

/**
 * GET /transactions/:id/links (Load a bank transaction with its saved multi-entity GST links & tally summary)
 */
async function getTransactionLinks(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const txnId = String(req.params.id || '').trim();
    if (!UUID_REGEX.test(txnId)) {
      return res.status(400).json({ success: false, error: 'Invalid bank transaction ID.' });
    }

    const txnRows = await prisma.$queryRawUnsafe(`
      SELECT
        t.id::text as id,
        t.bank_account_id::text as bank_account_id,
        a.account_name,
        a.account_number,
        t.txn_date::text as txn_date,
        t.value_date::text as value_date,
        t.description,
        t.ref_no,
        t.utr,
        t.mode,
        t.txn_type,
        t.party_name,
        t.remarks,
        t.debit::text as debit,
        t.credit::text as credit,
        t.balance::text as balance,
        t.txn_month,
        t.fin_year,
        COALESCE(g.treatment, 'Unreviewed') as gst_treatment,
        COALESCE(g.is_reviewed, false) as gst_reviewed,
        COALESCE(g.needs_recheck, false) as gst_needs_recheck,
        COALESCE(g.notes, '') as gst_notes
      FROM bank_txn t
      JOIN bank_statement_accounts a ON a.id = t.bank_account_id
      LEFT JOIN bank_txn_gst g ON g.txn_id = t.id
      WHERE t.id = $1::uuid AND t.company_id = $2 AND t.is_deleted = false
      LIMIT 1;
    `, txnId, companyId);

    if (!txnRows || txnRows.length === 0) {
      return res.status(404).json({ success: false, error: 'Bank transaction not found.' });
    }

    const t = txnRows[0];
    const debitPaise = parseAmountToPaise(t.debit || '0').paise;
    const creditPaise = parseAmountToPaise(t.credit || '0').paise;
    const direction = creditPaise > 0 && debitPaise === 0
      ? 'CREDIT'
      : debitPaise > 0 && creditPaise === 0
        ? 'DEBIT'
        : creditPaise >= debitPaise && creditPaise > 0
          ? 'CREDIT'
          : debitPaise > 0
            ? 'DEBIT'
            : 'NONE';
    const bankAmountPaise = direction === 'CREDIT' ? creditPaise : debitPaise;
    const allowedModules = direction === 'CREDIT'
      ? ['sales']
      : direction === 'DEBIT'
        ? ['purchase', 'expense', 'asset']
        : [];

    const allocRows = await prisma.$queryRawUnsafe(`
      SELECT
        id::text as id,
        invoice_source,
        invoice_id,
        invoice_no,
        invoice_date::text as invoice_date,
        party_name,
        party_gstin,
        invoice_taxable::text as invoice_taxable,
        invoice_cgst::text as invoice_cgst,
        invoice_sgst::text as invoice_sgst,
        invoice_igst::text as invoice_igst,
        invoice_total::text as invoice_total,
        allocated_amount::text as allocated_amount,
        needs_recheck
      FROM bank_txn_invoice_allocations
      WHERE company_id = $1 AND txn_id = $2::uuid AND is_deleted = false
      ORDER BY created_at ASC;
    `, companyId, txnId);

    const links = (allocRows || []).map((a) => {
      const srcUpper = String(a.invoice_source || '').toUpperCase();
      const meta = LINK_SOURCE_META[srcUpper] || { canonical: srcUpper, module: 'purchase', isReturn: false };
      const allocatedPaise = parseAmountToPaise(a.allocated_amount || '0', {
        allowBlank: true,
        allowZero: true,
        allowNegative: true
      }).paise;
      return {
        id: a.id,
        module: meta.module,
        sourceType: meta.canonical,
        invoice_source: meta.canonical,
        invoiceId: a.invoice_id || '',
        invoiceNo: a.invoice_no || '',
        invoiceDate: a.invoice_date ? String(a.invoice_date).slice(0, 10) : '',
        partyName: a.party_name || '',
        partyGstin: a.party_gstin || '',
        taxableValue: Number(a.invoice_taxable || 0),
        cgst: Number(a.invoice_cgst || 0),
        sgst: Number(a.invoice_sgst || 0),
        igst: Number(a.invoice_igst || 0),
        invoiceTotal: Number(a.invoice_total || 0),
        allocatedAmount: paiseToNumber(allocatedPaise),
        allocatedPaise,
        needsRecheck: Boolean(a.needs_recheck)
      };
    });

    const tally = computeLinkTally(bankAmountPaise, links);

    return res.json({
      success: true,
      data: {
        transaction: {
          ...t,
          txn_date: String(t.txn_date).slice(0, 10),
          txn_date_display: formatDisplayDate(String(t.txn_date).slice(0, 10)),
          value_date: t.value_date ? String(t.value_date).slice(0, 10) : '',
          debit: paiseToNumber(debitPaise),
          credit: paiseToNumber(creditPaise),
          balance: t.balance !== null ? Number(t.balance) : null,
          direction,
          bank_amount: paiseToNumber(bankAmountPaise),
          allowedModules
        },
        links: links.map(({ allocatedPaise: _omit, ...rest }) => rest),
        tally
      }
    });
  } catch (err) {
    console.error('[bankStatement.getTransactionLinks]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load bank transaction links.' });
  }
}

/**
 * PUT /transactions/:id/links (Save/update multi-select Sales/Purchase/Expense/Asset links with direction check & tally)
 */
async function saveTransactionLinks(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const txnId = String(req.params.id || '').trim();
    if (!UUID_REGEX.test(txnId)) {
      return res.status(400).json({ success: false, error: 'Invalid bank transaction ID.' });
    }

    const rawLinks = Array.isArray(req.body?.links) ? req.body.links : null;
    if (!rawLinks) {
      return res.status(400).json({ success: false, error: 'links array is required.' });
    }
    const notesInput = req.body?.notes !== undefined ? String(req.body.notes).trim() : null;
    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    const result = await prisma.$transaction(async (tx) => {
      const txnRows = await tx.$queryRawUnsafe(`
        SELECT
          t.id::text as id,
          t.debit::text as debit,
          t.credit::text as credit,
          t.description,
          t.ref_no,
          t.utr
        FROM bank_txn t
        WHERE t.id = $1::uuid AND t.company_id = $2 AND t.is_deleted = false
        FOR UPDATE;
      `, txnId, companyId);

      if (!txnRows || txnRows.length === 0) {
        const err = new Error('Bank transaction not found.');
        err.statusCode = 404;
        throw err;
      }

      const txn = txnRows[0];
      const debitPaise = parseAmountToPaise(txn.debit || '0').paise;
      const creditPaise = parseAmountToPaise(txn.credit || '0').paise;
      const direction = creditPaise > 0 && debitPaise === 0
        ? 'CREDIT'
        : debitPaise > 0 && creditPaise === 0
          ? 'DEBIT'
          : 'NONE';

      if (direction === 'NONE') {
        const err = new Error('This bank transaction has neither a valid debit nor credit amount.');
        err.statusCode = 400;
        throw err;
      }

      const bankAmountPaise = direction === 'CREDIT' ? creditPaise : debitPaise;

      // Validate, normalize, enforce direction rule & deduplicate submitted links
      const normalized = [];
      const seenKeys = new Set();

      for (const item of rawLinks) {
        const rawSource = String(item?.sourceType || item?.invoice_source || item?.invoiceSource || '').trim().toUpperCase();
        const meta = LINK_SOURCE_META[rawSource];
        if (!meta) {
          const err = new Error(`Unsupported document source "${rawSource || 'UNKNOWN'}".`);
          err.statusCode = 400;
          throw err;
        }

        if (direction === 'CREDIT' && meta.module !== 'sales') {
          const err = new Error('Credit bank transactions can only be linked to Sales documents.');
          err.statusCode = 400;
          throw err;
        }
        if (direction === 'DEBIT' && !['purchase', 'expense', 'asset'].includes(meta.module)) {
          const err = new Error('Debit bank transactions can only be linked to Purchase, Expense, or Asset documents.');
          err.statusCode = 400;
          throw err;
        }

        const invoiceId = item?.invoiceId || item?.invoice_id ? String(item.invoiceId || item.invoice_id).trim() : null;
        const invoiceNo = String(item?.invoiceNo || item?.invoice_no || '').trim() || (invoiceId ? `${meta.canonical}-${invoiceId}` : '');
        if (!invoiceNo) {
          const err = new Error('Each linked document must have an invoice number or ID.');
          err.statusCode = 400;
          throw err;
        }

        const dedupeKey = `${meta.canonical}|${invoiceId || invoiceNo.toUpperCase()}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);

        const invDateRaw = item?.invoiceDate || item?.invoice_date || '';
        let invDateIso = null;
        if (invDateRaw && String(invDateRaw).trim()) {
          const dRes = parseStatementDate(invDateRaw);
          if (dRes.ok) invDateIso = dRes.iso;
        }

        const allowNeg = meta.isReturn;
        const allocRes = parseAmountToPaise(item?.allocatedAmount ?? item?.allocated_amount ?? 0, {
          allowBlank: false,
          allowZero: false,
          allowNegative: allowNeg
        });
        if (!allocRes.ok) {
          const err = new Error(`Allocated amount for "${invoiceNo}": ${allocRes.error}`);
          err.statusCode = 400;
          throw err;
        }

        const taxableRes = parseAmountToPaise(item?.taxableValue ?? item?.invoiceTaxable ?? item?.invoice_taxable ?? 0, {
          allowBlank: true, allowZero: true, allowNegative: true
        });
        const cgstRes = parseAmountToPaise(item?.cgst ?? item?.invoiceCgst ?? item?.invoice_cgst ?? 0, {
          allowBlank: true, allowZero: true, allowNegative: true
        });
        const sgstRes = parseAmountToPaise(item?.sgst ?? item?.invoiceSgst ?? item?.invoice_sgst ?? 0, {
          allowBlank: true, allowZero: true, allowNegative: true
        });
        const igstRes = parseAmountToPaise(item?.igst ?? item?.invoiceIgst ?? item?.invoice_igst ?? 0, {
          allowBlank: true, allowZero: true, allowNegative: true
        });
        const totalRes = parseAmountToPaise(item?.invoiceTotal ?? item?.invoiceValue ?? item?.invoice_total ?? 0, {
          allowBlank: true, allowZero: true, allowNegative: true
        });

        normalized.push({
          module: meta.module,
          canonicalSource: meta.canonical,
          invoiceId,
          invoiceNo,
          invoiceDate: invDateIso,
          partyName: String(item?.partyName || item?.party_name || item?.tradeName || '').trim(),
          partyGstin: String(item?.partyGstin || item?.party_gstin || item?.gstin || '').trim().toUpperCase(),
          taxablePaise: taxableRes.ok ? taxableRes.paise : 0,
          cgstPaise: cgstRes.ok ? cgstRes.paise : 0,
          sgstPaise: sgstRes.ok ? sgstRes.paise : 0,
          igstPaise: igstRes.ok ? igstRes.paise : 0,
          totalPaise: totalRes.ok ? totalRes.paise : 0,
          allocatedPaise: allocRes.paise
        });
      }

      const prevAllocs = await tx.$queryRawUnsafe(`
        SELECT invoice_source, invoice_id, invoice_no, allocated_amount::text as allocated_amount
        FROM bank_txn_invoice_allocations
        WHERE company_id = $1 AND txn_id = $2::uuid AND is_deleted = false;
      `, companyId, txnId);

      const prevGstRows = await tx.$queryRawUnsafe(`
        SELECT * FROM bank_txn_gst WHERE txn_id = $1::uuid AND company_id = $2 LIMIT 1;
      `, txnId, companyId);
      const prevGst = prevGstRows?.[0] || {};

      // Soft-delete previous active links and insert new multi-entity selection
      await tx.$executeRawUnsafe(`
        UPDATE bank_txn_invoice_allocations
        SET is_deleted = true, updated_at = now()
        WHERE company_id = $1 AND txn_id = $2::uuid AND is_deleted = false;
      `, companyId, txnId);

      for (const n of normalized) {
        await tx.$executeRawUnsafe(`
          INSERT INTO bank_txn_invoice_allocations (
            company_id, txn_id, invoice_source, invoice_id, invoice_no, invoice_date,
            party_name, party_gstin, invoice_taxable, invoice_cgst, invoice_sgst, invoice_igst,
            invoice_total, allocated_amount, needs_recheck, is_deleted, created_by
          ) VALUES (
            $1, $2::uuid, $3, $4, $5, $6::date,
            $7, $8, $9::decimal, $10::decimal, $11::decimal, $12::decimal,
            $13::decimal, $14::decimal, false, false, $15
          );
        `,
        companyId,
        txnId,
        n.canonicalSource,
        n.invoiceId,
        n.invoiceNo,
        n.invoiceDate,
        n.partyName,
        n.partyGstin,
        paiseToDecimalString(n.taxablePaise),
        paiseToDecimalString(n.cgstPaise),
        paiseToDecimalString(n.sgstPaise),
        paiseToDecimalString(n.igstPaise),
        paiseToDecimalString(n.totalPaise),
        paiseToDecimalString(n.allocatedPaise),
        userId
        );
      }

      const tally = computeLinkTally(bankAmountPaise, normalized);

      // Compute aggregate GST metadata from linked docs for bank_txn_gst
      let nextTreatment = 'Unreviewed';
      let isReviewed = false;
      let needsRecheck = false;
      let sumTaxableP = 0;
      let sumCgstP = 0;
      let sumSgstP = 0;
      let sumIgstP = 0;
      let primaryInvNo = '';
      let primaryInvDate = null;
      let primaryGstin = '';

      if (normalized.length > 0) {
        const allAsset = normalized.every((n) => n.module === 'asset');
        nextTreatment = direction === 'CREDIT'
          ? 'Sales receipt'
          : allAsset
            ? 'Asset / Capital Goods (ITC to verify)'
            : 'Purchase: ITC to verify';
        isReviewed = true;
        // Partial or over-allocated links stay flagged for re-check until fully tallied
        needsRecheck = tally.status !== 'TALLIED';

        sumTaxableP = normalized.reduce((s, n) => s + n.taxablePaise, 0);
        sumCgstP = normalized.reduce((s, n) => s + n.cgstPaise, 0);
        sumSgstP = normalized.reduce((s, n) => s + n.sgstPaise, 0);
        sumIgstP = normalized.reduce((s, n) => s + n.igstPaise, 0);
        primaryInvNo = normalized.slice(0, 5).map((n) => n.invoiceNo).join(', ')
          + (normalized.length > 5 ? ` +${normalized.length - 5}` : '');
        primaryInvDate = normalized.find((n) => n.invoiceDate)?.invoiceDate || null;
        primaryGstin = normalized.find((n) => n.partyGstin)?.partyGstin || '';
      }

      const sumTotalTaxP = sumCgstP + sumSgstP + sumIgstP;
      const mergedNotes = notesInput !== null ? notesInput : (prevGst.notes || '');

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_txn_gst (
          company_id, txn_id, treatment, invoice_no, invoice_date, gstin, hsn_sac,
          taxable_amount, cgst_amount, sgst_amount, igst_amount, total_tax,
          found_in_gstr2b, ims_status, is_reviewed, needs_recheck, notes,
          reviewed_by, reviewed_by_name, reviewed_at, updated_at
        ) VALUES (
          $1, $2::uuid, $3, $4, $5::date, $6, $7,
          $8::decimal, $9::decimal, $10::decimal, $11::decimal, $12::decimal,
          $13, $14, $15, $16, $17,
          $18, $19, now(), now()
        )
        ON CONFLICT (txn_id) DO UPDATE SET
          treatment = EXCLUDED.treatment,
          invoice_no = EXCLUDED.invoice_no,
          invoice_date = EXCLUDED.invoice_date,
          gstin = EXCLUDED.gstin,
          taxable_amount = EXCLUDED.taxable_amount,
          cgst_amount = EXCLUDED.cgst_amount,
          sgst_amount = EXCLUDED.sgst_amount,
          igst_amount = EXCLUDED.igst_amount,
          total_tax = EXCLUDED.total_tax,
          is_reviewed = EXCLUDED.is_reviewed,
          needs_recheck = EXCLUDED.needs_recheck,
          notes = EXCLUDED.notes,
          reviewed_by = EXCLUDED.reviewed_by,
          reviewed_by_name = EXCLUDED.reviewed_by_name,
          reviewed_at = now(),
          updated_at = now();
      `,
      companyId,
      txnId,
      nextTreatment,
      primaryInvNo,
      primaryInvDate,
      primaryGstin,
      prevGst.hsn_sac || '',
      paiseToDecimalString(sumTaxableP),
      paiseToDecimalString(sumCgstP),
      paiseToDecimalString(sumSgstP),
      paiseToDecimalString(sumIgstP),
      paiseToDecimalString(sumTotalTaxP),
      prevGst.found_in_gstr2b || 'Not Checked',
      prevGst.ims_status || 'Pending',
      isReviewed,
      needsRecheck,
      mergedNotes,
      userId,
      userName
      );

      const afterData = {
        direction,
        treatment: nextTreatment,
        isReviewed,
        needsRecheck,
        tally,
        links: normalized.map((n) => ({
          sourceType: n.canonicalSource,
          module: n.module,
          invoiceId: n.invoiceId,
          invoiceNo: n.invoiceNo,
          allocatedAmount: paiseToNumber(n.allocatedPaise),
          invoiceTotal: paiseToNumber(n.totalPaise)
        }))
      };

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, txn_id, before_data, after_data, changed_by, changed_by_name
        ) VALUES ($1, 'GST_INVOICE_LINK', 'bank_txn_invoice_allocations', $2, $2::uuid, $3::jsonb, $4::jsonb, $5, $6);
      `,
      companyId,
      txnId,
      JSON.stringify({ previousLinks: prevAllocs }),
      JSON.stringify(afterData),
      userId,
      userName
      );

      return {
        tally,
        treatment: nextTreatment,
        isReviewed,
        needsRecheck,
        links: normalized.map((n) => ({
          module: n.module,
          sourceType: n.canonicalSource,
          invoice_source: n.canonicalSource,
          invoiceId: n.invoiceId || '',
          invoiceNo: n.invoiceNo,
          invoiceDate: n.invoiceDate || '',
          partyName: n.partyName,
          partyGstin: n.partyGstin,
          taxableValue: paiseToNumber(n.taxablePaise),
          cgst: paiseToNumber(n.cgstPaise),
          sgst: paiseToNumber(n.sgstPaise),
          igst: paiseToNumber(n.igstPaise),
          invoiceTotal: paiseToNumber(n.totalPaise),
          allocatedAmount: paiseToNumber(n.allocatedPaise),
          needsRecheck: false
        }))
      };
    });

    return res.json({ success: true, data: result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      error: err.message || 'Failed to save linked documents.'
    });
  }
}

module.exports = {
  requirePermission,
  resolveCompanyId,
  resolveUserPermissions,
  getPermissions,
  getAccounts,
  createAccount,
  updateAccount,
  reorderAccounts,
  moveAccountTransactions,
  deleteAccount,
  previewUpload,
  recheckPreview,
  commitBatch,
  listTransactions,
  getTransactionLinks,
  saveTransactionLinks,
  createSingleTransaction,
  updateTransaction,
  deleteTransaction,
  restoreTransaction,
  bulkDeleteTransactions,
  getImportBatches,
  deleteImportBatch,
  restoreImportBatch,
  getAuditLogs,
  getGstReview,
  updateGstReview,
  searchErpInvoices,
  listGstr2bEntries,
  downloadGstr2bTemplate,
  createGstr2bEntry,
  updateGstr2bEntry,
  deleteGstr2bEntry,
  reconcileGstr2b,
  importGstr2b,
  exportTransactionsExcel,
  exportGstExcel
};
