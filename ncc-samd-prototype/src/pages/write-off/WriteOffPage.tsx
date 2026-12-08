import { useSearchParams } from 'react-router-dom';
import { Banknote, Calculator, ClipboardCheck, LayoutDashboard, PhoneCall, Receipt, Upload, Users } from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useCollection } from '../../hooks/useData';
import { WriteOffDashboardTab } from './WriteOffDashboardTab';
import { WriteOffCustomersTab } from './WriteOffCustomersTab';
import { WriteOffProposalsTab } from './WriteOffProposalsTab';
import { WriteOffPaymentsTab } from './WriteOffPaymentsTab';
import { WriteOffExpensesTab } from './WriteOffExpensesTab';
import { WriteOffFollowUpsTab } from './WriteOffFollowUpsTab';
import { WriteOffCalculatorTab } from './WriteOffCalculatorTab';
import { WriteOffBulkUploadTab } from './WriteOffBulkUploadTab';

export function WriteOffPage() {
  const writeOffs = useCollection('write_offs');
  const expenses = useCollection('write_off_expenses');
  const followUps = useCollection('write_off_followups');
  const [params, setParams] = useSearchParams();

  const rawTab = params.get('tab');
  const fallback = rawTab === 'register' ? 'customers' : rawTab === 'overview' ? 'dashboard' : 'dashboard';
  const openTab = (tab: string) => setParams({ tab });

  const writtenCount = writeOffs.filter((w) => w.status === 'Written Off').length;
  const pipelineCount = writeOffs.filter((w) => w.status !== 'Written Off').length;

  return (
    <ModulePage moduleKey="write-off">
      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'Write-Off Dashboard', icon: LayoutDashboard },
          { key: 'customers', label: 'Write-Off Customer List', icon: Users, count: writtenCount },
          { key: 'payments', label: 'Write-Off Payment Entry', icon: Banknote },
          { key: 'expenses', label: 'Expense Tracking', icon: Receipt, count: expenses.length },
          { key: 'followups', label: 'Follow-Up Tracking', icon: PhoneCall, count: followUps.length },
          { key: 'calculator', label: 'Write-Off Calculator', icon: Calculator },
          { key: 'bulk', label: 'Bulk Upload', icon: Upload },
          { key: 'proposals', label: 'Proposals & Approvals', icon: ClipboardCheck, count: pipelineCount },
        ]}
        fallback={fallback}
        panels={{
          dashboard: <WriteOffDashboardTab onOpenTab={openTab} />,
          customers: <WriteOffCustomersTab onOpenTab={openTab} />,
          payments: <WriteOffPaymentsTab />,
          expenses: <WriteOffExpensesTab />,
          followups: <WriteOffFollowUpsTab />,
          calculator: <WriteOffCalculatorTab />,
          bulk: <WriteOffBulkUploadTab />,
          proposals: <WriteOffProposalsTab />,
        }}
      />
    </ModulePage>
  );
}
