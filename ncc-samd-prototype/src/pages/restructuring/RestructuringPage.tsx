import { useSearchParams } from 'react-router-dom';
import {
  ClipboardCheck,
  FilePlus2,
  FileText,
  Handshake,
  LayoutDashboard,
  ListChecks,
  PlusCircle,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useCollection } from '../../hooks/useData';
import { ApprovalQueueTab } from './ApprovalQueueTab';
import { GeneratedMemosTab } from './GeneratedMemosTab';
import { OtsProposalsTab } from './OtsProposalsTab';
import { ProposalDashboardTab } from './ProposalDashboardTab';
import { ProposalForm } from './ProposalForm';
import { ProposalListTable } from './ProposalListTable';
import { RescheduledLoanInputTab } from './RescheduledLoanInputTab';

export function RestructuringPage() {
  const proposals = useCollection('restructurings');
  const [params, setParams] = useSearchParams();

  const reschedulingCount = proposals.filter((p) => p.type === 'Rescheduling').length;
  const restructuringCount = proposals.filter((p) => p.type === 'Restructuring').length;
  const otsCount = proposals.filter((p) => p.type === 'OTS / Compromise').length;
  const approvalCount = proposals.filter((p) => p.status === 'Under Review').length;
  const manualInputs = useCollection('rescheduled_loan_inputs');

  const rawTab = params.get('tab');
  const memoId = params.get('memoId') ?? undefined;
  const fallback =
    rawTab === 'applications'
      ? 'rescheduling'
      : rawTab === 'calculator'
        ? 'create-rescheduling'
        : 'dashboard';

  const openTab = (tab: string) => setParams({ tab });
  const openMemo = (id: string) => setParams({ tab: 'memos', memoId: id });

  return (
    <ModulePage moduleKey="restructuring">
      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'Proposal Dashboard', icon: LayoutDashboard },
          { key: 'manual-input', label: 'Manual Input for Rescheduled Loans', icon: Upload, count: manualInputs.length },
          { key: 'rescheduling', label: 'Rescheduling Proposal List', icon: RefreshCw, count: reschedulingCount },
          { key: 'create-rescheduling', label: 'Create Rescheduling Proposal', icon: PlusCircle },
          { key: 'restructuring', label: 'Restructuring Proposal List', icon: ListChecks, count: restructuringCount },
          { key: 'create-restructuring', label: 'Create Restructuring Proposal', icon: FilePlus2 },
          { key: 'ots', label: 'OTS / Compromise Proposals', icon: Handshake, count: otsCount },
          { key: 'approvals', label: 'Approval Queue', icon: ClipboardCheck, count: approvalCount },
          { key: 'memos', label: 'Generated Memos', icon: FileText, count: proposals.length },
        ]}
        fallback={fallback}
        panels={{
          dashboard: <ProposalDashboardTab onOpenTab={openTab} onOpenMemo={openMemo} />,
          'manual-input': <RescheduledLoanInputTab />,
          rescheduling: (
            <ProposalListTable
              proposalType="Rescheduling"
              onCreateClick={() => openTab('create-rescheduling')}
              onOpenMemo={openMemo}
              createLabel="Create Rescheduling Proposal"
            />
          ),
          'create-rescheduling': (
            <ProposalForm
              defaultType="Rescheduling"
              lockType
              onSaved={() => openTab('rescheduling')}
            />
          ),
          restructuring: (
            <ProposalListTable
              proposalType="Restructuring"
              onCreateClick={() => openTab('create-restructuring')}
              onOpenMemo={openMemo}
              createLabel="Create Restructuring Proposal"
            />
          ),
          'create-restructuring': (
            <ProposalForm
              defaultType="Restructuring"
              lockType
              onSaved={() => openTab('restructuring')}
            />
          ),
          ots: <OtsProposalsTab onOpenMemo={openMemo} />,
          approvals: <ApprovalQueueTab onOpenMemo={openMemo} />,
          memos: <GeneratedMemosTab selectedId={memoId} />,
        }}
      />
    </ModulePage>
  );
}
