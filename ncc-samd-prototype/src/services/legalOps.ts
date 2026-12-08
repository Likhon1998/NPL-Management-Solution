/**
 * Legal Management operations (validated writes through the repository layer – LocalStorage + audit trail).
 * Every function throws an Error with a user-readable message when the input is not acceptable.
 *
 * Money rule: auction sale proceeds NEVER change a loan automatically. Only postAuctionProceeds() – an explicit, simulated
 * posting by an authorised user – creates a recovery and reduces the outstanding.
 */
import type {
  Auction,
  Collateral,
  CourtDiaryEntry,
  DiaryEntryType,
  DiaryStatus,
  LegalCase,
  LegalCost,
  LegalCostType,
  LegalReferral,
  Loan,
  NewspaperPublication,
  Recovery,
  Section33Kind,
  Section33Record,
  WorkOrder,
  WorkOrderPayment,
} from '../types';
import { addDays, formatBDT, formatDate, todayISO } from '../utils/format';
import { assertAnyModulePermission, assertModulePermission } from './auth';
import { createRecord, removeRecord, updateRecord } from './repository';
import { getAll, getItem } from './storage';
import { getActor } from './session';
import { applyRecoveryEffect, updateLoanAndRefreshRelatedData } from './loanService';
import { getParamNumber, isLiveLoan } from './derived';
import {
  CASE_STAGES,
  CASE_TYPES,
  COST_TYPES,
  DEFAULT_LEGAL_PARAMS,
  DIARY_TYPES,
  docsOf,
  isOpenCase,
  nextScheduledHearing,
  stagesOf,
  workOrderFinance,
  type LegalData,
  type LegalParams,
} from './legalEngine';
import { PAYMENT_MODES } from './rmEngine';

export const MODULE_LEGAL = 'Legal Management';

/* ------------------------------ data snapshot ------------------------------ */
export function legalDataNow(): LegalData {
  return {
    loans: getAll('loans'),
    customers: getAll('customers'),
    cases: getAll('legal_cases'),
    notices: getAll('legal_notices'),
    diary: getAll('court_diary'),
    costs: getAll('legal_costs'),
    auctions: getAll('auctions'),
    workOrders: getAll('work_orders'),
    section33: getAll('section33'),
    referrals: getAll('legal_referrals'),
    lawyers: getAll('panel_lawyers'),
    ptps: getAll('ptps'),
    collaterals: getAll('collaterals'),
    recoveries: getAll('recoveries'),
  };
}

export function legalParamsNow(): LegalParams {
  return {
    minDpd: getParamNumber('LEG_ACTION_DPD', DEFAULT_LEGAL_PARAMS.minDpd),
    minOutstanding: getParamNumber('LEG_ACTION_MIN_OUTSTANDING', DEFAULT_LEGAL_PARAMS.minOutstanding),
    brokenPtps: getParamNumber('LEG_ACTION_BROKEN_PTP', DEFAULT_LEGAL_PARAMS.brokenPtps),
    hearingAlertDays: getParamNumber('LEG_HEARING_ALERT_DAYS', DEFAULT_LEGAL_PARAMS.hearingAlertDays),
  };
}

/* ------------------------------ helpers ------------------------------ */
const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T00:00:00`).getTime());
const need = (v: unknown, msg: string) => {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (typeof v === 'number' && Number.isNaN(v))) throw new Error(msg);
};
const acct = (id?: string) => (id ? getItem('loans', id)?.accountNo ?? id : '—');
const append = (existing: string, extra?: string) => (extra?.trim() ? (existing ? `${existing} | ${extra.trim()}` : extra.trim()) : existing);
const stageIdx = (s: LegalCase['stage']) => CASE_STAGES.indexOf(s);

function requireLoan(id: string | undefined): Loan {
  const l = id ? getItem('loans', id) : undefined;
  if (!l) throw new Error('Select a valid loan account.');
  return l;
}
function requireCase(id: string | undefined): LegalCase {
  const c = id ? getItem('legal_cases', id) : undefined;
  if (!c) throw new Error('Legal case not found.');
  return c;
}
function requireOpenCase(id: string | undefined): LegalCase {
  const c = requireCase(id);
  if (c.status === 'Closed') throw new Error(`Case ${c.caseNo} is closed. Reopen it before making changes.`);
  return c;
}
function requireLawyer(id: string | undefined) {
  const l = id ? getItem('panel_lawyers', id) : undefined;
  if (!l) throw new Error('Select a panel lawyer.');
  if (l.status !== 'Active') throw new Error(`${l.name} is inactive and cannot be assigned to a case.`);
  return l;
}

/** Keep LegalCase.nextHearingDate equal to the earliest scheduled hearing in the court diary. */
function syncNextHearing(caseId: string): void {
  const c = getItem('legal_cases', caseId);
  if (!c || c.status === 'Closed') return;
  const next = nextScheduledHearing(getAll('court_diary'), caseId);
  if (next !== c.nextHearingDate) updateRecord('legal_cases', caseId, { nextHearingDate: next }, { silent: true, skipHooks: true });
}

/* ------------------------------ case numbers ------------------------------ */
export function nextCaseNo(caseType: string, year = new Date().getFullYear()): string {
  const prefix = caseType.startsWith('Artha') ? 'ARA Suit' : caseType.startsWith('Section 138') ? 'CR Case' : caseType.startsWith('Execution') ? 'Execution Case' : caseType.startsWith('Certificate') ? 'Certificate Case' : caseType.startsWith('Arbitration') ? 'Arbitration Case' : 'Civil Suit';
  const used = new Set(getAll('legal_cases').map((c) => c.caseNo.toLowerCase()));
  let n = getAll('legal_cases').filter((c) => c.caseNo.startsWith(prefix)).length + 101;
  while (used.has(`${prefix} no. ${n}/${year}`.toLowerCase())) n += 1;
  return `${prefix} No. ${n}/${year}`;
}

/* ------------------------------ referral decisions ------------------------------ */
export interface ReferralInput {
  loanId: string;
  decision: LegalReferral['decision'];
  reason: string;
  deferUntil?: string;
}

export function recordReferralDecision(i: ReferralInput, extra: { caseId?: string; noticeId?: string } = {}): LegalReferral {
  const loan = requireLoan(i.loanId);
  need(i.reason, 'Enter the reason for the decision.');
  if (i.decision === 'Defer' && (!isDate(i.deferUntil) || i.deferUntil <= todayISO())) throw new Error('Choose a future date to review the deferred account again.');
  return createRecord(
    'legal_referrals',
    { loanId: loan.id, decision: i.decision, reason: i.reason.trim(), decidedOn: todayISO(), deferUntil: i.decision === 'Defer' ? i.deferUntil : undefined, decidedByName: getActor().name, ...extra },
    { action: 'LEGAL_REFERRAL_DECISION', description: `${i.decision} for ${loan.accountNo}: ${i.reason.trim()}` },
  );
}

/* ------------------------------ legal notices ------------------------------ */
export function issueLegalNotice(loanId: string, noticeType: string, lawyerId: string, remarks = ''): string {
  const loan = requireLoan(loanId);
  const lawyer = requireLawyer(lawyerId);
  need(noticeType, 'Select the notice type.');
  const today = todayISO();
  const n = createRecord(
    'legal_notices',
    { loanId: loan.id, noticeType, issuedDate: today, dueDate: addDays(today, 15), deliveryStatus: 'Issued', lawyer: lawyer.name, lawyerId: lawyer.id, remarks: remarks.trim() || 'Issued from Legal Account Identification' },
    { action: 'NOTICE_ISSUED', description: `${noticeType} issued on ${loan.accountNo} through ${lawyer.name}` },
  );
  return n.id;
}

/* ------------------------------ cases ------------------------------ */
export interface CaseInput {
  caseNo?: string;
  loanId: string;
  caseType: string;
  court: string;
  district: string;
  lawyerId: string;
  legalOfficerId?: string;
  filingDate: string;
  claimAmount?: number;
  stage: LegalCase['stage'];
  nextHearingDate?: string;
  remarks?: string;
}

function validateCase(i: CaseInput, existing?: LegalCase) {
  const loan = requireLoan(i.loanId);
  if (!CASE_TYPES.includes(i.caseType)) throw new Error('Select a valid case type.');
  need(i.court, 'Select the court / tribunal.');
  need(i.district, 'Select the district.');
  if (!isDate(i.filingDate)) throw new Error('Enter the filing date.');
  if (i.filingDate > todayISO()) throw new Error('The filing date cannot be in the future.');
  if (!CASE_STAGES.includes(i.stage)) throw new Error('Select the case stage.');
  if (i.nextHearingDate) {
    if (!isDate(i.nextHearingDate)) throw new Error('The next hearing date is not valid.');
    if (i.nextHearingDate < i.filingDate) throw new Error('The next hearing date cannot be before the filing date.');
    if (i.stage === 'Disposed') throw new Error('A disposed case cannot have a next hearing date.');
  }
  const lawyer = requireLawyer(i.lawyerId);
  const caseNo = (i.caseNo?.trim() || nextCaseNo(i.caseType)).trim();
  if (getAll('legal_cases').some((c) => c.id !== existing?.id && c.caseNo.toLowerCase() === caseNo.toLowerCase())) throw new Error(`Case number "${caseNo}" already exists.`);
  const claim = i.claimAmount && i.claimAmount > 0 ? Math.round(i.claimAmount) : loan.totalClaim;
  if (!claim || claim <= 0) throw new Error('Enter the claim amount.');
  return { loan, lawyer, caseNo, claim };
}

export function createLegalCase(i: CaseInput, opts: { fromReferral?: boolean } = {}): LegalCase {
  const { loan, lawyer, caseNo, claim } = validateCase(i);
  if (!isLiveLoan(loan)) throw new Error(`Loan ${loan.accountNo} is ${loan.status}; a recovery case can only be filed on a live loan.`);
  if (getAll('legal_cases').some((c) => c.loanId === loan.id && c.caseType === i.caseType && isOpenCase(c))) throw new Error(`An open ${i.caseType} already exists on ${loan.accountNo}.`);
  const rec = createRecord(
    'legal_cases',
    {
      caseNo,
      loanId: loan.id,
      caseType: i.caseType,
      court: i.court,
      district: i.district,
      filingDate: i.filingDate,
      stage: i.stage,
      lawyer: lawyer.name,
      lawyerId: lawyer.id,
      legalOfficerId: i.legalOfficerId || (getItem('users', getActor().id) ? getActor().id : undefined),
      claimAmount: claim,
      nextHearingDate: i.nextHearingDate || undefined,
      status: 'Open',
      remarks: i.remarks?.trim() ?? '',
    },
    { action: 'CASE_CREATED', description: `${i.caseType} ${caseNo} filed on ${loan.accountNo} at ${i.court}; lawyer ${lawyer.name}; claim ${formatBDT(claim)}` },
  );
  const quiet = { silent: true, skipHooks: true } as const;
  if (i.stage !== 'Notice Issued') {
    createRecord('court_diary', diaryBase(rec, { entryType: 'Filing deadline', date: i.filingDate, title: 'Plaint filed / case registered', notes: `${i.caseType} registered at ${i.court}.`, status: 'Completed', outcome: 'Case number allotted' }), quiet);
  }
  if (i.nextHearingDate) {
    createRecord('court_diary', diaryBase(rec, { entryType: 'Hearing', date: i.nextHearingDate, title: 'Hearing', notes: '', status: 'Scheduled' }), quiet);
  }
  if (loan.status === 'Active' || loan.status === 'Rescheduled') {
    updateLoanAndRefreshRelatedData(loan.id, { status: 'In Litigation' }, { action: 'STATUS_CHANGE', description: `Loan ${loan.accountNo} moved to In Litigation (case ${caseNo})` });
  }
  if (opts.fromReferral) {
    recordReferralDecision({ loanId: loan.id, decision: 'Refer for legal action', reason: 'Referred from Legal Account Identification and case filed.' }, { caseId: rec.id });
  }
  return rec;
}

export function updateLegalCase(id: string, i: CaseInput): LegalCase {
  const c = requireCase(id);
  const { lawyer, caseNo, claim } = validateCase({ ...i, loanId: c.loanId }, c);
  if (c.status === 'Closed') throw new Error('A closed case cannot be edited. Reopen it first.');
  if (stageIdx(i.stage) < stageIdx(c.stage)) throw new Error(`The case cannot move backwards from "${c.stage}" to "${i.stage}".`);
  const rec = updateRecord(
    'legal_cases',
    id,
    { caseNo, caseType: i.caseType, court: i.court, district: i.district, filingDate: i.filingDate, stage: i.stage, lawyerId: lawyer.id, lawyer: lawyer.name, legalOfficerId: i.legalOfficerId || c.legalOfficerId, claimAmount: claim, nextHearingDate: i.nextHearingDate || undefined, remarks: i.remarks?.trim() ?? c.remarks },
    { action: 'CASE_UPDATED', description: `Case ${caseNo} updated (stage ${i.stage})` },
  )!;
  // a manually changed next hearing date is mirrored in the court diary
  if (i.nextHearingDate !== c.nextHearingDate) {
    const sched = getAll('court_diary').filter((e) => e.caseId === id && e.entryType === 'Hearing' && e.status === 'Scheduled');
    if (i.nextHearingDate) {
      if (sched[0]) updateRecord('court_diary', sched[0].id, { date: i.nextHearingDate }, { silent: true, skipHooks: true });
      else createRecord('court_diary', diaryBase(rec, { entryType: 'Hearing', date: i.nextHearingDate, title: 'Hearing', notes: '', status: 'Scheduled' }), { silent: true, skipHooks: true });
    } else sched.forEach((e) => updateRecord('court_diary', e.id, { status: 'Cancelled', outcome: 'Hearing date cleared from the case' }, { silent: true, skipHooks: true }));
  }
  return rec;
}

export function assignLawyer(caseId: string, lawyerId: string, reason: string): LegalCase {
  const c = requireOpenCase(caseId);
  const lawyer = requireLawyer(lawyerId);
  if (c.lawyerId === lawyer.id) throw new Error(`${lawyer.name} is already assigned to this case.`);
  need(reason, 'Enter the reason for the change of lawyer.');
  const rec = updateRecord(
    'legal_cases',
    caseId,
    { lawyerId: lawyer.id, lawyer: lawyer.name, remarks: append(c.remarks, `Lawyer changed to ${lawyer.name}: ${reason.trim()}`) },
    { action: 'LAWYER_ASSIGNED', description: `Case ${c.caseNo}: ${c.lawyer || 'no lawyer'} → ${lawyer.name} (${reason.trim()})` },
  )!;
  getAll('court_diary')
    .filter((e) => e.caseId === caseId && e.status === 'Scheduled')
    .forEach((e) => updateRecord('court_diary', e.id, { lawyerId: lawyer.id }, { silent: true, skipHooks: true }));
  return rec;
}

export function setCaseStatus(caseId: string, status: LegalCase['status'], reason: string): LegalCase {
  const c = requireCase(caseId);
  if (c.status === status) throw new Error(`The case is already ${status}.`);
  need(reason, status === 'Closed' ? 'Enter the closure reason.' : 'Enter the reason for the status change.');
  const today = todayISO();
  if (status === 'Closed') {
    const rec = updateRecord(
      'legal_cases',
      caseId,
      { status, closedOn: today, closureReason: reason.trim(), nextHearingDate: undefined, stage: c.stage === 'Disposed' ? c.stage : 'Disposed', remarks: append(c.remarks, `Closed: ${reason.trim()}`) },
      { action: 'CASE_CLOSED', description: `Case ${c.caseNo} closed: ${reason.trim()}` },
    )!;
    getAll('court_diary')
      .filter((e) => e.caseId === caseId && e.status === 'Scheduled')
      .forEach((e) => updateRecord('court_diary', e.id, { status: 'Cancelled', outcome: 'Case closed' }, { silent: true, skipHooks: true }));
    const loan = getItem('loans', c.loanId);
    const others = getAll('legal_cases').some((x) => x.loanId === c.loanId && x.id !== caseId && isOpenCase(x));
    if (loan && loan.status === 'In Litigation' && !others) updateLoanAndRefreshRelatedData(loan.id, { status: 'Active' }, { action: 'STATUS_CHANGE', description: `Loan ${loan.accountNo} returned to Active – case ${c.caseNo} closed` });
    return rec;
  }
  const rec = updateRecord(
    'legal_cases',
    caseId,
    { status, closedOn: undefined, closureReason: undefined, remarks: append(c.remarks, `${status === 'Open' ? (c.status === 'Closed' ? 'Reopened' : 'Resumed') : 'Put on hold'}: ${reason.trim()}`) },
    { action: c.status === 'Closed' ? 'CASE_REOPENED' : status === 'On Hold' ? 'CASE_ON_HOLD' : 'CASE_RESUMED', description: `Case ${c.caseNo} ${status === 'On Hold' ? 'put on hold' : c.status === 'Closed' ? 'reopened' : 'resumed'}: ${reason.trim()}` },
  )!;
  if (c.status === 'Closed') {
    const loan = getItem('loans', c.loanId);
    if (loan && (loan.status === 'Active' || loan.status === 'Rescheduled')) updateLoanAndRefreshRelatedData(loan.id, { status: 'In Litigation' }, { action: 'STATUS_CHANGE', description: `Loan ${loan.accountNo} moved to In Litigation – case ${c.caseNo} reopened` });
  }
  return rec;
}

export function deleteLegalCase(id: string): void {
  const c = requireCase(id);
  const linked = getAll('court_diary').some((e) => e.caseId === id && e.status !== 'Scheduled' && e.status !== 'Cancelled')
    || getAll('legal_costs').some((x) => x.caseId === id && x.status === 'Paid')
    || getAll('auctions').some((a) => a.caseId === id)
    || getAll('section33').some((s) => s.caseId === id);
  if (linked) throw new Error('This case has hearings, paid costs, auctions or Section 33 records. Close it instead of deleting it.');
  getAll('court_diary').filter((e) => e.caseId === id).forEach((e) => removeRecord('court_diary', e.id, { silent: true, skipHooks: true }));
  getAll('legal_costs').filter((x) => x.caseId === id).forEach((x) => removeRecord('legal_costs', x.id, { silent: true, skipHooks: true }));
  removeRecord('legal_cases', id, { action: 'CASE_DELETED', description: `Case ${c.caseNo} deleted` });
}

/* ------------------------------ court diary ------------------------------ */
function diaryBase(c: LegalCase, v: { entryType: DiaryEntryType; date: string; time?: string; title: string; notes: string; status: DiaryStatus; outcome?: string; nextDate?: string }): Omit<CourtDiaryEntry, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'> {
  return { caseId: c.id, loanId: c.loanId, lawyerId: c.lawyerId, enteredByName: getActor().name, ...v };
}

export interface DiaryInput {
  caseId: string;
  entryType: DiaryEntryType;
  date: string;
  time?: string;
  title: string;
  notes?: string;
  status?: DiaryStatus;
  outcome?: string;
}

export function addDiaryEntry(i: DiaryInput): CourtDiaryEntry {
  const c = requireOpenCase(i.caseId);
  if (!DIARY_TYPES.includes(i.entryType)) throw new Error('Select the entry type.');
  if (!isDate(i.date)) throw new Error('Enter the entry date.');
  need(i.title, 'Enter a title for the entry.');
  const status: DiaryStatus = i.status ?? (i.date < todayISO() ? 'Completed' : 'Scheduled');
  if (status === 'Scheduled' && i.date < todayISO()) throw new Error('A scheduled entry cannot be in the past. Mark it completed or choose a future date.');
  if (i.date < c.filingDate && i.entryType !== 'Other') throw new Error('The entry date cannot be before the case filing date.');
  if (status !== 'Scheduled' && i.date > todayISO()) throw new Error('A completed entry cannot be in the future.');
  const rec = createRecord('court_diary', diaryBase(c, { entryType: i.entryType, date: i.date, time: i.time || undefined, title: i.title.trim(), notes: i.notes?.trim() ?? '', status, outcome: i.outcome?.trim() || undefined }), {
    action: 'DIARY_ENTRY_ADDED',
    description: `Court diary: ${i.entryType} "${i.title.trim()}" on ${formatDate(i.date)} for case ${c.caseNo}`,
  });
  syncNextHearing(c.id);
  return rec;
}

export function cancelDiaryEntry(id: string, reason: string): CourtDiaryEntry {
  const e = getItem('court_diary', id);
  if (!e) throw new Error('Diary entry not found.');
  if (e.status !== 'Scheduled') throw new Error('Only scheduled entries can be cancelled.');
  need(reason, 'Enter the reason for cancelling.');
  const rec = updateRecord('court_diary', id, { status: 'Cancelled', outcome: reason.trim() }, { action: 'DIARY_ENTRY_CANCELLED', description: `Court diary entry "${e.title}" cancelled: ${reason.trim()}` })!;
  syncNextHearing(e.caseId);
  return rec;
}

export function completeDiaryEntry(id: string, outcome: string): CourtDiaryEntry {
  const e = getItem('court_diary', id);
  if (!e) throw new Error('Diary entry not found.');
  if (e.status !== 'Scheduled') throw new Error('Only scheduled entries can be completed.');
  if (e.entryType === 'Hearing') throw new Error('Use "Record hearing update" for hearings so the next date and stage are captured.');
  if (e.date > todayISO()) throw new Error('This entry is due in the future and cannot be completed yet.');
  need(outcome, 'Enter the outcome.');
  return updateRecord('court_diary', id, { status: 'Completed', outcome: outcome.trim() }, { action: 'DIARY_ENTRY_COMPLETED', description: `Court diary entry "${e.title}" completed: ${outcome.trim()}` })!;
}

export interface HearingUpdate {
  caseId: string;
  /** Scheduled diary entry being updated; when omitted a new completed hearing is logged */
  diaryId?: string;
  date: string;
  result: 'Completed' | 'Adjourned';
  outcome: string;
  stageAfter: LegalCase['stage'];
  nextDate?: string;
  remarks?: string;
}

export function recordHearing(i: HearingUpdate): LegalCase {
  const c = requireOpenCase(i.caseId);
  need(i.outcome, 'Enter the hearing outcome / order.');
  if (!isDate(i.date)) throw new Error('Enter the hearing date.');
  if (i.date > todayISO()) throw new Error('The hearing date cannot be in the future – only past or today\'s hearings can be recorded.');
  if (i.date < c.filingDate) throw new Error('The hearing date cannot be before the case filing date.');
  if (!CASE_STAGES.includes(i.stageAfter)) throw new Error('Select the stage after the hearing.');
  if (stageIdx(i.stageAfter) < stageIdx(c.stage)) throw new Error(`The case cannot move backwards from "${c.stage}" to "${i.stageAfter}".`);
  const disposed = i.stageAfter === 'Disposed';
  if (disposed && i.nextDate) throw new Error('A disposed case cannot have a next hearing date.');
  if (!disposed && !i.nextDate) throw new Error('Enter the next hearing date (or set the stage to Disposed).');
  if (i.nextDate && (!isDate(i.nextDate) || i.nextDate <= i.date)) throw new Error('The next hearing must be after the hearing being recorded.');
  if (i.nextDate && i.nextDate < todayISO()) throw new Error('The next hearing date cannot be in the past.');
  const entry = i.diaryId ? getItem('court_diary', i.diaryId) : undefined;
  if (i.diaryId && (!entry || entry.caseId !== c.id)) throw new Error('The selected diary entry does not belong to this case.');
  if (entry && entry.status !== 'Scheduled') throw new Error('That hearing has already been recorded.');
  const quiet = { silent: true, skipHooks: true } as const;
  const hearingNo = getAll('court_diary').filter((e) => e.caseId === c.id && e.entryType === 'Hearing' && (e.status === 'Completed' || e.status === 'Adjourned')).length + 1;
  if (entry) updateRecord('court_diary', entry.id, { date: i.date, status: i.result, outcome: i.outcome.trim(), nextDate: i.nextDate }, quiet);
  else createRecord('court_diary', diaryBase(c, { entryType: 'Hearing', date: i.date, title: `Hearing #${hearingNo}`, notes: i.remarks?.trim() ?? '', status: i.result, outcome: i.outcome.trim(), nextDate: i.nextDate }), quiet);
  if (i.nextDate) {
    // any other still-scheduled hearing is replaced by the new date
    getAll('court_diary')
      .filter((e) => e.caseId === c.id && e.entryType === 'Hearing' && e.status === 'Scheduled' && e.id !== entry?.id)
      .forEach((e) => updateRecord('court_diary', e.id, { status: 'Cancelled', outcome: 'Replaced by the next date fixed at the latest hearing' }, quiet));
    createRecord('court_diary', diaryBase(c, { entryType: 'Hearing', date: i.nextDate, title: `Hearing #${hearingNo + 1}`, notes: '', status: 'Scheduled' }), quiet);
  }
  const patch: Partial<LegalCase> = {
    stage: i.stageAfter,
    lastHearingDate: i.date > (c.lastHearingDate ?? '') ? i.date : c.lastHearingDate,
    nextHearingDate: i.nextDate,
    remarks: append(c.remarks, `${formatDate(i.date)}: ${i.outcome.trim()}`),
  };
  const rec = updateRecord('legal_cases', c.id, patch, { action: 'HEARING_RECORDED', description: `Hearing ${i.result.toLowerCase()} for ${c.caseNo} on ${formatDate(i.date)}: ${i.outcome.trim()}${i.nextDate ? `; next ${formatDate(i.nextDate)}` : ''}` })!;
  if (disposed) return setCaseStatus(c.id, 'Closed', `Case disposed – ${i.outcome.trim()}`);
  return rec;
}

/* ------------------------------ legal costs ------------------------------ */
export interface CostInput {
  caseId: string;
  costType: LegalCostType;
  amount: number;
  date: string;
  description: string;
  payee: string;
  status: LegalCost['status'];
  voucherNo?: string;
  auctionId?: string;
  recoverable?: boolean;
}

export function addLegalCost(i: CostInput): LegalCost {
  const c = requireCase(i.caseId);
  if (!COST_TYPES.includes(i.costType)) throw new Error('Select the cost type.');
  if (!Number.isFinite(i.amount) || i.amount <= 0) throw new Error('Enter a cost amount greater than zero.');
  if (!isDate(i.date)) throw new Error('Enter the cost date.');
  need(i.description, 'Enter a description of the cost.');
  need(i.payee, 'Enter who is paid (court, lawyer or vendor).');
  if (i.status === 'Paid' && i.date > todayISO()) throw new Error('A paid cost cannot be dated in the future.');
  if (i.status === 'Paid') need(i.voucherNo, 'Enter the payment voucher number for a paid cost.');
  if (i.costType === 'Auction-related' && i.auctionId) {
    const a = getItem('auctions', i.auctionId);
    if (!a || a.caseId !== c.id) throw new Error('The selected auction does not belong to this case.');
  }
  return createRecord(
    'legal_costs',
    { caseId: c.id, loanId: c.loanId, costType: i.costType, amount: Math.round(i.amount), date: i.date, description: i.description.trim(), payee: i.payee.trim(), voucherNo: i.voucherNo?.trim() || undefined, status: i.status, auctionId: i.auctionId || undefined, recoverable: i.recoverable ?? i.costType === 'Court Fee', paidOn: i.status === 'Paid' ? i.date : undefined },
    { action: 'LEGAL_COST_ADDED', description: `${i.costType} of ${formatBDT(i.amount)} (${i.status}) added to case ${c.caseNo}` },
  );
}

export function advanceLegalCost(id: string, status: 'Approved' | 'Paid', voucherNo?: string): LegalCost {
  assertAnyModulePermission('legal', ['edit', 'approve'], status === 'Paid' ? 'Pay legal cost' : 'Approve legal cost');
  const x = getItem('legal_costs', id);
  if (!x) throw new Error('Cost entry not found.');
  if (x.status === 'Paid') throw new Error('This cost has already been paid.');
  if (status === 'Approved' && x.status !== 'Estimated') throw new Error('Only Estimated costs can be approved.');
  if (status === 'Approved' && x.status === 'Approved') throw new Error('This cost is already approved.');
  if (status === 'Paid' && !['Estimated', 'Approved'].includes(x.status)) throw new Error('Only Estimated or Approved costs can be marked paid.');
  if (status === 'Paid') need(voucherNo, 'Enter the payment voucher number.');
  return updateRecord('legal_costs', id, { status, voucherNo: voucherNo?.trim() || x.voucherNo, paidOn: status === 'Paid' ? todayISO() : x.paidOn }, { action: status === 'Paid' ? 'LEGAL_COST_PAID' : 'LEGAL_COST_APPROVED', description: `${x.costType} of ${formatBDT(x.amount)} ${status === 'Paid' ? `paid (voucher ${voucherNo?.trim()})` : 'approved'} on case ${getItem('legal_cases', x.caseId)?.caseNo ?? x.caseId}` })!;
}

export function deleteLegalCost(id: string): void {
  assertModulePermission('legal', 'delete', 'Delete legal cost');
  const x = getItem('legal_costs', id);
  if (!x) throw new Error('Cost entry not found.');
  if (x.status === 'Paid') throw new Error('A paid cost cannot be deleted.');
  removeRecord('legal_costs', id, { action: 'LEGAL_COST_DELETED', description: `${x.costType} estimate of ${formatBDT(x.amount)} deleted` });
}

/* ------------------------------ auctions ------------------------------ */
export interface AuctionInput {
  caseId: string;
  collateralId: string;
  auctionType: string;
  reservePrice: number;
  auctionDate: string;
  venue: string;
  attempt: number;
  remarks?: string;
}

export function createAuction(i: AuctionInput): Auction {
  const c = requireOpenCase(i.caseId);
  const col = i.collateralId ? getItem('collaterals', i.collateralId) : undefined;
  if (!col || col.loanId !== c.loanId) throw new Error('Select a collateral that belongs to this case\'s loan.');
  if (col.status === 'Sold' || col.status === 'Released') throw new Error(`This collateral is ${col.status} and cannot be auctioned.`);
  if (!Number.isFinite(i.reservePrice) || i.reservePrice <= 0) throw new Error('Enter the reserve price.');
  if (!isDate(i.auctionDate) || i.auctionDate < todayISO()) throw new Error('Choose a future auction date.');
  need(i.venue, 'Enter the auction venue.');
  need(i.auctionType, 'Select the auction type.');
  if (!Number.isInteger(i.attempt) || i.attempt < 1) throw new Error('The auction attempt must be 1 or more.');
  if (getAll('auctions').some((a) => a.collateralId === col.id && ['Planned', 'Notice Published', 'Postponed', 'Held'].includes(a.status))) throw new Error('This collateral already has an open auction.');
  const no = `AUC-${new Date().getFullYear()}-${String(getAll('auctions').length + 1).padStart(3, '0')}`;
  const rec = createRecord(
    'auctions',
    { auctionNo: no, caseId: c.id, loanId: c.loanId, collateralId: col.id, auctionType: i.auctionType, attempt: i.attempt, reservePrice: Math.round(i.reservePrice), auctionDate: i.auctionDate, venue: i.venue.trim(), status: 'Planned', publications: [], remarks: i.remarks?.trim() ?? '' },
    { action: 'AUCTION_CREATED', description: `Auction ${no} planned for ${formatDate(i.auctionDate)} on ${acct(c.loanId)} (reserve ${formatBDT(i.reservePrice)})` },
  );
  if (col.status === 'Held') updateRecord('collaterals', col.id, { status: 'Under Auction' }, { action: 'COLLATERAL_STATUS', description: `Collateral ${col.id} marked Under Auction (${no})` });
  return rec;
}

export function updateAuction(id: string, patch: { auctionDate?: string; reservePrice?: number; venue?: string; remarks?: string; status?: 'Postponed' | 'Cancelled' | 'Planned' }): Auction {
  const a = getItem('auctions', id);
  if (!a) throw new Error('Auction not found.');
  if (a.status === 'Sold' || a.status === 'Cancelled') throw new Error(`A ${a.status.toLowerCase()} auction cannot be changed.`);
  if (patch.auctionDate !== undefined && (!isDate(patch.auctionDate) || patch.auctionDate < todayISO())) throw new Error('Choose a future auction date.');
  if (patch.reservePrice !== undefined && (!Number.isFinite(patch.reservePrice) || patch.reservePrice <= 0)) throw new Error('Enter a valid reserve price.');
  if (patch.status === 'Postponed') need(patch.remarks, 'Enter the reason for postponing the auction.');
  if (patch.status === 'Cancelled') need(patch.remarks, 'Enter the reason for cancelling the auction.');
  const status = patch.status ?? (a.status === 'Postponed' && patch.auctionDate ? (a.publications.length ? 'Notice Published' : 'Planned') : a.status);
  const rec = updateRecord('auctions', id, { auctionDate: patch.auctionDate ?? a.auctionDate, reservePrice: patch.reservePrice ? Math.round(patch.reservePrice) : a.reservePrice, venue: patch.venue?.trim() || a.venue, remarks: append(a.remarks, patch.remarks), status }, { action: patch.status === 'Cancelled' ? 'AUCTION_CANCELLED' : patch.status === 'Postponed' ? 'AUCTION_POSTPONED' : 'AUCTION_UPDATED', description: `Auction ${a.auctionNo} ${patch.status ? patch.status.toLowerCase() : 'updated'}${patch.remarks ? `: ${patch.remarks.trim()}` : ''}` })!;
  if (patch.status === 'Cancelled') releaseCollateralIfIdle(a);
  return rec;
}

function releaseCollateralIfIdle(a: Auction) {
  const col = a.collateralId ? getItem('collaterals', a.collateralId) : undefined;
  if (!col || col.status !== 'Under Auction') return;
  const other = getAll('auctions').some((x) => x.id !== a.id && x.collateralId === col.id && ['Planned', 'Notice Published', 'Postponed', 'Held'].includes(x.status));
  if (!other) updateRecord('collaterals', col.id, { status: 'Held' }, { action: 'COLLATERAL_STATUS', description: `Collateral ${col.id} returned to Held after auction ${a.auctionNo}` });
}

export interface PublicationInput {
  newspaper: string;
  language: NewspaperPublication['language'];
  publishedOn: string;
  adRef: string;
  cost: number;
  recordCost: boolean;
}

export function addPublication(auctionId: string, p: PublicationInput): Auction {
  const a = getItem('auctions', auctionId);
  if (!a) throw new Error('Auction not found.');
  if (['Sold', 'Unsold', 'Cancelled', 'Held'].includes(a.status)) throw new Error(`Publications cannot be added to a ${a.status.toLowerCase()} auction.`);
  need(p.newspaper, 'Enter the newspaper name.');
  need(p.adRef, 'Enter the advertisement reference.');
  if (!isDate(p.publishedOn)) throw new Error('Enter the publication date.');
  if (p.publishedOn > todayISO()) throw new Error('The publication date cannot be in the future.');
  if (p.publishedOn > a.auctionDate) throw new Error('The publication cannot be after the auction date.');
  if (!Number.isFinite(p.cost) || p.cost < 0) throw new Error('Enter the advertisement cost (0 if none).');
  const pub: NewspaperPublication = { id: `${a.id}-P${a.publications.length + 1}`, newspaper: p.newspaper.trim(), language: p.language, publishedOn: p.publishedOn, adRef: p.adRef.trim(), cost: Math.round(p.cost) };
  const rec = updateRecord('auctions', auctionId, { publications: [...a.publications, pub], status: a.status === 'Planned' ? 'Notice Published' : a.status }, { action: 'AUCTION_PUBLICATION_ADDED', description: `Auction ${a.auctionNo}: notice published in ${pub.newspaper} (${pub.language}) on ${formatDate(pub.publishedOn)}` })!;
  if (p.recordCost && pub.cost > 0) {
    createRecord('legal_costs', { caseId: a.caseId, loanId: a.loanId, costType: 'Auction-related', amount: pub.cost, date: pub.publishedOn, description: `Newspaper publication – ${pub.newspaper}`, payee: pub.newspaper, status: 'Approved', auctionId: a.id, recoverable: true }, { action: 'LEGAL_COST_ADDED', description: `Auction-related cost of ${formatBDT(pub.cost)} recorded for ${a.auctionNo}` });
  }
  return rec;
}

export interface AuctionResult {
  result: 'Sold' | 'Unsold';
  bidder?: string;
  soldAmount?: number;
  saleDate: string;
  remarks?: string;
}

/** Record the outcome of an auction. Does NOT touch the loan – proceeds are posted separately and explicitly. */
export function recordAuctionResult(id: string, r: AuctionResult): Auction {
  const a = getItem('auctions', id);
  if (!a) throw new Error('Auction not found.');
  if (a.status === 'Sold' || a.status === 'Unsold' || a.status === 'Cancelled') throw new Error(`This auction is already ${a.status.toLowerCase()}.`);
  if (!isDate(r.saleDate)) throw new Error('Enter the auction date.');
  if (r.saleDate > todayISO()) throw new Error('The result cannot be recorded before the auction date.');
  if (r.result === 'Sold') {
    need(r.bidder, 'Enter the successful bidder.');
    if (!Number.isFinite(r.soldAmount) || (r.soldAmount ?? 0) <= 0) throw new Error('Enter the sale amount.');
    if ((r.soldAmount ?? 0) < a.reservePrice * 0.5) throw new Error('The sale amount is below 50% of the reserve price – obtain a court order and revise the reserve price first.');
  }
  const rec = updateRecord(
    'auctions',
    id,
    r.result === 'Sold'
      ? { status: 'Sold', bidder: r.bidder!.trim(), bidAmount: Math.round(r.soldAmount!), soldAmount: Math.round(r.soldAmount!), saleDate: r.saleDate, auctionDate: r.saleDate, proceedsPosted: a.proceedsPosted ?? 0, remarks: append(a.remarks, r.remarks) }
      : { status: 'Unsold', saleDate: r.saleDate, auctionDate: r.saleDate, remarks: append(a.remarks, r.remarks || 'No acceptable bid received.') },
    { action: r.result === 'Sold' ? 'AUCTION_SOLD' : 'AUCTION_UNSOLD', description: `Auction ${a.auctionNo} ${r.result === 'Sold' ? `sold for ${formatBDT(r.soldAmount ?? 0)} to ${r.bidder?.trim()} – proceeds not yet posted to the loan` : 'closed unsold'}` },
  )!;
  const col = a.collateralId ? getItem('collaterals', a.collateralId) : undefined;
  if (col) {
    if (r.result === 'Sold') updateRecord('collaterals', col.id, { status: 'Sold' }, { action: 'COLLATERAL_STATUS', description: `Collateral ${col.id} marked Sold at auction ${a.auctionNo}` });
    else releaseCollateralIfIdle({ ...a, status: 'Unsold' });
  }
  return rec;
}

export interface ProceedsInput {
  amount: number;
  date: string;
  mode: string;
  reference?: string;
}

/** Explicit, simulated posting of auction proceeds to the loan account as a recovery. */
export function postAuctionProceeds(id: string, i: ProceedsInput): { auction: Auction; recovery: Recovery } {
  const a = getItem('auctions', id);
  if (!a) throw new Error('Auction not found.');
  if (a.status !== 'Sold') throw new Error('Proceeds can only be posted for a sold auction.');
  const loan = requireLoan(a.loanId);
  if (!isLiveLoan(loan)) throw new Error(`Loan ${loan.accountNo} is ${loan.status}; payments can only be posted to live loans.`);
  if (!Number.isFinite(i.amount) || i.amount <= 0) throw new Error('Enter the amount to post.');
  if (!isDate(i.date) || i.date > todayISO()) throw new Error('The posting date cannot be in the future.');
  if (i.date < (a.saleDate ?? '')) throw new Error('The posting date cannot be before the sale date.');
  if (!PAYMENT_MODES.includes(i.mode)) throw new Error('Select the payment mode.');
  const remaining = (a.soldAmount ?? 0) - (a.proceedsPosted ?? 0);
  if (remaining <= 0) throw new Error('All sale proceeds have already been posted.');
  if (i.amount > remaining + 0.5) throw new Error(`The amount exceeds the proceeds not yet posted (${formatBDT(remaining)}).`);
  if (i.amount > loan.outstanding) throw new Error(`The amount exceeds the loan outstanding (${formatBDT(loan.outstanding)}).`);
  const amount = Math.round(i.amount);
  const recovery = createRecord(
    'recoveries',
    { loanId: loan.id, rmId: loan.rmId, amount, date: i.date, mode: i.mode as Recovery['mode'], reference: i.reference?.trim() || `${a.auctionNo}-PROCEEDS`, remarks: `Auction sale proceeds – ${a.auctionNo} (simulated posting)`, source: 'Auction / Legal' },
    { action: 'AUCTION_PROCEEDS_POSTED', description: `Auction proceeds of ${formatBDT(amount)} from ${a.auctionNo} posted to ${loan.accountNo} (simulated)` },
  );
  applyRecoveryEffect(recovery, 1);
  const auction = updateRecord('auctions', id, { proceedsPosted: (a.proceedsPosted ?? 0) + amount }, { silent: true })!;
  return { auction, recovery };
}

/* ------------------------------ work orders ------------------------------ */
export interface WorkOrderInput {
  loanId: string;
  caseId?: string;
  collateralId?: string;
  vendorName: string;
  vendorType: string;
  workType: string;
  orderDate: string;
  dueDate: string;
  totalFee: number;
  advance?: number;
  advanceRef?: string;
  remarks?: string;
}

export function createWorkOrder(i: WorkOrderInput): WorkOrder {
  const loan = requireLoan(i.loanId);
  need(i.vendorName, 'Enter the vendor / firm name.');
  need(i.workType, 'Select the type of work.');
  if (!isDate(i.orderDate)) throw new Error('Enter the order date.');
  if (!isDate(i.dueDate) || i.dueDate < i.orderDate) throw new Error('The due date cannot be before the order date.');
  if (!Number.isFinite(i.totalFee) || i.totalFee <= 0) throw new Error('Enter the total fee.');
  const advance = i.advance && i.advance > 0 ? Math.round(i.advance) : 0;
  if (advance > i.totalFee) throw new Error('The advance cannot exceed the total fee.');
  if (i.caseId) {
    const c = getItem('legal_cases', i.caseId);
    if (!c || c.loanId !== loan.id) throw new Error('The selected case does not belong to this loan.');
  }
  if (i.collateralId) {
    const col = getItem('collaterals', i.collateralId);
    if (!col || col.loanId !== loan.id) throw new Error('The selected collateral does not belong to this loan.');
  }
  const n = getAll('work_orders').length + 1;
  const no = `WO-COL-${new Date().getFullYear()}-${String(n).padStart(3, '0')}`;
  const payments: WorkOrderPayment[] = advance ? [{ id: `${no}-P1`, kind: 'Advance', amount: advance, date: i.orderDate > todayISO() ? todayISO() : i.orderDate, reference: i.advanceRef?.trim() || `ADV-${no}` }] : [];
  return createRecord(
    'work_orders',
    { workOrderNo: no, loanId: loan.id, caseId: i.caseId || undefined, collateralId: i.collateralId || undefined, vendorName: i.vendorName.trim(), vendorType: i.vendorType, workType: i.workType, orderDate: i.orderDate, dueDate: i.dueDate, totalFee: Math.round(i.totalFee), payments, status: 'Issued', remarks: i.remarks?.trim() ?? '' },
    { action: 'WORK_ORDER_ISSUED', description: `Work order ${no} (${i.workType}) issued to ${i.vendorName.trim()} for ${acct(loan.id)}; fee ${formatBDT(i.totalFee)}${advance ? `, advance ${formatBDT(advance)}` : ''}` },
  );
}

export interface WorkOrderPaymentInput {
  kind: WorkOrderPayment['kind'];
  amount: number;
  date: string;
  reference?: string;
}

export function recordWorkOrderPayment(id: string, p: WorkOrderPaymentInput): WorkOrder {
  const w = getItem('work_orders', id);
  if (!w) throw new Error('Work order not found.');
  if (w.status === 'Cancelled') throw new Error('This work order is cancelled.');
  const fin = workOrderFinance(w, todayISO());
  if (!Number.isFinite(p.amount) || p.amount <= 0) throw new Error('Enter the payment amount.');
  if (!isDate(p.date) || p.date > todayISO()) throw new Error('The payment date cannot be in the future.');
  if (p.date < w.orderDate) throw new Error('The payment date cannot be before the order date.');
  if (fin.remaining <= 0) throw new Error('This work order has already been paid in full.');
  if (p.amount > fin.remaining + 0.5) throw new Error(`The amount exceeds the remaining fee (${formatBDT(fin.remaining)}).`);
  if (p.kind === 'Advance' && w.payments.some((x) => x.kind === 'Advance')) throw new Error('An advance has already been paid for this work order.');
  if (p.kind === 'Advance' && w.payments.length) throw new Error('The advance must be the first payment.');
  const amount = Math.round(p.amount);
  if (p.kind === 'Remaining' && Math.abs(amount - fin.remaining) > 0.5) throw new Error(`A final payment must clear the remaining fee exactly (${formatBDT(fin.remaining)}). Use "Part payment" for a smaller amount.`);
  if (p.kind === 'Part' && amount >= fin.remaining - 0.5) throw new Error('This payment clears the remaining fee – record it as the final payment.');
  const pay: WorkOrderPayment = { id: `${w.workOrderNo}-P${w.payments.length + 1}`, kind: p.kind, amount, date: p.date, reference: p.reference?.trim() || `${p.kind === 'Advance' ? 'ADV' : p.kind === 'Part' ? 'PRT' : 'FIN'}-${w.workOrderNo}` };
  return updateRecord('work_orders', id, { payments: [...w.payments, pay] }, { action: 'WORK_ORDER_PAYMENT', description: `${p.kind} payment of ${formatBDT(amount)} recorded on ${w.workOrderNo} (${w.vendorName}); remaining ${formatBDT(fin.remaining - amount)}` })!;
}

export function setWorkOrderStatus(id: string, status: WorkOrder['status'], remarks = ''): WorkOrder {
  const w = getItem('work_orders', id);
  if (!w) throw new Error('Work order not found.');
  if (w.status === status) throw new Error(`The work order is already ${status}.`);
  if (w.status === 'Completed' || w.status === 'Cancelled') throw new Error(`A ${w.status.toLowerCase()} work order cannot be changed.`);
  const fin = workOrderFinance(w, todayISO());
  if (status === 'Cancelled') {
    need(remarks, 'Enter the reason for cancelling.');
    if (fin.paid > 0) throw new Error(`${formatBDT(fin.paid)} has already been paid. Recover the advance from the vendor and note it before cancelling – cancellation is blocked while payments exist.`);
  }
  if (status === 'Completed') need(remarks, 'Enter a completion note (what was delivered).');
  return updateRecord('work_orders', id, { status, completedOn: status === 'Completed' ? todayISO() : undefined, remarks: append(w.remarks, remarks) }, { action: status === 'Completed' ? 'WORK_ORDER_COMPLETED' : status === 'Cancelled' ? 'WORK_ORDER_CANCELLED' : 'WORK_ORDER_STARTED', description: `Work order ${w.workOrderNo} → ${status}${remarks ? `: ${remarks.trim()}` : ''}${status === 'Completed' && fin.remaining > 0 ? ` (remaining fee ${formatBDT(fin.remaining)} still unpaid)` : ''}` })!;
}

/* ------------------------------ Section 33(5) / 33(7) ------------------------------ */
export function createSection33(kind: Section33Kind, caseId: string, collateralId?: string): Section33Record {
  const c = requireCase(caseId);
  if (getAll('section33').some((s) => s.kind === kind && s.caseId === caseId && (!collateralId || s.collateralId === collateralId))) throw new Error(`A ${kind} record already exists for this case${collateralId ? ' and property' : ''}.`);
  const col: Collateral | undefined = collateralId ? getItem('collaterals', collateralId) : getAll('collaterals').find((x) => x.loanId === c.loanId && x.status !== 'Released');
  if (!col || col.loanId !== c.loanId) throw new Error('Select a property that belongs to this case\'s loan.');
  return createRecord(
    'section33',
    { kind, caseId, loanId: c.loanId, collateralId: col.id, stage: 'Not Started', propertyDescription: col.description, propertyValue: col.forcedSaleValue, pendingDocs: docsOf(kind).map((name) => ({ name, received: false })), remarks: '' },
    { action: 'S33_CREATED', description: `Section ${kind} tracking started for case ${c.caseNo} (${col.type})` },
  );
}

export interface Section33Update {
  stage: string;
  applicationDate?: string;
  orderDate?: string;
  referenceNo?: string;
  issuedDate?: string;
  remarks?: string;
}

export function updateSection33(id: string, u: Section33Update): Section33Record {
  const r = getItem('section33', id);
  if (!r) throw new Error('Record not found.');
  const stages = stagesOf(r.kind);
  const to = stages.indexOf(u.stage);
  const from = stages.indexOf(r.stage);
  if (to < 0) throw new Error('Select a valid stage.');
  if (to < from) throw new Error(`The stage cannot move backwards from "${r.stage}".`);
  const today = todayISO();
  for (const [label, v] of [['Application date', u.applicationDate], ['Order date', u.orderDate], ['Issue date', u.issuedDate]] as const) {
    if (v && (!isDate(v) || v > today)) throw new Error(`${label} is not valid or is in the future.`);
  }
  if (to >= 1) need(u.applicationDate, 'Enter the application date.');
  if (to >= 2 && u.applicationDate && u.orderDate && u.orderDate < u.applicationDate) throw new Error('The order date cannot be before the application date.');
  const complete = to === stages.length - 1;
  if (complete) {
    need(u.referenceNo, r.kind === '33(5)' ? 'Enter the certificate reference number.' : 'Enter the order / ownership reference number.');
    need(u.issuedDate, 'Enter the issue date.');
    const pending = r.pendingDocs.filter((d) => !d.received);
    if (pending.length) throw new Error(`${pending.length} document(s) are still pending: ${pending.map((d) => d.name).join(', ')}. Mark them received before completing.`);
  }
  return updateRecord('section33', id, { stage: u.stage, applicationDate: u.applicationDate || r.applicationDate, orderDate: u.orderDate || r.orderDate, referenceNo: u.referenceNo?.trim() || r.referenceNo, issuedDate: complete ? u.issuedDate : r.issuedDate, remarks: append(r.remarks, u.remarks) }, { action: 'S33_STAGE', description: `Section ${r.kind} for case ${getItem('legal_cases', r.caseId)?.caseNo ?? r.caseId}: ${r.stage} → ${u.stage}` })!;
}

export function setSection33Doc(id: string, name: string, received: boolean): Section33Record {
  const r = getItem('section33', id);
  if (!r) throw new Error('Record not found.');
  const d = r.pendingDocs.find((x) => x.name === name);
  if (!d) throw new Error('Document not found in the checklist.');
  if (r.stage === stagesOf(r.kind)[stagesOf(r.kind).length - 1]) throw new Error('This record is complete – checklist changes are locked.');
  const docs = r.pendingDocs.map((x) => (x.name === name ? { ...x, received, receivedOn: received ? todayISO() : undefined } : x));
  return updateRecord('section33', id, { pendingDocs: docs }, { action: received ? 'S33_DOC_RECEIVED' : 'S33_DOC_PENDING', description: `Section ${r.kind}: "${name}" marked ${received ? 'received' : 'pending'}` })!;
}

export function addSection33Doc(id: string, name: string): Section33Record {
  const r = getItem('section33', id);
  if (!r) throw new Error('Record not found.');
  need(name, 'Enter the document name.');
  if (r.pendingDocs.some((x) => x.name.toLowerCase() === name.trim().toLowerCase())) throw new Error('That document is already in the checklist.');
  return updateRecord('section33', id, { pendingDocs: [...r.pendingDocs, { name: name.trim(), received: false }] }, { action: 'S33_DOC_ADDED', description: `Section ${r.kind}: required document "${name.trim()}" added` })!;
}
