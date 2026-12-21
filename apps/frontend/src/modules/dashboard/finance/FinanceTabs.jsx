import { useMemo } from 'react';
import {
  AlertTriangle, Building2, CheckCircle2, Clock, CreditCard, ExternalLink, Landmark, Receipt,
} from 'lucide-react';
import FinanceChartCard from './FinanceChartCard';
import FinanceDataTable from './FinanceDataTable';
import {
  DOC_TYPE_LABELS,
  FINANCE_CHART_COLORS,
  fmtDateIst,
  fmtInrExact,
  fmtPct,
  fmtSignedInrExact,
  toNum,
} from './financeFormatters';

function MiniStat({ label, value, sub, tone = 'slate', loading = false }) {
  const toneCls = {
    emerald: 'text-emerald-600 dark:text-emerald-400',
    rose: 'text-rose-600 dark:text-rose-400',
    amber: 'text-amber-600 dark:text-amber-400',
    blue: 'text-[#0A6ED1] dark:text-blue-400',
    slate: 'text-slate-900 dark:text-slate-100',
  }[tone] || 'text-slate-900 dark:text-slate-100';

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3 min-w-0">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
        {label}
      </div>
      {loading ? (
        <div className="h-6 w-24 mt-1 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
      ) : (
        <div className={`text-sm sm:text-base font-black mt-1 tabular-nums truncate ${toneCls}`} title={String(value)}>
          {value}
        </div>
      )}
      {sub && <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate" title={sub}>{sub}</div>}
    </div>
  );
}

function StatusPill({ status }) {
  const s = String(status || '—').toUpperCase();
  const cls = s === 'PAID' || s === 'APPROVED' || s === 'COMPLETE' || s === 'SENT'
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
    : s.includes('PARTIAL') || s === 'DRAFT'
      ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
      : s === 'OVERDUE' || s === 'UNPAID' || s === 'PENDING'
        ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
        : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${cls}`}>
      {status || '—'}
    </span>
  );
}

function openFinanceDocRoute(navigate, item) {
  if (!item) return;
  const docType = String(item.doc_type || item.docType || '').toUpperCase();
  const docId = item.doc_id || item.docId || '';
  const docNo = item.doc_no || item.docNo || '';
  if (docType === 'PURCHASE_ORDER' && docId) {
    navigate(`/purchase-orders/${docId}`);
  } else if (docType === 'ASSET_PO' && docId) {
    navigate(`/asset-management/orders?id=${encodeURIComponent(docId)}`);
  } else if (docType === 'EXPENSE') {
    navigate(`/finance/expenses?search=${encodeURIComponent(docNo || docId)}`);
  } else if (docType === 'SALES_INVOICE' || docType === 'SALES_ORDER') {
    navigate(`/sales/list?search=${encodeURIComponent(docNo || docId)}`);
  } else {
    navigate(`/finance/documents?search=${encodeURIComponent(docNo)}`);
  }
}

/* ─────────────────────────── 1. OVERVIEW TAB ─────────────────────────── */
export function OverviewFinanceTab({ finDash, execFin, ratios, loading, isDark, onNavigate, onSelectTab }) {
  const monthlyTrend = useMemo(
    () => (finDash?.monthlyTrend || []).map((r) => ({
      month: r.month,
      billed: toNum(r.billed),
      paid: toNum(r.paid),
      outstanding: toNum(r.outstanding),
    })),
    [finDash]
  );

  const bankMonthlyFlow = useMemo(
    () => (finDash?.bankMonthlyFlow || []).map((r) => ({
      month: r.month,
      inflow: toNum(r.cash_inflow),
      outflow: toNum(r.cash_outflow),
      txns: toNum(r.txns),
    })),
    [finDash]
  );

  const docTypes = useMemo(
    () => (finDash?.docTypeSummary || []).map((r) => ({
      ...r,
      label: DOC_TYPE_LABELS[r.doc_type] || r.doc_type,
      total: toNum(r.total),
      paid: toNum(r.paid),
      balance: toNum(r.balance),
    })),
    [finDash]
  );

  const collectionsVsPayments = useMemo(
    () => (execFin?.collectionsVsPayments || []).map((r) => ({
      period: r.period,
      collections: toNum(r.collections),
      paymentsOut: toNum(r.paymentsOut),
    })),
    [execFin]
  );

  const partySummary = finDash?.partySummary || {};
  const topSuppliers = finDash?.topSuppliers || [];
  const topCustomers = finDash?.topCustomers || [];
  const upcomingDues = finDash?.upcomingDues || [];

  return (
    <div className="space-y-3 lg:space-y-4">
      {/* Financial Health Ratios Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
        <MiniStat label="Settlement Rate" value={fmtPct(ratios.settlementRate || 0, 1)} sub="Paid ÷ Billed" tone="emerald" loading={loading} />
        <MiniStat label="Overdue Ratio" value={fmtPct(ratios.overdueRatio || 0, 1)} sub="Overdue ÷ Outstanding" tone="rose" loading={loading} />
        <MiniStat label="Cash Cover (ERP)" value={fmtPct(ratios.cashCoveragePct || 0, 1)} sub="ERP cash ÷ Gross AP" tone="blue" loading={loading} />
        <MiniStat label="Cash Cover (Stmt)" value={fmtPct(ratios.stmtCoveragePct || 0, 1)} sub="Stmt bal ÷ Gross AP" tone="amber" loading={loading} />
        <MiniStat label="Net Working Cap (ERP)" value={fmtSignedInrExact(ratios.netWorkingCapitalErp || 0)} sub="ERP Cash + AR − Net AP" tone={ratios.netWorkingCapitalErp >= 0 ? 'emerald' : 'rose'} loading={loading} />
        <MiniStat label="Active Parties" value={String(partySummary.totalParties || 0)} sub={`${partySummary.customers || 0} Cust · ${partySummary.suppliers || 0} Supp`} loading={loading} />
      </div>

      {/* Primary Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <FinanceChartCard
          title="Monthly Billed vs Paid vs Outstanding"
          subtitle="v_finance_documents (INR exact)"
          data={monthlyTrend}
          xKey="month"
          series={[
            { key: 'billed', label: 'Billed', color: FINANCE_CHART_COLORS.primary },
            { key: 'paid', label: 'Paid', color: FINANCE_CHART_COLORS.emerald },
            { key: 'outstanding', label: 'Outstanding', color: FINANCE_CHART_COLORS.rose },
          ]}
          csvFileName="finance-monthly-billed-paid"
          loading={loading}
          isDark={isDark}
        />

        <FinanceChartCard
          title="Bank Statement Cash Inflow vs Outflow"
          subtitle="Actual uploaded bank_txn credits & debits by month"
          data={bankMonthlyFlow}
          xKey="month"
          defaultType="area"
          series={[
            { key: 'inflow', label: 'Inward (Cr)', color: FINANCE_CHART_COLORS.emerald },
            { key: 'outflow', label: 'Outward (Dr)', color: FINANCE_CHART_COLORS.rose },
          ]}
          csvFileName="finance-bank-monthly-cashflow"
          loading={loading}
          isDark={isDark}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <FinanceChartCard
          title="Collections vs Payments (ERP Ledger)"
          subtitle="Realized non-reversed payments table by pay_date"
          data={collectionsVsPayments}
          xKey="period"
          series={[
            { key: 'collections', label: 'Collections (IN)', color: FINANCE_CHART_COLORS.emerald },
            { key: 'paymentsOut', label: 'Payments (OUT)', color: FINANCE_CHART_COLORS.orange },
          ]}
          csvFileName="finance-collections-vs-payments"
          loading={loading}
          isDark={isDark}
        />

        <FinanceChartCard
          title="Commitments by Document Type"
          subtitle="Asset POs (CapEx), RM POs, Expenses & Sales Docs"
          data={docTypes}
          xKey="label"
          pieKey="total"
          series={[
            { key: 'total', label: 'Billed', color: FINANCE_CHART_COLORS.primary },
            { key: 'paid', label: 'Paid', color: FINANCE_CHART_COLORS.emerald },
            { key: 'balance', label: 'Balance', color: FINANCE_CHART_COLORS.amber },
          ]}
          csvFileName="finance-doc-type-summary"
          loading={loading}
          isDark={isDark}
        />
      </div>

      {/* Top Suppliers, Top Customers, Upcoming Dues */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 lg:gap-4">
        <FinanceChartCard title="Top 5 Suppliers by Payable" subtitle="Open positive payable balances" loading={loading}>
          {topSuppliers.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">No outstanding supplier payables</div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {topSuppliers.map((s, i) => (
                <button
                  key={`${s.party_name}-${i}`}
                  type="button"
                  onClick={() => onSelectTab?.('aging')}
                  className="w-full py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded px-1 cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 h-5 rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-600 text-[10px] font-bold flex items-center justify-center shrink-0">
                      {i + 1}
                    </span>
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">{s.party_name}</span>
                  </div>
                  <span className="text-xs font-bold text-rose-600 dark:text-rose-400 tabular-nums shrink-0">{fmtInrExact(s.outstanding)}</span>
                </button>
              ))}
            </div>
          )}
        </FinanceChartCard>

        <FinanceChartCard title="Top 5 Customers by Receivable" subtitle="Live view (check AR & AP Ageing for invoices only)" loading={loading}>
          {topCustomers.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">No outstanding customer receivables</div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {topCustomers.map((c, i) => (
                <button
                  key={`${c.party_name}-${i}`}
                  type="button"
                  onClick={() => onSelectTab?.('aging')}
                  className="w-full py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded px-1 cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 h-5 rounded-full bg-blue-50 dark:bg-blue-950/50 text-[#0A6ED1] text-[10px] font-bold flex items-center justify-center shrink-0">
                      {i + 1}
                    </span>
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">{c.party_name}</span>
                  </div>
                  <span className="text-xs font-bold text-[#0A6ED1] dark:text-blue-400 tabular-nums shrink-0">{fmtInrExact(c.receivable)}</span>
                </button>
              ))}
            </div>
          )}
        </FinanceChartCard>

        <FinanceChartCard title="Upcoming Dues (Next 30 Days)" subtitle="Scheduled payable & receivable maturities" loading={loading}>
          {upcomingDues.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400 flex flex-col items-center gap-1">
              <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              <span>No dues maturing in the next 30 days</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {upcomingDues.map((u, i) => (
                <button
                  key={`${u.doc_no}-${i}`}
                  type="button"
                  onClick={() => openFinanceDocRoute(onNavigate, u)}
                  className="w-full py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded px-1 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">{u.doc_no} · {u.party_name}</div>
                    <div className="text-[10px] text-slate-500 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Due {fmtDateIst(u.due_date)}
                    </div>
                  </div>
                  <span className="text-xs font-bold text-amber-600 dark:text-amber-400 tabular-nums shrink-0">{fmtInrExact(u.balance)}</span>
                </button>
              ))}
            </div>
          )}
        </FinanceChartCard>
      </div>
    </div>
  );
}

/* ─────────────────────────── 2. AR & AP AGEING TAB ─────────────────────────── */
export function AgingTab({ execFin, apAging, arAging, loading, isDark, onNavigate }) {
  const em = execFin?.metrics || {};
  const ageingStacked = execFin?.ageingStacked || [];
  const overduePayables = execFin?.overduePayables || [];
  const overdueReceivables = execFin?.overdueReceivables || [];
  const partyApRows = apAging?.data || [];
  const partyArRows = arAging?.data || [];

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
        <MiniStat label="AP Gross Payables" value={fmtInrExact(em.payablesGross?.value ?? apAging?.summary?.totalOutstanding ?? 0)} sub="Positive balances only" tone="rose" loading={loading} />
        <MiniStat label={`Overpaid Credits (${em.payablesCredits?.count || 0})`} value={fmtInrExact(em.payablesCredits?.value ?? 0)} sub="Separated from gross AP" tone="emerald" loading={loading} />
        <MiniStat label="AP Net Balance" value={fmtInrExact(em.payablesNet?.value ?? 0)} sub="Gross AP + Overpaid credits" loading={loading} />
        <MiniStat
          label="AR (Invoices Only)"
          value={fmtInrExact(em.receivablesInvoicesOnly?.value ?? 0)}
          sub={`Live view drift: ${fmtSignedInrExact(execFin?.liveViewDriftAmount ?? 0)}`}
          tone="blue"
          loading={loading}
        />
      </div>

      <FinanceChartCard
        title="AR (Invoices Only) vs AP Gross Ageing"
        subtitle="As of today across ageing buckets (INR exact)"
        data={ageingStacked}
        xKey="bucket"
        series={[
          { key: 'receivablesInvoicesOnly', label: 'AR (Invoices Only)', color: FINANCE_CHART_COLORS.primary },
          { key: 'payablesGross', label: 'AP (Gross)', color: FINANCE_CHART_COLORS.rose },
        ]}
        csvFileName="finance-ar-ap-ageing"
        loading={loading}
        isDark={isDark}
      />

      <FinanceChartCard title={`Overdue Payables (${overduePayables.length})`} subtitle="Positive payable balances past due date">
        <FinanceDataTable
          rows={overduePayables}
          loading={loading}
          csvFileName="overdue-payables"
          initialSortKey="daysOverdue"
          initialSortDir="desc"
          onRowClick={(r) => openFinanceDocRoute(onNavigate, r)}
          columns={[
            { key: 'docType', label: 'Type', render: (r) => DOC_TYPE_LABELS[r.docType] || r.docType },
            { key: 'docNo', label: 'Doc No', render: (r) => <span className="font-bold text-[#0A6ED1]">{r.docNo}</span> },
            { key: 'party', label: 'Party' },
            { key: 'dueDate', label: 'Due Date', render: (r) => fmtDateIst(r.dueDate) },
            { key: 'daysOverdue', label: 'Days Over', align: 'right', sortValue: (r) => toNum(r.daysOverdue), render: (r) => <span className="font-bold text-rose-600">{r.daysOverdue}d</span> },
            { key: 'grandTotal', label: 'Grand Total', align: 'right', sortValue: (r) => toNum(r.grandTotal), render: (r) => fmtInrExact(r.grandTotal) },
            { key: 'balance', label: 'Balance Due', align: 'right', sortValue: (r) => toNum(r.balance), render: (r) => <span className="font-bold text-rose-600">{fmtInrExact(r.balance)}</span> },
          ]}
        />
      </FinanceChartCard>

      <FinanceChartCard title={`Overdue Invoice Receivables (${overdueReceivables.length})`} subtitle="Tax Invoices & POS only (excludes Sales Orders)">
        <FinanceDataTable
          rows={overdueReceivables}
          loading={loading}
          csvFileName="overdue-invoice-receivables"
          emptyMessage="No overdue invoice receivables"
          columns={[
            { key: 'docNo', label: 'Invoice No', render: (r) => <span className="font-bold text-[#0A6ED1]">{r.docNo || r.referenceNo || '—'}</span> },
            { key: 'customerName', label: 'Customer', render: (r) => r.customerName || r.party || '—' },
            { key: 'dueDate', label: 'Due Date', render: (r) => fmtDateIst(r.dueDate) },
            { key: 'daysOverdue', label: 'Days Over', align: 'right', sortValue: (r) => toNum(r.daysOverdue), render: (r) => <span className="font-bold text-amber-600">{r.daysOverdue || 0}d</span> },
            { key: 'balance', label: 'Balance', align: 'right', sortValue: (r) => toNum(r.balance), render: (r) => <span className="font-bold">{fmtInrExact(r.balance)}</span> },
          ]}
        />
      </FinanceChartCard>

      <FinanceChartCard title="Party-wise AP Ageing Breakdown" subtitle="v_aging_payables enriched with GSTIN & credit terms">
        <FinanceDataTable
          rows={partyApRows}
          loading={loading}
          csvFileName="party-ap-ageing"
          initialSortKey="total_outstanding"
          initialSortDir="desc"
          stickyFirstCol
          columns={[
            { key: 'party_name', label: 'Supplier / Party', render: (r) => <span className="font-semibold">{r.party_name}</span> },
            { key: 'gstin', label: 'GSTIN', render: (r) => r.gstin || '—' },
            { key: 'current_due', label: 'Current', align: 'right', sortValue: (r) => toNum(r.current_due), render: (r) => fmtInrExact(r.current_due) },
            { key: 'bucket_0_30', label: '0–30 d', align: 'right', sortValue: (r) => toNum(r.bucket_0_30), render: (r) => fmtInrExact(r.bucket_0_30) },
            { key: 'bucket_31_60', label: '31–60 d', align: 'right', sortValue: (r) => toNum(r.bucket_31_60), render: (r) => fmtInrExact(r.bucket_31_60) },
            { key: 'bucket_61_90', label: '61–90 d', align: 'right', sortValue: (r) => toNum(r.bucket_61_90), render: (r) => fmtInrExact(r.bucket_61_90) },
            { key: 'bucket_90_plus', label: '90+ d', align: 'right', sortValue: (r) => toNum(r.bucket_90_plus), render: (r) => fmtInrExact(r.bucket_90_plus) },
            { key: 'total_outstanding', label: 'Total Outstanding', align: 'right', sortValue: (r) => toNum(r.total_outstanding), render: (r) => <span className="font-bold text-rose-600">{fmtInrExact(r.total_outstanding)}</span> },
          ]}
        />
      </FinanceChartCard>

      <FinanceChartCard title="Party-wise AR Ageing (Live View)" badge="Incl. SALES_ORDER drift" subtitle="v_aging_receivables raw view for reconciliation">
        <FinanceDataTable
          rows={partyArRows}
          loading={loading}
          csvFileName="party-ar-ageing-live-view"
          initialSortKey="total_outstanding"
          initialSortDir="desc"
          columns={[
            { key: 'party_name', label: 'Customer', render: (r) => <span className="font-semibold">{r.party_name}</span> },
            { key: 'current_due', label: 'Current', align: 'right', sortValue: (r) => toNum(r.current_due), render: (r) => fmtInrExact(r.current_due) },
            { key: 'bucket_0_30', label: '0–30 d', align: 'right', sortValue: (r) => toNum(r.bucket_0_30), render: (r) => fmtInrExact(r.bucket_0_30) },
            { key: 'bucket_31_60', label: '31–60 d', align: 'right', sortValue: (r) => toNum(r.bucket_31_60), render: (r) => fmtInrExact(r.bucket_31_60) },
            { key: 'bucket_61_90', label: '61–90 d', align: 'right', sortValue: (r) => toNum(r.bucket_61_90), render: (r) => fmtInrExact(r.bucket_61_90) },
            { key: 'bucket_90_plus', label: '90+ d', align: 'right', sortValue: (r) => toNum(r.bucket_90_plus), render: (r) => fmtInrExact(r.bucket_90_plus) },
            { key: 'total_outstanding', label: 'Total (View)', align: 'right', sortValue: (r) => toNum(r.total_outstanding), render: (r) => <span className="font-bold text-[#0A6ED1]">{fmtInrExact(r.total_outstanding)}</span> },
          ]}
        />
      </FinanceChartCard>
    </div>
  );
}

/* ─────────────────────────── 3. CASH & BANK TAB ─────────────────────────── */
export function CashBankTab({ finDash, execFin, bankTxns, loading, isDark, onNavigate }) {
  const bankSummary = finDash?.bankLedgerSummary || {};
  const erpAccounts = execFin?.cashByAccount || (finDash?.bankBalances || []).map((b) => ({
    name: b.name,
    type: b.type,
    openingBalance: b.current_balance,
    currentBalance: b.current_balance,
    isStatic: true,
  }));
  const stmtAccounts = finDash?.bankStatementAccounts || [];
  const bankMonthly = useMemo(
    () => (finDash?.bankMonthlyFlow || []).map((r) => ({
      month: r.month,
      inflow: toNum(r.cash_inflow),
      outflow: toNum(r.cash_outflow),
    })),
    [finDash]
  );
  const payRecon = execFin?.paymentReconciliation || [];
  const txnRows = bankTxns?.rows || finDash?.recentBankTxns || [];

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
        <MiniStat label="ERP bank_accounts Total" value={fmtInrExact(finDash?.kpi?.totalLiquidCash)} sub="Static (= opening balance)" tone="blue" loading={loading} />
        <MiniStat label="Bank Stmt Calculated Bal." value={fmtInrExact(bankSummary.currentLedgerBalance)} sub={`${bankSummary.accountCount || 0} account(s) · ${bankSummary.txnCount || 0} txns`} tone="emerald" loading={loading} />
        <MiniStat label="Total Stmt Inward (Cr)" value={fmtInrExact(bankSummary.totalInward)} sub="Credits in selected period" tone="emerald" loading={loading} />
        <MiniStat label="Total Stmt Outward (Dr)" value={fmtInrExact(bankSummary.totalOutward)} sub={`Net: ${fmtSignedInrExact(bankSummary.netCashflow)}`} tone="rose" loading={loading} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <FinanceChartCard title="ERP Accounts (bank_accounts)" badge="Static Opening Bal." subtitle="Active bank, cash & UPI accounts in ERP">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-2.5 py-2 font-bold">Account</th>
                  <th className="px-2.5 py-2 font-bold">Type</th>
                  <th className="px-2.5 py-2 font-bold text-right">Opening</th>
                  <th className="px-2.5 py-2 font-bold text-right">Current</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {erpAccounts.map((a) => (
                  <tr key={a.name}>
                    <td className="px-2.5 py-2 font-semibold flex items-center gap-1.5">
                      <Landmark className="w-3.5 h-3.5 text-[#0A6ED1] shrink-0" />
                      <span>{a.name}</span>
                    </td>
                    <td className="px-2.5 py-2 text-slate-500">{a.type}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{fmtInrExact(a.openingBalance)}</td>
                    <td className="px-2.5 py-2 text-right font-bold tabular-nums">{fmtInrExact(a.currentBalance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </FinanceChartCard>

        <FinanceChartCard title="Imported Bank Statement Accounts" subtitle="Live balances computed from bank_txn ledger">
          {stmtAccounts.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">No imported bank statements yet</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-2.5 py-2 font-bold">Account</th>
                    <th className="px-2.5 py-2 font-bold text-right">Txns</th>
                    <th className="px-2.5 py-2 font-bold text-right">Inward (Cr)</th>
                    <th className="px-2.5 py-2 font-bold text-right">Outward (Dr)</th>
                    <th className="px-2.5 py-2 font-bold text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {stmtAccounts.map((a) => (
                    <tr key={a.id}>
                      <td className="px-2.5 py-2">
                        <div className="font-bold text-slate-800 dark:text-slate-100">{a.account_name}</div>
                        <div className="text-[10px] text-slate-400">{a.bank_name || '—'}</div>
                      </td>
                      <td className="px-2.5 py-2 text-right tabular-nums">{a.txn_count}</td>
                      <td className="px-2.5 py-2 text-right text-emerald-600 font-semibold tabular-nums">{fmtInrExact(a.total_inward)}</td>
                      <td className="px-2.5 py-2 text-right text-rose-600 font-semibold tabular-nums">{fmtInrExact(a.total_outward)}</td>
                      <td className="px-2.5 py-2 text-right font-black tabular-nums">{fmtInrExact(a.current_balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={() => onNavigate?.('/finance/bank-statement')}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0A6ED1] hover:underline cursor-pointer"
            >
              Open Bank Statement Module <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </FinanceChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <FinanceChartCard
          title="Bank Statement Monthly Cash Flow"
          subtitle="Uploaded bank statement credits vs debits"
          data={bankMonthly}
          xKey="month"
          series={[
            { key: 'inflow', label: 'Inward (Cr)', color: FINANCE_CHART_COLORS.emerald },
            { key: 'outflow', label: 'Outward (Dr)', color: FINANCE_CHART_COLORS.rose },
          ]}
          csvFileName="bank-statement-monthly"
          loading={loading}
          isDark={isDark}
        />

        <FinanceChartCard title="Payments Out Reconciliation by Doc Type" subtitle="payments JOIN payment_allocations (is_reversed = false)">
          <FinanceDataTable
            rows={payRecon}
            loading={loading}
            csvFileName="payments-reconciliation"
            columns={[
              { key: 'docType', label: 'Doc Type', render: (r) => <span className="font-semibold">{DOC_TYPE_LABELS[r.docType] || r.docType}</span> },
              { key: 'direction', label: 'Direction' },
              { key: 'paymentCount', label: 'Payments', align: 'right', sortValue: (r) => toNum(r.paymentCount) },
              { key: 'allocatedAmount', label: 'Allocated Amount', align: 'right', sortValue: (r) => toNum(r.allocatedAmount), render: (r) => <span className="font-bold">{fmtInrExact(r.allocatedAmount)}</span> },
            ]}
          />
        </FinanceChartCard>
      </div>

      <FinanceChartCard title={`Bank Statement Transactions (${txnRows.length})`} subtitle="Recent uploaded bank statement ledger entries">
        <FinanceDataTable
          rows={txnRows}
          loading={loading}
          csvFileName="bank-statement-transactions"
          initialSortKey="txn_date"
          initialSortDir="desc"
          filters={[
            {
              key: 'reviewed',
              label: 'GST Review',
              options: [
                { value: 'REVIEWED', label: 'Reviewed' },
                { value: 'PENDING', label: 'Pending Review' },
              ],
              getValue: (r) => (r.is_reviewed ? 'REVIEWED' : 'PENDING'),
            },
          ]}
          searchFields={(r) => [r.description, r.party_name, r.remarks, r.utr, r.mode, r.account_name]}
          columns={[
            { key: 'txn_date', label: 'Date', render: (r) => fmtDateIst(r.txn_date) },
            { key: 'account_name', label: 'Account' },
            { key: 'party_name', label: 'Party / Description', render: (r) => <span className="max-w-[260px] truncate block" title={r.description}>{r.party_name || r.description || '—'}</span> },
            { key: 'mode', label: 'Mode', render: (r) => r.mode || '—' },
            { key: 'debit', label: 'Debit (Dr)', align: 'right', sortValue: (r) => toNum(r.debit), render: (r) => (toNum(r.debit) > 0 ? <span className="text-rose-600 font-semibold">{fmtInrExact(r.debit)}</span> : '—') },
            { key: 'credit', label: 'Credit (Cr)', align: 'right', sortValue: (r) => toNum(r.credit), render: (r) => (toNum(r.credit) > 0 ? <span className="text-emerald-600 font-semibold">{fmtInrExact(r.credit)}</span> : '—') },
            { key: 'balance', label: 'Balance', align: 'right', sortValue: (r) => toNum(r.balance), render: (r) => (r.balance !== null && r.balance !== undefined ? <span className="font-bold">{fmtInrExact(r.balance)}</span> : '—') },
            { key: 'gst_treatment', label: 'GST Status', render: (r) => <StatusPill status={r.is_reviewed ? (r.gst_treatment || 'REVIEWED') : 'PENDING'} /> },
          ]}
        />
      </FinanceChartCard>
    </div>
  );
}

/* ─────────────────────────── 4. GST & TAX TAB ─────────────────────────── */
export function GstTaxTab({ finDash, execFin, gstLedgerSummary, loading, isDark, onNavigate }) {
  const gstRows = useMemo(() => execFin?.gstRegister || [], [execFin]);
  const bankSummary = finDash?.bankLedgerSummary || {};

  const totals = useMemo(() => gstRows.reduce(
    (acc, r) => ({
      itc: acc.itc + toNum(r.inputItc),
      out: acc.out + toNum(r.outputGst),
      net: acc.net + toNum(r.netPayable),
      cf: acc.cf + toNum(r.carryForwardItc),
    }),
    { itc: 0, out: 0, net: 0, cf: 0 }
  ), [gstRows]);

  const ledgerRates = useMemo(() => {
    const raw = gstLedgerSummary?.rates || gstLedgerSummary?.byRate || [];
    return Array.isArray(raw) ? raw : [];
  }, [gstLedgerSummary]);

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
        <MiniStat label="Total Input ITC" value={fmtInrExact(totals.itc)} sub="v_gst_register" tone="blue" loading={loading} />
        <MiniStat label="Total Output GST" value={fmtInrExact(totals.out)} sub="Tax liabilities" tone="amber" loading={loading} />
        <MiniStat label="Net GST Payable" value={fmtInrExact(totals.net)} sub="After ITC offset" tone={totals.net > 0 ? 'rose' : 'emerald'} loading={loading} />
        <MiniStat label="Carry-Forward ITC" value={fmtInrExact(totals.cf)} sub="Available credit pool" tone="emerald" loading={loading} />
        <MiniStat label="Bank GST Reviewed" value={String(bankSummary.reviewedCount || 0)} sub={`of ${bankSummary.txnCount || 0} txns`} loading={loading} />
        <MiniStat label="Pending GST Review" value={String(bankSummary.needsGstReviewCount || 0)} sub={`ITC entered: ${fmtInrExact(bankSummary.itcTaxEnteredTotal || 0)}`} tone={toNum(bankSummary.needsGstReviewCount) > 0 ? 'amber' : 'emerald'} loading={loading} />
      </div>

      <FinanceChartCard
        title="Monthly GST Input (ITC) vs Output Liability vs Carry-Forward"
        subtitle="v_gst_register exact INR values"
        data={gstRows}
        xKey="month"
        series={[
          { key: 'inputItc', label: 'Input ITC', color: FINANCE_CHART_COLORS.indigo },
          { key: 'outputGst', label: 'Output GST', color: FINANCE_CHART_COLORS.amber },
          { key: 'carryForwardItc', label: 'Carry-Forward ITC', color: FINANCE_CHART_COLORS.emerald },
        ]}
        csvFileName="finance-gst-register"
        loading={loading}
        isDark={isDark}
      />

      <FinanceChartCard title="Monthly GST Register Detail" subtitle="ITC offset, output GST liability & carry-forward">
        <FinanceDataTable
          rows={gstRows}
          loading={loading}
          csvFileName="gst-register-detail"
          columns={[
            { key: 'month', label: 'Month', render: (r) => <span className="font-bold">{r.month}</span> },
            { key: 'inputItc', label: 'Input ITC', align: 'right', sortValue: (r) => toNum(r.inputItc), render: (r) => fmtInrExact(r.inputItc) },
            { key: 'outputGst', label: 'Output GST', align: 'right', sortValue: (r) => toNum(r.outputGst), render: (r) => fmtInrExact(r.outputGst) },
            { key: 'netPayable', label: 'Net Payable', align: 'right', sortValue: (r) => toNum(r.netPayable), render: (r) => <span className="font-bold text-rose-600">{fmtInrExact(r.netPayable)}</span> },
            { key: 'carryForwardItc', label: 'Carry-Forward ITC', align: 'right', sortValue: (r) => toNum(r.carryForwardItc), render: (r) => <span className="font-bold text-emerald-600">{fmtInrExact(r.carryForwardItc)}</span> },
          ]}
        />
        <div className="mt-2 flex flex-wrap gap-3 justify-end">
          <button type="button" onClick={() => onNavigate?.('/finance/gst-ledger')} className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0A6ED1] hover:underline cursor-pointer">
            GST Rate Ledger <ExternalLink className="w-3 h-3" />
          </button>
          <button type="button" onClick={() => onNavigate?.('/finance/gst-filing')} className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0A6ED1] hover:underline cursor-pointer">
            GST Filing &amp; Compliance <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      </FinanceChartCard>

      {ledgerRates.length > 0 && (
        <FinanceChartCard title="GST Rate-wise Ledger Summary" subtitle="/api/finance/gst-ledger/summary">
          <FinanceDataTable
            rows={ledgerRates}
            csvFileName="gst-rate-summary"
            columns={Object.keys(ledgerRates[0] || {}).slice(0, 7).map((k) => ({
              key: k,
              label: k,
              align: typeof ledgerRates[0][k] === 'number' ? 'right' : 'left',
              render: (r) => (typeof r[k] === 'number' && !k.toLowerCase().includes('rate') && !k.toLowerCase().includes('count') ? fmtInrExact(r[k]) : String(r[k] ?? '—')),
            }))}
          />
        </FinanceChartCard>
      )}
    </div>
  );
}

/* ─────────────────────────── 5. EXPENSES & CAPEX TAB ─────────────────────────── */
export function ExpensesCapexTab({ finDash, expensesData, dims, loading, isDark, onNavigate }) {
  const expM = expensesData?.metrics || {};
  const trend = expensesData?.trend || [];
  const rawCats = expensesData?.categorySplitDonut
    || (finDash?.expenseShares || []).map((e) => ({ name: e.category || 'General', value: toNum(e.total_amount), count: toNum(e.count) }));
  const cats = useMemo(() => {
    const selected = dims?.expenseCategory || [];
    if (!selected.length) return rawCats;
    return rawCats.filter((c) => selected.includes(c.name));
  }, [rawCats, dims]);

  const expenseList = useMemo(() => {
    const rows = expensesData?.expenseList || [];
    const selectedCats = dims?.expenseCategory || [];
    const selectedPay = dims?.paymentStatus || [];
    return rows.filter((r) => {
      if (selectedCats.length && !selectedCats.includes(r.category)) return false;
      if (selectedPay.length && !selectedPay.includes(String(r.paymentStatus || '').toUpperCase())) return false;
      return true;
    });
  }, [expensesData, dims]);

  const budgets = expensesData?.departmentCapexBudgets || [];

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
        <MiniStat label="Total Expenses (Incl. GST)" value={fmtInrExact(expM.totalExpense?.value ?? cats.reduce((s, c) => s + toNum(c.value), 0))} sub={`${expM.totalExpense?.count || 0} entries`} tone="amber" loading={loading} />
        <MiniStat label="Excl. Tax / GST" value={fmtInrExact(expM.totalExpenseExclTax?.value ?? 0)} sub={`GST: ${fmtInrExact(expM.totalGst?.value ?? 0)}`} loading={loading} />
        <MiniStat label={`Paid (${expM.paidAmount?.count || 0})`} value={fmtInrExact(expM.paidAmount?.value ?? 0)} sub="Settled bills" tone="emerald" loading={loading} />
        <MiniStat label={`Unpaid (${expM.unpaidAmount?.count || 0})`} value={fmtInrExact(expM.unpaidAmount?.value ?? 0)} sub="Pending settlement" tone="rose" loading={loading} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <FinanceChartCard
          title="Expense Trend (Total & GST)"
          subtitle="Operating expenses by period"
          data={trend}
          xKey="period"
          series={[
            { key: 'total', label: 'Total Expense', color: FINANCE_CHART_COLORS.amber },
            { key: 'gst', label: 'GST Component', color: FINANCE_CHART_COLORS.indigo },
          ]}
          csvFileName="finance-expense-trend"
          loading={loading}
          isDark={isDark}
        />

        <FinanceChartCard
          title="Expenses by Category"
          subtitle="Top spending heads (exact INR)"
          data={cats.slice(0, 12)}
          xKey="name"
          pieKey="value"
          defaultType="pie"
          series={[{ key: 'value', label: 'Amount', color: FINANCE_CHART_COLORS.orange }]}
          csvFileName="finance-expense-categories"
          loading={loading}
          isDark={isDark}
        />
      </div>

      <FinanceChartCard
        title="Department CapEx Budgets vs Actual"
        badge="CapEx (Asset POs) — NOT OpEx"
        subtitle={expensesData?.capexNote || 'Department budgets track Asset PO capital expenditure only'}
        data={budgets}
        xKey="department"
        series={[
          { key: 'allocated', label: 'Allocated Budget', color: FINANCE_CHART_COLORS.primary },
          { key: 'utilized', label: 'Utilized (Asset POs)', color: FINANCE_CHART_COLORS.violet },
        ]}
        csvFileName="department-capex-budgets"
        loading={loading}
        isDark={isDark}
      />

      <FinanceChartCard title={`Expense Entries (${expenseList.length})`} subtitle="Click Expenses Console to record or settle bills">
        <FinanceDataTable
          rows={expenseList}
          loading={loading}
          csvFileName="finance-expense-entries"
          initialSortKey="date"
          initialSortDir="desc"
          onRowClick={(r) => onNavigate?.(`/finance/expenses?search=${encodeURIComponent(r.expenseNumber || r.title || '')}`)}
          filters={[
            {
              key: 'category',
              label: 'Category',
              options: [...new Set(expenseList.map((e) => e.category).filter(Boolean))].sort().map((c) => ({ value: c, label: c })),
              getValue: (r) => r.category,
            },
            {
              key: 'status',
              label: 'Status',
              options: [{ value: 'PAID', label: 'PAID' }, { value: 'UNPAID', label: 'UNPAID' }, { value: 'PARTIAL', label: 'PARTIAL' }],
              getValue: (r) => String(r.paymentStatus || '').toUpperCase(),
            },
          ]}
          columns={[
            { key: 'expenseNumber', label: 'Exp No', render: (r) => <span className="font-bold text-[#0A6ED1]">{r.expenseNumber}</span> },
            { key: 'date', label: 'Date', render: (r) => fmtDateIst(r.date) },
            { key: 'title', label: 'Title', render: (r) => <span className="max-w-[200px] truncate block" title={r.title}>{r.title}</span> },
            { key: 'category', label: 'Category' },
            { key: 'supplierName', label: 'Supplier / Payee' },
            { key: 'taxableAmount', label: 'Excl. Tax', align: 'right', sortValue: (r) => toNum(r.taxableAmount), render: (r) => fmtInrExact(r.taxableAmount) },
            { key: 'gstAmount', label: 'GST', align: 'right', sortValue: (r) => toNum(r.gstAmount), render: (r) => fmtInrExact(r.gstAmount) },
            { key: 'totalAmount', label: 'Total', align: 'right', sortValue: (r) => toNum(r.totalAmount), render: (r) => <span className="font-bold">{fmtInrExact(r.totalAmount)}</span> },
            { key: 'paymentStatus', label: 'Status', render: (r) => <StatusPill status={r.paymentStatus} /> },
          ]}
        />
      </FinanceChartCard>
    </div>
  );
}

/* ─────────────────────────── 6. DOCUMENTS LEDGER TAB ─────────────────────────── */
export function DocumentsLedgerTab({ docsData, dims, loading, onNavigate }) {
  const rawDocs = useMemo(() => docsData?.data || [], [docsData]);
  const filteredDocs = useMemo(() => {
    return rawDocs.filter((d) => {
      if (dims?.direction?.length && !dims.direction.includes(String(d.direction || '').toUpperCase())) return false;
      if (dims?.docType?.length && !dims.docType.includes(String(d.doc_type || '').toUpperCase())) return false;
      if (dims?.paymentStatus?.length) {
        const hit = dims.paymentStatus.some((st) => (st === 'OVERDUE' ? d.is_overdue : String(d.payment_status || '').toUpperCase() === st));
        if (!hit) return false;
      }
      return true;
    });
  }, [rawDocs, dims]);

  const docSummary = docsData?.summary || {};

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
        <MiniStat label="Total Documents" value={String(docSummary.totalCount ?? filteredDocs.length)} sub={`${docSummary.overdueCount || 0} overdue`} loading={loading} />
        <MiniStat label="Total Billed" value={fmtInrExact(docSummary.totalBilled || 0)} sub={`Subtotal: ${fmtInrExact(docSummary.totalSubtotal || 0)}`} tone="blue" loading={loading} />
        <MiniStat label="Total Paid" value={fmtInrExact(docSummary.totalPaid || 0)} sub={`Tax: ${fmtInrExact(docSummary.totalTax || 0)}`} tone="emerald" loading={loading} />
        <MiniStat label="Open Balance" value={fmtInrExact(docSummary.totalBalance || 0)} sub={`Advance: ${fmtInrExact(docSummary.totalAdvance || 0)}`} tone="rose" loading={loading} />
      </div>

      <FinanceChartCard title={`Unified Finance Documents (${filteredDocs.length})`} subtitle="Click any row to open the exact PO / Asset PO / Expense / Sales Order">
        <FinanceDataTable
          rows={filteredDocs}
          loading={loading}
          csvFileName="finance-documents-ledger"
          initialSortKey="doc_date"
          initialSortDir="desc"
          stickyFirstCol
          onRowClick={(r) => openFinanceDocRoute(onNavigate, r)}
          filters={[
            {
              key: 'doc_type',
              label: 'Type',
              options: [...new Set(rawDocs.map((d) => d.doc_type).filter(Boolean))].map((t) => ({ value: t, label: DOC_TYPE_LABELS[t] || t })),
              getValue: (r) => r.doc_type,
            },
            {
              key: 'direction',
              label: 'Direction',
              options: [{ value: 'PAYABLE', label: 'PAYABLE' }, { value: 'RECEIVABLE', label: 'RECEIVABLE' }],
              getValue: (r) => r.direction,
            },
            {
              key: 'payment_status',
              label: 'Status',
              options: [{ value: 'PAID', label: 'PAID' }, { value: 'PARTIAL', label: 'PARTIAL' }, { value: 'UNPAID', label: 'UNPAID' }, { value: 'OVERDUE', label: 'OVERDUE' }],
              getValue: (r) => (r.is_overdue ? 'OVERDUE' : r.payment_status),
            },
          ]}
          columns={[
            { key: 'doc_no', label: 'Doc No', render: (r) => <span className="font-bold text-[#0A6ED1]">{r.doc_no}</span> },
            { key: 'doc_type', label: 'Type', render: (r) => DOC_TYPE_LABELS[r.doc_type] || r.doc_type },
            { key: 'direction', label: 'Dir', render: (r) => <span className={r.direction === 'PAYABLE' ? 'text-rose-600 font-semibold' : 'text-emerald-600 font-semibold'}>{r.direction}</span> },
            { key: 'doc_date', label: 'Doc Date', render: (r) => fmtDateIst(r.doc_date) },
            { key: 'due_date', label: 'Due Date', render: (r) => fmtDateIst(r.due_date) },
            { key: 'party_name', label: 'Party', render: (r) => <span className="max-w-[200px] truncate block" title={r.party_name}>{r.party_name}</span> },
            { key: 'grand_total', label: 'Grand Total', align: 'right', sortValue: (r) => toNum(r.grand_total), render: (r) => fmtInrExact(r.grand_total) },
            { key: 'paid_amount', label: 'Paid', align: 'right', sortValue: (r) => toNum(r.paid_amount), render: (r) => fmtInrExact(r.paid_amount) },
            { key: 'balance', label: 'Balance', align: 'right', sortValue: (r) => toNum(r.balance), render: (r) => <span className={`font-bold ${toNum(r.balance) > 0 ? 'text-rose-600' : toNum(r.balance) < 0 ? 'text-emerald-600' : ''}`}>{fmtInrExact(r.balance)}</span> },
            { key: 'payment_status', label: 'Status', render: (r) => <StatusPill status={r.is_overdue ? 'OVERDUE' : r.payment_status} /> },
          ]}
        />
      </FinanceChartCard>
    </div>
  );
}

/* ─────────────────────────── 7. PAYMENTS & ADVICES TAB ─────────────────────────── */
export function PaymentsAdvicesTab({ paymentsData, advicesData, quotationsData, loading, isDark, onNavigate }) {
  const payments = useMemo(() => paymentsData?.data || [], [paymentsData]);
  const advices = advicesData?.rows || advicesData?.data || [];
  const quotations = quotationsData?.data || [];

  const modeBreakdown = useMemo(() => {
    const map = {};
    for (const p of payments) {
      if (p.is_reversed) continue;
      const mode = String(p.mode || 'OTHER').toUpperCase();
      map[mode] = (map[mode] || 0) + toNum(p.amount);
    }
    return Object.entries(map)
      .map(([name, value]) => ({ name, value: Math.round(value * 100) / 100 }))
      .sort((a, b) => b.value - a.value);
  }, [payments]);

  const dirBreakdown = useMemo(() => {
    let inAmt = 0;
    let outAmt = 0;
    let inCnt = 0;
    let outCnt = 0;
    for (const p of payments) {
      if (p.is_reversed) continue;
      if (p.direction === 'IN') { inAmt += toNum(p.amount); inCnt += 1; }
      else { outAmt += toNum(p.amount); outCnt += 1; }
    }
    return { inAmt, outAmt, inCnt, outCnt };
  }, [payments]);

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
        <MiniStat label={`Payments OUT (${dirBreakdown.outCnt})`} value={fmtInrExact(dirBreakdown.outAmt)} sub="Non-reversed payouts" tone="rose" loading={loading} />
        <MiniStat label={`Collections IN (${dirBreakdown.inCnt})`} value={fmtInrExact(dirBreakdown.inAmt)} sub="Non-reversed receipts" tone="emerald" loading={loading} />
        <MiniStat label="Payment Advices" value={String(advices.length)} sub="Remittance advices issued" tone="blue" loading={loading} />
        <MiniStat label="Quotations Pipeline" value={String(quotations.length)} sub="Excluded from balance sheet" loading={loading} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <FinanceChartCard
          title="Payments by Mode"
          subtitle="Non-reversed payment ledger breakdown"
          data={modeBreakdown}
          xKey="name"
          defaultType="pie"
          pieKey="value"
          series={[{ key: 'value', label: 'Amount', color: FINANCE_CHART_COLORS.indigo }]}
          csvFileName="payments-by-mode"
          loading={loading}
          isDark={isDark}
        />

        <FinanceChartCard title={`Payment Advices (${advices.length})`} subtitle="Recent customer / supplier remittance advices">
          <FinanceDataTable
            rows={advices}
            loading={loading}
            csvFileName="payment-advices"
            emptyMessage="No payment advices found"
            onRowClick={() => onNavigate?.('/finance/payment-advices')}
            columns={[
              { key: 'advice_no', label: 'Advice No', render: (r) => <span className="font-bold text-[#0A6ED1]">{r.advice_no || r.adviceNo || '—'}</span> },
              { key: 'party_name', label: 'Party', render: (r) => r.party_name || r.partyName || '—' },
              { key: 'advice_date', label: 'Date', render: (r) => fmtDateIst(r.advice_date || r.adviceDate || r.created_at) },
              { key: 'total_amount', label: 'Amount', align: 'right', sortValue: (r) => toNum(r.total_amount ?? r.totalAmount), render: (r) => <span className="font-bold">{fmtInrExact(r.total_amount ?? r.totalAmount ?? 0)}</span> },
              { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
            ]}
          />
        </FinanceChartCard>
      </div>

      <FinanceChartCard title={`Payments Ledger (${payments.length})`} subtitle="All recorded payment & receipt transactions">
        <FinanceDataTable
          rows={payments}
          loading={loading}
          csvFileName="finance-payments-ledger"
          initialSortKey="pay_date"
          initialSortDir="desc"
          filters={[
            { key: 'direction', label: 'Direction', options: [{ value: 'OUT', label: 'OUT (Paid)' }, { value: 'IN', label: 'IN (Received)' }], getValue: (r) => r.direction },
            { key: 'mode', label: 'Mode', options: [...new Set(payments.map((p) => p.mode).filter(Boolean))].map((m) => ({ value: m, label: m })), getValue: (r) => r.mode },
          ]}
          columns={[
            { key: 'payment_no', label: 'Payment No', render: (r) => <span className="font-bold text-[#0A6ED1] inline-flex items-center gap-1"><CreditCard className="w-3 h-3" />{r.payment_no}</span> },
            { key: 'pay_date', label: 'Date', render: (r) => fmtDateIst(r.pay_date) },
            { key: 'direction', label: 'Dir', render: (r) => <span className={r.direction === 'IN' ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold'}>{r.direction}</span> },
            { key: 'party_name', label: 'Party', render: (r) => <span className="inline-flex items-center gap-1"><Building2 className="w-3 h-3 text-slate-400" />{r.party_name || 'Internal'}</span> },
            { key: 'account_name', label: 'Account', render: (r) => r.account_name || '—' },
            { key: 'mode', label: 'Mode', render: (r) => r.mode || '—' },
            { key: 'reference_no', label: 'Ref No', render: (r) => r.reference_no || '—' },
            { key: 'amount', label: 'Amount', align: 'right', sortValue: (r) => toNum(r.amount), render: (r) => <span className="font-bold">{fmtInrExact(r.amount)}</span> },
            { key: 'is_reversed', label: 'State', render: (r) => r.is_reversed ? <StatusPill status="REVERSED" /> : <StatusPill status="PAID" /> },
          ]}
        />
      </FinanceChartCard>

      {quotations.length > 0 && (
        <FinanceChartCard title={`Quotation Pipeline (${quotations.length})`} badge="Excluded from Balance Sheet" subtitle="Non-binding quotes from v_quotation_pipeline">
          <FinanceDataTable
            rows={quotations}
            csvFileName="finance-quotations-pipeline"
            columns={[
              { key: 'doc_no', label: 'Quote No', render: (r) => <span className="font-bold text-[#0A6ED1] inline-flex items-center gap-1"><Receipt className="w-3 h-3" />{r.doc_no || r.reference_no || '—'}</span> },
              { key: 'party_name', label: 'Customer', render: (r) => r.party_name || r.customer_name || '—' },
              { key: 'doc_date', label: 'Date', render: (r) => fmtDateIst(r.doc_date || r.created_at) },
              { key: 'grand_total', label: 'Value (Incl. GST)', align: 'right', sortValue: (r) => toNum(r.grand_total), render: (r) => fmtInrExact(r.grand_total) },
              { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status || r.document_status} /> },
            ]}
          />
        </FinanceChartCard>
      )}
    </div>
  );
}

/* ─────────────────────────── ROLE FALLBACK NOTICE ─────────────────────────── */
export function FinanceAccessBanner({ message }) {
  return (
    <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs">
      <AlertTriangle className="w-4 h-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}
