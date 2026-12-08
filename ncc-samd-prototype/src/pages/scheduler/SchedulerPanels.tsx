import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calculator,
  CheckCircle2,
  Database,
  Pause,
  Play,
  PlayCircle,
  RefreshCcw,
  ShieldAlert,
} from 'lucide-react';
import type { Job, JobRun } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BarChartCard, DonutChartCard } from '../../components/charts/Charts';
import { CrudView } from '../../components/tables/CrudView';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { useCollection } from '../../hooks/useData';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { getParamNumber } from '../../services/derived';
import { recomputeAllLoans } from '../../services/loanService';
import {
  acknowledgeJobAlert,
  JOB_TYPES,
  nextRunFromCron,
  retryFailedJobRun,
} from '../../services/jobRunner';
import { removeRecord, updateRecord } from '../../services/repository';
import { getAll } from '../../services/storage';
import { formatDateTime, formatDuration, timeAgo } from '../../utils/format';
import { toOptions } from '../../utils/options';

export const JOB_FREQUENCIES: NonNullable<Job['frequencyType']>[] = [
  'One-time',
  'Daily',
  'Weekly',
  'Monthly',
  'Custom',
];

export const JOB_CATEGORIES: NonNullable<Job['category']>[] = [
  'CBS/CMS Sync',
  'Notification',
  'DPD Recalculation',
  'Alerts & Maintenance',
];

const JOB_DESCRIPTIONS: Record<string, string> = {
  CBS_CMS_SYNC: 'Simulated CBS & CMS incremental feed sync; reconciles balances & DPD.',
  DPD_REFRESH: 'Re-evaluates loan classification from DPD using configured thresholds.',
  PTP_EXPIRY: 'Marks overdue Pending promises as Broken after the grace period.',
  REMINDER_DISPATCH: 'Creates reminders from active communication rules (simulated delivery).',
  INSURANCE_ALERT: 'Raises notifications for collateral insurance expiring soon.',
  HEARING_ALERT: 'Notifies about court hearings within the alert window.',
  COMPLIANCE_ALERT: 'Marks overdue compliance items and notifies upcoming deadlines.',
  BACKUP_SIM: 'Simulated backup job (records a run, no data leaves the browser).',
};

const JOB_NAME_BY_TYPE: Record<string, string> = {
  CBS_CMS_SYNC: 'CBS & CMS Sync',
  DPD_REFRESH: 'DPD Classification Refresh',
  PTP_EXPIRY: 'PTP Expiry Sweep',
  REMINDER_DISPATCH: 'Reminder Dispatch',
  INSURANCE_ALERT: 'Insurance Expiry Alerts',
  HEARING_ALERT: 'Court Hearing Alerts',
  COMPLIANCE_ALERT: 'Compliance Deadline Alerts',
  BACKUP_SIM: 'Simulated Backup',
};

const JOB_CATEGORY_BY_TYPE: Record<string, (typeof JOB_CATEGORIES)[number]> = {
  CBS_CMS_SYNC: 'CBS/CMS Sync',
  DPD_REFRESH: 'DPD Recalculation',
  PTP_EXPIRY: 'Alerts & Maintenance',
  REMINDER_DISPATCH: 'Notification',
  INSURANCE_ALERT: 'Alerts & Maintenance',
  HEARING_ALERT: 'Alerts & Maintenance',
  COMPLIANCE_ALERT: 'Alerts & Maintenance',
  BACKUP_SIM: 'Alerts & Maintenance',
};

const FREQUENCY_PRESETS: Record<
  NonNullable<Job['frequencyType']>,
  { frequency: string; cron: string }
> = {
  'One-time': { frequency: 'One-time (next eligible trigger)', cron: '0 6 1 1 *' },
  Daily: { frequency: 'Daily at 06:00', cron: '0 6 * * *' },
  Weekly: { frequency: 'Weekly on Sunday at 06:00', cron: '0 6 * * 0' },
  Monthly: { frequency: 'Monthly on the 1st at 06:00', cron: '0 6 1 * *' },
  Custom: { frequency: 'Custom schedule', cron: '0 6 * * *' },
};

function isAutoJobName(name: string): boolean {
  const n = name.trim();
  return !n || Object.values(JOB_NAME_BY_TYPE).includes(n);
}

function isAutoScheduleLabel(label: string): boolean {
  const n = label.trim();
  return !n || Object.values(FREQUENCY_PRESETS).some((p) => p.frequency === n);
}

export const jobFields: FieldDef[] = [
  { name: 'name', label: 'Job Name', type: 'text', required: true, span: 2, hint: 'Auto-fills from Job Handler; you can rename it.' },
  { name: 'category', label: 'Scheduler Group', type: 'select', required: true, options: toOptions(JOB_CATEGORIES) },
  {
    name: 'jobType',
    label: 'Job Handler',
    type: 'select',
    required: true,
    options: toOptions(JOB_TYPES),
    effects: ({ value, values, setValue, isEdit }) => {
      const type = String(value ?? '');
      if (!type) return;
      if (!isEdit && isAutoJobName(String(values.name ?? ''))) setValue('name', JOB_NAME_BY_TYPE[type] ?? type);
      if (!String(values.description ?? '').trim()) setValue('description', JOB_DESCRIPTIONS[type] ?? '');
      const cat = JOB_CATEGORY_BY_TYPE[type];
      if (cat) setValue('category', cat);
    },
  },
  {
    name: 'frequencyType',
    label: 'Frequency Type',
    type: 'select',
    required: true,
    options: toOptions(JOB_FREQUENCIES),
    effects: ({ value, values, setValue }) => {
      const freq = String(value ?? '') as NonNullable<Job['frequencyType']>;
      const preset = FREQUENCY_PRESETS[freq];
      if (!preset) return;
      if (freq === 'Custom') {
        if (isAutoScheduleLabel(String(values.frequency ?? ''))) setValue('frequency', preset.frequency);
        return;
      }
      setValue('frequency', preset.frequency);
      setValue('cron', preset.cron);
    },
  },
  { name: 'frequency', label: 'Schedule Label', type: 'text', required: true, placeholder: 'e.g. Daily at 01:00' },
  {
    name: 'cron',
    label: 'Cron Expression',
    type: 'text',
    required: true,
    placeholder: '0 1 * * *',
    hint: 'Synced from Frequency Type (except Custom). Format: min hour day month weekday',
    validate: (v, all) => {
      const parts = String(v).trim().split(/\s+/);
      if (parts.length !== 5) return 'Cron needs 5 fields: min hour day month weekday';
      const freq = String(all.frequencyType ?? '');
      const preset = FREQUENCY_PRESETS[freq as keyof typeof FREQUENCY_PRESETS];
      if (freq && freq !== 'Custom' && preset && String(v).trim() !== preset.cron) {
        return `Cron does not match Frequency Type (${freq}). Change Frequency Type or switch to Custom.`;
      }
      return undefined;
    },
  },
  { name: 'retryCount', label: 'Max Retry Count', type: 'number', required: true, min: 0 },
  { name: 'retryIntervalMinutes', label: 'Retry Interval (min)', type: 'number', required: true, min: 1 },
  { name: 'active', label: 'Enabled', type: 'checkbox', format: 'boolean' },
  { name: 'description', label: 'Description', type: 'textarea' },
];

export function JobsCrudSection({
  title,
  subtitle,
  categoryFilter,
  defaultCategory,
  defaultJobType,
  runningId,
  onTriggerRun,
}: {
  title?: string;
  subtitle?: string;
  categoryFilter?: Job['category'];
  defaultCategory?: Job['category'];
  defaultJobType?: string;
  runningId: string | null;
  onTriggerRun: (job: Job, simulateFailure?: boolean) => void;
}) {
  const toast = useToast();
  const runs = useCollection('job_runs');
  const allJobs = useCollection('jobs');
  const visibleJobs = useMemo(
    () => (categoryFilter ? allJobs.filter((j) => (j.category ?? 'Alerts & Maintenance') === categoryFilter) : allJobs),
    [allJobs, categoryFilter],
  );

  const columns: Column<Job>[] = [
    {
      key: 'name',
      header: 'Job Name & Handler',
      accessor: (j) => `${j.name} ${j.jobType} ${j.category ?? ''}`,
      render: (j) => (
        <div>
          <div className="font-medium text-navy-800">{j.name}</div>
          <div className="font-mono text-[11px] text-slate-500">
            {j.jobType} · {j.category ?? 'General'}
          </div>
        </div>
      ),
    },
    {
      key: 'frequency',
      header: 'Frequency & Retry',
      accessor: (j) => `${j.frequencyType ?? 'Daily'} ${j.frequency}`,
      render: (j) => (
        <div className="text-xs">
          <div className="font-medium text-slate-700">{j.frequencyType ?? 'Daily'} ({j.frequency})</div>
          <div className="font-mono text-[11px] text-slate-400">
            {j.cron} · Retry {j.retryCount ?? 2}x / {j.retryIntervalMinutes ?? 15}m
          </div>
        </div>
      ),
    },
    {
      key: 'lastRunAt',
      header: 'Last Execution',
      accessor: (j) => j.lastRunAt,
      render: (j) =>
        j.lastRunAt ? (
          <div>
            <div className="text-xs">{formatDateTime(j.lastRunAt)}</div>
            <div className="text-[11px] text-slate-400">{timeAgo(j.lastRunAt)} · {j.lastProcessedCount ?? 0} rows</div>
          </div>
        ) : (
          <span className="text-slate-400">Never</span>
        ),
    },
    { key: 'lastStatus', header: 'Last Status', render: (j) => <StatusBadge status={runningId === j.id ? 'Running' : j.lastStatus} /> },
    {
      key: 'nextRunAt',
      header: 'Next Run',
      accessor: (j) => (j.active ? j.nextRunAt : ''),
      render: (j) => (j.active ? formatDateTime(j.nextRunAt) : <span className="text-slate-400">Disabled</span>),
    },
    {
      key: 'active',
      header: 'Enabled',
      accessor: (j) => (j.active ? 'Active' : 'Inactive'),
      render: (j) => <StatusBadge status={j.active ? 'Active' : 'Inactive'} />,
    },
  ];

  const filters: FilterDef<Job>[] = [
    { key: 'state', label: 'Enabled', options: [{ value: 'Active', label: 'Enabled' }, { value: 'Inactive', label: 'Disabled' }], accessor: (j) => (j.active ? 'Active' : 'Inactive') },
    { key: 'frequencyType', label: 'Frequency', options: toOptions(JOB_FREQUENCIES), accessor: (j) => j.frequencyType ?? 'Daily' },
    { key: 'status', label: 'Status', options: toOptions(['Never', 'Success', 'Failed', 'Running']), accessor: (j) => j.lastStatus },
  ];

  return (
    <div className="space-y-3">
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-navy-900">{title}</h3>
            {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
          </div>
        </div>
      )}

      <CrudView
        collection="jobs"
        data={visibleJobs}
        entityLabel="Scheduled Job"
        columns={columns}
        fields={jobFields}
        filters={filters}
        exportName={`scheduler_jobs_${categoryFilter ?? 'all'}`}
        nameOf={(j) => j.name}
        createLabel="Create Scheduled Job"
        modalSize="lg"
        defaults={() => {
          const jobType = defaultJobType ?? 'CBS_CMS_SYNC';
          const freqPreset = FREQUENCY_PRESETS.Daily;
          return {
            name: JOB_NAME_BY_TYPE[jobType] ?? jobType,
            category: defaultCategory ?? JOB_CATEGORY_BY_TYPE[jobType] ?? 'CBS/CMS Sync',
            jobType,
            frequencyType: 'Daily',
            frequency: freqPreset.frequency,
            cron: freqPreset.cron,
            retryCount: 3,
            retryIntervalMinutes: 15,
            active: true,
            description: JOB_DESCRIPTIONS[jobType] ?? '',
          };
        }}
        prepare={(v, existing) => {
          const freqType = (v.frequencyType as Job['frequencyType']) ?? 'Daily';
          const preset = FREQUENCY_PRESETS[freqType];
          const cron =
            freqType !== 'Custom' && preset ? preset.cron : String(v.cron ?? '').trim();
          const frequency =
            freqType !== 'Custom' && preset && isAutoScheduleLabel(String(v.frequency ?? ''))
              ? preset.frequency
              : String(v.frequency ?? '').trim();
          const jobType = String(v.jobType ?? '');
          const description = String(v.description ?? '').trim() || JOB_DESCRIPTIONS[jobType] || '';
          const name = String(v.name ?? '').trim() || JOB_NAME_BY_TYPE[jobType] || jobType;
          if (!name) throw new Error('Job Name is required.');
          if (String(cron).trim().split(/\s+/).length !== 5) throw new Error('Cron needs 5 fields: min hour day month weekday');
          const next = {
            ...(v as Partial<Job>),
            name,
            cron,
            frequency,
            frequencyType: freqType,
            description,
            active: Boolean(v.active),
            retryCount: Math.max(0, Number(v.retryCount ?? 2)),
            retryIntervalMinutes: Math.max(1, Number(v.retryIntervalMinutes ?? 15)),
            nextRunAt: Boolean(v.active) ? nextRunFromCron(cron, new Date(), freqType) : undefined,
          };
          return existing ? next : { ...next, lastStatus: 'Never' as const, lastProcessedCount: 0 };
        }}
        onDeleted={(j) => runs.filter((r) => r.jobId === j.id).forEach((r) => removeRecord('job_runs', r.id, { silent: true }))}
        rowActions={[
          {
            label: runningId ? 'Running…' : 'Trigger Now (Simulated)',
            icon: <Play size={15} className="text-emerald-600" />,
            disabledReason: (j) => (runningId ? 'Job execution in progress' : !j.active ? 'Enable the job first' : undefined),
            onClick: (j) => onTriggerRun(j, false),
          },
          {
            label: 'Simulate Failure',
            icon: <AlertTriangle size={15} className="text-red-600" />,
            disabledReason: (j) => (runningId ? 'Job execution in progress' : !j.active ? 'Enable the job first' : undefined),
            onClick: (j) => onTriggerRun(j, true),
          },
          {
            label: 'Disable Job',
            icon: <Pause size={15} />,
            hidden: (j) => !j.active,
            onClick: (j) => {
              updateRecord('jobs', j.id, { active: false, nextRunAt: undefined }, { action: 'JOB_DISABLED', description: `Disabled scheduled job "${j.name}"` });
              toast.info('Job disabled', j.name);
            },
          },
          {
            label: 'Enable Job',
            icon: <PlayCircle size={15} />,
            hidden: (j) => j.active,
            onClick: (j) => {
              updateRecord('jobs', j.id, { active: true, nextRunAt: nextRunFromCron(j.cron, new Date(), j.frequencyType) }, { action: 'JOB_ENABLED', description: `Enabled scheduled job "${j.name}"` });
              toast.success('Job enabled', j.name);
            },
          },
        ]}
        renderDetail={(j) => {
          const mine = runs.filter((r) => r.jobId === j.id).sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)).slice(0, 6);
          return (
            <section className="space-y-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                <div><strong>Retry Policy:</strong> Up to {j.retryCount ?? 2} retry attempts every {j.retryIntervalMinutes ?? 15} min.</div>
                <div className="mt-1"><strong>Last Processed Rows:</strong> {j.lastProcessedCount ?? 0}</div>
              </div>
              <div>
                <h4 className="section-title mb-2">Recent Simulated Runs</h4>
                {mine.length === 0 ? (
                  <p className="text-xs text-slate-400">No simulated runs recorded yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
                    {mine.map((r) => (
                      <li key={r.id} className="flex items-center justify-between px-3 py-2">
                        <span>{formatDateTime(r.startedAt)} · {r.trigger} (Attempt {r.attempt ?? 1}/{r.maxRetries ?? 2})</span>
                        <span className="flex items-center gap-2">
                          <span className="text-slate-500">{r.recordsProcessed} rows</span>
                          <StatusBadge status={r.status} />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          );
        }}
      />
    </div>
  );
}

export function SchedulerDashboardPanel({
  jobs,
  runs,
  runningId,
  onTriggerRun,
}: {
  jobs: Job[];
  runs: JobRun[];
  runningId: string | null;
  onTriggerRun: (job: Job, simulateFailure?: boolean) => void;
}) {
  const byCat = JOB_CATEGORIES.map((c) => ({
    category: c.replace(' & Maintenance', ''),
    Active: jobs.filter((j) => (j.category ?? 'Alerts & Maintenance') === c && j.active).length,
    Paused: jobs.filter((j) => (j.category ?? 'Alerts & Maintenance') === c && !j.active).length,
  }));

  const statusCounts = [
    { name: 'Success', value: runs.filter((r) => r.status === 'Success').length },
    { name: 'Failed', value: runs.filter((r) => r.status === 'Failed').length },
    { name: 'Running', value: runs.filter((r) => r.status === 'Running').length },
  ].filter((x) => x.value > 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <BarChartCard
            title="Scheduled Jobs by Category"
            subtitle="Enabled vs disabled jobs across scheduler groups"
            data={byCat}
            xKey="category"
            stacked
            height={210}
            series={[
              { key: 'Active', label: 'Enabled', color: '#10b981' },
              { key: 'Paused', label: 'Disabled', color: '#94a3b8' },
            ]}
          />
        </div>
        <DonutChartCard title="Execution Outcomes" data={statusCounts} height={210} />
      </div>

      <JobsCrudSection
        title="All Scheduled Jobs"
        subtitle="Create jobs, configure frequency & retries, enable/disable, or manually trigger simulated executions."
        runningId={runningId}
        onTriggerRun={onTriggerRun}
      />
    </div>
  );
}

export function CbsCmsSyncPanel({
  runningId,
  onTriggerRun,
}: {
  runningId: string | null;
  onTriggerRun: (job: Job, simulateFailure?: boolean) => void;
}) {
  const imports = useCollection('cbs_imports');
  const jobs = useCollection('jobs');
  const cbsJob = jobs.find((j) => j.jobType === 'CBS_CMS_SYNC');

  const impCols = [
    { key: 'uploadedAt', header: 'Sync Timestamp', accessor: (i: (typeof imports)[number]) => i.uploadedAt, render: (i: (typeof imports)[number]) => formatDateTime(i.uploadedAt) },
    { key: 'fileName', header: 'Batch / File' },
    { key: 'source', header: 'Source' },
    { key: 'totalRows', header: 'Rows', align: 'right' as const },
    { key: 'validRows', header: 'Valid', align: 'right' as const },
    { key: 'updatedLoans', header: 'Updated Loans', align: 'right' as const },
    { key: 'status', header: 'Status', render: (i: (typeof imports)[number]) => <StatusBadge status={i.status} /> },
  ];

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
            <Database size={20} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-navy-900">CBS / CMS Data Synchronization (Simulated)</h3>
            <p className="text-xs text-slate-500">
              Simulates Core Banking & Card Management incremental feeds into local storage without contacting external bank servers.
            </p>
          </div>
        </div>
        {cbsJob && (
          <button
            className="btn btn-primary text-xs"
            disabled={!cbsJob.active || !!runningId}
            onClick={() => onTriggerRun(cbsJob, false)}
          >
            <Play size={14} /> Run CBS/CMS Sync Simulation Now
          </button>
        )}
      </div>

      <JobsCrudSection
        categoryFilter="CBS/CMS Sync"
        defaultCategory="CBS/CMS Sync"
        defaultJobType="CBS_CMS_SYNC"
        runningId={runningId}
        onTriggerRun={onTriggerRun}
      />

      <DataTable
        data={imports}
        columns={impCols}
        exportName="cbs_cms_sync_batches"
        exportModule="Scheduler Management"
        defaultSort={{ key: 'uploadedAt', dir: 'desc' }}
        pageSize={6}
        header={<div className="border-b border-slate-100 px-4 py-2.5 text-xs font-semibold text-navy-800">Simulated CBS/CMS Sync Batches</div>}
      />
    </div>
  );
}

export function NotificationSchedulerPanel({
  runningId,
  onTriggerRun,
}: {
  runningId: string | null;
  onTriggerRun: (job: Job, simulateFailure?: boolean) => void;
}) {
  const rules = useCollection('comm_rules');
  const jobs = useCollection('jobs');
  const remJob = jobs.find((j) => j.jobType === 'REMINDER_DISPATCH');

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-violet-50 text-violet-700">
            <Bell size={20} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-navy-900">Notification & Alert Dispatch Scheduler</h3>
            <p className="text-xs text-slate-500">
              Evaluates {rules.filter((r) => r.status === 'Active').length} active communication rules and court/collateral alert windows locally.
            </p>
          </div>
        </div>
        {remJob && (
          <button
            className="btn btn-primary text-xs"
            disabled={!remJob.active || !!runningId}
            onClick={() => onTriggerRun(remJob, false)}
          >
            <Play size={14} /> Run Reminder Dispatch Simulation
          </button>
        )}
      </div>

      <JobsCrudSection
        categoryFilter="Notification"
        defaultCategory="Notification"
        defaultJobType="REMINDER_DISPATCH"
        runningId={runningId}
        onTriggerRun={onTriggerRun}
      />
    </div>
  );
}

export function DpdRecalculationPanel({
  runningId,
  onTriggerRun,
}: {
  runningId: string | null;
  onTriggerRun: (job: Job, simulateFailure?: boolean) => void;
}) {
  const toast = useToast();
  const loans = useCollection('loans');
  const jobs = useCollection('jobs');
  const dpdJob = jobs.find((j) => j.jobType === 'DPD_REFRESH');
  const [lastSummary, setLastSummary] = useState<{ checked: number; changed: number; reclassified: number; at: string } | null>(null);

  const sma = getParamNumber('DPD_SMA', 30);
  const ss = getParamNumber('DPD_SS', 90);
  const df = getParamNumber('DPD_DF', 180);
  const bl = getParamNumber('DPD_BL', 270);

  const runDirectSimulation = () => {
    const res = recomputeAllLoans({ source: 'Manual DPD Recalculation Simulator' });
    setLastSummary({ ...res, at: new Date().toISOString() });
    toast.success('DPD recalculation simulated', `${res.checked} loans evaluated · ${res.changed} updated · ${res.reclassified} reclassified.`);
  };

  const clsCounts = ['Standard', 'SMA', 'Sub-Standard', 'Doubtful', 'Bad/Loss'].map((cls) => ({
    classification: cls,
    Accounts: loans.filter((l) => l.classification === cls).length,
  }));

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Calculator size={20} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-navy-900">DPD & Classification Recalculation Engine</h3>
              <p className="text-xs text-slate-500">
                Active thresholds from Global Parameters: <strong>SMA ≥ {sma}d</strong> · <strong>SS ≥ {ss}d</strong> · <strong>DF ≥ {df}d</strong> · <strong>BL ≥ {bl}d</strong>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn btn-secondary text-xs" onClick={runDirectSimulation}>
              <RefreshCcw size={14} /> Quick Recalculate Now
            </button>
            {dpdJob && (
              <button
                className="btn btn-primary text-xs"
                disabled={!dpdJob.active || !!runningId}
                onClick={() => onTriggerRun(dpdJob, false)}
              >
                <Play size={14} /> Trigger DPD Scheduler Job
              </button>
            )}
          </div>
        </div>

        {lastSummary && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            <CheckCircle2 size={14} />
            <span>
              Simulated at {formatDateTime(lastSummary.at)}: Checked <strong>{lastSummary.checked}</strong> loans, updated <strong>{lastSummary.changed}</strong>, reclassified <strong>{lastSummary.reclassified}</strong>.
            </span>
          </div>
        )}
      </div>

      <BarChartCard
        title="Current Portfolio Classification Distribution"
        subtitle="Live breakdown reflected in LocalStorage after DPD recalculation"
        data={clsCounts}
        xKey="classification"
        height={210}
        series={[{ key: 'Accounts', label: 'Loan Accounts', color: '#0f2942' }]}
      />

      <JobsCrudSection
        categoryFilter="DPD Recalculation"
        defaultCategory="DPD Recalculation"
        defaultJobType="DPD_REFRESH"
        runningId={runningId}
        onTriggerRun={onTriggerRun}
      />
    </div>
  );
}

export function ExecutionLogPanel() {
  const jobs = useCollection('jobs');
  const name = (id: string) => jobs.find((j) => j.id === id)?.name ?? id;

  const columns: Column<JobRun>[] = [
    { key: 'startedAt', header: 'Started', accessor: (r) => r.startedAt, render: (r) => formatDateTime(r.startedAt) },
    { key: 'job', header: 'Job Name', accessor: (r) => name(r.jobId) },
    { key: 'trigger', header: 'Trigger' },
    {
      key: 'attempt',
      header: 'Attempt',
      accessor: (r) => r.attempt ?? 1,
      render: (r) => <span className="font-mono text-xs">{r.attempt ?? 1} / {r.maxRetries ?? 2}</span>,
    },
    {
      key: 'duration',
      header: 'Duration',
      align: 'right',
      accessor: (r) => (new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime()) / 1000,
      render: (r) => formatDuration(Math.max(0, Math.round((new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime()) / 1000))),
    },
    { key: 'recordsProcessed', header: 'Processed Rows', align: 'right' },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  ];

  const fields: FieldDef[] = [
    { name: 'jobId', label: 'Job', type: 'select', options: () => getAll('jobs').map((j) => ({ value: j.id, label: j.name })), span: 2 },
    { name: 'trigger', label: 'Trigger', type: 'text' },
    { name: 'status', label: 'Status', type: 'text', format: 'status' },
    { name: 'startedAt', label: 'Started', type: 'datetime', format: 'datetime' },
    { name: 'finishedAt', label: 'Finished', type: 'datetime', format: 'datetime' },
    { name: 'recordsProcessed', label: 'Processed Rows', type: 'number', format: 'number' },
  ];

  return (
    <CrudView
      collection="job_runs"
      entityLabel="Execution Run"
      columns={columns}
      fields={fields}
      filters={[
        { key: 'job', label: 'Job', options: jobs.map((j) => ({ value: j.id, label: j.name })), accessor: (r) => r.jobId },
        { key: 'status', label: 'Status', options: toOptions(['Success', 'Failed', 'Running']), accessor: (r) => r.status },
        { key: 'trigger', label: 'Trigger', options: toOptions(['Manual', 'Scheduled']), accessor: (r) => r.trigger },
      ]}
      dateFilter={{ label: 'Started', accessor: (r) => r.startedAt }}
      exportName="scheduler_execution_log"
      nameOf={(r) => `${r.id} – ${name(r.jobId)}`}
      allowCreate={false}
      allowEdit={false}
      hideHistoryTab
      defaultSort={{ key: 'startedAt', dir: 'desc' }}
      renderDetail={(r) => (
        <section className="space-y-2">
          <h4 className="section-title">Console Execution Output</h4>
          <pre className="whitespace-pre-wrap rounded-lg bg-slate-900 p-3 text-xs leading-relaxed text-emerald-200">{r.log}</pre>
          <div className="text-[11px] text-slate-500">
            Retry Configuration: Attempt {r.attempt ?? 1} of {r.maxRetries ?? 2} · Interval {r.retryIntervalMinutes ?? 15} min.
          </div>
        </section>
      )}
    />
  );
}

export function FailureAlertsPanel() {
  const runs = useCollection('job_runs');
  const jobs = useCollection('jobs');
  const toast = useToast();
  const confirm = useConfirm();

  const failedRuns = useMemo(
    () => runs.filter((r) => r.status === 'Failed').sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)),
    [runs],
  );
  const jobMap = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);

  const cols: Column<JobRun>[] = [
    { key: 'startedAt', header: 'Failed At', accessor: (r) => r.startedAt, render: (r) => formatDateTime(r.startedAt) },
    {
      key: 'jobId',
      header: 'Job',
      accessor: (r) => jobMap.get(r.jobId)?.name ?? r.jobId,
      render: (r) => (
        <div>
          <div className="font-medium text-navy-800">{jobMap.get(r.jobId)?.name ?? r.jobId}</div>
          <div className="text-[11px] text-slate-500">Attempt {r.attempt ?? 1} / {r.maxRetries ?? 2} · Retry every {r.retryIntervalMinutes ?? 15}m</div>
        </div>
      ),
    },
    { key: 'log', header: 'Failure Message', render: (r) => <span className="line-clamp-2 max-w-md text-xs text-red-700">{r.log}</span> },
    {
      key: 'alertAcknowledged',
      header: 'Alert State',
      accessor: (r) => (r.alertAcknowledged ? 'Acknowledged' : 'Open'),
      render: (r) => <StatusBadge status={r.alertAcknowledged ? 'Acknowledged' : 'Failed'} />,
    },
  ];

  const handleRetry = async (r: JobRun) => {
    const job = jobMap.get(r.jobId);
    if ((await confirm({ title: 'Retry failed job?', message: `Execute simulated retry for "${job?.name ?? r.jobId}"?`, confirmLabel: 'Retry Now' })) === null) return;
    const ret = retryFailedJobRun(r.id);
    if (ret) toast.success('Simulated retry finished', `${ret.id} → ${ret.status} (${ret.recordsProcessed} rows)`);
  };

  return (
    <div className="space-y-4">
      <div className="card flex items-center gap-3 border-red-200 bg-red-50/60 p-4 text-xs text-red-900">
        <ShieldAlert size={18} className="shrink-0 text-red-600" />
        <div>
          <strong>Simulated Scheduler Failure Alerts:</strong> Displays failed runs, configured retry count/interval, and manual retry / acknowledgment controls.
        </div>
      </div>

      <DataTable
        data={failedRuns}
        columns={cols}
        exportName="scheduler_failure_alerts"
        exportModule="Scheduler Management"
        emptyTitle="No failed runs"
        emptyMessage="All scheduled jobs completed cleanly. Use 'Simulate Failure' on any job to test alert handling."
        actions={(r) => (
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            <button className="btn btn-secondary px-2.5 py-1 text-[11px]" onClick={() => void handleRetry(r)}>
              <RefreshCcw size={13} /> Retry (Simulated)
            </button>
            {!r.alertAcknowledged && (
              <button
                className="btn btn-ghost px-2.5 py-1 text-[11px] text-slate-700"
                onClick={() => {
                  acknowledgeJobAlert(r.id);
                  toast.info('Alert acknowledged', r.id);
                }}
              >
                Acknowledge
              </button>
            )}
          </div>
        )}
      />
    </div>
  );
}
