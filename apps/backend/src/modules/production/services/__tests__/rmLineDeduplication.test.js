const standardProductionController = require('../../standardProduction.controller');

describe('standardProduction RM line & allocation deduplication guards', () => {
  const { _dedupeAllocatedBatches: dedupeAllocatedBatches, _matchAllocationsForLine: matchAllocationsForLine } = standardProductionController;

  test('dedupeAllocatedBatches collapses duplicate GRN-AUTO clones while preserving distinct lots', () => {
    const allocs = [
      { batchId: 'b1', lotNumber: 'BATCH-CORNFLOUR-001', grnNumber: 'GRN-AUTO', poNumber: 'PO-AUTO', allocatedQty: 0.5 },
      { batchId: 'b1', lotNumber: 'BATCH-CORNFLOUR-001', grnNumber: 'GRN-AUTO', poNumber: 'PO-AUTO', allocatedQty: 0.5 },
      { batchId: 'b1', lotNumber: 'BATCH-CORNFLOUR-001', grnNumber: 'GRN-AUTO', poNumber: 'PO-AUTO', allocatedQty: 0.5 },
      { batchId: 'b2', lotNumber: 'BATCH-CORNFLOUR-002', grnNumber: 'GRN-000070', poNumber: 'PO-000055', allocatedQty: 1.5 }
    ];

    const res = dedupeAllocatedBatches(allocs);
    expect(res).toHaveLength(2);
    expect(res.map(a => a.lotNumber)).toEqual(['BATCH-CORNFLOUR-001', 'BATCH-CORNFLOUR-002']);
  });

  test('matchAllocationsForLine strictly scopes allocations by usage_id and prevents cross-row stealing', () => {
    const saved = [
      { id: 'a-real', usage_id: 'line-1', matched_rm_id: 'rm-corn', inventory_batch_id: 'b-corn', lot_number: 'BATCH-CORNFLOUR-001', grn_number: 'GRN-000066', po_number: 'PO-000052', allocated_qty: 0.5 },
      { id: 'a-dup-1', usage_id: 'line-2', matched_rm_id: 'rm-corn', inventory_batch_id: 'b-corn', lot_number: 'BATCH-CORNFLOUR-001', grn_number: 'GRN-AUTO', po_number: 'PO-AUTO', allocated_qty: 0.5 },
      { id: 'a-dup-2', usage_id: 'line-2', matched_rm_id: 'rm-corn', inventory_batch_id: 'b-corn', lot_number: 'BATCH-CORNFLOUR-001', grn_number: 'GRN-AUTO', po_number: 'PO-AUTO', allocated_qty: 0.5 }
    ];

    const line1 = { id: 'line-1', raw_material_id: 'rm-corn', lot_id: 'b-corn', lot_batch_no: 'BATCH-CORNFLOUR-001' };
    const matched1 = matchAllocationsForLine(saved, line1);
    expect(matched1).toHaveLength(1);
    expect(matched1[0].grn_number).toBe('GRN-000066');
    expect(matched1[0].allocated_qty).toBe(0.5);

    const line2 = { id: 'line-2', raw_material_id: 'rm-corn', lot_id: 'b-corn', lot_batch_no: 'BATCH-CORNFLOUR-001' };
    const matched2 = matchAllocationsForLine(saved, line2);
    expect(matched2).toHaveLength(1);
    expect(matched2[0].grn_number).toBe('GRN-AUTO');
  });

  test('matchAllocationsForLine does not steal allocations owned by another usage_id during fallback', () => {
    const saved = [
      { id: 'a-other', usage_id: 'line-1', matched_rm_id: 'rm-sugar', inventory_batch_id: 'b-sugar', lot_number: 'BATCH-SUGARBROWN-001', grn_number: 'GRN-000066', po_number: 'PO-000052', allocated_qty: 5 }
    ];
    const lineOrphan = { id: 'line-9', raw_material_id: 'rm-sugar', lot_id: 'b-sugar', lot_batch_no: 'BATCH-SUGARBROWN-001' };
    expect(matchAllocationsForLine(saved, lineOrphan)).toEqual([]);
  });
});
