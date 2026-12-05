jest.mock('../../src/database/prisma', () => ({
  inventoryBatch: { findFirst: jest.fn() },
  rawMaterial: { findFirst: jest.fn(), findMany: jest.fn() },
  rawMaterialPO: { findMany: jest.fn() },
  nonInventoryItem: { findFirst: jest.fn() }
}));

const prisma = require('../../src/database/prisma');
const liveRateController = require('../../src/modules/production/liveRate.controller');

describe('LiveRateController GST / Tax Consistency', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function mockRes() {
    const res = {
      statusCode: 200,
      payload: null,
      status: jest.fn(function (code) {
        this.statusCode = code;
        return this;
      }),
      json: jest.fn(function (data) {
        this.payload = data;
        return this;
      })
    };
    return res;
  }

  it('includes GST on multi-item PO batch lookup instead of returning Excl-GST unitPrice', async () => {
    prisma.inventoryBatch.findFirst.mockResolvedValue({
      id: 'lot-1',
      batchNumber: 'BATCH-CHOCO-001',
      rawMaterialId: 'rm-choco',
      rawMaterialName: 'CHOCOLATE DARK COVER',
      receivedQty: 100,
      netQty: 98,
      uom: { abbreviation: 'kg' },
      po: {
        id: 'po-1',
        referenceNo: 'PO-0001',
        createdAt: new Date('2026-08-14'),
        supplier: { name: 'Cocoa Vendor' },
        items: [
          {
            id: 'rm-choco',
            rmId: 'rm-choco',
            name: 'CHOCOLATE DARK COVER',
            quantity: 100,
            unitPrice: 215.8333,
            subtotal: 21583.33,
            gstApplicable: true,
            gstPercentage: 5
          }
        ]
      }
    });

    const req = { query: { batchId: 'lot-1', allocatedQty: 2 } };
    const res = mockRes();
    const next = jest.fn();

    await liveRateController.getLiveRate(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.payload.taxIncluded).toBe(true);
    expect(res.payload.gstPercentage).toBe(5);
    expect(res.payload.rateWithoutTax).toBeCloseTo(215.8333, 2);
    expect(res.payload.rateWithTax).toBeCloseTo(226.625, 2);
    expect(res.payload.rate).toBeCloseTo(226.625, 2);
    expect(res.payload.allocatedAmount).toBeCloseTo(453.25, 2);
  });

  it('includes GST on LATEST_PO multi-item lookup for rawMaterialId', async () => {
    prisma.rawMaterial.findMany.mockResolvedValue([
      { id: 'rm-sugar', code: 'RM-00002', name: 'SUGAR WHITE', ratePerUnit: 52.5 }
    ]);
    prisma.rawMaterialPO.findMany.mockResolvedValue([
      {
        id: 'po-2',
        referenceNo: 'PO-0002',
        createdAt: new Date('2026-09-01'),
        supplier: { name: 'Sugar Mill' },
        uom: { abbreviation: 'KG' },
        items: [
          {
            id: 'rm-sugar',
            quantity: 50,
            unitPrice: 50,
            subtotal: 2500,
            gstApplicable: true,
            gstPercentage: 5,
            uom: 'KG'
          }
        ]
      }
    ]);

    const req = { query: { rawMaterialId: 'rm-sugar', targetUom: 'KG', allocatedQty: 10 } };
    const res = mockRes();
    const next = jest.fn();

    await liveRateController.getLiveRate(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.payload.source).toBe('LATEST_PO');
    expect(res.payload.rateWithoutTax).toBe(50);
    expect(res.payload.rateWithTax).toBe(52.5);
    expect(res.payload.rate).toBe(52.5);
    expect(res.payload.allocatedAmount).toBe(525);
  });
});
