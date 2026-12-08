import { CalendarDays, Coins, Gavel, Hammer, LayoutDashboard, Mail, Scale, Search, Stamp } from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useCollection } from '../../hooks/useData';
import { useLegalData, useLegalParams } from '../../hooks/useModuleData';
import { identifyLegalCandidates } from '../../services/legalEngine';
import { todayISO } from '../../utils/format';
import { AuctionsTab } from './AuctionsTab';
import { CaseListTab } from './CaseListTab';
import { CostingTab } from './CostingTab';
import { CourtDiaryTab } from './CourtDiaryTab';
import { IdentificationTab } from './IdentificationTab';
import { LegalDashboardTab } from './LegalDashboardTab';
import { NoticesTab } from './NoticesTab';
import { PanelLawyersTab } from './PanelLawyersTab';
import { Section335Tab, Section337Tab } from './Section33Tab';

export function LegalPage() {
  const d = useLegalData();
  const params = useLegalParams();
  const notices = useCollection('legal_notices');
  const toReview = identifyLegalCandidates(d, todayISO(), params).candidates.length;
  return (
    <ModulePage moduleKey="legal">
      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'Legal Dashboard', icon: LayoutDashboard },
          { key: 'identify', label: 'Account Identification', icon: Search, count: toReview },
          { key: 'cases', label: 'Case List', icon: Gavel, count: d.cases.length },
          { key: 'diary', label: 'Court Diary', icon: CalendarDays },
          { key: 'lawyers', label: 'Panel Lawyers', icon: Scale, count: d.lawyers.length },
          { key: 'auctions', label: 'Auction Tracking', icon: Hammer, count: d.auctions.length },
          { key: 'costs', label: 'Legal Costing', icon: Coins },
          { key: 's335', label: 'Certificate 33(5)', icon: Stamp },
          { key: 's337', label: 'Ownership 33(7)', icon: Stamp },
          { key: 'notices', label: 'Legal Notices', icon: Mail, count: notices.length },
        ]}
        panels={{
          dashboard: <LegalDashboardTab />,
          identify: <IdentificationTab />,
          cases: <CaseListTab />,
          diary: <CourtDiaryTab />,
          lawyers: <PanelLawyersTab />,
          auctions: <AuctionsTab />,
          costs: <CostingTab />,
          s335: <Section335Tab />,
          s337: <Section337Tab />,
          notices: <NoticesTab />,
        }}
      />
    </ModulePage>
  );
}
