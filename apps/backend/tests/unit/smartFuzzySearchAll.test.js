const { filterAndRankFuzzy, scoreFuzzyMatch } = require('../../src/utils/smartFuzzyMatch');

const mockPrisma = {
  rawMaterialPO: { findMany: jest.fn() },
  gRNReceive: { findMany: jest.fn() },
  supplier: { findMany: jest.fn() },
  customer: { findMany: jest.fn() },
  rawMaterial: { findMany: jest.fn() },
  purchaseReturn: { findMany: jest.fn() },
  inventoryBatch: { findMany: jest.fn() },
  rMWaste: { findMany: jest.fn() }
};

jest.mock('../../src/database/prisma', () => mockPrisma);

const { search: globalSearchHandler } = require('../../src/modules/search/search.controller');
const partiesRepo = require('../../src/modules/parties/parties.repository');
const { searchHsn } = require('../../src/modules/search/hsn.controller');

describe('smartFuzzyMatch & Global ERP Search', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('scoreFuzzyMatch & filterAndRankFuzzy handle typos, zero-collapsed codes, and bounded subsequences', () => {
    expect(scoreFuzzyMatch('rm78', ['RM-00078', 'Chocolate Dark Cover']).matched).toBe(true);
    expect(scoreFuzzyMatch('choclte', ['Belgian Chocolate Essence']).matched).toBe(true);
    expect(scoreFuzzyMatch('blg ess', ['Belgian Chocolate Essence']).matched).toBe(true);

    const rows = [
      { id: '1', name: 'Milk Raw', code: 'RM-00001' },
      { id: '2', name: 'Chocolate Dark Cover', code: 'RM-00078' },
      { id: '3', name: 'Chocolate', code: 'RM-00080' }
    ];
    const ranked = filterAndRankFuzzy(rows, 'chocolat', (r) => [r.name, r.code]);
    expect(ranked.map((r) => r.id)).toEqual(['3', '2']);
  });

  test('GET /api/search controller finds misspelled raw materials and space-collapsed POs', async () => {
    mockPrisma.rawMaterialPO.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'po-1', referenceNo: 'PO-2026-0040', name: 'Cocoa Order', status: 'APPROVED' }]);
    mockPrisma.gRNReceive.findMany.mockResolvedValue([]);
    mockPrisma.supplier.findMany.mockResolvedValue([]);
    mockPrisma.customer.findMany.mockResolvedValue([]);
    mockPrisma.rawMaterial.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'rm-1', name: 'Milk Raw', code: 'RM-00001', currentStock: 10 },
        { id: 'rm-2', name: 'Chocolate Dark Cover', code: 'RM-00078', currentStock: 98 }
      ]);
    mockPrisma.purchaseReturn.findMany.mockResolvedValue([]);
    mockPrisma.inventoryBatch.findMany.mockResolvedValue([]);
    mockPrisma.rMWaste.findMany.mockResolvedValue([]);

    const jsonMock = jest.fn();
    const res = { json: jsonMock };
    const next = jest.fn();

    await globalSearchHandler({ query: { q: 'choclte' } }, res, next);
    expect(next).not.toHaveBeenCalled();
    const payload = jsonMock.mock.calls[0][0];
    expect(payload.results.rawMaterials.map((r) => r.label)).toEqual(['Chocolate Dark Cover']);
    expect(payload.results.purchaseOrders).toEqual([]);
  });

  test('partiesRepository lookupSuppliers & lookupCustomers return fuzzy typo matches without DB mutations', async () => {
    mockPrisma.supplier.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 's1', name: 'Aroma Flavours Pvt Ltd', contactPerson: 'Ramesh', phone: '9876543210', email: 'aroma@example.com', gstin: '33ABCDE1234F1Z5' },
        { id: 's2', name: 'Sri Krishna Dairy', contactPerson: 'Suresh', phone: '9123456789', email: 'dairy@example.com', gstin: '33ZZZZZ1111A1Z1' }
      ]);

    const suppliers = await partiesRepo.lookupSuppliers('aroma flavrs');
    expect(suppliers.map((s) => s.id)).toEqual(['s1']);

    mockPrisma.customer.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'c1', name: 'Sridhar Distributors', contactPerson: 'Sridhar', phone: '9629308251', email: 'sridhar@example.com', gstin: null },
        { id: 'c2', name: 'Metro Supermart', contactPerson: 'Anand', phone: '9000011111', email: 'metro@example.com', gstin: null }
      ]);

    const customers = await partiesRepo.lookupCustomers('sriddhar');
    expect(customers.map((c) => c.id)).toEqual(['c1']);
  });

  test('searchHsn controller falls back to fuzzy matching on misspelled product descriptions', async () => {
    const jsonMock = jest.fn();
    const res = { json: jsonMock };
    const next = jest.fn();

    await searchHsn({ query: { q: 'choclte', limit: '10' } }, res, next);
    expect(next).not.toHaveBeenCalled();
    const payload = jsonMock.mock.calls[0][0];
    expect(payload.success).toBe(true);
    expect(Array.isArray(payload.results)).toBe(true);
  });

  test('applies fuzzy logic only to letters: p187 rejects P107/P117, ps81 matches P1781, text-only stays fuzzy', () => {
    const items = [
      { code: 'P107', name: 'Semiya Rose Milk' },
      { code: 'P117', name: 'Blueberry' },
      { code: 'K117', name: 'Kulfi Blueberry' },
      { code: 'P157', name: 'Brownie Choco' },
      { code: 'P186', name: 'Mango Blast' },
      { code: 'P187', name: 'Special Biscoff' },
      { code: 'P1781', name: 'Classic Treat' },
      { code: 'P1782', name: 'Classic Other' },
      { code: 'K1781', name: 'Kulfi Treat' },
      { code: 'P11', name: '7Up Soda' },
    ];

    const byQuery = (q) => filterAndRankFuzzy(items, q, (x) => [x.code, x.name]).map((x) => x.code);

    expect(byQuery('p187')).toEqual(['P187']);
    expect(byQuery('187')).toEqual(['P187']);
    expect(byQuery('ps81')).toEqual(['P1781']);
    expect(byQuery('ps 81')).toEqual(['P1781']);
    expect(byQuery('p117')).toEqual(['P117']);
    expect(byQuery('bluberry')).toEqual(['P117', 'K117']);
    expect(scoreFuzzyMatch('p187', ['P107']).matched).toBe(false);
    expect(scoreFuzzyMatch('ps81', ['P1781']).matched).toBe(true);
  });
});
