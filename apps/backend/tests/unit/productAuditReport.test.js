const { buildProductAuditReport, resolveProductGstRate } = require('../../src/modules/reports/services/productAuditReport.service');

describe('Finished Product Audit Report Service (Zero RM Data)', () => {
  test('resolveProductGstRate honors specifications.gstPercent including 0%, then igst/cgst+sgst, defaulting to 5%', () => {
    expect(resolveProductGstRate({ specifications: { gstPercent: 0 }, cgst: 9, sgst: 9, igst: 18 })).toBe(0);
    expect(resolveProductGstRate({ specifications: { gstPercent: 18 } })).toBe(18);
    expect(resolveProductGstRate({ specifications: {}, cgst: 2.5, sgst: 2.5, igst: 0 })).toBe(5);
    expect(resolveProductGstRate({ specifications: {}, igst: 12 })).toBe(12);
    expect(resolveProductGstRate({})).toBe(5);
  });

  test('buildProductAuditReport reconciles Production IN, Invoice-only OUT, Waiting SO/QT, GST breakdowns, and all sections cleanly', async () => {
    const vanillaId = 'prod-bg101';
    const biscoffId = 'prod-p156';
    const dtProd = new Date('2026-11-27T08:00:00.000Z');
    const dtInv = new Date('2026-12-05T10:00:00.000Z');
    const dtSo = new Date('2026-11-23T10:00:00.000Z');
    const dtQt = new Date('2026-11-18T10:00:00.000Z');

    const mockPrisma = {
      productCategory: {
        findMany: jest.fn(async () => [
          { id: 'cat-1', code: null, name: 'Gallon', status: 'ACTIVE', subcategories: [{ id: 'sub-1' }] },
          { id: 'cat-2', code: null, name: 'Popsicle', status: 'ACTIVE', subcategories: [{ id: 'sub-2' }] },
        ]),
      },
      productSubcategory: {
        findMany: jest.fn(async () => [
          {
            id: 'sub-1',
            code: 'CLASSI',
            name: 'Classic Cream Gallon',
            category: { id: 'cat-1', name: 'Gallon' },
            defaultUom: { symbol: 'Ltr', name: 'Liter' },
            hsnCodeDefault: '21050000',
            status: 'ACTIVE',
          },
          {
            id: 'sub-2',
            code: 'POPS_4',
            name: 'Popsicle Mini',
            category: { id: 'cat-2', name: 'Popsicle' },
            defaultUom: { symbol: 'pcs', name: 'Pieces' },
            hsnCodeDefault: '21050000',
            status: 'ACTIVE',
          },
        ]),
      },
      finishedProduct: {
        findMany: jest.fn(async () => [
          {
            id: vanillaId,
            code: 'BG101',
            name: 'VANILLA',
            categoryId: 'cat-1',
            subcategoryId: 'sub-1',
            hsnCode: '21050000',
            specifications: { gstPercent: 5 },
            cgst: 2.5,
            sgst: 2.5,
            igst: 5,
            salePrice: 370,
            totalCost: 0,
            currentStock: 5,
            openingStock: 0,
            alertLevel: 10,
            category: { id: 'cat-1', name: 'Gallon' },
            subcategory: { id: 'sub-1', name: 'Classic Cream Gallon' },
            unit: { abbreviation: 'Ltr', name: 'Liter', symbol: 'Ltr' },
            stockLevels: [{ minLevel: 10, maxLevel: 200, reorderPoint: 25 }],
          },
          {
            id: biscoffId,
            code: 'P156',
            name: 'Biscoff',
            categoryId: 'cat-2',
            subcategoryId: 'sub-2',
            hsnCode: '21050000',
            specifications: { gstPercent: 18 },
            cgst: 9,
            sgst: 9,
            igst: 18,
            salePrice: 10,
            totalCost: 0,
            currentStock: 100,
            openingStock: 0,
            alertLevel: 10,
            category: { id: 'cat-2', name: 'Popsicle' },
            subcategory: { id: 'sub-2', name: 'Popsicle Mini' },
            unit: { abbreviation: 'pcs', name: 'Pieces', symbol: 'pcs' },
            stockLevels: [{ minLevel: 10, maxLevel: 500, reorderPoint: 25 }],
          },
        ]),
      },
      productionBatchNew: {
        findMany: jest.fn(async () => [
          {
            id: 'batch-1',
            referenceNo: 'PROD20261127-0001',
            batchNo: 'PROD20261127-0001',
            productionType: 'STANDARD',
            status: 'Completed',
            qcStatus: 'EXEMPT',
            startDate: dtProd,
            goodQuantity: 110,
            quantity: 110,
            remainingQty: 0,
            subTotal: 2000,
            labourTotalCost: 200,
            ebTotalCost: 100,
            overheadAmt: 50,
            grandTotal: 2350,
            costPerUnit: 21.36,
          },
        ]),
      },
      $queryRaw: jest.fn(async () => [
        {
          id: vanillaId,
          code: 'BG101',
          name: 'VANILLA',
          subcategoryId: 'sub-1',
          openingStock: 0,
          currentStock: 5,
          salePrice: 370,
          alertLevel: 10,
          unitId: 'Ltr',
          specifications: { gstPercent: 5 },
          createdAt: dtProd,
          categoryName: 'Gallon',
          unitAbbr: 'Ltr',
          unitName: 'Liter',
          minLevel: 10,
          maxLevel: 200,
          reorderPoint: 25,
          netMovement: 5,
        },
        {
          id: biscoffId,
          code: 'P156',
          name: 'Biscoff',
          subcategoryId: 'sub-2',
          openingStock: 0,
          currentStock: 100,
          salePrice: 10,
          alertLevel: 10,
          unitId: 'pcs',
          specifications: { gstPercent: 18 },
          createdAt: dtProd,
          categoryName: 'Popsicle',
          unitAbbr: 'pcs',
          unitName: 'Pieces',
          minLevel: 10,
          maxLevel: 500,
          reorderPoint: 25,
          netMovement: 100,
        },
      ]),
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('SUM(l.remaining_qty)')) {
          return [
            { product_id: vanillaId, batch_id: 'batch-1', remaining_qty: 5 },
            { product_id: biscoffId, batch_id: 'batch-1', remaining_qty: 100 },
          ];
        }
        if (sql.includes('FROM finished_product_stock_lots l')) {
          return [
            {
              id: 'lot-1',
              product_id: vanillaId,
              batch_id: 'batch-1',
              day_output_id: 'do-1',
              day_no: 1,
              product_code: 'BG101',
              product_name: 'VANILLA',
              category_name: 'Gallon',
              uom: 'Ltr',
              product_batch_no: '271126-VAN-D1',
              product_serial_no: 'VITTA-VAN-001',
              initial_qty: 10,
              remaining_qty: 5,
              unit_cost: 200,
              mfg_date: dtProd,
              expiry_date: null,
              qc_status: 'EXEMPT',
              is_sellable: true,
              created_at: dtProd,
              batch_ref: 'PROD20261127-0001',
              prod_no: 'PROD20261127-0001',
              batch_deleted_at: null,
            },
            {
              id: 'lot-2',
              product_id: biscoffId,
              batch_id: 'batch-1',
              day_output_id: 'do-2',
              day_no: 1,
              product_code: 'P156',
              product_name: 'Biscoff',
              category_name: 'Popsicle',
              uom: 'pcs',
              product_batch_no: '271126-BIS-D1',
              product_serial_no: 'VITTA-BIS-001',
              initial_qty: 100,
              remaining_qty: 100,
              unit_cost: 3,
              mfg_date: dtProd,
              expiry_date: null,
              qc_status: 'EXEMPT',
              is_sellable: true,
              created_at: dtProd,
              batch_ref: 'PROD20261127-0001',
              prod_no: 'PROD20261127-0001',
              batch_deleted_at: null,
            },
          ];
        }
        if (sql.includes('FROM production_batch_day_outputs o')) {
          return [
            {
              id: 'do-1',
              batch_id: 'batch-1',
              day_id: 'day-1',
              day_no: 1,
              seq: 1,
              product_id: vanillaId,
              product_code: 'BG101',
              product_name: 'VANILLA',
              category_name: 'Gallon',
              subcategory_name: 'Classic Cream Gallon',
              product_batch_no: '271126-VAN-D1',
              product_serial_no: 'VITTA-VAN-001',
              actual_yield: 10,
              theoretical_qty: 10,
              unit_cost: 200,
              total_cost: 2000,
              uom: 'Ltr',
              qc_status: 'EXEMPT',
              pushed_to_sales: true,
              production_date: dtProd,
              day_status: 'COMPLETED',
              batch_day_status: 'COMPLETED',
              prod_no: 'PROD20261127-0001',
              parent_reference_no: 'PROD20261127-0001',
              created_at: dtProd,
              batch_deleted_at: null,
            },
            {
              id: 'do-2',
              batch_id: 'batch-1',
              day_id: 'day-1',
              day_no: 1,
              seq: 2,
              product_id: biscoffId,
              product_code: 'P156',
              product_name: 'Biscoff',
              category_name: 'Popsicle',
              subcategory_name: 'Popsicle Mini',
              product_batch_no: '271126-BIS-D1',
              product_serial_no: 'VITTA-BIS-001',
              actual_yield: 100,
              theoretical_qty: 100,
              unit_cost: 3,
              total_cost: 300,
              uom: 'pcs',
              qc_status: 'EXEMPT',
              pushed_to_sales: true,
              production_date: dtProd,
              day_status: 'COMPLETED',
              batch_day_status: 'COMPLETED',
              prod_no: 'PROD20261127-0001',
              parent_reference_no: 'PROD20261127-0001',
              created_at: dtProd,
              batch_deleted_at: null,
            },
          ];
        }
        return [];
      }),
      productStockMovement: {
        findMany: jest.fn(async ({ where } = {}) => {
          if (where?.type === 'order_allocation') {
            return [{ id: 'mv-out', orderId: 'ord-inv', productId: vanillaId, batchId: 'batch-1', quantity: 5, direction: -1, createdAt: dtInv }];
          }
          return [
            { id: 'mv-1', productId: vanillaId, batchId: 'batch-1', type: 'production_in', quantity: 10, direction: 1, createdAt: dtProd },
            { id: 'mv-2', productId: biscoffId, batchId: 'batch-1', type: 'production_in', quantity: 100, direction: 1, createdAt: dtProd },
            { id: 'mv-3', productId: vanillaId, orderId: 'ord-inv', batchId: 'batch-1', type: 'order_allocation', quantity: 5, direction: -1, createdAt: dtInv, order: { id: 'ord-inv', type: 'Invoice', status: 'Delivered', deletedAt: null } },
          ];
        }),
      },
      customerOrder: {
        findMany: jest.fn(async () => [
          {
            id: 'ord-inv',
            docNo: 'INV0001',
            referenceNo: 'CO-000001',
            type: 'Invoice',
            status: 'Delivered',
            paymentStatus: 'PENDING',
            createdAt: dtInv,
            deliveryDate: dtInv,
            customer: { id: 'cust-1', name: 'BOOPATHI' },
            taxType: 'INTRA_STATE',
            totalSubtotal: 1750,
            freight: 0,
            cgst: 43.75,
            sgst: 43.75,
            igst: 0,
            roundOff: 0,
            grandTotal: 1837.5,
            amountPaid: 0,
            childOrders: [],
            items: [
              {
                id: 'item-inv-1',
                productId: vanillaId,
                quantity: 5,
                unitPrice: 350,
                subtotal: 1750,
                gstRate: 5,
                cost: 0,
                uomName: 'Ltr',
                product: { code: 'BG101', name: 'VANILLA', category: { name: 'Gallon' }, subcategory: { name: 'Classic Cream Gallon' }, unit: { symbol: 'Ltr' } },
              },
            ],
          },
          {
            id: 'ord-so',
            docNo: 'SO0001',
            referenceNo: 'CO-000002',
            type: 'Sales Order',
            status: 'Ready to Invoice',
            paymentStatus: 'PENDING',
            createdAt: dtSo,
            deliveryDate: dtSo,
            customer: { id: 'cust-2', name: 'BLU GROVES' },
            taxType: 'INTRA_STATE',
            totalSubtotal: 1000,
            freight: 100,
            cgst: 99,
            sgst: 99,
            igst: 0,
            roundOff: 0,
            grandTotal: 1298,
            amountPaid: 0,
            childOrders: [],
            items: [
              {
                id: 'item-so-1',
                productId: biscoffId,
                quantity: 100,
                invoicedQty: 0,
                unitPrice: 10,
                subtotal: 1000,
                gstRate: 18,
                uomName: 'pcs',
                product: { code: 'P156', name: 'Biscoff', category: { name: 'Popsicle' }, subcategory: { name: 'Popsicle Mini' }, unit: { symbol: 'pcs' } },
              },
            ],
          },
          {
            id: 'ord-qt-conv',
            docNo: 'QT0001',
            referenceNo: 'CO-000003',
            type: 'Quotation',
            status: 'Converted',
            paymentStatus: 'PENDING',
            createdAt: dtQt,
            customer: { id: 'cust-1', name: 'BOOPATHI' },
            taxType: 'INTRA_STATE',
            totalSubtotal: 1750,
            freight: 0,
            cgst: 43.75,
            sgst: 43.75,
            igst: 0,
            roundOff: 0,
            grandTotal: 1837.5,
            amountPaid: 0,
            childOrders: [{ id: 'ord-inv', type: 'Invoice', status: 'Delivered', deletedAt: null }],
            items: [
              {
                id: 'item-qt-1',
                productId: vanillaId,
                quantity: 5,
                unitPrice: 350,
                subtotal: 1750,
                gstRate: 5,
                uomName: 'Ltr',
              },
            ],
          },
        ]),
      },
      customerOrderItem: {
        findMany: jest.fn(async () => [
          {
            id: 'item-inv-1',
            productId: vanillaId,
            quantity: 5,
            invoicedQty: 5,
            unitPrice: 350,
            subtotal: 1750,
            gstRate: 5,
            order: {
              id: 'ord-inv',
              docNo: 'INV0001',
              referenceNo: 'CO-000001',
              type: 'Invoice',
              status: 'Delivered',
              deletedAt: null,
              createdAt: dtInv,
              customerName: 'BOOPATHI',
              childOrders: [],
            },
          },
          {
            id: 'item-so-1',
            productId: biscoffId,
            quantity: 100,
            invoicedQty: 0,
            unitPrice: 10,
            subtotal: 1000,
            gstRate: 18,
            order: {
              id: 'ord-so',
              docNo: 'SO0001',
              referenceNo: 'CO-000002',
              type: 'Sales Order',
              status: 'Ready to Invoice',
              deletedAt: null,
              createdAt: dtSo,
              customerName: 'BLU GROVES',
              childOrders: [],
            },
          },
        ]),
      },
      productWastage: { findMany: jest.fn(async () => []) },
      salesReturn: { findMany: jest.fn(async () => []) },
      salesReturnItem: { findMany: jest.fn(async () => []) },
    };

    const report = await buildProductAuditReport(mockPrisma, { fetchedAt: '2026-12-11T08:30:00.000Z' });

    // Summary totals check (Production 110 - Invoice OUT 5 = Closing 105)
    expect(report.summary.totalProducts).toBe(2);
    expect(report.summary.categoryCount).toBe(2);
    expect(report.summary.subcategoryCount).toBe(2);
    expect(report.summary.totalProdInQty).toBe(110);
    expect(report.summary.invoiceOutQty).toBe(5);
    expect(report.summary.totalCurrentStock).toBe(105);

    // Closing Stock GST verification:
    // BG101: 5 * 370 = 1850 (5% GST = 92.50, Incl = 1942.50)
    // P156: 100 * 10 = 1000 (18% GST = 180.00, Incl = 1180.00)
    expect(report.summary.closingStockExclGst).toBe(2850);
    expect(report.summary.closingStockGstAmt).toBe(272.5);
    expect(report.summary.closingStockInclGst).toBe(3122.5);

    // FIFO Invoice OUT Cost check (5 * 200 = 1000 even though order item.cost stored 0)
    expect(report.summary.invoiceOutFifoCost).toBe(1000);
    expect(report.summary.invoiceOutExclGst).toBe(1750);
    expect(report.summary.invoiceOutGstAmt).toBe(87.5);
    expect(report.summary.invoiceOutWithGst).toBe(1837.5);

    // Converted QT must NOT inflate Waiting Pipeline or Top Ordered
    expect(report.summary.waitingSoCount).toBe(1);
    expect(report.summary.waitingQtCount).toBe(0);
    expect(report.summary.waitingQtyTotal).toBe(100);
    expect(report.topOrdered[0].code).toBe('P156');
    expect(report.topOrdered[0].totalOrderedQty).toBe(100);
    expect(report.topProduction[0].code).toBe('P156');
    expect(report.lowStockAlerts.length).toBe(1);
    expect(report.lowStockAlerts[0].code).toBe('BG101');
    expect(report.charts.lifecycleTaxComparison).toHaveLength(4);
    expect(report.charts.gstSlabDistribution).toHaveLength(2);
  });
});
