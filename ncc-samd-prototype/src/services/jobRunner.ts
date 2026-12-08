/**
 * Simulated scheduler engine. "Running" a job performs local effects on LocalStorage data
 * (CBS sync simulation, DPD recalculation, PTP expiry, reminder creation, alerts) and records a job_runs entry.
 * No real background jobs are executed.
 */
import type { Job, JobRun } from '../types';
import { createAuditLog, createRecord, pushNotification, updateRecord } from './repository';
import { getAll, getItem } from './storage';
import { getParamNumber, getParamValue, isLiveLoan } from './derived';
import { recomputeAllLoans } from './loanService';
import { dispatchReminders } from './reminders';
import { getActor } from './session';
import { addDays, daysBetween, formatDate, todayISO } from '../utils/format';

interface Outcome {
  processed: number;
  log: string[];
}

type Runner = (trigger: JobRun['trigger']) => Outcome;

function inQuietHours(): boolean {
  const range = getParamValue('COMM_QUIET_HOURS', '21:00-08:00');
  const m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(range);
  if (!m) return false;
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  const from = Number(m[1]) * 60 + Number(m[2]);
  const to = Number(m[3]) * 60 + Number(m[4]);
  return from <= to ? cur >= from && cur < to : cur >= from || cur < to;
}

function notifyOnce(n: Parameters<typeof pushNotification>[0]): boolean {
  const exists = getAll('notifications').some((x) => x.title === n.title && x.message === n.message && !x.read);
  if (exists) return false;
  pushNotification({ ...n, source: n.source ?? 'Scheduler' });
  return true;
}

const RUNNERS: Record<string, Runner> = {
  CBS_CMS_SYNC: (trigger) => {
    const res = recomputeAllLoans({ source: 'CBS/CMS Sync job (Simulated)' });
    const loans = getAll('loans').filter(isLiveLoan);
    const failedRows = Math.max(0, Math.floor(loans.length * 0.02));
    const validRows = Math.max(0, loans.length - failedRows);
    const nowIso = new Date().toISOString();
    const imp = createRecord(
      'cbs_imports',
      {
        fileName: `CBS_CMS_DELTA_${todayISO().replace(/-/g, '')}_${trigger.toUpperCase()}.csv`,
        fileSizeKb: Math.max(12, Math.round(loans.length * 0.4)),
        uploadedAt: nowIso,
        uploadedByName: trigger === 'Scheduled' ? 'System Scheduler' : getActor().name,
        source: 'Scheduled feed (simulated)',
        totalRows: loans.length,
        validRows,
        failedRows,
        updatedLoans: res.changed,
        createdLoans: 0,
        unchangedLoans: Math.max(0, loans.length - res.changed),
        status: failedRows > 0 ? 'Completed with errors' : 'Completed',
        errors: [],
        remarks: `Simulated CBS/CMS incremental sync: ${validRows} matched, ${failedRows} checksum warning(s), ${res.changed} loan(s) refreshed.`,
      },
      { silent: true },
    );
    createAuditLog({
      module: 'Scheduler Management',
      action: 'CBS_IMPORT',
      entityType: 'CBS Import',
      entityId: imp.id,
      fieldChanged: 'totalRows',
      oldValue: '0',
      newValue: `${loans.length} (${validRows} valid, ${failedRows} flagged)`,
      description: `Simulated CBS/CMS sync (${imp.fileName}): ${loans.length} accounts reconciled, ${res.reclassified} reclassified.`,
    });
    return {
      processed: loans.length,
      log: [
        `Connected to CBS/CMS staging feed (simulated — no external bank core contacted).`,
        `Ingested ${loans.length} live loan snapshots (${validRows} valid, ${failedRows} warning rows).`,
        `Re-evaluated DPD & classification: ${res.changed} updated, ${res.reclassified} reclassified.`,
        `Logged CBS import batch ${imp.id}.`,
      ],
    };
  },

  DPD_REFRESH: () => {
    const res = recomputeAllLoans({ source: 'DPD_REFRESH job' });
    return {
      processed: res.checked,
      log: [
        `Recalculated DPD and derived balances for ${res.checked} loans against the configured DPD thresholds.`,
        `${res.changed} loan(s) updated, ${res.reclassified} reclassified.`,
      ],
    };
  },

  PTP_EXPIRY: () => {
    const grace = getParamNumber('PTP_GRACE_DAYS', 3);
    const today = todayISO();
    const pending = getAll('ptps').filter((p) => p.status === 'Pending');
    const expired = pending.filter((p) => daysBetween(p.promisedDate, today) > grace);
    expired.forEach((p) =>
      updateRecord(
        'ptps',
        p.id,
        { status: 'Broken', remarks: `${p.remarks}${p.remarks ? ' | ' : ''}Auto-marked broken by scheduler (grace ${grace} days)` },
        { system: true, action: 'PTP_EXPIRED', description: `PTP ${p.id} auto-marked Broken (past grace period)` },
      ),
    );
    return { processed: pending.length, log: [`Checked ${pending.length} pending PTPs (grace period ${grace} days).`, `${expired.length} PTP(s) marked Broken.`] };
  },

  REMINDER_DISPATCH: (trigger) => {
    const rules = getAll('comm_rules').filter((r) => r.status === 'Active');
    const cap = getParamNumber('COMM_MAX_PER_DAY', 3);
    const now = Date.now();
    const log: string[] = [];
    let total = 0;
    const quiet = inQuietHours();
    if (quiet && trigger === 'Scheduled') log.push('Quiet hours active – SMS and BOT Call suppressed.');
    if (quiet && trigger === 'Manual') log.push('Manual run: quiet-hours restriction bypassed.');
    for (const rule of rules) {
      const tpl = getAll('templates').find((t) => t.id === rule.templateId && t.status === 'Active');
      if (!tpl) {
        log.push(`Rule "${rule.name}" skipped – template inactive or missing.`);
        continue;
      }
      if (quiet && trigger === 'Scheduled' && rule.channel !== 'Email') continue;
      const windowMs = rule.frequency === 'Daily' ? 86400000 : rule.frequency === 'Weekly' ? 7 * 86400000 : Infinity;
      const loans = getAll('loans').filter((l) => isLiveLoan(l) && l.overdue > 0 && l.dpd >= rule.minDpd && l.dpd <= rule.maxDpd);
      const eligible = loans.filter((l) => {
        const mine = getAll('reminders').filter((r) => r.loanId === l.id);
        const sameTpl = mine.filter((r) => r.templateId === tpl.id && (windowMs === Infinity || now - new Date(r.sentAt).getTime() < windowMs));
        if (sameTpl.length) return false;
        const todays = mine.filter((r) => r.sentAt.slice(0, 10) === todayISO()).length;
        return todays < cap;
      });
      if (eligible.length) {
        const res = dispatchReminders(eligible, tpl, 'Scheduler', { system: true });
        total += res.created;
        log.push(`Rule "${rule.name}": ${res.created} ${rule.channel} reminder(s) – ${res.delivered + res.opened} delivered/opened, ${res.failed} failed.`);
      } else log.push(`Rule "${rule.name}": no eligible loans (${loans.length} matched, frequency/daily cap applied).`);
    }
    return { processed: total, log };
  },

  INSURANCE_ALERT: () => {
    const days = getParamNumber('COL_INSURANCE_ALERT_DAYS', 60);
    const today = todayISO();
    const hits = getAll('collaterals').filter((c) => c.status === 'Held' && c.insuranceExpiry && daysBetween(today, c.insuranceExpiry) <= days);
    let raised = 0;
    hits.forEach((c) => {
      const d = daysBetween(today, c.insuranceExpiry as string);
      const loan = getAll('loans').find((l) => l.id === c.loanId);
      if (notifyOnce({ title: d < 0 ? 'Collateral insurance expired' : 'Collateral insurance expiring', message: `${c.type} for ${loan?.accountNo ?? c.loanId} – ${d < 0 ? `expired ${-d} days ago` : `expires in ${d} days`} (${formatDate(c.insuranceExpiry)}).`, type: d < 0 ? 'Critical' : 'Warning', route: '/collateral?tab=insurance' })) raised += 1;
    });
    return { processed: hits.length, log: [`${hits.length} collateral policy(ies) within the ${days}-day alert window.`, `${raised} new notification(s) raised.`] };
  },

  HEARING_ALERT: () => {
    const days = getParamNumber('LEG_HEARING_ALERT_DAYS', 7);
    const today = todayISO();
    const horizon = addDays(today, days);
    const hits = getAll('legal_cases').filter((c) => c.status === 'Open' && c.nextHearingDate && c.nextHearingDate >= today && c.nextHearingDate <= horizon);
    let raised = 0;
    hits.forEach((c) => {
      if (notifyOnce({ title: `Hearing on ${formatDate(c.nextHearingDate)}`, message: `${c.caseNo} – ${c.court}. Prepare documents and brief the lawyer.`, type: 'Warning', route: '/legal?tab=diary' })) raised += 1;
    });
    return { processed: hits.length, log: [`${hits.length} hearing(s) within the next ${days} days.`, `${raised} new notification(s) raised.`] };
  },

  COMPLIANCE_ALERT: () => {
    const today = todayISO();
    const items = getAll('compliance_items').filter((c) => c.status !== 'Compliant');
    let overdue = 0;
    let raised = 0;
    items.forEach((c) => {
      if (c.dueDate < today && c.status !== 'Overdue') {
        updateRecord('compliance_items', c.id, { status: 'Overdue' }, { system: true, action: 'MARKED_OVERDUE', description: `Compliance ${c.reference} marked Overdue by scheduler` });
        overdue += 1;
      }
      const d = daysBetween(today, c.dueDate);
      if (d <= 7) {
        if (notifyOnce({ title: d < 0 ? `Compliance overdue: ${c.reference}` : `Compliance due soon: ${c.reference}`, message: `${c.title} (${c.authority}) – due ${formatDate(c.dueDate)}.`, type: d < 0 ? 'Critical' : 'Warning', route: '/compliance' })) raised += 1;
      }
    });
    return { processed: items.length, log: [`Reviewed ${items.length} open compliance obligations.`, `${overdue} item(s) newly marked Overdue; ${raised} notification(s) raised.`] };
  },

  BACKUP_SIM: () => {
    const counts = ['loans', 'customers', 'recoveries', 'ptps', 'legal_cases', 'collaterals'] as const;
    const total = counts.reduce((s, c) => s + getAll(c).length, 0);
    return { processed: total, log: [`Simulated backup of ${total} core records.`, 'No data left the browser – this is a simulation job.'] };
  },
};

/** Approximate next run time from frequency type or cron expression (basic parser). */
export function nextRunFromCron(cron: string, from = new Date(), frequencyType?: Job['frequencyType']): string {
  const next = new Date(from);
  if (frequencyType === 'One-time') return next.toISOString();
  if (frequencyType === 'Monthly') {
    next.setMonth(next.getMonth() + 1);
    return next.toISOString();
  }
  if (frequencyType === 'Weekly') {
    next.setDate(next.getDate() + 7);
    return next.toISOString();
  }
  const [min = '0', hour = '0', , , dow = '*'] = cron.trim().split(/\s+/);
  if (min.startsWith('*/')) next.setMinutes(next.getMinutes() + Math.max(1, Number(min.slice(2)) || 15));
  else if (hour.startsWith('*/')) next.setHours(next.getHours() + Math.max(1, Number(hour.slice(2)) || 6));
  else if (dow !== '*') next.setDate(next.getDate() + 7);
  else next.setDate(next.getDate() + 1);
  return next.toISOString();
}

export const JOB_TYPES = Object.keys(RUNNERS);

export interface RunJobOptions {
  simulateFailure?: boolean;
  retryAttempt?: number;
}

export function runJob(job: Job, trigger: JobRun['trigger'] = 'Manual', opts?: RunJobOptions): JobRun {
  const started = new Date().toISOString();
  const maxRetries = job.retryCount ?? 2;
  const retryIntervalMinutes = job.retryIntervalMinutes ?? 15;
  const attempt = opts?.retryAttempt ?? 1;

  // Brief synchronous state record & execution simulation
  let status: JobRun['status'] = 'Success';
  let outcome: Outcome;
  try {
    if (opts?.simulateFailure) {
      throw new Error(`Simulated failure on ${job.jobType} (Attempt ${attempt}/${maxRetries}). Next retry queued in ${retryIntervalMinutes} min.`);
    }
    const runner = RUNNERS[job.jobType];
    if (!runner) throw new Error(`No handler registered for job type ${job.jobType}`);
    outcome = runner(trigger);
  } catch (e) {
    status = 'Failed';
    outcome = { processed: 0, log: [`ERROR: ${e instanceof Error ? e.message : 'Unknown error'}`] };
    notifyOnce({
      title: `Scheduler job failed: ${job.name}`,
      message: outcome.log[0],
      type: 'Critical',
      route: '/scheduler?tab=alerts',
    });
  }

  const finished = new Date().toISOString();
  const run = createRecord(
    'job_runs',
    {
      jobId: job.id,
      startedAt: started,
      finishedAt: finished,
      status,
      recordsProcessed: outcome.processed,
      trigger,
      attempt,
      maxRetries,
      retryIntervalMinutes,
      alertAcknowledged: status === 'Success',
      log: outcome.log.join('\n'),
    },
    { system: trigger === 'Scheduled' },
  );

  const prevStatus = job.lastStatus;
  updateRecord(
    'jobs',
    job.id,
    {
      lastRunAt: finished,
      lastStatus: status,
      lastProcessedCount: outcome.processed,
      nextRunAt: nextRunFromCron(job.cron, new Date(), job.frequencyType),
    },
    {
      system: trigger === 'Scheduled',
      action: 'JOB_RUN',
      description: `Job "${job.name}" ${trigger.toLowerCase()} run ${status.toLowerCase()} (${outcome.processed} records, attempt ${attempt}/${maxRetries})`,
    },
  );

  if (prevStatus !== status) {
    createAuditLog({
      module: 'Scheduler Management',
      action: 'JOB_RUN',
      entityType: 'Scheduler Job',
      entityId: job.id,
      fieldChanged: 'lastStatus',
      oldValue: prevStatus,
      newValue: status,
      description: `Scheduler run ${run.id} for "${job.name}" finished with status ${status} (${outcome.processed} rows).`,
    });
  }

  return run;
}

/** Retry a failed execution log entry using the job's retry policy. */
export function retryFailedJobRun(runId: string): JobRun | undefined {
  const failed = getItem('job_runs', runId);
  if (!failed) return undefined;
  const job = getItem('jobs', failed.jobId);
  if (!job) return undefined;
  const nextAttempt = Math.min((failed.attempt ?? 1) + 1, Math.max(failed.maxRetries ?? 3, (failed.attempt ?? 1) + 1));
  updateRecord('job_runs', failed.id, { alertAcknowledged: true, alertAcknowledgedBy: getActor().name }, { silent: true });
  return runJob(job, 'Manual', { retryAttempt: nextAttempt });
}

export function acknowledgeJobAlert(runId: string): JobRun | undefined {
  const actor = getActor();
  const updated = updateRecord(
    'job_runs',
    runId,
    { alertAcknowledged: true, alertAcknowledgedBy: actor.name },
    {
      action: 'ACKNOWLEDGE_ALERT',
      description: `Acknowledged scheduler failure alert ${runId}`,
    },
  );
  return updated;
}
