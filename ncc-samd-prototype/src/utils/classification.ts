import type { LoanClassification } from '../types';

export interface ClassificationThresholds {
  sma: number;
  subStandard: number;
  doubtful: number;
  badLoss: number;
}

export const DEFAULT_THRESHOLDS: ClassificationThresholds = { sma: 30, subStandard: 90, doubtful: 180, badLoss: 270 };

/** classification by days-past-due. Thresholds are configurable under Global Parameters. */
export function classifyDpd(dpd: number, t: ClassificationThresholds = DEFAULT_THRESHOLDS): LoanClassification {
  if (dpd >= t.badLoss) return 'Bad/Loss';
  if (dpd >= t.doubtful) return 'Doubtful';
  if (dpd >= t.subStandard) return 'Sub-Standard';
  if (dpd >= t.sma) return 'SMA';
  return 'Standard';
}

export const CLASSIFICATIONS: LoanClassification[] = ['Standard', 'SMA', 'Sub-Standard', 'Doubtful', 'Bad/Loss'];

export const CLASSIFICATION_COLORS: Record<LoanClassification, string> = {
  Standard: '#16a34a',
  SMA: '#f59e0b',
  'Sub-Standard': '#f97316',
  Doubtful: '#ef4444',
  'Bad/Loss': '#7f1d1d',
};

export function ageingBucket(dpd: number): string {
  if (dpd < 30) return '0-29';
  if (dpd < 90) return '30-89';
  if (dpd < 180) return '90-179';
  if (dpd < 270) return '180-269';
  return '270+';
}

export const AGEING_BUCKETS = ['0-29', '30-89', '90-179', '180-269', '270+'];
