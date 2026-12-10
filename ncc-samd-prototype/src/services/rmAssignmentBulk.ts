/**
 * Bulk Upload – RM Account Assignment (bank-issued CSV template).
 * Assigns / reassigns live loans to Recovery Managers from a file the bank provides.
 */
import type { RmAssignmentImport } from '../types';
import { todayISO } from '../utils/format';
import { parseCsv, toCsv } from './cbsImport';
import { isLiveLoan } from './derived';
import { allocateLoans } from './rmOps';
import { createAuditLog, createRecord, pushNotification } from './repository';
import { getActor } from './session';
import { getAll } from './storage';

/** Official bank-issued layout for RM account assignment bulk upload. */
export const BANK_RM_ASSIGN_TEMPLATE = {
  code: 'SAM-RM-ASSIGN-BULK-v1',
  name: 'Bank RM Account Assignment Upload Template',
  version: '1.0',
  fileName: 'Bank_RM_Account_Assignment_Template_v1.csv',
  issuedBy: 'Special Asset Management Division',
} as const;

export const RM_ASSIGN_COLS = ['AccountNo', 'RMEmployeeId', 'RMName', 'Reason', 'MoveOpenItems'] as const;

export interface RmAssignRowValidation {
  row: number;
  accountNo: string;
  rmEmployeeId: string;
  valid: boolean;
  message: string;
  raw: Record<string, string>;
  loanId?: string;
  rmId?: string;
  alreadyAssigned?: boolean;
}

export interface RmAssignValidation {
  fileName: string;
  fileErrors: string[];
  rows: RmAssignRowValidation[];
  validRows: number;
  failedRows: number;
  templateCode: string;
}

function cell(raw: Record<string, string>, key: string) {
  return (raw[key] ?? raw[key.toLowerCase()] ?? '').trim();
}

function yes(v: string) {
  const s = v.trim().toLowerCase();
  return s === 'y' || s === 'yes' || s === '1' || s === 'true';
}

function findRm(employeeId: string, nameHint?: string) {
  const eid = employeeId.trim().toLowerCase();
  const digits = eid.replace(/^ncc-?/i, '').replace(/\D/g, '');
  const rms = getAll('rms');
  let rm =
    rms.find((r) => r.employeeId.toLowerCase() === eid) ||
    rms.find((r) => r.employeeId.replace(/^ncc-?/i, '').toLowerCase() === eid.replace(/^ncc-?/i, '')) ||
    (digits ? rms.find((r) => r.employeeId.replace(/\D/g, '') === digits) : undefined);
  if (!rm && nameHint) {
    const n = nameHint.trim().toLowerCase();
    const hits = rms.filter((r) => r.name.toLowerCase() === n || r.name.toLowerCase().includes(n));
    if (hits.length === 1) rm = hits[0];
  }
  return rm;
}

export function buildRmAssignmentCsvTemplate(): string {
  return toCsv([
    [...RM_ASSIGN_COLS],
    ['1001-222-88794', 'NCC-2100', 'Kamal Uddin', 'Bulk assignment per SAM portfolio circular', 'Y'],
    ['1001-263-23991', 'NCC-2101', 'Nazmul Huda', 'Bulk assignment per SAM portfolio circular', 'N'],
  ]);
}

/** Sample file built from current live loans + active RMs (plus one deliberate error row). */
export function buildRmAssignmentSampleCsv(): string {
  const loans = getAll('loans').filter(isLiveLoan);
  const rms = getAll('rms').filter((r) => r.status === 'Active');
  const rows: (string | number)[][] = [[...RM_ASSIGN_COLS]];
  loans.slice(0, 5).forEach((l, i) => {
    const rm = rms[(i + 1) % Math.max(rms.length, 1)];
    if (!rm) return;
    const already = l.rmId === rm.id ? rms[(i + 2) % rms.length] ?? rm : rm;
    rows.push([
      l.accountNo,
      already.employeeId,
      already.name,
      i % 2 === 0 ? 'Bank RM assignment register – portfolio rebalance' : 'SAM bulk RM account assignment',
      i % 3 === 0 ? 'Y' : 'N',
    ]);
  });
  rows.push(['NCC-INVALID-999', 'NCC-XXXX', 'Unknown RM', 'Invalid account / RM test row', 'N']);
  return toCsv(rows);
}

export function validateRmAssignmentCsv(text: string, fileName: string): RmAssignValidation {
  const fileErrors: string[] = [];
  const matrix = parseCsv(text);
  if (!matrix.length) {
    return { fileName, fileErrors: ['File is empty.'], rows: [], validRows: 0, failedRows: 0, templateCode: BANK_RM_ASSIGN_TEMPLATE.code };
  }
  const header = matrix[0].map((h) => h.replace(/^\uFEFF/, '').trim());
  const missing = RM_ASSIGN_COLS.filter((c) => !header.some((h) => h.toLowerCase() === c.toLowerCase()));
  if (missing.length) {
    fileErrors.push(`Missing required column(s): ${missing.join(', ')}. Use the bank template ${BANK_RM_ASSIGN_TEMPLATE.fileName}.`);
  }
  if (matrix.length - 1 > 2000) fileErrors.push('File exceeds 2,000 data rows.');

  const idx = Object.fromEntries(header.map((h, i) => [h.toLowerCase(), i]));
  const rows: RmAssignRowValidation[] = [];
  if (fileErrors.length) {
    return { fileName, fileErrors, rows, validRows: 0, failedRows: 0, templateCode: BANK_RM_ASSIGN_TEMPLATE.code };
  }

  const seenAccounts = new Set<string>();
  for (let r = 1; r < matrix.length; r++) {
    const line = matrix[r];
    const raw: Record<string, string> = {};
    RM_ASSIGN_COLS.forEach((c) => {
      raw[c] = line[idx[c.toLowerCase()]] ?? '';
    });
    const accountNo = cell(raw, 'AccountNo');
    const rmEmployeeId = cell(raw, 'RMEmployeeId');
    const rmName = cell(raw, 'RMName');
    const reason = cell(raw, 'Reason');
    const base: RmAssignRowValidation = { row: r + 1, accountNo, rmEmployeeId, valid: false, message: '', raw };

    if (!accountNo) {
      rows.push({ ...base, message: 'AccountNo is required.' });
      continue;
    }
    if (seenAccounts.has(accountNo.toLowerCase())) {
      rows.push({ ...base, message: 'Duplicate AccountNo in this file.' });
      continue;
    }
    seenAccounts.add(accountNo.toLowerCase());

    const loan = getAll('loans').find((l) => l.accountNo.toLowerCase() === accountNo.toLowerCase());
    if (!loan) {
      rows.push({ ...base, message: 'Loan account not found in SAM.' });
      continue;
    }
    if (!isLiveLoan(loan)) {
      rows.push({ ...base, loanId: loan.id, message: `Loan is ${loan.status} (only live accounts can be assigned).` });
      continue;
    }
    if (!rmEmployeeId && !rmName) {
      rows.push({ ...base, loanId: loan.id, message: 'RMEmployeeId (or RMName) is required.' });
      continue;
    }
    const rm = findRm(rmEmployeeId, rmName);
    if (!rm) {
      rows.push({ ...base, loanId: loan.id, message: `No Recovery Manager matches employee ID "${rmEmployeeId || '—'}"${rmName ? ` / name "${rmName}"` : ''}.` });
      continue;
    }
    if (rm.status !== 'Active') {
      rows.push({ ...base, loanId: loan.id, rmId: rm.id, message: `RM ${rm.name} is ${rm.status}.` });
      continue;
    }
    if (rmName && rm.name.toLowerCase() !== rmName.toLowerCase() && !rm.name.toLowerCase().includes(rmName.toLowerCase())) {
      rows.push({
        ...base,
        loanId: loan.id,
        rmId: rm.id,
        message: `RMName "${rmName}" does not match employee ${rm.employeeId} (${rm.name}).`,
      });
      continue;
    }
    if (reason && reason.length < 3) {
      rows.push({ ...base, loanId: loan.id, rmId: rm.id, message: 'Reason is too short.' });
      continue;
    }
    if (loan.rmId === rm.id) {
      rows.push({
        ...base,
        loanId: loan.id,
        rmId: rm.id,
        valid: true,
        alreadyAssigned: true,
        message: `Already assigned to ${rm.name} — will skip.`,
      });
      continue;
    }
    rows.push({
      ...base,
      loanId: loan.id,
      rmId: rm.id,
      valid: true,
      message: `Will assign → ${rm.name} (${rm.employeeId})${yes(cell(raw, 'MoveOpenItems')) ? ' · move open items' : ''}`,
    });
  }

  const validRows = rows.filter((r) => r.valid).length;
  const failedRows = rows.length - validRows;
  return { fileName, fileErrors, rows, validRows, failedRows, templateCode: BANK_RM_ASSIGN_TEMPLATE.code };
}

export function applyRmAssignmentBulkImport(validation: RmAssignValidation): RmAssignmentImport {
  const actor = getActor();
  const uploadedAt = new Date().toISOString();
  const batchId = `RMB-${Date.now().toString(36).toUpperCase()}`;

  if (validation.fileErrors.length || validation.validRows === 0) {
    const rec = createRecord(
      'rm_assignment_imports',
      {
        fileName: validation.fileName,
        uploadedAt,
        uploadedByName: actor.name,
        totalRows: validation.rows.length,
        validRows: validation.validRows,
        failedRows: validation.failedRows,
        appliedCount: 0,
        status: 'Failed',
        errors: validation.rows.filter((r) => !r.valid).map((r) => ({ row: r.row, accountNo: r.accountNo, message: r.message })),
        remarks: validation.fileErrors[0] || 'No valid rows to apply.',
        batchId,
        templateCode: BANK_RM_ASSIGN_TEMPLATE.code,
      },
      { action: 'RM_ASSIGNMENT_BULK_REJECTED', description: `RM assignment bulk upload "${validation.fileName}" rejected` },
    );
    createAuditLog({
      module: 'RM Performance',
      action: 'RM_ASSIGNMENT_BULK_REJECTED',
      entityType: 'RmAssignmentImport',
      entityId: rec.id,
      description: `${actor.name} rejected RM assignment file ${validation.fileName}: ${rec.remarks}`,
      after: { status: rec.status, failedRows: rec.failedRows, remarks: rec.remarks },
    });
    return rec;
  }

  const applyable = validation.rows.filter((r) => r.valid && !r.alreadyAssigned && r.loanId && r.rmId);
  const errors: { row: number; accountNo: string; message: string }[] = validation.rows
    .filter((r) => !r.valid)
    .map((r) => ({ row: r.row, accountNo: r.accountNo, message: r.message }));

  let applied = 0;
  let openMoved = 0;
  const byRm = new Map<string, RmAssignRowValidation[]>();
  applyable.forEach((r) => byRm.set(r.rmId!, [...(byRm.get(r.rmId!) ?? []), r]));

  byRm.forEach((list, rmId) => {
    const withMove = list.filter((r) => yes(cell(r.raw, 'MoveOpenItems')));
    const withoutMove = list.filter((r) => !yes(cell(r.raw, 'MoveOpenItems')));
    const run = (subset: RmAssignRowValidation[], moveOpenItems: boolean) => {
      if (!subset.length) return;
      const reason =
        subset[0] && cell(subset[0].raw, 'Reason')
          ? `Bulk upload (${BANK_RM_ASSIGN_TEMPLATE.code}): ${cell(subset[0].raw, 'Reason')}`
          : `Bulk upload (${BANK_RM_ASSIGN_TEMPLATE.code}) – bank RM account assignment register`;
      try {
        const res = allocateLoans(
          subset.map((r) => r.loanId!),
          rmId,
          { method: 'Manual', reason, moveOpenItems, batchId },
        );
        applied += res.moved;
        openMoved += res.openItemsMoved;
        res.skipped.forEach((s) => {
          const row = subset.find((x) => x.loanId === s.loanId);
          errors.push({ row: row?.row ?? 0, accountNo: row?.accountNo ?? s.loanId, message: s.why });
        });
      } catch (e) {
        subset.forEach((r) => errors.push({ row: r.row, accountNo: r.accountNo, message: e instanceof Error ? e.message : 'Allocation failed' }));
      }
    };
    run(withMove, true);
    run(withoutMove, false);
  });

  const skippedAlready = validation.rows.filter((r) => r.alreadyAssigned).length;
  const status: RmAssignmentImport['status'] = errors.length > 0 ? 'Completed with errors' : 'Completed';
  const remarks = `Assigned ${applied} account(s)${openMoved ? `, moved ${openMoved} open item(s)` : ''}${skippedAlready ? `, skipped ${skippedAlready} already assigned` : ''}${errors.length ? `, ${errors.length} error(s)` : ''}.`;

  const rec = createRecord(
    'rm_assignment_imports',
    {
      fileName: validation.fileName,
      uploadedAt,
      uploadedByName: actor.name,
      totalRows: validation.rows.length,
      validRows: validation.validRows,
      failedRows: validation.failedRows,
      appliedCount: applied,
      status,
      errors,
      remarks,
      batchId,
      templateCode: BANK_RM_ASSIGN_TEMPLATE.code,
    },
    { action: 'RM_ASSIGNMENT_BULK', description: `RM assignment bulk upload "${validation.fileName}": ${remarks}` },
  );

  createAuditLog({
    module: 'RM Performance',
    action: 'RM_ASSIGNMENT_BULK',
    entityType: 'RmAssignmentImport',
    entityId: rec.id,
    description: `${actor.name} applied bank RM assignment file ${validation.fileName} (${batchId}): ${remarks}`,
  });

  pushNotification({
    title: 'RM assignment bulk upload completed',
    message: `${validation.fileName}: ${remarks}`,
    type: applied ? 'Success' : 'Warning',
    route: '/rm-performance?tab=bulk-assign',
    source: 'RM Assignment Bulk',
    audience: 'Supervisor',
  });

  return rec;
}

export { todayISO };
