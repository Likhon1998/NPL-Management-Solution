import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { RotateCcw } from 'lucide-react';
import { AppLayout } from './components/layout/AppLayout';
import { ErrorState, LoadingState } from './components/common/States';
import { useAuth } from './hooks/useAuth';
import { MODULES } from './data/modules';

const lazyPage = <T extends Record<string, React.ComponentType>>(loader: () => Promise<T>, name: keyof T) =>
  lazy(async () => ({ default: (await loader())[name] as React.ComponentType }));

const LoginPage = lazyPage(() => import('./pages/authentication/LoginPage'), 'LoginPage');
const DashboardPage = lazyPage(() => import('./pages/dashboard/DashboardPage'), 'DashboardPage');
const LoanDetailsPage = lazyPage(() => import('./pages/loan-monitoring/LoanDetailsPage'), 'LoanDetailsPage');
const CaseDetailsPage = lazyPage(() => import('./pages/legal/CaseDetailsPage'), 'CaseDetailsPage');
const BorrowerPage = lazyPage(() => import('./pages/documentation/BorrowerPage'), 'BorrowerPage');
const WriteOffProfilePage = lazyPage(() => import('./pages/write-off/WriteOffProfilePage'), 'WriteOffProfilePage');
const SecurityProfilePage = lazyPage(() => import('./pages/collateral/SecurityProfilePage'), 'SecurityProfilePage');

/** Route table – every one of the 20 BRD modules has a fully implemented page. */
const MODULE_PAGES: Record<string, React.LazyExoticComponent<React.ComponentType>> = {
  authentication: lazyPage(() => import('./pages/authentication/AuthenticationPage'), 'AuthenticationPage'),
  'loan-monitoring': lazyPage(() => import('./pages/loan-monitoring/LoanMonitoringPage'), 'LoanMonitoringPage'),
  'rm-performance': lazyPage(() => import('./pages/rm-performance/RmPerformancePage'), 'RmPerformancePage'),
  'rm-parking': lazyPage(() => import('./pages/rm-parking/RmParkingPage'), 'RmParkingPage'),
  'ptp-calls': lazyPage(() => import('./pages/ptp-calls/PtpCallsPage'), 'PtpCallsPage'),
  legal: lazyPage(() => import('./pages/legal/LegalPage'), 'LegalPage'),
  analytics: lazyPage(() => import('./pages/analytics/AnalyticsPage'), 'AnalyticsPage'),
  documentation: lazyPage(() => import('./pages/documentation/DocumentationPage'), 'DocumentationPage'),
  'ai-notifications': lazyPage(() => import('./pages/ai-notifications/AiNotificationsPage'), 'AiNotificationsPage'),
  'write-off': lazyPage(() => import('./pages/write-off/WriteOffPage'), 'WriteOffPage'),
  collateral: lazyPage(() => import('./pages/collateral/CollateralPage'), 'CollateralPage'),
  restructuring: lazyPage(() => import('./pages/restructuring/RestructuringPage'), 'RestructuringPage'),
  'global-parameters': lazyPage(() => import('./pages/global-parameters/GlobalParametersPage'), 'GlobalParametersPage'),
  administration: lazyPage(() => import('./pages/administration/AdministrationPage'), 'AdministrationPage'),
  'communication-config': lazyPage(() => import('./pages/communication-config/CommunicationConfigPage'), 'CommunicationConfigPage'),
  'reminder-history': lazyPage(() => import('./pages/reminder-history/ReminderHistoryPage'), 'ReminderHistoryPage'),
  'reminder-letters': lazyPage(() => import('./pages/reminder-letters/ReminderLettersPage'), 'ReminderLettersPage'),
  scheduler: lazyPage(() => import('./pages/scheduler/SchedulerPage'), 'SchedulerPage'),
  'audit-log': lazyPage(() => import('./pages/audit-log/AuditLogPage'), 'AuditLogPage'),
  'gps-tracking': lazyPage(() => import('./pages/gps-tracking/GpsTrackingPage'), 'GpsTrackingPage'),
  compliance: lazyPage(() => import('./pages/compliance/CompliancePage'), 'CompliancePage'),
  settlement: lazyPage(() => import('./pages/settlement/SettlementPage'), 'SettlementPage'),
};

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught application error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="p-6">
          <ErrorState
            title="Unable to render this view"
            message={this.state.error.message || 'An unexpected runtime error occurred. Your sample data in LocalStorage remains intact.'}
            action={
              <>
                <button className="btn btn-primary btn-sm" onClick={() => { this.setState({ error: null }); window.location.assign('#/'); }}>
                  Return to dashboard
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>
                  <RotateCcw size={14} /> Reload application
                </button>
              </>
            }
          />
        </div>
      );
    }
    return this.props.children;
  }
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function NotFound() {
  return (
    <div className="card mx-auto mt-10 max-w-lg p-10 text-center">
      <div className="text-5xl font-bold text-navy-800">404</div>
      <p className="mt-2 text-sm text-slate-500">This page does not exist in the prototype.</p>
      <Link to="/" className="btn btn-primary mt-5">
        Back to dashboard
      </Link>
    </div>
  );
}

export default function App() {
  const { isAuthenticated } = useAuth();
  return (
    <AppErrorBoundary>
      <Suspense fallback={<LoadingState label="Loading module…" />}>
        <Routes>
          <Route path="/login" element={isAuthenticated ? <Navigate to="/" replace /> : <LoginPage />} />
          <Route
            element={
              <RequireAuth>
                <AppLayout />
              </RequireAuth>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="loan-monitoring/loans/:loanId" element={<LoanDetailsPage />} />
            <Route path="legal/cases/:caseId" element={<CaseDetailsPage />} />
            <Route path="documentation/borrowers/:customerId" element={<BorrowerPage />} />
            <Route path="write-off/customers/:writeOffId" element={<WriteOffProfilePage />} />
            <Route path="collateral/securities/:collateralId" element={<SecurityProfilePage />} />
            {MODULES.map((m) => {
              const Page = MODULE_PAGES[m.key];
              return <Route key={m.key} path={m.path.slice(1)} element={<Page />} />;
            })}
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
    </AppErrorBoundary>
  );
}
