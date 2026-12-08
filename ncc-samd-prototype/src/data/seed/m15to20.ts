import type {
  AuditLog,
  Branch,
  Collateral,
  Customer,
  Gateway,
  Job,
  JobRun,
  Loan,
  Reminder,
  Settlement,
  SettlementInstallment,
  User,
} from '../../types';
import { addDays, addMonths } from '../../utils/format';
import { seedId } from '../../utils/id';
import { base, isoAt, rel, TODAY } from './base';
import type { AuditEvent } from './operations';

const RESPONSES_SMS = [
  'Reply: Will deposit installment by Tuesday (simulated).',
  'Reply: Requesting branch officer call back tomorrow (simulated).',
  'Reply: Partial cheque submitted at counter (simulated).',
];
const RESPONSES_EMAIL = [
  'Replied via email: Requested settlement payoff statement (simulated).',
  'Replied via email: Confirmed receipt; scheduling meeting with RM (simulated).',
];
const RESPONSES_BOT = [
  'DTMF 1: Committed to pay overdue installment within 5 days (simulated).',
  'DTMF 2: Requested callback from Recovery Manager (simulated).',
];

export function enrichReminders(
  reminders: Reminder[],
  loans: Loan[],
  customers: Customer[],
  branches: Branch[],
  gateways: Gateway[],
): Reminder[] {
  const loanMap = new Map(loans.map((l) => [l.id, l]));
  const custMap = new Map(customers.map((c) => [c.id, c]));
  const branchMap = new Map(branches.map((b) => [b.id, b]));
  const gwByCh = new Map(gateways.filter((g) => g.status === 'Active').map((g) => [g.channel, g.name]));

  return reminders.map((r, idx) => {
    const loan = loanMap.get(r.loanId);
    const cust = custMap.get(r.customerId);
    const branch = loan ? branchMap.get(loan.branchId) : undefined;
    let status: Reminder['status'] = r.status;

    if (r.status === 'Delivered') {
      if (idx % 6 === 0 && r.channel !== 'SMS') status = 'Opened';
      else if (idx % 17 === 0) status = 'Pending';
    } else if (r.status === 'Sent' && idx % 5 === 0) {
      status = 'Pending';
    }

    const openedAt = status === 'Opened' ? new Date(new Date(r.sentAt).getTime() + 25 * 60_000).toISOString() : undefined;
    let borrowerResponse: string | undefined;
    let respondedAt: string | undefined;
    if ((status === 'Delivered' || status === 'Opened') && idx % 4 === 1) {
      borrowerResponse =
        r.channel === 'SMS'
          ? RESPONSES_SMS[idx % RESPONSES_SMS.length]
          : r.channel === 'Email'
            ? RESPONSES_EMAIL[idx % RESPONSES_EMAIL.length]
            : RESPONSES_BOT[idx % RESPONSES_BOT.length];
      respondedAt = new Date(new Date(r.sentAt).getTime() + 90 * 60_000).toISOString();
    }

    return {
      ...r,
      status,
      branchId: loan?.branchId,
      regionId: branch?.regionId,
      subject: r.channel === 'Email' ? `Payment Reminder – ${loan?.accountNo ?? r.loanId}` : `${r.channel} Recovery Reminder`,
      recipientAddress: r.channel === 'Email' ? cust?.email ?? 'borrower@mail.test' : cust?.phone ?? '01700-000000',
      gatewayName: gwByCh.get(r.channel) ?? `Simulated ${r.channel} Gateway`,
      openedAt,
      borrowerResponse,
      respondedAt,
      timelineAddedAt: idx % 15 === 0 ? r.sentAt : undefined,
    };
  });
}

export function buildSeedJobRuns(jobs: Job[]): JobRun[] {
  const out: JobRun[] = [];
  const cbsJob = jobs.find((j) => j.jobType === 'CBS_CMS_SYNC') ?? jobs[0];
  const dpdJob = jobs.find((j) => j.jobType === 'DPD_REFRESH') ?? jobs[0];
  const remJob = jobs.find((j) => j.jobType === 'REMINDER_DISPATCH') ?? jobs[0];

  const entries: { job: Job; hoursAgo: number; status: JobRun['status']; processed: number; trigger: JobRun['trigger']; attempt: number; ack: boolean; log: string }[] = [
    { job: cbsJob, hoursAgo: 4, status: 'Success', processed: 140, trigger: 'Scheduled', attempt: 1, ack: true, log: 'Simulated CBS/CMS incremental delta ingested: 140 live loan snapshots reconciled cleanly.' },
    { job: dpdJob, hoursAgo: 5, status: 'Success', processed: 150, trigger: 'Scheduled', attempt: 1, ack: true, log: 'Recalculated DPD & classification for 150 loan accounts against Global Parameter thresholds.' },
    { job: remJob, hoursAgo: 6, status: 'Failed', processed: 0, trigger: 'Scheduled', attempt: 2, ack: false, log: 'ERROR: Simulated SMS gateway timeout (504 Gateway Timeout) while dispatching batch; retry policy 3x/30m.' },
    { job: jobs[2] ?? dpdJob, hoursAgo: 10, status: 'Success', processed: 42, trigger: 'Scheduled', attempt: 1, ack: true, log: 'Checked 42 pending PTPs (3-day grace period). 4 expired PTP(s) marked Broken.' },
    { job: jobs[4] ?? dpdJob, hoursAgo: 14, status: 'Success', processed: 18, trigger: 'Scheduled', attempt: 1, ack: true, log: 'Reviewed 18 collateral insurance policies inside 60-day alert window.' },
    { job: jobs[5] ?? dpdJob, hoursAgo: 18, status: 'Success', processed: 11, trigger: 'Scheduled', attempt: 1, ack: true, log: 'Checked upcoming court hearings within 7 days; raised 3 reminders.' },
    { job: jobs[6] ?? dpdJob, hoursAgo: 24, status: 'Failed', processed: 0, trigger: 'Manual', attempt: 1, ack: false, log: 'ERROR: Simulated CBS staging lock contention on Compliance due-date check.' },
    { job: cbsJob, hoursAgo: 28, status: 'Success', processed: 140, trigger: 'Scheduled', attempt: 1, ack: true, log: 'Simulated CBS/CMS nightly sync: 138 valid rows, 2 warning checksums.' },
    { job: dpdJob, hoursAgo: 30, status: 'Success', processed: 150, trigger: 'Manual', attempt: 1, ack: true, log: 'Manual DPD & Classification recalculation verified.' },
    { job: remJob, hoursAgo: 36, status: 'Success', processed: 38, trigger: 'Scheduled', attempt: 1, ack: true, log: 'Dispatched 38 reminder notifications across SMS, Email & BOT Call (simulated).' },
    { job: jobs[2] ?? dpdJob, hoursAgo: 42, status: 'Success', processed: 45, trigger: 'Scheduled', attempt: 1, ack: true, log: 'PTP expiry check completed.' },
    { job: jobs[7] ?? cbsJob, hoursAgo: 48, status: 'Success', processed: 420, trigger: 'Manual', attempt: 1, ack: true, log: 'Simulated backup snapshot verified (420 core records).' },
  ];

  entries.forEach((e, i) => {
    const started = new Date(Date.now() - e.hoursAgo * 3600_000);
    out.push({
      ...base('job_runs', i + 1, Math.floor(e.hoursAgo / 24)),
      jobId: e.job.id,
      startedAt: started.toISOString(),
      finishedAt: new Date(started.getTime() + (e.status === 'Failed' ? 8400 : 3800)).toISOString(),
      status: e.status,
      recordsProcessed: e.processed,
      trigger: e.trigger,
      attempt: e.attempt,
      maxRetries: e.job.retryCount ?? 3,
      retryIntervalMinutes: e.job.retryIntervalMinutes ?? 15,
      alertAcknowledged: e.ack,
      log: e.log,
    });
  });

  return out;
}

function buildScheduleForExisting(s: Settlement, count: number, startDate: string): SettlementInstallment[] {
  const total = s.finalSettlementAmount ?? s.settlementAmount;
  const per = Math.round(total / count);
  let paidLeft = s.paidAmount;
  let allocated = 0;
  const rows: SettlementInstallment[] = [];
  for (let k = 1; k <= count; k++) {
    const amt = k === count ? Math.max(0, total - allocated) : per;
    allocated += amt;
    const paid = Math.min(amt, Math.max(0, paidLeft));
    paidLeft -= paid;
    const status: SettlementInstallment['status'] =
      paid >= amt - 1 ? 'Paid' : paid > 0 ? 'Partial' : addMonths(startDate, k - 1) < TODAY && s.status !== 'Settled' && s.status !== 'Rejected' ? 'Overdue' : 'Pending';
    rows.push({
      installmentNo: k,
      dueDate: addMonths(startDate, k - 1),
      amount: amt,
      paidAmount: paid,
      status,
      paidOn: status === 'Paid' ? addMonths(startDate, k - 1) : undefined,
    });
  }
  return rows;
}

export function enrichSettlements(
  settlements: Settlement[],
  loans: Loan[],
  collaterals: Collateral[],
): Settlement[] {
  const loanMap = new Map(loans.map((l) => [l.id, l]));
  const colsByLoan = new Map<string, Collateral[]>();
  collaterals.forEach((c) => {
    const arr = colsByLoan.get(c.loanId) ?? [];
    arr.push(c);
    colsByLoan.set(c.loanId, arr);
  });

  const enriched: Settlement[] = settlements.map((s, idx) => {
    const loan = loanMap.get(s.loanId)!;
    const cols = colsByLoan.get(s.loanId) ?? [];
    const colDesc = cols.length
      ? cols.map((c) => `${c.type}: ${c.description}`).join(' | ')
      : loan.collateralSummary || 'Unsecured / Personal Guarantee';

    const settlementType: 'NPL' | 'Write-Off' = loan.status === 'Written Off' || idx % 5 === 4 ? 'Write-Off' : 'NPL';
    const chargedInterest = Math.max(loan.interest, s.interestWaiver);
    const interestSuspense = loan.interestSuspense;
    const unappliedInterest = loan.unappliedInterest;
    const waivedChargedInterest = Math.min(chargedInterest, Math.round(s.interestWaiver * 0.75));
    const waivedUnappliedInterest = Math.min(unappliedInterest, Math.max(0, s.interestWaiver - waivedChargedInterest));
    const waivedInterestSuspense = Math.round(interestSuspense * 0.8);
    const costOfFund = Math.round(loan.principalOutstanding * 0.025);
    const legalCost = Math.round(loan.charges * 0.55);
    const auctionCost = idx % 3 === 0 ? 35_000 : 0;
    const miscCost = 10_000;
    const installmentCount = s.status === 'Settled' ? 2 : idx % 2 === 0 ? 4 : 6;
    const startDate = addDays(s.proposedDate, 14);
    const expiryDate = addMonths(startDate, installmentCount + 1);
    const gracePeriodMonths = 1;
    const interestRatePct = idx % 3 === 0 ? 0 : 6.5;
    const installmentAmount = Math.round(s.settlementAmount / installmentCount);

    return {
      ...s,
      settlementType,
      principalAmount: loan.principalOutstanding || Math.round(s.outstandingAtProposal * 0.72),
      chargedInterest,
      interestSuspense,
      unappliedInterest,
      waivedChargedInterest,
      waivedInterestSuspense,
      waivedUnappliedInterest,
      waivedInterest: waivedChargedInterest + waivedInterestSuspense + waivedUnappliedInterest,
      costOfFund,
      legalCost,
      auctionCost,
      miscCost,
      finalSettlementAmount: s.settlementAmount,
      startDate,
      expiryDate,
      gracePeriodMonths,
      interestRatePct,
      installmentCount,
      installmentAmount,
      collateralDescription: colDesc,
      assumptionsNote: 'OTS calculation; underlying loan balance updated only upon simulated recovery posting.',
      installmentSchedule: buildScheduleForExisting(s, installmentCount, startDate),
    };
  });

  // Add 2 Draft proposals (1 NPL + 1 Write-Off) on loans with no open settlement
  const takenLoans = new Set(enriched.map((s) => s.loanId));
  const nplDraftLoan = loans.find((l) => !takenLoans.has(l.id) && l.status === 'Active' && l.dpd >= 120);
  if (nplDraftLoan) {
    takenLoans.add(nplDraftLoan.id);
    const cols = colsByLoan.get(nplDraftLoan.id) ?? [];
    const colDesc = cols.length ? cols.map((c) => `${c.type}: ${c.description}`).join(' | ') : 'Unsecured / Guarantee';
    const waivedCharged = Math.round(nplDraftLoan.interest * 0.5);
    const waivedSuspense = Math.round(nplDraftLoan.interestSuspense * 0.75);
    const waivedUnapplied = Math.round(nplDraftLoan.unappliedInterest * 0.6);
    const costOfFund = Math.round(nplDraftLoan.principalOutstanding * 0.02);
    const legalCost = Math.round(nplDraftLoan.charges * 0.5);
    const miscCost = 10_000;
    const finalAmt = Math.max(0, nplDraftLoan.principalOutstanding + (nplDraftLoan.interest - waivedCharged) + (nplDraftLoan.unappliedInterest - waivedUnapplied) + costOfFund + legalCost + miscCost);
    const draftId = enriched.length + 1;
    const proposedDate = rel(-2);
    const startDate = addDays(proposedDate, 10);
    const count = 4;
    const draft1: Settlement = {
      ...base('settlements', draftId, 2),
      loanId: nplDraftLoan.id,
      settlementType: 'NPL',
      outstandingAtProposal: nplDraftLoan.outstanding,
      principalAmount: nplDraftLoan.principalOutstanding,
      chargedInterest: nplDraftLoan.interest,
      interestSuspense: nplDraftLoan.interestSuspense,
      unappliedInterest: nplDraftLoan.unappliedInterest,
      waivedChargedInterest: waivedCharged,
      waivedInterestSuspense: waivedSuspense,
      waivedUnappliedInterest: waivedUnapplied,
      waivedInterest: waivedCharged + waivedSuspense + waivedUnapplied,
      interestWaiver: waivedCharged + waivedUnapplied,
      penaltyWaiver: Math.round(nplDraftLoan.penalInterest + nplDraftLoan.charges),
      costOfFund,
      legalCost,
      auctionCost: 0,
      miscCost,
      finalSettlementAmount: finalAmt,
      settlementAmount: finalAmt,
      paidAmount: 0,
      proposedDate,
      startDate,
      expiryDate: addMonths(startDate, count + 1),
      gracePeriodMonths: 1,
      interestRatePct: 0,
      installmentCount: count,
      installmentAmount: Math.round(finalAmt / count),
      collateralDescription: colDesc,
      assumptionsNote: 'Draft proposal saved by RM; original loan balance remains unaffected.',
      status: 'Draft',
      justification: 'Draft NPL exit compromise awaiting borrower confirmation letter.',
    };
    draft1.installmentSchedule = buildScheduleForExisting(draft1, count, startDate);
    enriched.push(draft1);
  }

  const woDraftLoan = loans.find((l) => !takenLoans.has(l.id) && l.status === 'Written Off');
  if (woDraftLoan) {
    const waivedCharged = Math.round(woDraftLoan.interest * 0.7);
    const waivedSuspense = Math.round(woDraftLoan.interestSuspense * 0.9);
    const waivedUnapplied = Math.round(woDraftLoan.unappliedInterest * 0.8);
    const costOfFund = Math.round(woDraftLoan.principalOutstanding * 0.02);
    const legalCost = 25_000;
    const miscCost = 8_000;
    const finalAmt = Math.max(0, woDraftLoan.principalOutstanding + (woDraftLoan.interest - waivedCharged) + (woDraftLoan.unappliedInterest - waivedUnapplied) + costOfFund + legalCost + miscCost);
    const draftId = enriched.length + 1;
    const proposedDate = rel(-1);
    const startDate = addDays(proposedDate, 14);
    const count = 3;
    const draft2: Settlement = {
      ...base('settlements', draftId, 1),
      loanId: woDraftLoan.id,
      settlementType: 'Write-Off',
      outstandingAtProposal: woDraftLoan.outstanding || woDraftLoan.totalClaim,
      principalAmount: woDraftLoan.principalOutstanding,
      chargedInterest: woDraftLoan.interest,
      interestSuspense: woDraftLoan.interestSuspense,
      unappliedInterest: woDraftLoan.unappliedInterest,
      waivedChargedInterest: waivedCharged,
      waivedInterestSuspense: waivedSuspense,
      waivedUnappliedInterest: waivedUnapplied,
      waivedInterest: waivedCharged + waivedSuspense + waivedUnapplied,
      interestWaiver: waivedCharged + waivedUnapplied,
      penaltyWaiver: Math.round(woDraftLoan.penalInterest + woDraftLoan.charges),
      costOfFund,
      legalCost,
      auctionCost: 0,
      miscCost,
      finalSettlementAmount: finalAmt,
      settlementAmount: finalAmt,
      paidAmount: 0,
      proposedDate,
      startDate,
      expiryDate: addMonths(startDate, count),
      gracePeriodMonths: 0,
      interestRatePct: 0,
      installmentCount: count,
      installmentAmount: Math.round(finalAmt / count),
      collateralDescription: woDraftLoan.collateralSummary || 'Written-off recovery compromise',
      assumptionsNote: 'Draft Write-Off settlement proposal; ledger balances unchanged.',
      status: 'Draft',
      justification: 'Write-Off recovery settlement draft prepared from guarantor discussion.',
    };
    draft2.installmentSchedule = buildScheduleForExisting(draft2, count, startDate);
    enriched.push(draft2);
  }

  return enriched;
}

export function buildExtraAuditEvents(users: User[], jobs: Job[]): AuditEvent[] {
  const at = (daysAgo: number, hh: number, mm = 0) => isoAt(addDays(TODAY, -daysAgo), hh, mm);
  const events: AuditEvent[] = [];

  // Logout & Failed login events
  events.push({
    at: at(1, 18, 5),
    userId: users[1].id,
    module: 'User Login & Authentication',
    action: 'LOGOUT',
    entityType: 'Session',
    entityId: seedId('sessions', 2),
    description: `${users[1].name} signed out cleanly`,
  });
  events.push({
    at: at(2, 9, 14),
    userId: users[11].id,
    module: 'User Login & Authentication',
    action: 'LOGIN_FAILED',
    entityType: 'User',
    entityId: users[11].id,
    description: `Failed login attempt for ${users[11].username} (invalid sample credentials)`,
    before: { failedAttempts: 3 },
    after: { failedAttempts: 4 },
  });
  events.push({
    at: at(4, 14, 22),
    userId: users[3].id,
    module: 'User Login & Authentication',
    action: 'LOGIN_FAILED',
    entityType: 'User',
    entityId: users[3].id,
    description: `Single failed login attempt for ${users[3].username}`,
    before: { failedAttempts: 0 },
    after: { failedAttempts: 1 },
  });

  // Read / inspection events for sensitive modules
  events.push({
    at: at(1, 11, 30),
    userId: users[10].id,
    module: 'Centralized Audit Log',
    action: 'READ',
    entityType: 'Audit Trail',
    entityId: 'AUD-EXTRACT-01',
    description: `${users[10].name} inspected compliance & audit trail report`,
    after: { recordView: 'Viewed / Exported' },
  });
  events.push({
    at: at(2, 15, 45),
    userId: users[1].id,
    module: 'Write-Off Management',
    action: 'READ',
    entityType: 'Write-Off',
    entityId: seedId('write_offs', 1),
    description: `${users[1].name} opened confidential write-off dossier`,
    after: { recordView: 'Viewed' },
  });

  // Scheduler execution events
  events.push({
    at: at(0, 1, 5),
    userId: 'SYSTEM',
    module: 'Scheduler Management',
    action: 'JOB_RUN',
    entityType: 'Scheduler Job',
    entityId: jobs[0]?.id ?? seedId('jobs', 1),
    description: `Scheduled CBS/CMS Incremental Sync finished (140 accounts reconciled)`,
    before: { lastStatus: 'Never' },
    after: { lastStatus: 'Success' },
  });
  events.push({
    at: at(0, 9, 32),
    userId: 'SYSTEM',
    module: 'Scheduler Management',
    action: 'JOB_RUN',
    entityType: 'Scheduler Job',
    entityId: jobs[3]?.id ?? seedId('jobs', 4),
    description: `Automated Reminder Dispatch encountered simulated gateway timeout`,
    before: { lastStatus: 'Success' },
    after: { lastStatus: 'Failed' },
  });

  // Communication dispatch events
  events.push({
    at: at(1, 10, 15),
    userId: users[1].id,
    module: 'Reminder History & Monitoring',
    action: 'COMM_DISPATCH',
    entityType: 'Reminder Batch',
    entityId: seedId('templates', 1),
    description: 'Simulated SMS reminder batch dispatched (14 delivered, 1 failed)',
    before: { remindersDispatched: '0' },
    after: { remindersDispatched: '15' },
  });

  // Config change events
  events.push({
    at: at(14, 16, 12),
    userId: users[0].id,
    module: 'Global Parameter Definition',
    action: 'CONFIG_CHANGE',
    entityType: 'Parameter',
    entityId: seedId('parameters', 19),
    description: 'Parameter VISIT_GEOFENCE_M updated from 150m to 200m',
    before: { value: '150' },
    after: { value: '200' },
  });

  return events;
}

function formatDiffObject(obj: unknown): { field?: string; val: string } {
  if (!obj || typeof obj !== 'object') return { val: obj === undefined || obj === null ? '' : String(obj) };
  const entries = Object.entries(obj as Record<string, unknown>);
  if (!entries.length) return { val: '' };
  if (entries.length === 1) return { field: entries[0][0], val: String(entries[0][1] ?? '') };
  return {
    field: entries.slice(0, 2).map(([k]) => k).join(', '),
    val: entries.slice(0, 3).map(([k, v]) => `${k}: ${String(v ?? '')}`).join(' | '),
  };
}

export function applyAuditFieldDiff(entry: AuditLog): AuditLog {
  if (entry.fieldChanged) return entry;
  const b = formatDiffObject(entry.before);
  const a = formatDiffObject(entry.after);
  const fieldChanged = a.field || b.field || (entry.action === 'CREATE' ? 'record' : entry.action === 'DELETE' ? 'record' : 'status');
  const oldValue = b.val || (entry.action === 'CREATE' ? '' : '—');
  const newValue = a.val || (entry.action === 'DELETE' ? '(deleted)' : entry.action);
  return {
    ...entry,
    fieldChanged,
    oldValue,
    newValue,
  };
}
