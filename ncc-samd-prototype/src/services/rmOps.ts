/**
 * RM Performance and PTP & Call Management operations.
 *
 * Every function here validates its input (throwing an Error with a user-readable message), persists through the
 * repository layer (LocalStorage + audit trail) and keeps the connected records consistent.
 *
 * Money rule: a promise-to-pay NEVER changes a loan balance. Only recordPtpPayment() – an explicit, simulated payment
 * action – creates a recovery and reduces the outstanding.
 */
import type {
  Allocation,
  Attachment,
  CallLog,
  CallOutcome,
  CallSchedule,
  Escalation,
  EscalationStatus,
  EscalationType,
  Incentive,
  IncentiveConfig,
  Loan,
  Ptp,
  PtpConfidence,
  BorrowerSentiment,
  Recovery,
  RecoveryManager,
  RmTask,
  TaskCategory,
  TaskPriority,
  TaskStatus,
  Visit,
  WarningSeverity,
} from '../types';
import { addDays, formatBDT, formatBDTCompact, monthKey, todayISO } from '../utils/format';
import type { AttachmentDraft } from '../utils/files';
import { createAuditLog, createRecord, removeRecord, updateRecord } from './repository';
import { getAll, getItem, getLastWriteError } from './storage';
import { getActor } from './session';
import { assertModulePermission } from './auth';
import { notifySupervisorsOfRmActivity } from './supervisorNotify';
import { assertLoanInScope, assertRmInScope, applyRmDataScope, resolveDataScope } from './dataScope';
import { applyRecoveryEffect, updateLoanAndRefreshRelatedData } from './loanService';
import { getParamNumber, isLiveLoan } from './derived';
import {
  CALL_OUTCOMES,
  DEFAULT_INCENTIVE_RATES,
  PAYMENT_MODES,
  SLA_DAYS,
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  calculateIncentive,
  detectEscalations,
  distanceM,
  fixAt,
  isOpenPtp,
  isOpenTask,
  proposeAllocations,
  visitTarget,
  type AllocationParams,
  type AllocationProposal,
  type RmData,
  type TaskSuggestion,
} from './rmEngine';

const MODULE_RM = 'RM Performance';
const MODULE_PTP = 'PTP & Call Management';

/** Snapshot of every collection the RM engine reads (persona-scoped). */
export function rmDataNow(): RmData {
  return applyRmDataScope(
    {
      rms: getAll('rms'),
      users: getAll('users'),
      loans: getAll('loans'),
      customers: getAll('customers'),
      branches: getAll('branches'),
      recoveries: getAll('recoveries'),
      ptps: getAll('ptps'),
      calls: getAll('calls'),
      visits: getAll('visits'),
      tasks: getAll('rm_tasks'),
      schedules: getAll('call_schedules'),
      escalations: getAll('escalations'),
      allocations: getAll('allocations'),
      history: getAll('dpd_history'),
      collaterals: getAll('collaterals'),
      legal: getAll('legal_cases'),
      warnings: getAll('early_warnings'),
    },
    resolveDataScope(),
  );
}

/* ------------------------------ helpers ------------------------------ */
function requireLoan(id: string | undefined): Loan {
  const l = id ? getItem('loans', id) : undefined;
  if (!l) throw new Error('Select a valid loan account.');
  assertLoanInScope(l.id);
  return l;
}
function requireRm(id: string | undefined, mustBeActive = true): RecoveryManager {
  const r = id ? getItem('rms', id) : undefined;
  if (!r) throw new Error('Select a valid Recovery Manager.');
  if (mustBeActive && r.status !== 'Active') throw new Error(`${r.name} is inactive and cannot receive work.`);
  assertRmInScope(r.id);
  return r;
}
const acct = (id?: string) => (id ? getItem('loans', id)?.accountNo ?? id : '—');
const borrower = (loanId?: string) => {
  const l = loanId ? getItem('loans', loanId) : undefined;
  return l ? getItem('customers', l.customerId)?.name ?? '' : '';
};
const need = (v: unknown, msg: string) => {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (typeof v === 'number' && Number.isNaN(v))) throw new Error(msg);
};
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T00:00:00`).getTime());
const append = (existing: string, extra?: string) => (extra?.trim() ? (existing ? `${existing} | ${extra.trim()}` : extra.trim()) : existing);

/* ------------------------------ attachments ------------------------------ */
/** Total characters of stored attachment content we allow in LocalStorage. */
export const ATTACHMENT_BUDGET_CHARS = 1_300_000;

function attachmentModule(ownerType: Attachment['ownerType']): string {
  if (ownerType === 'call' || ownerType === 'ptp') return MODULE_PTP;
  if (ownerType === 'document') return 'Information Management & Documentation';
  return MODULE_RM;
}

/** Attach a PDF visit report to a PTP (stored in this browser only). */
export function uploadPtpVisitReport(ptpId: string, draft: AttachmentDraft, note?: string): Attachment {
  assertModulePermission('ptp-calls', 'create', 'upload visit report');
  const ptp = getItem('ptps', ptpId);
  if (!ptp) throw new Error('Promise-to-pay record was not found.');
  const isPdf = draft.mimeType === 'application/pdf' || draft.fileName.toLowerCase().endsWith('.pdf');
  if (!isPdf) throw new Error('Visit reports must be PDF files.');
  return saveAttachment('ptp', ptpId, {
    ...draft,
    kind: 'other',
    mimeType: 'application/pdf',
    note: note?.trim() || draft.note || 'Visit report (PDF)',
  });
}

export function attachmentBudgetUsed(): number {
  return getAll('attachments').reduce((s, a) => s + (a.dataUrl?.length ?? 0), 0);
}

export function saveAttachment(ownerType: Attachment['ownerType'], ownerId: string, draft: AttachmentDraft): Attachment {
  let stored = draft.contentStored && !!draft.dataUrl;
  let note = draft.note;
  if (stored && attachmentBudgetUsed() + (draft.dataUrl?.length ?? 0) > ATTACHMENT_BUDGET_CHARS) {
    stored = false;
    note = 'Attachment storage budget reached – only the file details were saved.';
  }
  const rec = createRecord(
    'attachments',
    { ownerType, ownerId, fileName: draft.fileName, mimeType: draft.mimeType, sizeKb: draft.sizeKb, kind: draft.kind, dataUrl: stored ? draft.dataUrl : undefined, contentStored: stored, note, uploadedByName: getActor().name },
    { silent: true },
  );
  const err = getLastWriteError();
  if (err) {
    removeRecord('attachments', rec.id, { silent: true });
    throw new Error('LocalStorage is full – the file could not be stored. Remove old attachments or use a smaller file.');
  }
  createAuditLog({
    module: attachmentModule(ownerType),
    action: 'ATTACHMENT_ADDED',
    entityType: 'Attachment',
    entityId: rec.id,
    description: `${draft.kind} "${draft.fileName}" (${draft.sizeKb} KB) attached to ${ownerType} ${ownerId}${stored ? '' : ' – details only'}`,
  });
  return rec;
}

export function removeAttachment(id: string): void {
  const a = getItem('attachments', id);
  if (!a) return;
  removeRecord('attachments', id, { silent: true });
  createAuditLog({ module: attachmentModule(a.ownerType), action: 'ATTACHMENT_REMOVED', entityType: 'Attachment', entityId: id, description: `Attachment "${a.fileName}" removed from ${a.ownerType} ${a.ownerId}` });
  if (a.ownerType === 'call') {
    const call = getItem('calls', a.ownerId);
    if (call?.attachmentId === id) updateRecord('calls', call.id, { attachmentId: undefined }, { silent: true });
  }
}

/* ------------------------------ allocation ------------------------------ */
export interface AllocateOptions {
  method: Allocation['method'];
  reason: string;
  moveOpenItems: boolean;
  batchId?: string;
  scores?: Map<string, { score: number; criteria: string }>;
}
export interface AllocateResult {
  moved: number;
  openItemsMoved: number;
  skipped: { loanId: string; why: string }[];
  batchId: string;
}

function moveOpenItems(loanId: string, fromRmId: string, toRmId: string): number {
  const quiet = { silent: true, skipHooks: true } as const;
  let n = 0;
  getAll('ptps').filter((p) => p.loanId === loanId && p.rmId === fromRmId && isOpenPtp(p)).forEach((p) => { updateRecord('ptps', p.id, { rmId: toRmId }, quiet); n += 1; });
  getAll('rm_tasks').filter((t) => t.loanId === loanId && t.rmId === fromRmId && isOpenTask(t)).forEach((t) => { updateRecord('rm_tasks', t.id, { rmId: toRmId }, quiet); n += 1; });
  getAll('visits').filter((v) => v.loanId === loanId && v.rmId === fromRmId && v.status === 'Planned').forEach((v) => { updateRecord('visits', v.id, { rmId: toRmId }, quiet); n += 1; });
  getAll('call_schedules').filter((s) => s.loanId === loanId && s.rmId === fromRmId && s.status === 'Scheduled').forEach((s) => { updateRecord('call_schedules', s.id, { rmId: toRmId }, quiet); n += 1; });
  return n;
}

/** Allocate / reassign loans to one RM. Each change is written to the loan, the allocation history and the audit log. */
export function allocateLoans(loanIds: string[], toRmId: string, opts: AllocateOptions): AllocateResult {
  const scope = resolveDataScope();
  if (scope.mode === 'rm') throw new Error('Not allowed: Recovery Managers cannot allocate or reassign accounts.');
  const to = requireRm(toRmId);
  if (opts.method !== 'Automatic') need(opts.reason, 'Enter a reason for the allocation.');
  const batchId = opts.batchId ?? `ALB-${Date.now().toString(36).toUpperCase()}`;
  const result: AllocateResult = { moved: 0, openItemsMoved: 0, skipped: [], batchId };
  for (const loanId of loanIds) {
    const loan = getItem('loans', loanId);
    if (!loan) { result.skipped.push({ loanId, why: 'Loan not found' }); continue; }
    if (!isLiveLoan(loan)) { result.skipped.push({ loanId, why: `Loan is ${loan.status}` }); continue; }
    if (loan.rmId === toRmId) { result.skipped.push({ loanId, why: 'Already assigned to this RM' }); continue; }
    // Supervisors may only move loans already on their team (or claim unassigned).
    if (scope.locked && loan.rmId) {
      try { assertRmInScope(loan.rmId); } catch {
        result.skipped.push({ loanId, why: 'Outside your supervised portfolio' });
        continue;
      }
    }
    const from = loan.rmId || '';
    const fromName = from ? (getItem('rms', from)?.name ?? from) : 'unassigned';
    updateLoanAndRefreshRelatedData(loanId, { rmId: toRmId }, { action: 'RM_ALLOCATED', description: `Loan ${loan.accountNo} allocated from ${fromName} to ${to.name}` });
    const moved = opts.moveOpenItems && from ? moveOpenItems(loanId, from, toRmId) : 0;
    const sc = opts.scores?.get(loanId);
    createRecord(
      'allocations',
      { loanId, fromRmId: from, toRmId, method: opts.method, reason: opts.reason || 'Automatic allocation', allocatedByName: opts.method === 'Automatic' ? `${getActor().name} (simulated auto-allocation)` : getActor().name, batchId, score: sc?.score, criteria: sc?.criteria, movedOpenItems: moved },
      { action: opts.method === 'Automatic' ? 'ALLOCATION_AUTO' : opts.method === 'Reassignment' ? 'ALLOCATION_REASSIGN' : 'ALLOCATION_MANUAL', description: `${loan.accountNo} (${borrower(loanId)}): ${fromName} → ${to.name} [${opts.method}]${moved ? `, ${moved} open item(s) moved` : ''}` },
    );
    result.moved += 1;
    result.openItemsMoved += moved;
  }
  return result;
}

/** Apply a simulated automatic-allocation plan (some or all of its proposals). */
export function applyAutoAllocation(proposals: AllocationProposal[], params: AllocationParams, moveOpen: boolean): AllocateResult {
  if (!proposals.length) throw new Error('There is nothing to apply.');
  const batchId = `ALB-${Date.now().toString(36).toUpperCase()}`;
  const w = params.weights;
  const criteria = `Weights – geography ${w.geography}, borrower type ${w.borrowerType}, product ${w.product}, DPD bucket ${w.dpdBucket}, workload ${w.workload}, effectiveness ${w.effectiveness}; margin ${params.margin}`;
  const total: AllocateResult = { moved: 0, openItemsMoved: 0, skipped: [], batchId };
  const byRm = new Map<string, AllocationProposal[]>();
  proposals.forEach((p) => byRm.set(p.toRmId, [...(byRm.get(p.toRmId) ?? []), p]));
  byRm.forEach((list, rmId) => {
    const scores = new Map(list.map((p) => [p.loanId, { score: p.toScore, criteria: `${p.reason}. ${criteria}` }]));
    const r = allocateLoans(list.map((p) => p.loanId), rmId, { method: 'Automatic', reason: 'Simulated automatic allocation', moveOpenItems: moveOpen, batchId, scores });
    total.moved += r.moved;
    total.openItemsMoved += r.openItemsMoved;
    total.skipped.push(...r.skipped);
  });
  createAuditLog({ module: MODULE_RM, action: 'AUTO_ALLOCATION', entityType: 'Account Allocation', entityId: batchId, description: `Simulated automatic allocation applied: ${total.moved} account(s) moved to ${byRm.size} RM(s). ${criteria}` });
  return total;
}

export function previewAutoAllocation(params: AllocationParams) {
  return proposeAllocations(rmDataNow(), params, todayISO());
}

/* ------------------------------ tasks ------------------------------ */
export interface TaskInput {
  title: string;
  description?: string;
  rmId?: string;
  loanId?: string;
  category: TaskCategory;
  priority: TaskPriority;
  dueDate: string;
  reason?: string;
}

function validateTask(i: TaskInput) {
  need(i.title, 'Enter a task title.');
  if (!TASK_CATEGORIES.includes(i.category)) throw new Error('Select a task category.');
  if (!TASK_PRIORITIES.includes(i.priority)) throw new Error('Select a priority.');
  if (!isDate(i.dueDate)) throw new Error('Select a due date.');
}

export function createTask(i: TaskInput, source: RmTask['source'] = 'Manual', suggestionKey?: string): RmTask {
  validateTask(i);
  if (i.dueDate < todayISO()) throw new Error('The due date cannot be in the past.');
  const loan = i.loanId ? requireLoan(i.loanId) : undefined;
  const rm = requireRm(i.rmId || loan?.rmId);
  const task = createRecord(
    'rm_tasks',
    { title: i.title.trim(), description: (i.description ?? '').trim(), rmId: rm.id, loanId: loan?.id, category: i.category, priority: i.priority, dueDate: i.dueDate, status: 'Open', source, suggestionKey, reason: i.reason, assignedByName: getActor().name },
    { action: source === 'Suggested' ? 'TASK_CREATED_FROM_SUGGESTION' : 'TASK_CREATED', description: `Task "${i.title.trim()}" assigned to ${rm.name} (${i.priority}, due ${i.dueDate})${loan ? ` for ${loan.accountNo}` : ''}` },
  );
  if (source === 'Manual') {
    notifySupervisorsOfRmActivity({
      kind: 'Task',
      title: 'New RM task assigned',
      message: `"${task.title}" (${task.priority}, due ${task.dueDate}).`,
      type: task.priority === 'Critical' || task.priority === 'High' ? 'Warning' : 'Info',
      route: '/rm-performance?tab=tasks',
      rmId: rm.id,
      loanId: loan?.id,
    });
  }
  return task;
}

export function updateTask(id: string, patch: Partial<TaskInput>): RmTask {
  const t = getItem('rm_tasks', id);
  if (!t) throw new Error('Task not found.');
  assertRmInScope(t.rmId);
  if (!isOpenTask(t)) throw new Error('Only open tasks can be edited.');
  const next: TaskInput = { title: patch.title ?? t.title, description: patch.description ?? t.description, rmId: patch.rmId ?? t.rmId, loanId: patch.loanId ?? t.loanId, category: patch.category ?? t.category, priority: patch.priority ?? t.priority, dueDate: patch.dueDate ?? t.dueDate };
  validateTask(next);
  requireRm(next.rmId!);
  return updateRecord('rm_tasks', id, { title: next.title.trim(), description: (next.description ?? '').trim(), rmId: next.rmId, category: next.category, priority: next.priority, dueDate: next.dueDate }, { action: 'TASK_UPDATED', description: `Task ${id} updated` })!;
}

export function setTaskStatus(id: string, status: TaskStatus, notes?: string): RmTask {
  const t = getItem('rm_tasks', id);
  if (!t) throw new Error('Task not found.');
  assertRmInScope(t.rmId);
  if (status === 'Completed' || status === 'Cancelled') need(notes, status === 'Completed' ? 'Enter completion notes.' : 'Enter the reason for cancelling.');
  if ((t.status === 'Completed' || t.status === 'Cancelled') && status !== 'Open') throw new Error(`The task is already ${t.status.toLowerCase()}.`);
  const done = status === 'Completed' || status === 'Cancelled';
  return updateRecord('rm_tasks', id, { status, completedAt: done ? new Date().toISOString() : undefined, completionNotes: done ? notes!.trim() : undefined }, { action: `TASK_${status.toUpperCase().replace(' ', '_')}`, description: `Task "${t.title}" → ${status}${notes ? `: ${notes.trim()}` : ''}` })!;
}

export function reassignTask(id: string, rmId: string): RmTask {
  const t = getItem('rm_tasks', id);
  if (!t) throw new Error('Task not found.');
  assertRmInScope(t.rmId);
  if (!isOpenTask(t)) throw new Error('Only open tasks can be reassigned.');
  const rm = requireRm(rmId);
  return updateRecord('rm_tasks', id, { rmId }, { action: 'TASK_REASSIGNED', description: `Task "${t.title}" reassigned from ${getItem('rms', t.rmId)?.name ?? t.rmId} to ${rm.name}` })!;
}

export function createTasksFromSuggestions(list: TaskSuggestion[]): { created: number; skipped: number } {
  let created = 0;
  let skipped = 0;
  const existing = getAll('rm_tasks').filter(isOpenTask);
  for (const s of list) {
    if (existing.some((t) => t.loanId === s.loanId && t.category === s.category) || getAll('rm_tasks').some((t) => t.suggestionKey === s.key && isOpenTask(t))) { skipped += 1; continue; }
    createTask({ title: s.title, description: s.description, rmId: s.rmId, loanId: s.loanId, category: s.category, priority: s.priority, dueDate: s.dueDate < todayISO() ? todayISO() : s.dueDate, reason: s.reason }, 'Suggested', s.key);
    created += 1;
  }
  if (created) createAuditLog({ module: MODULE_RM, action: 'TASKS_SUGGESTED', entityType: 'RM Task', entityId: 'BATCH', description: `${created} suggested task(s) created from risk and DPD rules (${skipped} skipped as duplicates)` });
  return { created, skipped };
}

/* ------------------------------ geofence / visits ------------------------------ */
export const getGeofenceRadius = () => getParamNumber('VISIT_GEOFENCE_M', 200);

export function setGeofenceRadius(m: number): void {
  if (!Number.isFinite(m) || m < 20 || m > 5000) throw new Error('The radius must be between 20 and 5,000 metres.');
  const p = getAll('parameters').find((x) => x.code === 'VISIT_GEOFENCE_M');
  if (!p) throw new Error('The VISIT_GEOFENCE_M parameter does not exist.');
  updateRecord('parameters', p.id, { value: String(Math.round(m)) }, { action: 'PARAM_CHANGED', description: `Visit geofence radius changed from ${p.value} m to ${Math.round(m)} m` });
}

export function targetOfLoan(loanId: string): { lat: number; lng: number } {
  const loan = requireLoan(loanId);
  return visitTarget(getItem('branches', loan.branchId), loan.customerId);
}

export type GpsScenario = 'auto' | 'inside' | 'outside';
export interface GpsFix {
  lat: number;
  lng: number;
  accuracyM: number;
  distanceM: number;
  inside: boolean;
  radiusM: number;
}

/** Simulate a device GPS fix (no real GPS is used). */
export function simulateGps(target: { lat: number; lng: number }, scenario: GpsScenario, radiusM = getGeofenceRadius()): GpsFix {
  const inside = scenario === 'inside' ? true : scenario === 'outside' ? false : Math.random() < 0.75;
  const meters = inside ? Math.round(10 + Math.random() * radiusM * 0.8) : Math.round(radiusM * (1.3 + Math.random() * 2.7));
  const p = fixAt(target, meters, Math.random() * 360);
  const d = distanceM(p.lat, p.lng, target.lat, target.lng);
  return { ...p, accuracyM: Math.round(5 + Math.random() * 25), distanceM: d, inside: d <= radiusM, radiusM };
}

export interface VisitInput {
  loanId: string;
  rmId?: string;
  visitDate: string;
  visitTime: string;
  purpose: string;
  notes?: string;
}

function validateVisitSlot(i: Pick<VisitInput, 'visitDate' | 'visitTime'>) {
  if (!isDate(i.visitDate)) throw new Error('Select a visit date.');
  if (i.visitDate < todayISO()) throw new Error('A visit cannot be scheduled in the past.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(i.visitTime)) throw new Error('Enter the visit time (HH:MM).');
}

export function scheduleVisit(i: VisitInput): Visit {
  const loan = requireLoan(i.loanId);
  if (!isLiveLoan(loan)) throw new Error(`Loan ${loan.accountNo} is ${loan.status}; visits can only be scheduled on live loans.`);
  const rm = requireRm(i.rmId || loan.rmId);
  validateVisitSlot(i);
  need(i.purpose, 'Select the purpose of the visit.');
  if (getAll('visits').some((v) => v.loanId === loan.id && v.status === 'Planned' && v.visitDate === i.visitDate)) throw new Error(`A visit to ${loan.accountNo} is already planned for ${i.visitDate}.`);
  const t = targetOfLoan(loan.id);
  return createRecord(
    'visits',
    { loanId: loan.id, rmId: rm.id, visitDate: i.visitDate, visitTime: i.visitTime, purpose: i.purpose, outcome: 'Scheduled', notes: (i.notes ?? '').trim(), gpsVerified: false, status: 'Planned', targetLat: t.lat, targetLng: t.lng, radiusM: getGeofenceRadius(), geofence: 'Not captured' },
    { action: 'VISIT_SCHEDULED', description: `Visit scheduled for ${loan.accountNo} (${borrower(loan.id)}) on ${i.visitDate} ${i.visitTime} – ${rm.name}` },
  );
}

export function rescheduleVisit(id: string, visitDate: string, visitTime: string, reason: string): Visit {
  const v = getItem('visits', id);
  if (!v) throw new Error('Visit not found.');
  assertRmInScope(v.rmId);
  if (v.status !== 'Planned' && v.status !== 'Missed') throw new Error(`A ${v.status.toLowerCase()} visit cannot be rescheduled.`);
  validateVisitSlot({ visitDate, visitTime });
  need(reason, 'Enter the reason for rescheduling.');
  return updateRecord('visits', id, { visitDate, visitTime, status: 'Planned', outcome: 'Scheduled', statusReason: reason.trim() }, { action: 'VISIT_RESCHEDULED', description: `Visit ${id} moved from ${v.visitDate} to ${visitDate} ${visitTime}: ${reason.trim()}` })!;
}

export function cancelVisit(id: string, reason: string): Visit {
  const v = getItem('visits', id);
  if (!v) throw new Error('Visit not found.');
  assertRmInScope(v.rmId);
  if (v.status !== 'Planned') throw new Error('Only planned visits can be cancelled.');
  need(reason, 'Enter the reason for cancelling.');
  return updateRecord('visits', id, { status: 'Cancelled', outcome: 'Cancelled', statusReason: reason.trim() }, { action: 'VISIT_CANCELLED', description: `Visit ${id} cancelled: ${reason.trim()}` })!;
}

export function markVisitMissed(id: string, reason: string): Visit {
  const v = getItem('visits', id);
  if (!v) throw new Error('Visit not found.');
  assertRmInScope(v.rmId);
  if (v.status !== 'Planned') throw new Error('Only planned visits can be marked missed.');
  if (v.visitDate > todayISO()) throw new Error('A future visit cannot be marked missed.');
  need(reason, 'Enter why the visit did not take place.');
  const missed = updateRecord('visits', id, { status: 'Missed', outcome: 'Missed – ' + reason.trim(), statusReason: reason.trim() }, { action: 'VISIT_MISSED', description: `Visit ${id} marked missed: ${reason.trim()}` })!;
  notifySupervisorsOfRmActivity({
    kind: 'Visit',
    title: 'RM visit missed',
    message: `Planned visit marked missed: ${reason.trim()}`,
    type: 'Warning',
    route: '/rm-performance?tab=visits',
    rmId: v.rmId,
    loanId: v.loanId,
  });
  return missed;
}

export interface VisitOutcomeInput {
  outcome: string;
  notes: string;
  borrowerMet: boolean;
  date: string;
  time: string;
  gps?: { lat: number; lng: number; accuracyM?: number } | null;
  attachments?: AttachmentDraft[];
}

export function recordVisitOutcome(id: string, i: VisitOutcomeInput): Visit {
  const v = getItem('visits', id);
  if (!v) throw new Error('Visit not found.');
  assertRmInScope(v.rmId);
  if (v.status !== 'Planned' && v.status !== 'Missed') throw new Error(`The visit is already ${v.status.toLowerCase()}.`);
  need(i.outcome, 'Select the visit outcome.');
  need(i.notes, 'Enter visit notes.');
  if (!isDate(i.date)) throw new Error('Select the visit date.');
  if (i.date > todayISO()) throw new Error('The visit date cannot be in the future.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(i.time)) throw new Error('Enter the visit time (HH:MM).');
  if (i.date === todayISO() && new Date(`${i.date}T${i.time}:00`).getTime() > Date.now() + 60_000) throw new Error('The visit time cannot be in the future.');
  for (const a of i.attachments ?? []) if (a.kind !== 'image' && a.kind !== 'video') throw new Error('Only images and videos can be attached to a visit.');

  const loan = requireLoan(v.loanId);
  const target = v.targetLat !== undefined && v.targetLng !== undefined ? { lat: v.targetLat, lng: v.targetLng } : targetOfLoan(v.loanId);
  const radius = getGeofenceRadius();
  let geofence: Visit['geofence'] = 'Not captured';
  let dist: number | undefined;
  if (i.gps) {
    dist = distanceM(i.gps.lat, i.gps.lng, target.lat, target.lng);
    geofence = dist <= radius ? 'Inside' : 'Outside';
  }
  const completedAt = new Date(`${i.date}T${i.time}:00`).toISOString();
  const updated = updateRecord(
    'visits',
    id,
    { status: 'Completed', outcome: i.outcome, notes: i.notes.trim(), borrowerMet: i.borrowerMet, visitDate: i.date, completedAt, targetLat: target.lat, targetLng: target.lng, gpsLat: i.gps?.lat, gpsLng: i.gps?.lng, distanceM: dist, radiusM: radius, geofence, gpsVerified: geofence === 'Inside', flagged: geofence === 'Outside', statusReason: undefined },
    { action: geofence === 'Outside' ? 'VISIT_COMPLETED_OUTSIDE_RADIUS' : 'VISIT_COMPLETED', description: `Visit ${id} to ${loan.accountNo} completed – ${i.outcome}. Geofence: ${geofence}${dist !== undefined ? ` (${dist} m, allowed ${radius} m)` : ''}` },
  )!;

  if (i.gps) {
    createRecord('gps_logs', { rmId: v.rmId, loanId: v.loanId, timestamp: completedAt, lat: i.gps.lat, lng: i.gps.lng, accuracyM: i.gps.accuracyM ?? 15, event: 'Visit', locationLabel: `${borrower(v.loanId)} (visit ${id})`, distanceFromTargetM: dist ?? 0, verified: geofence === 'Inside' }, { silent: true });
  }
  for (const a of i.attachments ?? []) saveAttachment('visit', id, a);

  if (geofence === 'Outside') {
    raiseAutoEscalation({ autoKey: `GEO-${id}`, rmId: v.rmId, loanId: v.loanId, type: 'Geofence breach', severity: 'High', title: `Visit check-in outside the allowed radius – ${loan.accountNo}`, description: `Visit ${id} on ${i.date} was checked in ${dist} m from the borrower location (allowed ${radius} m). Verify that the visit took place.` });
    notifySupervisorsOfRmActivity({
      kind: 'Visit Geofence',
      title: 'Visit flagged: outside geofence',
      message: `Checked in ${dist} m from the borrower (allowed ${radius} m). Outcome: ${i.outcome}.`,
      type: 'Warning',
      route: '/rm-performance?tab=escalations',
      rmId: v.rmId,
      loanId: v.loanId,
    });
  } else {
    notifySupervisorsOfRmActivity({
      kind: 'Visit',
      title: 'RM visit completed',
      message: `Visit completed – ${i.outcome}${i.borrowerMet ? ' (borrower met)' : ''}. Geofence: ${geofence}.`,
      type: 'Info',
      route: '/rm-performance?tab=visits&view=history',
      rmId: v.rmId,
      loanId: v.loanId,
    });
  }
  return updated;
}

/* ------------------------------ PTP ------------------------------ */
export interface PtpInput {
  loanId: string;
  rmId?: string;
  promisedAmount: number;
  promisedDate: string;
  mode: string;
  confidence: PtpConfidence;
  sentiment: BorrowerSentiment;
  remarks?: string;
  callId?: string;
}

function validatePtp(i: Pick<PtpInput, 'promisedAmount' | 'promisedDate' | 'mode'>, loan: Loan, today = todayISO()) {
  if (!Number.isFinite(i.promisedAmount) || i.promisedAmount <= 0) throw new Error('Enter the promised amount.');
  if (i.promisedAmount > loan.outstanding) throw new Error(`The promised amount exceeds the loan outstanding (${formatBDT(loan.outstanding)}).`);
  if (!isDate(i.promisedDate)) throw new Error('Select the expected payment date.');
  if (i.promisedDate < today) throw new Error('The expected payment date cannot be in the past.');
  if (!PAYMENT_MODES.includes(i.mode)) throw new Error('Select the payment mode.');
}

/** Record a new promise-to-pay. This NEVER changes the loan balance. */
export function createPtp(i: PtpInput): Ptp {
  const loan = requireLoan(i.loanId);
  if (!isLiveLoan(loan)) throw new Error(`Loan ${loan.accountNo} is ${loan.status}; promises can only be recorded on live loans.`);
  const rm = requireRm(i.rmId || loan.rmId);
  validatePtp(i, loan);
  need(i.confidence, 'Select the confidence level.');
  need(i.sentiment, 'Select the borrower sentiment.');
  if (getAll('ptps').some((p) => p.loanId === loan.id && isOpenPtp(p) && p.promisedDate === i.promisedDate)) throw new Error(`An open PTP for ${loan.accountNo} already exists for ${i.promisedDate}.`);
  const ptp = createRecord(
    'ptps',
    { loanId: loan.id, rmId: rm.id, promisedDate: i.promisedDate, originalDate: i.promisedDate, promisedAmount: Math.round(i.promisedAmount), paidAmount: 0, mode: i.mode, status: 'Pending', remarks: (i.remarks ?? '').trim(), confidence: i.confidence, sentiment: i.sentiment, callId: i.callId, rescheduleCount: 0 },
    { action: 'PTP_CREATED', description: `PTP recorded for ${loan.accountNo} (${borrower(loan.id)}): ${formatBDT(Math.round(i.promisedAmount))} by ${i.promisedDate} via ${i.mode} – no balance change` },
  );
  notifySupervisorsOfRmActivity({
    kind: 'PTP',
    title: 'New PTP recorded',
    message: `Promised ${formatBDT(ptp.promisedAmount)} by ${ptp.promisedDate} via ${ptp.mode}.`,
    type: 'Warning',
    route: '/ptp-calls?tab=list',
    rmId: rm.id,
    loanId: loan.id,
  });
  return ptp;
}

export interface PtpEdit {
  promisedAmount?: number;
  promisedDate?: string;
  mode?: string;
  confidence?: PtpConfidence;
  sentiment?: BorrowerSentiment;
  remarks?: string;
  rmId?: string;
}

export function updatePtp(id: string, e: PtpEdit): Ptp {
  const p = getItem('ptps', id);
  if (!p) throw new Error('PTP not found.');
  const loan = requireLoan(p.loanId);
  const next = { promisedAmount: e.promisedAmount ?? p.promisedAmount, promisedDate: e.promisedDate ?? p.promisedDate, mode: e.mode ?? p.mode };
  if (next.promisedAmount < p.paidAmount) throw new Error(`The promised amount cannot be below the ${formatBDT(p.paidAmount)} already received.`);
  if (next.promisedAmount > loan.outstanding + p.paidAmount) throw new Error(`The promised amount exceeds the loan outstanding (${formatBDT(loan.outstanding)}).`);
  if (!isDate(next.promisedDate)) throw new Error('Select the expected payment date.');
  if (isOpenPtp(p) && next.promisedDate < todayISO() && next.promisedDate !== p.promisedDate) throw new Error('The expected payment date cannot be moved into the past.');
  if (!PAYMENT_MODES.includes(next.mode)) throw new Error('Select the payment mode.');
  if (e.rmId) requireRm(e.rmId);
  const patch: Partial<Ptp> = { ...next, promisedAmount: Math.round(next.promisedAmount) };
  if (e.confidence) patch.confidence = e.confidence;
  if (e.sentiment) patch.sentiment = e.sentiment;
  if (e.remarks !== undefined) patch.remarks = e.remarks.trim();
  if (e.rmId) patch.rmId = e.rmId;
  return updateRecord('ptps', id, patch, { action: 'PTP_EDITED', description: `PTP ${id} on ${acct(p.loanId)} edited` })!;
}

export interface PaymentInput {
  amount: number;
  date: string;
  mode: string;
  reference?: string;
  remarks?: string;
}

/**
 * Explicit, simulated payment against a PTP. Posts a recovery (source "PTP"), applies it to the loan through the payment
 * waterfall, and updates the PTP's paid amount and status. This is the ONLY way a PTP touches a loan balance.
 */
export function recordPtpPayment(id: string, i: PaymentInput): { ptp: Ptp; recovery: Recovery } {
  const p = getItem('ptps', id);
  if (!p) throw new Error('PTP not found.');
  if (p.status === 'Broken') throw new Error('Reopen the promise (mark it Pending) before recording a late payment.');
  const loan = requireLoan(p.loanId);
  if (!isLiveLoan(loan)) throw new Error(`Loan ${loan.accountNo} is ${loan.status}; payments can only be recorded on live loans.`);
  if (!Number.isFinite(i.amount) || i.amount <= 0) throw new Error('Enter the amount received.');
  if (!isDate(i.date) || i.date > todayISO()) throw new Error('The payment date cannot be in the future.');
  if (!PAYMENT_MODES.includes(i.mode)) throw new Error('Select the payment mode.');
  const remaining = p.promisedAmount - p.paidAmount;
  if (remaining <= 0) throw new Error('This promise has already been paid in full.');
  if (i.amount > remaining + 0.5) throw new Error(`The amount exceeds the unpaid part of the promise (${formatBDT(remaining)}).`);
  if (i.amount > loan.outstanding) throw new Error(`The amount exceeds the loan outstanding (${formatBDT(loan.outstanding)}).`);
  const n = getAll('recoveries').filter((r) => r.ptpId === p.id).length + 1;
  const amount = Math.round(i.amount);
  const recovery = createRecord(
    'recoveries',
    { loanId: loan.id, rmId: p.rmId, amount, date: i.date, mode: i.mode as Recovery['mode'], reference: i.reference?.trim() || `PTP-${p.id}-${n}`, remarks: i.remarks?.trim() || 'Collected against promise-to-pay', ptpId: p.id, source: 'PTP' },
    { action: 'PTP_PAYMENT_RECORDED', description: `Payment of ${formatBDT(amount)} recorded against ${p.id} on ${loan.accountNo} via ${i.mode} (simulated)` },
  );
  applyRecoveryEffect(recovery, 1);
  const paid = p.paidAmount + amount;
  const status: Ptp['status'] = paid >= p.promisedAmount - 0.5 ? 'Kept' : 'Partially Kept';
  const ptp = updateRecord('ptps', id, { paidAmount: paid, status }, { action: status === 'Kept' ? 'PTP_KEPT' : 'PTP_PARTIAL', description: `PTP ${id} ${status === 'Kept' ? 'kept in full' : 'partially kept'} – ${formatBDT(paid)} of ${formatBDT(p.promisedAmount)} received` })!;
  notifySupervisorsOfRmActivity({
    kind: 'PTP Payment',
    title: status === 'Kept' ? 'PTP payment – promise kept' : 'PTP partial payment posted',
    message: `${formatBDT(amount)} received via ${i.mode} (${formatBDT(paid)} of ${formatBDT(p.promisedAmount)}).`,
    type: 'Success',
    route: '/ptp-calls?tab=list',
    rmId: p.rmId,
    loanId: loan.id,
  });
  return { ptp, recovery };
}

/** Mark a promise Kept, Broken or Pending. Kept without a payment leaves the loan untouched. */
export function setPtpStatus(id: string, status: 'Kept' | 'Broken' | 'Pending', o: { remarks?: string; payment?: PaymentInput } = {}): Ptp {
  const p = getItem('ptps', id);
  if (!p) throw new Error('PTP not found.');
  assertLoanInScope(p.loanId);
  if (status === 'Kept') {
    if (p.status === 'Kept' && !o.payment) throw new Error('The promise is already marked kept.');
    if (o.payment) {
      // the payment is validated and posted first, so a rejected payment leaves the promise untouched
      const res = recordPtpPayment(id, o.payment).ptp;
      return o.remarks?.trim() ? updateRecord('ptps', id, { remarks: append(res.remarks, o.remarks) }, { silent: true })! : res;
    }
    const kept = updateRecord('ptps', id, { status: 'Kept', remarks: append(p.remarks, o.remarks) }, { action: 'PTP_KEPT', description: `PTP ${id} on ${acct(p.loanId)} marked Kept – no payment posted to the loan` })!;
    notifySupervisorsOfRmActivity({
      kind: 'PTP Kept',
      title: 'PTP marked Kept',
      message: `Promise ${formatBDT(p.promisedAmount)} marked Kept without a new payment posting.`,
      type: 'Success',
      route: '/ptp-calls?tab=list&filter=kept',
      rmId: p.rmId,
      loanId: p.loanId,
    });
    return kept;
  }
  if (status === 'Broken') {
    if (p.paidAmount > 0) throw new Error('A payment has already been recorded against this promise – it cannot be marked broken.');
    if (p.status === 'Broken') throw new Error('The promise is already marked broken.');
    need(o.remarks, 'Enter the reason the promise was broken.');
    const broken = updateRecord('ptps', id, { status: 'Broken', remarks: append(p.remarks, o.remarks) }, { action: 'PTP_BROKEN', description: `PTP ${id} on ${acct(p.loanId)} marked Broken: ${o.remarks!.trim()}` })!;
    notifySupervisorsOfRmActivity({
      kind: 'PTP Broken',
      title: 'PTP broken',
      message: `Promise ${formatBDT(p.promisedAmount)} marked Broken: ${o.remarks!.trim()}`,
      type: 'Warning',
      route: '/ptp-calls?tab=list&filter=broken',
      rmId: p.rmId,
      loanId: p.loanId,
    });
    return broken;
  }
  if (p.paidAmount > 0) throw new Error('A payment has already been recorded – the promise cannot be set back to Pending.');
  if (p.status === 'Pending') throw new Error('The promise is already pending.');
  return updateRecord('ptps', id, { status: 'Pending', remarks: append(p.remarks, o.remarks) }, { action: 'PTP_REOPENED', description: `PTP ${id} on ${acct(p.loanId)} set back to Pending` })!;
}

export function reschedulePtp(id: string, newDate: string, reason: string): Ptp {
  const p = getItem('ptps', id);
  if (!p) throw new Error('PTP not found.');
  assertLoanInScope(p.loanId);
  if (!isOpenPtp(p)) throw new Error('Only pending promises can be rescheduled.');
  if (!isDate(newDate) || newDate <= p.promisedDate) throw new Error('Choose a date after the current expected date.');
  need(reason, 'Enter the reason for rescheduling.');
  const max = getParamNumber('PTP_MAX_RESCHEDULES', 2);
  const count = p.rescheduleCount ?? 0;
  if (count >= max) throw new Error(`This promise has already been rescheduled ${count} time(s) – the limit is ${max}.`);
  return updateRecord('ptps', id, { status: 'Rescheduled', promisedDate: newDate, originalDate: p.originalDate ?? p.promisedDate, rescheduleCount: count + 1, remarks: append(p.remarks, `Rescheduled to ${newDate}: ${reason.trim()}`) }, { action: 'PTP_RESCHEDULED', description: `PTP ${id} on ${acct(p.loanId)} rescheduled ${p.promisedDate} → ${newDate}: ${reason.trim()}` })!;
}

export function deletePtp(id: string): void {
  const p = getItem('ptps', id);
  if (!p) throw new Error('PTP not found.');
  assertLoanInScope(p.loanId);
  if (p.paidAmount > 0 || getAll('recoveries').some((r) => r.ptpId === id)) throw new Error('Payments are recorded against this promise, so it cannot be deleted.');
  removeRecord('ptps', id, { action: 'PTP_DELETED', description: `PTP ${id} on ${acct(p.loanId)} deleted` });
}

/* ------------------------------ call schedule & calls ------------------------------ */
export interface ScheduleInput {
  loanId: string;
  rmId?: string;
  scheduledFor: string; // ISO datetime
  purpose: string;
  priority: TaskPriority;
  notes?: string;
}

export function scheduleCall(i: ScheduleInput): CallSchedule {
  const loan = requireLoan(i.loanId);
  if (!isLiveLoan(loan)) throw new Error(`Loan ${loan.accountNo} is ${loan.status}; calls can only be scheduled on live loans.`);
  const rm = requireRm(i.rmId || loan.rmId);
  const when = new Date(i.scheduledFor);
  if (Number.isNaN(when.getTime())) throw new Error('Select the call date and time.');
  if (when.getTime() < Date.now() - 60_000) throw new Error('A call cannot be scheduled in the past.');
  need(i.purpose, 'Select the purpose of the call.');
  if (getAll('call_schedules').some((s) => s.loanId === loan.id && s.status === 'Scheduled' && s.scheduledFor === when.toISOString())) throw new Error('A call is already scheduled for this account at that time.');
  return createRecord(
    'call_schedules',
    { loanId: loan.id, rmId: rm.id, scheduledFor: when.toISOString(), purpose: i.purpose, priority: i.priority, status: 'Scheduled', notes: (i.notes ?? '').trim(), rescheduleCount: 0 },
    { action: 'CALL_SCHEDULED', description: `Call scheduled for ${loan.accountNo} (${borrower(loan.id)}) at ${when.toLocaleString('en-GB')} – ${rm.name}` },
  );
}

export function rescheduleCall(id: string, scheduledFor: string, reason: string): CallSchedule {
  const s = getItem('call_schedules', id);
  if (!s) throw new Error('Scheduled call not found.');
  if (s.status !== 'Scheduled' && s.status !== 'Missed') throw new Error(`A ${s.status.toLowerCase()} call cannot be rescheduled.`);
  const when = new Date(scheduledFor);
  if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() - 60_000) throw new Error('Choose a future date and time.');
  need(reason, 'Enter the reason for rescheduling.');
  return updateRecord('call_schedules', id, { scheduledFor: when.toISOString(), status: 'Scheduled', rescheduleCount: (s.rescheduleCount ?? 0) + 1, notes: append(s.notes ?? '', `Rescheduled: ${reason.trim()}`) }, { action: 'CALL_RESCHEDULED', description: `Scheduled call ${id} on ${acct(s.loanId)} moved to ${when.toLocaleString('en-GB')}: ${reason.trim()}` })!;
}

export function setCallScheduleStatus(id: string, status: 'Cancelled' | 'Missed', reason: string): CallSchedule {
  const s = getItem('call_schedules', id);
  if (!s) throw new Error('Scheduled call not found.');
  if (s.status !== 'Scheduled') throw new Error('Only scheduled calls can be changed.');
  need(reason, 'Enter a reason.');
  if (status === 'Missed' && new Date(s.scheduledFor).getTime() > Date.now()) throw new Error('A future call cannot be marked missed.');
  return updateRecord('call_schedules', id, { status, notes: append(s.notes ?? '', `${status}: ${reason.trim()}`) }, { action: status === 'Cancelled' ? 'CALL_SCHEDULE_CANCELLED' : 'CALL_SCHEDULE_MISSED', description: `Scheduled call ${id} on ${acct(s.loanId)} ${status.toLowerCase()}: ${reason.trim()}` })!;
}

export interface CallInput {
  scheduleId?: string;
  loanId: string;
  rmId?: string;
  callDate: string; // ISO datetime
  direction: CallLog['direction'];
  outcome: CallOutcome;
  durationSec: number;
  notes: string;
  sentiment?: BorrowerSentiment;
  /** required when outcome = Callback Requested (ISO datetime) */
  callbackAt?: string;
  /** optional PTP captured on the call (outcome = Commitment) */
  ptp?: { promisedAmount: number; promisedDate: string; mode: string; confidence: PtpConfidence };
  recording?: AttachmentDraft | null;
}

export function recordCall(i: CallInput): { call: CallLog; ptp?: Ptp; followUp?: CallSchedule } {
  const loan = requireLoan(i.loanId);
  const rm = requireRm(i.rmId || loan.rmId, false);
  if (!CALL_OUTCOMES.includes(i.outcome)) throw new Error('Select the call outcome.');
  need(i.notes, 'Enter call notes.');
  const when = new Date(i.callDate);
  if (Number.isNaN(when.getTime())) throw new Error('Select the call date and time.');
  if (when.getTime() > Date.now() + 60_000) throw new Error('The call time cannot be in the future.');
  const noTalk = i.outcome === 'No Response' || i.outcome === 'Wrong Number';
  if (!noTalk && (!Number.isFinite(i.durationSec) || i.durationSec <= 0)) throw new Error('Enter the call duration in seconds.');
  let sched: CallSchedule | undefined;
  if (i.scheduleId) {
    sched = getItem('call_schedules', i.scheduleId);
    if (!sched) throw new Error('Scheduled call not found.');
    if (sched.status === 'Completed') throw new Error('This scheduled call has already been completed.');
  }
  if (i.outcome === 'Callback Requested') {
    const cb = i.callbackAt ? new Date(i.callbackAt) : undefined;
    if (!cb || Number.isNaN(cb.getTime())) throw new Error('Enter when the borrower asked to be called back.');
    if (cb.getTime() <= when.getTime()) throw new Error('The callback time must be after the call.');
  }
  if (i.recording && i.recording.kind !== 'audio' && i.recording.kind !== 'video') throw new Error('A call recording must be an audio or video file.');
  if (i.ptp) {
    if (i.outcome !== 'Commitment') throw new Error('A PTP can only be created from a call with the outcome "Commitment".');
    validatePtp(i.ptp, loan);
    need(i.sentiment, 'Select the borrower sentiment for the commitment.');
    if (getAll('ptps').some((p) => p.loanId === loan.id && isOpenPtp(p) && p.promisedDate === i.ptp!.promisedDate)) throw new Error(`An open PTP for ${loan.accountNo} already exists for ${i.ptp.promisedDate}.`);
    if (!isLiveLoan(loan)) throw new Error(`Loan ${loan.accountNo} is ${loan.status}; promises can only be recorded on live loans.`);
  }
  if (i.outcome === 'Callback Requested' && !isLiveLoan(loan)) throw new Error(`Loan ${loan.accountNo} is ${loan.status}; a follow-up call cannot be scheduled.`);

  const call = createRecord(
    'calls',
    { loanId: loan.id, rmId: rm.id, callDate: when.toISOString(), direction: i.direction, outcome: i.outcome, durationSec: noTalk ? 0 : Math.round(i.durationSec), notes: i.notes.trim(), sentiment: i.sentiment, nextActionDate: i.outcome === 'Callback Requested' ? i.callbackAt!.slice(0, 10) : undefined, scheduleId: i.scheduleId },
    { action: 'CALL_LOGGED', description: `${i.direction} call to ${loan.accountNo} (${borrower(loan.id)}): ${i.outcome}` },
  );
  let updatedCall = call;
  if (i.recording) {
    const att = saveAttachment('call', call.id, i.recording);
    updatedCall = updateRecord('calls', call.id, { attachmentId: att.id }, { silent: true })!;
  }
  if (sched) updateRecord('call_schedules', sched.id, { status: 'Completed', callId: call.id }, { action: 'CALL_SCHEDULE_COMPLETED', description: `Scheduled call ${sched.id} completed – ${i.outcome} (${call.id})` });

  let followUp: CallSchedule | undefined;
  if (i.outcome === 'Callback Requested') {
    followUp = scheduleCall({ loanId: loan.id, rmId: rm.id, scheduledFor: new Date(i.callbackAt!).toISOString(), purpose: 'Callback requested by borrower', priority: 'High', notes: `Follow-up to call ${call.id}` });
  }
  let ptp: Ptp | undefined;
  if (i.ptp) {
    ptp = createPtp({ loanId: loan.id, rmId: rm.id, ...i.ptp, sentiment: i.sentiment ?? 'Cooperative', remarks: `Commitment obtained on call ${call.id}. ${i.notes.trim()}`, callId: call.id });
    updatedCall = updateRecord('calls', call.id, { ptpId: ptp.id }, { silent: true })!;
  }
  if (i.outcome === 'Wrong Number' && !getAll('rm_tasks').some((t) => t.loanId === loan.id && t.category === 'Documentation' && isOpenTask(t))) {
    createTask({ title: `Verify contact details – ${borrower(loan.id) || loan.accountNo}`, description: `The number called for ${loan.accountNo} was reported wrong. Obtain a valid mobile number from the branch/CIF and update the borrower record.`, rmId: rm.status === 'Active' ? rm.id : undefined, loanId: loan.id, category: 'Documentation', priority: 'Medium', dueDate: addDays(todayISO(), 2), reason: 'Wrong number reported on call' }, 'Suggested', `WRONGNO:${loan.id}`);
  }
  notifySupervisorsOfRmActivity({
    kind: 'Call',
    title: 'RM call logged',
    message: `${i.direction} call – ${i.outcome}${ptp ? ` · PTP ${formatBDT(ptp.promisedAmount)}` : ''}.`,
    type: i.outcome === 'Wrong Number' || i.outcome === 'No Response' ? 'Warning' : 'Info',
    route: '/ptp-calls?tab=history',
    rmId: rm.id,
    loanId: loan.id,
  });
  return { call: updatedCall, ptp, followUp };
}

export function updateCallNotes(id: string, notes: string, sentiment?: BorrowerSentiment): CallLog {
  const c = getItem('calls', id);
  if (!c) throw new Error('Call not found.');
  need(notes, 'Call notes cannot be empty.');
  return updateRecord('calls', id, { notes: notes.trim(), sentiment: sentiment ?? c.sentiment }, { action: 'CALL_NOTES_UPDATED', description: `Notes of call ${id} on ${acct(c.loanId)} updated` })!;
}

export function attachCallRecording(callId: string, draft: AttachmentDraft): CallLog {
  const c = getItem('calls', callId);
  if (!c) throw new Error('Call not found.');
  if (draft.kind !== 'audio' && draft.kind !== 'video') throw new Error('A call recording must be an audio or video file.');
  if (c.attachmentId) removeAttachment(c.attachmentId);
  const att = saveAttachment('call', callId, draft);
  return updateRecord('calls', callId, { attachmentId: att.id }, { silent: true })!;
}

/* ------------------------------ incentives ------------------------------ */
export function getIncentiveConfig(): IncentiveConfig | undefined {
  return getAll('incentive_configs').find((c) => c.status === 'Active') ?? getAll('incentive_configs')[0];
}

export function saveIncentiveConfig(patch: Partial<Pick<IncentiveConfig, 'baseRatePct' | 'nplPremiumPct' | 'achievementBonusPct' | 'bonusThresholdPct' | 'monthlyCap' | 'remarks'>>): IncentiveConfig {
  const cfg = getIncentiveConfig();
  if (!cfg) throw new Error('No incentive configuration exists.');
  const next = { ...cfg, ...patch };
  const pctOk = (n: number, max: number) => Number.isFinite(n) && n >= 0 && n <= max;
  if (!pctOk(next.baseRatePct, 10)) throw new Error('The base rate must be between 0% and 10%.');
  if (!pctOk(next.nplPremiumPct, 10)) throw new Error('The NPL premium must be between 0% and 10%.');
  if (!pctOk(next.achievementBonusPct, 100)) throw new Error('The achievement bonus must be between 0% and 100%.');
  if (!pctOk(next.bonusThresholdPct, 500)) throw new Error('The bonus threshold must be between 0% and 500%.');
  if (!Number.isFinite(next.monthlyCap) || next.monthlyCap < 0) throw new Error('The monthly cap cannot be negative (use 0 for no cap).');
  const changed = (Object.keys(patch) as (keyof typeof patch)[]).filter((k) => String(patch[k]) !== String(cfg[k]));
  if (!changed.length) return cfg;
  return updateRecord('incentive_configs', cfg.id, patch, { action: 'INCENTIVE_RATES_CHANGED', description: `incentive rates changed (${changed.map((k) => `${k}: ${String(cfg[k])} → ${String(patch[k])}`).join('; ')}) – prototype assumption` })!;
}

export function calculateIncentives(period: string, rmIds?: string[]): { created: number; updated: number; skipped: number } {
  if (!/^\d{4}-\d{2}$/.test(period)) throw new Error('Select the incentive period.');
  if (period > monthKey(todayISO())) throw new Error('Incentives cannot be calculated for a future month.');
  const cfg = getIncentiveConfig();
  if (!cfg) throw new Error('No incentive configuration exists.');
  const data = rmDataNow();
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const rates = { baseRatePct: cfg.baseRatePct, nplPremiumPct: cfg.nplPremiumPct, achievementBonusPct: cfg.achievementBonusPct, bonusThresholdPct: cfg.bonusThresholdPct, monthlyCap: cfg.monthlyCap };
  for (const rm of data.rms.filter((r) => r.status === 'Active' && (!rmIds || rmIds.includes(r.id)))) {
    const calc = calculateIncentive(rm, period, rates, data);
    const rec = getAll('incentives').find((x) => x.rmId === rm.id && x.period === period);
    if (rec) {
      if (rec.status !== 'Calculated') { skipped += 1; continue; }
      updateRecord('incentives', rec.id, { ...calc, rates, configId: cfg.id, calculatedAt: new Date().toISOString() }, { action: 'INCENTIVE_RECALCULATED', description: `Incentive for ${rm.name} (${period}) recalculated: ${formatBDT(calc.incentiveAmount)}` });
      updated += 1;
    } else {
      createRecord('incentives', { rmId: rm.id, period, configId: cfg.id, ...calc, rates, status: 'Calculated', calculatedAt: new Date().toISOString() }, { action: 'INCENTIVE_CALCULATED', description: `Incentive for ${rm.name} (${period}) calculated: ${formatBDT(calc.incentiveAmount)} on recovery ${formatBDT(calc.recoveryAmount)} (sample rates)` });
      created += 1;
    }
  }
  createAuditLog({ module: MODULE_RM, action: 'INCENTIVE_RUN', entityType: 'RM Incentive', entityId: period, description: `Incentive calculation for ${period}: ${created} created, ${updated} recalculated, ${skipped} skipped (already submitted/approved/paid) – configurable prototype assumption` });
  return { created, updated, skipped };
}

function incentive(id: string): Incentive {
  const i = getItem('incentives', id);
  if (!i) throw new Error('Incentive record not found.');
  return i;
}
const incLabel = (i: Incentive) => `${getItem('rms', i.rmId)?.name ?? i.rmId} ${i.period}`;

export function submitIncentive(id: string): Incentive {
  const i = incentive(id);
  if (i.status !== 'Calculated') throw new Error(`Only calculated incentives can be submitted (this one is ${i.status}).`);
  if (i.incentiveAmount <= 0) throw new Error('There is no incentive amount to submit.');
  return updateRecord('incentives', id, { status: 'Pending Approval', submittedAt: new Date().toISOString() }, { action: 'INCENTIVE_SUBMITTED', description: `Incentive ${incLabel(i)} (${formatBDT(i.incentiveAmount)}) submitted for approval` })!;
}

export function approveIncentive(id: string, remarks?: string): Incentive {
  const i = incentive(id);
  if (i.status !== 'Pending Approval') throw new Error(`Only incentives pending approval can be approved (this one is ${i.status}).`);
  return updateRecord('incentives', id, { status: 'Approved', approvedByName: getActor().name, approvedAt: new Date().toISOString(), remarks: append(i.remarks ?? '', remarks) }, { action: 'INCENTIVE_APPROVED', description: `Incentive ${incLabel(i)} (${formatBDT(i.incentiveAmount)}) approved${remarks ? `: ${remarks}` : ''}` })!;
}

export function rejectIncentive(id: string, remarks: string): Incentive {
  const i = incentive(id);
  if (i.status !== 'Pending Approval') throw new Error('Only incentives pending approval can be returned.');
  need(remarks, 'Enter the reason for returning the incentive.');
  return updateRecord('incentives', id, { status: 'Calculated', submittedAt: undefined, remarks: append(i.remarks ?? '', `Returned: ${remarks.trim()}`) }, { action: 'INCENTIVE_RETURNED', description: `Incentive ${incLabel(i)} returned to Calculated: ${remarks.trim()}` })!;
}

export function markIncentivePaid(id: string, paymentRef: string, paidOn: string): Incentive {
  const i = incentive(id);
  if (i.status !== 'Approved') throw new Error('Only approved incentives can be marked paid.');
  need(paymentRef, 'Enter the payment reference.');
  if (!isDate(paidOn) || paidOn > todayISO()) throw new Error('The payment date cannot be in the future.');
  return updateRecord('incentives', id, { status: 'Paid', paidAt: new Date(`${paidOn}T12:00:00`).toISOString(), paymentRef: paymentRef.trim() }, { action: 'INCENTIVE_PAID', description: `Incentive ${incLabel(i)} (${formatBDT(i.incentiveAmount)}) marked paid – ref ${paymentRef.trim()} (simulated)` })!;
}

export { DEFAULT_INCENTIVE_RATES };

/* ------------------------------ escalations ------------------------------ */
export interface EscalationInput {
  rmId: string;
  loanId?: string;
  type: EscalationType;
  severity: WarningSeverity;
  title: string;
  description: string;
  supervisorId?: string;
}

function raiseAutoEscalation(c: { autoKey: string; rmId: string; loanId?: string; type: EscalationType; severity: WarningSeverity; title: string; description: string }): Escalation | undefined {
  if (getAll('escalations').some((e) => e.autoKey === c.autoKey)) return undefined;
  const rm = getItem('rms', c.rmId);
  const today = todayISO();
  return createRecord(
    'escalations',
    { rmId: c.rmId, loanId: c.loanId, type: c.type, severity: c.severity, title: c.title, description: c.description, raisedOn: today, raisedByName: 'System (auto-detection)', source: 'Auto-detected', supervisorId: rm?.supervisorId, level: 1, dueBy: addDays(today, SLA_DAYS[c.severity]), status: 'Open', autoKey: c.autoKey },
    { system: true, action: 'ESCALATION_AUTO_RAISED', description: `Escalation auto-raised: ${c.title} (${c.severity}) – ${rm?.name ?? c.rmId}` },
  );
}

export function raiseEscalation(i: EscalationInput): Escalation {
  const rm = requireRm(i.rmId, false);
  need(i.title, 'Enter a short title.');
  need(i.description, 'Describe the issue.');
  if (i.loanId) requireLoan(i.loanId);
  const today = todayISO();
  const rec = createRecord(
    'escalations',
    { rmId: rm.id, loanId: i.loanId, type: i.type, severity: i.severity, title: i.title.trim(), description: i.description.trim(), raisedOn: today, raisedByName: getActor().name, source: 'Manual', supervisorId: i.supervisorId || rm.supervisorId, level: 1, dueBy: addDays(today, SLA_DAYS[i.severity]), status: 'Open' },
    { action: 'ESCALATION_RAISED', description: `Escalation raised: ${i.title.trim()} (${i.severity}) – ${rm.name}` },
  );
  notifySupervisorsOfRmActivity({
    kind: 'Escalation',
    title: `${i.severity} escalation raised`,
    message: `${i.title.trim()} (${i.type}).`,
    type: i.severity === 'Critical' ? 'Critical' : i.severity === 'High' ? 'Warning' : 'Info',
    route: '/rm-performance?tab=escalations',
    rmId: rm.id,
    loanId: i.loanId,
  });
  return rec;
}

/** Run the automatic detection rules and raise an escalation for every new finding. */
export function runEscalationScan(): { raised: number; checkedRules: number } {
  const found = detectEscalations(rmDataNow(), todayISO());
  let raised = 0;
  for (const c of found) if (raiseAutoEscalation(c)) raised += 1;
  createAuditLog({ module: MODULE_RM, action: 'ESCALATION_SCAN', entityType: 'Supervisor Escalation', entityId: 'SCAN', description: `Escalation detection scan run: ${raised} new escalation(s) raised` });
  if (raised) {
    notifySupervisorsOfRmActivity({
      kind: 'Escalation',
      title: 'New supervisor escalations',
      message: `${raised} escalation(s) were auto-detected for RM follow-up.`,
      type: 'Warning',
      route: '/rm-performance?tab=escalations',
    });
  }
  return { raised, checkedRules: 6 };
}

function esc(id: string): Escalation {
  const e = getItem('escalations', id);
  if (!e) throw new Error('Escalation not found.');
  return e;
}

export function setEscalationStatus(id: string, status: EscalationStatus, note?: string): Escalation {
  const e = esc(id);
  if (e.status === status) throw new Error(`The escalation is already ${status.toLowerCase()}.`);
  const closing = status === 'Resolved' || status === 'Closed (No Action)';
  if (closing) need(note, status === 'Resolved' ? 'Enter the resolution.' : 'Enter why no action is needed.');
  return updateRecord(
    'escalations',
    id,
    { status, resolution: closing ? note!.trim() : status === 'Open' ? undefined : e.resolution, resolvedOn: closing ? todayISO() : undefined, resolvedByName: closing ? getActor().name : undefined },
    { action: `ESCALATION_${status.toUpperCase().replace(/[^A-Z]+/g, '_')}`, description: `Escalation "${e.title}" → ${status}${note ? `: ${note.trim()}` : ''}` },
  )!;
}

export function assignEscalation(id: string, supervisorId: string): Escalation {
  const e = esc(id);
  if (!getItem('users', supervisorId)) throw new Error('Select a valid supervisor.');
  return updateRecord('escalations', id, { supervisorId }, { action: 'ESCALATION_ASSIGNED', description: `Escalation "${e.title}" assigned to ${getItem('users', supervisorId)!.name}` })!;
}

export function escalateToHead(id: string, note: string): Escalation {
  const e = esc(id);
  if (e.level === 2) throw new Error('The escalation is already with the Recovery Head.');
  if (!isEscalationActive(e)) throw new Error('Closed escalations cannot be escalated further.');
  need(note, 'Enter why this needs the Recovery Head.');
  const roleId = getAll('roles').find((r) => r.name === 'Recovery Head')?.id;
  const head = getAll('users').find((u) => u.roleId === roleId && u.status === 'Active');
  const sev: WarningSeverity = e.severity === 'Low' ? 'Medium' : e.severity === 'Medium' ? 'High' : 'Critical';
  const rec = updateRecord('escalations', id, { level: 2, severity: sev, supervisorId: head?.id ?? e.supervisorId, dueBy: addDays(todayISO(), SLA_DAYS[sev]), status: 'Open', description: append(e.description, `Escalated to Recovery Head: ${note.trim()}`) }, { action: 'ESCALATION_ESCALATED', description: `Escalation "${e.title}" escalated to ${head?.name ?? 'Recovery Head'} (${sev}): ${note.trim()}` })!;
  notifySupervisorsOfRmActivity({
    kind: 'Escalation',
    title: 'Escalation reached Recovery Head',
    message: e.title,
    type: 'Critical',
    route: '/rm-performance?tab=escalations',
    rmId: e.rmId,
    loanId: e.loanId,
  });
  return rec;
}

const isEscalationActive = (e: Escalation) => e.status !== 'Resolved' && e.status !== 'Closed (No Action)';

export { formatBDTCompact };
