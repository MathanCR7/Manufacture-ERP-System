const prisma = require('../../database/prisma');

const fmtNum = (v) => parseFloat((v || 0).toString());

class DashboardController {

  // ─────────────────────────── ORIGINAL SUMMARY ───────────────────────────
  async getDashboardSummary(req, res, next) {
    try {
      const [totalProducts, totalRm, totalSupplier, totalCustomer] = await Promise.all([
        prisma.productionBatch.count({ where: { status: 'COMPLETED' } }),
        prisma.rawMaterial.count(),
        prisma.supplier.count(),
        prisma.customer.count()
      ]);

      const currentYear = new Date().getFullYear();
      const expenses = await prisma.expense.findMany({
        where: { date: { gte: new Date(`${currentYear}-01-01`), lte: new Date(`${currentYear}-12-31`) } }
      });

      const monthNames = ["January","February","March","April","May","June","July","August","September","October","November","December"];
      const moneyFlowMap = {};
      monthNames.forEach(m => { moneyFlowMap[m] = { name: m, Purchases: 0, Expenses: 0 }; });
      expenses.forEach(exp => {
        const month = monthNames[new Date(exp.date).getMonth()];
        if (moneyFlowMap[month]) moneyFlowMap[month].Expenses += fmtNum(exp.amount);
      });

      const pos = await prisma.rawMaterialPO.findMany({
        where: { createdAt: { gte: new Date(`${currentYear}-01-01`), lte: new Date(`${currentYear}-12-31`) } }
      });
      pos.forEach(po => {
        const month = monthNames[new Date(po.createdAt).getMonth()];
        if (moneyFlowMap[month]) moneyFlowMap[month].Purchases += fmtNum(po.amount);
      });

      const moneyFlowData = Object.values(moneyFlowMap).slice(0, 6);
      const rawProductions = await prisma.productionBatch.findMany({
        where: { status: 'IN_PROGRESS' }, take: 5, orderBy: { createdAt: 'desc' }, include: { idRegistry: true }
      });

      const runningProductions = rawProductions.map(b => ({
        referenceNo: `MP-${b.id.substring(0, 6).toUpperCase()}`,
        product: b.idRegistry?.id || 'Unknown',
        startDate: b.createdAt,
        consumedTime: `${Math.floor((new Date() - new Date(b.createdAt)) / 3600000)} Hour(s)`,
        productionCost: `INR ${b.actualRmUsed || 0}`,
        salePrice: '-'
      }));

      const expiredTests = await prisma.labProductionTest.findMany({
        where: { expiryDate: { lte: new Date() } }, include: { batch: true }, take: 5
      });
      const expireProducts = expiredTests.map(test => ({
        production: `MP-${test.batchId.substring(0, 6).toUpperCase()}`,
        name: 'Batch Product', code: `QC-${test.id.substring(0, 6).toUpperCase()}`,
        expiryDate: test.expiryDate ? test.expiryDate.toLocaleDateString() : 'N/A', status: 'expired'
      }));

      const allRms = await prisma.rawMaterial.findMany();
      const lowRmStock = allRms.filter(rm => Number(rm.currentStock) <= Number(rm.alertLevel)).slice(0, 10)
        .map(rm => ({ code: rm.code, name: rm.name, currentStock: rm.currentStock }));

      const suppliersWithReceivables = await prisma.supplier.findMany({ where: { openingBalance: { gt: 0 } }, take: 5 });
      const supplierReceivables = suppliersWithReceivables.map(s => ({
        date: s.createdAt.toLocaleDateString(), supplier: s.name, amount: `INR ${s.openingBalance}`
      }));

      const customersWithPayables = await prisma.customer.findMany({ where: { openingBalance: { gt: 0 } }, take: 5 });
      const customerPayables = customersWithPayables.map(c => ({
        referenceNo: c.id.substring(0, 6).toUpperCase(), date: c.createdAt.toLocaleDateString(),
        customer: c.name, amount: `INR ${c.openingBalance}`
      }));

      const usersData = await prisma.user.findMany({ select: { id: true, name: true, role: true, isActive: true }, take: 5 });
      const pendingPOs = await prisma.rawMaterialPO.findMany({ where: { status: 'PENDING' }, include: { idRegistry: true, supplier: true }, take: 5 });
      const poDetails = pendingPOs.map(po => ({
        id: po.id, referenceNo: po.referenceNo || 'N/A', rm: po.idRegistry?.id || 'Unknown',
        supplier: po.supplier?.name || 'Unknown', quantity: `${po.quantity} Units`, status: po.status
      }));

      const pendingRMLabTests = await prisma.gRNReceive.findMany({
        where: {
          status: 'PENDING_LAB',
          po: {
            status: {
              notIn: ['PENDING', 'DELETED']
            }
          }
        },
        include: { po: { include: { supplier: true } } },
        take: 5,
        orderBy: { createdAt: 'desc' }
      });
      const labAssistantTasks = pendingRMLabTests.map(grn => ({
        id: grn.id.substring(0, 8).toUpperCase(), grnId: grn.id,
        grnRef: grn.referenceNo || 'N/A', supplier: grn.po?.supplier?.name || 'Unknown', status: grn.status
      }));

      res.json({
        topMetrics: { totalProduct: totalProducts || 0, totalRm: totalRm || 0, totalSupplier: totalSupplier || 0, totalCustomer: totalCustomer || 0 },
        moneyFlowData, accountBalanceData: [], runningProductions, runningCustomerOrders: [],
        lowRmStock, expireProducts, supplierReceivables, customerPayables, usersData, poDetails, labAssistantTasks
      });
    } catch (error) { next(error); }
  }

  // ─────────────────────────── EXECUTIVE DASHBOARD ───────────────────────────
  async getExecutiveDashboard(req, res, next) {
    try {
      const now = new Date();
      const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
      const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1, 0, 0, 0, 0));
      const startOfLastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1, 0, 0, 0, 0));
      const endOfLastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 23, 59, 59, 999));

      // Revenue and Direct Costs from orders
      const [totalOrderRevenue, lastMonthRevenue, currentMonthRevenue, totalOrderCosts] = await Promise.all([
        prisma.customerOrder.aggregate({ _sum: { grandTotal: true }, where: { deletedAt: null } }),
        prisma.customerOrder.aggregate({ _sum: { grandTotal: true }, where: { deletedAt: null, createdAt: { gte: startOfLastMonth, lte: endOfLastMonth } } }),
        prisma.customerOrder.aggregate({ _sum: { grandTotal: true }, where: { deletedAt: null, createdAt: { gte: startOfMonth } } }),
        prisma.customerOrder.aggregate({ _sum: { totalCost: true }, where: { deletedAt: null } })
      ]);

      // General operational expenses
      const totalExpenses = await prisma.expense.aggregate({ _sum: { amount: true } });
      const totalPurchases = await prisma.rawMaterialPO.aggregate({ _sum: { amount: true } });

      // Order pipeline
      const orderCounts = await prisma.customerOrder.groupBy({
        by: ['status'], _count: true,
        where: { deletedAt: null }
      });

      // Production batches and OEE stats
      const batchStatusCounts = await prisma.productionBatchNew.groupBy({
        by: ['status'], _count: true, where: { deletedAt: null }
      });
      const statusMap = {};
      batchStatusCounts.forEach(s => { statusMap[s.status] = s._count; });

      const completedBatches = (statusMap['Completed'] || 0) + (statusMap['qc_passed'] || 0);
      const inProgressBatches = statusMap['In Progress'] || 0;
      const totalBatches = Object.values(statusMap).reduce((a, b) => a + b, 0);

      // Production quantity summary
      const batchesForOee = await prisma.productionBatchNew.findMany({
        where: { deletedAt: null },
        select: { quantity: true, partiallyDoneQty: true, actualOutput: true, status: true }
      });
      let totalPlanned = 0;
      let totalActual = 0;
      batchesForOee.forEach(b => {
        const qty = fmtNum(b.quantity);
        totalPlanned += qty;
        if (['Completed', 'qc_passed', 'qc_failed'].includes(b.status)) {
          totalActual += b.actualOutput !== null && b.actualOutput !== undefined ? fmtNum(b.actualOutput) : qty;
        } else {
          totalActual += fmtNum(b.partiallyDoneQty);
        }
      });

      // QC pass/fail rates
      const qcPassed = await prisma.labProductionTestNew.count({ where: { result: { in: ['Pass', 'pass'] } } });
      const qcFailed = await prisma.labProductionTestNew.count({ where: { result: { in: ['Fail', 'fail'] } } });
      const totalQc = qcPassed + qcFailed;
      const qcPassRate = totalQc > 0 ? ((qcPassed / totalQc) * 100).toFixed(1) : 0;

      // OEE Component Breakdown
      const availability = totalBatches > 0 ? Math.min(100, (completedBatches + inProgressBatches) / totalBatches * 100) : 0;
      const performance = totalPlanned > 0 ? Math.min(100, (totalActual / totalPlanned) * 100) : 0;
      const quality = parseFloat(qcPassRate);
      const oeeScore = totalBatches > 0 ? Math.round((availability / 100) * (performance / 100) * (quality / 100) * 100) : 0;

      // Inventory value (raw materials)
      const rawMaterials = await prisma.rawMaterial.findMany({ select: { currentStock: true, ratePerUnit: true } });
      const rmInventoryValue = rawMaterials.reduce((sum, rm) => sum + fmtNum(rm.currentStock) * fmtNum(rm.ratePerUnit), 0);

      // Finished product inventory value
      const finishedProducts = await prisma.finishedProduct.findMany({
        select: { currentStock: true, salePrice: true, openingStock: true }, where: { deletedAt: null }
      });
      const fpInventoryValue = finishedProducts.reduce((sum, fp) => {
        const stock = fmtNum(fp.currentStock) + fmtNum(fp.openingStock);
        return sum + stock * fmtNum(fp.salePrice);
      }, 0);

      // Top products by orders
      const topProductOrders = await prisma.customerOrderItem.groupBy({
        by: ['productId'],
        where: { order: { deletedAt: null } },
        _sum: { quantity: true, subtotal: true },
        orderBy: { _sum: { subtotal: 'desc' } },
        take: 5
      });
      const topProductIds = topProductOrders.map(x => x.productId).filter(Boolean);
      const topProductData = topProductIds.length > 0 ? await prisma.finishedProduct.findMany({ where: { id: { in: topProductIds } }, select: { id: true, name: true } }) : [];
      const topProducts = topProductOrders.map(p => {
        const prod = topProductData.find(d => d.id === p.productId);
        return { name: prod?.name || 'Unknown', revenue: fmtNum(p._sum.subtotal), qty: fmtNum(p._sum.quantity) };
      });

      // Top customers
      const topCustomerOrders = await prisma.customerOrder.groupBy({
        by: ['customerId'], _sum: { grandTotal: true }, orderBy: { _sum: { grandTotal: 'desc' } }, take: 5,
        where: { deletedAt: null }
      });
      const topCustomerIds = topCustomerOrders.map(x => x.customerId);
      const topCustomerData = await prisma.customer.findMany({ where: { id: { in: topCustomerIds } }, select: { id: true, name: true } });
      const topCustomers = topCustomerOrders.map(c => {
        const cust = topCustomerData.find(d => d.id === c.customerId);
        return { name: cust?.name || 'Unknown', revenue: fmtNum(c._sum.grandTotal) };
      });

      // Monthly revenue trend (last 12 months)
      const monthlyRevenue = [];
      for (let i = 11; i >= 0; i--) {
        const d = new Date();
        d.setDate(1); // avoid JavaScript setMonth month-length rollover bug
        d.setMonth(d.getMonth() - i);
        const start = new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0));
        const nextStart = new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1, 0, 0, 0, 0));
        const rev = await prisma.customerOrder.aggregate({
          _sum: { grandTotal: true }, where: { deletedAt: null, createdAt: { gte: start, lt: nextStart } }
        });
        const exp = await prisma.expense.aggregate({
          _sum: { amount: true }, where: { date: { gte: start, lt: nextStart } }
        });
        monthlyRevenue.push({
          month: d.toLocaleString('default', { month: 'short' }),
          revenue: fmtNum(rev._sum.grandTotal),
          expenses: fmtNum(exp._sum.amount)
        });
      }

      const totalRevenue = fmtNum(totalOrderRevenue._sum.grandTotal);
      const directCostsVal = fmtNum(totalOrderCosts._sum.totalCost);
      const generalExpensesVal = fmtNum(totalExpenses._sum.amount);
      const totalExpensesVal = directCostsVal + generalExpensesVal;
      const netProfit = totalRevenue - totalExpensesVal;

      const orderPipeline = {};
      orderCounts.forEach(o => { orderPipeline[o.status] = o._count; });

      const lastMonthRev = fmtNum(lastMonthRevenue._sum.grandTotal);
      const currentMonthRev = fmtNum(currentMonthRevenue._sum.grandTotal);
      const revenueGrowth = lastMonthRev > 0 ? ((currentMonthRev - lastMonthRev) / lastMonthRev * 100).toFixed(1) : 0;

      res.json({
        totalRevenue,
        currentMonthRevenue: currentMonthRev,
        revenueGrowth,
        netProfit,
        profitMargin: totalRevenue > 0 ? ((netProfit / totalRevenue) * 100).toFixed(1) : 0,
        totalExpenses: totalExpensesVal,
        totalGeneralExpenses: generalExpensesVal,
        totalDirectCosts: directCostsVal,
        orderPipeline,
        oeeScore,
        availability: parseFloat(availability.toFixed(1)),
        performance: parseFloat(performance.toFixed(1)),
        quality: parseFloat(quality.toFixed(1)),
        inventoryValue: rmInventoryValue + fpInventoryValue,
        rmInventoryValue,
        fpInventoryValue,
        topProducts,
        topCustomers,
        monthlyRevenue,
        activeBatches: inProgressBatches,
        completedBatches,
        totalBatches
      });
    } catch (error) { next(error); }
  }

  // ─────────────────────────── SALES DASHBOARD ───────────────────────────
  async getSalesDashboard(req, res, next) {
    try {
      const now = new Date();
      const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      const startOfYear = new Date(now.getFullYear(), 0, 1);

      const [todaySales, monthSales, yearSales] = await Promise.all([
        prisma.customerOrder.aggregate({ _sum: { grandTotal: true }, _count: true, where: { deletedAt: null, createdAt: { gte: startOfDay } } }),
        prisma.customerOrder.aggregate({ _sum: { grandTotal: true }, _count: true, where: { deletedAt: null, createdAt: { gte: startOfMonth } } }),
        prisma.customerOrder.aggregate({ _sum: { grandTotal: true }, _count: true, where: { deletedAt: null, createdAt: { gte: startOfYear } } })
      ]);

      // Order status breakdown
      const orderStatusCounts = await prisma.customerOrder.groupBy({
        by: ['status'], _count: true, _sum: { grandTotal: true }, where: { deletedAt: null }
      });

      // Recent orders
      const recentOrders = await prisma.customerOrder.findMany({
        where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 8,
        include: { customer: true, items: { include: { product: true } } }
      });

      // Quotation vs Confirmed rate
      const totalOrders = await prisma.customerOrder.count({ where: { deletedAt: null } });
      const confirmedOrders = await prisma.customerOrder.count({
        where: { deletedAt: null, status: { in: ['Confirmed', 'In Production', 'Ready for Shipment', 'Delivered'] } }
      });
      const conversionRate = totalOrders > 0 ? ((confirmedOrders / totalOrders) * 100).toFixed(1) : 0;

      // Top selling products
      const topProducts = await prisma.customerOrderItem.groupBy({
        by: ['productId'], _sum: { quantity: true, subtotal: true }, orderBy: { _sum: { subtotal: 'desc' } }, take: 6
      });
      const productIds = topProducts.map(p => p.productId).filter(Boolean);
      const productNames = productIds.length > 0 ? await prisma.finishedProduct.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true, code: true } }) : [];
      const topSellingProducts = topProducts.map(p => {
        const prod = productNames.find(d => d.id === p.productId);
        return { name: prod?.name || 'Unknown', code: prod?.code || '', qty: fmtNum(p._sum.quantity), revenue: fmtNum(p._sum.subtotal) };
      });

      // Top customers
      const topCustomers = await prisma.customerOrder.groupBy({
        by: ['customerId'], _sum: { grandTotal: true }, _count: true, orderBy: { _sum: { grandTotal: 'desc' } }, take: 5,
        where: { deletedAt: null }
      });
      const custIds = topCustomers.map(c => c.customerId);
      const custNames = await prisma.customer.findMany({ where: { id: { in: custIds } }, select: { id: true, name: true, customerType: true } });
      const topCustomerData = topCustomers.map(c => {
        const cust = custNames.find(d => d.id === c.customerId);
        return { name: cust?.name || 'Unknown', type: cust?.customerType || 'RETAIL', revenue: fmtNum(c._sum.grandTotal), orders: c._count };
      });

      // New customers this month
      const newCustomers = await prisma.customer.count({ where: { createdAt: { gte: startOfMonth } } });
      const totalCustomers = await prisma.customer.count();

      // Daily sales chart (last 14 days)
      const dailySales = [];
      for (let i = 13; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const start = new Date(d); start.setHours(0, 0, 0, 0);
        const end = new Date(d); end.setHours(23, 59, 59, 999);
        const agg = await prisma.customerOrder.aggregate({
          _sum: { grandTotal: true }, _count: true,
          where: { deletedAt: null, createdAt: { gte: start, lte: end } }
        });
        dailySales.push({ date: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }), revenue: fmtNum(agg._sum.grandTotal), orders: agg._count });
      }

      const formattedOrders = recentOrders.map(o => ({
        id: o.id, referenceNo: o.referenceNo, customerName: o.customer?.name || 'N/A',
        status: o.status, totalSubtotal: fmtNum(o.totalSubtotal), grandTotal: fmtNum(o.grandTotal), createdAt: o.createdAt,
        deliveryDate: o.deliveryDate, productNames: o.items.map(i => i.product?.name).filter(Boolean).join(', ') || 'N/A'
      }));

      const statusMap = {};
      orderStatusCounts.forEach(s => { statusMap[s.status] = { count: s._count, revenue: fmtNum(s._sum.grandTotal) }; });

      res.json({
        todaySales: { revenue: fmtNum(todaySales._sum.grandTotal), orders: todaySales._count },
        monthSales: { revenue: fmtNum(monthSales._sum.grandTotal), orders: monthSales._count },
        yearSales: { revenue: fmtNum(yearSales._sum.grandTotal), orders: yearSales._count },
        conversionRate,
        newCustomers,
        totalCustomers,
        orderStatusBreakdown: statusMap,
        recentOrders: formattedOrders,
        topSellingProducts,
        topCustomers: topCustomerData,
        dailySales
      });
    } catch (error) { next(error); }
  }

  // ─────────────────────────── PRODUCTION DASHBOARD ───────────────────────────
  async getProductionDashboard(req, res, next) {
    try {
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');

      const userRole = String(req.user?.role || '').toUpperCase();
      const canViewCost = ['MAIN_MASTER', 'ADMIN', 'SUPERVISOR', 'ACCOUNTANT', 'PURCHASE_ACCOUNTANT'].includes(userRole) && !userRole.includes('PRODUCTION');

      const {
        period = 'all_time',
        startDate: customStart,
        endDate: customEnd,
        productionType = 'ALL',
        status: statusFilter = 'ALL'
      } = req.query || {};

      // Parse period bounds cleanly in Asia/Kolkata calendar context
      const kolkataNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
      const kYear = kolkataNow.getFullYear();
      const kMonth = kolkataNow.getMonth();
      const kDate = kolkataNow.getDate();
      const pNorm = String(period || 'all_time').toLowerCase().trim();

      let rangeStart = null;
      let rangeEnd = null;
      if (pNorm === 'today') {
        rangeStart = new Date(kYear, kMonth, kDate, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, kDate, 23, 59, 59, 999);
      } else if (pNorm === '7d' || pNorm === '7') {
        rangeStart = new Date(kYear, kMonth, kDate - 6, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, kDate, 23, 59, 59, 999);
      } else if (pNorm === '30d' || pNorm === '30') {
        rangeStart = new Date(kYear, kMonth, kDate - 29, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, kDate, 23, 59, 59, 999);
      } else if (pNorm === 'this_month' || pNorm === 'month') {
        rangeStart = new Date(kYear, kMonth, 1, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, kDate, 23, 59, 59, 999);
      } else if (pNorm === 'last_month') {
        rangeStart = new Date(kYear, kMonth - 1, 1, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, 0, 23, 59, 59, 999);
      } else if (pNorm === 'custom' && (customStart || customEnd)) {
        if (customStart) {
          const [sy, sm, sd] = String(customStart).split('-').map(Number);
          rangeStart = new Date(sy, sm - 1, sd, 0, 0, 0, 0);
        }
        if (customEnd) {
          const [ey, em, ed] = String(customEnd).split('-').map(Number);
          rangeEnd = new Date(ey, em - 1, ed, 23, 59, 59, 999);
        }
      }

      // Build dynamic SQL conditions for production_batches
      const whereParts = [`pb.deleted_at IS NULL`];
      const params = [];
      if (rangeStart) {
        params.push(rangeStart);
        whereParts.push(`COALESCE(pb.start_date, pb.created_at) >= $${params.length}`);
      }
      if (rangeEnd) {
        params.push(rangeEnd);
        whereParts.push(`COALESCE(pb.start_date, pb.created_at) <= $${params.length}`);
      }
      if (productionType && productionType !== 'ALL') {
        params.push(String(productionType).toUpperCase());
        whereParts.push(`UPPER(COALESCE(pb.production_type, 'STANDARD')) = $${params.length}`);
      }
      if (statusFilter && statusFilter !== 'ALL') {
        if (statusFilter === 'IN_PROGRESS') {
          whereParts.push(`pb.status IN ('In Progress', 'IN_PROGRESS', 'Paused', 'PAUSED')`);
        } else if (statusFilter === 'COMPLETED') {
          whereParts.push(`pb.status IN ('Completed', 'COMPLETED', 'qc_passed', 'qc_failed')`);
        } else if (statusFilter === 'PLANNED') {
          whereParts.push(`pb.status IN ('Planned', 'PLANNED', 'Draft')`);
        } else if (statusFilter === 'QC') {
          whereParts.push(`(pb.lab_test_required = TRUE OR pb.qc_status IN ('PENDING', 'HOLD', 'Fail'))`);
        }
      }

      const whereSql = whereParts.join(' AND ');

      // All-time global status counts
      const statusMap = {};
      const globalCounts = await prisma.productionBatchNew.groupBy({
        by: ['status'], _count: true, where: { deletedAt: null }
      });
      globalCounts.forEach(s => { statusMap[s.status] = s._count; });

      // Fetch scoped batches with base & product metadata
      let scopedBatches = [];
      try {
        scopedBatches = await prisma.$queryRawUnsafe(`
          SELECT
            pb.*,
            COALESCE(bm.name, pt.name, 'Standard Formulation Base') AS resolved_base_name,
            COALESCE(p.name, p2.name, bm.name, pt.name, 'Multi-Product Run') AS resolved_product_name
          FROM production_batches pb
          LEFT JOIN base_master bm ON bm.id = pb.base_id
          LEFT JOIN production_templates pt ON pt.id = pb.template_id
          LEFT JOIN products p ON p.id = pb.product_id
          LEFT JOIN "Product" p2 ON p2.id = pb.product_id
          WHERE ${whereSql}
          ORDER BY COALESCE(pb.start_date, pb.created_at) DESC, pb.created_at DESC
          LIMIT 250;
        `, ...params);
      } catch (_) {
        scopedBatches = await prisma.$queryRawUnsafe(`
          SELECT pb.*, 'Standard Formulation Base' AS resolved_base_name, 'Multi-Product Run' AS resolved_product_name
          FROM production_batches pb
          WHERE ${whereSql}
          ORDER BY pb.created_at DESC
          LIMIT 250;
        `, ...params);
      }

      const batchIds = scopedBatches.map(b => b.id).filter(Boolean);

      // Fetch Multi-Day cockpit ledger & Day Outputs for scoped batches
      let dayRows = [];
      let outputRows = [];
      let rmAllocRows = [];
      if (batchIds.length > 0) {
        try {
          dayRows = await prisma.$queryRawUnsafe(`
            SELECT d.*
            FROM production_batch_days d
            WHERE d.batch_id = ANY($1::text[])
            ORDER BY d.production_date ASC NULLS LAST, d.day_no ASC;
          `, batchIds);
        } catch (_) { dayRows = []; }

        try {
          outputRows = await prisma.$queryRawUnsafe(`
            SELECT o.*, m.mould_code, m.mould_name
            FROM production_batch_day_outputs o
            LEFT JOIN ice_cream_moulds m ON m.id::text = o.mould_id::text
            WHERE o.batch_id = ANY($1::text[])
            ORDER BY o.day_no ASC, o.seq ASC;
          `, batchIds);
        } catch (_) {
          try {
            outputRows = await prisma.$queryRawUnsafe(`
              SELECT o.* FROM production_batch_day_outputs o WHERE o.batch_id = ANY($1::text[]);
            `, batchIds);
          } catch (__) { outputRows = []; }
        }

        try {
          rmAllocRows = await prisma.$queryRawUnsafe(`
            SELECT batch_id, COUNT(*)::int AS rm_lines, COALESCE(SUM(taken_qty * rate_per_unit), 0)::float AS base_cost
            FROM production_batch_rm_line
            WHERE batch_id = ANY($1::text[])
            GROUP BY batch_id;
          `, batchIds);
        } catch (_) { rmAllocRows = []; }
      }

      // Index days & outputs by batch_id
      const daysByBatch = new Map();
      dayRows.forEach(d => {
        if (!daysByBatch.has(d.batch_id)) daysByBatch.set(d.batch_id, []);
        daysByBatch.get(d.batch_id).push(d);
      });
      const outsByBatch = new Map();
      outputRows.forEach(o => {
        if (!outsByBatch.has(o.batch_id)) outsByBatch.set(o.batch_id, []);
        outsByBatch.get(o.batch_id).push(o);
      });
      const baseCostByBatch = new Map();
      rmAllocRows.forEach(r => baseCostByBatch.set(r.batch_id, r));

      // Aggregate scoped KPIs & clean-sheet totals
      let standardBatches = 0, orderBasedBatches = 0, stockUpdateBatches = 0;
      let activeBatchesCount = 0, completedBatchesCount = 0, plannedBatchesCount = 0, qcHoldBatchesCount = 0;
      let totalPlannedQty = 0, totalActualGoodQty = 0, totalRejectedQty = 0;
      let preEvapMixMl = 0, evaporationLossMl = 0, netPostEvapMixMl = 0, allocatedMixMl = 0, remainingMixMl = 0;
      let totalProductionCost = 0, baseRmCost = 0, addedRmCost = 0, labourCost = 0, electricityCost = 0, overheadCost = 0;
      let ebUnitsKwh = 0, crewShiftsTotal = 0;

      const baseUtilMap = new Map();
      const attentionItems = [];

      const enrichedBatches = scopedBatches.map(b => {
        const pType = String(b.production_type || 'STANDARD').toUpperCase();
        if (pType === 'STANDARD') standardBatches++;
        else if (pType === 'ORDER_BASED') orderBasedBatches++;
        else stockUpdateBatches++;

        const st = String(b.status || 'Planned');
        const stLower = st.toLowerCase();
        const isComp = ['completed', 'qc_passed', 'qc_failed'].includes(stLower) || Boolean(b.is_finalized);
        const isInProg = ['in progress', 'paused'].includes(stLower) && !isComp;
        if (isComp) completedBatchesCount++;
        else if (isInProg) activeBatchesCount++;
        else plannedBatchesCount++;
        if (b.lab_test_required || String(b.qc_status || '').toUpperCase() === 'PENDING') qcHoldBatchesCount++;

        const bDays = daysByBatch.get(b.id) || [];
        const bOuts = outsByBatch.get(b.id) || [];

        const bPlanned = fmtNum(b.quantity) || bOuts.reduce((s, o) => s + fmtNum(o.theoretical_qty), 0);
        const bGood = bDays.length > 0
          ? bDays.reduce((s, d) => s + fmtNum(d.total_output_qty), 0)
          : (fmtNum(b.good_quantity) || fmtNum(b.actual_output) || fmtNum(b.partially_done_quantity));
        const bRejected = bDays.length > 0
          ? bDays.reduce((s, d) => s + fmtNum(d.total_rejected_qty), 0)
          : (fmtNum(b.rejected_quantity) + fmtNum(b.scrap_quantity));

        const bPreMl = fmtNum(b.merged_pre_evap_ml) || (fmtNum(b.net_post_evap_mix_ml) + fmtNum(b.evaporation_loss_ml));
        const bEvapMl = fmtNum(b.evaporation_loss_ml);
        const bEvapPct = fmtNum(b.evaporation_rate_pct);
        const bPostMl = fmtNum(b.net_post_evap_mix_ml) || (bDays[0] ? fmtNum(bDays[0].opening_mix_ml) : 0);
        const bAllocMl = bDays.length > 0
          ? bDays.reduce((s, d) => s + fmtNum(d.allocated_mix_ml), 0)
          : bOuts.reduce((s, o) => s + fmtNum(o.allocated_base_ml), 0);
        const bRemMl = isComp ? 0 : Math.max(0, fmtNum(b.remaining_mix_balance_ml) || (bPostMl > bAllocMl ? bPostMl - bAllocMl : 0));

        const bEbCost = bDays.length > 0 ? bDays.reduce((s, d) => s + fmtNum(d.eb_total_cost), 0) : fmtNum(b.eb_total_cost);
        const bLabourCost = bDays.length > 0 ? bDays.reduce((s, d) => s + fmtNum(d.labour_total_cost), 0) : fmtNum(b.labour_total_cost);
        const bOhCost = bDays.length > 0 ? bDays.reduce((s, d) => s + fmtNum(d.overhead_amt), 0) : fmtNum(b.overhead_amt);
        const bEbKwh = bDays.length > 0 ? bDays.reduce((s, d) => s + fmtNum(d.eb_units_kwh), 0) : fmtNum(b.eb_units_kwh);

        const bOutAddedCost = bOuts.reduce((s, o) => s + fmtNum(o.product_rm_cost), 0);
        const bDayBaseCost = bDays.reduce((s, d) => s + fmtNum(d.base_rm_cost), 0);
        const bTotalCost = fmtNum(b.total_cost) || fmtNum(b.grand_total) || (bDayBaseCost + bOutAddedCost + bEbCost + bLabourCost + bOhCost);
        const bBaseRm = bDayBaseCost > 0
          ? bDayBaseCost
          : (baseCostByBatch.get(b.id)?.base_cost || Math.max(0, bTotalCost - bOutAddedCost - bEbCost - bLabourCost - bOhCost));
        const bAddedRm = bOutAddedCost > 0 ? bOutAddedCost : Math.max(0, bTotalCost - bBaseRm - bEbCost - bLabourCost - bOhCost);
        const bCostPerUnit = bGood > 0 ? (fmtNum(b.cost_per_unit) || Number((bTotalCost / bGood).toFixed(2))) : 0;

        totalPlannedQty += bPlanned;
        totalActualGoodQty += bGood;
        totalRejectedQty += bRejected;
        preEvapMixMl += bPreMl;
        evaporationLossMl += bEvapMl;
        netPostEvapMixMl += bPostMl;
        allocatedMixMl += bAllocMl;
        remainingMixMl += bRemMl;

        totalProductionCost += bTotalCost;
        baseRmCost += bBaseRm;
        addedRmCost += bAddedRm;
        labourCost += bLabourCost;
        electricityCost += bEbCost;
        overheadCost += bOhCost;
        ebUnitsKwh += bEbKwh;

        const batchCrewShifts = bDays.length > 0
          ? bDays.reduce((s, d) => s + (Array.isArray(d.assigned_users) && d.assigned_users.length > 0 ? d.assigned_users.length : Number(b.labour_count || 1)), 0)
          : Number(b.labour_count || 1);
        crewShiftsTotal += batchCrewShifts;

        // Base utilization rollup
        const bName = b.resolved_base_name || 'Standard Base';
        if (!baseUtilMap.has(bName)) {
          baseUtilMap.set(bName, { baseName: bName, batchCount: 0, preEvapMl: 0, postEvapMl: 0, goodQty: 0, totalCost: 0 });
        }
        const bu = baseUtilMap.get(bName);
        bu.batchCount += 1;
        bu.preEvapMl += bPreMl;
        bu.postEvapMl += bPostMl;
        bu.goodQty += bGood;
        bu.totalCost += bTotalCost;

        const completedDays = bDays.filter(d => String(d.status).toUpperCase() === 'COMPLETED' || Boolean(d.pushed_to_sales)).length;
        const activeDay = bDays.find(d => String(d.status).toUpperCase() === 'IN_PROGRESS') || bDays[bDays.length - 1];
        const totalDays = Math.max(1, bDays.length || Number(b.completed_days_count || 0) || 1);
        const activeDayNo = Number(activeDay?.day_no || b.active_day_no || totalDays);
        const yieldPct = bPlanned > 0 ? Number(((bGood / bPlanned) * 100).toFixed(1)) : (bGood > 0 ? 100 : 0);

        // Build actionable attention items for active batches & holds
        if (isInProg && bRemMl > 0) {
          const remLabel = bRemMl >= 1000
            ? `${Math.round(bRemMl).toLocaleString('en-IN')} ml / ${(bRemMl / 1000).toFixed(2)} ltr`
            : `${Math.round(bRemMl).toLocaleString('en-IN')} ml`;
          attentionItems.push({
            id: `tank-${b.id}`,
            severity: 'WARNING',
            title: `${b.reference_no}: ${remLabel} Mix Remaining`,
            subtitle: `Day ${activeDayNo} active on ${bName} — continue allocation in Cockpit`,
            route: `/production/standard?cockpitBatchId=${b.id}`
          });
        } else if (isInProg) {
          attentionItems.push({
            id: `prog-${b.id}`,
            severity: 'WARNING',
            title: `${b.reference_no}: Day ${activeDayNo} In Execution`,
            subtitle: `${bName} (${b.shift || 'Morning'}) — open Floor Cockpit`,
            route: `/production/standard?cockpitBatchId=${b.id}`
          });
        }
        if (b.lab_test_required && String(b.qc_status || '').toUpperCase() !== 'PASSED') {
          attentionItems.push({
            id: `qc-${b.id}`,
            severity: 'CRITICAL',
            title: `${b.reference_no}: Pending QC Lab Release`,
            subtitle: `${bGood.toLocaleString('en-IN')} units quarantined awaiting inspection`,
            route: `/production/qc-queue`
          });
        }

        const distinctProdNames = Array.from(new Set(bOuts.map(o => o.product_name).filter(Boolean)));
        const donePercent = bPlanned > 0 ? Math.min(100, Math.round((bGood / bPlanned) * 100)) : (isComp ? 100 : 0);

        return {
          id: b.id,
          referenceNo: b.reference_no,
          batchNo: b.batch_no,
          shortBatchCode: b.short_batch_code || activeDay?.day_batch_code || b.batch_no || '—',
          productionType: pType,
          status: st,
          floorStage: b.floor_stage || (isComp ? 'STEP5_COMPLETE' : 'STEP1_RM'),
          baseName: bName,
          productName: distinctProdNames.length > 0
            ? `${distinctProdNames[0]}${distinctProdNames.length > 1 ? ` (+${distinctProdNames.length - 1} more)` : ''}`
            : (b.resolved_product_name || 'N/A'),
          productsPreview: distinctProdNames.slice(0, 3),
          outputsCount: bOuts.length,
          machineLine: b.machine_line || 'Main Line',
          shift: b.shift || 'Morning',
          totalDays,
          completedDays,
          activeDayNo,
          dayBatchCode: activeDay?.day_batch_code || b.short_batch_code || '—',
          preEvapMixMl: Math.round(bPreMl),
          evapLossMl: Math.round(bEvapMl),
          evapPct: bEvapPct,
          netPostEvapMixMl: Math.round(bPostMl),
          allocatedMixMl: Math.round(bAllocMl),
          remainingMixMl: Math.round(bRemMl),
          quantity: Number(bPlanned.toFixed(2)),
          partiallyDoneQty: Number(bGood.toFixed(2)),
          rejectedQty: Number(bRejected.toFixed(2)),
          yieldEfficiencyPct: yieldPct,
          donePercent,
          qcStatus: b.lab_test_required ? (b.qc_status || 'PENDING') : 'Direct Stock',
          labTestRequired: Boolean(b.lab_test_required),
          crewCount: batchCrewShifts,
          startDate: b.start_date || b.created_at,
          completeDate: b.complete_date || b.completed_at,
          ...(canViewCost
            ? {
                totalCost: Number(bTotalCost.toFixed(2)),
                costPerUnit: Number(bCostPerUnit.toFixed(2)),
                baseRmCost: Number(bBaseRm.toFixed(2)),
                addedRmCost: Number(bAddedRm.toFixed(2)),
                ebTotalCost: Number(bEbCost.toFixed(2)),
                labourTotalCost: Number(bLabourCost.toFixed(2)),
                overheadAmt: Number(bOhCost.toFixed(2))
              }
            : {})
        };
      });

      // Top Finished Products Produced across scoped day outputs
      const productAggMap = new Map();
      let mouldOutputCount = 0, bulkOutputCount = 0;
      const mouldAggMap = new Map();

      outputRows.forEach(o => {
        const pName = o.product_name || 'Product';
        const key = `${o.product_id || pName}__${o.uom || 'pcs'}`;
        if (!productAggMap.has(key)) {
          productAggMap.set(key, {
            productId: o.product_id,
            productName: pName,
            uom: o.uom || 'pcs',
            outputLines: 0,
            plannedQty: 0,
            actualYield: 0,
            rejectQty: 0,
            allocatedBaseMl: 0,
            totalCost: 0
          });
        }
        const pa = productAggMap.get(key);
        pa.outputLines += 1;
        pa.plannedQty += fmtNum(o.theoretical_qty);
        pa.actualYield += fmtNum(o.actual_yield);
        pa.rejectQty += fmtNum(o.reject_output);
        pa.allocatedBaseMl += fmtNum(o.allocated_base_ml);
        pa.totalCost += fmtNum(o.total_cost);

        if (o.use_mould === false || !o.mould_id) {
          bulkOutputCount++;
        } else {
          mouldOutputCount++;
          const mKey = o.mould_code || o.mould_id;
          if (!mouldAggMap.has(mKey)) {
            mouldAggMap.set(mKey, {
              mouldId: o.mould_id,
              mouldCode: o.mould_code || 'Mould',
              mouldName: o.mould_name || o.mould_code || 'Standard Mould',
              runsCount: 0,
              totalTrays: 0,
              totalPieces: 0
            });
          }
          const ma = mouldAggMap.get(mKey);
          ma.runsCount += 1;
          ma.totalTrays += Number(o.trays || 0);
          ma.totalPieces += fmtNum(o.actual_yield);
        }
      });

      const topProducts = Array.from(productAggMap.values())
        .sort((a, b) => b.actualYield - a.actualYield)
        .slice(0, 10)
        .map(p => ({
          productName: p.productName,
          uom: p.uom,
          outputLines: p.outputLines,
          plannedQty: Number(p.plannedQty.toFixed(1)),
          actualYield: Number(p.actualYield.toFixed(1)),
          rejectQty: Number(p.rejectQty.toFixed(1)),
          yieldPct: p.plannedQty > 0 ? Number(((p.actualYield / p.plannedQty) * 100).toFixed(1)) : 100,
          allocatedBaseMl: Math.round(p.allocatedBaseMl),
          ...(canViewCost
            ? {
                totalCost: Number(p.totalCost.toFixed(2)),
                avgUnitCost: p.actualYield > 0 ? Number((p.totalCost / p.actualYield).toFixed(2)) : 0
              }
            : {})
        }));

      const mouldUsage = Array.from(mouldAggMap.values()).sort((a, b) => b.runsCount - a.runsCount).slice(0, 8);

      // Total moulds catalog summary
      let totalMoulds = 0, activeMoulds = 0;
      try {
        const mCounts = await prisma.$queryRawUnsafe(`
          SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE UPPER(COALESCE(status, 'ACTIVE')) = 'ACTIVE')::int AS active
          FROM ice_cream_moulds;
        `);
        totalMoulds = mCounts[0]?.total || 0;
        activeMoulds = mCounts[0]?.active || totalMoulds;
      } catch (_) {}

      // Day-wise Comparative Production Trend (real production_batch_days + output_lines history)
      const plannedByBatchDay = new Map();
      outputRows.forEach(o => {
        const key = `${o.batch_id}::${Number(o.day_no || 1)}`;
        plannedByBatchDay.set(key, (plannedByBatchDay.get(key) || 0) + fmtNum(o.theoretical_qty));
      });

      const dayTrendMap = new Map();
      dayRows.forEach(d => {
        const dt = d.production_date ? new Date(d.production_date) : new Date(d.created_at);
        const iso = !isNaN(dt.getTime()) ? dt.toISOString().split('T')[0] : 'Unknown';
        if (!dayTrendMap.has(iso)) {
          dayTrendMap.set(iso, {
            date: iso,
            label: !isNaN(dt.getTime()) ? dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : iso,
            daysCount: 0,
            plannedQty: 0,
            goodQty: 0,
            rejectQty: 0,
            openingMixMl: 0,
            allocatedMixMl: 0,
            costTotal: 0
          });
        }
        const row = dayTrendMap.get(iso);
        row.daysCount += 1;
        row.plannedQty += plannedByBatchDay.get(`${d.batch_id}::${Number(d.day_no || 1)}`) || fmtNum(d.total_output_qty);
        row.goodQty += fmtNum(d.total_output_qty);
        row.rejectQty += fmtNum(d.total_rejected_qty);
        row.openingMixMl += fmtNum(d.opening_mix_ml);
        row.allocatedMixMl += fmtNum(d.allocated_mix_ml);
        row.costTotal += fmtNum(d.day_grand_total);
      });
      const dailyTrend = Array.from(dayTrendMap.values())
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-14)
        .map(d => {
          const yieldPct = d.plannedQty > 0 ? Number(((d.goodQty / d.plannedQty) * 100).toFixed(1)) : (d.goodQty > 0 ? 100 : 0);
          const openingMixLtr = Number((d.openingMixMl / 1000).toFixed(2));
          const allocatedMixLtr = Number((d.allocatedMixMl / 1000).toFixed(2));
          return {
            date: d.date,
            label: d.label,
            daysCount: d.daysCount,
            plannedQty: Number(d.plannedQty.toFixed(1)),
            goodQty: Number(d.goodQty.toFixed(1)),
            rejectQty: Number(d.rejectQty.toFixed(1)),
            yieldPct,
            openingMixMl: Math.round(d.openingMixMl),
            openingMixLtr,
            allocatedMixMl: Math.round(d.allocatedMixMl),
            allocatedMixLtr,
            ...(canViewCost ? { costTotal: Number(d.costTotal.toFixed(2)) } : {})
          };
        });

      // Batch-by-Batch Comparative Series (last 8 batches oldest -> newest for side-by-side comparison)
      const batchComparison = enrichedBatches
        .slice(0, 8)
        .reverse()
        .map(b => ({
          id: b.id,
          referenceNo: b.referenceNo,
          shortLabel: String(b.referenceNo || b.shortBatchCode || '').replace(/^PROD/, ''),
          baseName: b.baseName,
          plannedQty: b.quantity,
          goodQty: b.partiallyDoneQty,
          rejectQty: b.rejectedQty,
          yieldPct: b.yieldEfficiencyPct,
          preEvapLtr: Number(((b.preEvapMixMl || 0) / 1000).toFixed(2)),
          postEvapLtr: Number(((b.netPostEvapMixMl || 0) / 1000).toFixed(2)),
          allocatedLtr: Number(((b.allocatedMixMl || 0) / 1000).toFixed(2)),
          evapLossLtr: Number(((b.evapLossMl || 0) / 1000).toFixed(2)),
          evapPct: b.evapPct || 0,
          ...(canViewCost
            ? {
                totalCost: b.totalCost || 0,
                costPerUnit: b.costPerUnit || 0,
                baseRmCost: b.baseRmCost || 0,
                addedRmCost: b.addedRmCost || 0,
                labourCost: b.labourTotalCost || 0,
                electricityCost: b.ebTotalCost || 0,
                overheadCost: b.overheadAmt || 0
              }
            : {})
        }));

      // Weekly Trend (last 8 weeks)
      const weeklyTrend = [];
      for (let i = 7; i >= 0; i--) {
        const wStart = new Date();
        wStart.setDate(wStart.getDate() - i * 7);
        wStart.setHours(0, 0, 0, 0);
        const wEnd = new Date(wStart);
        wEnd.setDate(wEnd.getDate() + 7);
        const agg = await prisma.productionBatchNew.aggregate({
          _sum: { quantity: true, partiallyDoneQty: true, actualOutput: true },
          _count: true,
          where: { deletedAt: null, createdAt: { gte: wStart, lte: wEnd } }
        });
        weeklyTrend.push({
          week: i === 0 ? 'This Wk' : `W-${i}`,
          planned: fmtNum(agg._sum.quantity),
          actual: fmtNum(agg._sum.actualOutput) || fmtNum(agg._sum.partiallyDoneQty),
          batches: agg._count
        });
      }

      // QC Pass/Fail Rates (combining LabProductionTest + Exempt Direct Stock clearances)
      const qcPassed = await prisma.labProductionTestNew.count({ where: { result: { in: ['Pass', 'pass'] } } });
      const qcFailed = await prisma.labProductionTestNew.count({ where: { result: { in: ['Fail', 'fail'] } } });
      const directClearedCount = enrichedBatches.filter(b => !b.labTestRequired && b.donePercent > 0).length;
      const effectivePassed = qcPassed + directClearedCount;
      const effectiveTotalQc = effectivePassed + qcFailed;
      const qcPassRate = effectiveTotalQc > 0 ? Number(((effectivePassed / effectiveTotalQc) * 100).toFixed(1)) : 100;

      // Production Losses
      const lossWhere = rangeStart ? { date: { gte: rangeStart, lte: rangeEnd || new Date() } } : {};
      let losses = [];
      try {
        losses = await prisma.productionLoss.findMany({
          where: lossWhere,
          include: { lossProducts: true, lossMaterials: true }
        });
      } catch (_) { losses = []; }
      let totalLossKg = 0, totalLossVal = 0;
      losses.forEach(l => {
        totalLossVal += fmtNum(l.totalLoss);
        totalLossKg += l.lossProducts.reduce((s, p) => s + fmtNum(p.lossQty), 0) + l.lossMaterials.reduce((s, m) => s + fmtNum(m.lossQty), 0);
      });

      // OEE Calculation anchored to real production metrics
      const totalBatches = scopedBatches.length;
      const completedOrActive = completedBatchesCount + activeBatchesCount;
      const availability = totalBatches > 0 ? Math.min(100, Number(((completedOrActive / totalBatches) * 100).toFixed(1))) : 0;
      const yieldEffPct = totalPlannedQty > 0 ? Number(((totalActualGoodQty / totalPlannedQty) * 100).toFixed(1)) : (totalActualGoodQty > 0 ? 100 : 0);
      const performance = Math.min(100, yieldEffPct);
      const quality = qcPassRate;
      const oee = totalBatches > 0 ? Number((((availability / 100) * (performance / 100) * (quality / 100)) * 100).toFixed(1)) : 0;
      const avgEvapPct = preEvapMixMl > 0 ? Number(((evaporationLossMl / preEvapMixMl) * 100).toFixed(1)) : 0;
      const scrapRate = totalPlannedQty > 0 ? Number((((totalLossKg + totalRejectedQty) / totalPlannedQty) * 100).toFixed(2)) : 0;
      const avgCostPerUnit = totalActualGoodQty > 0 ? Number((totalProductionCost / totalActualGoodQty).toFixed(2)) : 0;

      const costBreakdown = canViewCost
        ? [
            { name: 'Base Mix Formulation', value: Number(baseRmCost.toFixed(2)), color: '#4f46e5' },
            { name: 'Added RMs & Packing', value: Number(addedRmCost.toFixed(2)), color: '#9333ea' },
            { name: 'Direct Labour', value: Number(labourCost.toFixed(2)), color: '#f59e0b' },
            { name: 'Electricity (EB)', value: Number(electricityCost.toFixed(2)), color: '#0ea5e9' },
            { name: 'Factory Overheads', value: Number(overheadCost.toFixed(2)), color: '#10b981' }
          ].filter(item => item.value > 0)
        : [];

      const baseUtilization = Array.from(baseUtilMap.values())
        .sort((a, b) => b.preEvapMl - a.preEvapMl)
        .slice(0, 8)
        .map(u => ({
          baseName: u.baseName,
          batchCount: u.batchCount,
          preEvapMl: Math.round(u.preEvapMl),
          postEvapMl: Math.round(u.postEvapMl),
          goodQty: Number(u.goodQty.toFixed(1)),
          ...(canViewCost ? { totalCost: Number(u.totalCost.toFixed(2)) } : {})
        }));

      const allTimeBatchesCount = Object.values(statusMap).reduce((s, c) => s + Number(c || 0), 0);

      res.json({
        canViewCost,
        period: pNorm,
        lastSyncedAt: new Date().toISOString(),
        allTimeBatchesCount,
        hasAnyData: allTimeBatchesCount > 0,
        statusCounts: statusMap,
        totalBatches,
        totalBatchesMonth: totalBatches,
        standardBatches,
        orderBasedBatches,
        stockUpdateBatches,
        activeBatchesCount,
        completedBatchesCount,
        plannedBatchesCount,
        qcHoldBatchesCount,
        totalDaysExecuted: dayRows.length,
        completedDaysCount: dayRows.filter(d => String(d.status).toUpperCase() === 'COMPLETED').length,
        activeDaysCount: dayRows.filter(d => String(d.status).toUpperCase() === 'IN_PROGRESS').length,
        totalOutputLines: outputRows.length,
        plannedQtyMonth: Number(totalPlannedQty.toFixed(1)),
        actualQtyMonth: Number(totalActualGoodQty.toFixed(1)),
        totalRejectedQty: Number(totalRejectedQty.toFixed(1)),
        yieldEfficiencyPct: yieldEffPct,
        mixSummary: {
          preEvapMixMl: Math.round(preEvapMixMl),
          evaporationLossMl: Math.round(evaporationLossMl),
          avgEvapPct,
          netPostEvapMixMl: Math.round(netPostEvapMixMl),
          allocatedMixMl: Math.round(allocatedMixMl),
          remainingMixMl: Math.round(remainingMixMl)
        },
        ...(canViewCost
          ? {
              financialSummary: {
                totalProductionCost: Number(totalProductionCost.toFixed(2)),
                baseRmCost: Number(baseRmCost.toFixed(2)),
                addedRmCost: Number(addedRmCost.toFixed(2)),
                labourCost: Number(labourCost.toFixed(2)),
                electricityCost: Number(electricityCost.toFixed(2)),
                overheadCost: Number(overheadCost.toFixed(2)),
                avgCostPerUnit
              },
              costBreakdown
            }
          : { financialSummary: null, costBreakdown: [] }),
        mouldSummary: {
          totalMoulds,
          activeMoulds,
          mouldOutputCount,
          bulkOutputCount
        },
        utilitiesSummary: {
          ebUnitsKwh: Number(ebUnitsKwh.toFixed(1)),
          crewShiftsTotal
        },
        oee,
        availability: availability.toFixed(1),
        performance: performance.toFixed(1),
        quality: qcPassRate.toFixed(1),
        qcPassed: effectivePassed,
        qcFailed,
        qcDirectCleared: directClearedCount,
        qcPassRate,
        totalLossKg: Number(totalLossKg.toFixed(2)),
        ...(canViewCost ? { totalLossVal: Number(totalLossVal.toFixed(2)) } : {}),
        scrapRate,
        attentionItems,
        dailyTrend,
        batchComparison,
        weeklyTrend,
        topProducts,
        baseUtilization,
        mouldUsage,
        recentBatches: enrichedBatches
      });
    } catch (error) { next(error); }
  }

  // ─────────────────────────── INVENTORY DASHBOARD ───────────────────────────
  async getInventoryDashboard(req, res, next) {
    try {
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');

      const {
        period = 'all_time',
        startDate: customStart,
        endDate: customEnd
      } = req.query || {};

      const kolkataNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
      const kYear = kolkataNow.getFullYear();
      const kMonth = kolkataNow.getMonth();
      const kDate = kolkataNow.getDate();
      const pNorm = String(period || 'all_time').toLowerCase().trim();

      let rangeStart = null;
      let rangeEnd = null;
      if (pNorm === 'today') {
        rangeStart = new Date(kYear, kMonth, kDate, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, kDate, 23, 59, 59, 999);
      } else if (pNorm === '7d' || pNorm === '7') {
        rangeStart = new Date(kYear, kMonth, kDate - 6, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, kDate, 23, 59, 59, 999);
      } else if (pNorm === '30d' || pNorm === '30') {
        rangeStart = new Date(kYear, kMonth, kDate - 29, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, kDate, 23, 59, 59, 999);
      } else if (pNorm === 'this_month' || pNorm === 'month') {
        rangeStart = new Date(kYear, kMonth, 1, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, kDate, 23, 59, 59, 999);
      } else if (pNorm === 'custom' && (customStart || customEnd)) {
        if (customStart) {
          const [sy, sm, sd] = String(customStart).split('-').map(Number);
          rangeStart = new Date(sy, sm - 1, sd, 0, 0, 0, 0);
        }
        if (customEnd) {
          const [ey, em, ed] = String(customEnd).split('-').map(Number);
          rangeEnd = new Date(ey, em - 1, ed, 23, 59, 59, 999);
        }
      }

      const inSelectedRange = (dtVal) => {
        if (!rangeStart && !rangeEnd) return true;
        if (!dtVal) return false;
        const t = new Date(dtVal).getTime();
        if (isNaN(t)) return false;
        if (rangeStart && t < rangeStart.getTime()) return false;
        if (rangeEnd && t > rangeEnd.getTime()) return false;
        return true;
      };

      const now = new Date();
      const todayStart = new Date(now); todayStart.setHours(0, 0, 0, 0);
      const todayEnd = new Date(now); todayEnd.setHours(23, 59, 59, 999);
      const last30Days = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const plus30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const plus60 = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);

      // Parallel fetch across Raw Materials, POs, GRNs, Purchase Returns, Batches, Adjustments & Waste
      const [
        rawMaterials,
        finishedProducts,
        recentMovements,
        allPOs,
        allGRNs,
        allReturns,
        allBatches,
        allAdjustments,
        allWastes,
        recentOrderItems
      ] = await Promise.all([
        prisma.rawMaterial.findMany({
          include: { category: true, uoms: true },
          orderBy: { name: 'asc' }
        }),
        prisma.finishedProduct.findMany({
          where: { deletedAt: null },
          include: { category: true, unit: true }
        }),
        prisma.productStockMovement.findMany({
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: { product: true }
        }),
        prisma.rawMaterialPO.findMany({
          where: { deletedAt: null, status: { not: 'DELETED' } },
          include: {
            supplier: true,
            uom: true,
            user: { select: { id: true, name: true } },
            grnReceives: {
              include: {
                items: true,
                receiver: { select: { name: true } },
                labTest: { select: { overallDecision: true, labNotes: true } }
              },
              orderBy: { receivedDate: 'desc' }
            }
          },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.gRNReceive.findMany({
          where: { po: { deletedAt: null, status: { notIn: ['PENDING', 'DELETED'] } } },
          include: {
            items: true,
            po: { include: { supplier: true, uom: true } },
            receiver: { select: { name: true } },
            labTest: { select: { id: true, status: true, overallDecision: true, labNotes: true, createdAt: true } }
          },
          orderBy: [{ receivedDate: 'desc' }, { createdAt: 'desc' }]
        }),
        prisma.purchaseReturn.findMany({
          include: {
            po: { include: { supplier: true, uom: true } },
            grn: { select: { id: true, referenceNo: true } },
            responsibleUser: { select: { name: true } },
            creator: { select: { name: true } }
          },
          orderBy: { createdAt: 'desc' }
        }).catch(() => []),
        prisma.inventoryBatch.findMany({
          include: {
            po: { select: { referenceNo: true } },
            grn: { select: { referenceNo: true } },
            uom: { select: { abbreviation: true } }
          },
          orderBy: { createdAt: 'desc' }
        }).catch(() => []),
        prisma.rMStockAdjustment.findMany({
          include: {
            rawMaterial: { select: { name: true, code: true } },
            user: { select: { name: true } }
          },
          orderBy: { createdAt: 'desc' },
          take: 100
        }).catch(() => []),
        prisma.rMWaste.findMany({
          include: {
            responsibleUser: { select: { name: true } },
            creatorUser: { select: { name: true } },
            items: { include: { rawMaterial: { select: { name: true, code: true } }, uom: { select: { abbreviation: true } } } }
          },
          orderBy: { createdAt: 'desc' },
          take: 100
        }).catch(() => []),
        prisma.customerOrderItem.findMany({
          where: { order: { createdAt: { gte: last30Days }, deletedAt: null } },
          include: { order: { select: { createdAt: true } } }
        })
      ]);

      // 1. Raw Materials Summary
      let rmTotalValue = 0, totalRmQty = 0, lowStockCount = 0, criticalCount = 0, outOfStockCount = 0, okRmCount = 0;
      const rmStockList = rawMaterials.map(rm => {
        const stock = fmtNum(rm.currentStock);
        const alertLevel = fmtNum(rm.alertLevel);
        const rate = fmtNum(rm.ratePerUnit);
        const value = stock * rate;
        rmTotalValue += value;
        totalRmQty += stock;
        const status = stock <= 0 ? 'Out of Stock' : stock <= alertLevel ? 'Critical' : stock <= alertLevel * 2 ? 'Low' : 'OK';
        if (status === 'OK') okRmCount++;
        if (status === 'Low') lowStockCount++;
        if (status === 'Critical') criticalCount++;
        if (status === 'Out of Stock') { outOfStockCount++; criticalCount++; }
        return {
          id: rm.id,
          name: rm.name,
          code: rm.code,
          category: rm.category?.name || 'N/A',
          unit: rm.consumptionUnit || (Array.isArray(rm.uoms) && rm.uoms[0]?.abbreviation) || 'units',
          currentStock: stock,
          alertLevel,
          ratePerUnit: rate,
          value,
          status
        };
      });

      // 2. Finished Goods Summary (retained for overall dashboard summary compatibility)
      let fpTotalValue = 0;
      const fpStockList = finishedProducts.map(fp => {
        const stock = fmtNum(fp.currentStock) + fmtNum(fp.openingStock);
        const value = stock * fmtNum(fp.salePrice);
        fpTotalValue += value;
        return {
          id: fp.id,
          name: fp.name,
          code: fp.code,
          category: fp.category?.name || 'N/A',
          unit: fp.unit?.abbreviation || 'pcs',
          currentStock: stock,
          alertLevel: fmtNum(fp.alertLevel),
          salePrice: fmtNum(fp.salePrice),
          value,
          status: stock <= 0 ? 'Out of Stock' : stock <= fmtNum(fp.alertLevel) ? 'Low' : 'OK'
        };
      });

      // 3. Purchase Orders & Upcoming Deliveries Normalization (aligned with /api/grn/upcoming)
      const allPoMapped = allPOs.map(po => {
        const grns = Array.isArray(po.grnReceives) ? po.grnReceives : [];
        const latestGrn = grns[0] || null;
        const totalOrderedQty = Array.isArray(po.items) && po.items.length > 0
          ? po.items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0)
          : fmtNum(po.quantity);
        const totalReceivedQty = po.status === 'ORDERED'
          ? 0
          : grns.reduce((sum, g) => sum + (g.items || []).reduce((s, it) => s + fmtNum(it.actualReceivedQty), 0), 0);
        const pendingQty = Math.max(0, totalOrderedQty - totalReceivedQty);

        const isPartialStatus = po.deliveredStatus === 'PARTIALLY_DELIVERED' || po.status === 'PARTIALLY_RECEIVED';
        const isFullyDelivered = po.status !== 'ORDERED' && !isPartialStatus && (
          po.deliveredStatus === 'FULLY_DELIVERED' || po.status === 'RECEIVED' || po.status === 'APPROVED'
        );
        const isPartiallyReceived = !isFullyDelivered && (
          po.deliveredStatus === 'PARTIALLY_DELIVERED' || po.status === 'PARTIALLY_RECEIVED' || totalReceivedQty > 0
        );
        const effectiveDeliveredStatus = po.status === 'ORDERED'
          ? (totalReceivedQty > 0 ? 'PARTIALLY_DELIVERED' : 'PENDING')
          : (isFullyDelivered ? 'FULLY_DELIVERED' : (isPartiallyReceived ? 'PARTIALLY_DELIVERED' : (po.deliveredStatus || 'PENDING')));

        const expectedDt = po.expectedDelivery ? new Date(po.expectedDelivery) : null;
        const isOverdue = Boolean(!isFullyDelivered && expectedDt && expectedDt < todayStart);
        const isExpectedToday = Boolean(!isFullyDelivered && expectedDt && expectedDt >= todayStart && expectedDt <= todayEnd);

        const poTotalAmt = fmtNum(po.grandTotal) > 0 ? fmtNum(po.grandTotal) : fmtNum(po.amount);
        const paidAmt = fmtNum(po.paidAmount);

        return {
          id: po.id,
          referenceNo: po.referenceNo || `PO-${po.id.slice(0, 6)}`,
          rmId: po.rmId,
          name: po.name,
          itemCount: Array.isArray(po.items) && po.items.length > 0 ? po.items.length : 1,
          supplierName: po.supplier?.name || '—',
          supplierPhone: po.supplier?.phone || null,
          uom: po.uom?.abbreviation || '',
          totalOrderedQty,
          totalReceivedQty,
          pendingQty,
          amount: poTotalAmt,
          paidAmount: paidAmt,
          paymentStatus: po.paymentStatus || 'UNPAID',
          status: po.status,
          deliveredStatus: effectiveDeliveredStatus,
          isFullyDelivered,
          isPartiallyReceived,
          isOverdue,
          isExpectedToday,
          expectedDelivery: po.expectedDelivery,
          createdAt: po.createdAt,
          updatedAt: po.updatedAt,
          hasGrn: grns.length > 0,
          receiptCount: grns.length,
          grnId: latestGrn?.id || null,
          grnRef: latestGrn?.referenceNo || null,
          grnStatus: latestGrn?.status || null,
          receivedDate: latestGrn?.receivedDate || null,
          transporterName: po.transporterName || null,
          vehicleNumber: po.vehicleNumber || null,
          supplierInvoiceNo: po.supplierInvoiceNo || null,
          createdByName: po.user?.name || '—'
        };
      });

      const scopedPoMapped = allPoMapped.filter(p => inSelectedRange(p.createdAt));
      const poSummary = {
        totalCount: scopedPoMapped.length,
        allTimeCount: allPoMapped.length,
        pendingCount: scopedPoMapped.filter(p => p.status === 'PENDING').length,
        orderedCount: scopedPoMapped.filter(p => p.status === 'ORDERED').length,
        partialCount: scopedPoMapped.filter(p => p.status === 'PARTIALLY_RECEIVED' || p.isPartiallyReceived).length,
        receivedCount: scopedPoMapped.filter(p => p.status === 'RECEIVED').length,
        approvedCount: scopedPoMapped.filter(p => p.status === 'APPROVED').length,
        totalValue: scopedPoMapped.reduce((s, p) => s + p.amount, 0),
        paidAmount: scopedPoMapped.reduce((s, p) => s + (p.paymentStatus === 'PAID' ? p.amount : p.paidAmount), 0),
        unpaidAmount: scopedPoMapped.reduce((s, p) => s + Math.max(0, p.amount - (p.paymentStatus === 'PAID' ? p.amount : p.paidAmount)), 0),
        totalOrderedQty: scopedPoMapped.reduce((s, p) => s + p.totalOrderedQty, 0),
        totalReceivedQty: scopedPoMapped.reduce((s, p) => s + p.totalReceivedQty, 0),
        fullyDeliveredCount: scopedPoMapped.filter(p => p.isFullyDelivered).length
      };

      // Upcoming & Deliveries list mirrors /api/grn/upcoming statuses
      const upcomingEligible = allPoMapped.filter(p =>
        ['ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'APPROVED'].includes(p.status) &&
        (p.grnStatus !== 'LAB_REJECTED' || p.status === 'PARTIALLY_RECEIVED')
      );
      const deliveriesSummary = {
        totalEligible: upcomingEligible.length,
        awaitingCount: upcomingEligible.filter(p => !p.hasGrn && !p.isFullyDelivered).length,
        partialCount: upcomingEligible.filter(p => p.isPartiallyReceived).length,
        deliveredCount: upcomingEligible.filter(p => p.isFullyDelivered).length,
        overdueCount: upcomingEligible.filter(p => p.isOverdue).length,
        expectedTodayCount: upcomingEligible.filter(p => p.isExpectedToday).length,
        awaitingQty: upcomingEligible.filter(p => !p.isFullyDelivered).reduce((s, p) => s + p.pendingQty, 0),
        activePendingCount: upcomingEligible.filter(p => !p.isFullyDelivered).length
      };

      // Sort active deliveries first (overdue/awaiting/partial before completed)
      const upcomingDeliveries = [...upcomingEligible].sort((a, b) => {
        const rank = (x) => (x.isOverdue ? 0 : !x.isFullyDelivered ? 1 : 2);
        const rDiff = rank(a) - rank(b);
        if (rDiff !== 0) return rDiff;
        return new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime();
      });

      // 4. GRN Records & Gate Receipts
      const scopedGRNs = allGRNs.filter(g => inSelectedRange(g.receivedDate || g.createdAt));
      const grnRecords = scopedGRNs.map(g => {
        const expectedQty = (g.items || []).reduce((s, it) => s + fmtNum(it.expectedQty), 0);
        const receivedQty = (g.items || []).reduce((s, it) => s + fmtNum(it.actualReceivedQty), 0);
        const returnQty = (g.items || []).reduce((s, it) => s + fmtNum(it.returnQty), 0);
        const rejectedQty = (g.items || []).reduce((s, it) => s + fmtNum(it.rejectedQty), 0);
        const invUploaded = g.status === 'LAB_APPROVED' || g.inventoryStatus === 'UPLOADED';
        return {
          id: g.id,
          referenceNo: g.referenceNo,
          poId: g.poId,
          poRef: g.po?.referenceNo || '—',
          materialName: g.po?.name || g.items?.[0]?.rmName || 'Raw Material Delivery',
          supplierName: g.po?.supplier?.name || '—',
          uom: g.po?.uom?.abbreviation || '',
          receivedDate: g.receivedDate || g.createdAt,
          createdAt: g.createdAt,
          status: g.status,
          inventoryStatus: invUploaded ? 'UPLOADED' : (g.inventoryStatus || 'NOT_UPLOADED'),
          deliveryType: g.deliveryType || (g.isFinalDelivery ? 'FINAL' : 'PARTIAL'),
          isFinalDelivery: Boolean(g.isFinalDelivery),
          isShortDelivery: Boolean(g.isShortDelivery),
          isExempt: Boolean(g.isExempt),
          receiverName: g.receiver?.name || '—',
          vehicleNumber: g.vehicleNumber || g.po?.vehicleNumber || null,
          transporterName: g.transporterName || g.po?.transporterName || null,
          driverName: g.driverName || null,
          invoiceNumber: g.invoiceNumber || g.po?.supplierInvoiceNo || null,
          challanNumber: g.challanNumber || null,
          lrNumber: g.lrNumber || null,
          expectedQty,
          receivedQty,
          returnQty,
          rejectedQty,
          amountPaid: fmtNum(g.amountPaid),
          refundAmount: fmtNum(g.refundAmount),
          labDecision: g.labTest?.overallDecision || null,
          itemCount: Array.isArray(g.items) ? g.items.length : 0,
          itemsPreview: (g.items || []).slice(0, 3).map(it => ({
            rmName: it.rmName,
            actualReceivedQty: fmtNum(it.actualReceivedQty),
            batchNumber: it.batchNumber || null
          }))
        };
      });

      const grnSummary = {
        totalGrns: grnRecords.length,
        allTimeGrns: allGRNs.length,
        pendingLabCount: grnRecords.filter(g => g.status === 'PENDING_LAB').length,
        approvedCount: grnRecords.filter(g => g.status === 'LAB_APPROVED').length,
        rejectedCount: grnRecords.filter(g => g.status === 'LAB_REJECTED').length,
        resampleCount: grnRecords.filter(g => g.status === 'LAB_RESAMPLE').length,
        exemptCount: grnRecords.filter(g => g.isExempt).length,
        uploadedStockCount: grnRecords.filter(g => g.inventoryStatus === 'UPLOADED').length,
        shortDeliveryCount: grnRecords.filter(g => g.isShortDelivery).length,
        totalReceivedQty: grnRecords.reduce((s, g) => s + g.receivedQty, 0),
        totalAmountPaid: grnRecords.reduce((s, g) => s + g.amountPaid, 0),
        totalRefundAmount: grnRecords.reduce((s, g) => s + g.refundAmount, 0)
      };

      // 5. Purchase Returns
      const scopedReturns = allReturns.filter(pr => inSelectedRange(pr.returnDate || pr.createdAt));
      const purchaseReturnRecords = scopedReturns.map(pr => ({
        id: pr.id,
        referenceNo: pr.referenceNo,
        poId: pr.poId,
        poRef: pr.po?.referenceNo || '—',
        grnId: pr.grnId,
        grnRef: pr.grn?.referenceNo || '—',
        materialName: pr.po?.name || 'Raw Material',
        supplierName: pr.po?.supplier?.name || '—',
        returnQty: fmtNum(pr.returnQty),
        uom: pr.uom || pr.po?.uom?.abbreviation || '',
        returnReason: pr.returnReason,
        reasonDescription: pr.reasonDescription,
        status: pr.status,
        returnDate: pr.returnDate || pr.createdAt,
        debitNoteNumber: pr.debitNoteNumber || null,
        transporterName: pr.transporterName || null,
        responsibleName: pr.responsibleUser?.name || pr.creator?.name || '—'
      }));
      const returnsSummary = {
        totalCount: purchaseReturnRecords.length,
        pendingCount: purchaseReturnRecords.filter(r => r.status === 'PENDING').length,
        dispatchedCount: purchaseReturnRecords.filter(r => r.status === 'DISPATCHED').length,
        closedCount: purchaseReturnRecords.filter(r => r.status === 'CLOSED' || r.status === 'ACKNOWLEDGED').length,
        totalReturnQty: purchaseReturnRecords.reduce((s, r) => s + r.returnQty, 0)
      };

      // 6. RM Inventory Batches, Shelf-Life Watchlist, Adjustments & Waste
      let availableBatches = 0, depletedBatches = 0, expiredBatches = 0, expiring30dBatches = 0, expiring60dBatches = 0, healthyBatches = 0;
      const expiryWatchlist = [];
      allBatches.forEach(b => {
        const net = fmtNum(b.netQty);
        if (b.status === 'AVAILABLE' && net > 0) availableBatches++;
        else if (b.status === 'DEPLETED' || net <= 0) depletedBatches++;

        if (b.status === 'AVAILABLE' && net > 0) {
          if (b.expiryDate) {
            const exp = new Date(b.expiryDate);
            const daysLeft = Math.ceil((exp.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
            let health = 'SAFE';
            if (exp <= now) {
              expiredBatches++;
              health = 'EXPIRED';
            } else if (exp <= plus30) {
              expiring30dBatches++;
              health = 'EXPIRING_SOON';
            } else if (exp <= plus60) {
              expiring60dBatches++;
              health = 'WARNING_60D';
            } else {
              healthyBatches++;
            }
            if (health !== 'SAFE' || expiryWatchlist.length < 30) {
              expiryWatchlist.push({
                id: b.id,
                batchNumber: b.batchNumber,
                rawMaterialId: b.rawMaterialId,
                rawMaterialName: b.rawMaterialName,
                netQty: net,
                uom: b.uom?.abbreviation || '',
                storageLocation: b.storageLocation || null,
                poRef: b.po?.referenceNo || null,
                grnRef: b.grn?.referenceNo || null,
                expiryDate: b.expiryDate,
                daysLeft,
                health
              });
            }
          } else {
            healthyBatches++;
          }
        }
      });
      expiryWatchlist.sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());

      const adjustmentsList = allAdjustments.filter(a => inSelectedRange(a.createdAt)).map(a => ({
        id: a.id,
        rawMaterialId: a.rawMaterialId,
        materialName: a.rawMaterial?.name || 'Raw Material',
        materialCode: a.rawMaterial?.code || '—',
        type: a.type,
        quantity: fmtNum(a.quantity),
        notes: a.notes || '',
        userName: a.user?.name || '—',
        createdAt: a.createdAt
      }));

      const wasteList = allWastes.filter(w => inSelectedRange(w.date || w.createdAt)).map(w => ({
        id: w.id,
        referenceNo: w.referenceNo,
        date: w.date || w.createdAt,
        totalLoss: fmtNum(w.totalLoss),
        itemCount: Array.isArray(w.items) ? w.items.length : 0,
        materialSummary: (w.items || []).map(i => i.rawMaterial?.name).filter(Boolean).join(', ') || 'RM Waste',
        responsibleName: w.responsibleUser?.name || w.creatorUser?.name || '—'
      }));

      // 7. 30-day & 14-day stock movements
      const recentGRNs30d = allGRNs.filter(g => new Date(g.receivedDate || g.createdAt) >= last30Days);
      const stockInLast30 = recentGRNs30d.reduce((sum, g) => sum + (g.items || []).reduce((s, item) => s + fmtNum(item.actualReceivedQty), 0), 0);
      const stockOutLast30 = recentOrderItems.reduce((sum, item) => sum + fmtNum(item.quantity), 0);

      const reorderAlerts = rmStockList.filter(rm => rm.status === 'Critical' || rm.status === 'Low' || rm.status === 'Out of Stock');
      const activeProductIds = new Set(recentOrderItems.map(i => i.productId));
      const deadStock = fpStockList.filter(fp => fp.currentStock > 0 && !activeProductIds.has(fp.id));

      const movementTrend = [];
      for (let i = 13; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        const start = new Date(d); start.setHours(0, 0, 0, 0);
        const end = new Date(d); end.setHours(23, 59, 59, 999);
        const dayGrns = allGRNs.filter(g => {
          const dt = new Date(g.receivedDate || g.createdAt);
          return dt >= start && dt <= end;
        });
        const dayPos = allPOs.filter(p => {
          const dt = new Date(p.createdAt);
          return dt >= start && dt <= end;
        });
        const inQty = dayGrns.reduce((s, g) => s + (g.items || []).reduce((si, it) => si + fmtNum(it.actualReceivedQty), 0), 0);
        const outCount = recentOrderItems.filter(oi => oi.order?.createdAt && new Date(oi.order.createdAt) >= start && new Date(oi.order.createdAt) <= end).length;
        movementTrend.push({
          date: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
          in: dayGrns.length,
          pos: dayPos.length,
          receivedQty: Math.round(inQty * 100) / 100,
          out: outCount
        });
      }

      // 8. Monthly Inbound Comparative Volume (Last 6 Months)
      const monthlyInboundTrend = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(kYear, kMonth - i, 1);
        const firstDay = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
        const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
        const monthLabel = d.toLocaleString('en-IN', { month: 'short' });

        const mPos = allPoMapped.filter(p => {
          const dt = new Date(p.createdAt);
          return dt >= firstDay && dt <= lastDay;
        });
        const mGrns = allGRNs.filter(g => {
          const dt = new Date(g.receivedDate || g.createdAt);
          return dt >= firstDay && dt <= lastDay;
        });
        const grnQty = mGrns.reduce((s, g) => s + (g.items || []).reduce((si, it) => si + fmtNum(it.actualReceivedQty), 0), 0);
        const poQty = mPos.reduce((s, p) => s + p.totalOrderedQty, 0);

        monthlyInboundTrend.push({
          month: monthLabel,
          'POs Raised': mPos.length,
          'GRNs Logged': mGrns.length,
          'Ordered Qty': Math.round(poQty * 100) / 100,
          'Received Qty': Math.round(grnQty * 100) / 100
        });
      }

      // 9. Actionable Needs Attention Strip
      const attentionItems = [];
      if (deliveriesSummary.overdueCount > 0) {
        attentionItems.push({
          id: 'recv-overdue-deliveries',
          severity: 'CRITICAL',
          title: `${deliveriesSummary.overdueCount} Overdue Expected Delivery PO${deliveriesSummary.overdueCount > 1 ? 's' : ''}`,
          route: '/grn/upcoming'
        });
      }
      if (deliveriesSummary.awaitingCount > 0) {
        attentionItems.push({
          id: 'recv-awaiting-deliveries',
          severity: 'WARNING',
          title: `${deliveriesSummary.awaitingCount} PO${deliveriesSummary.awaitingCount > 1 ? 's' : ''} Awaiting Gate Delivery`,
          route: '/grn/upcoming'
        });
      }
      if (deliveriesSummary.partialCount > 0) {
        attentionItems.push({
          id: 'recv-partial-deliveries',
          severity: 'WARNING',
          title: `${deliveriesSummary.partialCount} Partial Delivery PO${deliveriesSummary.partialCount > 1 ? 's' : ''} Pending Balance`,
          route: '/grn/upcoming'
        });
      }
      if (grnSummary.pendingLabCount > 0 || grnSummary.resampleCount > 0) {
        attentionItems.push({
          id: 'recv-grn-lab-pending',
          severity: 'WARNING',
          title: `${grnSummary.pendingLabCount + grnSummary.resampleCount} GRN Delivery Waiting Lab Clearance`,
          route: '/grn/list'
        });
      }
      if (criticalCount > 0) {
        attentionItems.push({
          id: 'recv-critical-rm',
          severity: 'CRITICAL',
          title: `${criticalCount} Critical / Out-of-Stock Raw Material${criticalCount > 1 ? 's' : ''}`,
          route: '/rm/stock/low'
        });
      }
      if (expiredBatches > 0 || expiring30dBatches > 0) {
        attentionItems.push({
          id: 'recv-expiry-lots',
          severity: expiredBatches > 0 ? 'CRITICAL' : 'WARNING',
          title: `RM Lot Shelf-Life: ${expiredBatches} Expired • ${expiring30dBatches} Expiring <= 30d`,
          route: '/rm/stock/expiry'
        });
      }

      const hasScopedActivity = scopedPoMapped.length > 0 || grnRecords.length > 0 || purchaseReturnRecords.length > 0 || adjustmentsList.length > 0 || wasteList.length > 0;
      const hasAnyData = allPoMapped.length > 0 || allGRNs.length > 0 || rawMaterials.length > 0 || allBatches.length > 0;

      res.json({
        period: pNorm,
        lastSyncedAt: new Date().toISOString(),
        hasScopedActivity,
        hasAnyData,
        summary: {
          rmTotalValue,
          fpTotalValue,
          totalInventoryValue: rmTotalValue + fpTotalValue,
          totalRmItems: rawMaterials.length,
          totalFpItems: finishedProducts.length,
          totalRmQty,
          okRmCount,
          lowStockCount,
          criticalCount,
          outOfStockCount,
          stockInLast30,
          stockOutLast30
        },
        poSummary,
        deliveriesSummary,
        grnSummary,
        returnsSummary,
        batchSummary: {
          totalBatches: allBatches.length,
          availableBatches,
          depletedBatches,
          expiredBatches,
          expiring30dBatches,
          expiring60dBatches,
          healthyBatches
        },
        adjSummary: {
          totalCount: adjustmentsList.length,
          additionCount: adjustmentsList.filter(a => a.type === 'ADDITION').length,
          subtractionCount: adjustmentsList.filter(a => a.type === 'SUBTRACTION').length
        },
        wasteSummary: {
          totalCount: wasteList.length,
          totalLoss: wasteList.reduce((s, w) => s + w.totalLoss, 0)
        },
        poRecords: scopedPoMapped.slice(0, 200),
        upcomingDeliveries: upcomingDeliveries.slice(0, 200),
        grnRecords: grnRecords.slice(0, 200),
        purchaseReturnRecords: purchaseReturnRecords.slice(0, 100),
        rmStockList,
        fpStockList,
        expiryWatchlist,
        adjustmentsList,
        wasteList,
        reorderAlerts: reorderAlerts.slice(0, 20),
        deadStock: [...deadStock, ...reorderAlerts],
        recentMovements: recentMovements.map(m => ({
          id: m.id,
          productName: m.product?.name || 'N/A',
          type: m.type,
          quantity: fmtNum(m.quantity),
          direction: m.direction,
          createdAt: m.createdAt
        })),
        movementTrend,
        monthlyInboundTrend,
        attentionItems
      });
    } catch (error) { next(error); }
  }

  // ─────────────────────────── FINANCE DASHBOARD ───────────────────────────
  async getFinanceDashboard(req, res, next) {
    try {
      const now = new Date();
      const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
      const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1, 0, 0, 0, 0));

      // Revenue
      const [totalRevenue, monthRevenue, yearRevenue] = await Promise.all([
        prisma.customerOrder.aggregate({ _sum: { grandTotal: true, totalCost: true, totalProfit: true }, where: { deletedAt: null } }),
        prisma.customerOrder.aggregate({ _sum: { grandTotal: true, totalProfit: true }, where: { deletedAt: null, createdAt: { gte: startOfMonth } } }),
        prisma.customerOrder.aggregate({ _sum: { grandTotal: true, totalProfit: true }, where: { deletedAt: null, createdAt: { gte: startOfYear } } })
      ]);

      // Expenses breakdown by category
      const expensesByCategory = await prisma.expense.groupBy({
        by: ['category'], _sum: { amount: true }, orderBy: { _sum: { amount: 'desc' } }
      });

      // Total expenses
      const totalExpenses = await prisma.expense.aggregate({ _sum: { amount: true } });
      const monthExpenses = await prisma.expense.aggregate({ _sum: { amount: true }, where: { date: { gte: startOfMonth } } });

      // AP: Total PO amounts (accounts payable)
      const totalPOAmount = await prisma.rawMaterialPO.aggregate({ _sum: { amount: true }, where: { status: { not: 'DELETED' } } });
      const pendingPOAmount = await prisma.rawMaterialPO.aggregate({ _sum: { amount: true }, where: { status: 'PENDING' } });

      // Asset AP Invoices (accounts payable from assets)
      const assetInvoices = await prisma.assetAPInvoice.aggregate({ _sum: { netPayable: true, invoiceTotal: true } });
      const openAssetInvoices = await prisma.assetAPInvoice.aggregate({ _sum: { netPayable: true }, where: { status: 'Open' } });

      // Revenue vs Expenses monthly chart (last 12 months)
      const monthlyFinancials = [];
      for (let i = 11; i >= 0; i--) {
        const d = new Date();
        d.setDate(1); // avoid JavaScript setMonth month-length rollover bug
        d.setMonth(d.getMonth() - i);
        const start = new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0));
        const nextStart = new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1, 0, 0, 0, 0));
        const [rev, exp] = await Promise.all([
          prisma.customerOrder.aggregate({ _sum: { grandTotal: true }, where: { deletedAt: null, createdAt: { gte: start, lt: nextStart } } }),
          prisma.expense.aggregate({ _sum: { amount: true }, where: { date: { gte: start, lt: nextStart } } })
        ]);
        monthlyFinancials.push({
          month: d.toLocaleString('default', { month: 'short' }),
          revenue: fmtNum(rev._sum.grandTotal),
          expenses: fmtNum(exp._sum.amount),
          profit: fmtNum(rev._sum.grandTotal) - fmtNum(exp._sum.amount)
        });
      }

      // GST summary from orders
      const orderGstAgg = await prisma.productionBatchNew.aggregate({
        _avg: { cgst: true, sgst: true, igst: true }, where: { deletedAt: null }
      });

      const totalRev = fmtNum(totalRevenue._sum.grandTotal);
      const totalExpVal = fmtNum(totalExpenses._sum.amount);
      const profitMargin = totalRev > 0 ? ((fmtNum(totalRevenue._sum.totalProfit) / totalRev) * 100).toFixed(1) : 0;

      // Customers with outstanding balances
      const creditCustomers = await prisma.customer.findMany({
        where: { openingBalance: { gt: 0 } }, take: 10, orderBy: { openingBalance: 'desc' }
      });
      const totalAR = creditCustomers.reduce((sum, c) => sum + fmtNum(c.openingBalance), 0);

      // Suppliers with outstanding amounts
      const debtSuppliers = await prisma.supplier.findMany({
        where: { openingBalance: { gt: 0 } }, take: 10, orderBy: { openingBalance: 'desc' }
      });
      const totalAP = debtSuppliers.reduce((sum, s) => sum + fmtNum(s.openingBalance), 0);

      res.json({
        revenue: { total: totalRev, month: fmtNum(monthRevenue._sum.grandTotal), year: fmtNum(yearRevenue._sum.grandTotal) },
        expenses: { total: totalExpVal, month: fmtNum(monthExpenses._sum.amount) },
        profit: { total: fmtNum(totalRevenue._sum.totalProfit), margin: profitMargin },
        accountsReceivable: { total: totalAR, count: creditCustomers.length },
        accountsPayable: { rmPO: fmtNum(pendingPOAmount._sum.amount), assetInvoices: fmtNum(openAssetInvoices._sum.netPayable), total: totalAP },
        expensesByCategory: expensesByCategory.map(e => ({ category: e.category, amount: fmtNum(e._sum.amount) })),
        monthlyFinancials,
        budgets: await prisma.departmentBudget.findMany(),
        topReceivables: creditCustomers.slice(0, 5).map(c => ({ name: c.name, amount: fmtNum(c.openingBalance) })),
        topPayables: debtSuppliers.slice(0, 5).map(s => ({ name: s.name, amount: fmtNum(s.openingBalance) }))
      });
    } catch (error) { next(error); }
  }

  // ─────────────────────────── HR DASHBOARD ───────────────────────────
  async getHRDashboard(req, res, next) {
    try {
      const now = new Date();
      const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      const { userId } = req.query;

      // Active employees
      const [totalUsers, activeUsers] = await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { isActive: true } })
      ]);

      // Role distribution
      const roleDistribution = await prisma.user.groupBy({ by: ['role'], _count: true });

      // Attendance today
      const todayCheckIns = await prisma.attendanceLog.count({
        where: { checkIn: { gte: startOfDay }, ...(userId ? { userId } : {}) }
      });
      const todayCheckOuts = await prisma.attendanceLog.count({
        where: { checkOut: { gte: startOfDay }, ...(userId ? { userId } : {}) }
      });

      // Attendance this month
      const monthAttendance = await prisma.attendanceLog.findMany({
        where: { checkIn: { gte: startOfMonth }, ...(userId ? { userId } : {}) },
        include: { user: { select: { id: true, name: true, role: true } } }
      });

      // Average hours worked
      const completedSessions = monthAttendance.filter(a => a.duration != null);
      const avgDuration = completedSessions.length > 0
        ? (completedSessions.reduce((s, a) => s + (a.duration || 0), 0) / completedSessions.length / 60).toFixed(1)
        : 8;

      // Attendance rate (present / total working days * employees)
      const workingDays = Math.ceil((now - startOfMonth) / (1000 * 60 * 60 * 24));
      const expectedAttendance = (userId ? 1 : activeUsers) * Math.max(1, workingDays);
      const attendanceRate = expectedAttendance > 0 ? Math.min(100, ((monthAttendance.length / expectedAttendance) * 100).toFixed(1)) : 92;

      // Absenteeism = 1 - attendanceRate
      const absenteeismRate = (100 - parseFloat(attendanceRate)).toFixed(1);

      // Weekly attendance trend (last 7 days)
      const weeklyAttendance = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        const start = new Date(d); start.setHours(0, 0, 0, 0);
        const end = new Date(d); end.setHours(23, 59, 59, 999);
        const count = await prisma.attendanceLog.count({
          where: { checkIn: { gte: start, lte: end }, ...(userId ? { userId } : {}) }
        });
        weeklyAttendance.push({
          day: d.toLocaleDateString('en-IN', { weekday: 'short' }),
          present: count,
          absent: Math.max(0, (userId ? 1 : activeUsers) - count)
        });
      }

      // Recent session logs
      const recentSessions = await prisma.userSessionLog.findMany({
        where: userId ? { userId } : {},
        orderBy: { loginAt: 'desc' }, take: 15, include: { user: { select: { name: true, role: true } } }
      });

      // User with attendance stats
      const users = await prisma.user.findMany({
        where: { isActive: true, ...(userId ? { id: userId } : {}) }, select: { id: true, name: true, role: true, createdAt: true }
      });
      const userAttendanceStats = await Promise.all(
        users.slice(0, 25).map(async (u) => {
          const logs = await prisma.attendanceLog.count({ where: { userId: u.id, checkIn: { gte: startOfMonth } } });
          const avgDur = await prisma.attendanceLog.aggregate({
            _avg: { duration: true }, where: { userId: u.id, checkIn: { gte: startOfMonth } }
          });
          return {
            id: u.id, name: u.name, role: u.role,
            daysPresent: logs, avgHours: ((avgDur._avg.duration || 480) / 60).toFixed(1)
          };
        })
      );

      res.json({
        totalEmployees: totalUsers,
        activeEmployees: activeUsers,
        inactiveEmployees: totalUsers - activeUsers,
        roleDistribution: roleDistribution.map(r => ({ role: r.role, count: r._count })),
        attendance: {
          todayPresent: todayCheckIns, todayOut: todayCheckOuts,
          attendanceRate, absenteeismRate, avgDailyHours: avgDuration
        },
        weeklyAttendance,
        userStats: userAttendanceStats,
        recentSessions: recentSessions.map(s => ({
          name: s.user?.name || 'N/A', role: s.user?.role || 'N/A',
          loginAt: s.loginAt, logoutAt: s.logoutAt, duration: s.durationSeconds
        }))
      });
    } catch (error) { next(error); }
  }

  // ─────────────────────────── MAINTENANCE DASHBOARD ───────────────────────────
  async getMaintenanceDashboard(req, res, next) {
    try {
      const now = new Date();
      const nextWeek = new Date(); nextWeek.setDate(nextWeek.getDate() + 7);
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      // Asset overview
      const [totalAssets, activeAssets, inMaintenanceAssets] = await Promise.all([
        prisma.asset.count(),
        prisma.asset.count({ where: { status: 'Active' } }),
        prisma.asset.count({ where: { status: { in: ['Under Maintenance', 'In Repair'] } } })
      ]);

      // Assets by category
      const assetsByCategory = await prisma.asset.groupBy({
        by: ['category'], _count: true, _sum: { capitalizedCost: true, bookValue: true }
      });

      // Assets due for maintenance soon
      const upcomingMaintenance = await prisma.asset.findMany({
        where: { nextMaintenance: { gte: now, lte: nextWeek } },
        orderBy: { nextMaintenance: 'asc' }, take: 10,
        select: { id: true, assetId: true, assetName: true, category: true, nextMaintenance: true, status: true, location: true }
      });

      // Recently maintained assets
      const recentlyMaintained = await prisma.asset.findMany({
        where: { nextMaintenance: { gte: startOfMonth } }, take: 10,
        select: { id: true, assetId: true, assetName: true, category: true, nextMaintenance: true, status: true }
      });

      // Asset purchase value by department
      const assetsByDept = await prisma.asset.groupBy({
        by: ['department'], _count: true, _sum: { capitalizedCost: true, bookValue: true }
      });

      // Total asset value and depreciation
      const totalAssetValue = await prisma.asset.aggregate({
        _sum: { capitalizedCost: true, bookValue: true, accumulatedDepreciation: true, monthlyDepreciation: true }
      });

      // Department budgets
      const budgets = await prisma.departmentBudget.findMany();

      // Asset PO value this month (maintenance spending indicator)
      const assetPOThisMonth = await prisma.assetPO.aggregate({
        _sum: { grandTotal: true }, _count: true, where: { createdAt: { gte: startOfMonth } }
      });

      // Warranty expiry alerts
      const warrantyExpiring = await prisma.asset.findMany({
        where: { warrantyExpiry: { gte: now, lte: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000) } },
        select: { assetId: true, assetName: true, warrantyExpiry: true, department: true }
      });

      // Availability = active / total
      const availability = totalAssets > 0 ? ((activeAssets / totalAssets) * 100).toFixed(1) : 95;
      const downtime = (100 - parseFloat(availability)).toFixed(1);

      res.json({
        summary: {
          totalAssets, activeAssets, inMaintenanceAssets,
          availability: parseFloat(availability), downtime: parseFloat(downtime),
          totalAssetValue: fmtNum(totalAssetValue._sum.capitalizedCost),
          currentBookValue: fmtNum(totalAssetValue._sum.bookValue),
          totalDepreciation: fmtNum(totalAssetValue._sum.accumulatedDepreciation),
          monthlyDepreciation: fmtNum(totalAssetValue._sum.monthlyDepreciation),
          maintenanceCostMonth: fmtNum(assetPOThisMonth._sum.grandTotal)
        },
        assetsByCategory: assetsByCategory.map(a => ({
          category: a.category, count: a._count,
          value: fmtNum(a._sum.capitalizedCost), bookValue: fmtNum(a._sum.bookValue)
        })),
        assetsByDept: assetsByDept.map(a => ({
          department: a.department, count: a._count,
          value: fmtNum(a._sum.capitalizedCost)
        })),
        upcomingMaintenance,
        warrantyExpiring,
        budgets,
        recentAssets: recentlyMaintained
      });
    } catch (error) { next(error); }
  }

  // ─────────────────────────── LAB ASSISTANT DASHBOARD ───────────────────────────
  async getLabDashboard(req, res, next) {
    try {
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');

      const {
        period = 'all_time',
        startDate: customStart,
        endDate: customEnd
      } = req.query || {};

      const kolkataNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
      const kYear = kolkataNow.getFullYear();
      const kMonth = kolkataNow.getMonth();
      const kDate = kolkataNow.getDate();
      const pNorm = String(period || 'all_time').toLowerCase().trim();

      let rangeStart = null;
      let rangeEnd = null;
      if (pNorm === 'today') {
        rangeStart = new Date(kYear, kMonth, kDate, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, kDate, 23, 59, 59, 999);
      } else if (pNorm === '7d' || pNorm === '7') {
        rangeStart = new Date(kYear, kMonth, kDate - 6, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, kDate, 23, 59, 59, 999);
      } else if (pNorm === '30d' || pNorm === '30') {
        rangeStart = new Date(kYear, kMonth, kDate - 29, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, kDate, 23, 59, 59, 999);
      } else if (pNorm === 'this_month' || pNorm === 'month') {
        rangeStart = new Date(kYear, kMonth, 1, 0, 0, 0, 0);
        rangeEnd = new Date(kYear, kMonth, kDate, 23, 59, 59, 999);
      } else if (pNorm === 'custom' && (customStart || customEnd)) {
        if (customStart) {
          const [sy, sm, sd] = String(customStart).split('-').map(Number);
          rangeStart = new Date(sy, sm - 1, sd, 0, 0, 0, 0);
        }
        if (customEnd) {
          const [ey, em, ed] = String(customEnd).split('-').map(Number);
          rangeEnd = new Date(ey, em - 1, ed, 23, 59, 59, 999);
        }
      }

      const dateWhere = rangeStart || rangeEnd
        ? {
            createdAt: {
              ...(rangeStart ? { gte: rangeStart } : {}),
              ...(rangeEnd ? { lte: rangeEnd } : {})
            }
          }
        : {};

      const now = new Date();
      const plus30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const plus60 = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);

      // 1. Lab Inventory Stats (Reagents, Chemicals, Glassware, Safety)
      const labItems = await prisma.labInventoryItem.findMany({ orderBy: { createdAt: 'desc' } }).catch(() => []);
      const totalItems = labItems.length;
      let lowStockCount = 0;
      let criticalCount = 0;
      let expiredCount = 0;

      const itemsByCategory = {};
      const lowStockLabItems = [];

      labItems.forEach(item => {
        const stock = Number(item.currentStock || 0);
        const min = Number(item.minimumStockLevel || 0);
        const isExpired = item.expiryDate && new Date(item.expiryDate) <= now;

        itemsByCategory[item.itemCategory] = (itemsByCategory[item.itemCategory] || 0) + 1;

        if (isExpired) {
          expiredCount++;
          lowStockLabItems.push(item);
        } else if (stock <= 0) {
          criticalCount++;
          lowStockLabItems.push(item);
        } else if (stock <= min) {
          lowStockCount++;
          lowStockLabItems.push(item);
        }
      });

      // 2. Pending RM GRN Tests (Matches /api/grn/lab-tests using GRNReceive status = PENDING_LAB)
      const pendingGrns = await prisma.gRNReceive.findMany({
        where: {
          status: 'PENDING_LAB',
          po: { status: { notIn: ['PENDING', 'DELETED'] } }
        },
        include: {
          items: true,
          po: { include: { supplier: true, uom: true } },
          receiver: { select: { name: true } }
        },
        orderBy: { createdAt: 'asc' }
      }).catch(() => []);

      // 3. Production Batches Pending QC (using production_batches where QC required or Completed awaiting release)
      let pendingProdBatches = [];
      let prodQcCounts = { total: 0, exempt: 0, tested: 0, pending: 0 };
      try {
        const batchQcRows = await prisma.$queryRawUnsafe(`
          SELECT
            pb.id, pb.reference_no, pb.status, pb.is_finalized, pb.lab_test_required, pb.qc_status,
            pb.quantity, pb.good_quantity, pb.actual_output, pb.updated_at, pb.created_at,
            COALESCE(p.name, p2.name, bm.name, pt.name, 'Production Run') AS product_name
          FROM production_batches pb
          LEFT JOIN base_master bm ON bm.id = pb.base_id
          LEFT JOIN production_templates pt ON pt.id = pb.template_id
          LEFT JOIN products p ON p.id = pb.product_id
          LEFT JOIN "Product" p2 ON p2.id = pb.product_id
          WHERE pb.deleted_at IS NULL
          ORDER BY pb.updated_at DESC
          LIMIT 250;
        `);
        prodQcCounts.total = batchQcRows.length;
        batchQcRows.forEach(b => {
          const qcSt = String(b.qc_status || '').toUpperCase();
          if (qcSt === 'EXEMPT' || !b.lab_test_required) prodQcCounts.exempt += 1;
          else if (['PASSED', 'APPROVED', 'FAILED'].includes(qcSt)) prodQcCounts.tested += 1;
          else prodQcCounts.pending += 1;

          const needsQc = (b.lab_test_required && !['PASSED', 'EXEMPT'].includes(qcSt)) ||
            (['COMPLETED'].includes(String(b.status || '').toUpperCase()) && !['EXEMPT', 'PASSED'].includes(qcSt));
          if (needsQc) {
            pendingProdBatches.push({
              id: b.id,
              batchNumber: b.reference_no,
              productName: b.product_name,
              quantity: fmtNum(b.good_quantity) || fmtNum(b.actual_output) || fmtNum(b.quantity),
              unit: 'pcs',
              qcStatus: b.qc_status || 'PENDING',
              updatedAt: b.updated_at || b.created_at
            });
          }
        });
      } catch (_) {
        const fallbackBatches = await prisma.productionBatchNew.findMany({
          where: { status: 'Completed', deletedAt: null },
          include: { product: { include: { unit: true } } },
          orderBy: { updatedAt: 'desc' }
        }).catch(() => []);
        pendingProdBatches = fallbackBatches.map(b => ({
          id: b.id,
          batchNumber: b.referenceNo,
          productName: b.product?.name || 'Production Batch',
          quantity: b.quantity,
          unit: b.product?.unit?.abbreviation || 'pcs',
          qcStatus: 'PENDING',
          updatedAt: b.updatedAt
        }));
      }

      // 4. GRN Lab Tests & RM Tested Line Evaluations across scoped period
      const [scopedRmTests, allRmTestsCount, scopedProdTests, allGrnReceives] = await Promise.all([
        prisma.gRNLabTest.findMany({
          where: {
            ...dateWhere,
            grn: { po: { status: { notIn: ['PENDING', 'DELETED'] } } }
          },
          orderBy: { createdAt: 'desc' },
          include: {
            testResults: true,
            grn: {
              include: {
                items: true,
                po: { include: { supplier: true } },
                receiver: { select: { name: true } }
              }
            },
            tester: { select: { name: true } }
          }
        }).catch(() => []),
        prisma.gRNLabTest.count().catch(() => 0),
        prisma.labProductionTestNew.findMany({
          where: dateWhere,
          orderBy: { createdAt: 'desc' },
          include: {
            batch: { include: { product: true } },
            tester: { select: { name: true } }
          }
        }).catch(() => []),
        prisma.gRNReceive.findMany({
          where: {
            ...dateWhere,
            po: { status: { notIn: ['PENDING', 'DELETED'] } }
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
          include: {
            items: true,
            po: { include: { supplier: true } },
            receiver: { select: { name: true } }
          }
        }).catch(() => [])
      ]);

      const rmApproved = scopedRmTests.filter(t => t.overallDecision === 'APPROVED').length;
      const rmRejected = scopedRmTests.filter(t => t.overallDecision === 'REJECTED').length;
      const rmResample = scopedRmTests.filter(t => !['APPROVED', 'REJECTED'].includes(t.overallDecision || '')).length;

      const prodPassed = scopedProdTests.filter(t => String(t.result || '').toLowerCase() === 'pass').length;
      const prodFailed = scopedProdTests.filter(t => String(t.result || '').toLowerCase() === 'fail').length;

      // Extract tested individual RM items (GRNLabTestResult) for item-level audit table
      const testedItemsLedger = [];
      let rmItemsPassed = 0;
      let rmItemsFailed = 0;
      scopedRmTests.forEach(lt => {
        const results = Array.isArray(lt.testResults) ? lt.testResults : [];
        if (results.length > 0) {
          results.forEach(tr => {
            if (tr.passed) rmItemsPassed += 1;
            else rmItemsFailed += 1;
            testedItemsLedger.push({
              id: tr.id,
              grnId: lt.grnId,
              grnRef: lt.grn?.referenceNo || '—',
              supplierName: lt.grn?.po?.supplier?.name || '—',
              rmId: tr.rmId,
              rmName: tr.rmName || 'Material',
              passed: Boolean(tr.passed),
              needTesting: Boolean(tr.needTesting),
              expiryDate: tr.expiryDate,
              testNotes: tr.testNotes || lt.labNotes || null,
              testerName: lt.tester?.name || '—',
              testedAt: tr.createdAt || lt.createdAt
            });
          });
        }
      });

      // Normalize recentRmResults with material summary chips
      const recentRmResults = scopedRmTests.slice(0, 50).map(lt => {
        const matNames = new Set();
        (lt.testResults || []).forEach(tr => tr.rmName && matNames.add(tr.rmName.trim()));
        (lt.grn?.items || []).forEach(gi => gi.rmName && matNames.add(gi.rmName.trim()));
        if (matNames.size === 0 && lt.grn?.po?.name) matNames.add(lt.grn.po.name.trim());
        const materials = Array.from(matNames);
        return {
          ...lt,
          materials,
          materialSummary: materials.length > 0
            ? `${materials[0]}${materials.length > 1 ? ` (+${materials.length - 1} more)` : ''}`
            : (lt.grn?.po?.name || '—')
        };
      });

      // 5. Raw Material Lot Inventory Expiry & QC Health Radar (InventoryBatch)
      const invBatches = await prisma.inventoryBatch.findMany({
        orderBy: { expiryDate: 'asc' },
        include: {
          uom: { select: { abbreviation: true, name: true } },
          po: { include: { supplier: { select: { name: true } } } }
        }
      }).catch(() => []);

      let totalRmLots = invBatches.length;
      let activeRmLots = 0;
      let expiredRmLots = 0;
      let expiring30dLots = 0;
      let expiring60dLots = 0;
      let healthyRmLots = 0;
      let holdRmLots = 0;
      const expiryWatchlist = [];

      invBatches.forEach(lot => {
        const netQty = fmtNum(lot.netQty);
        const st = String(lot.status || 'AVAILABLE').toUpperCase();
        if (st !== 'AVAILABLE' && st !== 'EXHAUSTED' && st !== 'DEPLETED') {
          holdRmLots += 1;
        }
        if (netQty > 0) {
          activeRmLots += 1;
          const exp = lot.expiryDate ? new Date(lot.expiryDate) : null;
          if (exp && !isNaN(exp.getTime())) {
            const daysRemaining = Math.ceil((exp.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
            if (exp <= now) {
              expiredRmLots += 1;
              expiryWatchlist.push({
                id: lot.id,
                batchNumber: lot.batchNumber,
                rawMaterialName: lot.rawMaterialName,
                rmCategory: lot.rmCategory || 'General',
                netQty,
                uom: lot.uom?.abbreviation || lot.uom?.name || 'units',
                mfgBatchNo: lot.mfgBatchNo,
                expiryDate: lot.expiryDate,
                daysRemaining,
                status: lot.status,
                severity: 'EXPIRED',
                grnId: lot.grnId,
                supplierName: lot.po?.supplier?.name || '—'
              });
            } else if (exp <= plus30) {
              expiring30dLots += 1;
              expiryWatchlist.push({
                id: lot.id,
                batchNumber: lot.batchNumber,
                rawMaterialName: lot.rawMaterialName,
                rmCategory: lot.rmCategory || 'General',
                netQty,
                uom: lot.uom?.abbreviation || lot.uom?.name || 'units',
                mfgBatchNo: lot.mfgBatchNo,
                expiryDate: lot.expiryDate,
                daysRemaining,
                status: lot.status,
                severity: 'CRITICAL',
                grnId: lot.grnId,
                supplierName: lot.po?.supplier?.name || '—'
              });
            } else if (exp <= plus60) {
              expiring60dLots += 1;
              expiryWatchlist.push({
                id: lot.id,
                batchNumber: lot.batchNumber,
                rawMaterialName: lot.rawMaterialName,
                rmCategory: lot.rmCategory || 'General',
                netQty,
                uom: lot.uom?.abbreviation || lot.uom?.name || 'units',
                mfgBatchNo: lot.mfgBatchNo,
                expiryDate: lot.expiryDate,
                daysRemaining,
                status: lot.status,
                severity: 'SOON',
                grnId: lot.grnId,
                supplierName: lot.po?.supplier?.name || '—'
              });
            } else {
              healthyRmLots += 1;
            }
          } else {
            healthyRmLots += 1;
          }
        }
      });

      // 6. Finished Product Stock Lots Expiry Summary
      let fgLotStats = { totalLots: 0, activeLots: 0, expiredLots: 0, expiringSoonLots: 0 };
      try {
        const fgRows = await prisma.$queryRawUnsafe(`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE remaining_qty > 0)::int AS active,
            COUNT(*) FILTER (WHERE remaining_qty > 0 AND expiry_date IS NOT NULL AND expiry_date <= NOW())::int AS expired,
            COUNT(*) FILTER (WHERE remaining_qty > 0 AND expiry_date IS NOT NULL AND expiry_date > NOW() AND expiry_date <= NOW() + INTERVAL '45 days')::int AS soon
          FROM finished_product_stock_lots;
        `);
        if (fgRows[0]) {
          fgLotStats = {
            totalLots: fgRows[0].total || 0,
            activeLots: fgRows[0].active || 0,
            expiredLots: fgRows[0].expired || 0,
            expiringSoonLots: fgRows[0].soon || 0
          };
        }
      } catch (_) {}

      // 7. RM Lab Testing Categories & Standards (RMLabCategory)
      const rmLabCategories = await prisma.rMLabCategory.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          code: true,
          labTests: true,
          acceptableResults: true,
          rmExamples: true,
          status: true
        }
      }).catch(() => []);

      // 8. Recent Lab Inventory Usages
      const recentUsages = await prisma.labInventoryUsage.findMany({
        where: dateWhere,
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          labItem: true,
          user: { select: { name: true } },
          labTest: { include: { grn: { include: { po: true } } } }
        }
      }).catch(() => []);

      // 9. GRN Receipt Summary (Tested vs Lab-Exempt vs Pending)
      const totalGrns = allGrnReceives.length;
      const exemptGrns = allGrnReceives.filter(g => Boolean(g.isExempt)).length;
      const pendingLabGrnCount = pendingGrns.length;
      const testedGrns = totalGrns - exemptGrns;

      const recentGrnReceipts = allGrnReceives.slice(0, 50).map(g => ({
        id: g.id,
        referenceNo: g.referenceNo,
        status: g.status,
        inventoryStatus: g.inventoryStatus,
        isExempt: Boolean(g.isExempt),
        materialName: g.po?.name || (Array.isArray(g.items) && g.items[0]?.rmName) || 'RM Delivery',
        supplierName: g.po?.supplier?.name || '—',
        itemCount: Array.isArray(g.items) ? g.items.length : 0,
        receiverName: g.receiver?.name || '—',
        receivedDate: g.receivedDate || g.createdAt
      }));

      // 10. Monthly Comparative Testing Volume (Last 6 Months)
      const monthlyTestingVolume = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(kYear, kMonth - i, 1);
        const firstDay = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
        const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
        const monthLabel = d.toLocaleString('en-IN', { month: 'short' });

        const [rmCount, rmItemCount, prodCount] = await Promise.all([
          prisma.gRNLabTest.count({ where: { createdAt: { gte: firstDay, lte: lastDay } } }).catch(() => 0),
          prisma.gRNLabTestResult.count({ where: { createdAt: { gte: firstDay, lte: lastDay } } }).catch(() => 0),
          prisma.labProductionTestNew.count({ where: { createdAt: { gte: firstDay, lte: lastDay } } }).catch(() => 0)
        ]);

        monthlyTestingVolume.push({
          month: monthLabel,
          'GRN Inspections': rmCount,
          'Tested RM Items': rmItemCount,
          'Batch QC Tests': prodCount,
          total: rmCount + prodCount
        });
      }

      // 11. Comparative Shelf-Life Breakdown for Chart
      const lotHealthComparison = [
        { bucket: 'Expired', count: expiredRmLots, fill: '#EF4444' },
        { bucket: '<= 30 Days', count: expiring30dLots, fill: '#F59E0B' },
        { bucket: '31-60 Days', count: expiring60dLots, fill: '#0EA5E9' },
        { bucket: 'Safe (>60d)', count: healthyRmLots, fill: '#10B981' }
      ];

      // 12. Actionable Attention Items (AttentionStrip format: CRITICAL / WARNING, title, route)
      const attentionItems = [];
      if (pendingGrns.length > 0) {
        attentionItems.push({
          id: 'lab-pending-rm',
          severity: 'CRITICAL',
          title: `${pendingGrns.length} GRN${pendingGrns.length > 1 ? 's' : ''} Pending RM Lab Testing`,
          route: '/lab/pending'
        });
      }
      if (pendingProdBatches.length > 0) {
        attentionItems.push({
          id: 'lab-pending-prod',
          severity: 'WARNING',
          title: `${pendingProdBatches.length} Production Batch${pendingProdBatches.length > 1 ? 'es' : ''} Awaiting QC Release`,
          route: '/production/qc-queue'
        });
      }
      if (expiredRmLots > 0) {
        attentionItems.push({
          id: 'lab-expired-rm',
          severity: 'CRITICAL',
          title: `${expiredRmLots} Expired RM Stock Lots Require Quarantine Check`,
          route: '/rm/stock/expiry'
        });
      }
      if (expiring30dLots > 0) {
        attentionItems.push({
          id: 'lab-expiring-rm',
          severity: 'WARNING',
          title: `${expiring30dLots} RM Lots Expiring Within 30 Days`,
          route: '/rm/stock/expiry'
        });
      }
      if (expiredCount > 0 || lowStockCount > 0 || criticalCount > 0) {
        attentionItems.push({
          id: 'lab-reagents-alert',
          severity: expiredCount > 0 || criticalCount > 0 ? 'CRITICAL' : 'WARNING',
          title: `Lab Stock Alerts: ${criticalCount} Critical • ${lowStockCount} Low • ${expiredCount} Expired`,
          route: '/lab-inventory/list'
        });
      }

      const hasScopedTests = scopedRmTests.length > 0 || scopedProdTests.length > 0 || allGrnReceives.length > 0;
      const hasAnyData = allRmTestsCount > 0 || totalRmLots > 0 || totalItems > 0 || prodQcCounts.total > 0;

      res.json({
        period: pNorm,
        lastSyncedAt: new Date().toISOString(),
        hasAnyData,
        hasScopedTests,
        allTimeRmTestsCount: allRmTestsCount,
        inventoryStats: {
          totalItems,
          lowStockCount,
          criticalCount,
          expiredCount,
          categoryBreakdown: Object.keys(itemsByCategory).map(cat => ({
            category: cat,
            count: itemsByCategory[cat]
          }))
        },
        labInventoryItems: labItems.slice(0, 50),
        pendingTests: {
          rm: pendingGrns.map(g => ({
            id: g.id,
            grnId: g.id,
            referenceNo: g.referenceNo,
            materialName: g.po?.name || (Array.isArray(g.items) && g.items[0]?.rmName) || 'Raw Material GRN',
            supplierName: g.po?.supplier?.name || '—',
            createdAt: g.receivedDate || g.createdAt,
            status: g.status,
            itemCount: Array.isArray(g.items) ? g.items.length : 0
          })),
          production: pendingProdBatches
        },
        testStats: {
          rm: {
            approved: rmApproved,
            rejected: rmRejected,
            resample: rmResample,
            total: rmApproved + rmRejected + rmResample,
            itemsTested: testedItemsLedger.length,
            itemsPassed: rmItemsPassed,
            itemsFailed: rmItemsFailed
          },
          production: {
            passed: prodPassed,
            failed: prodFailed,
            total: prodPassed + prodFailed,
            ...prodQcCounts
          }
        },
        grnSummary: {
          totalGrns,
          exemptGrns,
          testedGrns,
          pendingLabGrns: pendingLabGrnCount
        },
        rmLotExpiry: {
          totalLots: totalRmLots,
          activeLots: activeRmLots,
          expiredCount: expiredRmLots,
          expiring30dCount: expiring30dLots,
          expiring60dCount: expiring60dLots,
          healthyCount: healthyRmLots,
          holdCount: holdRmLots,
          watchlist: expiryWatchlist
        },
        fgLotStats,
        rmLabCategories,
        testedItemsLedger,
        recentRmResults,
        recentProdResults: scopedProdTests.slice(0, 50),
        recentGrnReceipts,
        recentUsages,
        lowStockLabItems,
        monthlyTestingVolume,
        lotHealthComparison,
        attentionItems
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new DashboardController();
