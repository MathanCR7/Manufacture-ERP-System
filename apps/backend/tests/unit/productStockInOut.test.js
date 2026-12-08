const {
  resolveProductInOutStock,
  resolveProductStockHistory,
  isInvoiceOrPosOrder,
  classifyWaitingOrder
} = require('../../src/modules/production/services/productStockQuery.service');

describe('Product Stock IN-OUT Ledger & Yellow Waiting List Lifecycle Rules', () => {
  test('isInvoiceOrPosOrder and classifyWaitingOrder enforce Invoice-only OUT vs Quotation/SO Waiting List', () => {
    const openQuote = { id: 'qt-1', type: 'Quotation', status: 'Quotation', deletedAt: null };
    const convertedQuote = { id: 'qt-2', type: 'Quotation', status: 'Converted', deletedAt: null };
    const parentQuoteWithChild = {
      id: 'qt-3',
      type: 'Quotation',
      status: 'Quotation',
      deletedAt: null,
      childOrders: [{ id: 'so-3', type: 'Sales Order', status: 'Confirmed', deletedAt: null }]
    };
    const openSO = { id: 'so-1', type: 'Sales Order', status: 'Ready to Invoice', deletedAt: null };
    const invoicedSO = {
      id: 'so-2',
      type: 'Sales Order',
      status: 'Invoiced',
      deletedAt: null,
      childOrders: [{ id: 'inv-1', type: 'Invoice', status: 'Delivered', deletedAt: null }]
    };
    const invoice = { id: 'inv-1', type: 'Invoice', status: 'Delivered', deletedAt: null };
    const pos = { id: 'pos-1', type: 'POS', status: 'Completed', deletedAt: null };
    const deletedInv = { id: 'inv-del', type: 'Invoice', status: 'Delivered', deletedAt: new Date() };

    expect(isInvoiceOrPosOrder(invoice)).toBe(true);
    expect(isInvoiceOrPosOrder(pos)).toBe(true);
    expect(isInvoiceOrPosOrder(openQuote)).toBe(false);
    expect(isInvoiceOrPosOrder(openSO)).toBe(false);
    expect(isInvoiceOrPosOrder(deletedInv)).toBe(false);

    expect(classifyWaitingOrder(openQuote)).toBe('QUOTATION');
    expect(classifyWaitingOrder(convertedQuote)).toBeNull();
    expect(classifyWaitingOrder(parentQuoteWithChild)).toBeNull();
    expect(classifyWaitingOrder(openSO)).toBe('SALES_ORDER');
    expect(classifyWaitingOrder(invoicedSO)).toBeNull();
    expect(classifyWaitingOrder(invoice)).toBeNull();
  });

  test('resolveProductInOutStock puts ONLY Invoices in Red OUT, keeps Open Quotations & un-invoiced SOs in Yellow WAITING_LIST, and excludes stale SO allocations from OUT', async () => {
    const vanillaId = 'prod-van';
    const invDate = new Date('2026-12-05T10:00:00.000Z');
    const soDate = new Date('2026-11-23T10:00:00.000Z');
    const qtDate = new Date('2026-11-18T10:00:00.000Z');
    const prodDate = new Date('2026-08-23T10:00:00.000Z');

    const mockPrisma = {
      productSubcategory: {
        findMany: jest.fn(async () => [{ id: 'sub-1', name: 'Classic Cream Gallon' }])
      },
      $queryRaw: jest.fn(async () => [
        {
          id: vanillaId,
          code: 'BG101',
          name: 'VANILLA',
          subcategoryId: 'sub-1',
          openingStock: 0,
          currentStock: 77,
          salePrice: 350,
          alertLevel: 10,
          unitId: 'Ltr',
          specifications: {},
          createdAt: prodDate,
          categoryName: 'Gallon',
          unitAbbr: 'Ltr',
          unitName: 'Liter',
          minLevel: 5,
          maxLevel: 200,
          reorderPoint: 15,
          netMovement: 77
        }
      ]),
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM finished_product_stock_lots l') && sql.includes('SUM(l.remaining_qty)')) {
          return [{ product_id: vanillaId, batch_id: 'b-1', remaining_qty: 77 }];
        }
        if (sql.includes('FROM finished_product_stock_lots l') && sql.includes('l.initial_qty')) {
          return [{ id: 'lot-1', product_id: vanillaId, batch_id: 'b-1', day_output_id: 'do-1', initial_qty: 82, remaining_qty: 77, unit_cost: 120, created_at: prodDate, batch_ref: 'BATCH-1' }];
        }
        if (sql.includes('FROM production_batch_day_outputs o')) {
          return [{ id: 'do-1', batch_id: 'b-1', day_no: 1, product_id: vanillaId, product_batch_no: '230826-VAN', actual_yield: 82, unit_cost: 120, pushed_to_sales: true, uom: 'Ltr', production_date: prodDate, parent_reference_no: 'MP-0001', created_at: prodDate }];
        }
        return [];
      }),
      productionBatchNew: { findMany: jest.fn(async () => []) },
      finishedProduct: {
        findMany: jest.fn(async () => [{ id: vanillaId, totalCost: 120, hsnCode: '21050000', specifications: {} }])
      },
      productStockMovement: {
        findMany: jest.fn(async () => [
          {
            id: 'mov-prod-1',
            productId: vanillaId,
            batchId: 'b-1',
            type: 'production_in',
            direction: 1,
            quantity: 82,
            createdAt: prodDate,
            batch: { id: 'b-1', referenceNo: 'MP-0001', batchNo: '230826-VAN', deletedAt: null },
            creator: { name: 'Operator' }
          },
          {
            id: 'mov-inv-1',
            productId: vanillaId,
            orderId: 'ord-inv-1',
            type: 'order_allocation',
            direction: -1,
            quantity: 5,
            createdAt: invDate,
            order: { id: 'ord-inv-1', docNo: 'INV0001', type: 'Invoice', status: 'Delivered', deletedAt: null, customer: { name: 'BOOPATHI' } }
          },
          // Stale order_allocation pointing to un-invoiced Sales Order -> must NOT appear in Red OUT!
          {
            id: 'mov-so-stale',
            productId: vanillaId,
            orderId: 'ord-so-1',
            type: 'order_allocation',
            direction: -1,
            quantity: 10,
            createdAt: soDate,
            order: { id: 'ord-so-1', docNo: 'SO0002', type: 'Sales Order', status: 'Confirmed', deletedAt: null, customer: { name: 'GK' } }
          }
        ])
      },
      customerOrderItem: {
        findMany: jest.fn(async () => [
          // Invoice line -> OUT (-5)
          {
            id: 'oi-inv-1',
            productId: vanillaId,
            quantity: 5,
            invoicedQty: 0,
            unitPrice: 350,
            subtotal: 1750,
            order: { id: 'ord-inv-1', docNo: 'INV0001', referenceNo: 'INV0001', type: 'Invoice', status: 'Delivered', deletedAt: null, createdAt: invDate, customerName: 'BOOPATHI', childOrders: [] }
          },
          // Converted Quotation -> Superseded, ignored!
          {
            id: 'oi-qt-conv',
            productId: vanillaId,
            quantity: 5,
            invoicedQty: 0,
            unitPrice: 350,
            subtotal: 1750,
            order: { id: 'ord-qt-conv', docNo: 'QT0000', type: 'Quotation', status: 'Converted', deletedAt: null, createdAt: qtDate, customerName: 'BOOPATHI', childOrders: [{ id: 'ord-so-conv', type: 'Sales Order', status: 'Invoiced', deletedAt: null }] }
          },
          // Open Quotation -> Yellow WAITING LIST (20)
          {
            id: 'oi-qt-open',
            productId: vanillaId,
            quantity: 20,
            invoicedQty: 0,
            unitPrice: 370,
            subtotal: 7400,
            order: { id: 'ord-qt-open', docNo: 'QT0002', type: 'Quotation', status: 'Quotation', deletedAt: null, createdAt: qtDate, customerName: 'PASUPATHI', childOrders: [] }
          },
          // Un-invoiced Sales Order -> Yellow WAITING LIST (10 - 2 partially invoiced = 8)
          {
            id: 'oi-so-open',
            productId: vanillaId,
            quantity: 10,
            invoicedQty: 2,
            unitPrice: 370,
            subtotal: 3700,
            order: { id: 'ord-so-1', docNo: 'SO0002', type: 'Sales Order', status: 'Partly Invoiced', deletedAt: null, createdAt: soDate, customerName: 'GK', childOrders: [] }
          }
        ])
      },
      productWastage: { findMany: jest.fn(async () => []) },
      salesReturnItem: { findMany: jest.fn(async () => []) }
    };

    const result = await resolveProductInOutStock(mockPrisma, { period: 'all' });
    const row = result.products[0];

    expect(row.currentStock).toBe(77);
    expect(row.periodInQty).toBe(82);
    // OUT counts ONLY Invoice (5), deduplicating mov-inv-1 and skipping mov-so-stale + Quotations + SOs!
    expect(row.periodOutQty).toBe(5);
    expect(row.invoiceOutValue).toBe(1750);

    // WAITING LIST counts open Quotation (20) + remaining SO (8) = 28
    expect(row.waitingQty).toBe(28);
    expect(row.quotationWaitingQty).toBe(20);
    expect(row.salesOrderWaitingQty).toBe(8);
    expect(row.availableStock).toBe(49); // 77 - 28
    expect(row.waitingOrders.map(w => w.docNo).sort()).toEqual(['QT0002', 'SO0002']);

    expect(result.summary.totalPeriodOut).toBe(5);
    expect(result.summary.totalWaitingQty).toBe(28);
    expect(result.summary.totalInvoiceSalesValue).toBe(1750);
    expect(result.allTransactions.filter(t => t.flow === 'OUT')).toHaveLength(1);
    expect(result.allTransactions.filter(t => t.flow === 'OUT')[0].docNo).toBe('INV0001');
    expect(result.allTransactions.filter(t => t.flow === 'WAITING_LIST')).toHaveLength(2);
  });

  test('resolveProductStockHistory returns only Invoices in orders and places open Quotations/SOs in waitingOrders', async () => {
    const mockPrisma = {
      finishedProduct: {
        findFirst: jest.fn(async () => ({
          id: 'p1',
          code: 'BG101',
          name: 'VANILLA',
          categoryId: null,
          unit: { abbreviation: 'Ltr' },
          salePrice: 350,
          openingStock: 0,
          currentStock: 77,
          alertLevel: 10,
          stockLevels: [],
          bom: [],
          nonInventoryCosts: [],
          stages: [],
          specifications: {}
        }))
      },
      productStockMovement: { findMany: jest.fn(async () => []) },
      $queryRawUnsafe: jest.fn(async () => []),
      productionBatchNew: { findMany: jest.fn(async () => []) },
      customerOrderItem: {
        findMany: jest.fn(async () => [
          {
            id: 'oi-1',
            quantity: 5,
            invoicedQty: 0,
            unitPrice: 350,
            subtotal: 1750,
            order: { id: 'inv-1', docNo: 'INV0001', type: 'Invoice', status: 'Delivered', deletedAt: null, createdAt: new Date(), customerName: 'BOOPATHI', childOrders: [] }
          },
          {
            id: 'oi-2',
            quantity: 20,
            invoicedQty: 0,
            unitPrice: 370,
            subtotal: 7400,
            order: { id: 'qt-2', docNo: 'QT0002', type: 'Quotation', status: 'Quotation', deletedAt: null, createdAt: new Date(), customerName: 'PASUPATHI', childOrders: [] }
          }
        ])
      },
      productWastage: { findMany: jest.fn(async () => []) },
      salesReturnItem: { findMany: jest.fn(async () => []) }
    };

    const hist = await resolveProductStockHistory(mockPrisma, 'p1');
    expect(hist.orders).toHaveLength(1);
    expect(hist.orders[0].docNo).toBe('INV0001');
    expect(hist.waitingOrders).toHaveLength(1);
    expect(hist.waitingOrders[0].docNo).toBe('QT0002');
    expect(hist.waitingOrders[0].stageBadge).toBe('QT');
    expect(hist.metrics.waitingOrdersCount).toBe(1);
    expect(hist.metrics.totalWaitingQty).toBe(20);
  });

  test('resolveProductInOutStock reconciles upward/downward End-Production edits, cost valuation, and excludes multi-day header remainingQty', async () => {
    const prodDate = new Date('2026-08-23T10:00:00.000Z');
    const mockPrisma = {
      productSubcategory: { findMany: jest.fn(async () => []) },
      $queryRaw: jest.fn(async () => [
        {
          id: 'p-up',
          code: 'K101',
          name: 'DESI MALAI',
          openingStock: 0,
          currentStock: 126,
          salePrice: 20,
          netMovement: 92,
          createdAt: prodDate,
          specifications: {}
        },
        {
          id: 'p-down',
          code: 'BG105',
          name: 'Mango',
          openingStock: 0,
          currentStock: 5,
          salePrice: 575,
          netMovement: 12.5,
          createdAt: prodDate,
          specifications: {}
        },
        {
          id: 'k107',
          code: 'K107',
          name: 'Chocoalte Chip',
          openingStock: 0,
          currentStock: 0,
          salePrice: 26,
          netMovement: 0,
          createdAt: prodDate,
          specifications: {}
        }
      ]),
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM finished_product_stock_lots l') && sql.includes('SUM(l.remaining_qty)')) {
          return [
            { product_id: 'p-up', batch_id: 'b-md', remaining_qty: 126 },
            { product_id: 'p-down', batch_id: 'b-md', remaining_qty: 5 }
          ];
        }
        if (sql.includes('FROM finished_product_stock_lots l') && sql.includes('l.initial_qty')) {
          return [
            { id: 'lot-up', product_id: 'p-up', batch_id: 'b-md', day_output_id: 'do-up', product_batch_no: 'LOT-UP', initial_qty: 126, remaining_qty: 126, unit_cost: 11.58, created_at: prodDate, batch_ref: 'B-MD' },
            { id: 'lot-down', product_id: 'p-down', batch_id: 'b-md', day_output_id: 'do-down', product_batch_no: 'LOT-DOWN', initial_qty: 5, remaining_qty: 5, unit_cost: 491.9, created_at: prodDate, batch_ref: 'B-MD' }
          ];
        }
        if (sql.includes('FROM production_batch_day_outputs o')) {
          return [
            { id: 'do-up', batch_id: 'b-md', day_no: 2, product_id: 'p-up', product_batch_no: 'LOT-UP', actual_yield: 126, unit_cost: 11.58, total_cost: 1459.2, pushed_to_sales: true, day_status: 'COMPLETED', production_date: prodDate, parent_reference_no: 'B-MD', created_at: prodDate },
            { id: 'do-down', batch_id: 'b-md', day_no: 2, product_id: 'p-down', product_batch_no: 'LOT-DOWN', actual_yield: 5, unit_cost: 491.9, total_cost: 2459.5, pushed_to_sales: true, day_status: 'COMPLETED', production_date: prodDate, parent_reference_no: 'B-MD', created_at: prodDate }
          ];
        }
        if (sql.includes('FROM finished_product_stock_lots WHERE batch_id = ANY')) {
          return [{ batch_id: 'b-md' }];
        }
        if (sql.includes('SELECT id, product_batch_no')) {
          return [
            { id: 'm-up', product_batch_no: 'LOT-UP', product_serial_no: null, day_id: 'd2' },
            { id: 'm-down', product_batch_no: 'LOT-DOWN', product_serial_no: null, day_id: 'd2' }
          ];
        }
        return [];
      }),
      productionBatchNew: {
        findMany: jest.fn(async () => [
          { id: 'b-md', productId: 'k107', remainingQty: 925 }
        ])
      },
      finishedProduct: { findMany: jest.fn(async () => []) },
      productStockMovement: {
        findMany: jest.fn(async () => [
          { id: 'm-up', productId: 'p-up', batchId: 'b-md', type: 'production_in', direction: 1, quantity: 92, createdAt: prodDate, batch: { id: 'b-md', referenceNo: 'B-MD', deletedAt: null } },
          { id: 'm-down', productId: 'p-down', batchId: 'b-md', type: 'production_in', direction: 1, quantity: 12.5, createdAt: prodDate, batch: { id: 'b-md', referenceNo: 'B-MD', deletedAt: null } },
          // Orphan test movement without batchId must be excluded from IN STK so only actual_yield counts
          { id: 'm-orphan', productId: 'k107', batchId: null, type: 'production_in', direction: 1, quantity: 80, createdAt: prodDate, note: 'Test movement', batch: null }
        ])
      },
      customerOrderItem: { findMany: jest.fn(async () => []) },
      productWastage: { findMany: jest.fn(async () => []) },
      salesReturnItem: { findMany: jest.fn(async () => []) }
    };

    const res = await resolveProductInOutStock(mockPrisma, { period: 'all' });
    const k101 = res.products.find(p => p.code === 'K101');
    const bg105 = res.products.find(p => p.code === 'BG105');
    const k107 = res.products.find(p => p.code === 'K107');

    // Placeholder header batch remainingQty (925) and orphan movement (80) must NOT leak onto K107!
    expect(k107.currentStock).toBe(0);
    expect(k107.periodInQty).toBe(0);
    expect(res.summary.totalPeriodIn).toBe(131);
    // K101 upward sync (92 -> 126) & BG105 downward sync (12.5 -> 5)
    expect(k101.periodInQty).toBe(126);
    expect(k101.endProductionQty).toBe(126);
    expect(k101.movementDeviation).toBe(-34);
    expect(bg105.periodInQty).toBe(5);
    expect(bg105.endProductionQty).toBe(5);
    expect(bg105.movementDeviation).toBe(7.5);
    expect(res.summary.totalCurrentStock).toBe(131);
    expect(res.summary.totalEndProductionQty).toBe(131);
    expect(res.summary.totalCostValuation).toBe(3918.58);
    expect(res.summary.totalEndProductionCostValue).toBe(3918.7);
  });
});
