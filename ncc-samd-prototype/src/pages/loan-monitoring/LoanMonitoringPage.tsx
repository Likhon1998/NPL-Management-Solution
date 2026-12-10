import { Archive, BarChart3, BellRing, FilePenLine, FileUp, History, Layers, LineChart, Table2, Users } from 'lucide-react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useCollection } from '../../hooks/useData';
import { useDataScope, useVisibleLoans } from '../../hooks/useDataScope';
import { filterByLoanId } from '../../services/dataScope';
import { PortfolioDashboardTab } from './PortfolioDashboardTab';
import { LoanAccountsTab } from './LoanAccountsTab';
import { BorrowerSearchTab } from './BorrowerSearchTab';
import { DpdTrackingTab } from './DpdTrackingTab';
import { EarlyWarningsTab } from './EarlyWarningsTab';
import { CbsImportTab } from './CbsImportTab';
import { CbsOverrideTab } from './CbsOverrideTab';
import { BusinessSegmentUpdateTab } from './BusinessSegmentUpdateTab';
import { UploadHistoryTab } from './UploadHistoryTab';
import { ClosedAccountsTab } from './ClosedAccountsTab';

/** Tabs renamed in the Loan Monitoring rebuild – old deep links keep working. */
const LEGACY_TABS: Record<string, string> = { overview: 'dashboard', portfolio: 'accounts', loans: 'accounts', customers: 'borrowers' };

export function LoanMonitoringPage() {
  const [params] = useSearchParams();
  const scope = useDataScope();
  const loans = useVisibleLoans();
  const warningsRaw = useCollection('early_warnings');
  const warnings = filterByLoanId(warningsRaw, scope);
  const imports = useCollection('cbs_imports');
  const tab = params.get('tab') ?? '';
  const open = params.get('open');

  if (tab === 'portfolio' && open?.startsWith('LN-')) return <Navigate to={`/loan-monitoring/loans/${open}`} replace />;
  if (LEGACY_TABS[tab]) {
    const next = new URLSearchParams(params);
    next.set('tab', LEGACY_TABS[tab]);
    return <Navigate to={`/loan-monitoring?${next.toString()}`} replace />;
  }

  const activeAlerts = warnings.filter((w) => w.status !== 'Resolved').length;
  return (
    <ModulePage moduleKey="loan-monitoring">
      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'Portfolio Dashboard', icon: BarChart3 },
          { key: 'accounts', label: 'Loan Accounts', icon: Table2, count: loans.length },
          { key: 'closed', label: 'Closed Accounts', icon: Archive, count: loans.filter((l) => l.status === 'Closed').length },
          { key: 'borrowers', label: 'Borrower Search', icon: Users },
          { key: 'dpd', label: 'DPD Tracking', icon: LineChart },
          { key: 'alerts', label: 'Early Warnings', icon: BellRing, count: activeAlerts },
          { key: 'import', label: 'CBS Import', icon: FileUp },
          { key: 'override', label: 'CBS Override', icon: FilePenLine },
          { key: 'segment', label: 'Business Segment', icon: Layers },
          { key: 'history', label: 'Upload History', icon: History, count: imports.length },
        ]}
        panels={{
          dashboard: <PortfolioDashboardTab />,
          accounts: <LoanAccountsTab />,
          closed: <ClosedAccountsTab />,
          borrowers: <BorrowerSearchTab />,
          dpd: <DpdTrackingTab />,
          alerts: <EarlyWarningsTab />,
          import: <CbsImportTab />,
          override: <CbsOverrideTab />,
          segment: <BusinessSegmentUpdateTab />,
          history: <UploadHistoryTab />,
        }}
      />
    </ModulePage>
  );
}
