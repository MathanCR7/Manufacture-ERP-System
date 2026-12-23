import React, { lazy, Suspense } from 'react';
import { Route, Routes, Navigate } from 'react-router-dom';
import { RotateCw } from 'lucide-react';

const HrmMySpacePage = lazy(() => import('./pages/HrmMySpacePage'));
const HrmOnboardingPage = lazy(() => import('./pages/HrmOnboardingPage'));
const HrmLeaveTrackerPage = lazy(() => import('./pages/HrmLeaveTrackerPage'));
const HrmAttendancePage = lazy(() => import('./pages/HrmAttendancePage'));
const HrmTimeLogsPage = lazy(() => import('./pages/HrmTimeLogsPage'));
const HrmEngagementPage = lazy(() => import('./pages/HrmEngagementPage'));
const HrmOperationsPage = lazy(() => import('./pages/HrmOperationsPage'));
const HrmReportsPage = lazy(() => import('./pages/HrmReportsPage'));

/**
 * Self-contained HR Management (HRM) module matching the ERP CRM reference layout:
 * Clean white/slate surfaces, subtle tonal KPI cards, searchable dropdowns, responsive across all devices.
 */
export default function HRMModule() {
  return (
    <div className="min-h-full w-full bg-slate-50 dark:bg-slate-950 px-2 sm:px-3 lg:px-4 py-2.5 sm:py-3">
      <div className="mx-auto w-full max-w-full">
        <Suspense
          fallback={
            <div className="flex h-72 items-center justify-center">
              <div className="text-center space-y-2.5">
                <RotateCw className="mx-auto h-7 w-7 animate-spin text-blue-600" />
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Loading HRM workspace...</p>
              </div>
            </div>
          }
        >
          <Routes>
            <Route index element={<Navigate to="my-space" replace />} />
            <Route path="my-space" element={<HrmMySpacePage />} />
            <Route path="onboarding" element={<HrmOnboardingPage />} />
            <Route path="leave-tracker" element={<HrmLeaveTrackerPage />} />
            <Route path="attendance" element={<HrmAttendancePage />} />
            <Route path="check-in" element={<HrmAttendancePage />} />
            <Route path="time-logs" element={<HrmTimeLogsPage />} />
            <Route path="engagement" element={<HrmEngagementPage />} />
            <Route path="operations" element={<HrmOperationsPage />} />
            <Route path="reports" element={<HrmReportsPage />} />
            <Route path="*" element={<Navigate to="my-space" replace />} />
          </Routes>
        </Suspense>
      </div>
    </div>
  );
}
