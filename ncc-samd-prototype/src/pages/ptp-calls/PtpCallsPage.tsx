import { BarChart3, CalendarClock, History, LayoutDashboard, ListChecks, MessageSquare, PlusCircle } from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useCollection } from '../../hooks/useData';
import { isOpenPtp } from '../../services/rmEngine';
import { PtpDashboardTab } from './PtpDashboardTab';
import { PtpListTab } from './PtpListTab';
import { NewPtpTab } from './NewPtpTab';
import { CallScheduleTab } from './CallScheduleTab';
import { CallHistoryTab } from './CallHistoryTab';
import { PtpAnalyticsTab } from './PtpAnalyticsTab';
import { CommLogTab } from './CommLogTab';

export function PtpCallsPage() {
  const ptps = useCollection('ptps');
  const schedules = useCollection('call_schedules');
  const calls = useCollection('calls');
  const comms = useCollection('comm_logs');
  return (
    <ModulePage moduleKey="ptp-calls">
      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'PTP Dashboard', icon: LayoutDashboard },
          { key: 'list', label: 'PTP List', icon: ListChecks, count: ptps.filter(isOpenPtp).length },
          { key: 'new', label: 'Record New PTP', icon: PlusCircle },
          { key: 'schedule', label: 'Call Schedule', icon: CalendarClock, count: schedules.filter((s) => s.status === 'Scheduled').length },
          { key: 'history', label: 'Call History', icon: History, count: calls.length },
          { key: 'analytics', label: 'PTP Analytics', icon: BarChart3 },
          { key: 'comms', label: 'Communication Log', icon: MessageSquare, count: comms.length },
        ]}
        panels={{
          dashboard: <PtpDashboardTab />,
          list: <PtpListTab />,
          new: <NewPtpTab />,
          schedule: <CallScheduleTab />,
          history: <CallHistoryTab />,
          analytics: <PtpAnalyticsTab />,
          comms: <CommLogTab />,
        }}
      />
    </ModulePage>
  );
}