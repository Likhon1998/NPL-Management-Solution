import { Bookmark, Building, FileSpreadsheet, Landmark, MapPin, ScrollText } from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useCollection } from '../../hooks/useData';
import { BankTemplatesTab } from './BankTemplatesTab';
import { ReportCenter } from './ReportCenter';
import { SavedReportsTab } from './SavedReportsTab';
import { ScopeDashboard } from './ScopeDashboard';

export function AnalyticsPage() {
  const saved = useCollection('saved_reports');
  const bankTemplates = useCollection('bank_report_templates');
  const activeBank = bankTemplates.filter((t) => t.status === 'Active').length;
  return (
    <ModulePage moduleKey="analytics">
      <TabbedPanels
        tabs={[
          { key: 'head', label: 'Head Office', icon: Landmark },
          { key: 'region', label: 'Regional Office', icon: MapPin },
          { key: 'branch', label: 'Branch', icon: Building },
          { key: 'reports', label: 'Report Center', icon: FileSpreadsheet },
          { key: 'bank-templates', label: 'Bank Templates', icon: ScrollText, count: activeBank },
          { key: 'saved', label: 'Saved Reports', icon: Bookmark, count: saved.length },
        ]}
        panels={{
          head: <ScopeDashboard scope="head" />,
          region: <ScopeDashboard scope="region" />,
          branch: <ScopeDashboard scope="branch" />,
          reports: <ReportCenter />,
          'bank-templates': <BankTemplatesTab />,
          saved: <SavedReportsTab />,
        }}
      />
    </ModulePage>
  );
}
