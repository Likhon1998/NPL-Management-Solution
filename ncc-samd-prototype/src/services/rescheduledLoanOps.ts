/**
 * Manual input for rescheduled loans.
 * Staff upload (or enter) rescheduled-loan data; the simulated CBS schedule service
 * returns the repayment schedule, which is stored with the record and applied to the loan.
 */
import type {
  Customer,
  Loan,
  RescheduledLoanImport,
  RescheduledLoanInput,
  RescheduledLoanPrevious,
  RescheduledScheduleRow,
} from '../types';
import { addMonths, todayISO } from '../utils/format';
import { assertAnyModulePermission } from './auth';
import { calculateInstallment, isLiveStatus } from './business';
import { parseCsv, toCsv } from './cbsImport';
import { isLoanInScope, resolveDataScope } from './dataScope';
import { updateLoanAndRefreshRelatedData } from './loanService';
import { createAuditLog, createRecord, pushNotification, updateRecord } from './repository';
import { getActor } from './session';
import { getAll, getItem } from './storage';

export const RESCHEDULED_REQUIRED_COLUMNS = ['AccountNo', 'CIF', 'RescheduleDate', 'NewTenureMonths', 'NewInterestRate'] as const;
export const RESCHEDULED_OPTIONAL_COLUMNS = ['NewInstallment', 'DownPaymentAmount', 'OutstandingAtReschedule', 'RescheduleCount', 'GracePeriodMonths', 'Remarks'] as const;
export const RESCHEDULED_ALL_COLUMNS: string[] = [...RESCHEDULED_REQUIRED_COLUMNS, ...RESCHEDULED_OPTIONAL_COLUMNS];

export const MAX_RESCHEDULED_ROWS = 500;
export const MAX_RESCHEDULED_FILE_KB = 2048;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const money = (n: number) => Math.round(n * 100) / 100;
const num = (s: string): number => (s.trim() === '' ? NaN : Number(s.replace(/[,৳\s]/g, '')));

function validDate(s: string): boolean {
  if (!ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) !== 'Invalid' && d.getFullYear() === Number(s.slice(0, 4)) && d.getMonth() + 1 === Number(s.slice(5, 7)) && d.getDate() === Number(s.slice(8, 10));
}

export interface RescheduledTerms {
  rescheduleDate: string;
  rescheduleCount: number;
  downPaymentAmount: number;
  outstandingAtReschedule: number;
  newTenureMonths: number;
  newInterestRate: number;
  newEmi: number;
  gracePeriodMonths: number;
  remarks?: string;
}

export interface CbsScheduleResult {
  scheduleRef: string;
  fetchedAt: string;
  financedAmount: number;
  installmentAmount: number;
  maturityDate: string;
  firstDueDate: string;
  rows: RescheduledScheduleRow[];
}

export type RescheduledRowAction = 'apply' | 'error';

export interface RescheduledRowResult {
  row: number;
  raw: Record<string, string>;
  accountNo: string;
  cif: string;
  action: RescheduledRowAction;
  message: string;
  loanId?: string;
  terms?: RescheduledTerms;
  schedule?: CbsScheduleResult;
}

export interface RescheduledValidation {
  fileName: string;
  fileSizeKb: number;
  headers: string[];
  missingColumns: string[];
  unknownColumns: string[];
  fileErrors: string[];
  rows: RescheduledRowResult[];
  totalRows: number;
  validRows: number;
  failedRows: number;
}

function snapshot(loan: Loan): RescheduledLoanPrevious {
  return {
    status: loan.status,
    tenureMonths: loan.tenureMonths,
    interestRate: loan.interestRate,
    emi: loan.emi,
    maturityDate: loan.maturityDate,
    recoveryStatus: loan.recoveryStatus,
    installmentFrequency: loan.installmentFrequency,
    oldestUnpaidDueDate: loan.oldestUnpaidDueDate,
    installmentCredit: loan.installmentCredit,
  };
}

function customerOf(loan: Loan): Customer | undefined {
  return getItem('customers', loan.customerId);
}

function scopedLoans(): Loan[] {
  const scope = resolveDataScope();
  const loans = getAll('loans');
  if (!scope.locked || !scope.loanIds) return loans;
  return loans.filter((l) => scope.loanIds!.has(l.id));
}

/**
 * Simulated CBS schedule service.
 * Returns the repayment schedule CBS holds for the rescheduled terms of an account.
 */
export function fetchCbsRescheduledSchedule(loan: Loan, terms: RescheduledTerms, asOf: string = todayISO()): CbsScheduleResult {
  const outstanding = terms.outstandingAtReschedule > 0 ? terms.outstandingAtReschedule : loan.outstanding;
  const financed = money(Math.max(0, outstanding - terms.downPaymentAmount));
  const tenure = terms.newTenureMonths;
  const rate = terms.newInterestRate;
  const emi = terms.newEmi > 0 ? money(terms.newEmi) : calculateInstallment(financed, rate, tenure, 'Monthly');
  const firstDueDate = addMonths(terms.rescheduleDate, Math.max(0, terms.gracePeriodMonths) + 1);
  const monthlyRate = rate / 100 / 12;
  const rows: RescheduledScheduleRow[] = [];
  let balance = financed;

  for (let i = 1; i <= tenure; i++) {
    const dueDate = addMonths(firstDueDate, i - 1);
    const interest = money(balance * monthlyRate);
    let principal = money(emi - interest);
    if (principal < 0) principal = 0;
    if (i === tenure || principal > balance) principal = money(balance);
    const installmentAmount = money(principal + interest);
    balance = money(Math.max(0, balance - principal));
    let status: RescheduledScheduleRow['status'] = 'Scheduled';
    if (dueDate < asOf) status = 'Overdue';
    else if (dueDate === asOf) status = 'Due';
    rows.push({ installmentNo: i, dueDate, principal, interest, installmentAmount, balanceAfter: balance, status });
    if (balance <= 0 && i < tenure) {
      // Remaining periods stay on the schedule with a zero balance so the CBS tenure is preserved.
      for (let j = i + 1; j <= tenure; j++) {
        const later = addMonths(firstDueDate, j - 1);
        rows.push({
          installmentNo: j,
          dueDate: later,
          principal: 0,
          interest: 0,
          installmentAmount: 0,
          balanceAfter: 0,
          status: later < asOf ? 'Paid' : later === asOf ? 'Due' : 'Scheduled',
        });
      }
      break;
    }
  }

  // Past installments on a current account are treated as already collected by CBS.
  if (loan.dpd <= 0) {
    rows.forEach((r) => {
      if (r.status === 'Overdue') r.status = 'Paid';
    });
  }

  const fetchedAt = new Date().toISOString();
  return {
    scheduleRef: `CBS-SCH-${loan.accountNo}-${fetchedAt.replace(/\D/g, '').slice(0, 14)}`,
    fetchedAt,
    financedAmount: financed,
    installmentAmount: emi,
    maturityDate: addMonths(terms.rescheduleDate, tenure + Math.max(0, terms.gracePeriodMonths)),
    firstDueDate,
    rows,
  };
}

function termsFromLoan(loan: Loan, stored?: RescheduledLoanInput): RescheduledTerms {
  if (stored) {
    return {
      rescheduleDate: stored.rescheduleDate,
      rescheduleCount: stored.rescheduleCount,
      downPaymentAmount: stored.downPaymentAmount,
      outstandingAtReschedule: stored.outstandingAtReschedule,
      newTenureMonths: stored.newTenureMonths,
      newInterestRate: stored.newInterestRate,
      newEmi: stored.newEmi,
      gracePeriodMonths: stored.gracePeriodMonths,
      remarks: stored.remarks,
    };
  }
  return {
    rescheduleDate: todayISO(),
    rescheduleCount: loan.status === 'Rescheduled' ? 1 : 0,
    downPaymentAmount: 0,
    outstandingAtReschedule: loan.outstanding,
    newTenureMonths: Math.max(1, loan.tenureMonths || 12),
    newInterestRate: loan.interestRate,
    newEmi: loan.emi,
    gracePeriodMonths: 0,
  };
}

export function latestAppliedInput(loanId: string): RescheduledLoanInput | undefined {
  return getAll('rescheduled_loan_inputs')
    .filter((r) => r.loanId === loanId && r.kind === 'Applied data' && r.applied && !r.reversed)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))[0];
}

/** Retrieve the CBS schedule for one account and keep the retrieved schedule in the system. */
export function getScheduleFromCbs(loanId: string): RescheduledLoanInput {
  assertAnyModulePermission('restructuring', ['view', 'create', 'edit'], 'get schedule information from CBS');
  const loan = getItem('loans', loanId);
  if (!loan) throw new Error('Loan account was not found.');
  if (!isLoanInScope(loan.id)) throw new Error('This account is outside your portfolio.');
  const customer = customerOf(loan);
  const stored = latestAppliedInput(loan.id);
  const terms = termsFromLoan(loan, stored);
  const schedule = fetchCbsRescheduledSchedule(loan, terms);
  const actor = getActor();
  const record = createRecord('rescheduled_loan_inputs', {
    loanId: loan.id,
    accountNo: loan.accountNo,
    cif: customer?.cif ?? '',
    rescheduleDate: terms.rescheduleDate,
    rescheduleCount: terms.rescheduleCount,
    downPaymentAmount: terms.downPaymentAmount,
    outstandingAtReschedule: terms.outstandingAtReschedule,
    financedAmount: schedule.financedAmount,
    newTenureMonths: terms.newTenureMonths,
    newInterestRate: terms.newInterestRate,
    newEmi: schedule.installmentAmount,
    gracePeriodMonths: terms.gracePeriodMonths,
    newMaturityDate: schedule.maturityDate,
    remarks: stored ? `Schedule retrieved from CBS for uploaded reschedule ${stored.id}` : 'Schedule retrieved from CBS using the current loan terms',
    source: 'CBS schedule',
    kind: 'CBS schedule',
    scheduleSource: 'CBS',
    scheduleRef: schedule.scheduleRef,
    scheduleFetchedAt: schedule.fetchedAt,
    schedule: schedule.rows,
    applied: false,
    reversed: false,
    uploadedByName: actor.name,
  }, {
    action: 'CBS_SCHEDULE',
    description: `Schedule information retrieved from CBS for ${loan.accountNo}: ${schedule.rows.length} installment(s), reference ${schedule.scheduleRef}`,
  });
  createAuditLog({
    module: 'Rescheduling & Restructuring',
    action: 'CBS_SCHEDULE',
    entityType: 'Rescheduled Loan Input',
    entityId: record.id,
    fieldChanged: 'schedule',
    oldValue: '',
    newValue: `${schedule.rows.length} installment(s)`,
    description: `CBS schedule ${schedule.scheduleRef} stored for ${loan.accountNo}`,
    after: { scheduleRef: schedule.scheduleRef, installments: schedule.rows.length, firstDueDate: schedule.firstDueDate },
  });
  return record;
}

function validateTerms(loan: Loan, raw: {
  rescheduleDate: string;
  tenure: number;
  rate: number;
  emi: number | null;
  downPayment: number;
  outstanding: number;
  count: number;
  grace: number;
  remarks?: string;
}): { terms?: RescheduledTerms; error?: string } {
  if (!isLiveStatus(loan.status)) return { error: `Account ${loan.accountNo} is ${loan.status} and cannot receive rescheduled-loan data.` };
  if (!isLoanInScope(loan.id)) return { error: `Account ${loan.accountNo} is outside your portfolio.` };
  if (!validDate(raw.rescheduleDate)) return { error: `RescheduleDate "${raw.rescheduleDate}" must be a valid YYYY-MM-DD date.` };
  const today = todayISO();
  if (raw.rescheduleDate > addMonths(today, 12)) return { error: 'RescheduleDate cannot be more than 12 months ahead.' };
  if (raw.rescheduleDate < addMonths(today, -240)) return { error: 'RescheduleDate is earlier than the accepted history window.' };
  if (!Number.isFinite(raw.tenure) || raw.tenure < 1 || raw.tenure > 360 || Math.round(raw.tenure) !== raw.tenure) return { error: 'NewTenureMonths must be a whole number from 1 to 360.' };
  if (!Number.isFinite(raw.rate) || raw.rate < 0 || raw.rate > 40) return { error: 'NewInterestRate must be between 0 and 40.' };
  if (raw.emi !== null && (!Number.isFinite(raw.emi) || raw.emi <= 0)) return { error: 'NewInstallment must be greater than zero when supplied.' };
  if (!Number.isFinite(raw.downPayment) || raw.downPayment < 0) return { error: 'DownPaymentAmount cannot be negative.' };
  if (!Number.isFinite(raw.outstanding) || raw.outstanding <= 0) return { error: 'OutstandingAtReschedule must be greater than zero.' };
  if (raw.downPayment > raw.outstanding) return { error: 'DownPaymentAmount cannot exceed the outstanding at reschedule.' };
  if (!Number.isFinite(raw.count) || raw.count < 0 || raw.count > 20 || Math.round(raw.count) !== raw.count) return { error: 'RescheduleCount must be a whole number from 0 to 20.' };
  if (!Number.isFinite(raw.grace) || raw.grace < 0 || raw.grace > 36 || Math.round(raw.grace) !== raw.grace) return { error: 'GracePeriodMonths must be a whole number from 0 to 36.' };
  return {
    terms: {
      rescheduleDate: raw.rescheduleDate,
      rescheduleCount: raw.count,
      downPaymentAmount: money(raw.downPayment),
      outstandingAtReschedule: money(raw.outstanding),
      newTenureMonths: raw.tenure,
      newInterestRate: money(raw.rate),
      newEmi: raw.emi === null ? 0 : money(raw.emi),
      gracePeriodMonths: raw.grace,
      remarks: raw.remarks?.trim() || undefined,
    },
  };
}

function resolveAccount(accountNo: string, cif: string): { loan?: Loan; error?: string } {
  if (!accountNo.trim()) return { error: 'AccountNo is empty.' };
  if (!cif.trim()) return { error: 'CIF is empty.' };
  const loan = getAll('loans').find((l) => l.accountNo.toUpperCase() === accountNo.trim().toUpperCase());
  if (!loan) return { error: `AccountNo "${accountNo}" does not exist.` };
  const customer = customerOf(loan);
  if (!customer) return { error: `Account ${loan.accountNo} has no borrower record.` };
  if (customer.cif.toUpperCase() !== cif.trim().toUpperCase()) return { error: `CIF "${cif}" does not match account ${loan.accountNo}.` };
  return { loan };
}

export function previewCbsSchedule(loanId: string, termsInput: Partial<RescheduledTerms> & { rescheduleDate: string; newTenureMonths: number; newInterestRate: number }): CbsScheduleResult {
  const loan = getItem('loans', loanId);
  if (!loan) throw new Error('Loan account was not found.');
  const checked = validateTerms(loan, {
    rescheduleDate: termsInput.rescheduleDate,
    tenure: Number(termsInput.newTenureMonths),
    rate: Number(termsInput.newInterestRate),
    emi: termsInput.newEmi && termsInput.newEmi > 0 ? Number(termsInput.newEmi) : null,
    downPayment: Number(termsInput.downPaymentAmount ?? 0),
    outstanding: Number(termsInput.outstandingAtReschedule ?? loan.outstanding),
    count: Number(termsInput.rescheduleCount ?? 1),
    grace: Number(termsInput.gracePeriodMonths ?? 0),
    remarks: termsInput.remarks,
  });
  if (checked.error || !checked.terms) throw new Error(checked.error ?? 'The rescheduled-loan terms are not valid.');
  return fetchCbsRescheduledSchedule(loan, checked.terms);
}

function applyOne(
  loan: Loan,
  terms: RescheduledTerms,
  schedule: CbsScheduleResult,
  source: RescheduledLoanInput['source'],
  fileName?: string,
): RescheduledLoanInput {
  const customer = customerOf(loan);
  const previous = snapshot(loan);
  const unpaid = schedule.rows.find((r) => r.status === 'Overdue' || r.status === 'Due' || r.status === 'Scheduled');
  updateLoanAndRefreshRelatedData(loan.id, {
    status: 'Rescheduled',
    tenureMonths: terms.newTenureMonths,
    interestRate: terms.newInterestRate,
    emi: schedule.installmentAmount,
    maturityDate: schedule.maturityDate,
    installmentFrequency: 'Monthly',
    oldestUnpaidDueDate: unpaid?.dueDate,
    installmentCredit: 0,
  }, {
    action: 'RESCHEDULED_INPUT',
    description: `Rescheduled loan data applied to ${loan.accountNo}: tenure ${terms.newTenureMonths} months, rate ${terms.newInterestRate}%, installment ${schedule.installmentAmount}. Schedule ${schedule.scheduleRef} retrieved from CBS.`,
  });
  const actor = getActor();
  return createRecord('rescheduled_loan_inputs', {
    loanId: loan.id,
    accountNo: loan.accountNo,
    cif: customer?.cif ?? '',
    rescheduleDate: terms.rescheduleDate,
    rescheduleCount: terms.rescheduleCount,
    downPaymentAmount: terms.downPaymentAmount,
    outstandingAtReschedule: terms.outstandingAtReschedule,
    financedAmount: schedule.financedAmount,
    newTenureMonths: terms.newTenureMonths,
    newInterestRate: terms.newInterestRate,
    newEmi: schedule.installmentAmount,
    gracePeriodMonths: terms.gracePeriodMonths,
    newMaturityDate: schedule.maturityDate,
    remarks: terms.remarks,
    source,
    fileName,
    kind: 'Applied data',
    scheduleSource: 'CBS',
    scheduleRef: schedule.scheduleRef,
    scheduleFetchedAt: schedule.fetchedAt,
    schedule: schedule.rows,
    applied: true,
    reversed: false,
    previousLoan: previous,
    uploadedByName: actor.name,
  }, {
    action: 'RESCHEDULED_UPLOAD',
    description: `Manual rescheduled-loan data stored for ${loan.accountNo} from ${source}. CBS schedule ${schedule.scheduleRef} has ${schedule.rows.length} installment(s).`,
  });
}

export function saveManualRescheduledLoan(loanId: string, input: Partial<RescheduledTerms> & { rescheduleDate: string; newTenureMonths: number; newInterestRate: number }): RescheduledLoanInput {
  assertAnyModulePermission('restructuring', ['create', 'edit'], 'manual input of rescheduled loans');
  const loan = getItem('loans', loanId);
  if (!loan) throw new Error('Loan account was not found.');
  const checked = validateTerms(loan, {
    rescheduleDate: input.rescheduleDate,
    tenure: Number(input.newTenureMonths),
    rate: Number(input.newInterestRate),
    emi: input.newEmi && Number(input.newEmi) > 0 ? Number(input.newEmi) : null,
    downPayment: Number(input.downPaymentAmount ?? 0),
    outstanding: Number(input.outstandingAtReschedule ?? loan.outstanding),
    count: Number(input.rescheduleCount ?? 1),
    grace: Number(input.gracePeriodMonths ?? 0),
    remarks: input.remarks,
  });
  if (checked.error || !checked.terms) throw new Error(checked.error ?? 'The rescheduled-loan terms are not valid.');
  const schedule = fetchCbsRescheduledSchedule(loan, checked.terms);
  const record = applyOne(loan, checked.terms, schedule, 'Manual entry');
  pushNotification({
    title: 'Rescheduled loan entered',
    message: `${loan.accountNo} was updated from manual input. CBS schedule ${schedule.scheduleRef} has ${schedule.rows.length} installment(s).`,
    type: 'Success',
    route: '/restructuring?tab=manual-input',
    source: 'Rescheduling',
  });
  return record;
}

export function validateRescheduledFile(text: string, fileName: string, fileSizeBytes = text.length): RescheduledValidation {
  const out: RescheduledValidation = {
    fileName,
    fileSizeKb: Math.max(1, Math.round(fileSizeBytes / 1024)),
    headers: [],
    missingColumns: [],
    unknownColumns: [],
    fileErrors: [],
    rows: [],
    totalRows: 0,
    validRows: 0,
    failedRows: 0,
  };
  if (!/\.csv$/i.test(fileName)) out.fileErrors.push('Only .csv files are accepted for rescheduled-loan upload.');
  if (fileSizeBytes > MAX_RESCHEDULED_FILE_KB * 1024) out.fileErrors.push(`File is larger than ${MAX_RESCHEDULED_FILE_KB / 1024} MB.`);
  const table = parseCsv(text);
  if (!table.length) {
    out.fileErrors.push('The file is empty.');
    return out;
  }
  out.headers = table[0];
  const lower = new Map(out.headers.map((h, i) => [h.toLowerCase(), i]));
  const canon = new Map(RESCHEDULED_ALL_COLUMNS.map((c) => [c.toLowerCase(), c]));
  out.missingColumns = RESCHEDULED_REQUIRED_COLUMNS.filter((c) => !lower.has(c.toLowerCase()));
  out.unknownColumns = out.headers.filter((h) => h && !canon.has(h.toLowerCase()));
  if (out.missingColumns.length) out.fileErrors.push(`Missing required column(s): ${out.missingColumns.join(', ')}`);
  const dataRows = table.slice(1);
  out.totalRows = dataRows.length;
  if (!dataRows.length && !out.missingColumns.length) out.fileErrors.push('The file has a header but no data rows.');
  if (dataRows.length > MAX_RESCHEDULED_ROWS) out.fileErrors.push(`Too many rows (${dataRows.length}); up to ${MAX_RESCHEDULED_ROWS} rows are accepted per file.`);
  if (out.fileErrors.length) {
    out.failedRows = dataRows.length;
    return out;
  }

  const seen = new Map<string, number>();
  dataRows.forEach((cells, idx) => {
    const rowNo = idx + 1;
    const raw: Record<string, string> = {};
    RESCHEDULED_ALL_COLUMNS.forEach((col) => {
      const at = lower.get(col.toLowerCase());
      raw[col] = at === undefined ? '' : cells[at] ?? '';
    });
    const result: RescheduledRowResult = { row: rowNo, raw, accountNo: raw.AccountNo, cif: raw.CIF, action: 'error', message: '' };
    const fail = (message: string) => {
      result.action = 'error';
      result.message = message;
      out.rows.push(result);
      out.failedRows += 1;
    };
    if (cells.length > out.headers.length) return fail(`Row has ${cells.length} values but the header defines ${out.headers.length} columns.`);
    const accountKey = raw.AccountNo.trim().toUpperCase();
    if (accountKey && seen.has(accountKey)) return fail(`Duplicate AccountNo – already present on row ${seen.get(accountKey)}.`);
    if (accountKey) seen.set(accountKey, rowNo);
    const found = resolveAccount(raw.AccountNo, raw.CIF);
    if (found.error || !found.loan) return fail(found.error ?? 'Account could not be matched.');
    const loan = found.loan;
    const outstandingRaw = raw.OutstandingAtReschedule.trim();
    const checked = validateTerms(loan, {
      rescheduleDate: raw.RescheduleDate.trim(),
      tenure: num(raw.NewTenureMonths),
      rate: num(raw.NewInterestRate),
      emi: raw.NewInstallment.trim() === '' ? null : num(raw.NewInstallment),
      downPayment: raw.DownPaymentAmount.trim() === '' ? 0 : num(raw.DownPaymentAmount),
      outstanding: outstandingRaw === '' ? loan.outstanding : num(outstandingRaw),
      count: raw.RescheduleCount.trim() === '' ? 1 : num(raw.RescheduleCount),
      grace: raw.GracePeriodMonths.trim() === '' ? 0 : num(raw.GracePeriodMonths),
      remarks: raw.Remarks,
    });
    if (checked.error || !checked.terms) return fail(checked.error ?? 'The row is not valid.');
    const schedule = fetchCbsRescheduledSchedule(loan, checked.terms);
    result.action = 'apply';
    result.loanId = loan.id;
    result.terms = checked.terms;
    result.schedule = schedule;
    result.message = `CBS schedule ${schedule.scheduleRef}: ${schedule.rows.length} installment(s), first due ${schedule.firstDueDate}, installment ${schedule.installmentAmount}.`;
    out.rows.push(result);
    out.validRows += 1;
  });
  return out;
}

export function applyRescheduledUpload(validation: RescheduledValidation, source: RescheduledLoanImport['source']): RescheduledLoanImport {
  assertAnyModulePermission('restructuring', ['create', 'edit'], 'manual upload of rescheduled loans');
  const actor = getActor();
  const errors = validation.rows.filter((r) => r.action === 'error').map((r) => ({ row: r.row, accountNo: r.accountNo, message: r.message }));
  const inputIds: string[] = [];
  let applied = 0;
  if (!validation.fileErrors.length) {
    for (const row of validation.rows) {
      if (row.action !== 'apply' || !row.loanId || !row.terms) continue;
      const loan = getItem('loans', row.loanId);
      if (!loan) {
        errors.push({ row: row.row, accountNo: row.accountNo, message: 'Account disappeared before the upload was applied.' });
        continue;
      }
      const schedule = fetchCbsRescheduledSchedule(loan, row.terms);
      const record = applyOne(loan, row.terms, schedule, source, validation.fileName);
      inputIds.push(record.id);
      applied += 1;
    }
  }
  const failedRows = validation.fileErrors.length ? validation.totalRows : errors.length;
  const status: RescheduledLoanImport['status'] = applied === 0 ? 'Failed' : failedRows > 0 ? 'Completed with errors' : 'Completed';
  const remarks = validation.fileErrors.length
    ? validation.fileErrors.join(' ')
    : `${applied} rescheduled loan(s) stored. CBS schedule information retrieved for each applied account. ${failedRows} row(s) failed.`;
  const record = createRecord('rescheduled_loan_imports', {
    fileName: validation.fileName,
    fileSizeKb: validation.fileSizeKb,
    uploadedAt: new Date().toISOString(),
    uploadedByName: actor.name,
    source,
    totalRows: validation.totalRows,
    validRows: validation.validRows,
    failedRows,
    appliedRows: applied,
    status,
    errors,
    remarks,
    inputIds,
  }, {
    action: 'RESCHEDULED_UPLOAD',
    description: `Rescheduled-loan file ${validation.fileName}: ${validation.totalRows} row(s), ${applied} applied, ${failedRows} failed. ${remarks}`,
  });
  inputIds.forEach((id) => updateRecord('rescheduled_loan_inputs', id, { importId: record.id }, { silent: true }));
  pushNotification({
    title: status === 'Failed' ? 'Rescheduled-loan upload failed' : 'Rescheduled-loan upload completed',
    message: remarks,
    type: status === 'Failed' ? 'Warning' : 'Success',
    route: '/restructuring?tab=manual-input',
    source: 'Rescheduling',
  });
  return record;
}

/** Restore the loan terms that were in place before this manual input was applied. */
export function reverseRescheduledInput(id: string): RescheduledLoanInput {
  assertAnyModulePermission('restructuring', ['create', 'edit'], 'reverse manual rescheduled-loan input');
  const record = getItem('rescheduled_loan_inputs', id);
  if (!record) throw new Error('The rescheduled-loan record was not found.');
  if (record.kind !== 'Applied data' || !record.applied || record.reversed) throw new Error('Only an applied rescheduled-loan input that has not been reversed can be restored.');
  if (!isLoanInScope(record.loanId)) throw new Error('This account is outside your portfolio.');
  const latest = latestAppliedInput(record.loanId);
  if (!latest || latest.id !== record.id) throw new Error('A later rescheduled-loan input is in place. Reverse the latest input first.');
  const prev = record.previousLoan;
  if (!prev) throw new Error('The previous loan terms were not stored for this input.');
  updateLoanAndRefreshRelatedData(record.loanId, {
    status: prev.status,
    tenureMonths: prev.tenureMonths,
    interestRate: prev.interestRate,
    emi: prev.emi,
    maturityDate: prev.maturityDate,
    installmentFrequency: prev.installmentFrequency,
    oldestUnpaidDueDate: prev.oldestUnpaidDueDate,
    installmentCredit: prev.installmentCredit,
  }, {
    action: 'RESCHEDULED_INPUT_REVERSED',
    description: `Manual rescheduled-loan input ${record.id} reversed for ${record.accountNo}. Previous status ${prev.status}, tenure ${prev.tenureMonths} months, rate ${prev.interestRate}%.`,
  });
  const updated = updateRecord('rescheduled_loan_inputs', record.id, {
    reversed: true,
    applied: false,
    reversedAt: new Date().toISOString(),
  }, {
    action: 'RESCHEDULED_INPUT_REVERSED',
    description: `Manual rescheduled-loan input ${record.id} on ${record.accountNo} was reversed and the previous loan terms were restored.`,
  });
  return updated ?? record;
}

export function buildRescheduledSampleCsv(): string {
  const customers = new Map(getAll('customers').map((c) => [c.id, c]));
  const loans = scopedLoans()
    .filter((l) => isLiveStatus(l.status) && l.outstanding > 0 && customers.get(l.customerId)?.cif)
    .sort((a, b) => a.accountNo.localeCompare(b.accountNo));
  const picks = loans.slice(0, 3);
  const rows: (string | number | undefined)[][] = [[...RESCHEDULED_ALL_COLUMNS]];
  const today = todayISO();
  picks.forEach((loan, i) => {
    const cif = customers.get(loan.customerId)?.cif ?? '';
    const dates = [today, addMonths(today, -1), addMonths(today, -2)];
    const tenures = [36, 48, 24];
    const rates = [9, 10.5, 8.75];
    rows.push([
      loan.accountNo,
      cif,
      dates[i] ?? today,
      tenures[i] ?? 36,
      rates[i] ?? 9,
      i === 2 ? Math.max(1, Math.round(loan.emi || loan.outstanding / 24)) : '',
      i === 1 ? Math.round(loan.outstanding * 0.05) : 0,
      Math.round(loan.outstanding),
      i + 1,
      i === 0 ? 3 : i === 2 ? 1 : 0,
      ['Manual reschedule upload sample', 'Second reschedule sample', 'Installment supplied by branch'][i] ?? 'Sample',
    ]);
  });
  if (picks[0]) {
    rows.push(['UNKNOWN-0001', customers.get(picks[0].customerId)?.cif ?? 'CIF-000000', today, 12, 9, '', 0, '', 1, 0, 'Unknown account']);
    const mismatch = loans.find((l) => !picks.some((p) => p.id === l.id)) ?? picks[0];
    rows.push([mismatch.accountNo, 'CIF-DOES-NOT-MATCH', today, 12, 9, '', 0, '', 1, 0, 'CIF mismatch']);
  }
  return toCsv(rows);
}

export function scheduleCsv(record: RescheduledLoanInput): string {
  return toCsv([
    ['InstallmentNo', 'DueDate', 'Principal', 'Interest', 'InstallmentAmount', 'BalanceAfter', 'Status', 'ScheduleRef'],
    ...record.schedule.map((r) => [r.installmentNo, r.dueDate, r.principal, r.interest, r.installmentAmount, r.balanceAfter, r.status, record.scheduleRef]),
  ]);
}
