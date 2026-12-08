import type { Loan } from '../types';
import { getAll } from './storage';
import { DEFAULT_THRESHOLDS, type ClassificationThresholds } from '../utils/classification';

/** Loans that are still on the books for recovery (not settled / closed / written off). */
export function isLiveLoan(l: Loan): boolean {
  return l.status === 'Active' || l.status === 'Rescheduled' || l.status === 'In Litigation';
}

export function isClassified(l: Loan): boolean {
  return l.classification !== 'Standard' && l.classification !== 'SMA';
}

export function getParamValue(code: string, fallback: string): string {
  const p = getAll('parameters').find((x) => x.code === code && x.status === 'Active');
  return p ? p.value : fallback;
}

export function getParamNumber(code: string, fallback: number): number {
  const n = Number(getParamValue(code, String(fallback)));
  return Number.isFinite(n) ? n : fallback;
}

/** Classification thresholds as configured in Global Parameters. */
export function getThresholds(): ClassificationThresholds {
  return {
    sma: getParamNumber('CLS_SMA_DPD', DEFAULT_THRESHOLDS.sma),
    subStandard: getParamNumber('CLS_SS_DPD', DEFAULT_THRESHOLDS.subStandard),
    doubtful: getParamNumber('CLS_DF_DPD', DEFAULT_THRESHOLDS.doubtful),
    badLoss: getParamNumber('CLS_BL_DPD', DEFAULT_THRESHOLDS.badLoss),
  };
}

export function getProvisionRate(classification: Loan['classification']): number {
  const map: Record<Loan['classification'], [string, number]> = {
    Standard: ['PROV_STD', 1],
    SMA: ['PROV_SMA', 5],
    'Sub-Standard': ['PROV_SS', 20],
    Doubtful: ['PROV_DF', 50],
    'Bad/Loss': ['PROV_BL', 100],
  };
  const [code, def] = map[classification];
  return getParamNumber(code, def);
}

/** Simple explainable risk score (0-100) used by the simulated "AI" insights. */
export function riskScore(l: Loan, brokenPtps: number, collateralCover: number): number {
  let s = Math.min(55, l.dpd / 6);
  s += Math.min(20, brokenPtps * 8);
  if (collateralCover < 1) s += 15;
  else if (collateralCover < 1.5) s += 6;
  s += l.overdue / Math.max(1, l.outstanding) > 0.5 ? 10 : 0;
  return Math.max(1, Math.min(99, Math.round(s)));
}
