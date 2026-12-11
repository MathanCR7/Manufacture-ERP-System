import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMilkRawFormulationMap,
  calcRowFormulationPct,
  formatFormulationPct,
  toCanonicalFormulationKgOrL,
} from '../productionCalculation.js';

describe('Milk Raw 100% Formulation Percentage', () => {
  it('matches exact ERP formulation percentages with Milk Raw = 240 L = 100.000%', () => {
    const rows = [
      { rawMaterialCode: 'RM-00006', rawMaterialName: 'BUTTER RAW', takenQty: 17, uom: 'kg' },
      { rawMaterialCode: 'RM-00001', rawMaterialName: 'MILK RAW', takenQty: 240, uom: 'Ltr' },
      { rawMaterialCode: 'RM-00004', rawMaterialName: 'STABLILIZER', takenQty: 1.2, uom: 'kg' },
      { rawMaterialCode: 'RM-00005', rawMaterialName: 'SMP - SRI KRISHNA', takenQty: 20, uom: 'kg' },
      { rawMaterialCode: 'RM-00002', rawMaterialName: 'SUGAR WHITE', takenQty: 48, uom: 'kg' },
    ];

    const res = computeMilkRawFormulationMap(rows);
    assert.equal(res.hasMilkRaw, true);
    assert.equal(res.milkRawBaseQty, 240);
    assert.equal(res.rowResults[0].formatted, '7.083%');
    assert.equal(res.rowResults[1].formatted, '100.000%');
    assert.equal(res.rowResults[1].isMilkAnchor, true);
    assert.equal(res.rowResults[2].formatted, '0.500%');
    assert.equal(res.rowResults[3].formatted, '8.333%');
    assert.equal(res.rowResults[4].formatted, '20.000%');
    assert.equal(res.totalFormatted, '135.917%');
  });

  it('normalizes alternate UOMs (gm / ml) to canonical kg/L equivalents accurately', () => {
    const rows = [
      { rmCode: 'RM-00001', rmName: 'MILK RAW', qty: 240000, uom: 'ml' },
      { rmCode: 'RM-00004', rmName: 'STABLILIZER', qty: 1200, uom: 'gm' },
      { rmCode: 'RM-00120', rmName: 'STICK 144 MM', qty: 500, uom: 'pcs' },
    ];

    const res = computeMilkRawFormulationMap(rows, {
      getQty: (r) => r.qty,
      getUom: (r) => r.uom,
    });

    assert.equal(res.milkRawBaseQty, 240);
    assert.equal(res.rowResults[0].formatted, '100.000%');
    assert.equal(res.rowResults[1].formatted, '0.500%');
    assert.equal(res.rowResults[2].pct, null);
    assert.equal(res.rowResults[2].formatted, '—');
  });

  it('handles missing Milk Raw anchor safely and splits multi-lot rows proportionally', () => {
    const noMilk = computeMilkRawFormulationMap([
      { rmCode: 'RM-00006', rmName: 'BUTTER RAW', takenQty: 17, uom: 'kg' },
    ]);
    assert.equal(noMilk.hasMilkRaw, false);
    assert.equal(noMilk.rowResults[0].formatted, '—');
    assert.equal(noMilk.totalFormatted, '—');

    assert.equal(toCanonicalFormulationKgOrL(160, 'Ltr'), 160);
    assert.equal(formatFormulationPct(calcRowFormulationPct(160, 'Ltr', 240)), '66.667%');
    assert.equal(formatFormulationPct(calcRowFormulationPct(80, 'Ltr', 240)), '33.333%');
  });
});
