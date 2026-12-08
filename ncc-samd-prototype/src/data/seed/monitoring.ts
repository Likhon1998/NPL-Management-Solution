/**
 * Seed data for the Loan Monitoring module: DPD history (month-end snapshots), early warning alerts and CBS import history.
 * Everything is derived from the already-seeded loans / recoveries so the history agrees with the current balances.
 */
import type { CallLog, CbsImport, Collateral, DpdSnapshot, EarlyWarning, Loan, Ptp, Recovery, User, Visit, WriteOff } from '../../types';
import { classifyDpd, DEFAULT_THRESHOLDS } from '../../utils/classification';
import { addDays, addMonths, daysBetween } from '../../utils/format';
import { EARLY_WARNING_RULES, evaluateLoanWarnings } from '../../services/earlyWarnings';
import { baseOn, TODAY } from './base';
import { createRng } from './rng';

/** Last `n` completed month-ends, oldest first. */
export function lastMonthEnds(n: number, today: string = TODAY): string[] {
  const first = `${today.slice(0, 8)}01`;
  const out: string[] = [];
  for (let k = n; k >= 1; k--) out.push(addDays(addMonths(first, -(k - 1)), -1));
  return out;
}

export function buildDpdHistory(loans: Loan[], recoveries: Recovery[], writeOffs: WriteOff[]): DpdSnapshot[] {
  const ends = lastMonthEnds(12);
  const recsByLoan = new Map<string, Recovery[]>();
  recoveries.forEach((r) => {
    const a = recsByLoan.get(r.loanId);
    if (a) a.push(r);
    else recsByLoan.set(r.loanId, [r]);
  });
  const woDate = new Map(writeOffs.filter((w) => w.status === 'Written Off').map((w) => [w.loanId, w.approvalDate ?? w.proposedDate]));

  const out: DpdSnapshot[] = [];
  let n = 0;
  const push = (loanId: string, date: string, dpd: number, outstanding: number, overdue: number, source: DpdSnapshot['source']) => {
    n += 1;
    out.push({ ...baseOn('dpd_history', n, date, 'SYSTEM', 1), loanId, snapshotDate: date, dpd, classification: classifyDpd(dpd, DEFAULT_THRESHOLDS), outstanding: Math.round(outstanding), overdue: Math.round(overdue), source });
  };

  loans.forEach((loan) => {
    const recs = (recsByLoan.get(loan.id) ?? []).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
    const terminal = loan.status === 'Written Off' || loan.status === 'Settled' || loan.status === 'Closed';
    const cutoff = loan.status === 'Written Off' ? woDate.get(loan.id) ?? recs[recs.length - 1]?.date : terminal ? recs[recs.length - 1]?.date : undefined;
    for (const m of ends) {
      if (m < loan.disbursementDate) continue;
      if (cutoff && m >= cutoff) break;
      const after = recs.filter((r) => r.date > m);
      const sumAfter = after.reduce((s, r) => s + r.amount, 0);
      const oldest = after.length ? after[0].allocation?.prev.oldestUnpaidDueDate : loan.oldestUnpaidDueDate;
      const dpd = oldest ? Math.max(0, daysBetween(oldest, m)) : 0;
      const outstanding = loan.outstanding + sumAfter;
      const overdue = dpd > 0 ? Math.min(outstanding, loan.overdue + sumAfter) : 0;
      push(loan.id, m, dpd, outstanding, overdue, 'Month-end');
    }
    if (cutoff) push(loan.id, cutoff, 0, 0, 0, 'Payment'); // leaves the live book
    else push(loan.id, TODAY, loan.dpd, loan.outstanding, loan.overdue, 'Daily sync');
  });
  return out;
}

export interface WarningSeedInput {
  loans: Loan[];
  ptps: Ptp[];
  collaterals: Collateral[];
  recoveries: Recovery[];
  visits: Visit[];
  calls: CallLog[];
  history: DpdSnapshot[];
  supervisorIds: string[];
}

export function buildEarlyWarnings(i: WarningSeedInput): EarlyWarning[] {
  const rng = createRng(4242);
  const out: EarlyWarning[] = [];
  i.loans.forEach((loan) => {
    const hits = evaluateLoanWarnings(loan, { today: TODAY, ptps: i.ptps, collaterals: i.collaterals, recoveries: i.recoveries, visits: i.visits, calls: i.calls, history: i.history });
    hits.forEach((h) => {
      const n = out.length + 1;
      const age = rng.int(0, 14);
      const raisedOn = addDays(TODAY, -age);
      const ack = n % 6 === 0 && i.supervisorIds.length > 0;
      out.push({
        ...baseOn('early_warnings', n, raisedOn, 'SYSTEM', 6),
        loanId: loan.id,
        ruleCode: h.ruleCode,
        ruleName: h.ruleName,
        severity: h.severity,
        message: h.message,
        raisedOn,
        status: ack ? 'Acknowledged' : 'Open',
        acknowledgedBy: ack ? i.supervisorIds[n % i.supervisorIds.length] : undefined,
        acknowledgedAt: ack ? new Date(`${addDays(raisedOn, Math.min(age, 1))}T11:30:00`).toISOString() : undefined,
        remarks: ack ? 'Noted – RM instructed to follow up this week.' : undefined,
      });
    });
  });
  return out;
}

export function buildCbsImports(loans: Loan[], users: User[]): CbsImport[] {
  const rng = createRng(777);
  const uploader = users.find((u) => u.username === 'recovery.head')?.name ?? users[0].name;
  const defs: { daysAgo: number; fail: number; source: CbsImport['source']; rows: number }[] = [
    { daysAgo: 1, fail: 2, source: 'Scheduled feed (simulated)', rows: loans.length },
    { daysAgo: 8, fail: 0, source: 'Scheduled feed (simulated)', rows: loans.length },
    { daysAgo: 15, fail: 3, source: 'Scheduled feed (simulated)', rows: loans.length - 4 },
    { daysAgo: 22, fail: 1, source: 'Manual upload', rows: 48 },
    { daysAgo: 29, fail: 0, source: 'Scheduled feed (simulated)', rows: loans.length - 9 },
  ];
  const MSGS = ['CIF does not match the borrower on the loan register', 'principal_outstanding is not a valid number', 'Account is Written Off – CBS update not applied', 'overdue_since is in the future', 'Duplicate account number in file'];
  return defs.map((d, k) => {
    const date = addDays(TODAY, -d.daysAgo);
    const errors = Array.from({ length: d.fail }, (_, e) => {
      const l = loans[rng.int(0, loans.length - 1)];
      return { row: rng.int(2, d.rows + 1), accountNo: l.accountNo, message: MSGS[(k + e) % MSGS.length] };
    });
    const valid = d.rows - d.fail;
    const updated = Math.round(valid * (d.source === 'Manual upload' ? 0.9 : 0.78));
    return {
      ...baseOn('cbs_imports', k + 1, date, 'SYSTEM', 7),
      fileName: `CBS_LOAN_BALANCE_${date.replace(/-/g, '')}.csv`,
      fileSizeKb: Math.max(6, Math.round(d.rows * 0.31)),
      uploadedAt: new Date(`${date}T07:${String(10 + k * 7).padStart(2, '0')}:00`).toISOString(),
      uploadedByName: d.source === 'Manual upload' ? uploader : 'CBS Feed Service (simulated)',
      source: d.source,
      totalRows: d.rows,
      validRows: valid,
      failedRows: d.fail,
      updatedLoans: updated,
      createdLoans: 0,
      unchangedLoans: valid - updated,
      status: d.fail > 0 ? ('Completed with errors' as const) : ('Completed' as const),
      errors,
      remarks: d.source === 'Manual upload' ? 'Branch correction file uploaded by.' : 'Nightly balance & DPD feed from the core banking system (simulated).',
    };
  });
}

export const RULE_CODES = EARLY_WARNING_RULES.map((r) => r.code);
