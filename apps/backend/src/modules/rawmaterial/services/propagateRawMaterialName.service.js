const prisma = require('../../../database/prisma');

const RM_ID_KEYS = ['rmId', 'rawMaterialId', 'rm_id', 'raw_material_id'];
const RM_CODE_KEYS = ['rmCode', 'rawMaterialCode', 'rm_code', 'raw_material_code', 'code'];
const RM_NAME_KEYS = [
  'rmName',
  'rawMaterialName',
  'rm_name',
  'raw_material_name',
  'name',
  'materialName',
  'material_name',
  'itemName',
  'item_name'
];
const RM_NAME_KEY_SET = new Set(RM_NAME_KEYS);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function resolveObjectRmId(obj) {
  for (const key of RM_ID_KEYS) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

function resolveObjectRmCode(obj) {
  for (const key of RM_CODE_KEYS) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

function normalizeText(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

/**
 * Replaces ONLY existing string RM-name snapshot keys on JSON objects that
 * strictly match a target raw material ID (or optional code/name fallback when
 * no ID is present). Never adds/removes keys, reorders arrays, or alters any
 * non-name value (qty, rate, cost, ID, code, description, date, status, etc.).
 */
function replaceRmNamesInJsonByMap(value, rmById, options = {}) {
  const {
    rmCodeToNewName = null,
    legacyIdToNewName = null,
    oldNameUpperToNewName = null,
    allowCodeFallback = false,
    allowLegacyObjectId = false,
    allowNameFallback = false,
    pathPrefix = '$'
  } = options;

  const changes = [];

  function walk(node, path) {
    if (Array.isArray(node)) {
      let arrayChanged = false;
      const nextArr = node.map((item, idx) => {
        const res = walk(item, `${path}[${idx}]`);
        if (res.changed) arrayChanged = true;
        return res.value;
      });
      return arrayChanged ? { value: nextArr, changed: true } : { value: node, changed: false };
    }

    if (!isPlainObject(node)) {
      return { value: node, changed: false };
    }

    // Resolve target newName strictly by FK ID first
    let matchedRmId = resolveObjectRmId(node);
    let targetNewName = null;

    if (matchedRmId) {
      if (rmById.has(matchedRmId)) {
        targetNewName = rmById.get(matchedRmId);
      } else if (legacyIdToNewName && legacyIdToNewName.has(matchedRmId)) {
        targetNewName = legacyIdToNewName.get(matchedRmId);
      }
    } else if (allowLegacyObjectId && typeof node.id === 'string' && node.id.trim()) {
      const objId = node.id.trim();
      if (rmById.has(objId)) {
        matchedRmId = objId;
        targetNewName = rmById.get(objId);
      }
    }

    if (!targetNewName && !matchedRmId && allowCodeFallback && rmCodeToNewName) {
      const code = resolveObjectRmCode(node);
      if (code && rmCodeToNewName.has(normalizeText(code))) {
        targetNewName = rmCodeToNewName.get(normalizeText(code));
      }
    }

    if (!targetNewName && !matchedRmId && allowNameFallback && oldNameUpperToNewName) {
      for (const nameKey of RM_NAME_KEYS) {
        if (Object.prototype.hasOwnProperty.call(node, nameKey) && typeof node[nameKey] === 'string') {
          const hit = oldNameUpperToNewName.get(normalizeText(node[nameKey]));
          if (hit) {
            targetNewName = hit;
            break;
          }
        }
      }
    }

    let objChanged = false;
    let nextObj = null;

    const ensureClone = () => {
      if (!nextObj) nextObj = { ...node };
    };

    if (typeof targetNewName === 'string' && targetNewName.length > 0) {
      for (const nameKey of RM_NAME_KEYS) {
        if (
          Object.prototype.hasOwnProperty.call(node, nameKey) &&
          typeof node[nameKey] === 'string' &&
          node[nameKey] !== targetNewName
        ) {
          ensureClone();
          changes.push({
            path: `${path}.${nameKey}`,
            key: nameKey,
            rmId: matchedRmId,
            oldValue: node[nameKey],
            newValue: targetNewName
          });
          nextObj[nameKey] = targetNewName;
          objChanged = true;
        }
      }
    }

    for (const [k, v] of Object.entries(node)) {
      if (v && typeof v === 'object') {
        const res = walk(v, `${path}.${k}`);
        if (res.changed) {
          ensureClone();
          nextObj[k] = res.value;
          objChanged = true;
        }
      }
    }

    return objChanged ? { value: nextObj, changed: true } : { value: node, changed: false };
  }

  const result = walk(value, pathPrefix);
  return { value: result.value, changed: result.changed, changes };
}

function replaceRmNamesInJson(value, { rmId, rmCode, oldName, newName }, options = {}) {
  const rmById = new Map();
  if (rmId) rmById.set(String(rmId).trim(), newName);

  const legacyIdToNewName = new Map();
  if (rmCode) legacyIdToNewName.set(String(rmCode).trim(), newName);

  const rmCodeToNewName = new Map();
  if (rmCode) rmCodeToNewName.set(normalizeText(rmCode), newName);

  const oldNameUpperToNewName = new Map();
  if (oldName) oldNameUpperToNewName.set(normalizeText(oldName), newName);

  return replaceRmNamesInJsonByMap(value, rmById, {
    ...options,
    legacyIdToNewName,
    rmCodeToNewName,
    oldNameUpperToNewName
  });
}

/**
 * Safety invariant verifier: throws if ANY non-name field, array length,
 * key set, type, or value differs between `before` and `after`.
 */
function assertOnlyRmNameKeysChanged(before, after, path = '$') {
  if (Array.isArray(before) || Array.isArray(after)) {
    if (!Array.isArray(before) || !Array.isArray(after)) {
      throw new Error(`Invariant violation at ${path}: array mismatch`);
    }
    if (before.length !== after.length) {
      throw new Error(`Invariant violation at ${path}: array length ${before.length} !== ${after.length}`);
    }
    for (let i = 0; i < before.length; i++) {
      assertOnlyRmNameKeysChanged(before[i], after[i], `${path}[${i}]`);
    }
    return;
  }

  if (isPlainObject(before) || isPlainObject(after)) {
    if (!isPlainObject(before) || !isPlainObject(after)) {
      throw new Error(`Invariant violation at ${path}: object mismatch`);
    }
    const beforeKeys = Object.keys(before).sort();
    const afterKeys = Object.keys(after).sort();
    if (beforeKeys.length !== afterKeys.length || beforeKeys.some((k, idx) => k !== afterKeys[idx])) {
      throw new Error(`Invariant violation at ${path}: object keys differ`);
    }
    for (const k of beforeKeys) {
      const bv = before[k];
      const av = after[k];
      if (RM_NAME_KEY_SET.has(k) && typeof bv === 'string' && typeof av === 'string') {
        continue;
      }
      assertOnlyRmNameKeysChanged(bv, av, `${path}.${k}`);
    }
    return;
  }

  if (!Object.is(before, after)) {
    throw new Error(`Invariant violation at ${path}: non-name value changed (${JSON.stringify(before)} -> ${JSON.stringify(after)})`);
  }
}

async function syncJsonColumnById(db, { table, idCol = 'id', idCast = '', jsonCol, idPatternParams, transform }) {
  const likeConditions = idPatternParams
    .map((_, idx) => `"${jsonCol}"::text LIKE '%' || $${idx + 1} || '%'`)
    .join(' OR ');

  const rows = await db.$queryRawUnsafe(
    `SELECT "${idCol}" AS id, "${jsonCol}" AS payload FROM "${table}" WHERE "${jsonCol}" IS NOT NULL AND (${likeConditions})`,
    ...idPatternParams
  );

  let updatedRows = 0;
  let updatedFields = 0;

  for (const row of rows || []) {
    const res = transform(row.payload);
    if (!res.changed) continue;
    assertOnlyRmNameKeysChanged(row.payload, res.value, `${table}.${jsonCol}[${row.id}]`);
    await db.$executeRawUnsafe(
      `UPDATE "${table}" SET "${jsonCol}" = $1::jsonb WHERE "${idCol}" = $2${idCast}`,
      JSON.stringify(res.value),
      row.id
    );
    updatedRows += 1;
    updatedFields += res.changes.length;
  }

  return { updatedRows, updatedFields };
}

/**
 * Transactional foreign-key-style cascade for Raw Material renames.
 * Updates ONLY raw material name snapshot strings across normalized tables and
 * JSONB production/purchase snapshots.
 *
 * Explicitly excludes:
 * - AuditLog (immutable historical audit records)
 * - bulk_storage_units.linked_raw_materials (contains shared placeholder IDs)
 * - products.specifications (finished product metadata, no RM-ID snapshots)
 */
async function propagateRawMaterialName(dbClient, { id, code, oldName, newName }) {
  const db = dbClient || prisma;
  if (!id || !newName || typeof newName !== 'string') {
    return { skipped: true };
  }

  const rmId = String(id).trim();
  const rmCode = code ? String(code).trim() : '';
  const prevName = oldName ? String(oldName).trim() : '';
  const targetName = newName.trim();
  const idPatterns = [rmId, rmCode].filter(Boolean);

  const summary = {
    rawMaterialPO: 0,
    inventoryBatch: 0,
    grnReceiveItem: 0,
    grnLabTestResult: 0,
    rmQuotationItems: 0,
    purchaseReturn: 0,
    productionTemplateLines: 0,
    customerOrderItems: 0,
    productionBatchRmVariance: { updatedRows: 0, updatedFields: 0 },
    productionBatchMouldAllocations: { updatedRows: 0, updatedFields: 0 },
    productionBatchDayOutputs: { updatedRows: 0, updatedFields: 0 },
    productionBatchAllocation: { updatedRows: 0, updatedFields: 0 }
  };

  // 1. RawMaterialPO (header name + items JSON)
  const allPOs = await db.rawMaterialPO.findMany({
    select: { id: true, rmId: true, name: true, items: true }
  });
  for (const po of allPOs) {
    let poNeedsUpdate = false;
    let nextPoName = po.name;
    const isHeaderMatch =
      po.rmId === rmId ||
      (rmCode && po.rmId === rmCode) ||
      (!po.rmId && prevName && normalizeText(po.name) === normalizeText(prevName));
    if (isHeaderMatch && po.name !== targetName) {
      nextPoName = targetName;
      poNeedsUpdate = true;
    }

    let nextPoItems = po.items;
    if (Array.isArray(po.items)) {
      const res = replaceRmNamesInJson(
        po.items,
        { rmId, rmCode, oldName: prevName, newName: targetName },
        { allowCodeFallback: true, allowLegacyObjectId: true, allowNameFallback: Boolean(prevName) }
      );
      if (res.changed) {
        assertOnlyRmNameKeysChanged(po.items, res.value, `RawMaterialPO.items[${po.id}]`);
        nextPoItems = res.value;
        poNeedsUpdate = true;
      }
    }

    if (poNeedsUpdate) {
      await db.$executeRawUnsafe(
        `UPDATE "RawMaterialPO" SET "name" = $1, "items" = $2::jsonb WHERE "id" = $3`,
        nextPoName,
        JSON.stringify(nextPoItems),
        po.id
      );
      summary.rawMaterialPO += 1;
    }
  }

  // 2. InventoryBatch (strict ID/code match)
  summary.inventoryBatch = await db.$executeRawUnsafe(
    `UPDATE "InventoryBatch"
     SET "rawMaterialName" = $1
     WHERE ("rawMaterialId" = $2 OR ($3 <> '' AND "rawMaterialId" = $3))
       AND "rawMaterialName" IS DISTINCT FROM $1`,
    targetName, rmId, rmCode
  );

  // 3. GRNReceiveItem (strict ID/code match)
  summary.grnReceiveItem = await db.$executeRawUnsafe(
    `UPDATE "GRNReceiveItem"
     SET "rmName" = $1
     WHERE ("rmId" = $2 OR ($3 <> '' AND "rmId" = $3))
       AND "rmName" IS DISTINCT FROM $1`,
    targetName, rmId, rmCode
  );

  // 4. GRNLabTestResult (strict ID/code match)
  summary.grnLabTestResult = await db.$executeRawUnsafe(
    `UPDATE "GRNLabTestResult"
     SET "rmName" = $1
     WHERE ("rmId" = $2 OR ($3 <> '' AND "rmId" = $3))
       AND "rmName" IS DISTINCT FROM $1`,
    targetName, rmId, rmCode
  );

  // 5. rm_quotation_items (strict ID/code match)
  summary.rmQuotationItems = await db.$executeRawUnsafe(
    `UPDATE "rm_quotation_items"
     SET "material_name" = $1
     WHERE ("material_id" = $2 OR ($3 <> '' AND "material_code" = $3))
       AND "material_name" IS DISTINCT FROM $1`,
    targetName, rmId, rmCode
  );

  // 6. PurchaseReturn.items JSON (strict ID/code match)
  const prRes = await syncJsonColumnById(db, {
    table: 'PurchaseReturn',
    jsonCol: 'items',
    idPatternParams: idPatterns,
    transform: (payload) => replaceRmNamesInJson(
      payload,
      { rmId, rmCode, oldName: prevName, newName: targetName },
      { allowCodeFallback: false }
    )
  });
  summary.purchaseReturn = prRes.updatedRows;

  // 7. production_template_lines (strict FK match)
  summary.productionTemplateLines = await db.$executeRawUnsafe(
    `UPDATE "production_template_lines"
     SET "raw_material_name" = $1
     WHERE "raw_material_id" = $2
       AND "raw_material_name" IS DISTINCT FROM $1`,
    targetName, rmId
  );

  // 8. customer_order_items (ONLY rows linked by raw_material_id FK)
  summary.customerOrderItems = await db.$executeRawUnsafe(
    `UPDATE "customer_order_items"
     SET "product_name" = $1
     WHERE "raw_material_id" = $2
       AND "product_name" IS DISTINCT FROM $1`,
    targetName, rmId
  );

  // 9. production_batches.rm_variance JSONB (strict ID/code match)
  summary.productionBatchRmVariance = await syncJsonColumnById(db, {
    table: 'production_batches',
    jsonCol: 'rm_variance',
    idPatternParams: idPatterns,
    transform: (payload) => replaceRmNamesInJson(
      payload,
      { rmId, rmCode, oldName: prevName, newName: targetName },
      { allowCodeFallback: false }
    )
  });

  // 10. production_batches.mould_allocations JSONB (strict ID match — covers completed batches)
  summary.productionBatchMouldAllocations = await syncJsonColumnById(db, {
    table: 'production_batches',
    jsonCol: 'mould_allocations',
    idPatternParams: [rmId],
    transform: (payload) => replaceRmNamesInJson(
      payload,
      { rmId, rmCode, oldName: prevName, newName: targetName },
      { allowCodeFallback: false }
    )
  });

  // 11. production_batch_day_outputs.product_rms JSONB (strict ID match — covers completed day outputs)
  summary.productionBatchDayOutputs = await syncJsonColumnById(db, {
    table: 'production_batch_day_outputs',
    idCast: '::uuid',
    jsonCol: 'product_rms',
    idPatternParams: [rmId],
    transform: (payload) => replaceRmNamesInJson(
      payload,
      { rmId, rmCode, oldName: prevName, newName: targetName },
      { allowCodeFallback: false }
    )
  });

  // 12. production_batch_allocation.product_rms JSONB (strict ID match — covers completed allocations)
  summary.productionBatchAllocation = await syncJsonColumnById(db, {
    table: 'production_batch_allocation',
    idCast: '::uuid',
    jsonCol: 'product_rms',
    idPatternParams: [rmId],
    transform: (payload) => replaceRmNamesInJson(
      payload,
      { rmId, rmCode, oldName: prevName, newName: targetName },
      { allowCodeFallback: false }
    )
  });

  return summary;
}

module.exports = {
  RM_ID_KEYS,
  RM_CODE_KEYS,
  RM_NAME_KEYS,
  replaceRmNamesInJson,
  replaceRmNamesInJsonByMap,
  assertOnlyRmNameKeysChanged,
  propagateRawMaterialName
};
