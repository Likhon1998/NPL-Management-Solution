/**
 * Module 9 — Write-Off Management operations (VALIDATED + AUDITED) & Bulk CSV Upload.
 */
import type {
  Recovery,
  WriteOff,
  WriteOffExpense,
  WriteOffExpenseCategory,
  WriteOffFollowUp,
  WriteOffFollowUpMethod,
  WriteOffFollowUpStatus,
  WriteOffImport,
} from '../types';
import { formatBDT, todayISO } from '../utils/format';
import { parseCsv, toCsv } from './cbsImport';
import { assertAnyModulePermission, assertModulePermission } from './auth';
import { calculateWriteOffRecovery } from './business';
import { getParamNumber, getParamValue, getProvisionRate } from './derived';
import { applyRecoveryEffect, updateLoanAndRefreshRelatedData } from './loanService';
import { createAuditLog, createRecord, pushNotification, removeRecord, updateRecord } from './repository';
import { getActor } from './session';
import { getAll, getItem } from './storage';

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
/* Write-Off Bulk Upload (Simulated CSV Import)                        */
/* ------------------------------------------------------------------ */
export type WriteOffImportType = 'Write-Off Payments' | 'Write-Off Proposals';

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
}

export interface WoCsvValidation {
  importType: WriteOffImportType;
  fileName: string;
  fileErrors: string[];
  rows: WoCsvRowValidation[];
  validRows: number;
  failedRows: number;
}

export function buildWriteOffCsvTemplate(type: WriteOffImportType): string {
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
  const wos = getAll('write_offs');
  const today = todayISO();

  if (type === 'Write-Off Payments') {
    const written = wos.filter((w) => w.status === 'Written Off');
    const rows: (string | number)[][] = [[...WO_PAYMENT_COLS]];
    written.slice(0, 3).forEach((w, idx) => {
      const loan = loans.find((l) => l.id === w.loanId);
      if (!loan) return;
      const stats = calculateWriteOffRecovery(w, getAll('recoveries'));
      const amt = Math.max(5000, Math.min(stats.remaining, Math.round(w.proposedAmount * 0.02 / 1000) * 1000 || 15000));
      rows.push([loan.accountNo, today, idx % 2 === 0 ? 'Bank Transfer' : 'Cash', amt, `BULK-PWO-${idx + 1}`, 'Simulated bulk write-off recovery']);
    });
    // Add 1 deliberately invalid row so validation feedback is visible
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
    // Fallback valid-format row if no eligible loan remains
    const anyLive = loans.find((l) => l.status === 'Active' && l.dpd < minDpd);
    if (anyLive) rows.push([anyLive.accountNo, today, anyLive.outstanding, anyLive.interestSuspense, anyLive.outstanding, 'DPD below threshold test', 'BRC-TEST']);
  }
  rows.push(['NCC-INVALID-999', today, 50000, 0, 50000, 'Invalid account test', 'BRC-ERR']);
  return toCsv(rows);
}

export function validateWriteOffCsv(text: string, fileName: string, importType: WriteOffImportType): WoCsvValidation {
  const fileErrors: string[] = [];
  if (!fileName.toLowerCase().endsWith('.csv')) fileErrors.push('Only .csv files are accepted in this prototype.');
  const grid = parseCsv(text);
  if (grid.length < 2) {
    return { importType, fileName, fileErrors: [...fileErrors, 'CSV must contain a header row and at least one data row.'], rows: [], validRows: 0, failedRows: 0 };
  }
  const headers = grid[0];
  const required = importType === 'Write-Off Payments' ? [...WO_PAYMENT_COLS] : [...WO_PROPOSAL_COLS];
  const missing = required.filter((c) => !headers.includes(c));
  if (missing.length) {
    fileErrors.push(`Missing required column(s): ${missing.join(', ')}`);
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
      const date = raw.Date;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) {
        rows.push({ row: i, accountNo: acct, valid: false, message: `Invalid or future Date "${date}" (expected YYYY-MM-DD).`, raw });
        continue;
      }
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
      const date = raw.ProposedDate;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) {
        rows.push({ row: i, accountNo: acct, valid: false, message: `Invalid ProposedDate "${date}".`, raw });
        continue;
      }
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
  };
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
  for (const r of validation.rows.filter((x) => x.valid)) {
    try {
      if (validation.importType === 'Write-Off Payments' && r.writeOffId) {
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
  const remarks = `Simulated ${validation.importType} import: ${applied} applied, ${errors.length} skipped.`;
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
