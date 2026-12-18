/**
 * Shared Production Calculation Engine (Frontend)
 * Matches backend productionCalculation.js 1:1
 */

export const EPSILON = 1e-6;

/**
 * Convert quantity from given UOM to milliliters (ml).
 * Formula:
 *  - ml: qty
 *  - l / litre / liter / '1': qty * 1000
 *  - g / gm / gram: qty / density
 *  - kg / kgs / kilogram: (qty * 1000) / density
 * 
 * @param {number} qty - Input quantity
 * @param {string|number} uom - Unit of measurement
 * @param {number} [density=1.0] - Density in g/ml (required for weight -> volume)
 * @returns {number} Quantity in milliliters
 */
export function toMl(qty, uom, density = 1.0) {
  const numQty = Number(qty);
  if (isNaN(numQty)) {
    throw new Error(`Invalid numeric quantity: ${qty}`);
  }
  if (uom === undefined || uom === null || uom === '') {
    // Default to litre/kg (1000ml per unit) if density is 1
    return numQty * 1000;
  }

  const d = Number(density) > 0 ? Number(density) : 1.0;
  const norm = String(uom).trim().toLowerCase();

  switch (norm) {
    case 'ml':
    case 'milliliter':
    case 'millilitre':
    case 'milliliters':
    case 'millilitres':
      return numQty;

    case '1':
    case 'l':
    case 'ltr':
    case 'liter':
    case 'litre':
    case 'liters':
    case 'litres':
      return numQty * 1000;

    case 'gallon':
    case 'gallons':
    case 'gal':
      return numQty * 2000;

    case 'g':
    case 'gm':
    case 'gms':
    case 'grm':
    case 'grms':
    case 'gram':
    case 'grams':
      return numQty / d;

    case 'kg':
    case 'kgs':
    case 'kilo':
    case 'kilogram':
    case 'kilograms':
      return (numQty * 1000) / d;

    case 'pcs':
    case 'pc':
    case 'piece':
    case 'pieces':
    case 'nos':
    case 'no':
    case 'box':
    case 'boxes':
    case 'pack':
    case 'packs':
    case 'roll':
    case 'rolls':
    case 'unit':
    case 'units':
      // Discrete packaging units do NOT contribute liquid mix volume
      return 0;

    default:
      if (norm.endsWith('ml')) return numQty;
      if (norm.endsWith('l') || norm.endsWith('ltr') || norm.endsWith('liter') || norm.endsWith('litre')) return numQty * 1000;
      if (norm.endsWith('kg')) return (numQty * 1000) / d;
      if (norm.endsWith('g') || norm.endsWith('gm') || norm.endsWith('grm') || norm.endsWith('gram') || norm.endsWith('grams')) return numQty / d;
      return (numQty * 1000) / d;
  }
}

/**
 * Format number to 2 decimal places with small epsilon rounding guard
 */
export function round2(num) {
  const n = Number(num);
  if (isNaN(n)) return 0;
  return Math.round((n + EPSILON) * 100) / 100;
}

/**
 * Format Indian currency / numbers (e.g., 1,23,265.00)
 */
export function formatIndian(num, decimals = 2) {
  const n = Number(num);
  if (isNaN(n) || !isFinite(n) || Math.abs(n) > 1e14) return '0.00';
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

/**
 * Calculate evaporation and post-merge totals
 */
export function calculateEvaporation({
  lines = [],
  evaporationPct = 5.0,
  mergeStage = 'After heating',
  evaporationApplied = true
}) {
  const pct = Math.max(0, Math.min(100, Number(evaporationPct) || 0));

  let totalBeforeEvapMl = 0;
  let evaporationBaseMl = 0;
  const processedLines = [];
  const warnings = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const available = Number(line.availableQty ?? line.available_qty ?? 0);
    const required = Number(line.requiredQty ?? line.required_qty ?? 0);
    let taken = Number(line.takenQty ?? line.taken_qty ?? 0);
    if (taken <= 0 && required > 0) {
      taken = required;
    }
    const density = Number(line.density || line.density_g_per_ml || 1.0);
    const uom = line.uom || line.selectedUom || line.baseUom || 'kg';
    const evaporates = Boolean(line.evaporates ?? line.evaporates_by_default ?? false);
    const merged = Boolean(line.merged ?? true);

    let lineTakenMl = 0;
    let lineRequiredMl = 0;
    let canConvert = true;
    let conversionError = null;

    try {
      lineTakenMl = toMl(taken, uom, density);
      lineRequiredMl = toMl(required, uom, density);
    } catch (err) {
      canConvert = false;
      conversionError = err.message;
      warnings.push({
        lineIndex: i,
        rawMaterialId: line.rawMaterialId || line.rmId,
        rawMaterialName: line.rawMaterialName || line.rmName || `Item #${i + 1}`,
        type: 'UNIT_CONVERSION_ERROR',
        message: err.message
      });
    }

    if (taken > available) {
      warnings.push({
        lineIndex: i,
        rawMaterialId: line.rawMaterialId || line.rmId,
        rawMaterialName: line.rawMaterialName || line.rmName || `Item #${i + 1}`,
        type: 'EXCEEDS_AVAILABLE',
        message: `Taken quantity (${taken} ${uom}) exceeds available warehouse stock (${available} ${uom}).`
      });
    }

    if (taken < 0 || available < 0 || required < 0) {
      warnings.push({
        lineIndex: i,
        rawMaterialId: line.rawMaterialId || line.rmId,
        rawMaterialName: line.rawMaterialName || line.rmName || `Item #${i + 1}`,
        type: 'NEGATIVE_QUANTITY',
        message: `Quantities cannot be negative.`
      });
    }

    const varianceMl = canConvert ? (lineTakenMl - lineRequiredMl) : 0;
    const remainingStock = available - taken;

    let linePostEvapMl = lineTakenMl;
    if (merged && canConvert) {
      totalBeforeEvapMl += lineTakenMl;
      if (evaporates) {
        evaporationBaseMl += lineTakenMl;
        const lineEvapLoss = evaporationApplied ? (lineTakenMl * (pct / 100)) : 0;
        linePostEvapMl = Math.max(0, lineTakenMl - lineEvapLoss);
      } else {
        linePostEvapMl = lineTakenMl;
      }
    }

    processedLines.push({
      ...line,
      rawMaterialId: line.rawMaterialId || line.rmId || line.raw_material_id,
      rawMaterialName: line.rawMaterialName || line.rmName || line.raw_material_name,
      uom,
      density,
      availableQty: available,
      requiredQty: required,
      takenQty: taken,
      takenMl: round2(lineTakenMl),
      takenMlAfterEvap: round2(linePostEvapMl),
      postEvapMl: round2(linePostEvapMl),
      requiredMl: round2(lineRequiredMl),
      varianceMl: round2(varianceMl),
      remainingStock: round2(remainingStock),
      evaporates,
      merged,
      canConvert,
      conversionError,
      isOverTaken: taken > available,
      isNegative: taken < 0 || available < 0 || required < 0
    });
  }

  const evaporatedMl = evaporationApplied ? (evaporationBaseMl * (pct / 100)) : 0;
  const mixAfterEvapMl = Math.max(0, totalBeforeEvapMl - evaporatedMl);

  return {
    mergeStage,
    evaporationPct: pct,
    evaporationApplied,
    totalBeforeEvapMl: round2(totalBeforeEvapMl),
    totalBeforeEvapL: round2(totalBeforeEvapMl / 1000),
    evaporationBaseMl: round2(evaporationBaseMl),
    evaporatedMl: round2(evaporatedMl),
    evaporatedL: round2(evaporatedMl / 1000),
    mixAfterEvapMl: round2(mixAfterEvapMl),
    mixAfterEvapL: round2(mixAfterEvapMl / 1000),
    lines: processedLines,
    warnings,
    hasWarnings: warnings.length > 0
  };
}

/**
 * Detect whether an item/material is a packaging/dry non-mix item
 * (e.g. sticks, poly covers, cups, cartons, labels, wrappers)
 */
export function isPackagingMaterial(item) {
  if (!item) return false;
  const name = String(item.rawMaterialName || item.rmName || item.name || item.printName || '').toLowerCase();
  const code = String(item.rawMaterialCode || item.rmCode || item.code || '').toLowerCase();
  const cat = String(item.category || item.categoryName || '').toLowerCase();
  const uom = String(item.uom || item.consumptionUnit || item.selectedUom || '').toLowerCase();

  // 1. Food Ingredients & Raw Materials are NEVER packaging materials (even if they contain words like 'cover' or 'dip' or 'pack')
  const foodKeywords = [
    'chocolate', 'choco', 'cocoa', 'dip', 'dark cover', 'compound', 'syrup', 'sauce',
    'paste', 'cream', 'butter', 'milk', 'sugar', 'flavor', 'flavour', 'essence',
    'color', 'colour', 'puree', 'fruit', 'nut', 'oil', 'powder', 'smp', 'stabilizer',
    'fat', 'cashew', 'almond', 'pista', 'mango', 'vanilla', 'strawberry', 'dates'
  ];
  if (foodKeywords.some(kw => name.includes(kw) || code.includes(kw) || cat.includes(kw))) {
    return false;
  }

  // 2. Packaging items: explicit packaging keywords or explicit packaging codes (e.g. rolls measured in kg, sticks, covers)
  const packagingKeywords = [
    'wooden stick', 'stick 144', 'stick 65', 'ice cream stick', 'poly cover', 'packing cover',
    'pouch', 'wrapper', 'carton', 'corrugated', 'outer box', 'packing roll', 'tape', 'seal',
    'spoon', 'liner', 'film 130', 'film 170', 'wrapper roll', 'roll 130', 'roll 170',
    'rm-00155', 'rm-00156', 'rm-00119', 'rm-00120', 'rm-00121', 'rm-stick-01'
  ];
  if (packagingKeywords.some(kw => name.includes(kw) || code.includes(kw))) {
    return true;
  }

  // 3. Packaging Category (unless food)
  if (cat.includes('pack') || cat.includes('box') || cat.includes('wrapper')) {
    return true;
  }

  // 4. Weight and volume UOMs (kg, g, l, ml) are NEVER packaging if not matched above
  const fluidWeightUoms = ['kg', 'kgs', 'kilo', 'kilogram', 'kilograms', 'g', 'gm', 'gms', 'gram', 'grams', 'l', 'ltr', 'liter', 'litre', 'liters', 'litres', 'ml', 'milliliter', 'tonne', 'ton'];
  if (fluidWeightUoms.includes(uom)) {
    return false;
  }

  // 5. Discrete packaging units where name indicates packing
  const discreteUoms = ['pcs', 'pc', 'piece', 'pieces', 'unit', 'units', 'roll', 'rolls', 'pkt', 'packet', 'bag', 'nos', 'case'];
  if (discreteUoms.includes(uom)) {
    if (['stick', 'poly', 'pack', 'box', 'cup', 'wrapper', 'carton', 'bag', 'roll', 'seal', 'spoon', 'pouch'].some(kw => name.includes(kw))) {
      return true;
    }
  }

  return false;
}

/**
 * Sequential Allocation of Finished Products
 * 
 * Each product consumes from the remaining mix left by the previous one.
 */
export function calculateAllocations({
  availableMixMl,
  totalMixMl,
  previousDaysAllocatedMl = 0,
  allocations = []
}) {
  const netPostEvapMixMl = Number(availableMixMl ?? totalMixMl ?? 0);
  const carryForwardUsedMl = Math.max(0, Number(previousDaysAllocatedMl || 0));
  const initialAvailable = Math.max(0, round2(netPostEvapMixMl - carryForwardUsedMl));
  let runningMixLeft = initialAvailable;
  let totalMixUsed = 0;
  const results = [];
  const errors = [];

  for (let i = 0; i < allocations.length; i++) {
    const item = allocations[i];
    const seq = item.seq ?? (i + 1);
    const useMould = item.useMould !== undefined ? Boolean(item.useMould) : true;
    const capacityMl = Number(item.capacityMl || item.capacity_ml || 0);
    const cavities = item.cavities !== undefined && item.cavities !== null 
      ? Number(item.cavities) 
      : (item.cavityCount ? Number(item.cavityCount) : (useMould ? 42 : 1));
    const trays = Number(item.trays || 0);
    const wasteMode = item.wasteMode || item.waste_mode || 'PERCENT';
    const wasteVal = Number(item.wasteValue ?? item.waste_value ?? 0);

    // Explicit allocated base mix (ml) from user or calculated from mould trays
    const allocatedBaseMl = Number(item.allocatedBaseMl ?? item.allocated_base_ml ?? 0);
    const mouldNominalSetMl = capacityMl * cavities;

    let mixUsedMl = 0;
    if (allocatedBaseMl > 0) {
      mixUsedMl = allocatedBaseMl;
    } else if (trays > 0 && mouldNominalSetMl > 0) {
      mixUsedMl = trays * mouldNominalSetMl;
    } else if (item.mixUsedMl || item.mix_used_ml) {
      mixUsedMl = Number(item.mixUsedMl || item.mix_used_ml || 0);
    }

    // Product-specific raw materials / essences added to this end product
    const productRms = Array.isArray(item.productRms) ? item.productRms : [];
    let addedRmVolumeMl = 0;
    for (const prm of productRms) {
      // Check if this item is marked to add to the liquid mix (defaults to false for packaging items)
      const shouldAdd = prm.addToMix !== undefined 
        ? Boolean(prm.addToMix) 
        : (prm.isLiquidMix !== undefined ? Boolean(prm.isLiquidMix) : !isPackagingMaterial(prm));
      if (!shouldAdd) continue;

      const prmQty = Number(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
      const prmUom = prm.uom || prm.selectedUom || 'ml';
      const prmDensity = Number(prm.density || 1.0);
      try {
        addedRmVolumeMl += toMl(prmQty, prmUom, prmDensity);
      } catch (_) {
        addedRmVolumeMl += prmQty;
      }
    }

    // Total product mix = base mix + added ingredients volume
    const productTotalMixMl = mixUsedMl + addedRmVolumeMl;

    let wasteMl = 0;
    if (wasteMode === 'PERCENT' || wasteMode === '%') {
      wasteMl = (productTotalMixMl * wasteVal) / 100;
    } else {
      wasteMl = trays > 0 ? (wasteVal * trays) : (wasteVal);
    }

    if (useMould) {
      if (capacityMl <= 0) {
        errors.push({
          seq,
          index: i,
          productId: item.productId,
          type: 'INVALID_CAPACITY',
          message: `Product #${seq}: Capacity per cavity/piece must be greater than 0.`
        });
      }

      if (cavities <= 0) {
        errors.push({
          seq,
          index: i,
          productId: item.productId,
          type: 'INVALID_CAVITIES',
          message: `Product #${seq}: Cavity count must be greater than 0.`
        });
      }
    }

    if (wasteMl > productTotalMixMl + EPSILON && productTotalMixMl > 0) {
      errors.push({
        seq,
        index: i,
        productId: item.productId,
        type: 'EXCESSIVE_WASTE',
        message: `Product #${seq}: Wastage (${round2(wasteMl)} ml) cannot exceed mix used (${round2(productTotalMixMl)} ml).`
      });
    }

    const usableMixMl = Math.max(0, productTotalMixMl - wasteMl);
    let goodPieces = 0;
    if (useMould && capacityMl > 0) {
      goodPieces = Math.floor((usableMixMl + EPSILON) / capacityMl);
    } else {
      // Bulk Storage Mode: Gallon, Liter, Tub, Can, or dynamic bulk capacity
      const bulkUom = String(item.bulkUom || item.uom || 'L').toLowerCase();
      const explicitBulkCapMl = Number(item.bulkUnitCapacityMl || 0);
      if (explicitBulkCapMl > 0) {
        goodPieces = round2(usableMixMl / explicitBulkCapMl);
      } else if (bulkUom.includes('can') || bulkUom.includes('20 l') || bulkUom.includes('20000')) {
        goodPieces = round2(usableMixMl / 20000);
      } else if (bulkUom.includes('tub') || bulkUom.includes('5 l') || bulkUom.includes('5000')) {
        goodPieces = round2(usableMixMl / 5000);
      } else if (bulkUom.includes('gallon') || bulkUom.includes('2,000') || bulkUom.includes('2000')) {
        goodPieces = round2(usableMixMl / 2000);
      } else if (bulkUom.includes('liter') || bulkUom.includes('1,000') || bulkUom.includes('1000') || bulkUom.includes('ltr') || bulkUom === 'l') {
        goodPieces = round2(usableMixMl / 1000);
      } else if (capacityMl > 0) {
        goodPieces = round2(usableMixMl / capacityMl);
      } else {
        goodPieces = round2(usableMixMl / 1000);
      }
    }

    const remainingAfter = runningMixLeft - mixUsedMl;
    totalMixUsed += mixUsedMl;

    if (remainingAfter < -EPSILON) {
      errors.push({
        seq,
        index: i,
        productId: item.productId,
        type: 'INSUFFICIENT_MIX',
        message: `Product #${seq}: Insufficient base mix. Demanded ${round2(mixUsedMl)} ml, but only ${round2(runningMixLeft)} ml remained.`
      });
    }

    const theoreticalGoodPieces = goodPieces;
    const effectiveGoodPieces = (item.actualYield !== undefined && item.actualYield !== null && item.actualYield !== '' && Number(item.actualYield) >= 0)
      ? Number(item.actualYield)
      : theoreticalGoodPieces;

    const hasExplicitNonPositiveYield = (
      item.actualYield !== undefined &&
      item.actualYield !== null &&
      String(item.actualYield).trim() !== '' &&
      Number(item.actualYield) <= 0
    );
    const hasExcessiveWaste = productTotalMixMl > 0 && wasteMl > productTotalMixMl + EPSILON;
    if (mixUsedMl > EPSILON && !hasExcessiveWaste && (hasExplicitNonPositiveYield || effectiveGoodPieces <= 0)) {
      errors.push({
        seq,
        index: i,
        productId: item.productId,
        type: 'ZERO_ACTUAL_YIELD',
        message: `Product #${seq}: Actual Yield must be greater than 0 when base mix (${round2(mixUsedMl)} ml) is allocated.`
      });
    }

    results.push({
      ...item,
      seq,
      useMould,
      capacityMl: round2(capacityMl),
      cavities,
      trays,
      nominalSetMl: round2(mouldNominalSetMl),
      allocatedBaseMl: round2(mixUsedMl),
      addedRmVolumeMl: round2(addedRmVolumeMl),
      productTotalMixMl: round2(productTotalMixMl),
      mixUsedMl: round2(mixUsedMl),
      mixRequiredMl: round2(mixUsedMl),
      mixUsedL: round2(mixUsedMl / 1000),
      wasteMode,
      wasteValue: wasteVal,
      wasteMl: round2(wasteMl),
      wasteL: round2(wasteMl / 1000),
      usableMixMl: round2(usableMixMl),
      theoreticalGoodPieces,
      goodPieces: effectiveGoodPieces,
      actualYield: (item.actualYield !== undefined && item.actualYield !== null && item.actualYield !== '') ? Number(item.actualYield) : null,
      productRms,
      mixLeftBeforeThisProduct: round2(runningMixLeft),
      mixLeftAfterThisProduct: round2(remainingAfter),
      mixRemainingAfterMl: round2(remainingAfter)
    });

    runningMixLeft = remainingAfter;
  }

  return {
    netPostEvapMixMl: round2(netPostEvapMixMl),
    previousDaysAllocatedMl: round2(carryForwardUsedMl),
    initialMixAvailableMl: round2(initialAvailable),
    totalMixAvailableMl: round2(initialAvailable),
    totalMixUsedMl: round2(totalMixUsed),
    remainingMixMl: round2(runningMixLeft),
    remainingMixAfterAllMl: round2(runningMixLeft),
    allocations: results,
    errors,
    isValid: errors.length === 0
  };
}

/**
 * Computes maximum whole trays that fit the remaining mix.
 * Supports both positional arguments: computeMaxTrays(remainingMix, cap, cav)
 * and object argument: computeMaxTrays({ availableMixMl, capacityMl, cavities, wasteMode, wasteValue })
 */
export function computeMaxTrays(param1, param2, param3) {
  let remainingMix = 0;
  let capacityMl = 50;
  let cavities = 1;
  let wasteMode = 'PERCENT';
  let wasteValue = 0;

  if (typeof param1 === 'object' && param1 !== null) {
    remainingMix = Number(param1.availableMixMl ?? param1.remainingMixMl ?? 0);
    capacityMl = Number(param1.capacityMl ?? 50);
    cavities = Number(param1.cavities ?? 1);
    wasteMode = param1.wasteMode || 'PERCENT';
    wasteValue = Number(param1.wasteValue ?? 0);
  } else {
    remainingMix = Number(param1 || 0);
    capacityMl = Number(param2 || 50);
    cavities = Number(param3 || 1);
  }

  const cap = capacityMl > 0 ? capacityMl : 50;
  const cav = cavities > 0 ? cavities : 1;
  const nominalSet = cap * cav;
  if (nominalSet <= 0 || remainingMix <= 0) return 0;

  let mixPerTray = nominalSet;
  if (wasteMode === 'PERCENT' || wasteMode === '%') {
    const wasteFactor = Math.min(0.9, Math.max(0, wasteValue / 100));
    mixPerTray = nominalSet / (1 - wasteFactor);
  } else if (wasteMode === 'ABSOLUTE' || wasteMode === 'ML' || wasteMode === 'FIXED_ML_PER_TRAY') {
    mixPerTray = nominalSet + wasteValue;
  }

  return Math.max(0, Math.floor((remainingMix + EPSILON) / mixPerTray));
}

/**
 * Universal UOM Sanitizer
 * Guarantees that raw database UUIDs or corrupt keys are never displayed to the user.
 * Resolves to human-readable units like 'pcs', 'liter', 'kg', 'box', etc.
 * 
 * @param {string|object} uom - Unit string or UOM object
 * @param {string} [defaultUom='pcs'] - Fallback unit if empty
 * @param {object} [itemContext=null] - Item metadata (product or RM) for contextual inference
 * @returns {string} Clean, human-readable UOM abbreviation
 */
export const KNOWN_UOM_UUIDS = {
  'fa6ef02e-a4e0-4e81-a90b-3763f8c11522': 'pcs',
  '2dd87ba9-bce6-4776-a152-42bb57a0cda7': 'Ltr',
  '4604e628-1255-4ee3-8550-d1a8a2a623e1': 'Ltr',
  '07fc030d-ade2-4810-b23b-797359c227f6': 'kg',
  '100b598f-ca0b-428f-8101-94fdfef318f5': 'pcs',
  'f6a4eaa6-b8a9-4b8e-a880-7cb941e012ef': 'g',
  '1b08c3ac-8df8-4b4b-87d4-43c439fc303d': 'ml'
};

export function formatCleanUom(uom, defaultUom = 'pcs', itemContext = null) {
  // If object with abbreviation or name passed
  if (uom && typeof uom === 'object') {
    if (uom.abbreviation && !/^[0-9a-fA-F-]{32,36}$/.test(String(uom.abbreviation).trim())) {
      return String(uom.abbreviation).trim();
    }
    if (uom.name && !/^[0-9a-fA-F-]{32,36}$/.test(String(uom.name).trim())) {
      return String(uom.name).trim();
    }
  }

  const raw = String(uom || '').trim();
  const lower = raw.toLowerCase();

  // Direct lookup of known UOM database UUIDs
  if (KNOWN_UOM_UUIDS[lower]) {
    return KNOWN_UOM_UUIDS[lower];
  }

  const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(raw) ||
                 /^[0-9a-fA-F-]{32,36}$/.test(raw);

  if (!raw || isUuid) {
    const cat = String(itemContext?.category || itemContext?.baseCategory || itemContext?.categoryName || '').toLowerCase();
    const name = String(itemContext?.name || itemContext?.productName || itemContext?.printName || '').toLowerCase();
    const code = String(itemContext?.code || itemContext?.systemCode || '').toLowerCase();

    // Volume / liquid goods
    if (cat.includes('gallon') || cat.includes('tub') || cat.includes('bulk') || 
        name.includes('gallon') || name.includes('litre') || name.includes('liter') ||
        code.startsWith('bg') || code.startsWith('fd') || code.startsWith('tb')) {
      return 'Ltr';
    }

    // Weight raw materials or ice creams sold by kg
    if (cat.includes('raw') || name.includes('powder') || name.includes('sugar') || 
        name.includes('smp') || name.includes('stabilizer') || name.includes('salt') ||
        name.includes('butter') || name.includes('fat')) {
      return 'kg';
    }

    // Single unit products (Stick, Popsicle, Bar, Cone, Matka, Cassataa)
    if (cat.includes('stick') || cat.includes('popsicle') || cat.includes('matka') || 
        cat.includes('cassat') || name.includes('stick') || name.includes('kulfi') ||
        code.startsWith('k') || code.startsWith('p') || code.startsWith('m')) {
      return 'pcs';
    }

    if (defaultUom && !/^[0-9a-fA-F-]{32,36}$/.test(String(defaultUom))) {
      return defaultUom;
    }
    return 'pcs';
  }

  // Normalization of common unit variations
  if (lower === 'pieces' || lower === 'piece' || lower === 'nos' || lower === 'no' || lower === 'unit' || lower === 'units') return 'pcs';
  if (lower === 'litres' || lower === 'litre' || lower === 'liters' || lower === 'liter' || lower === 'l' || lower === 'ltr') return 'Ltr';
  if (lower === 'kilograms' || lower === 'kilogram' || lower === 'kgs' || lower === 'kg') return 'kg';
  if (lower === 'grams' || lower === 'gram' || lower === 'grm' || lower === 'g') return 'g';
  if (lower === 'milliliters' || lower === 'millilitres' || lower === 'milliliter' || lower === 'millilitre' || lower === 'ml') return 'ml';
  if (lower === 'boxes' || lower === 'box') return 'box';
  if (lower === 'rolls' || lower === 'roll') return 'rolls';

  if (/^[0-9a-fA-F-]{32,36}$/.test(raw)) {
    return 'pcs';
  }

  return raw;
}

/**
 * Universal Category Resolver
 * Safely extracts human-readable category name from string or object metadata
 * 
 * @param {object|string} item
 * @returns {string} Clean category name
 */
export function resolveCategoryName(item) {
  if (!item) return '';
  if (typeof item === 'string') return item.trim();
  if (typeof item.category === 'string' && item.category.trim()) return item.category.trim();
  if (item.category && typeof item.category.name === 'string' && item.category.name.trim()) return item.category.name.trim();
  if (typeof item.categoryName === 'string' && item.categoryName.trim()) return item.categoryName.trim();
  if (typeof item.baseCategory === 'string' && item.baseCategory.trim()) return item.baseCategory.trim();
  if (item.product && typeof item.product === 'object') {
    const fromProd = resolveCategoryName(item.product);
    if (fromProd) return fromProd;
  }
  if (item.specifications && typeof item.specifications.group === 'string' && item.specifications.group.trim()) return item.specifications.group.trim();
  return '';
}

/**
 * Universal Subcategory Resolver
 * Safely extracts human-readable subcategory name from string or object metadata
 * 
 * @param {object|string} item
 * @returns {string} Clean subcategory name
 */
export function resolveSubcategoryName(item) {
  if (!item) return '';
  if (typeof item === 'string') return (item.trim() !== '-' ? item.trim() : '');
  if (typeof item.subcategory === 'string' && item.subcategory.trim() && item.subcategory.trim() !== '-') return item.subcategory.trim();
  if (typeof item.subCategory === 'string' && item.subCategory.trim() && item.subCategory.trim() !== '-') return item.subCategory.trim();
  if (item.subcategory && typeof item.subcategory.name === 'string' && item.subcategory.name.trim() && item.subcategory.name.trim() !== '-') return item.subcategory.name.trim();
  if (item.subCategory && typeof item.subCategory.name === 'string' && item.subCategory.name.trim() && item.subCategory.name.trim() !== '-') return item.subCategory.name.trim();
  if (typeof item.subCategoryName === 'string' && item.subCategoryName.trim() && item.subCategoryName.trim() !== '-') return item.subCategoryName.trim();
  if (typeof item.subcategoryName === 'string' && item.subcategoryName.trim() && item.subcategoryName.trim() !== '-') return item.subcategoryName.trim();
  if (item.product && typeof item.product === 'object') {
    const fromProd = resolveSubcategoryName(item.product);
    if (fromProd) return fromProd;
  }
  if (item.specifications && typeof item.specifications.category === 'string' && item.specifications.category.trim()) return item.specifications.category.trim();
  return '';
}

/**
 * Formats a quantity cleanly preserving exact non-integer decimals without rounding off
 * whole or fractional stock/output numbers (e.g. 3.5 -> "3.5", 126 -> "126").
 */
export function formatExactQty(num, maxDecimals = 4) {
  const n = Number(num || 0);
  if (!Number.isFinite(n)) return '0';
  const factor = 10 ** maxDecimals;
  const clean = Math.round((n + Number.EPSILON) * factor) / factor;
  return clean.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals
  });
}

/**
 * Formats an ml volume with nearby litre equivalent whenever >= 1000 ml (e.g., "3,200 ml / 3.2 ltr").
 */
export function formatMlWithLtr(mlVal, dec = 0, alwaysShowLtr = false) {
  const num = Number(mlVal || 0);
  const mlStr = dec === null || dec === 'exact'
    ? `${formatExactQty(num, 4)} ml`
    : `${formatIndian(num, dec)} ml`;
  if (alwaysShowLtr || Math.abs(num) >= 1000) {
    const ltr = Math.round((num / 1000) * 1000) / 1000;
    const decCount = alwaysShowLtr
      ? 2
      : (Number.isInteger(ltr) ? 0 : (Math.round(ltr * 10) === ltr * 10 ? 1 : (Math.round(ltr * 100) === ltr * 100 ? 2 : 3)));
    return `${mlStr} / ${formatIndian(ltr, decCount)} ltr`;
  }
  return mlStr;
}

/**
 * Formats any quantity+UOM pair; appends "/ X ltr" when UOM is ml and quantity >= 1000 ml.
 * When dec is null/omitted or 'exact', displays the exact unrounded quantity (e.g. "3.5 Gallon", "126 pcs").
 */
export function formatQtyWithLtr(qtyVal, uom = 'pcs', dec = null) {
  const num = Number(qtyVal || 0);
  const cleanUom = String(uom || 'pcs').trim();
  const isMl = /^(ml|mls|milliliter|millilitre|milliliters|millilitres)$/i.test(cleanUom);
  if (isMl && Math.abs(num) >= 1000) {
    return formatMlWithLtr(num, dec);
  }
  if (dec === null || dec === 'exact') {
    return `${formatExactQty(num, 4)} ${cleanUom}`.trim();
  }
  return `${formatIndian(num, dec)} ${cleanUom}`.trim();
}

/**
 * Allocates a monetary total across output items proportionally by allocated base-mix ml,
 * absorbing 2-decimal rounding remainder onto the last positive-mix item (or final item).
 */
export function allocateAmountByMixVolume(items = [], totalAmount = 0) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const roundedTotal = round2(Number(totalAmount || 0));
  if (roundedTotal <= 0) return items.map(() => 0);

  const mixes = items.map(item =>
    Math.max(0, Number(item?.allocatedBaseMl ?? item?.mixUsedMl ?? item?.baseMixUsedMl ?? 0))
  );
  const totalMix = mixes.reduce((sum, mix) => sum + mix, 0);

  let lastPositiveIdx = -1;
  if (totalMix > 0) {
    for (let i = mixes.length - 1; i >= 0; i -= 1) {
      if (mixes[i] > 0) {
        lastPositiveIdx = i;
        break;
      }
    }
  }
  const targetLastIdx = lastPositiveIdx >= 0 ? lastPositiveIdx : items.length - 1;

  let remaining = roundedTotal;
  return items.map((_, idx) => {
    if (totalMix > 0 && mixes[idx] <= 0) return 0;
    if (idx === targetLastIdx) {
      return Math.max(0, round2(remaining));
    }
    const share = totalMix > 0 ? (mixes[idx] / totalMix) : (1 / items.length);
    const val = round2(roundedTotal * share);
    remaining -= val;
    return val;
  });
}

/**
 * Format formulation percentage to fixed decimals with '%' (default 3 decimals: e.g., 7.083%).
 */
export function formatFormulationPct(pct, decimals = 3, fallback = '—') {
  if (pct === null || pct === undefined || !Number.isFinite(Number(pct))) {
    return fallback;
  }
  return `${Number(pct).toFixed(decimals)}%`;
}

/**
 * Convert a raw material quantity & UOM to canonical kg/L equivalent (assuming 1 L ≈ 1 kg)
 * for Milk Raw = 100% formulation percentage calculations. Returns null for discrete packaging units.
 */
export function toCanonicalFormulationKgOrL(qty, uom) {
  const numQty = Number(qty);
  if (!Number.isFinite(numQty) || numQty < 0) return null;

  if (uom !== undefined && uom !== null && String(uom).trim() !== '') {
    const ml = toMl(numQty === 0 ? 1 : numQty, uom, 1.0);
    if (ml === 0) {
      // Discrete packaging unit (pcs/nos/box/roll/pack/unit) -> cannot compute mass/volume formulation %
      return null;
    }
    return numQty === 0 ? 0 : ml / 1000;
  }

  return numQty;
}

/**
 * Identify whether an ingredient row represents the Milk Raw base anchor (100%).
 */
export function isMilkRawMaterial(item = {}, { strict = false } = {}) {
  const code = String(item?.rawMaterialCode || item?.rmCode || item?.code || '').trim().toUpperCase();
  const name = String(item?.rawMaterialName || item?.rmName || item?.name || '').trim().toLowerCase();
  if (code === 'RM-00001') return true;
  if (/\bmilk\s*raw\b/i.test(name) || name === 'milk') return true;
  if (!strict && /\bmilk\b/i.test(name) && !/(powder|smp|condensed|choco|essence|flavour)/i.test(name)) {
    return true;
  }
  return false;
}

/**
 * Compute single-row formulation percentage against an already resolved Milk Raw canonical quantity.
 */
export function calcRowFormulationPct(qty, uom, milkRawBaseQty) {
  if (!(Number(milkRawBaseQty) > 0)) return null;
  const canonical = toCanonicalFormulationKgOrL(qty, uom);
  if (canonical === null) return null;
  return (canonical / Number(milkRawBaseQty)) * 100;
}

/**
 * Compute live Milk Raw = 100% formulation percentages across an array of ingredient rows:
 *   Ingredient % = (Ingredient Consumed Qty / Milk Raw Qty) * 100
 */
export function computeMilkRawFormulationMap(rows = [], options = {}) {
  const {
    getQty = (r) => Number(r?.takenQty ?? r?.taken_qty ?? r?.baseRequiredQty ?? r?.requiredQty ?? r?.required_qty ?? 0),
    getUom = (r) => r?.uom || r?.baseUom || r?.selectedUom || 'kg',
  } = options;

  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) {
    return {
      milkRawBaseQty: 0,
      hasMilkRaw: false,
      totalCanonicalQty: 0,
      totalFormulationPct: null,
      totalFormatted: '—',
      rowResults: [],
    };
  }

  const normalized = list.map((row) => {
    const qty = Number(getQty(row) || 0);
    const uom = getUom(row);
    const canonicalQty = toCanonicalFormulationKgOrL(qty, uom);
    return { row, canonicalQty };
  });

  const strictMilkIndices = [];
  const looseMilkIndices = [];
  normalized.forEach((entry, idx) => {
    if (isMilkRawMaterial(entry.row, { strict: true })) {
      strictMilkIndices.push(idx);
    } else if (isMilkRawMaterial(entry.row, { strict: false })) {
      looseMilkIndices.push(idx);
    }
  });
  const anchorIndices = strictMilkIndices.length > 0 ? strictMilkIndices : looseMilkIndices;

  const milkRawBaseQty = anchorIndices.reduce((sum, idx) => {
    const q = normalized[idx].canonicalQty;
    return sum + (q !== null && q > 0 ? q : 0);
  }, 0);

  const hasMilkRaw = milkRawBaseQty > 0;
  let totalCanonicalQty = 0;

  const anchorSet = new Set(anchorIndices);
  const rowResults = normalized.map((entry, idx) => {
    const isMilkAnchor = anchorSet.has(idx);
    if (entry.canonicalQty !== null) {
      totalCanonicalQty += entry.canonicalQty;
    }
    const pct = (hasMilkRaw && entry.canonicalQty !== null)
      ? (entry.canonicalQty / milkRawBaseQty) * 100
      : null;
    return {
      pct,
      canonicalQty: entry.canonicalQty,
      isMilkAnchor,
      formatted: formatFormulationPct(pct),
    };
  });

  const totalFormulationPct = hasMilkRaw
    ? (totalCanonicalQty / milkRawBaseQty) * 100
    : null;

  return {
    milkRawBaseQty,
    hasMilkRaw,
    totalCanonicalQty,
    totalFormulationPct,
    totalFormatted: formatFormulationPct(totalFormulationPct),
    rowResults,
  };
}


