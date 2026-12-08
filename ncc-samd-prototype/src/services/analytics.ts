import type { Branch, Loan, Ptp, Recovery, RecoveryManager, Visit } from '../types';
import { AGEING_BUCKETS, ageingBucket, CLASSIFICATIONS, CLASSIFICATION_COLORS } from '../utils/classification';
import { addMonths, monthKey, monthLabel, todayISO } from '../utils/format';
import { getProvisionRate, isLiveLoan } from './derived';
import { calculateRMPerformance, type RmPerformance } from './business';

export function portfolioSummary(loans: Loan[]) {
  const live = loans.filter(isLiveLoan);
  const outstanding = live.reduce((s, l) => s + l.outstanding, 0);
  const overdue = live.reduce((s, l) => s + l.overdue, 0);
  const classified = live.filter((l) => ['Sub-Standard', 'Doubtful', 'Bad/Loss'].includes(l.classification));
  const nplOutstanding = classified.reduce((s, l) => s + l.outstanding, 0);
  const provision = live.reduce((s, l) => s + (l.outstanding * getProvisionRate(l.classification)) / 100, 0);
  return {
    liveCount: live.length,
    outstanding,
    overdue,
    classifiedCount: classified.length,
    nplOutstanding,
    nplRatio: outstanding ? (nplOutstanding / outstanding) * 100 : 0,
    provision,
    avgDpd: live.length ? Math.round(live.reduce((s, l) => s + l.dpd, 0) / live.length) : 0,
  };
}

export function classificationDistribution(loans: Loan[]) {
  const live = loans.filter(isLiveLoan);
  return CLASSIFICATIONS.map((c) => ({
    name: c,
    value: live.filter((l) => l.classification === c).reduce((s, l) => s + l.outstanding, 0),
    count: live.filter((l) => l.classification === c).length,
    color: CLASSIFICATION_COLORS[c],
  }));
}

export function ageingDistribution(loans: Loan[]) {
  const live = loans.filter(isLiveLoan);
  return AGEING_BUCKETS.map((b) => ({
    bucket: b,
    outstanding: live.filter((l) => ageingBucket(l.dpd) === b).reduce((s, l) => s + l.outstanding, 0),
    count: live.filter((l) => ageingBucket(l.dpd) === b).length,
  }));
}

export function branchWise(loans: Loan[], branches: Branch[]) {
  const live = loans.filter(isLiveLoan);
  return branches
    .map((b) => {
      const mine = live.filter((l) => l.branchId === b.id);
      const classified = mine.filter((l) => ['Sub-Standard', 'Doubtful', 'Bad/Loss'].includes(l.classification));
      return {
        branch: b.name.replace(' Corporate', '').replace(' Zindabazar', ''),
        branchId: b.id,
        outstanding: mine.reduce((s, l) => s + l.outstanding, 0),
        classified: classified.reduce((s, l) => s + l.outstanding, 0),
        regular: mine.reduce((s, l) => s + l.outstanding, 0) - classified.reduce((s, l) => s + l.outstanding, 0),
        count: mine.length,
      };
    })
    .filter((b) => b.count > 0)
    .sort((a, b) => b.outstanding - a.outstanding);
}

export function lastMonths(n: number): string[] {
  const today = todayISO();
  const keys: string[] = [];
  for (let i = n - 1; i >= 0; i--) keys.push(monthKey(addMonths(today.slice(0, 8) + '01', -i)));
  return keys;
}

export function monthlyRecovery(recoveries: Recovery[], months = 6, monthlyTarget = 0) {
  return lastMonths(months).map((k) => ({
    month: monthLabel(k),
    key: k,
    recovered: recoveries.filter((r) => monthKey(r.date) === k).reduce((s, r) => s + r.amount, 0),
    target: monthlyTarget,
  }));
}

export type RmStats = RmPerformance;

/** RM performance for a given YYYY-MM month key (or all time when null). Delegates to the central business rule. */
export function rmStats(rms: RecoveryManager[], loans: Loan[], recoveries: Recovery[], ptps: Ptp[], visits: Visit[], month: string | null): RmStats[] {
  return rms.map((rm) => calculateRMPerformance(rm, { loans, recoveries, ptps, visits }, month));
}