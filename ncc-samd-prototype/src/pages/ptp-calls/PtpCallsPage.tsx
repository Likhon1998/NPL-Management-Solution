import { BarChart3, CalendarClock, FileText, History, LayoutDashboard, ListChecks, MessageSquare, MessageSquareText, PlusCircle } from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useCollection } from '../../hooks/useData';
import { isOpenPtp } from '../../services/rmEngine';
import { isPdfFile } from '../../utils/files';
import { PtpDashboardTab } from './PtpDashboardTab';
import { PtpListTab } from './PtpListTab';
import { NewPtpTab } from './NewPtpTab';
import { CallScheduleTab } from './CallScheduleTab';
import { CallHistoryTab } from './CallHistoryTab';
import { SmsHistoryTab } from './SmsHistoryTab';
import { PtpAnalyticsTab } from './PtpAnalyticsTab';
import { CommLogTab } from './CommLogTab';
import { VisitReportsTab } from './VisitReportsTab';

export function PtpCallsPage() {
  const ptps = useCollection('ptps');
  const schedules = useCollection('call_schedules');
  const calls = useCollection('calls');
  const smsLogs = useCollection('unified_comm_logs').filter((l) => l.channel === 'SMS');
  const comms = useCollection('comm_logs');
  const attachments = useCollection('attachments');
  const visitReports = attachments.filter((a) => a.ownerType === 'ptp' && isPdfFile({ fileName: a.fileName, mimeType: a.mimeType })).length;
  return (
    <ModulePage moduleKey="ptp-calls">
      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'PTP Dashboard', icon: LayoutDashboard },
          { key: 'list', label: 'PTP List', icon: ListChecks, count: ptps.filter(isOpenPtp).length },
          { key: 'new', label: 'Record New PTP', icon: PlusCircle },
          { key: 'schedule', label: 'Call Schedule', icon: CalendarClock, count: schedules.filter((s) => s.status === 'Scheduled').length },
          { key: 'history', label: 'Call History', icon: History, count: calls.length },
          { key: 'sms-history', label: 'SMS History', icon: MessageSquareText, count: smsLogs.length || undefined },
          { key: 'visit-reports', label: 'Visit Reports', icon: FileText, count: visitReports || undefined },
          { key: 'analytics', label: 'PTP Analytics', icon: BarChart3 },
          { key: 'comms', label: 'Communication Log', icon: MessageSquare, count: comms.length },
        ]}
        panels={{
          dashboard: <PtpDashboardTab />,
          list: <PtpListTab />,
          new: <NewPtpTab />,
          schedule: <CallScheduleTab />,
          history: <CallHistoryTab />,
          'sms-history': <SmsHistoryTab />,
          'visit-reports': <VisitReportsTab />,
          analytics: <PtpAnalyticsTab />,
          comms: <CommLogTab />,
        }}
      />
    </ModulePage>
  );
}