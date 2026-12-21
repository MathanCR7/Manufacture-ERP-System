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
    const data = exec.currentTabData;
    const loading = exec.loadingTab;

    switch (tab) {
      case 'sales':
        return <SalesTab key={`sales-${exec.queryKey}`} data={data} loading={loading} onOpenDrilldown={openDrilldown} />;
      case 'purchase':
        return <PurchaseGrnTab key={`purchase-${exec.queryKey}`} data={data} loading={loading} onOpenDrilldown={openDrilldown} />;
      case 'inventory':
        return <InventoryTab key={`inventory-${exec.queryKey}`} data={data} loading={loading} onOpenDrilldown={openDrilldown} />;
      case 'production':
        return <ProductionTab key={`production-${exec.queryKey}`} data={data} loading={loading} onOpenDrilldown={openDrilldown} />;
      case 'quality':
        return <QualityDispatchTab key={`quality-${exec.queryKey}`} data={data} loading={loading} />;
      case 'expenses':
        return <ExpensesTab key={`expenses-${exec.queryKey}`} data={data} loading={loading} onOpenDrilldown={openDrilldown} />;
      case 'finance':
        return <FinanceTab key={`finance-${exec.queryKey}`} data={data} loading={loading} />;
      case 'hr':
        return <HrTab key={`hr-${exec.queryKey}`} data={data} loading={loading} />;
      case 'overview':
      default:
        return <OverviewTab key={`overview-${exec.queryKey}`} summary={exec.summary} loading={exec.loadingSummary} onSelectTab={exec.setActiveTab} />;
    }
  };

  return (
    <div className="-m-4 sm:-m-6 lg:-m-8 flex flex-col bg-slate-50 dark:bg-slate-950 h-[calc(100vh-4rem)] supports-[height:100dvh]:h-[calc(100dvh-4rem)] overflow-hidden">
      {/* 1. Pinned Global Filter Bar (flex sibling — never overlaps KPI cards) */}
      <FilterBar
        filters={exec.filters}
        range={exec.summary?.range}
        filterOptions={exec.filterOptions}
        exporting={exec.exporting}
        lastUpdated={exec.lastUpdated}
        onPresetChange={exec.setPreset}
        onParamChange={exec.setParam}
        onCustomRange={exec.setCustomRange}
        onToggleDim={exec.toggleDimValue}
        onRemoveChip={exec.removeChip}
        onExport={exec.exportFile}
      />

      {/* Scrollable Executive Dashboard Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-clip px-2.5 sm:px-4 lg:px-5 pt-2.5 pb-6 space-y-2.5 lg:space-y-3">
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
        <div className="-mx-2.5 px-2.5 sm:mx-0 sm:px-0 flex items-center gap-1 overflow-x-auto overscroll-x-contain pb-1 border-b border-slate-200 dark:border-slate-800">
          {EXECUTIVE_TABS.map((t) => {
            const active = exec.activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => exec.setActiveTab(t.key)}
                className={`px-2.5 sm:px-3 py-2 text-[11.5px] sm:text-xs font-bold whitespace-nowrap rounded-t-lg transition cursor-pointer border-b-2 shrink-0 ${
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
        <div className="pb-4">{renderActiveTab()}</div>
      </div>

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
