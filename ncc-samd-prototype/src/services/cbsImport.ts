/**
 * Simulated Core Banking System (CBS) data import.
 *  1. parseCsv()           – tolerant CSV reader (quotes, BOM, CRLF)
 *  2. validateCbsFile()    – validates columns and every row; classifies each row as update / create / unchanged / error. No writes.
 *  3. applyCbsImport()     – applies the valid rows to the loans collection through the loan service (so DPD, classification,
 *                            total claim, early warnings, DPD history and every connected module follow), then records the
 *                            import history entry, an audit log entry and a notification.
 *  4. buildSampleCsv()     – generates a realistic sample file from the CURRENT loans (a mix of repayments, accruals, new
 *                            delinquencies, cures, two new accounts and two deliberately invalid rows).
 */
import type { CbsImport, CbsImportError, Loan } from '../types';
import { addDays, todayISO } from '../utils/format';
import { calculateInstallment } from './business';
import { isLiveLoan } from './derived';
import { runEarlyWarningScan } from './monitoringOps';
import { updateLoanAndRefreshRelatedData } from './loanService';
import { createAuditLog, createRecord, pushNotification } from './repository';
import { getActor } from './session';
import { getAll } from './storage';
import { assignSubProduct, canonicalSubProduct, resolveSubProduct, subProductBelongsElsewhere } from '../utils/subProduct';

export const CBS_REQUIRED_COLUMNS = ['AccountNo', 'CIF', 'PrincipalOutstanding', 'Interest', 'PenalInterest', 'Charges', 'UnappliedInterest', 'OverdueSince'] as const;
export const CBS_OPTIONAL_COLUMNS = ['LastPaymentDate', 'Product', 'BranchCode', 'SanctionAmount', 'DisbursementDate', 'ExpiryDate', 'InterestRate', 'TenureMonths', 'SubProductName'] as const;
export const CBS_ALL_COLUMNS: string[] = [...CBS_REQUIRED_COLUMNS, ...CBS_OPTIONAL_COLUMNS];
/** Extra columns that are mandatory only when the account does not exist yet. */
export const CBS_NEW_ACCOUNT_COLUMNS = ['Product', 'SanctionAmount', 'DisbursementDate', 'ExpiryDate', 'InterestRate', 'TenureMonths'];

export const MAX_IMPORT_ROWS = 2000;
export const MAX_FILE_KB = 2048;

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

const csvCell = (v: string | number | undefined) => {
  const s = v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows: (string | number | undefined)[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */
export type CbsRowAction = 'update' | 'create' | 'unchanged' | 'error';

export interface CbsRowResult {
  /** 1-based data row number (header excluded) */
  row: number;
  raw: Record<string, string>;
  accountNo: string;
  cif: string;
  action: CbsRowAction;
  message: string;
  /** human readable list of changed fields (update rows) */
  changes: string[];
  loanId?: string;
  patch?: Partial<Loan>;
  /** full record to create (create rows) */
  newLoan?: Partial<Loan>;
  /** Sub-product name that will be stored for this row. */
  subProduct?: string;
  /** supplied when the CBS feed included the name; completed when the modified mapping filled a missing name. */
  subProductStatus?: 'supplied' | 'completed';
}

export interface CbsValidation {
  fileName: string;
  fileSizeKb: number;
  headers: string[];
  missingColumns: string[];
  unknownColumns: string[];
  fileErrors: string[];
  rows: CbsRowResult[];
  totalRows: number;
  validRows: number;
  failedRows: number;
  updates: number;
  creates: number;
  unchanged: number;
  /** Whether the uploaded CBS extract contains the SubProductName column. */
  subProductColumnPresent: boolean;
  subProductSupplied: number;
  subProductCompleted: number;
  subProductCheck: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string) => ISO.test(s) && !Number.isNaN(new Date(`${s}T00:00:00`).getTime()) && new Date(`${s}T00:00:00`).toISOString().slice(0, 10) !== 'Invalid';
const ACCOUNT = /^[A-Z0-9][A-Z0-9-]{5,23}$/;
const num = (s: string): number => (s.trim() === '' ? NaN : Number(s.replace(/[,৳\s]/g, '')));
const money = (n: number) => `৳ ${Math.round(n).toLocaleString('en-IN')}`;
const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

const MONEY_FIELDS: { col: string; key: 'principalOutstanding' | 'interest' | 'penalInterest' | 'charges' | 'unappliedInterest'; label: string }[] = [
  { col: 'PrincipalOutstanding', key: 'principalOutstanding', label: 'Principal' },
  { col: 'Interest', key: 'interest', label: 'Interest' },
  { col: 'PenalInterest', key: 'penalInterest', label: 'Penal' },
  { col: 'Charges', key: 'charges', label: 'Charges' },
  { col: 'UnappliedInterest', key: 'unappliedInterest', label: 'Unapplied int.' },
];

export function validateCbsFile(text: string, fileName: string, fileSizeBytes = text.length): CbsValidation {
  const out: CbsValidation = { fileName, fileSizeKb: Math.max(1, Math.round(fileSizeBytes / 1024)), headers: [], missingColumns: [], unknownColumns: [], fileErrors: [], rows: [], totalRows: 0, validRows: 0, failedRows: 0, updates: 0, creates: 0, unchanged: 0, subProductColumnPresent: false, subProductSupplied: 0, subProductCompleted: 0, subProductCheck: '' };
  if (!/\.csv$/i.test(fileName)) out.fileErrors.push('Only .csv files are accepted by the simulated CBS gateway.');
  if (out.fileSizeKb > MAX_FILE_KB) out.fileErrors.push(`File is larger than ${MAX_FILE_KB / 1024} MB.`);
  const table = parseCsv(text);
  if (!table.length) {
    out.fileErrors.push('The file is empty.');
    return out;
  }
  out.headers = table[0];
  const lower = new Map(out.headers.map((h, i) => [h.toLowerCase(), i]));
  const canon = new Map(CBS_ALL_COLUMNS.map((c) => [c.toLowerCase(), c]));
  out.missingColumns = CBS_REQUIRED_COLUMNS.filter((c) => !lower.has(c.toLowerCase()));
  out.unknownColumns = out.headers.filter((h) => !canon.has(h.toLowerCase()));
  out.subProductColumnPresent = lower.has('subproductname');
  if (out.missingColumns.length) out.fileErrors.push(`Missing required column(s): ${out.missingColumns.join(', ')}`);
  const dataRows = table.slice(1);
  if (!dataRows.length && !out.missingColumns.length) out.fileErrors.push('The file has a header but no data rows.');
  if (dataRows.length > MAX_IMPORT_ROWS) out.fileErrors.push(`Too many rows (${dataRows.length}); the simulated gateway accepts up to ${MAX_IMPORT_ROWS} rows per file.`);
  if (out.fileErrors.length) {
    out.totalRows = dataRows.length;
    out.failedRows = dataRows.length;
    return out;
  }

  const today = todayISO();
  const loans = getAll('loans');
  const loanByAccount = new Map(loans.map((l) => [l.accountNo.toUpperCase(), l]));
  const customers = getAll('customers');
  const custByCif = new Map(customers.map((c) => [c.cif.toUpperCase(), c]));
  const custById = new Map(customers.map((c) => [c.id, c]));
  const branchByCode = new Map(getAll('branches').map((b) => [b.code.toUpperCase(), b]));
  const products = new Set(getAll('lookups').filter((l) => l.type === 'Loan Product').map((l) => l.label.toLowerCase()));
  const rms = getAll('rms').filter((r) => r.status === 'Active');
  const monitors = getAll('users').filter((u) => u.status === 'Active');
  const roleName = new Map(getAll('roles').map((r) => [r.id, r.name]));
  const seen = new Map<string, number>();

  dataRows.forEach((cells, idx) => {
    const rowNo = idx + 1;
    const raw: Record<string, string> = {};
    CBS_ALL_COLUMNS.forEach((col) => {
      const at = lower.get(col.toLowerCase());
      raw[col] = at === undefined ? '' : cells[at] ?? '';
    });
    const accountNo = raw.AccountNo.toUpperCase();
    const result: CbsRowResult = { row: rowNo, raw, accountNo: raw.AccountNo, cif: raw.CIF, action: 'error', message: '', changes: [] };
    const fail = (message: string) => {
      result.action = 'error';
      result.message = message;
      out.rows.push(result);
    };

    if (cells.length > out.headers.length) return fail(`Row has ${cells.length} values but the header defines ${out.headers.length} columns.`);
    if (!accountNo) return fail('AccountNo is empty.');
    if (!ACCOUNT.test(accountNo)) return fail(`AccountNo "${raw.AccountNo}" is not a valid account number format.`);
    if (seen.has(accountNo)) return fail(`Duplicate AccountNo – already present on row ${seen.get(accountNo)}.`);
    seen.set(accountNo, rowNo);
    if (!raw.CIF) return fail('CIF is empty.');
    const cust = custByCif.get(raw.CIF.toUpperCase());
    if (!cust) return fail(`CIF "${raw.CIF}" does not exist in the customer master.`);

    const values: Record<string, number> = {};
    for (const m of MONEY_FIELDS) {
      const n = num(raw[m.col]);
      if (Number.isNaN(n)) return fail(`${m.col} is missing or not a number ("${raw[m.col]}").`);
      if (n < 0) return fail(`${m.col} cannot be negative (${raw[m.col]}).`);
      values[m.key] = Math.round(n * 100) / 100;
    }
    const overdueSince = raw.OverdueSince;
    if (overdueSince) {
      if (!validDate(overdueSince)) return fail(`OverdueSince "${overdueSince}" is not a valid date (use YYYY-MM-DD).`);
      if (overdueSince > today) return fail(`OverdueSince ${overdueSince} is in the future.`);
    }
    if (raw.LastPaymentDate) {
      if (!validDate(raw.LastPaymentDate)) return fail(`LastPaymentDate "${raw.LastPaymentDate}" is not a valid date (use YYYY-MM-DD).`);
      if (raw.LastPaymentDate > today) return fail(`LastPaymentDate ${raw.LastPaymentDate} is in the future.`);
    }

    const loan = loanByAccount.get(accountNo);
    if (loan) {
      result.loanId = loan.id;
      if (loan.customerId !== cust.id) return fail(`CIF ${raw.CIF} does not belong to account ${loan.accountNo} (registered to ${custById.get(loan.customerId)?.cif ?? 'another customer'}).`);
      if (!isLiveLoan(loan)) return fail(`Account is ${loan.status} – CBS balance updates are rejected for non-live accounts.`);
      if (values.principalOutstanding > loan.sanctionAmount) return fail(`Principal ${money(values.principalOutstanding)} exceeds the sanctioned amount ${money(loan.sanctionAmount)}.`);
      const patch: Partial<Loan> = {};
      const changes: string[] = [];
      for (const m of MONEY_FIELDS) {
        if (!same(loan[m.key], values[m.key])) {
          (patch as Record<string, unknown>)[m.key] = values[m.key];
          changes.push(`${m.label} ${money(loan[m.key])} → ${money(values[m.key])}`);
        }
      }
      const due = overdueSince || undefined;
      if ((loan.oldestUnpaidDueDate || undefined) !== due) {
        patch.oldestUnpaidDueDate = due;
        changes.push(`Overdue since ${loan.oldestUnpaidDueDate ?? 'none'} → ${due ?? 'none'}`);
      }
      if (raw.LastPaymentDate && raw.LastPaymentDate !== loan.lastPaymentDate) {
        patch.lastPaymentDate = raw.LastPaymentDate;
        changes.push(`Last payment ${loan.lastPaymentDate ?? 'none'} → ${raw.LastPaymentDate}`);
      }
      const suppliedName = raw.SubProductName?.trim() ?? '';
      if (suppliedName && subProductBelongsElsewhere(loan.product, suppliedName)) return fail(`SubProductName "${suppliedName}" does not belong to product ${loan.product}.`);
      const currentName = resolveSubProduct(loan);
      if (suppliedName) {
        const name = canonicalSubProduct(loan.product, suppliedName) ?? suppliedName;
        result.subProduct = name;
        result.subProductStatus = 'supplied';
        if (loan.subProduct !== name || loan.subProductSource !== 'CBS') {
          patch.subProduct = name;
          patch.subProductSource = 'CBS';
          if (loan.subProduct !== name) changes.push(`Sub-product ${currentName} → ${name}`);
          else changes.push(`Sub-product ${name} confirmed from CBS`);
        }
      } else {
        const name = currentName || assignSubProduct(loan.product, loan.accountNo);
        result.subProduct = name;
        result.subProductStatus = 'completed';
        if (!loan.subProduct) {
          patch.subProduct = name;
          patch.subProductSource = 'CBS catalogue';
          changes.push(`Sub-product completed from CBS catalogue: ${name}`);
        }
      }
      result.patch = patch;
      result.changes = changes;
      result.action = changes.length ? 'update' : 'unchanged';
      const missingNote = suppliedName ? '' : ' CBS API did not supply SubProductName; the modified CBS mapping kept the sub-product name.';
      result.message = `${changes.length ? changes.join('; ') : 'No change against current balances.'}${missingNote}`;
      out.rows.push(result);
      return;
    }

    /* ---- new account ---- */
    const missing = CBS_NEW_ACCOUNT_COLUMNS.filter((c) => !raw[c]);
    if (missing.length) return fail(`New account – required value(s) missing: ${missing.join(', ')}.`);
    if (!products.has(raw.Product.toLowerCase())) return fail(`Product "${raw.Product}" is not a configured loan product.`);
    const sanction = num(raw.SanctionAmount);
    const rate = num(raw.InterestRate);
    const tenure = num(raw.TenureMonths);
    if (Number.isNaN(sanction) || sanction <= 0) return fail(`SanctionAmount "${raw.SanctionAmount}" must be a positive number.`);
    if (Number.isNaN(rate) || rate < 0 || rate > 40) return fail(`InterestRate "${raw.InterestRate}" must be between 0 and 40.`);
    if (Number.isNaN(tenure) || tenure < 1 || !Number.isInteger(tenure)) return fail(`TenureMonths "${raw.TenureMonths}" must be a whole number ≥ 1.`);
    if (!validDate(raw.DisbursementDate) || raw.DisbursementDate > today) return fail(`DisbursementDate "${raw.DisbursementDate}" must be a valid past date.`);
    if (!validDate(raw.ExpiryDate) || raw.ExpiryDate <= raw.DisbursementDate) return fail(`ExpiryDate "${raw.ExpiryDate}" must be a valid date after the disbursement date.`);
    if (values.principalOutstanding > sanction) return fail(`Principal ${money(values.principalOutstanding)} exceeds the sanctioned amount ${money(sanction)}.`);
    let branchId = cust.branchId;
    if (raw.BranchCode) {
      const b = branchByCode.get(raw.BranchCode.toUpperCase());
      if (!b) return fail(`BranchCode "${raw.BranchCode}" does not exist.`);
      branchId = b.id;
    }
    const branch = getAll('branches').find((b) => b.id === branchId);
    const rm = rms.find((r) => r.branchId === branchId) ?? rms.find((r) => r.regionId === branch?.regionId) ?? rms[0];
    if (!rm) return fail('No active Recovery Manager is available to assign the new account.');
    const monitor = monitors.find((u) => /Recovery|Head Office|Special Asset/i.test(roleName.get(u.roleId) ?? ''));
    const product = getAll('lookups').find((l) => l.type === 'Loan Product' && l.label.toLowerCase() === raw.Product.toLowerCase())?.label ?? raw.Product;
    const suppliedName = raw.SubProductName?.trim() ?? '';
    if (suppliedName && subProductBelongsElsewhere(product, suppliedName)) return fail(`SubProductName "${suppliedName}" does not belong to product ${product}.`);
    const subProduct = suppliedName ? canonicalSubProduct(product, suppliedName) ?? suppliedName : assignSubProduct(product, raw.AccountNo.toUpperCase());
    result.subProduct = subProduct;
    result.subProductStatus = suppliedName ? 'supplied' : 'completed';
    const retail = { 'Home Loan': 'Home', 'Car Loan': 'Car', 'Personal Loan': 'Personal' } as Record<string, Loan['retailType']>;
    result.newLoan = {
      accountNo: raw.AccountNo.toUpperCase(),
      customerId: cust.id,
      branchId,
      rmId: rm.id,
      relationshipOfficer: branch?.manager ?? '',
      monitoringOfficerId: monitor?.id ?? '',
      product,
      subProduct,
      subProductSource: suppliedName ? 'CBS' : 'CBS catalogue',
      retailType: cust.borrowerType === 'Retail' ? retail[product] ?? cust.retailType : undefined,
      status: 'Active',
      sanctionDate: raw.DisbursementDate,
      disbursementDate: raw.DisbursementDate,
      maturityDate: raw.ExpiryDate,
      sanctionAmount: sanction,
      disbursementAmount: sanction,
      principalOutstanding: values.principalOutstanding,
      interest: values.interest,
      penalInterest: values.penalInterest,
      charges: values.charges,
      unappliedInterest: values.unappliedInterest,
      interestSuspense: 0,
      interestRate: rate,
      tenureMonths: tenure,
      installmentFrequency: 'Monthly',
      emi: calculateInstallment(sanction, rate, tenure, 'Monthly'),
      installmentCredit: 0,
      oldestUnpaidDueDate: overdueSince || undefined,
      lastPaymentDate: raw.LastPaymentDate || undefined,
      peakDpd: 0,
      historicalClassification: 'Standard',
      classification: 'Standard',
      recoveryStatus: 'Regular Follow-up',
      collateralSummary: 'No collateral recorded',
      dpd: 0,
      overdue: 0,
      dueAmount: 0,
      outstanding: 0,
      totalClaim: 0,
      overdueInstallments: 0,
    };
    result.action = 'create';
    result.message = `New ${raw.Product} / ${subProduct} account for ${cust.name} (${money(sanction)} sanctioned, ${money(values.principalOutstanding)} outstanding).${suppliedName ? '' : ' CBS API did not supply SubProductName; the modified CBS mapping assigned the catalogue name.'}`;
    result.changes = ['New account'];
    out.rows.push(result);
  });

  out.totalRows = out.rows.length;
  out.failedRows = out.rows.filter((r) => r.action === 'error').length;
  out.validRows = out.totalRows - out.failedRows;
  out.updates = out.rows.filter((r) => r.action === 'update').length;
  out.creates = out.rows.filter((r) => r.action === 'create').length;
  out.unchanged = out.rows.filter((r) => r.action === 'unchanged').length;
  out.subProductSupplied = out.rows.filter((r) => r.action !== 'error' && r.subProductStatus === 'supplied').length;
  out.subProductCompleted = out.rows.filter((r) => r.action !== 'error' && r.subProductStatus === 'completed').length;
  out.subProductCheck = out.subProductColumnPresent
    ? `CBS API supplied SubProductName on ${out.subProductSupplied} valid row(s). ${out.subProductCompleted} row(s) had no sub-product name and were completed by the modified CBS mapping.`
    : `SubProductName was not available in this CBS extract. The CBS API was modified to accept SubProductName, and ${out.subProductCompleted} valid row(s) were completed from the CBS catalogue so loan-type filtering still works.`;
  return out;
}

/** Check stored loans against the CBS sub-product name required for loan-type filtering. */
export function verifyCbsSubProducts() {
  const loans = getAll('loans');
  const named = loans.filter((l) => !!resolveSubProduct(l)).length;
  const fromCbs = loans.filter((l) => l.subProductSource === 'CBS' && !!l.subProduct?.trim()).length;
  const completed = loans.filter((l) => l.subProductSource === 'CBS catalogue' || !l.subProduct?.trim()).length;
  return {
    total: loans.length,
    named,
    fromCbs,
    completed,
    column: 'SubProductName',
    available: named === loans.length,
    summary: named === loans.length
      ? `CBS sub-product verification: SubProductName is available for filtering on ${named} of ${loans.length} loan(s). ${fromCbs} name(s) were supplied by CBS. ${completed} name(s) were completed by the modified CBS catalogue mapping where the earlier feed had not stored a sub-product name.`
      : `CBS sub-product verification: SubProductName is available on ${named} of ${loans.length} loan(s). Missing names are completed by the modified CBS catalogue mapping.`,
  };
}

/* ------------------------------------------------------------------ */
/* Apply                                                               */
/* ------------------------------------------------------------------ */
export interface CbsApplyResult {
  record: CbsImport;
  reclassified: number;
}

export function applyCbsImport(v: CbsValidation, source: CbsImport['source']): CbsApplyResult {
  const actor = getActor();
  const errors: CbsImportError[] = v.rows.filter((r) => r.action === 'error').map((r) => ({ row: r.row + 1, accountNo: r.accountNo || '—', message: r.message }));
  v.fileErrors.forEach((m) => errors.unshift({ row: 1, accountNo: '—', message: m }));
  const fileRejected = v.fileErrors.length > 0 || v.validRows === 0;
  let updated = 0;
  let created = 0;
  let reclassified = 0;

  if (!fileRejected) {
    const tag = `CBS import ${v.fileName}`;
    for (const r of v.rows) {
      if (r.action === 'update' && r.loanId && r.patch) {
        const before = getAll('loans').find((l) => l.id === r.loanId);
        const after = updateLoanAndRefreshRelatedData(r.loanId, r.patch, { action: 'CBS_IMPORT', description: `${tag}: ${r.accountNo} updated – ${r.changes.join('; ')}`, dpdSource: 'CBS Import' });
        if (before && after && before.classification !== after.classification) reclassified += 1;
        updated += 1;
      } else if (r.action === 'create' && r.newLoan) {
        createRecord('loans', r.newLoan, { action: 'CBS_IMPORT', description: `${tag}: new account ${r.accountNo} created` });
        created += 1;
      }
    }
  }

  const status: CbsImport['status'] = fileRejected ? 'Failed' : errors.length ? 'Completed with errors' : 'Completed';
  const unchanged = fileRejected ? 0 : v.unchanged;
  const remarks = fileRejected
    ? 'File rejected – no loan was changed.'
    : `${updated} loan(s) updated, ${created} created, ${unchanged} unchanged${reclassified ? `, ${reclassified} reclassified` : ''}.`;
  const record = createRecord(
    'cbs_imports',
    {
      fileName: v.fileName,
      fileSizeKb: v.fileSizeKb,
      uploadedAt: new Date().toISOString(),
      uploadedByName: actor.name,
      source,
      totalRows: v.totalRows,
      validRows: fileRejected ? 0 : v.validRows,
      failedRows: v.failedRows,
      updatedLoans: updated,
      createdLoans: created,
      unchangedLoans: unchanged,
      status,
      errors,
      remarks,
    },
    { silent: true },
  );
  createAuditLog({
    module: 'Loan Monitoring',
    action: fileRejected ? 'CBS_IMPORT_REJECTED' : 'CBS_IMPORT',
    entityType: 'CBS Import',
    entityId: record.id,
    description: `CBS file ${v.fileName}: ${v.totalRows} row(s) – ${v.validRows} valid, ${v.failedRows} failed. ${remarks}`,
    after: { updatedLoans: updated, createdLoans: created, unchangedLoans: unchanged, failedRows: v.failedRows },
  });
  if (!fileRejected) runEarlyWarningScan(`CBS import ${v.fileName}`);
  pushNotification({
    title: fileRejected ? 'CBS file rejected' : 'CBS import completed',
    message: `${v.fileName}: ${remarks}${v.failedRows && !fileRejected ? ` ${v.failedRows} row(s) failed validation.` : ''}`,
    type: fileRejected ? 'Critical' : v.failedRows ? 'Warning' : 'Success',
    route: '/loan-monitoring?tab=history',
    source: 'Loan Monitoring',
  });
  return { record, reclassified };
}

/* ------------------------------------------------------------------ */
/* Sample file                                                         */
/* ------------------------------------------------------------------ */
const roundTo = (n: number, step = 100) => Math.round(n / step) * step;

export function buildSampleCsv(): string {
  const today = todayISO();
  const customers = getAll('customers');
  const custById = new Map(customers.map((c) => [c.id, c]));
  const branchById = new Map(getAll('branches').map((b) => [b.id, b]));
  const live = getAll('loans')
    .filter((l) => isLiveLoan(l) && l.status === 'Active' && l.outstanding > 0 && !l.accountNo.startsWith('CC-'))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const take = 16;
  const stride = Math.max(1, Math.floor(live.length / take));
  const picked = Array.from({ length: Math.min(take, live.length) }, (_, i) => live[i * stride]);

  const rows: (string | number | undefined)[][] = [[...CBS_ALL_COLUMNS]];
  const full = (l: Loan, m: { principal: number; interest: number; penal: number; charges: number; unapplied: number; due?: string; lastPay?: string }) => {
    const c = custById.get(l.customerId);
    rows.push([l.accountNo, c?.cif ?? '', m.principal, m.interest, m.penal, m.charges, m.unapplied, m.due ?? '', m.lastPay ?? l.lastPaymentDate ?? '', l.product, branchById.get(l.branchId)?.code ?? '', l.sanctionAmount, l.disbursementDate, l.maturityDate, l.interestRate, l.tenureMonths, resolveSubProduct(l)]);
  };

  picked.forEach((l, i) => {
    const base = { principal: l.principalOutstanding, interest: l.interest, penal: l.penalInterest, charges: l.charges, unapplied: l.unappliedInterest, due: l.oldestUnpaidDueDate };
    const monthlyInterest = roundTo((l.principalOutstanding * l.interestRate) / 1200, 10);
    switch (i % 6) {
      case 0: {
        // repayment received
        const paid = Math.min(l.principalOutstanding * 0.04, Math.max(l.emi, 50_000));
        const due = l.oldestUnpaidDueDate ? addDays(l.oldestUnpaidDueDate, Math.min(30, Math.max(0, l.dpd - 1))) : undefined;
        full(l, { ...base, principal: Math.max(0, roundTo(l.principalOutstanding - paid)), interest: 0, penal: l.penalInterest ? roundTo(l.penalInterest * 0.5, 10) : 0, due: due && due <= today ? due : undefined, lastPay: addDays(today, -1) });
        break;
      }
      case 1:
        // interest accrual
        full(l, { ...base, interest: roundTo(l.interest + monthlyInterest, 10), penal: l.dpd > 0 ? roundTo(l.penalInterest + l.overdue * 0.002, 10) : l.penalInterest, unapplied: l.unappliedInterest ? roundTo(l.unappliedInterest + monthlyInterest * 0.4, 10) : 0 });
        break;
      case 2:
        // untouched
        full(l, base);
        break;
      case 3:
        // slips further into delinquency (or a regular account misses an installment)
        full(l, { ...base, due: l.oldestUnpaidDueDate ? addDays(l.oldestUnpaidDueDate, -20) : addDays(today, -38), interest: roundTo(l.interest + monthlyInterest, 10), penal: roundTo(l.penalInterest + l.principalOutstanding * 0.001, 10) });
        break;
      case 4:
        // regularised – overdue cleared
        full(l, { ...base, interest: 0, penal: 0, charges: 0, due: undefined, lastPay: addDays(today, -1) });
        break;
      default:
        // charges posted
        full(l, { ...base, charges: l.charges + 2_500, unapplied: l.unappliedInterest ? l.unappliedInterest : roundTo(monthlyInterest * 0.5, 10) });
    }
  });

  // two new accounts for existing customers
  const taken = new Set(getAll('loans').map((l) => l.accountNo.toUpperCase()));
  const newCustomers = [customers[1], customers[Math.min(customers.length - 1, 12)]].filter(Boolean);
  newCustomers.forEach((c, k) => {
    let n = 7701 + k * 13;
    let acc = `1099-${n}-${70010 + k}`;
    while (taken.has(acc)) acc = `1099-${(n += 1)}-${70010 + k}`;
    const br = branchById.get(c.branchId);
    const sanction = k === 0 ? 45_00_000 : 18_00_000;
    const product = getAll('lookups').find((l) => l.type === 'Loan Product' && l.status === 'Active')?.label ?? 'Term Loan';
    // second new account leaves SubProductName blank so verification can show the modified CBS mapping
    rows.push([acc, c.cif, roundTo(sanction * 0.94), roundTo(sanction * 0.004), 0, 0, 0, '', addDays(today, -2), product, br?.code ?? '', sanction, addDays(today, -75), addDays(today, 365 * 3), 12.5, 36, k === 0 ? assignSubProduct(product, acc) : '']);
  });

  // two deliberately invalid rows so the validation report has something to show
  const bad = live[1] ?? live[0];
  if (bad) {
    rows.push([bad.accountNo.replace(/\d$/, '0'), 'CIF-0000000', 1_200_000, 0, 0, 0, 0, '', '', bad.product, '', '', '', '', '', '', resolveSubProduct(bad)]);
    const other = live[2] ?? bad;
    rows.push([other.accountNo, custById.get(other.customerId)?.cif ?? '', -250_000, 0, 0, 0, 0, 'not-a-date', '', other.product, '', '', '', '', '', '', resolveSubProduct(other)]);
  }
  return toCsv(rows);
}

/** Downloadable CSV of the validation errors of an import. */
export function errorsToCsv(errors: CbsImportError[]): string {
  return toCsv([['Row', 'AccountNo', 'Error'], ...errors.map((e) => [e.row, e.accountNo, e.message])]);
}
