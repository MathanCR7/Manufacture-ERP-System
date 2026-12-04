jest.mock('../../src/database/prisma', () => ({
  productionBatchNew: {
    groupBy: jest.fn(),
    aggregate: jest.fn()
  },
  labProductionTestNew: {
    count: jest.fn()
  },
  productionLoss: {
    findMany: jest.fn()
  },
  $queryRawUnsafe: jest.fn()
}));

const prisma = require('../../src/database/prisma');
const dashboardController = require('../../src/modules/dashboard/dashboard.controller');

function createMockRes() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    set(k, v) {
      this.headers[k] = v;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

describe('Production Dashboard Command Center Controller', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    prisma.productionBatchNew.groupBy.mockResolvedValue([
      { status: 'In Progress', _count: 1 },
      { status: 'Completed', _count: 1 }
    ]);
    prisma.productionBatchNew.aggregate.mockResolvedValue({
      _sum: { quantity: 1000, partiallyDoneQty: 900, actualOutput: 900 },
      _count: 2
    });
    prisma.labProductionTestNew.count.mockResolvedValue(1);
    prisma.productionLoss.findMany.mockResolvedValue([]);

    prisma.$queryRawUnsafe.mockImplementation(async (sql) => {
      if (sql.includes('FROM production_batches pb')) {
        return [
          {
            id: 'batch-1',
            reference_no: 'PROD20261127-0001',
            batch_no: '271126',
            short_batch_code: '271126',
            production_type: 'STANDARD',
            status: 'Completed',
            is_finalized: true,
            floor_stage: 'STEP5_COMPLETE',
            resolved_base_name: 'Kulfi Base',
            resolved_product_name: 'Malai Kulfi',
            quantity: 1000,
            good_quantity: 920,
            actual_output: 920,
            rejected_quantity: 10,
            merged_pre_evap_ml: 326200,
            evaporation_loss_ml: 32620,
            evaporation_rate_pct: 10,
            net_post_evap_mix_ml: 293580,
            remaining_mix_balance_ml: 0,
            total_cost: 317468.6,
            cost_per_unit: 345.07,
            lab_test_required: false,
            start_date: '2026-11-27T06:00:00.000Z',
            created_at: '2026-11-27T06:00:00.000Z'
          },
          {
            id: 'batch-2',
            reference_no: 'PROD20261128-0002',
            batch_no: '281126',
            short_batch_code: '281126',
            production_type: 'STANDARD',
            status: 'In Progress',
            is_finalized: false,
            floor_stage: 'STEP3_ALLOC',
            resolved_base_name: 'Choco Base',
            resolved_product_name: 'Choco Bar',
            quantity: 500,
            good_quantity: 350,
            actual_output: 350,
            rejected_quantity: 5,
            merged_pre_evap_ml: 100000,
            evaporation_loss_ml: 10000,
            evaporation_rate_pct: 10,
            net_post_evap_mix_ml: 90000,
            remaining_mix_balance_ml: 30000,
            total_cost: 80000,
            cost_per_unit: 228.57,
            lab_test_required: true,
            qc_status: 'PENDING',
            start_date: '2026-11-28T06:00:00.000Z',
            created_at: '2026-11-28T06:00:00.000Z'
          }
        ];
      }
      if (sql.includes('FROM production_batch_days d')) {
        return [
          {
            id: 'day-1',
            batch_id: 'batch-1',
            day_no: 1,
            day_batch_code: '271126',
            production_date: '2026-11-27T00:00:00.000Z',
            status: 'COMPLETED',
            opening_mix_ml: 293580,
            allocated_mix_ml: 293580,
            total_output_qty: 920,
            total_rejected_qty: 10,
            base_rm_cost: 200000,
            eb_total_cost: 1500,
            eb_units_kwh: 120,
            labour_total_cost: 5000,
            overhead_amt: 2000,
            day_grand_total: 317468.6,
            assigned_users: ['u1', 'u2']
          },
          {
            id: 'day-2',
            batch_id: 'batch-2',
            day_no: 1,
            day_batch_code: '281126',
            production_date: '2026-11-28T00:00:00.000Z',
            status: 'IN_PROGRESS',
            opening_mix_ml: 90000,
            allocated_mix_ml: 60000,
            total_output_qty: 350,
            total_rejected_qty: 5,
            base_rm_cost: 50000,
            eb_total_cost: 800,
            eb_units_kwh: 60,
            labour_total_cost: 2500,
            overhead_amt: 1000,
            day_grand_total: 80000,
            assigned_users: ['u1']
          }
        ];
      }
      if (sql.includes('FROM production_batch_day_outputs o')) {
        return [
          {
            id: 'out-1',
            batch_id: 'batch-1',
            day_no: 1,
            product_id: 'prod-1',
            product_name: 'Malai Kulfi',
            uom: 'pcs',
            theoretical_qty: 1000,
            actual_yield: 920,
            reject_output: 10,
            allocated_base_ml: 293580,
            product_rm_cost: 108968.6,
            total_cost: 317468.6,
            use_mould: true,
            mould_id: 'm1',
            mould_code: 'MLD-01',
            mould_name: 'Classic Kulfi Mould',
            trays: 20
          },
          {
            id: 'out-2',
            batch_id: 'batch-2',
            day_no: 1,
            product_id: 'prod-2',
            product_name: 'Choco Bar',
            uom: 'pcs',
            theoretical_qty: 500,
            actual_yield: 350,
            reject_output: 5,
            allocated_base_ml: 60000,
            product_rm_cost: 25700,
            total_cost: 80000,
            use_mould: false,
            mould_id: null
          }
        ];
      }
      if (sql.includes('FROM production_batch_rm_line')) {
        return [];
      }
      if (sql.includes('FROM ice_cream_moulds')) {
        return [{ total: 5, active: 5 }];
      }
      return [];
    });
  });

  test('returns no-cache headers, comparative chart datasets, mix liters, attention severities, and full costs for MAIN_MASTER', async () => {
    const req = {
      user: { role: 'MAIN_MASTER' },
      query: { period: 'all_time', productionType: 'ALL', status: 'ALL' }
    };
    const res = createMockRes();
    const next = jest.fn();

    await dashboardController.getProductionDashboard(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.headers['Cache-Control']).toContain('no-store');
    expect(res.body.canViewCost).toBe(true);
    expect(res.body.hasAnyData).toBe(true);
    expect(res.body.allTimeBatchesCount).toBe(2);
    expect(res.body.totalBatches).toBe(2);
    expect(res.body.financialSummary.totalProductionCost).toBeCloseTo(397468.6, 1);

    // Comparative series
    expect(Array.isArray(res.body.dailyTrend)).toBe(true);
    expect(res.body.dailyTrend).toHaveLength(2);
    expect(res.body.dailyTrend[0]).toMatchObject({
      plannedQty: 1000,
      goodQty: 920,
      openingMixLtr: 293.58,
      allocatedMixLtr: 293.58
    });
    expect(Array.isArray(res.body.batchComparison)).toBe(true);
    expect(res.body.batchComparison).toHaveLength(2);
    expect(res.body.batchComparison[0]).toHaveProperty('preEvapLtr');
    expect(res.body.batchComparison[0]).toHaveProperty('postEvapLtr');
    expect(res.body.batchComparison[0]).toHaveProperty('totalCost');

    // Attention strip uppercase severities & ml/ltr formatting
    expect(res.body.attentionItems.some((a) => a.severity === 'WARNING' && a.title.includes('ltr'))).toBe(true);
    expect(res.body.attentionItems.some((a) => a.severity === 'CRITICAL')).toBe(true);
  });

  test('strictly masks all financial amounts & cost fields for PRODUCTION_STAFF', async () => {
    const req = {
      user: { role: 'PRODUCTION_STAFF' },
      query: { period: 'all_time', productionType: 'ALL', status: 'ALL' }
    };
    const res = createMockRes();
    const next = jest.fn();

    await dashboardController.getProductionDashboard(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.body.canViewCost).toBe(false);
    expect(res.body.financialSummary).toBeNull();
    expect(res.body.costBreakdown).toEqual([]);
    expect(res.body.totalLossVal).toBeUndefined();

    res.body.recentBatches.forEach((b) => {
      expect(b.totalCost).toBeUndefined();
      expect(b.costPerUnit).toBeUndefined();
      expect(b.labourTotalCost).toBeUndefined();
      expect(b.baseRmCost).toBeUndefined();
    });
    res.body.batchComparison.forEach((bc) => {
      expect(bc.totalCost).toBeUndefined();
      expect(bc.costPerUnit).toBeUndefined();
    });
    res.body.topProducts.forEach((p) => {
      expect(p.totalCost).toBeUndefined();
      expect(p.avgUnitCost).toBeUndefined();
    });
    res.body.baseUtilization.forEach((u) => {
      expect(u.totalCost).toBeUndefined();
    });
  });

  test('reports hasAnyData=true and allTimeBatchesCount>0 when current period filter matches 0 batches', async () => {
    prisma.$queryRawUnsafe.mockImplementation(async (sql) => {
      if (sql.includes('FROM production_batches pb')) return [];
      if (sql.includes('FROM ice_cream_moulds')) return [{ total: 5, active: 5 }];
      return [];
    });

    const req = {
      user: { role: 'ADMIN' },
      query: { period: 'today', productionType: 'ALL', status: 'ALL' }
    };
    const res = createMockRes();
    const next = jest.fn();

    await dashboardController.getProductionDashboard(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.body.totalBatches).toBe(0);
    expect(res.body.allTimeBatchesCount).toBe(2);
    expect(res.body.hasAnyData).toBe(true);
  });

  test('returns all scoped batches without artificial 25-row truncation for full pagination', async () => {
    const manyBatches = Array.from({ length: 30 }, (_, i) => ({
      id: `batch-${i + 1}`,
      reference_no: `PROD20261201-${String(i + 1).padStart(4, '0')}`,
      batch_no: `011226`,
      short_batch_code: `011226`,
      production_type: 'STANDARD',
      status: 'Completed',
      is_finalized: true,
      floor_stage: 'STEP5_COMPLETE',
      resolved_base_name: 'Kulfi Base',
      resolved_product_name: 'Malai Kulfi',
      quantity: 100,
      good_quantity: 95,
      actual_output: 95,
      rejected_quantity: 0,
      merged_pre_evap_ml: 10000,
      evaporation_loss_ml: 1000,
      evaporation_rate_pct: 10,
      net_post_evap_mix_ml: 9000,
      remaining_mix_balance_ml: 0,
      total_cost: 5000,
      cost_per_unit: 52.63,
      lab_test_required: false,
      start_date: '2026-12-01T06:00:00.000Z',
      created_at: '2026-12-01T06:00:00.000Z'
    }));

    prisma.$queryRawUnsafe.mockImplementation(async (sql) => {
      if (sql.includes('FROM production_batches pb')) return manyBatches;
      if (sql.includes('FROM ice_cream_moulds')) return [{ total: 5, active: 5 }];
      return [];
    });

    const req = {
      user: { role: 'MAIN_MASTER' },
      query: { period: 'all_time', productionType: 'ALL', status: 'ALL' }
    };
    const res = createMockRes();
    const next = jest.fn();

    await dashboardController.getProductionDashboard(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.body.recentBatches).toHaveLength(30);
    expect(res.body.batchComparison).toHaveLength(8);
  });
});
