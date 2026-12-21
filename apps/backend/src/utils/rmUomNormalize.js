/**
 * Shared Raw Material UOM normalization utilities.
 * Ensures every production allocation, lot deduction, RM stock ledger calculation,
 * material history lookup, and consumption report converts alternate-UOM entries
 * (e.g. gm -> Kg, ml -> Liter, or Liter -> ml) consistently to Master Base UOM.
 */

const SMALL_UOMS = new Set([
  'gm', 'g', 'grm', 'grms', 'gram', 'grams', 'gms',
  'ml', 'mls', 'milliliter', 'milliliters', 'millilitre', 'millilitres'
]);

const LARGE_UOMS = new Set([
  'kg', 'kgs', 'kilogram', 'kilograms', 'kilo', 'kilos',
  'l', 'lt', 'ltr', 'ltrs', 'liter', 'liters', 'litre', 'litres'
]);

function normalizeUomToken(uom) {
  return String(uom || '').trim().toLowerCase();
}

function canonicalUomGroup(uom) {
  const tok = normalizeUomToken(uom);
  if (tok === 'pc' || tok === 'pcs' || tok === 'piece' || tok === 'pieces') return 'pcs';
  return tok;
}

function uomTokensEqual(a, b) {
  const na = canonicalUomGroup(a);
  const nb = canonicalUomGroup(b);
  return Boolean(na && nb && na === nb);
}

function isSmallUom(uom) {
  return SMALL_UOMS.has(normalizeUomToken(uom));
}

function isLargeUom(uom) {
  return LARGE_UOMS.has(normalizeUomToken(uom));
}

function extractConfiguredGtOneFactor(rmMeta, explicitFactor = null) {
  const ratioFromQty = (Number(rmMeta?.baseUomQty) > 0 && Number(rmMeta?.alternateUomQty) > 0)
    ? (Number(rmMeta.alternateUomQty) / Number(rmMeta.baseUomQty))
    : 0;
  const candidates = [explicitFactor, rmMeta?.conversionFactor, ratioFromQty];
  for (const cand of candidates) {
    let f = Number(cand || 0);
    if (!Number.isFinite(f) || f <= 0) continue;
    if (f > 0 && f < 1) f = Math.round(1 / f);
    if (f > 1) return f;
  }
  return 0;
}

/**
 * Resolves the positive conversion factor between base UOM and alternate UOM.
 * Handles reciprocal/decimal factors (e.g. 0.001 -> 1000) and defaults to 1000
 * when converting between small (gm/ml) and large (kg/L) families.
 */
function resolveEffectiveFactor(rmMeta, explicitFactor = null) {
  return extractConfiguredGtOneFactor(rmMeta, explicitFactor) || 1000;
}

/**
 * Resolves whether `fromUom` scales relative to `baseUom` (divide, multiply, or 1:1).
 * Handles both metric small<->large families (gm<->kg, ml<->L) and configured
 * alternate UOM pairs such as kg<->pcs (e.g. 1 kg = 600 pcs).
 */
function resolveScaleRelation(fromUom, baseUom, rmMeta = null, explicitFactor = null) {
  const fromNorm = normalizeUomToken(fromUom);
  const baseNorm = normalizeUomToken(baseUom !== undefined ? baseUom : rmMeta?.unitId);
  const altNorm = normalizeUomToken(rmMeta?.alternateUom);

  if (!fromNorm || !baseNorm || uomTokensEqual(fromNorm, baseNorm)) {
    return { direction: 'none', factor: 1 };
  }

  // Same-family metric aliases (e.g. 'L' vs 'Ltr', 'gm' vs 'g') remain 1:1
  if (isLargeUom(fromNorm) && isLargeUom(baseNorm)) return { direction: 'none', factor: 1 };
  if (isSmallUom(fromNorm) && isSmallUom(baseNorm)) return { direction: 'none', factor: 1 };

  if (isLargeUom(baseNorm) && isSmallUom(fromNorm)) {
    return { direction: 'divide', factor: resolveEffectiveFactor(rmMeta, explicitFactor) };
  }
  if (isSmallUom(baseNorm) && isLargeUom(fromNorm)) {
    return { direction: 'multiply', factor: resolveEffectiveFactor(rmMeta, explicitFactor) };
  }

  const configuredFactor = extractConfiguredGtOneFactor(rmMeta, explicitFactor);
  if (configuredFactor > 1 && ((altNorm && uomTokensEqual(fromNorm, altNorm)) || (!altNorm && Number(explicitFactor) > 1))) {
    return { direction: 'divide', factor: configuredFactor };
  }

  return { direction: 'none', factor: 1 };
}

/**
 * Converts a numeric quantity from `fromUom` into `rmMeta.unitId` (base UOM).
 */
function normalizeQtyToBaseUom(rawQty, fromUom, rmMeta, explicitFactor = null) {
  const qty = Number(rawQty || 0);
  if (!Number.isFinite(qty) || qty <= 0) return 0;

  const rel = resolveScaleRelation(fromUom, rmMeta?.unitId, rmMeta, explicitFactor);
  if (rel.direction === 'divide') {
    return Number((qty / rel.factor).toFixed(6));
  }
  if (rel.direction === 'multiply') {
    return Number((qty * rel.factor).toFixed(4));
  }
  return qty;
}

/**
 * Resolves the canonical Base UOM quantity for a single allocated lot entry (`ab`)
 * inside `product_rms[].allocatedBatches`, guarding against legacy records where
 * `ab.allocatedQty` stored the alternate-UOM figure (e.g. 300 gm or 44 pcs) alongside base `ab.uom` ('Kg').
 */
function resolveAllocatedLotBaseQty(ab, prm = {}, rmMeta = null) {
  if (!ab) return 0;
  const abRawQty = Number(ab.allocatedQty ?? ab.qty ?? 0);
  if (!Number.isFinite(abRawQty) || abRawQty <= 0) return 0;

  const baseFromPrm = prm.primaryUom || prm.unitId || ab.uom;
  const inferredAlt = prm.alternateUom || prm.altUom || (
    Number(prm.conversionFactor) > 1 && prm.uom && !uomTokensEqual(prm.uom, baseFromPrm)
      ? prm.uom
      : null
  );
  const effectiveMeta = rmMeta
    ? {
        ...rmMeta,
        alternateUom: rmMeta.alternateUom || inferredAlt,
        conversionFactor: rmMeta.conversionFactor || prm.conversionFactor
      }
    : {
        unitId: baseFromPrm,
        alternateUom: inferredAlt,
        conversionFactor: prm.conversionFactor
      };
  const baseNorm = normalizeUomToken(effectiveMeta.unitId);
  const prmUomNorm = normalizeUomToken(prm.uom || prm.selectedUom);
  const abUomNorm = normalizeUomToken(ab.uom);

  // Direct conversion when lot itself specifies a non-base UOM (e.g. ab.uom = 'gm' or 'pcs', base = 'Kg')
  const abRel = resolveScaleRelation(abUomNorm, baseNorm, effectiveMeta, prm.conversionFactor);
  if (abRel.direction !== 'none') {
    return normalizeQtyToBaseUom(abRawQty, abUomNorm, effectiveMeta, prm.conversionFactor);
  }

  // Legacy corruption guard: line is entered in Alt UOM (e.g. 300 gm -> 0.3 Kg, or 44 pcs -> 0.073333 Kg)
  // while lot `ab.uom` was stored as Base UOM ('Kg') with `ab.allocatedQty = 300` / `44`.
  const lineRawQty = Number(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
  const prmRel = resolveScaleRelation(prmUomNorm, baseNorm, effectiveMeta, prm.conversionFactor);
  const matchesAltQty = (
    (ab.allocatedAltQty && Math.abs(abRawQty - Number(ab.allocatedAltQty)) <= 0.001) ||
    (lineRawQty > 0 && Math.abs(abRawQty - lineRawQty) <= 0.001)
  );

  if (prmRel.direction === 'divide' && prmRel.factor > 1) {
    const expectedLineBase = prm.baseTakenQty && Number(prm.baseTakenQty) > 0
      ? Number(prm.baseTakenQty)
      : Number((lineRawQty / prmRel.factor).toFixed(6));
    if (matchesAltQty && expectedLineBase > 0 && Math.abs((abRawQty / prmRel.factor) - expectedLineBase) <= Math.max(0.005, expectedLineBase * 0.1)) {
      return Number((abRawQty / prmRel.factor).toFixed(6));
    }
  } else if (prmRel.direction === 'multiply' && prmRel.factor > 1) {
    const expectedLineBase = prm.baseTakenQty && Number(prm.baseTakenQty) > 0
      ? Number(prm.baseTakenQty)
      : Number((lineRawQty * prmRel.factor).toFixed(4));
    if (matchesAltQty && expectedLineBase > 0 && Math.abs((abRawQty * prmRel.factor) - expectedLineBase) <= Math.max(0.1, expectedLineBase * 0.1)) {
      return Number((abRawQty * prmRel.factor).toFixed(4));
    }
  }

  // Fallback: if lot had no UOM at all, normalize using prm.uom
  if (!abUomNorm && prmUomNorm) {
    return normalizeQtyToBaseUom(abRawQty, prmUomNorm, effectiveMeta, prm.conversionFactor);
  }

  return abRawQty;
}

/**
 * Resolves the canonical Base UOM quantity for a `product_rms` line (`prm`),
 * prioritizing properly normalized allocated lots and line UOM conversion.
 */
function resolveProductRmBaseQty(prm, rmMeta = null) {
  if (!prm) return 0;
  const baseFromPrm = prm.primaryUom || prm.unitId;
  const inferredAlt = prm.alternateUom || prm.altUom || (
    Number(prm.conversionFactor) > 1 && prm.uom && !uomTokensEqual(prm.uom, baseFromPrm)
      ? prm.uom
      : null
  );
  const effectiveMeta = rmMeta
    ? {
        ...rmMeta,
        alternateUom: rmMeta.alternateUom || inferredAlt,
        conversionFactor: rmMeta.conversionFactor || prm.conversionFactor
      }
    : {
        unitId: baseFromPrm,
        alternateUom: inferredAlt,
        conversionFactor: prm.conversionFactor
      };
  const lineRawQty = Number(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
  const lineNormQty = normalizeQtyToBaseUom(
    lineRawQty,
    prm.uom || prm.selectedUom || prm.primaryUom,
    effectiveMeta,
    prm.conversionFactor
  );

  if (Array.isArray(prm.allocatedBatches) && prm.allocatedBatches.length > 0) {
    const sumLots = prm.allocatedBatches.reduce(
      (sum, ab) => sum + resolveAllocatedLotBaseQty(ab, prm, effectiveMeta),
      0
    );
    if (sumLots > 0) {
      return Number(sumLots.toFixed(6));
    }
  }

  const explicitBase = Number(prm.baseTakenQty ?? prm.baseRequiredQty ?? 0);
  if (explicitBase > 0) {
    // Trust explicit base only if consistent with lineNormQty (or lineNormQty is unavailable)
    if (lineNormQty <= 0 || Math.abs(explicitBase - lineNormQty) <= Math.max(0.005, explicitBase * 0.05)) {
      return Number(explicitBase.toFixed(6));
    }
  }

  return Number(lineNormQty.toFixed(6));
}

/**
 * Deterministically normalizes a stored `productionBatchRMUsage` quantity (`requiredQty` or `actualUsedQty`)
 * to Master Base UOM without fragile magnitude thresholds (like >= 50).
 */
function resolveUsageQtyToBase(rawQty, usageRow, rmMeta, siblingReqQty = 0) {
  const qty = Number(rawQty || 0);
  if (!Number.isFinite(qty) || qty <= 0) return 0;

  const baseNorm = normalizeUomToken(rmMeta?.unitId);
  const selNorm = normalizeUomToken(usageRow?.selectedUom || usageRow?.uom);
  const effectiveMeta = rmMeta
    ? {
        ...rmMeta,
        alternateUom: rmMeta.alternateUom || (Number(usageRow?.conversionFactorUsed) > 1 ? selNorm : undefined)
      }
    : { alternateUom: Number(usageRow?.conversionFactorUsed) > 1 ? selNorm : undefined };
  const rel = resolveScaleRelation(selNorm, baseNorm, effectiveMeta, usageRow?.conversionFactorUsed);
  const factor = rel.factor;
  const inputQty = Number(usageRow?.inputQty || 0);

  if (rel.direction === 'divide' && factor > 1) {
    if (inputQty > 0) {
      // If qty was already converted (e.g. 0.3 vs inputQty 300), keep 0.3; if stored un-converted (300 === 300), divide
      if (Math.abs(qty - inputQty) <= 0.001 && Math.abs(qty - (inputQty / factor)) > 0.001) {
        return Number((qty / factor).toFixed(6));
      }
      if (Math.abs(qty - (inputQty / factor)) <= 0.01) {
        return qty;
      }
    }
    // If comparing against an already-normalized sibling reqQty and qty looks un-converted
    if (siblingReqQty > 0 && qty >= siblingReqQty * Math.min(factor * 0.1, 10)) {
      return Number((qty / factor).toFixed(6));
    }
  } else if (rel.direction === 'multiply' && factor > 1) {
    if (inputQty > 0) {
      if (Math.abs(qty - inputQty) <= 0.001 && Math.abs(qty - (inputQty * factor)) > 0.01) {
        return Number((qty * factor).toFixed(4));
      }
      if (Math.abs(qty - (inputQty * factor)) <= 0.1) {
        return qty;
      }
    }
  }

  return qty;
}

/**
 * Resolves the conversion factor only when `fromUom` genuinely differs by scale
 * from `rmMeta.unitId` (e.g. small <-> large unit families or configured alternate UOM).
 * Same-scale count/display units (e.g. 'pcs' vs 'Nos') return 1 instead of 1000.
 */
function resolveConversionFactorForPair(rmMeta, fromUom, explicitFactor = null) {
  const rel = resolveScaleRelation(fromUom, rmMeta?.unitId, rmMeta, explicitFactor);
  return rel.direction === 'none' ? 1 : rel.factor;
}

/**
 * Enriches a stored `product_rms` line (`prm`) with live Raw Material catalog
 * UOM & conversion metadata (`unitId`/`unitAbbreviation`, `hasAlternateUom`,
 * `alternateUom`, `conversionFactor`, `ratePerUnit`) without erasing valid
 * historical quantities, while repairing corrupted alt-UOM rates/baseTakenQty.
 */
function enrichProductRmWithMaster(prm, master = null) {
  if (!prm || typeof prm !== 'object') return prm;

  const isUuidTok = (v) => typeof v === 'string' && /^[0-9a-fA-F-]{32,36}$/.test(v.trim());
  const masterUomRel = Array.isArray(master?.uoms) && master.uoms.length > 0 ? master.uoms[0] : null;
  const masterBaseUom = master
    ? String(
        masterUomRel?.abbreviation ||
        masterUomRel?.name ||
        master.unit?.abbreviation ||
        master.unit_abbr ||
        master.unit?.name ||
        master.unit_name ||
        (!isUuidTok(master.unitId) ? master.unitId : '') ||
        (!isUuidTok(master.consumptionUnit) ? master.consumptionUnit : '') ||
        ''
      ).trim()
    : '';
  const baseUom = masterBaseUom || String(prm.primaryUom || (!isUuidTok(prm.unitId) ? prm.unitId : '') || prm.uom || 'kg').trim();
  const hasAlt = master !== null
    ? Boolean(master.hasAlternateUom ?? master.has_alternate_uom)
    : Boolean(prm.hasAlternateUom);
  const masterAltUom = master
    ? String(master.alternateUom ?? master.alternate_uom ?? '').trim()
    : String(prm.alternateUom || '').trim();
  const altUom = hasAlt ? (masterAltUom || prm.alternateUom || null) : null;

  const metaForFactor = master
    ? {
        conversionFactor: master.conversionFactor ?? master.conversion_factor,
        baseUomQty: master.baseUomQty ?? master.base_uom_qty,
        alternateUomQty: master.alternateUomQty ?? master.alternate_uom_qty
      }
    : prm;
  const masterRatioFactor = master ? extractConfiguredGtOneFactor(metaForFactor) : 0;
  const liveFactor = hasAlt
    ? (masterRatioFactor || extractConfiguredGtOneFactor(metaForFactor, prm.conversionFactor) || 1)
    : 1;

  const liveBaseRate = (master && master.ratePerUnit !== undefined && master.ratePerUnit !== null)
    ? Number(master.ratePerUnit)
    : ((master && master.rate_per_unit !== undefined && master.rate_per_unit !== null)
        ? Number(master.rate_per_unit)
        : Number(prm.baseRatePerUnit ?? prm.unitRate ?? prm.rate ?? 0));

  const currentUom = String(prm.uom || prm.selectedUom || baseUom).trim();
  const liveMeta = {
    unitId: baseUom,
    alternateUom: altUom,
    conversionFactor: liveFactor,
    baseUomQty: Number(master?.baseUomQty ?? master?.base_uom_qty ?? prm.baseUomQty ?? 1) || 1,
    alternateUomQty: Number(master?.alternateUomQty ?? master?.alternate_uom_qty ?? prm.alternateUomQty ?? liveFactor) || liveFactor
  };

  const rel = resolveScaleRelation(currentUom, baseUom, liveMeta, liveFactor > 1 ? liveFactor : prm.conversionFactor);
  const isAltEntry = rel.direction !== 'none';
  let finalUom = currentUom || baseUom;
  let finalHasAlt = hasAlt;
  let finalAltUom = altUom;
  let finalFactor = liveFactor;
  let takenQty = Number(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
  let baseTakenQty = isAltEntry
    ? normalizeQtyToBaseUom(takenQty, currentUom, liveMeta, rel.factor)
    : takenQty;

  const allocList = Array.isArray(prm.allocatedBatches) ? prm.allocatedBatches : [];
  const lotSumBase = allocList.reduce(
    (sum, ab) => sum + resolveAllocatedLotBaseQty(ab, prm, liveMeta),
    0
  );
  const lotAmtSum = allocList.reduce((sum, ab) => {
    const abBase = resolveAllocatedLotBaseQty(ab, prm, liveMeta);
    const abRate = Number(ab.unitRate ?? ab.rate ?? 0);
    return sum + (abRate > 0 ? abBase * abRate : Number(ab.allocatedAmount || 0));
  }, 0);
  const lotBlendedBaseRate = (lotSumBase > 0 && lotAmtSum > 0)
    ? Number((lotAmtSum / lotSumBase).toFixed(4))
    : 0;

  let effectiveUnitRate = Number(prm.unitRate ?? prm.rate ?? liveBaseRate ?? 0);
  let effectiveAltRate = prm.altRate !== undefined && prm.altRate !== null ? Number(prm.altRate) : null;
  const trustedLotBaseRate = (lotBlendedBaseRate > 0 && (liveBaseRate <= 0 || lotBlendedBaseRate >= liveBaseRate * 0.25))
    ? lotBlendedBaseRate
    : 0;
  const effectiveBaseRef = trustedLotBaseRate > 0 ? trustedLotBaseRate : liveBaseRate;
  const expectedAltRate = rel.factor > 1
    ? (rel.direction === 'multiply'
        ? Number((effectiveBaseRef * rel.factor).toFixed(4))
        : Number((effectiveBaseRef / rel.factor).toFixed(4)))
    : effectiveBaseRef;

  const priorFactor = extractConfiguredGtOneFactor(prm) || 1;
  const priorBaseRef = Number(prm.baseRatePerUnit || prm.baseRate || effectiveBaseRef || 0);
  const oldDerivedAltRate = (priorFactor > 1 && priorBaseRef > 0)
    ? (rel.direction === 'multiply'
        ? Number((priorBaseRef * priorFactor).toFixed(4))
        : Number((priorBaseRef / priorFactor).toFixed(4)))
    : 0;

  let finalIsAltEntry = isAltEntry;
  if (master !== null && !hasAlt && isAltEntry && rel.factor > 1) {
    // Master explicitly disabled alternate UOM: canonicalize legacy sub-unit rows (e.g. 200 gm -> 0.2 kg)
    // back to base UOM so reopen/edit never swaps 'gm' -> 'kg' without scaling qty & rate.
    finalUom = baseUom;
    takenQty = Number(baseTakenQty.toFixed(6));
    finalIsAltEntry = false;
    finalFactor = 1;
    effectiveUnitRate = trustedLotBaseRate > 0
      ? trustedLotBaseRate
      : (rel.direction === 'divide' && effectiveUnitRate > 0 && effectiveUnitRate < (liveBaseRate || Number.MAX_VALUE) / 2
          ? Number((effectiveUnitRate * rel.factor).toFixed(4))
          : (liveBaseRate > 0 ? liveBaseRate : effectiveUnitRate));
    effectiveAltRate = effectiveUnitRate;
  } else if (finalIsAltEntry && rel.factor > 1 && effectiveBaseRef > 0) {
    // Repair legacy saved rows where unitRate was accidentally left at full Base rate (e.g. ₹295 instead of ₹0.4917/pcs)
    // and resync when live master conversion factor changes while rate tracks the prior derived rate.
    const looksUnscaledBaseRate = rel.direction === 'divide'
      && Math.abs(effectiveUnitRate - effectiveBaseRef) <= Math.max(0.05, effectiveBaseRef * 0.05)
      && effectiveBaseRef > expectedAltRate * 1.5;
    const factorChangedOnMasterRate = master !== null
      && priorFactor > 1
      && Math.abs(rel.factor - priorFactor) > 0.01
      && oldDerivedAltRate > 0
      && Math.abs(effectiveUnitRate - oldDerivedAltRate) <= Math.max(0.02, oldDerivedAltRate * 0.05);
    if (effectiveUnitRate <= 0 || looksUnscaledBaseRate || factorChangedOnMasterRate) {
      effectiveUnitRate = expectedAltRate;
    }
    effectiveAltRate = expectedAltRate;
  } else if (!finalIsAltEntry) {
    // Guard against rows where uom snapped from sub-unit -> kg while takenQty stayed 1000x inflated vs lot base qty
    if (lotSumBase > 0 && takenQty > lotSumBase * 10 && liveBaseRate > 0 && effectiveUnitRate > 0 && effectiveUnitRate < liveBaseRate / 10) {
      takenQty = Number(lotSumBase.toFixed(6));
      baseTakenQty = takenQty;
      effectiveUnitRate = lotBlendedBaseRate > 0 ? lotBlendedBaseRate : liveBaseRate;
    } else if (liveBaseRate > 0 && effectiveUnitRate <= 0) {
      effectiveUnitRate = liveBaseRate;
    }
  }

  const liveNamePatch = master?.name
    ? {
        ...(Object.prototype.hasOwnProperty.call(prm, 'rmName') ? { rmName: master.name } : {}),
        ...(Object.prototype.hasOwnProperty.call(prm, 'rawMaterialName') ? { rawMaterialName: master.name } : {})
      }
    : {};

  return {
    ...prm,
    ...liveNamePatch,
    primaryUom: baseUom,
    unitId: baseUom,
    hasAlternateUom: finalHasAlt,
    alternateUom: finalAltUom,
    conversionFactor: finalFactor,
    baseUomQty: liveMeta.baseUomQty,
    alternateUomQty: liveMeta.alternateUomQty,
    baseRatePerUnit: liveBaseRate,
    livePrimaryUom: baseUom,
    liveHasAlternateUom: finalHasAlt,
    liveAlternateUom: finalAltUom,
    liveConversionFactor: finalFactor,
    uom: finalUom,
    takenQty,
    qty: takenQty,
    requiredQty: takenQty,
    activeEntryMode: finalIsAltEntry ? 'ALT' : 'BASE',
    unitRate: effectiveUnitRate,
    altRate: effectiveAltRate !== null ? effectiveAltRate : (rel.factor > 1 ? expectedAltRate : effectiveUnitRate),
    baseTakenQty: Number(baseTakenQty.toFixed(6)),
    totalCost: Number((takenQty * effectiveUnitRate).toFixed(2))
  };
}

module.exports = {
  isSmallUom,
  isLargeUom,
  uomTokensEqual,
  resolveEffectiveFactor,
  resolveScaleRelation,
  resolveConversionFactorForPair,
  normalizeQtyToBaseUom,
  resolveAllocatedLotBaseQty,
  resolveProductRmBaseQty,
  resolveUsageQtyToBase,
  enrichProductRmWithMaster
};

