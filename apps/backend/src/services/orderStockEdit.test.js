const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildPrevAllocationsByKey,
  planOrderStockDeltas,
  subtractFromAllocations,
  mergeAllocations,
  reconcileStockOnOrderEdit,
  applyAllocationsToOrderItems,
} = require('./orderStockEdit.service');

const baseExistingInvoice = {
  id: 'inv-86b1',
  docNo: 'INV0004262712',
  referenceNo: 'INV0004262712',
  type: 'Invoice',
  orderMode: 'INVOICE',
  status: 'Delivered',
  isSample: false,
  sourceOrderId: null,
  items: [
    {
      id: 'item-1',
      productId: 'prod-k103',
      rawMaterialId: null,
      itemType: 'PRODUCT',
      isStockItem: true,
      productName: 'Kesar Malai',
      quantity: 124,
      batchId: 'pb-1',
      batchNo: '260826-KESARMALAI-260826',
      batchAllocationsData: [
        {
          lotId: '0a24e70e-21d7-4c23-bee7-eb60025f812a',
          batchId: 'pb-1',
          batchNo: '260826-KESARMALAI-260826',
          quantity: 124,
        },
      ],
      batchAllocations: [],
    },
    {
      id: 'item-2',
      productId: 'prod-k101',
      rawMaterialId: null,
      itemType: 'PRODUCT',
      isStockItem: true,
      productName: 'DESI MALAI',
      quantity: 76,
      batchId: 'pb-1',
      batchNo: '260826-DESIMALAI-260826',
      batchAllocationsData: [
        {
          lotId: '719bd956-894a-490a-aebf-7bc4347567a7',
          batchId: 'pb-1',
          batchNo: '260826-DESIMALAI-260826',
          quantity: 76,
        },
      ],
      batchAllocations: [],
    },
  ],
};

function createMockTx(stockState = { 'prod-k103': 2, 'prod-k101': 854 }) {
  const ops = {
    sqlExecs: [],
    prodIncrements: [],
    prodDecrements: [],
    rmUpdates: [],
    rmAdjustments: [],
    movementsDeleted: [],
    movementsCreated: [],
    availChecks: 0,
  };

  const tx = {
    $queryRawUnsafe: async (sql, ...args) => {
      ops.sqlExecs.push({ kind: 'query', sql, args });
      if (sql.includes('finished_product_stock_lots')) {
        const lotId = args[0];
        return [{ id: lotId, batch_id: 'pb-1', product_batch_no: '260826-KESARMALAI-260826', remaining_qty: stockState['prod-k103'] ?? 2 }];
      }
      return [];
    },
    $executeRawUnsafe: async (sql, ...args) => {
      ops.sqlExecs.push({ kind: 'exec', sql, args });
      return 1;
    },
    finishedProduct: {
      findUnique: async ({ where }) => ({ name: where.id === 'prod-k103' ? 'Kesar Malai' : 'DESI MALAI', code: where.id === 'prod-k103' ? 'K103' : 'K101' }),
      update: async ({ where, data }) => {
        if (data.currentStock?.increment !== undefined) {
          ops.prodIncrements.push({ id: where.id, qty: data.currentStock.increment });
        }
        if (data.currentStock?.decrement !== undefined) {
          ops.prodDecrements.push({ id: where.id, qty: data.currentStock.decrement });
        }
        return {};
      },
    },
    rawMaterial: {
      findUnique: async ({ where }) => ({ id: where.id, name: 'Test RM', code: 'RM-1', currentStock: stockState[where.id] ?? 0 }),
      update: async ({ where, data }) => {
        ops.rmUpdates.push({ id: where.id, data });
        return {};
      },
    },
    inventoryBatch: {
      updateMany: async () => ({ count: 1 }),
    },
    rMStockAdjustment: {
      create: async ({ data }) => {
        ops.rmAdjustments.push(data);
        return data;
      },
    },
    productionBatchNew: {
      updateMany: async () => ({ count: 1 }),
    },
    customerOrderItem: {
      findFirst: async () => null,
    },
    productStockMovement: {
      deleteMany: async ({ where }) => {
        ops.movementsDeleted.push(where);
        return { count: 1 };
      },
      create: async ({ data }) => {
        ops.movementsCreated.push(data);
        return data;
      },
    },
  };

  const stockReservationService = {
    getAvailableForInvoice: async (productId) => {
      ops.availChecks += 1;
      const avail = stockState[productId] ?? 0;
      return { available: avail, freeStock: avail, reservedForLine: 0, isStockItem: true };
    },
  };

  const batchAllocationService = {
    allocateFEFO: async (productId, qty) => ({
      fulfilled: true,
      shortage: 0,
      allocations: [
        {
          lotId: '0a24e70e-21d7-4c23-bee7-eb60025f812a',
          batchId: 'pb-1',
          batchNo: '260826-KESARMALAI-260826',
          quantity: qty,
        },
      ],
    }),
    allocateRMFEFO: async (rmId, qty) => ({
      fulfilled: true,
      shortage: 0,
      allocations: [{ batchId: 'rm-lot-1', batchNo: 'BATCH-RM-1', quantity: qty }],
    }),
  };

  return { tx, ops, stockReservationService, batchAllocationService };
}

test('pure helpers: subtractFromAllocations, mergeAllocations, and planOrderStockDeltas compute exact slices and deltas', () => {
  const { restoredSlices, remainingAllocations } = subtractFromAllocations(
    [
      { lotId: 'L1', batchId: 'B1', batchNo: 'BN1', quantity: 50 },
      { lotId: 'L2', batchId: 'B2', batchNo: 'BN2', quantity: 74 },
    ],
    24
  );
  assert.deepEqual(restoredSlices.map((s) => ({ lotId: s.lotId, qty: s.quantity })), [{ lotId: 'L2', qty: 24 }]);
  assert.deepEqual(remainingAllocations.map((s) => ({ lotId: s.lotId, qty: s.quantity })), [
    { lotId: 'L1', qty: 50 },
    { lotId: 'L2', qty: 50 },
  ]);

  const merged = mergeAllocations(
    [{ lotId: 'L1', batchId: 'B1', batchNo: 'BN1', quantity: 124 }],
    [{ lotId: 'L1', batchId: 'B1', batchNo: 'BN1', quantity: 2 }]
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].quantity, 126);

  const prev = buildPrevAllocationsByKey(baseExistingInvoice);
  const plans = planOrderStockDeltas(prev, [
    { productId: 'prod-k103', itemType: 'PRODUCT', isStockItem: true, quantity: 100 },
    { productId: 'prod-k101', itemType: 'PRODUCT', isStockItem: true, quantity: 76 },
  ]);
  const p103 = plans.find((p) => p.entityId === 'prod-k103');
  const p101 = plans.find((p) => p.entityId === 'prod-k101');
  assert.equal(p103.action, 'RESTORE');
  assert.equal(p103.delta, -24);
  assert.equal(p101.action, 'UNCHANGED');
  assert.equal(p101.delta, 0);
});

test('date-only edit on already stock-out Invoice skips stock checks and preserves lots & movements', async () => {
  const { tx, ops, stockReservationService, batchAllocationService } = createMockTx({ 'prod-k103': 0, 'prod-k101': 0 });
  const nextItems = [
    { productId: 'prod-k103', itemType: 'PRODUCT', isStockItem: true, productName: 'Kesar Malai', quantity: 124 },
    { productId: 'prod-k101', itemType: 'PRODUCT', isStockItem: true, productName: 'DESI MALAI', quantity: 76 },
  ];

  const res = await reconcileStockOnOrderEdit({
    existingOrder: baseExistingInvoice,
    nextItems,
    nextStatus: 'Delivered',
    userId: 'user-1',
    tx,
    stockReservationService,
    batchAllocationService,
  });

  assert.equal(ops.availChecks, 0);
  assert.equal(ops.prodIncrements.length, 0);
  assert.equal(ops.prodDecrements.length, 0);
  assert.equal(ops.movementsDeleted.length, 0);
  assert.equal(ops.movementsCreated.length, 0);

  const populated = applyAllocationsToOrderItems(nextItems, res.finalAllocationsByKey);
  assert.equal(populated[0].batchAllocationsData[0].quantity, 124);
  assert.equal(populated[1].batchAllocationsData[0].quantity, 76);
});

test('reducing Invoice qty (124 -> 100) restores 24 to lot & currentStock without stock check', async () => {
  const { tx, ops, stockReservationService, batchAllocationService } = createMockTx({ 'prod-k103': 0, 'prod-k101': 854 });
  const nextItems = [
    { productId: 'prod-k103', itemType: 'PRODUCT', isStockItem: true, productName: 'Kesar Malai', quantity: 100 },
    { productId: 'prod-k101', itemType: 'PRODUCT', isStockItem: true, productName: 'DESI MALAI', quantity: 76 },
  ];

  const res = await reconcileStockOnOrderEdit({
    existingOrder: baseExistingInvoice,
    nextItems,
    nextStatus: 'Delivered',
    userId: 'user-1',
    tx,
    stockReservationService,
    batchAllocationService,
  });

  assert.equal(ops.availChecks, 0);
  assert.deepEqual(ops.prodIncrements, [{ id: 'prod-k103', qty: 24 }]);
  assert.equal(ops.prodDecrements.length, 0);
  assert.equal(ops.movementsCreated.length, 1);
  assert.equal(ops.movementsCreated[0].quantity, 100);
  assert.equal(ops.movementsCreated[0].direction, -1);

  const populated = applyAllocationsToOrderItems(nextItems, res.finalAllocationsByKey);
  assert.equal(populated[0].batchAllocationsData[0].quantity, 100);
});

test('increasing Invoice qty checks ONLY additional qty (124 -> 126 passes with 2 in stock; 124 -> 130 fails with Short 4)', async () => {
  const okMock = createMockTx({ 'prod-k103': 2, 'prod-k101': 854 });
  const okItems = [
    { productId: 'prod-k103', itemType: 'PRODUCT', isStockItem: true, productName: 'Kesar Malai', quantity: 126 },
    { productId: 'prod-k101', itemType: 'PRODUCT', isStockItem: true, productName: 'DESI MALAI', quantity: 76 },
  ];

  const okRes = await reconcileStockOnOrderEdit({
    existingOrder: baseExistingInvoice,
    nextItems: okItems,
    nextStatus: 'Delivered',
    userId: 'user-1',
    tx: okMock.tx,
    stockReservationService: okMock.stockReservationService,
    batchAllocationService: okMock.batchAllocationService,
  });

  assert.equal(okMock.ops.availChecks, 1);
  assert.deepEqual(okMock.ops.prodDecrements, [{ id: 'prod-k103', qty: 2 }]);
  assert.equal(okMock.ops.movementsCreated[0].quantity, 126);
  const okPop = applyAllocationsToOrderItems(okItems, okRes.finalAllocationsByKey);
  assert.equal(okPop[0].batchAllocationsData[0].quantity, 126);

  const failMock = createMockTx({ 'prod-k103': 2, 'prod-k101': 854 });
  const failItems = [
    { productId: 'prod-k103', itemType: 'PRODUCT', isStockItem: true, productName: 'Kesar Malai', quantity: 130 },
  ];

  await assert.rejects(
    () =>
      reconcileStockOnOrderEdit({
        existingOrder: baseExistingInvoice,
        nextItems: failItems,
        nextStatus: 'Delivered',
        userId: 'user-1',
        tx: failMock.tx,
        stockReservationService: failMock.stockReservationService,
        batchAllocationService: failMock.batchAllocationService,
      }),
    (err) => err.statusCode === 400 && /Additional needed: 6/.test(err.message) && /Short: 4/.test(err.message)
  );
  assert.equal(failMock.ops.prodDecrements.length, 0);
});
