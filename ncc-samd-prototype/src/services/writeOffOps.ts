/**
 * Module 9 — Write-Off Management operations (VALIDATED + AUDITED) & Bulk CSV Upload.
 */
import type {
  Customer,
  Loan,
  LoanClassification,
  Recovery,
  WriteOff,
  WriteOffExpense,
  WriteOffExpenseCategory,
  WriteOffFollowUp,
  WriteOffFollowUpMethod,
  WriteOffFollowUpStatus,
  WriteOffImport,
  WriteOffImportType,
} from '../types';
import { formatBDT, parseFlexibleDate, todayISO } from '../utils/format';
import { parseCsv, toCsv } from './cbsImport';
import { assertAnyModulePermission, assertModulePermission } from './auth';
import { calculateOutstanding, calculateTotalClaim, calculateWriteOffRecovery } from './business';
import { getParamNumber, getParamValue, getProvisionRate } from './derived';
import { applyRecoveryEffect, updateLoanAndRefreshRelatedData } from './loanService';
import { createAuditLog, createRecord, pushNotification, removeRecord, updateRecord } from './repository';
import { getActor } from './session';
import { getAll, getItem } from './storage';

export type { WriteOffImportType };

const PAYMENT_MODES: Recovery['mode'][] = ['Cash', 'Cheque', 'Bank Transfer', 'Auto-debit', 'Mobile Banking'];

export interface WriteOffPaymentInput {
  writeOffId: string;
  date: string;
  mode: Recovery['mode'];
  amount: number;
  reference?: string;
  remarks?: string;
}

export function recordWriteOffPayment(input: WriteOffPaymentInput): Recovery {
  const wo = getItem('write_offs', input.writeOffId);
  if (!wo) throw new Error('Write-off record not found.');
  if (wo.status !== 'Written Off') throw new Error('Post-write-off payments can only be recorded on executed Written Off accounts.');
  const loan = getItem('loans', wo.loanId);
  if (!loan) throw new Error('Linked loan account not found.');

  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Amount recovered must be greater than zero.');
  const today = todayISO();
  if (!input.date) throw new Error('Payment date is required.');
  if (input.date > today) throw new Error('Payment date cannot be in the future.');
  const woDate = wo.approvalDate ?? wo.proposedDate;
  if (input.date < woDate) throw new Error(`Payment date cannot precede the write-off date (${woDate}).`);

  const stats = calculateWriteOffRecovery(wo, getAll('recoveries'));
  const maxAllowed = Math.max(stats.remaining, loan.outstanding);
  if (maxAllowed > 0 && amount > maxAllowed) {
    throw new Error(`Amount (${formatBDT(amount)}) exceeds remaining recoverable balance (${formatBDT(maxAllowed)}).`);
  }

  const ref = (input.reference ?? '').trim() || `PWO-${wo.id}-${Date.now().toString().slice(-4)}`;
  const rec = createRecord(
    'recoveries',
    {
      loanId: loan.id,
      rmId: loan.rmId,
      amount,
      date: input.date,
      mode: input.mode,
      reference: ref,
      remarks: (input.remarks ?? '').trim() || `Post-write-off recovery for ${wo.id}`,
      source: 'Post Write-off',
    },
    {
      action: 'WRITE_OFF_PAYMENT',
      description: `Post-write-off payment of ${formatBDT(amount)} recorded on ${loan.accountNo} (${wo.id}) via ${input.mode}`,
    },
  );
  applyRecoveryEffect(rec, 1);
  pushNotification({
    title: 'Post-write-off recovery recorded',
    message: `${formatBDT(amount)} collected on written-off A/C ${loan.accountNo} (${wo.id}).`,
    type: 'Success',
    route: `/write-off/customers/${wo.id}`,
    source: 'Write-Off',
  });
  return rec;
}

export function reverseWriteOffPayment(recoveryId: string): void {
  const rec = getItem('recoveries', recoveryId);
  if (!rec) throw new Error('Recovery entry not found.');
  applyRecoveryEffect(rec, -1);
  removeRecord('recoveries', rec.id, {
    action: 'REVERSE_WO_PAYMENT',
    description: `Reversed post-write-off recovery ${rec.id} (${formatBDT(rec.amount)})`,
  });
}

export interface WriteOffExpenseInput {
  writeOffId: string;
  category: WriteOffExpenseCategory;
  date: string;
  amount: number;
  payee?: string;
  voucherNo?: string;
  remarks?: string;
}

export function addWriteOffExpense(input: WriteOffExpenseInput): WriteOffExpense {
  const wo = getItem('write_offs', input.writeOffId);
  if (!wo) throw new Error('Select a valid write-off account.');
  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Expense amount must be greater than zero.');
  if (!input.date || input.date > todayISO()) throw new Error('Expense date must be valid and not in the future.');
  return createRecord(
    'write_off_expenses',
    {
      writeOffId: wo.id,
      loanId: wo.loanId,
      category: input.category,
      date: input.date,
      amount,
      payee: (input.payee ?? '').trim() || undefined,
      voucherNo: (input.voucherNo ?? '').trim() || `EXP-${Date.now().toString().slice(-5)}`,
      remarks: (input.remarks ?? '').trim(),
      recordedByName: getActor().name,
    },
    {
      action: 'CREATE_WO_EXPENSE',
      description: `${input.category} expense of ${formatBDT(amount)} recorded on write-off ${wo.id}`,
    },
  );
}

export function deleteWriteOffExpense(expenseId: string): void {
  const e = getItem('write_off_expenses', expenseId);
  if (!e) throw new Error('Expense record not found.');
  removeRecord('write_off_expenses', expenseId, {
    action: 'DELETE_WO_EXPENSE',
    description: `Removed ${e.category} expense ${e.id} (${formatBDT(e.amount)})`,
  });
}

export interface WriteOffFollowUpInput {
  writeOffId: string;
  followUpDate: string;
  method: WriteOffFollowUpMethod;
  contactPerson: string;
  outcome: string;
  nextFollowUpDate?: string;
  status: WriteOffFollowUpStatus;
  remarks?: string;
}

export function addWriteOffFollowUp(input: WriteOffFollowUpInput): WriteOffFollowUp {
  const wo = getItem('write_offs', input.writeOffId);
  if (!wo) throw new Error('Select a valid write-off account.');
  const loan = getItem('loans', wo.loanId);
  if (!input.followUpDate) throw new Error('Follow-up date is required.');
  if (!input.contactPerson.trim()) throw new Error('Contact person is required.');
  if (input.nextFollowUpDate && input.nextFollowUpDate < input.followUpDate) {
    throw new Error('Next follow-up date must be on or after the follow-up date.');
  }
  return createRecord(
    'write_off_followups',
    {
      writeOffId: wo.id,
      loanId: wo.loanId,
      followUpDate: input.followUpDate,
      method: input.method,
      contactPerson: input.contactPerson.trim(),
      outcome: input.outcome.trim() || 'Follow-up recorded',
      nextFollowUpDate: input.nextFollowUpDate || undefined,
      status: input.status,
      rmId: loan?.rmId,
      officerName: getActor().name,
      remarks: (input.remarks ?? '').trim(),
    },
    {
      action: 'CREATE_WO_FOLLOWUP',
      description: `Write-off follow-up (${input.method} – ${input.status}) logged for ${wo.id}`,
    },
  );
}

export function updateWriteOffFollowUpStatus(id: string, status: WriteOffFollowUpStatus, outcome: string, nextFollowUpDate?: string): WriteOffFollowUp {
  const f = getItem('write_off_followups', id);
  if (!f) throw new Error('Follow-up record not found.');
  return updateRecord(
    'write_off_followups',
    id,
    { status, outcome: outcome.trim() || f.outcome, ...(nextFollowUpDate !== undefined ? { nextFollowUpDate: nextFollowUpDate || undefined } : {}) },
    { action: 'UPDATE_WO_FOLLOWUP', description: `Follow-up ${id} updated to ${status}` },
  )!;
}

/* ------------------------------------------------------------------ */
/* Write-Off Loan Bulk Upload (bank template + supporting CSV types)   */
/* ------------------------------------------------------------------ */

/** Official bank-issued layout for manual write-off loan register upload. */
export const BANK_WO_LOAN_TEMPLATE = {
  code: 'SAM-WO-LOAN-BULK-v1',
  name: 'Bank Write-Off Loan Upload Template',
  version: '1.0',
  fileName: 'Bank_WriteOff_Loan_Upload_Template_v1.csv',
  issuedBy: 'Special Asset Management Division',
} as const;

export const WO_LOAN_DATA_COLS = [
  'AccountNo',
  'CIF',
  'BorrowerName',
  'BranchCode',
  'Product',
  'WriteOffDate',
  'WriteOffAmount',
  'PrincipalOutstanding',
  'InterestSuspense',
  'ProvisionHeld',
  'Classification',
  'BoardRef',
  'Reason',
  'Phone',
  'Address',
] as const;

export const WO_PAYMENT_COLS = ['AccountNo', 'Date', 'TransactionMethod', 'AmountRecovered', 'Reference', 'Remarks'] as const;
export const WO_PROPOSAL_COLS = ['AccountNo', 'ProposedDate', 'ProposedAmount', 'InterestSuspense', 'ProvisionHeld', 'Reason', 'BoardRef'] as const;

export interface WoCsvRowValidation {
  row: number;
  accountNo: string;
  valid: boolean;
  message: string;
  raw: Record<string, string>;
  writeOffId?: string;
  loanId?: string;
  customerId?: string;
  /** Row will create customer/loan when AccountNo is not already in the system */
  willCreateLoan?: boolean;
  /** Already written off — counted valid but skipped on apply */
  alreadyWrittenOff?: boolean;
}

export interface WoCsvValidation {
  importType: WriteOffImportType;
  fileName: string;
  fileErrors: string[];
  rows: WoCsvRowValidation[];
  validRows: number;
  failedRows: number;
  templateCode?: string;
}

function requiredCols(type: WriteOffImportType): string[] {
  if (type === 'Write-Off Loan Data') return [...WO_LOAN_DATA_COLS];
  if (type === 'Write-Off Payments') return [...WO_PAYMENT_COLS];
  return [...WO_PROPOSAL_COLS];
}

export function buildWriteOffCsvTemplate(type: WriteOffImportType): string {
  if (type === 'Write-Off Loan Data') {
    return toCsv([
      [...WO_LOAN_DATA_COLS],
      [
        'WO-MAN-00001',
        'CIF-WO-90001',
        'Sample Trading Ltd',
        '',
        'Term Loan',
        todayISO(),
        1250000,
        1100000,
        85000,
        1250000,
        'Bad/Loss',
        'BRC-2026/WO-01',
        'Manual write-off per Board approved register',
        '01700000001',
        'Motijheel, Dhaka',
      ],
    ]);
  }
  if (type === 'Write-Off Payments') {
    return toCsv([
      [...WO_PAYMENT_COLS],
      ['NCC-LN-00001', todayISO(), 'Bank Transfer', 25000, 'PWO-001', 'Post write-off recovery settlement'],
    ]);
  }
  return toCsv([
    [...WO_PROPOSAL_COLS],
    ['NCC-LN-00002', todayISO(), 450000, 35000, 450000, 'Legal recovery exhausted', 'BRC-2026/88'],
  ]);
}

export function buildWriteOffSampleCsv(type: WriteOffImportType): string {
  const loans = getAll('loans');
  const customers = getAll('customers');
  const branches = getAll('branches');
  const wos = getAll('write_offs');
  const today = todayISO();

  if (type === 'Write-Off Loan Data') {
    const rows: (string | number)[][] = [[...WO_LOAN_DATA_COLS]];
    const live = loans.filter((l) => ['Active', 'In Litigation', 'Rescheduled'].includes(l.status) && l.dpd >= 180).slice(0, 2);
    live.forEach((l, idx) => {
      const c = customers.find((x) => x.id === l.customerId);
      const b = branches.find((x) => x.id === l.branchId);
      rows.push([
        l.accountNo,
        c?.cif ?? `CIF-${l.accountNo}`,
        c?.name ?? 'Borrower',
        b?.code ?? '',
        l.product,
        today,
        l.outstanding,
        l.principalOutstanding,
        l.interestSuspense,
        Math.round(l.outstanding * (getProvisionRate(l.classification) / 100)) || l.outstanding,
        l.classification === 'Standard' || l.classification === 'SMA' ? 'Bad/Loss' : l.classification,
        `BRC-BULK-WO/${idx + 1}`,
        'Bulk upload from bank write-off loan register',
        c?.phone ?? '',
        c?.address ?? '',
      ]);
    });
    // New account row (not in system) — demonstrates create-into-system path
    rows.push([
      'WO-NEW-BULK-01',
      'CIF-NEW-88001',
      'Manual Bulk Borrower Ltd',
      branches[0]?.code ?? '',
      'Term Loan',
      today,
      875000,
      800000,
      45000,
      875000,
      'Bad/Loss',
      'BRC-NEW-01',
      'Manual write-off loan data not previously in SAM',
      '01800000999',
      'Gulshan, Dhaka',
    ]);
    rows.push(['NCC-INVALID-999', '', '', '', '', today, 10000, 10000, 0, 10000, 'Bad/Loss', '', 'Missing CIF/name test', '', '']);
    return toCsv(rows);
  }

  if (type === 'Write-Off Payments') {
    const written = wos.filter((w) => w.status === 'Written Off');
    const rows: (string | number)[][] = [[...WO_PAYMENT_COLS]];
    written.slice(0, 3).forEach((w, idx) => {
      const loan = loans.find((l) => l.id === w.loanId);
      if (!loan) return;
      const stats = calculateWriteOffRecovery(w, getAll('recoveries'));
      const amt = Math.max(5000, Math.min(stats.remaining, Math.round((w.proposedAmount * 0.02) / 1000) * 1000 || 15000));
      rows.push([loan.accountNo, today, idx % 2 === 0 ? 'Bank Transfer' : 'Cash', amt, `BULK-PWO-${idx + 1}`, 'Simulated bulk write-off recovery']);
    });
    rows.push(['NCC-INVALID-999', today, 'Cash', 10000, 'BULK-ERR-1', 'Unknown account test row']);
    return toCsv(rows);
  }

  const minDpd = getParamNumber('WO_MIN_DPD', 360);
  const taken = new Set(wos.filter((w) => w.status !== 'Rejected').map((w) => w.loanId));
  const eligible = loans.filter((l) => ['Active', 'In Litigation', 'Rescheduled'].includes(l.status) && l.dpd >= minDpd && !taken.has(l.id));
  const rows: (string | number)[][] = [[...WO_PROPOSAL_COLS]];
  eligible.slice(0, 2).forEach((l, idx) => {
    rows.push([l.accountNo, today, l.outstanding, l.interestSuspense, l.outstanding, 'Long-standing Bad/Loss account (bulk upload)', `BRC-BULK-2026/${idx + 1}`]);
  });
  if (rows.length === 1) {
    const anyLive = loans.find((l) => l.status === 'Active' && l.dpd < minDpd);
    if (anyLive) rows.push([anyLive.accountNo, today, anyLive.outstanding, anyLive.interestSuspense, anyLive.outstanding, 'DPD below threshold test', 'BRC-TEST']);
  }
  rows.push(['NCC-INVALID-999', today, 50000, 0, 50000, 'Invalid account test', 'BRC-ERR']);
  return toCsv(rows);
}

const CLASSIFICATIONS: LoanClassification[] = ['Standard', 'SMA', 'Sub-Standard', 'Doubtful', 'Bad/Loss'];

function validateLoanDataRow(
  raw: Record<string, string>,
  row: number,
  loanByAcct: Map<string, Loan>,
  wos: WriteOff[],
  today: string,
): WoCsvRowValidation {
  const acct = (raw.AccountNo ?? '').toUpperCase();
  if (!acct) return { row, accountNo: '—', valid: false, message: 'AccountNo is required.', raw };

  const date = parseFlexibleDate(raw.WriteOffDate);
  if (!date || date > today) {
    return {
      row,
      accountNo: acct,
      valid: false,
      message: `Invalid WriteOffDate "${raw.WriteOffDate || 'blank'}" (use YYYY-MM-DD or DD/MM/YYYY, not future).`,
      raw,
    };
  }
  raw.WriteOffDate = date;
  const amt = Number(raw.WriteOffAmount);
  if (!Number.isFinite(amt) || amt <= 0) {
    return { row, accountNo: acct, valid: false, message: 'WriteOffAmount must be > 0.', raw };
  }
  if (!raw.Reason?.trim()) {
    return { row, accountNo: acct, valid: false, message: 'Reason is required.', raw };
  }
  if (!raw.BoardRef?.trim()) {
    return { row, accountNo: acct, valid: false, message: 'BoardRef is required (bank write-off authority reference).', raw };
  }
  const cls = (raw.Classification || 'Bad/Loss') as LoanClassification;
  if (!CLASSIFICATIONS.includes(cls)) {
    return { row, accountNo: acct, valid: false, message: `Invalid Classification "${raw.Classification}".`, raw };
  }

  const loan = loanByAcct.get(acct);
  if (loan) {
    const existing = wos.find((w) => w.loanId === loan.id && w.status === 'Written Off');
    if (existing || loan.status === 'Written Off') {
      return {
        row,
        accountNo: acct,
        valid: true,
        message: `Already Written Off — skip (${existing?.id ?? loan.id})`,
        raw,
        loanId: loan.id,
        writeOffId: existing?.id,
        alreadyWrittenOff: true,
      };
    }
    if (wos.some((w) => w.loanId === loan.id && w.status !== 'Rejected' && w.status !== 'Written Off')) {
      return { row, accountNo: acct, valid: false, message: 'Account already has an open write-off proposal — resolve it first.', raw, loanId: loan.id };
    }
    return {
      row,
      accountNo: acct,
      valid: true,
      message: `Load write-off loan data on existing account (${formatBDT(amt)}) → Written Off`,
      raw,
      loanId: loan.id,
      customerId: loan.customerId,
    };
  }

  if (!raw.CIF?.trim() || !raw.BorrowerName?.trim()) {
    return {
      row,
      accountNo: acct,
      valid: false,
      message: 'New write-off loan requires CIF and BorrowerName (account not in system).',
      raw,
      willCreateLoan: true,
    };
  }
  return {
    row,
    accountNo: acct,
    valid: true,
    message: `Create loan + write-off in system (${raw.BorrowerName}, ${formatBDT(amt)})`,
    raw,
    willCreateLoan: true,
  };
}

export function validateWriteOffCsv(text: string, fileName: string, importType: WriteOffImportType): WoCsvValidation {
  const fileErrors: string[] = [];
  if (!fileName.toLowerCase().endsWith('.csv')) fileErrors.push('Only .csv files are accepted (bank template format).');
  const grid = parseCsv(text);
  if (grid.length < 2) {
    return { importType, fileName, fileErrors: [...fileErrors, 'CSV must contain a header row and at least one data row.'], rows: [], validRows: 0, failedRows: 0 };
  }
  const headers = grid[0];
  const required = requiredCols(importType);
  const missing = required.filter((c) => !headers.includes(c));
  if (missing.length) {
    fileErrors.push(
      importType === 'Write-Off Loan Data'
        ? `File does not match bank template ${BANK_WO_LOAN_TEMPLATE.code}. Missing column(s): ${missing.join(', ')}`
        : `Missing required column(s): ${missing.join(', ')}`,
    );
  }

  const loans = getAll('loans');
  const loanByAcct = new Map(loans.map((l) => [l.accountNo.toUpperCase(), l]));
  const wos = getAll('write_offs');
  const recoveries = getAll('recoveries');
  const minDpd = getParamNumber('WO_MIN_DPD', 360);
  const today = todayISO();

  const rows: WoCsvRowValidation[] = [];
  for (let i = 1; i < grid.length; i++) {
    const cells = grid[i];
    const raw: Record<string, string> = {};
    headers.forEach((h, idx) => (raw[h] = (cells[idx] ?? '').trim()));
    const acct = raw.AccountNo ?? '';

    if (importType === 'Write-Off Loan Data') {
      rows.push(validateLoanDataRow(raw, i, loanByAcct, wos, today));
      continue;
    }

    const loan = loanByAcct.get(acct.toUpperCase());
    if (!acct || !loan) {
      rows.push({ row: i, accountNo: acct || '—', valid: false, message: `Loan account "${acct || 'blank'}" not found.`, raw });
      continue;
    }

    if (importType === 'Write-Off Payments') {
      const wo = wos.find((w) => w.loanId === loan.id && w.status === 'Written Off');
      if (!wo) {
        rows.push({ row: i, accountNo: acct, valid: false, message: `Account ${acct} does not have an executed Written Off record.`, raw });
        continue;
      }
      const date = parseFlexibleDate(raw.Date);
      if (!date || date > today) {
        rows.push({ row: i, accountNo: acct, valid: false, message: `Invalid or future Date "${raw.Date}" (use YYYY-MM-DD or DD/MM/YYYY).`, raw });
        continue;
      }
      raw.Date = date;
      const woDate = wo.approvalDate ?? wo.proposedDate;
      if (date < woDate) {
        rows.push({ row: i, accountNo: acct, valid: false, message: `Payment date ${date} precedes write-off date ${woDate}.`, raw });
        continue;
      }
      if (!PAYMENT_MODES.includes(raw.TransactionMethod as Recovery['mode'])) {
        rows.push({ row: i, accountNo: acct, valid: false, message: `Invalid TransactionMethod "${raw.TransactionMethod}". Use: ${PAYMENT_MODES.join(', ')}.`, raw });
        continue;
      }
      const amt = Number(raw.AmountRecovered);
      const stats = calculateWriteOffRecovery(wo, recoveries);
      const maxAllowed = Math.max(stats.remaining, loan.outstanding);
      if (!Number.isFinite(amt) || amt <= 0) {
        rows.push({ row: i, accountNo: acct, valid: false, message: 'AmountRecovered must be > 0.', raw });
        continue;
      }
      if (maxAllowed > 0 && amt > maxAllowed) {
        rows.push({ row: i, accountNo: acct, valid: false, message: `Amount exceeds remaining balance (${formatBDT(maxAllowed)}).`, raw });
        continue;
      }
      rows.push({ row: i, accountNo: acct, valid: true, message: `Post ${formatBDT(amt)} recovery to ${wo.id}`, raw, writeOffId: wo.id, loanId: loan.id });
    } else {
      if (!['Active', 'In Litigation', 'Rescheduled'].includes(loan.status)) {
        rows.push({ row: i, accountNo: acct, valid: false, message: `Loan status is "${loan.status}" (must be live).`, raw });
        continue;
      }
      if (loan.dpd < minDpd) {
        rows.push({ row: i, accountNo: acct, valid: false, message: `DPD ${loan.dpd} is below WO_MIN_DPD (${minDpd}).`, raw });
        continue;
      }
      if (wos.some((w) => w.loanId === loan.id && w.status !== 'Rejected')) {
        rows.push({ row: i, accountNo: acct, valid: false, message: `Account already has an active write-off proposal.`, raw });
        continue;
      }
      const date = parseFlexibleDate(raw.ProposedDate);
      if (!date || date > today) {
        rows.push({ row: i, accountNo: acct, valid: false, message: `Invalid ProposedDate "${raw.ProposedDate}" (use YYYY-MM-DD or DD/MM/YYYY).`, raw });
        continue;
      }
      raw.ProposedDate = date;
      const amt = Number(raw.ProposedAmount);
      if (!Number.isFinite(amt) || amt <= 0 || amt > loan.outstanding) {
        rows.push({ row: i, accountNo: acct, valid: false, message: `ProposedAmount must be between 1 and ${formatBDT(loan.outstanding)}.`, raw });
        continue;
      }
      if (!raw.Reason) {
        rows.push({ row: i, accountNo: acct, valid: false, message: 'Reason is required.', raw });
        continue;
      }
      rows.push({ row: i, accountNo: acct, valid: true, message: `Create write-off proposal (${formatBDT(amt)})`, raw, loanId: loan.id });
    }
  }

  return {
    importType,
    fileName,
    fileErrors,
    rows,
    validRows: rows.filter((r) => r.valid).length,
    failedRows: rows.filter((r) => !r.valid).length,
    templateCode: importType === 'Write-Off Loan Data' ? BANK_WO_LOAN_TEMPLATE.code : undefined,
  };
}

function resolveBranchId(branchCode: string): string {
  const branches = getAll('branches');
  if (branchCode) {
    const hit = branches.find((b) => b.code.toUpperCase() === branchCode.toUpperCase() || b.id === branchCode);
    if (hit) return hit.id;
  }
  return branches[0]?.id ?? '';
}

function upsertCustomerForBulk(raw: Record<string, string>, branchId: string): Customer {
  const cif = raw.CIF.trim().toUpperCase();
  const existing = getAll('customers').find((c) => c.cif.toUpperCase() === cif);
  if (existing) {
    return updateRecord(
      'customers',
      existing.id,
      {
        name: raw.BorrowerName || existing.name,
        phone: raw.Phone || existing.phone,
        address: raw.Address || existing.address,
      },
      { silent: true },
    )!;
  }
  return createRecord(
    'customers',
    {
      cif,
      borrowerType: 'Corporate',
      name: raw.BorrowerName,
      businessName: raw.BorrowerName,
      businessType: 'Other',
      nid: `NID-${cif.slice(-8)}`,
      tin: `TIN-${cif.slice(-8)}`,
      phone: raw.Phone || '01700000000',
      email: `${cif.toLowerCase().replace(/[^a-z0-9]/g, '')}@bulk.wo.test`,
      address: raw.Address || 'Address on bank write-off register',
      district: 'Dhaka',
      division: 'Dhaka',
      branchId,
      riskGrade: 'Critical',
      kycStatus: 'Pending Review',
    } satisfies Partial<Customer>,
    { action: 'WO_BULK_CREATE', description: `Customer ${cif} created from bank write-off loan upload` },
  );
}

function createWrittenOffLoanFromBulk(raw: Record<string, string>, customerId: string, branchId: string): Loan {
  const principal = Number(raw.PrincipalOutstanding) || Number(raw.WriteOffAmount);
  const suspense = Number(raw.InterestSuspense) || 0;
  const woAmt = Number(raw.WriteOffAmount);
  const cls = (raw.Classification || 'Bad/Loss') as LoanClassification;
  const product = raw.Product || 'Term Loan';
  const rms = getAll('rms').filter((r) => r.branchId === branchId);
  const rm = rms[0] ?? getAll('rms')[0];
  const branch = getItem('branches', branchId);
  const date = raw.WriteOffDate;
  const draft: Partial<Loan> = {
    accountNo: raw.AccountNo.toUpperCase(),
    customerId,
    branchId,
    rmId: rm?.id ?? '',
    product,
    sanctionDate: date,
    maturityDate: date,
    sanctionAmount: woAmt,
    disbursementAmount: woAmt,
    disbursementDate: date,
    principalOutstanding: principal,
    interest: Math.max(0, woAmt - principal),
    penalInterest: 0,
    charges: 0,
    interestSuspense: suspense,
    unappliedInterest: 0,
    interestRate: 9,
    tenureMonths: 60,
    emi: Math.round(woAmt / 60),
    installmentFrequency: 'Monthly',
    installmentCredit: 0,
    classification: cls,
    peakDpd: 999,
    historicalClassification: cls,
    status: 'Written Off',
    recoveryStatus: 'Under Legal Action',
    collateralSummary: 'Loaded via bank write-off bulk upload',
    relationshipOfficer: branch?.manager ?? '',
    monitoringOfficerId: '',
    outstanding: 0,
    overdue: 0,
    dueAmount: 0,
    totalClaim: 0,
    dpd: 0,
    overdueInstallments: 0,
  };
  const outstanding = calculateOutstanding(draft as Loan);
  const totalClaim = calculateTotalClaim({ ...(draft as Loan), outstanding } as Loan);
  draft.outstanding = outstanding;
  draft.totalClaim = totalClaim;
  draft.overdue = outstanding;
  return createRecord('loans', draft, {
    action: 'WO_BULK_CREATE',
    description: `Loan ${draft.accountNo} created from bank write-off loan upload`,
  });
}

function applyWriteOffLoanDataRow(r: WoCsvRowValidation, actorName: string): void {
  if (r.alreadyWrittenOff) return;
  const raw = r.raw;
  const woAmt = Number(raw.WriteOffAmount);
  const suspense = Number(raw.InterestSuspense) || 0;
  const provision = Number(raw.ProvisionHeld) || woAmt;
  const date = raw.WriteOffDate;
  const cls = (raw.Classification || 'Bad/Loss') as LoanClassification;

  let loanId = r.loanId;
  if (r.willCreateLoan) {
    const branchId = resolveBranchId(raw.BranchCode);
    if (!branchId) throw new Error('No branch available to attach new write-off loan.');
    const cust = upsertCustomerForBulk(raw, branchId);
    const loan = createWrittenOffLoanFromBulk(raw, cust.id, branchId);
    loanId = loan.id;
  } else if (loanId) {
    const loan = getItem('loans', loanId);
    if (!loan) throw new Error('Loan not found.');
    const principal = Number(raw.PrincipalOutstanding) || loan.principalOutstanding;
    updateLoanAndRefreshRelatedData(
      loan.id,
      {
        status: 'Written Off',
        principalOutstanding: principal,
        interestSuspense: suspense || loan.interestSuspense,
        classification: cls,
        historicalClassification: cls,
        recoveryStatus: 'Under Legal Action',
      },
      { action: 'WO_BULK_LOAD', description: `Loan ${loan.accountNo} marked Written Off via bank bulk upload` },
    );
  }
  if (!loanId) throw new Error('Could not resolve loan for write-off row.');

  createRecord(
    'write_offs',
    {
      loanId,
      proposedAmount: woAmt,
      interestSuspense: suspense,
      provisionHeld: provision,
      targetRecoveryAmount: Math.round(woAmt * 0.25),
      reason: raw.Reason,
      proposedDate: date,
      proposedBy: actorName,
      status: 'Written Off',
      approver: actorName,
      approvalDate: date,
      approvalRemarks: `Loaded from bank template ${BANK_WO_LOAN_TEMPLATE.code}`,
      boardRef: raw.BoardRef,
    },
    { action: 'WO_BULK_LOAD', description: `Write-off loan data loaded for ${r.accountNo}` },
  );
}

export function applyWriteOffBulkImport(validation: WoCsvValidation): WriteOffImport {
  const actor = getActor();
  const nowIso = new Date().toISOString();
  const errors: { row: number; accountNo: string; message: string }[] = validation.rows
    .filter((r) => !r.valid)
    .map((r) => ({ row: r.row, accountNo: r.accountNo, message: r.message }));

  if (validation.fileErrors.length > 0 || validation.validRows === 0) {
    const rec = createRecord(
      'write_off_imports',
      {
        importType: validation.importType,
        fileName: validation.fileName,
        uploadedAt: nowIso,
        uploadedByName: actor.name,
        totalRows: validation.rows.length,
        validRows: validation.validRows,
        failedRows: validation.failedRows,
        appliedCount: 0,
        status: 'Failed',
        errors,
        remarks: validation.fileErrors[0] ?? 'No valid rows found in CSV.',
      },
      { silent: true },
    );
    createAuditLog({
      module: 'Write-Off Management',
      action: 'WO_BULK_IMPORT_FAILED',
      entityType: 'WriteOffImport',
      entityId: rec.id,
      description: `Simulated write-off bulk upload "${validation.fileName}" rejected: ${rec.remarks}`,
    });
    return rec;
  }

  let applied = 0;
  let skipped = 0;
  for (const r of validation.rows.filter((x) => x.valid)) {
    try {
      if (validation.importType === 'Write-Off Loan Data') {
        if (r.alreadyWrittenOff) {
          skipped += 1;
          continue;
        }
        applyWriteOffLoanDataRow(r, actor.name);
        applied += 1;
      } else if (validation.importType === 'Write-Off Payments' && r.writeOffId) {
        recordWriteOffPayment({
          writeOffId: r.writeOffId,
          date: r.raw.Date,
          mode: r.raw.TransactionMethod as Recovery['mode'],
          amount: Number(r.raw.AmountRecovered),
          reference: r.raw.Reference,
          remarks: r.raw.Remarks || 'Bulk write-off recovery upload (simulated)',
        });
        applied += 1;
      } else if (validation.importType === 'Write-Off Proposals' && r.loanId) {
        const loan = getItem('loans', r.loanId);
        if (!loan) continue;
        const amt = Number(r.raw.ProposedAmount);
        const susp = Number(r.raw.InterestSuspense) || loan.interestSuspense;
        const prov = Number(r.raw.ProvisionHeld) || Math.round((amt * getProvisionRate(loan.classification)) / 100);
        createRecord('write_offs', {
          loanId: loan.id,
          proposedAmount: amt,
          interestSuspense: susp,
          provisionHeld: prov,
          targetRecoveryAmount: Math.round(amt * 0.3),
          reason: r.raw.Reason,
          proposedDate: r.raw.ProposedDate,
          proposedBy: actor.name,
          status: 'Proposed',
          boardRef: r.raw.BoardRef || undefined,
        });
        applied += 1;
      }
    } catch (e) {
      errors.push({ row: r.row, accountNo: r.accountNo, message: (e as Error).message });
    }
  }

  const status: WriteOffImport['status'] = errors.length > 0 ? 'Completed with errors' : 'Completed';
  const remarks =
    validation.importType === 'Write-Off Loan Data'
      ? `Bank template ${BANK_WO_LOAN_TEMPLATE.code}: ${applied} write-off loan(s) loaded, ${skipped} already written off, ${errors.length} error(s).`
      : `${validation.importType} import: ${applied} applied, ${errors.length} skipped.`;
  const rec = createRecord(
    'write_off_imports',
    {
      importType: validation.importType,
      fileName: validation.fileName,
      uploadedAt: nowIso,
      uploadedByName: actor.name,
      totalRows: validation.rows.length,
      validRows: validation.validRows,
      failedRows: errors.length,
      appliedCount: applied,
      status,
      errors,
      remarks,
      templateCode: validation.templateCode,
    },
    { silent: true },
  );
  createAuditLog({
    module: 'Write-Off Management',
    action: 'WO_BULK_IMPORT',
    entityType: 'WriteOffImport',
    entityId: rec.id,
    description: `${remarks} File: ${validation.fileName}`,
  });
  pushNotification({
    title: 'Write-off bulk upload simulated',
    message: `${validation.fileName}: ${applied} record(s) applied (${errors.length} error rows).`,
    type: errors.length ? 'Warning' : 'Success',
    route: '/write-off',
    source: 'Write-Off',
  });
  return rec;
}

export function advanceWriteOffStatus(
  writeOffId: string,
  status: WriteOff['status'],
  remarks?: string,
): WriteOff {
  const wo = getItem('write_offs', writeOffId);
  if (!wo) throw new Error('Write-off proposal not found.');

  if (status === 'Under Review') {
    assertAnyModulePermission('write-off', ['create', 'edit'], 'Submit write-off');
    if (wo.status !== 'Proposed') throw new Error('Only Proposed write-offs can be submitted for review.');
  } else if (status === 'Proposed') {
    assertAnyModulePermission('write-off', ['create', 'edit'], 'Re-open write-off');
    if (wo.status !== 'Rejected') throw new Error('Only Rejected write-offs can be re-opened.');
  } else if (status === 'Approved') {
    assertModulePermission('write-off', 'approve', 'Approve write-off');
    if (wo.status !== 'Under Review') throw new Error('Only Under Review write-offs can be approved.');
    if (!remarks?.trim()) throw new Error('Approval remarks are required.');
    if (getParamValue('WO_FULL_PROVISION', 'true') === 'true' && wo.provisionHeld < wo.proposedAmount) {
      throw new Error(`Full provision required (${formatBDT(wo.provisionHeld)} < ${formatBDT(wo.proposedAmount)}).`);
    }
  } else if (status === 'Rejected') {
    assertModulePermission('write-off', 'approve', 'Reject write-off');
    if (wo.status !== 'Under Review') throw new Error('Only Under Review write-offs can be rejected.');
    if (!remarks?.trim()) throw new Error('Rejection remarks are required.');
  } else {
    throw new Error(`Unsupported write-off status transition to ${status}.`);
  }

  const decision = status === 'Approved' || status === 'Rejected';
  const actor = getActor();
  return updateRecord(
    'write_offs',
    wo.id,
    {
      status,
      ...(decision ? { approver: actor.name, approvalDate: todayISO() } : {}),
      ...(remarks?.trim() ? { approvalRemarks: remarks.trim() } : {}),
    },
    { action: status === 'Under Review' ? 'SUBMIT' : status === 'Proposed' ? 'REOPEN' : status === 'Approved' ? 'APPROVE' : 'REJECT', description: `Write-off ${wo.id} → ${status}` },
  )!;
}

export function executeWriteOffAccount(writeOffId: string, remarks?: string): WriteOff {
  assertModulePermission('write-off', 'approve', 'Execute write-off');
  const wo = getItem('write_offs', writeOffId);
  if (!wo) throw new Error('Write-off proposal not found.');
  if (wo.status !== 'Approved') throw new Error('Only Approved proposals can be executed.');
  const loan = getItem('loans', wo.loanId);
  if (!loan) throw new Error('Loan not found.');
  const fullProv = getParamValue('WO_FULL_PROVISION', 'true') === 'true';
  if (fullProv && wo.provisionHeld < wo.proposedAmount) {
    throw new Error(`Full provision required (${formatBDT(wo.provisionHeld)} < ${formatBDT(wo.proposedAmount)}).`);
  }
  const actor = getActor();
  const updated = updateRecord(
    'write_offs',
    wo.id,
    {
      status: 'Written Off',
      approver: wo.approver ?? actor.name,
      approvalDate: todayISO(),
      approvalRemarks: remarks?.trim() || wo.approvalRemarks || 'Write-off executed',
    },
    { action: 'WRITE_OFF', description: `Write-off ${wo.id} executed on ${loan.accountNo}` },
  )!;
  updateLoanAndRefreshRelatedData(loan.id, { status: 'Written Off' }, { action: 'STATUS_CHANGE', description: `Loan ${loan.accountNo} written off (${wo.id})` });
  pushNotification({
    title: 'Loan written off',
    message: `${loan.accountNo} moved to Written Off (${formatBDT(wo.proposedAmount)}).`,
    route: '/write-off?tab=customers',
    source: 'Write-Off',
    type: 'Warning',
  });
  return updated;
}
