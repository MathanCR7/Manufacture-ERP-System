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

function isSmallUom(uom) {
  return SMALL_UOMS.has(normalizeUomToken(uom));
}

function isLargeUom(uom) {
  return LARGE_UOMS.has(normalizeUomToken(uom));
}

/**
 * Resolves the positive conversion factor between base UOM and alternate UOM.
 * Handles reciprocal/decimal factors (e.g. 0.001 -> 1000) and defaults to 1000
 * when converting between small (gm/ml) and large (kg/L) families.
 */
function resolveEffectiveFactor(rmMeta, explicitFactor = null) {
  const candidates = [explicitFactor, rmMeta?.conversionFactor];
  for (const cand of candidates) {
    let f = Number(cand || 0);
    if (!Number.isFinite(f) || f <= 0) continue;
    if (f > 0 && f < 1) f = Math.round(1 / f);
    if (f > 1) return f;
  }
  return 1000;
}

/**
 * Converts a numeric quantity from `fromUom` into `rmMeta.unitId` (base UOM).
 */
function normalizeQtyToBaseUom(rawQty, fromUom, rmMeta, explicitFactor = null) {
  const qty = Number(rawQty || 0);
  if (!Number.isFinite(qty) || qty <= 0) return 0;

  const fromNorm = normalizeUomToken(fromUom);
  const baseNorm = normalizeUomToken(rmMeta?.unitId);
  if (!fromNorm || !baseNorm || fromNorm === baseNorm) {
    return qty;
  }

  // Treat same-family aliases (e.g. 'kg' vs 'Kg' handled above, 'L' vs 'Ltr', 'gm' vs 'g') as 1:1
  if (isLargeUom(fromNorm) && isLargeUom(baseNorm)) return qty;
  if (isSmallUom(fromNorm) && isSmallUom(baseNorm)) return qty;

  const factor = resolveEffectiveFactor(rmMeta, explicitFactor);
  if (isLargeUom(baseNorm) && isSmallUom(fromNorm)) {
    return Number((qty / factor).toFixed(6));
  }
  if (isSmallUom(baseNorm) && isLargeUom(fromNorm)) {
    return Number((qty * factor).toFixed(4));
  }

  return qty;
}

/**
 * Resolves the canonical Base UOM quantity for a single allocated lot entry (`ab`)
 * inside `product_rms[].allocatedBatches`, guarding against legacy records where
 * `ab.allocatedQty` stored the alternate-UOM figure (e.g. 300) alongside base `ab.uom` ('Kg').
 */
function resolveAllocatedLotBaseQty(ab, prm = {}, rmMeta = null) {
  if (!ab) return 0;
  const abRawQty = Number(ab.allocatedQty ?? ab.qty ?? 0);
  if (!Number.isFinite(abRawQty) || abRawQty <= 0) return 0;

  const effectiveMeta = rmMeta || {
    unitId: prm.primaryUom || prm.unitId || ab.uom,
    conversionFactor: prm.conversionFactor
  };
  const baseNorm = normalizeUomToken(effectiveMeta.unitId);
  const prmUomNorm = normalizeUomToken(prm.uom || prm.selectedUom);
  const abUomNorm = normalizeUomToken(ab.uom);
  const factor = resolveEffectiveFactor(effectiveMeta, prm.conversionFactor);

  // Direct conversion when lot itself specifies a non-base UOM (e.g. ab.uom = 'gm', base = 'Kg')
  if (abUomNorm && baseNorm && ((isLargeUom(baseNorm) && isSmallUom(abUomNorm)) || (isSmallUom(baseNorm) && isLargeUom(abUomNorm)))) {
    return normalizeQtyToBaseUom(abRawQty, abUomNorm, effectiveMeta, prm.conversionFactor);
  }

  // Legacy corruption guard: line is entered in small Alt UOM (e.g. 300 gm -> 0.3 Kg)
  // while lot `ab.uom` was stored as Base UOM ('Kg') with `ab.allocatedQty = 300` (from UOM-toggle bug).
  const lineRawQty = Number(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
  const prmIsAltSmallToLarge = isLargeUom(baseNorm) && isSmallUom(prmUomNorm);
  const prmIsAltLargeToSmall = isSmallUom(baseNorm) && isLargeUom(prmUomNorm);

  if (prmIsAltSmallToLarge && factor > 1) {
    const expectedLineBase = prm.baseTakenQty && Number(prm.baseTakenQty) > 0
      ? Number(prm.baseTakenQty)
      : Number((lineRawQty / factor).toFixed(6));
    const matchesAltQty = (
      (ab.allocatedAltQty && Math.abs(abRawQty - Number(ab.allocatedAltQty)) <= 0.001) ||
      (lineRawQty > 0 && Math.abs(abRawQty - lineRawQty) <= 0.001)
    );
    // Only convert if abRawQty is unmistakably in the small UOM scale (~factor x expectedLineBase)
    if (matchesAltQty && expectedLineBase > 0 && Math.abs((abRawQty / factor) - expectedLineBase) <= Math.max(0.01, expectedLineBase * 0.1)) {
      return Number((abRawQty / factor).toFixed(6));
    }
  } else if (prmIsAltLargeToSmall && factor > 1) {
    const expectedLineBase = prm.baseTakenQty && Number(prm.baseTakenQty) > 0
      ? Number(prm.baseTakenQty)
      : Number((lineRawQty * factor).toFixed(4));
    const matchesAltQty = (
      (ab.allocatedAltQty && Math.abs(abRawQty - Number(ab.allocatedAltQty)) <= 0.001) ||
      (lineRawQty > 0 && Math.abs(abRawQty - lineRawQty) <= 0.001)
    );
    if (matchesAltQty && expectedLineBase > 0 && Math.abs((abRawQty * factor) - expectedLineBase) <= Math.max(0.1, expectedLineBase * 0.1)) {
      return Number((abRawQty * factor).toFixed(4));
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
  const effectiveMeta = rmMeta || {
    unitId: prm.primaryUom || prm.unitId,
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
    if (lineNormQty <= 0 || Math.abs(explicitBase - lineNormQty) <= Math.max(0.01, explicitBase * 0.05)) {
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
  const altNorm = normalizeUomToken(rmMeta?.alternateUom);
  const factor = resolveEffectiveFactor(rmMeta, usageRow?.conversionFactorUsed);
  const inputQty = Number(usageRow?.inputQty || 0);

  // If usage explicitly carries conversionFactorUsed > 1 AND rawQty still equals inputQty, normalize it
  const crossedSmallLarge = (
    (isLargeUom(baseNorm) && isSmallUom(selNorm)) ||
    (isLargeUom(baseNorm) && altNorm && selNorm === altNorm && isSmallUom(altNorm))
  );
  const crossedLargeSmall = (
    (isSmallUom(baseNorm) && isLargeUom(selNorm)) ||
    (isSmallUom(baseNorm) && altNorm && selNorm === altNorm && isLargeUom(altNorm))
  );

  if (crossedSmallLarge && factor > 1) {
    if (inputQty > 0) {
      // If qty was already converted (e.g. 0.3 vs inputQty 300), keep 0.3; if stored un-converted (300 === 300), divide
      if (Math.abs(qty - inputQty) <= 0.001 && Math.abs(qty - (inputQty / factor)) > 0.001) {
        return Number((qty / factor).toFixed(6));
      }
      if (Math.abs(qty - (inputQty / factor)) <= 0.01) {
        return qty;
      }
    }
    // If comparing against an already-normalized sibling reqQty and qty looks un-converted (~10x..1000x bigger)
    if (siblingReqQty > 0 && qty >= siblingReqQty * Math.min(factor * 0.1, 10)) {
      return Number((qty / factor).toFixed(6));
    }
  } else if (crossedLargeSmall && factor > 1) {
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
  const fromNorm = normalizeUomToken(fromUom);
  const baseNorm = normalizeUomToken(rmMeta?.unitId);
  const altNorm = normalizeUomToken(rmMeta?.alternateUom);

  if (!fromNorm || !baseNorm || fromNorm === baseNorm) {
    return 1;
  }
  if ((isLargeUom(baseNorm) && isSmallUom(fromNorm)) || (isSmallUom(baseNorm) && isLargeUom(fromNorm))) {
    return resolveEffectiveFactor(rmMeta, explicitFactor);
  }
  if (altNorm && fromNorm === altNorm) {
    for (const cand of [explicitFactor, rmMeta?.conversionFactor]) {
      let f = Number(cand || 0);
      if (!Number.isFinite(f) || f <= 0) continue;
      if (f > 0 && f < 1) f = Math.round(1 / f);
      if (f > 1) return f;
    }
  }
  return 1;
}

module.exports = {
  isSmallUom,
  isLargeUom,
  resolveEffectiveFactor,
  resolveConversionFactorForPair,
  normalizeQtyToBaseUom,
  resolveAllocatedLotBaseQty,
  resolveProductRmBaseQty,
  resolveUsageQtyToBase
};

