import { Award, Banknote, CalendarClock, ClipboardList, LayoutDashboard, Shuffle, Siren, Target, Upload, Users, Wallet } from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useCollection } from '../../hooks/useData';
import { isEscalationOpen, isOpenTask } from '../../services/rmEngine';
import { RmParkingPanel } from '../rm-parking/RmParkingPage';
import { RmDashboardTab } from './RmDashboardTab';
import { RmDirectoryTab } from './RmDirectoryTab';
import { AllocationTab } from './AllocationTab';
import { RmAssignmentBulkTab } from './RmAssignmentBulkTab';
import { TasksTab } from './TasksTab';
import { VisitsTab } from './VisitsTab';
import { IncentivesTab } from './IncentivesTab';
import { EscalationsTab } from './EscalationsTab';
import { RecoveriesTab } from './RecoveriesTab';
import { TargetsTab } from './TargetsTab';

export function RmPerformancePage() {
  const tasks = useCollection('rm_tasks');
  const escalations = useCollection('escalations');
  const visits = useCollection('visits');
  const parking = useCollection('parking_entries');
  const openTasks = tasks.filter(isOpenTask).length;
  const openEsc = escalations.filter(isEscalationOpen).length;
  const plannedVisits = visits.filter((v) => v.status === 'Planned').length;
  const openParking = parking.filter((p) => p.status === 'Draft' || p.status === 'Posted').length;
  return (
    <ModulePage moduleKey="rm-performance">
      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'Performance Dashboard', icon: LayoutDashboard },
          { key: 'directory', label: 'RM Directory', icon: Users },
          { key: 'allocation', label: 'Account Allocation', icon: Shuffle },
          { key: 'bulk-assign', label: 'Bulk RM Assign', icon: Upload },
          { key: 'tasks', label: 'Task Management', icon: ClipboardList, count: openTasks },
          { key: 'visits', label: 'Visit Schedule', icon: CalendarClock, count: plannedVisits },
          { key: 'incentives', label: 'Incentive Calculation', icon: Award },
          { key: 'escalations', label: 'Supervisor Escalations', icon: Siren, count: openEsc },
          { key: 'recoveries', label: 'Recovery Collections', icon: Banknote },
          { key: 'parking', label: 'RM Parking', icon: Wallet, count: openParking },
          { key: 'targets', label: 'Targets', icon: Target },
        ]}
        panels={{
          dashboard: <RmDashboardTab />,
          directory: <RmDirectoryTab />,
          allocation: <AllocationTab />,
          'bulk-assign': <RmAssignmentBulkTab />,
          tasks: <TasksTab />,
          visits: <VisitsTab />,
          incentives: <IncentivesTab />,
          escalations: <EscalationsTab />,
          recoveries: <RecoveriesTab />,
          parking: <RmParkingPanel />,
          targets: <TargetsTab />,
        }}
      />
    </ModulePage>
  );
}
