/**
 * Seed data for Module 3 (RM Performance) and Module 4 (PTP & Call Management).
 * Runs after the core, operations and monitoring seeds: it enriches the existing PTPs, calls and visits and builds the
 * new collections (call schedules, tasks, allocations, incentives, escalations, attachments). It uses its own rng so the
 * earlier seed sequences are not disturbed. All data is fictional.
 */
import type {
  Allocation,
  Attachment,
  Branch,
  CallLog,
  CallSchedule,
  Collateral,
  Customer,
  DpdSnapshot,
  EarlyWarning,
  Escalation,
  Incentive,
  IncentiveConfig,
  LegalCase,
  Loan,
  Ptp,
  Recovery,
  RecoveryManager,
  RmTask,
  TaskCategory,
  TaskPriority,
  User,
  Visit,
} from '../../types';
import { addDays, monthKey } from '../../utils/format';
import { base, baseOn, isoAt, rel, TODAY } from './base';
import { createRng } from './rng';
import type { AuditEvent } from './operations';
import {
  CALL_PURPOSES,
  DEFAULT_INCENTIVE_RATES,
  SLA_DAYS,
  VISIT_PURPOSES,
  calculateIncentive,
  detectEscalations,
  distanceM,
  fixAt,
  visitTarget,
  type RmData,
} from '../../services/rmEngine';

export interface RmWorkInput {
  loans: Loan[];
  customers: Customer[];
  rms: RecoveryManager[];
  users: User[];
  branches: Branch[];
  ptps: Ptp[];
  calls: CallLog[];
  visits: Visit[];
  recoveries: Recovery[];
  collaterals: Collateral[];
  legal: LegalCase[];
  history: DpdSnapshot[];
  warnings: EarlyWarning[];
  headUserId: string;
  geofenceM: number;
}

export interface RmWorkOutput {
  ptps: Ptp[];
  calls: CallLog[];
  visits: Visit[];
  call_schedules: CallSchedule[];
  rm_tasks: RmTask[];
  allocations: Allocation[];
  incentive_configs: IncentiveConfig[];
  incentives: Incentive[];
  escalations: Escalation[];
  attachments: Attachment[];
  auditEvents: AuditEvent[];
}

const SENTIMENT_BY_OUTCOME: Record<string, CallLog['sentiment'][]> = {
  Commitment: ['Cooperative', 'Cooperative', 'Neutral'],
  'Callback Requested': ['Neutral', 'Cooperative', 'Distressed'],
  'No Response': [undefined],
  Refused: ['Hostile', 'Evasive', 'Evasive'],
  'Wrong Number': [undefined],
  Other: ['Neutral', 'Evasive', 'Distressed'],
};

const monthStart = (offset: number): string => {
  const d = new Date(`${TODAY}T00:00:00`);
  const m = new Date(d.getFullYear(), d.getMonth() - offset, 1);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-01`;
};
const monthEnd = (offset: number): string => addDays(monthStart(offset - 1), -1);

export function buildRmWork(input: RmWorkInput): RmWorkOutput {
  const rng = createRng(4242);
  const { loans, customers, rms, users, branches, ptps, calls, visits, recoveries } = input;
  const events: AuditEvent[] = [];
  const ev = (at: string, userId: string, module: string, action: string, entityType: string, entityId: string, description: string, before?: unknown, after?: unknown) => events.push({ at, userId, module, action, entityType, entityId, description, before, after });
  const loanById = new Map(loans.map((l) => [l.id, l]));
  const custById = new Map(customers.map((c) => [c.id, c]));
  const branchById = new Map(branches.map((b) => [b.id, b]));
  const rmById = new Map(rms.map((r) => [r.id, r]));
  const rmUserOf = (rmId: string) => rmById.get(rmId)?.userId ?? 'SYSTEM';
  const supOf = (rmId: string) => rmById.get(rmId)?.supervisorId ?? input.headUserId;
  const acct = (loanId: string) => loanById.get(loanId)?.accountNo ?? loanId;
  const who = (loanId: string) => custById.get(loanById.get(loanId)?.customerId ?? '')?.name ?? '';
  const live = (l: Loan) => l.status === 'Active' || l.status === 'Rescheduled' || l.status === 'In Litigation';
  const pool = loans.filter((l) => live(l) && l.dpd > 0 && rmById.get(l.rmId)?.status === 'Active');
  const activeRms = rms.filter((r) => r.status === 'Active');
  const dayOf = (iso: string) => iso.slice(0, 10);

  /* -------------------------------- PTP enrichment -------------------------------- */
  const commitmentCalls = calls.filter((c) => c.outcome === 'Commitment');
  const usedCalls = new Set<string>();
  ptps.forEach((p, i) => {
    const conf: Ptp['confidence'] = p.status === 'Kept' ? rng.pick(['High', 'High', 'Medium'] as const) : p.status === 'Broken' ? rng.pick(['Low', 'Low', 'Medium'] as const) : rng.pick(['High', 'Medium', 'Medium', 'Low'] as const);
    p.confidence = conf;
    p.sentiment = p.status === 'Broken' ? rng.pick(['Evasive', 'Hostile', 'Distressed'] as const) : p.status === 'Kept' ? rng.pick(['Cooperative', 'Cooperative', 'Neutral'] as const) : rng.pick(['Cooperative', 'Neutral', 'Distressed', 'Evasive'] as const);
    p.rescheduleCount = p.status === 'Rescheduled' ? 1 : 0;
    p.originalDate = p.status === 'Rescheduled' ? addDays(p.promisedDate, -rng.int(3, 9)) : p.promisedDate;
    if (i % 3 === 0) {
      const created = dayOf(p.createdAt);
      const call = commitmentCalls.find((c) => c.loanId === p.loanId && !usedCalls.has(c.id) && dayOf(c.callDate) <= created && dayOf(c.callDate) >= addDays(created, -14));
      if (call) {
        usedCalls.add(call.id);
        p.callId = call.id;
        call.ptpId = p.id;
      }
    }
  });

  /* -------------------------------- call enrichment -------------------------------- */
  calls.forEach((c) => {
    const opts = SENTIMENT_BY_OUTCOME[c.outcome] ?? [undefined];
    c.sentiment = opts[Math.floor(rng.next() * opts.length)];
    if (c.outcome === 'Callback Requested' && !c.nextActionDate) c.nextActionDate = addDays(dayOf(c.callDate), rng.int(1, 4));
  });

  /* -------------------------------- visit enrichment -------------------------------- */
  const radius = input.geofenceM;
  const MET = new Set(['Borrower met, commitment obtained', 'Borrower met, no commitment']);
  const enrichVisit = (v: Visit) => {
    const loan = loanById.get(v.loanId);
    const t = visitTarget(loan ? branchById.get(loan.branchId) : undefined, loan?.customerId ?? v.loanId);
    v.targetLat = t.lat;
    v.targetLng = t.lng;
    v.radiusM = radius;
    v.visitTime = `${String(rng.int(9, 16)).padStart(2, '0')}:${rng.pick(['00', '15', '30', '45'])}`;
    if (v.status === 'Completed') {
      v.borrowerMet = MET.has(v.outcome);
      v.completedAt = isoAt(v.visitDate, Number(v.visitTime.slice(0, 2)) + 1 > 18 ? 18 : Number(v.visitTime.slice(0, 2)) + 1, rng.int(0, 59));
      const checkedIn = v.gpsVerified || rng.chance(0.55);
      if (checkedIn) {
        const inside = v.gpsVerified;
        const meters = inside ? rng.int(12, Math.round(radius * 0.85)) : rng.int(Math.round(radius * 1.4), Math.round(radius * 4));
        const fix = fixAt(t, meters, rng.int(0, 359));
        v.gpsLat = fix.lat;
        v.gpsLng = fix.lng;
        v.distanceM = distanceM(fix.lat, fix.lng, t.lat, t.lng);
        v.geofence = v.distanceM <= radius ? 'Inside' : 'Outside';
        v.gpsVerified = v.geofence === 'Inside';
        v.flagged = v.geofence === 'Outside';
      } else {
        v.geofence = 'Not captured';
        v.gpsVerified = false;
      }
    } else if (v.status === 'Missed') {
      v.borrowerMet = false;
      v.geofence = 'Not captured';
      v.gpsVerified = false;
      v.statusReason = rng.pick(['RM on leave', 'Borrower travelling', 'Road closure / hartal', 'Re-planned due to higher priority account']);
    } else {
      v.geofence = 'Not captured';
    }
  };
  visits.forEach(enrichVisit);

  // extra planned visits: some today / tomorrow, some overdue (planned in the past and not yet recorded)
  const visitPool = pool.filter((l) => l.dpd >= 30);
  const newVisits: Visit[] = [];
  const planned: [number, number][] = [[0, 0], [0, 1], [0, 2], [1, 3], [1, 4], [2, 5], [-1, 6], [-2, 7], [-3, 8], [-5, 9]];
  planned.forEach(([off, k], idx) => {
    const loan = visitPool[(k * 11 + 5) % visitPool.length];
    const date = rel(off);
    const v: Visit = {
      ...baseOn('visits', visits.length + idx + 1, addDays(date, -rng.int(1, 4)), rmUserOf(loan.rmId), 11),
      loanId: loan.id,
      rmId: loan.rmId,
      visitDate: date,
      purpose: VISIT_PURPOSES[(idx * 2) % VISIT_PURPOSES.length],
      outcome: 'Scheduled',
      notes: 'Visit planned by RM.',
      gpsVerified: false,
      status: 'Planned',
    };
    enrichVisit(v);
    newVisits.push(v);
  });
  const allVisits = [...visits, ...newVisits];
  allVisits.forEach((v) => {
    const u = rmUserOf(v.rmId);
    ev(v.createdAt, u, 'RM Performance', 'VISIT_SCHEDULED', 'Visit', v.id, `Visit scheduled for ${acct(v.loanId)} (${who(v.loanId)}) on ${v.visitDate} ${v.visitTime ?? ''}`.trim());
    if (v.status === 'Completed' && v.completedAt) {
      ev(v.completedAt, u, 'RM Performance', v.geofence === 'Outside' ? 'VISIT_COMPLETED_OUTSIDE_RADIUS' : 'VISIT_COMPLETED', 'Visit', v.id, `Visit ${v.id} to ${acct(v.loanId)} completed – ${v.outcome}. Geofence: ${v.geofence}${v.distanceM !== undefined ? ` (${v.distanceM} m, allowed ${radius} m)` : ''}`);
    }
    if (v.status === 'Missed') ev(isoAt(addDays(v.visitDate, 1), 9, 20), u, 'RM Performance', 'VISIT_MISSED', 'Visit', v.id, `Visit ${v.id} marked missed: ${v.statusReason}`);
  });

  /* -------------------------------- call schedules -------------------------------- */
  const callPool = pool;
  const schedules: CallSchedule[] = [];
  const addSchedule = (loan: Loan, when: string, status: CallSchedule['status'], extra: Partial<CallSchedule> = {}) => {
    const back = addDays(dayOf(when), -rng.int(1, 5));
    const createdOn = back > TODAY ? TODAY : back;
    const s: CallSchedule = {
      ...baseOn('call_schedules', schedules.length + 1, createdOn, rmUserOf(loan.rmId), 9),
      loanId: loan.id,
      rmId: loan.rmId,
      scheduledFor: when,
      purpose: CALL_PURPOSES[schedules.length % CALL_PURPOSES.length],
      priority: loan.dpd >= 90 ? 'High' : loan.dpd >= 30 ? 'Medium' : 'Low',
      status,
      notes: '',
      rescheduleCount: 0,
      ...extra,
    };
    schedules.push(s);
    ev(s.createdAt, rmUserOf(loan.rmId), 'PTP & Call Management', 'CALL_SCHEDULED', 'Call Schedule', s.id, `Call scheduled for ${loan.accountNo} (${who(loan.id)}) at ${new Date(when).toLocaleString('en-GB')}`);
    return s;
  };
  // completed schedules linked to existing calls
  calls.slice(0, 60).forEach((c, i) => {
    if (i % 4 !== 0) return;
    const loan = loanById.get(c.loanId);
    if (!loan) return;
    const s = addSchedule(loan, c.callDate, 'Completed', { callId: c.id, purpose: CALL_PURPOSES[i % CALL_PURPOSES.length] });
    c.scheduleId = s.id;
    ev(c.callDate, rmUserOf(c.rmId), 'PTP & Call Management', 'CALL_SCHEDULE_COMPLETED', 'Call Schedule', s.id, `Scheduled call ${s.id} completed – ${c.outcome} (${c.id})`);
  });
  // follow-ups for callbacks requested on recent calls
  calls
    .filter((c) => c.outcome === 'Callback Requested' && c.nextActionDate && c.nextActionDate >= addDays(TODAY, -3))
    .slice(0, 12)
    .forEach((c) => {
      const loan = loanById.get(c.loanId);
      if (!loan || !live(loan)) return;
      const when = isoAt(c.nextActionDate!, rng.int(9, 16), rng.pick([0, 30]));
      addSchedule(loan, when, 'Scheduled', { purpose: 'Callback requested by borrower', priority: 'High', notes: `Follow-up to call ${c.id}` });
    });
  // today's and upcoming calls
  for (let k = 0; k < 34; k++) {
    const loan = callPool[(k * 13 + 7) % callPool.length];
    const off = k < 8 ? 0 : k < 22 ? rng.int(1, 3) : rng.int(2, 9);
    const when = isoAt(rel(off), rng.int(9, 17), rng.pick([0, 15, 30, 45]));
    addSchedule(loan, when, 'Scheduled');
  }
  // overdue (past, never made), missed and cancelled
  for (let k = 0; k < 7; k++) addSchedule(callPool[(k * 17 + 2) % callPool.length], isoAt(rel(-rng.int(1, 4)), rng.int(9, 16), 0), 'Scheduled');
  for (let k = 0; k < 7; k++) {
    const s = addSchedule(callPool[(k * 19 + 4) % callPool.length], isoAt(rel(-rng.int(3, 20)), rng.int(9, 16), 30), 'Missed', { notes: 'Missed: RM was in the field' });
    ev(isoAt(addDays(dayOf(s.scheduledFor), 0), 18, 0), rmUserOf(s.rmId), 'PTP & Call Management', 'CALL_SCHEDULE_MISSED', 'Call Schedule', s.id, `Scheduled call ${s.id} on ${acct(s.loanId)} missed`);
  }
  for (let k = 0; k < 5; k++) {
    const s = addSchedule(callPool[(k * 23 + 9) % callPool.length], isoAt(rel(-rng.int(1, 12)), rng.int(9, 16), 0), 'Cancelled', { notes: 'Cancelled: borrower already paid' });
    ev(isoAt(dayOf(s.scheduledFor), 8, 30), rmUserOf(s.rmId), 'PTP & Call Management', 'CALL_SCHEDULE_CANCELLED', 'Call Schedule', s.id, `Scheduled call ${s.id} on ${acct(s.loanId)} cancelled: borrower already paid`);
  }
  const schedById = new Map(schedules.map((s) => [s.callId ?? '', s]));
  calls.forEach((c) => {
    const s = schedById.get(c.id);
    if (s) c.scheduleId = s.id;
  });

  /* -------------------------------- call recordings (metadata only) -------------------------------- */
  const attachments: Attachment[] = [];
  calls
    .filter((c) => c.durationSec > 120)
    .slice(0, 14)
    .forEach((c, i) => {
      const a: Attachment = {
        ...baseOn('attachments', i + 1, dayOf(c.callDate), rmUserOf(c.rmId), 12),
        ownerType: 'call',
        ownerId: c.id,
        fileName: `call-recording-${acct(c.loanId).slice(-6)}-${dayOf(c.callDate)}.mp3`,
        mimeType: 'audio/mpeg',
        sizeKb: Math.round(c.durationSec * 16),
        kind: 'audio',
        contentStored: false,
        note: 'recording – file details only.',
        uploadedByName: rmById.get(c.rmId)?.name ?? 'RM',
      };
      attachments.push(a);
      c.attachmentId = a.id;
    });

  /* -------------------------------- tasks -------------------------------- */
  const tasks: RmTask[] = [];
  const TASK_TEMPLATES: { cat: TaskCategory; title: (a: string, n: string) => string; desc: string }[] = [
    { cat: 'Call', title: (_a, n) => `Call ${n} – overdue follow-up`, desc: 'Contact the borrower, confirm the reason for non-payment and obtain a firm commitment.' },
    { cat: 'Field visit', title: (a) => `Field visit – ${a}`, desc: 'Visit the borrower premises, verify business activity and record GPS check-in.' },
    { cat: 'PTP follow-up', title: (a) => `Follow up pending PTP – ${a}`, desc: 'Confirm whether the promised payment arrived; record the payment or mark the promise broken.' },
    { cat: 'Collateral', title: (a) => `Verify collateral – ${a}`, desc: 'Check the condition and occupancy of the mortgaged property.' },
    { cat: 'Legal follow-up', title: (a) => `Collect legal documents – ${a}`, desc: 'Obtain supporting documents requested by the panel lawyer.' },
    { cat: 'Documentation', title: (a) => `Update borrower contact details – ${a}`, desc: 'Collect and update a valid mobile number and address from the branch.' },
    { cat: 'Other', title: (a) => `Prepare recovery note – ${a}`, desc: 'Prepare a short status note for the supervisor review.' },
  ];
  const addTask = (loan: Loan, o: { status: RmTask['status']; due: string; created: string; priority: TaskPriority; tpl: number; source?: RmTask['source']; key?: string; reason?: string }) => {
    const t = TASK_TEMPLATES[o.tpl % TASK_TEMPLATES.length];
    const done = o.status === 'Completed' || o.status === 'Cancelled';
    const task: RmTask = {
      ...baseOn('rm_tasks', tasks.length + 1, o.created, supOf(loan.rmId), 10),
      title: t.title(loan.accountNo, who(loan.id) || loan.accountNo),
      description: t.desc,
      rmId: loan.rmId,
      loanId: loan.id,
      category: t.cat,
      priority: o.priority,
      dueDate: o.due,
      status: o.status,
      source: o.source ?? 'Manual',
      suggestionKey: o.key,
      reason: o.reason,
      assignedByName: users.find((u) => u.id === supOf(loan.rmId))?.name ?? 'Supervisor',
      completedAt: done ? isoAt(o.status === 'Completed' ? (o.due < TODAY ? o.due : TODAY) : o.created, 16, 10) : undefined,
      completionNotes: done ? (o.status === 'Completed' ? rng.pick(['Spoke to borrower; promise recorded.', 'Done – borrower met and notice handed over.', 'Verified; no change in status.', 'Documents collected from branch.']) : 'Cancelled: account regularised by the borrower.') : undefined,
    };
    tasks.push(task);
    ev(task.createdAt, task.createdBy ?? 'SYSTEM', 'RM Performance', task.source === 'Suggested' ? 'TASK_CREATED_FROM_SUGGESTION' : 'TASK_CREATED', 'RM Task', task.id, `Task "${task.title}" assigned to ${rmById.get(task.rmId)?.name} (${task.priority}, due ${task.dueDate})`);
    if (done && task.completedAt) ev(task.completedAt, rmUserOf(task.rmId), 'RM Performance', `TASK_${task.status.toUpperCase()}`, 'RM Task', task.id, `Task "${task.title}" → ${task.status}: ${task.completionNotes}`);
    return task;
  };
  const PRI: TaskPriority[] = ['Medium', 'High', 'Low', 'Critical', 'Medium', 'High'];
  for (let k = 0; k < 96; k++) {
    const loan = pool[(k * 7 + 3) % pool.length];
    const slot = k % 12;
    const tpl = k % TASK_TEMPLATES.length;
    const priority = PRI[(k + (loan.dpd >= 180 ? 3 : 0)) % PRI.length];
    if (slot <= 3) addTask(loan, { status: 'Completed', due: rel(-rng.int(1, 40)), created: rel(-rng.int(8, 60)), priority, tpl });
    else if (slot === 4) addTask(loan, { status: 'Cancelled', due: rel(-rng.int(1, 15)), created: rel(-rng.int(10, 40)), priority, tpl });
    else if (slot <= 6) addTask(loan, { status: 'Open', due: rel(rng.int(0, 10)), created: rel(-rng.int(0, 6)), priority, tpl });
    else if (slot === 7) addTask(loan, { status: 'In Progress', due: rel(rng.int(0, 6)), created: rel(-rng.int(1, 9)), priority, tpl });
    else if (slot === 8) addTask(loan, { status: 'Open', due: rel(-rng.int(1, 12)), created: rel(-rng.int(10, 25)), priority, tpl }); // overdue
    else if (slot === 9) addTask(loan, { status: 'In Progress', due: rel(-rng.int(1, 5)), created: rel(-rng.int(6, 14)), priority, tpl }); // overdue
    else addTask(loan, { status: 'Open', due: rel(rng.int(1, 14)), created: rel(-rng.int(0, 4)), priority, tpl, source: 'Suggested', key: `SEED:${loan.id}:${tpl}`, reason: `DPD ${loan.dpd} – ${loan.classification}` });
  }

  /* -------------------------------- allocations -------------------------------- */
  const allocations: Allocation[] = [];
  const addAlloc = (loan: Loan, o: { from?: string; at: string; method: Allocation['method']; reason: string; by: string; batchId?: string; score?: number; criteria?: string; moved?: number }) => {
    const a: Allocation = {
      ...baseOn('allocations', allocations.length + 1, o.at, o.by, 11),
      loanId: loan.id,
      fromRmId: o.from,
      toRmId: loan.rmId,
      method: o.method,
      reason: o.reason,
      allocatedByName: users.find((u) => u.id === o.by)?.name ?? 'Head Office',
      batchId: o.batchId,
      score: o.score,
      criteria: o.criteria,
      movedOpenItems: o.moved ?? 0,
    };
    allocations.push(a);
    const toName = rmById.get(loan.rmId)?.name;
    const fromName = o.from ? rmById.get(o.from)?.name : undefined;
    ev(a.createdAt, o.by, 'RM Performance', o.method === 'Automatic' ? 'ALLOCATION_AUTO' : o.method === 'Reassignment' ? 'ALLOCATION_REASSIGN' : 'ALLOCATION_MANUAL', 'Account Allocation', a.id, `${loan.accountNo} (${who(loan.id)}): ${fromName ?? 'unassigned'} → ${toName} [${o.method}]`);
    return a;
  };
  const sample = loans.filter((l) => live(l) && rmById.get(l.rmId)?.status === 'Active');
  const reasons = ['Portfolio rebalancing between RMs', 'Borrower relocated to a different district', 'RM on extended leave – cover arrangement', 'Specialist RM for legal-stage accounts', 'Workload equalisation after new NPL inflow'];
  for (let k = 0; k < 40; k++) {
    const loan = sample[(k * 9 + 1) % sample.length];
    addAlloc(loan, { at: rel(-rng.int(120, 330)), method: 'Manual', reason: 'Initial portfolio assignment', by: input.headUserId });
  }
  for (let k = 0; k < 16; k++) {
    const loan = sample[(k * 11 + 4) % sample.length];
    const from = activeRms.find((r) => r.id !== loan.rmId && r.regionId === rmById.get(loan.rmId)?.regionId) ?? activeRms.find((r) => r.id !== loan.rmId);
    addAlloc(loan, { from: from?.id, at: rel(-rng.int(5, 110)), method: 'Reassignment', reason: reasons[k % reasons.length], by: supOf(loan.rmId), moved: rng.int(0, 3) });
  }
  [[6, 21], [6, 52], [5, 87]].forEach(([n, ago], b) => {
    const batch = `ALB-SEED-${b + 1}`;
    for (let k = 0; k < n; k++) {
      const loan = sample[(b * 29 + k * 5 + 17) % sample.length];
      const from = activeRms.find((r) => r.id !== loan.rmId);
      addAlloc(loan, { from: from?.id, at: rel(-ago), method: 'Automatic', reason: 'Simulated automatic allocation', by: input.headUserId, batchId: batch, score: rng.int(58, 93), criteria: 'Weights – geography 25, borrower type 15, product 10, DPD bucket 15, workload 20, effectiveness 15; margin 4', moved: rng.int(0, 2) });
    }
    ev(isoAt(rel(-ago), 11, 30), input.headUserId, 'RM Performance', 'AUTO_ALLOCATION', 'Account Allocation', batch, `Simulated automatic allocation applied: ${n} account(s) moved`);
  });

  /* -------------------------------- incentives -------------------------------- */
  const cfg: IncentiveConfig = {
    ...base('incentive_configs', 1, 90),
    name: 'incentive scheme (configurable prototype assumption)',
    ...DEFAULT_INCENTIVE_RATES,
    effectiveFrom: monthStart(6),
    status: 'Active',
    remarks: 'Illustrative rates for the prototype only – not an NCC Bank policy.',
  };
  ev(cfg.createdAt, input.headUserId, 'RM Performance', 'INCENTIVE_RATES_CHANGED', 'Incentive Configuration', cfg.id, 'incentive rates configured – prototype assumption');
  const dataForIncentive = { recoveries, history: input.history, loans } as Pick<RmData, 'recoveries' | 'history' | 'loans'>;
  const incentives: Incentive[] = [];
  const periods = [3, 2, 1, 0];
  periods.forEach((off) => {
    const period = monthKey(monthStart(off));
    activeRms.forEach((rm, idx) => {
      const calc = calculateIncentive(rm, period, DEFAULT_INCENTIVE_RATES, dataForIncentive);
      if (calc.recoveryAmount <= 0) return;
      const calcAt = off === 0 ? new Date().toISOString() : isoAt(addDays(monthEnd(off), 2), 10, 0);
      let status: Incentive['status'] = 'Calculated';
      if (off === 3) status = 'Paid';
      else if (off === 2) status = idx % 3 === 2 ? 'Approved' : 'Paid';
      else if (off === 1) status = idx % 3 === 0 ? 'Calculated' : idx % 3 === 1 ? 'Pending Approval' : 'Approved';
      const rec: Incentive = {
        ...baseOn('incentives', incentives.length + 1, off === 0 ? TODAY : dayOf(calcAt), input.headUserId, 10),
        rmId: rm.id,
        period,
        configId: cfg.id,
        ...calc,
        rates: { ...DEFAULT_INCENTIVE_RATES },
        status,
        calculatedAt: calcAt,
      };
      const submittedAt = isoAt(addDays(dayOf(calcAt), 1), 11, 0);
      const approvedAt = isoAt(addDays(dayOf(calcAt), 3), 15, 0);
      const paidAt = isoAt(addDays(dayOf(calcAt), 6), 12, 0);
      if (status !== 'Calculated') rec.submittedAt = submittedAt;
      if (status === 'Approved' || status === 'Paid') {
        rec.approvedAt = approvedAt;
        rec.approvedByName = users.find((u) => u.id === input.headUserId)?.name ?? 'Recovery Head';
      }
      if (status === 'Paid') {
        rec.paidAt = paidAt;
        rec.paymentRef = `SAL-${period.replace('-', '')}-${rm.employeeId}`;
      }
      incentives.push(rec);
      const label = `${rm.name} ${period}`;
      ev(calcAt, input.headUserId, 'RM Performance', 'INCENTIVE_CALCULATED', 'RM Incentive', rec.id, `Incentive for ${label} calculated: ৳ ${calc.incentiveAmount.toLocaleString('en-IN')} (sample rates)`);
      if (rec.submittedAt) ev(rec.submittedAt, supOf(rm.id), 'RM Performance', 'INCENTIVE_SUBMITTED', 'RM Incentive', rec.id, `Incentive ${label} submitted for approval`);
      if (rec.approvedAt) ev(rec.approvedAt, input.headUserId, 'RM Performance', 'INCENTIVE_APPROVED', 'RM Incentive', rec.id, `Incentive ${label} approved`);
      if (rec.paidAt) ev(rec.paidAt, input.headUserId, 'RM Performance', 'INCENTIVE_PAID', 'RM Incentive', rec.id, `Incentive ${label} marked paid – ref ${rec.paymentRef} (simulated)`);
    });
  });

  /* -------------------------------- escalations -------------------------------- */
  const dataNow: RmData = {
    rms,
    users,
    loans,
    customers,
    branches,
    recoveries,
    ptps,
    calls,
    visits: allVisits,
    tasks,
    schedules,
    escalations: [],
    allocations,
    history: input.history,
    collaterals: input.collaterals,
    legal: input.legal,
    warnings: input.warnings,
  };
  const escalations: Escalation[] = [];
  const addEsc = (o: Omit<Escalation, keyof import('../../types').BaseEntity | 'level' | 'dueBy'> & { level?: 1 | 2 }) => {
    const rec: Escalation = {
      ...baseOn('escalations', escalations.length + 1, o.raisedOn, o.source === 'Auto-detected' ? 'SYSTEM' : supOf(o.rmId), 9),
      level: o.level ?? 1,
      dueBy: addDays(o.raisedOn, SLA_DAYS[o.severity]),
      ...o,
    };
    escalations.push(rec);
    ev(rec.createdAt, rec.createdBy ?? 'SYSTEM', 'RM Performance', rec.source === 'Auto-detected' ? 'ESCALATION_AUTO_RAISED' : 'ESCALATION_RAISED', 'Supervisor Escalation', rec.id, `Escalation raised: ${rec.title} (${rec.severity}) – ${rmById.get(rec.rmId)?.name}`);
    if (rec.status !== 'Open') {
      ev(isoAt(addDays(rec.raisedOn, 1), 10, 30), rec.supervisorId ?? input.headUserId, 'RM Performance', `ESCALATION_${rec.status.toUpperCase().replace(/[^A-Z]+/g, '_')}`, 'Supervisor Escalation', rec.id, `Escalation "${rec.title}" → ${rec.status}${rec.resolution ? `: ${rec.resolution}` : ''}`);
    }
    return rec;
  };
  const found = detectEscalations(dataNow, TODAY);
  const STATUS_CYCLE: Escalation['status'][] = ['Open', 'Acknowledged', 'Open', 'In Progress', 'Resolved', 'Open', 'Closed (No Action)'];
  // keep part of the detected set unseeded so that "Run detection" in the app raises fresh ones
  found.slice(0, Math.max(0, Math.ceil(found.length * 0.6))).forEach((c, i) => {
    const raisedOn = rel(-rng.int(0, 18));
    const status = STATUS_CYCLE[i % STATUS_CYCLE.length];
    const closed = status === 'Resolved' || status === 'Closed (No Action)';
    addEsc({
      rmId: c.rmId,
      loanId: c.loanId,
      type: c.type,
      severity: c.severity,
      title: c.title,
      description: c.description,
      raisedOn,
      raisedByName: 'System (auto-detection)',
      source: 'Auto-detected',
      supervisorId: supOf(c.rmId),
      status,
      autoKey: c.autoKey,
      resolution: closed ? (status === 'Resolved' ? 'Discussed with the RM; corrective plan agreed and monitored.' : 'Reviewed – no further action required.') : undefined,
      resolvedOn: closed ? addDays(raisedOn, rng.int(1, 4)) > TODAY ? TODAY : addDays(raisedOn, rng.int(1, 4)) : undefined,
      resolvedByName: closed ? users.find((u) => u.id === supOf(c.rmId))?.name : undefined,
    });
  });
  const manual: [Escalation['type'], Escalation['severity'], string, string, Escalation['status'], 1 | 2][] = [
    ['Borrower dispute', 'Medium', 'Borrower disputes interest charged', 'Borrower claims the penal interest was applied wrongly and refuses to commit until reviewed.', 'Open', 1],
    ['Security concern', 'High', 'Threat reported during field visit', 'RM reported hostile behaviour at the premises; a second officer should accompany future visits.', 'In Progress', 2],
    ['No borrower contact', 'High', 'Borrower unreachable for three weeks', 'All numbers are switched off and the premises are locked; consider a legal-notice route.', 'Acknowledged', 1],
    ['Target shortfall', 'Medium', 'Month-end target at risk', 'Recovery is far below the monthly target; supervisor review requested.', 'Resolved', 1],
    ['Other', 'Low', 'Request to review portfolio mix', 'RM asked for fewer legal-stage accounts and more early-bucket accounts.', 'Closed (No Action)', 1],
  ];
  manual.forEach((m, i) => {
    const loan = pool[(i * 31 + 11) % pool.length];
    const raisedOn = rel(-rng.int(2, 25));
    const closed = m[4] === 'Resolved' || m[4] === 'Closed (No Action)';
    addEsc({
      rmId: loan.rmId,
      loanId: m[0] === 'Target shortfall' || m[0] === 'Other' ? undefined : loan.id,
      type: m[0],
      severity: m[1],
      title: m[2],
      description: m[3],
      raisedOn,
      raisedByName: users.find((u) => u.id === supOf(loan.rmId))?.name ?? 'Supervisor',
      source: 'Manual',
      supervisorId: m[5] === 2 ? input.headUserId : supOf(loan.rmId),
      level: m[5],
      status: m[4],
      resolution: closed ? 'Handled by supervisor.' : undefined,
      resolvedOn: closed ? TODAY : undefined,
      resolvedByName: closed ? users.find((u) => u.id === supOf(loan.rmId))?.name : undefined,
    });
  });

  return {
    ptps,
    calls,
    visits: allVisits,
    call_schedules: schedules,
    rm_tasks: tasks,
    allocations,
    incentive_configs: [cfg],
    incentives,
    escalations,
    attachments,
    auditEvents: events,
  };
}
