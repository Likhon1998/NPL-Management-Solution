import type { Loan } from '../types';
import { getAll, getItem } from './storage';
import { updateLoanAndRefreshRelatedData } from './loanService';

export interface LoanLinks {
  total: number;
  details: { label: string; count: number }[];
}

/** Count records in other modules that reference the loan (used for safe-delete guards & drawers). */
export function getLoanLinks(loanId: string): LoanLinks {
  const defs: [string, number][] = [
    ['PTPs', getAll('ptps').filter((x) => x.loanId === loanId).length],
    ['Calls', getAll('calls').filter((x) => x.loanId === loanId).length],
    ['Field visits', getAll('visits').filter((x) => x.loanId === loanId).length],
    ['Recoveries', getAll('recoveries').filter((x) => x.loanId === loanId).length],
    ['Legal cases', getAll('legal_cases').filter((x) => x.loanId === loanId).length],
    ['Legal notices', getAll('legal_notices').filter((x) => x.loanId === loanId).length],
    ['Collaterals', getAll('collaterals').filter((x) => x.loanId === loanId).length],
    ['Restructurings', getAll('restructurings').filter((x) => x.loanId === loanId).length],
    ['Settlements', getAll('settlements').filter((x) => x.loanId === loanId).length],
    ['Write-offs', getAll('write_offs').filter((x) => x.loanId === loanId).length],
    ['Documents', getAll('documents').filter((x) => x.loanId === loanId).length],
    ['Reminders', getAll('reminders').filter((x) => x.loanId === loanId).length],
    ['Communication logs', getAll('comm_logs').filter((x) => x.loanId === loanId).length],
  ];
  const details = defs.filter((d) => d[1] > 0).map(([label, count]) => ({ label, count }));
  return { total: details.reduce((s, d) => s + d.count, 0), details };
}

export function loanDeleteGuard(loanId: string): string | undefined {
  const links = getLoanLinks(loanId);
  if (links.total === 0) return undefined;
  return `This loan has ${links.total} linked record(s) (${links.details.map((d) => `${d.count} ${d.label.toLowerCase()}`).join(', ')}). Remove them first.`;
}

/** Recalculate DPD / classification of one loan (date based) and refresh related data. Returns true when the classification changed. */
export function reclassify(loan: Loan, opts?: { system?: boolean }): boolean {
  const before = getItem('loans', loan.id) ?? loan;
  const after = updateLoanAndRefreshRelatedData(loan.id, {}, { system: opts?.system, action: 'RECLASSIFY', description: `Loan ${loan.accountNo} re-evaluated (DPD ${loan.dpd})` });
  return !!after && after.classification !== before.classification;
}

export { applyRecoveryEffect } from './loanService';
