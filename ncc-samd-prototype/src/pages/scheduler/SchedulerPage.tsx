import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calculator,
  CalendarClock,
  Database,
  History,
  LayoutDashboard,
  Timer,
} from 'lucide-react';
import type { Job } from '../../types';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { StatCard } from '../../components/common/StatCard';
import { Banner } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { runJob } from '../../services/jobRunner';
import { updateRecord } from '../../services/repository';
import {
  CbsCmsSyncPanel,
  DpdRecalculationPanel,
  ExecutionLogPanel,
  FailureAlertsPanel,
  NotificationSchedulerPanel,
  SchedulerDashboardPanel,
} from './SchedulerPanels';

export function SchedulerPage() {
  const jobs = useCollection('jobs');
  const runs = useCollection('job_runs');
  const toast = useToast();
  const confirm = useConfirm();
  const [runningId, setRunningId] = useState<string | null>(null);

  const due = useMemo(
    () => jobs.filter((j) => j.active && j.nextRunAt && new Date(j.nextRunAt).getTime() <= Date.now()),
    [jobs],
  );
  const openAlerts = useMemo(
    () => runs.filter((r) => r.status === 'Failed' && !r.alertAcknowledged).length,
    [runs],
  );
  const totalProcessed = useMemo(
    () => runs.reduce((s, r) => s + r.recordsProcessed, 0),
    [runs],
  );

  const triggerJob = async (job: Job, simulateFailure = false) => {
    const label = simulateFailure ? 'Simulate failed run?' : 'Manually trigger simulated job?';
    const msg = simulateFailure
      ? `"${job.name}" will simulate a failure to test Failure Alerts and retry policies.`
      : `"${job.name}" will execute locally against browser storage and save an execution log.`;
    if ((await confirm({ title: label, message: msg, confirmLabel: simulateFailure ? 'Simulate Failure' : 'Run Simulation' })) === null) return;

    setRunningId(job.id);
    updateRecord('jobs', job.id, { lastStatus: 'Running' }, { silent: true });
    setTimeout(() => {
      const r = runJob(job, 'Manual', { simulateFailure });
      setRunningId(null);
      if (r.status === 'Success') {
        toast.success(`Job completed: ${job.name}`, `${r.recordsProcessed} row(s) processed.`);
      } else {
        toast.error(`Job failed: ${job.name}`, r.log);
      }
    }, 350);
  };

  const tick = async () => {
    if (due.length === 0) return toast.info('Nothing due', 'No active job has reached its scheduled next run timestamp.');
    if ((await confirm({ title: 'Simulate scheduled tick?', message: `${due.length} due job(s) will run as simulated Scheduled executions: ${due.map((j) => j.name).join(', ')}.`, confirmLabel: 'Run Due Jobs' })) === null) return;
    due.forEach((j) => runJob(j, 'Scheduled'));
    toast.success('Simulated scheduler tick complete', `${due.length} job(s) executed.`);
  };

  return (
    <ModulePage
      moduleKey="scheduler"
      actions={
        <button className="btn btn-secondary" onClick={() => void tick()}>
          <Timer size={15} /> Simulate Scheduler Tick ({due.length} due)
        </button>
      }
    >
      <Banner tone="warning" title="Simulated Scheduler Only:" className="mb-3" dismissKey="scheduler-simulated">
        No real background cron workers or external CBS/notification daemons are active. All runs use manual triggers and simulated execution history.
      </Banner>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Scheduled Jobs" value={jobs.length} hint={`${jobs.filter((j) => j.active).length} enabled`} icon={CalendarClock} accent="navy" />
        <StatCard label="Execution Runs" value={runs.length} hint={`${totalProcessed.toLocaleString('en-IN')} rows processed`} icon={History} accent="sky" />
        <StatCard label="Due Now" value={due.length} icon={Timer} accent={due.length ? 'amber' : 'emerald'} />
        <StatCard label="Open Failure Alerts" value={openAlerts} hint={`${runs.filter((r) => r.status === 'Failed').length} total failed`} icon={AlertTriangle} accent={openAlerts ? 'red' : 'emerald'} />
      </div>

      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'Scheduler Dashboard', icon: LayoutDashboard, count: jobs.length },
          { key: 'cbs-sync', label: 'CBS/CMS Sync Scheduler', icon: Database },
          { key: 'notifications', label: 'Notification Scheduler', icon: Bell },
          { key: 'dpd', label: 'DPD Recalculation', icon: Calculator },
          { key: 'logs', label: 'Scheduler Execution Log', icon: History, count: runs.length },
          { key: 'alerts', label: 'Failure Alerts', icon: AlertTriangle, count: openAlerts },
        ]}
        panels={{
          dashboard: <SchedulerDashboardPanel jobs={jobs} runs={runs} runningId={runningId} onTriggerRun={(j, fail) => void triggerJob(j, fail)} />,
          'cbs-sync': <CbsCmsSyncPanel runningId={runningId} onTriggerRun={(j, fail) => void triggerJob(j, fail)} />,
          notifications: <NotificationSchedulerPanel runningId={runningId} onTriggerRun={(j, fail) => void triggerJob(j, fail)} />,
          dpd: <DpdRecalculationPanel runningId={runningId} onTriggerRun={(j, fail) => void triggerJob(j, fail)} />,
          logs: <ExecutionLogPanel />,
          alerts: <FailureAlertsPanel />,
        }}
      />
    </ModulePage>
  );
}
