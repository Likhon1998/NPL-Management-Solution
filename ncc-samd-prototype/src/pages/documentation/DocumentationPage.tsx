import { BellRing, FolderOpen, History, Users } from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useExpiryAlerts } from '../../hooks/useModuleData';
import { useCollection } from '../../hooks/useData';
import { DirectoryTab } from './DirectoryTab';
import { ExpiryAlertsTab } from './ExpiryAlertsTab';
import { RepositoryTab } from './RepositoryTab';
import { TimelineTab } from './TimelineTab';

export function DocumentationPage() {
  const customers = useCollection('customers');
  const docs = useCollection('documents');
  const { alerts } = useExpiryAlerts();
  return (
    <ModulePage moduleKey="documentation">
      <TabbedPanels
        tabs={[
          { key: 'directory', label: 'Borrower Directory', icon: Users, count: customers.length },
          { key: 'repository', label: 'Document Repository', icon: FolderOpen, count: docs.length },
          { key: 'expiry', label: 'Expiry Alerts', icon: BellRing, count: alerts.length },
          { key: 'timeline', label: 'Recovery Activity Timeline', icon: History },
        ]}
        panels={{
          directory: <DirectoryTab />,
          repository: <RepositoryTab />,
          expiry: <ExpiryAlertsTab />,
          timeline: <TimelineTab />,
        }}
      />
    </ModulePage>
  );
}
