import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import FilterBar from '../executive/FilterBar';
import KpiCardsGrid from '../executive/KpiCardsGrid';
import AlertsPanel from '../executive/AlertsPanel';
import DrilldownDrawer from '../executive/DrilldownDrawer';
import { EXECUTIVE_TABS } from '../executive/formatters';
import { useExecutiveDashboard } from '../executive/useExecutiveDashboard';
import OverviewTab from '../executive/tabs/OverviewTab';
import SalesTab from '../executive/tabs/SalesTab';
import PurchaseGrnTab from '../executive/tabs/PurchaseGrnTab';
import InventoryTab from '../executive/tabs/InventoryTab';
import ProductionTab from '../executive/tabs/ProductionTab';
import QualityDispatchTab from '../executive/tabs/QualityDispatchTab';
import ExpensesTab from '../executive/tabs/ExpensesTab';
import FinanceTab from '../executive/tabs/FinanceTab';
import HrTab from '../executive/tabs/HrTab';

export default function ExecutiveDashboardPage() {
  const exec = useExecutiveDashboard();
  const [drawer, setDrawer] = useState({ open: false, title: '', columns: [], rows: [], pagination: null });

  const openDrilldown = (cfg) => setDrawer({ open: true, ...cfg });
  const closeDrilldown = () => setDrawer((d) => ({ ...d, open: false }));

  const renderActiveTab = () => {
    const tab = exec.activeTab;
    const data = exec.tabData[tab];
    const loading = exec.loadingTab && !data;

    switch (tab) {
      case 'sales':
        return <SalesTab data={data} loading={loading} onOpenDrilldown={openDrilldown} />;
      case 'purchase':
        return <PurchaseGrnTab data={data} loading={loading} onOpenDrilldown={openDrilldown} />;
      case 'inventory':
        return <InventoryTab data={data} loading={loading} onOpenDrilldown={openDrilldown} />;
      case 'production':
        return <ProductionTab data={data} loading={loading} onOpenDrilldown={openDrilldown} />;
      case 'quality':
        return <QualityDispatchTab data={data} loading={loading} />;
      case 'expenses':
        return <ExpensesTab data={data} loading={loading} onOpenDrilldown={openDrilldown} />;
      case 'finance':
        return <FinanceTab data={data} loading={loading} />;
      case 'hr':
        return <HrTab data={data} loading={loading} />;
      case 'overview':
      default:
        return <OverviewTab summary={exec.summary} loading={exec.loadingSummary} onSelectTab={exec.setActiveTab} />;
    }
  };

  return (
    <div className="space-y-4 bg-slate-50 dark:bg-slate-950 -m-3 sm:-m-5 lg:-m-6 p-3 sm:p-5 lg:p-6 min-h-screen">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
            Executive Dashboard
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {exec.summary?.range?.label || 'FY 2026-27'} · Asia/Kolkata (April–March FY) · Live PostgreSQL data (no hardcoded targets or OEE)
          </p>
        </div>
        {exec.summary?.queryMs !== undefined && (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500">
            Loaded in {(exec.summary.queryMs / 1000).toFixed(2)}s
          </span>
        )}
      </div>

      {/* 1. Sticky Global Filter Bar */}
      <FilterBar
        filters={exec.filters}
        range={exec.summary?.range}
        filterOptions={exec.filterOptions}
        loading={exec.loadingSummary || exec.loadingTab}
        exporting={exec.exporting}
        lastUpdated={exec.lastUpdated}
        onParamChange={exec.setParam}
        onCustomRange={exec.setCustomRange}
        onToggleDim={exec.toggleDimValue}
        onRemoveChip={exec.removeChip}
        onReset={exec.resetAll}
        onRefresh={exec.refreshAll}
        onExport={exec.exportFile}
      />

      {exec.error && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{exec.error.message}</span>
        </div>
      )}

      {/* 2. Ten KPI Cards */}
      <KpiCardsGrid summary={exec.summary} loading={exec.loadingSummary} onSelectTab={exec.setActiveTab} />

      {/* 3. Alerts Panel */}
      <AlertsPanel
        alerts={exec.summary?.topAlerts || []}
        counts={exec.summary?.alertsSummary || {}}
        onSelectTab={exec.setActiveTab}
      />

      {/* 4. Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-slate-200 dark:border-slate-800">
        {EXECUTIVE_TABS.map((t) => {
          const active = exec.activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => exec.setActiveTab(t.key)}
              className={`px-3 py-2 text-xs font-bold whitespace-nowrap rounded-t-lg transition cursor-pointer border-b-2 ${
                active
                  ? 'border-[#0A6ED1] text-[#0A6ED1] bg-white dark:bg-slate-900'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      <div className="pb-6">{renderActiveTab()}</div>

      {/* Paginated Drilldown Drawer */}
      <DrilldownDrawer
        open={drawer.open}
        title={drawer.title}
        columns={drawer.columns}
        rows={drawer.rows}
        pagination={drawer.pagination}
        onClose={closeDrilldown}
      />
    </div>
  );
}
