/**
 * Module 10 — Customer Collateral Security engine (PURE).
 * Enriched security register rows, 60/90-day insurance expiry dashboard,
 * valuation tracking & security dashboard summaries.
 */
import type {
  Collateral,
  CollateralValuation,
  Customer,
  Loan,
} from '../types';
import { addMonths, daysBetween } from '../utils/format';
import { isLiveLoan } from './derived';

export type InsuranceStatus =
  | 'Active'
  | 'Expiring (≤60d)'
  | 'Expiring (61–90d)'
  | 'Expired'
  | 'Not insured';

export const INSURANCE_STATUSES: InsuranceStatus[] = [
  'Expired',
  'Expiring (≤60d)',
  'Expiring (61–90d)',
  'Active',
  'Not insured',
];

export function classifyInsurance(
  c: Pick<Collateral, 'insuranceExpiry'>,
  today: string,
): { status: InsuranceStatus; daysLeft?: number } {
  if (!c.insuranceExpiry) return { status: 'Not insured' };
  const daysLeft = daysBetween(today, c.insuranceExpiry);
  if (daysLeft < 0) return { status: 'Expired', daysLeft };
  if (daysLeft <= 60) return { status: 'Expiring (≤60d)', daysLeft };
  if (daysLeft <= 90) return { status: 'Expiring (61–90d)', daysLeft };
  return { status: 'Active', daysLeft };
}

export interface SecurityRow {
  collateral: Collateral;
  loan?: Loan;
  customer?: Customer;
  securityId: string;
  cif: string;
  customerName: string;
  accountNo: string;
  firstMarketValue: number;
  firstValuationDate: string;
  presentMarketValue: number;
  forcedSaleValue: number;
  valuationDate: string;
  valuationVendor: string;
  valuationCount: number;
  nextValuationDate: string;
  valuationDue: boolean;
  insuranceStatus: InsuranceStatus;
  daysToExpiry?: number;
  valuations: CollateralValuation[];
  valueChangePct: number;
}

export function buildSecurityRows(
  collaterals: Collateral[],
  loans: Loan[],
  customers: Customer[],
  valuations: CollateralValuation[],
  today: string,
  valuationValidityMonths = 36,
): SecurityRow[] {
  const loanMap = new Map(loans.map((l) => [l.id, l]));
  const custMap = new Map(customers.map((c) => [c.id, c]));
  const valMap = new Map<string, CollateralValuation[]>();
  for (const v of valuations) {
    const arr = valMap.get(v.collateralId);
    if (arr) arr.push(v);
    else valMap.set(v.collateralId, [v]);
  }
  valMap.forEach((arr) => arr.sort((a, b) => b.valuationNo - a.valuationNo || (a.valuationDate < b.valuationDate ? 1 : -1)));

  return collaterals.map((c) => {
    const loan = loanMap.get(c.loanId);
    const customer = loan ? custMap.get(loan.customerId) : undefined;
    const myVals = valMap.get(c.id) ?? [];
    const firstVal = myVals[myVals.length - 1];
    const firstMarketValue = c.firstMarketValue ?? firstVal?.marketValue ?? c.marketValue;
    const firstValuationDate = c.firstValuationDate ?? firstVal?.valuationDate ?? c.valuationDate;
    const nextValuationDate = c.nextValuationDate ?? addMonths(c.valuationDate, valuationValidityMonths);
    const valuationCount = Math.max(c.valuationCount ?? 1, myVals.length || 1);
    const ins = classifyInsurance(c, today);
    const valueChangePct =
      firstMarketValue > 0 ? Math.round(((c.marketValue - firstMarketValue) / firstMarketValue) * 1000) / 10 : 0;

    return {
      collateral: c,
      loan,
      customer,
      securityId: c.id,
      cif: customer?.cif ?? '—',
      customerName: customer?.name ?? c.ownerName,
      accountNo: loan?.accountNo ?? c.loanId,
      firstMarketValue,
      firstValuationDate,
      presentMarketValue: c.marketValue,
      forcedSaleValue: c.forcedSaleValue,
      valuationDate: c.valuationDate,
      valuationVendor: c.valuer,
      valuationCount,
      nextValuationDate,
      valuationDue: c.status === 'Held' && nextValuationDate <= today,
      insuranceStatus: ins.status,
      daysToExpiry: ins.daysLeft,
      valuations: myVals,
      valueChangePct,
    };
  });
}

export interface SecurityDashboardSummary {
  totalSecurities: number;
  heldSecurities: number;
  totalPresentMarketValue: number;
  totalForcedSaleValue: number;
  portfolioCoverPct: number;
  activeInsuranceCount: number;
  expiring60Count: number;
  expiring90Count: number;
  expiredInsuranceCount: number;
  uninsuredCount: number;
  revaluationDueCount: number;
  bySecurityType: { type: string; count: number; marketValue: number; fsv: number }[];
  insuranceBreakdown: { name: string; value: number; color: string }[];
  coverageBands: { name: string; value: number; color: string }[];
  shortfalls: { name: string; shortfall: number }[];
}

export function summarizeSecurityDashboard(
  rows: SecurityRow[],
  loans: Loan[],
): SecurityDashboardSummary {
  const held = rows.filter((r) => r.collateral.status === 'Held');
  const totalPresentMarketValue = held.reduce((s, r) => s + r.presentMarketValue, 0);
  const totalForcedSaleValue = held.reduce((s, r) => s + r.forcedSaleValue, 0);

  const liveLoans = loans.filter(isLiveLoan);
  const exposure = liveLoans.reduce((s, l) => s + l.outstanding, 0);
  const portfolioCoverPct = exposure > 0 ? Math.round((totalForcedSaleValue / exposure) * 100) : 0;

  const heldOrAuction = rows.filter((r) => r.collateral.status === 'Held' || r.collateral.status === 'Under Auction');
  const activeInsuranceCount = heldOrAuction.filter((r) => r.insuranceStatus === 'Active').length;
  const expiring60Count = heldOrAuction.filter((r) => r.insuranceStatus === 'Expiring (≤60d)').length;
  const expiring61to90Count = heldOrAuction.filter((r) => r.insuranceStatus === 'Expiring (61–90d)').length;
  const expiring90Count = expiring60Count + expiring61to90Count;
  const expiredInsuranceCount = heldOrAuction.filter((r) => r.insuranceStatus === 'Expired').length;
  const uninsuredCount = heldOrAuction.filter((r) => r.insuranceStatus === 'Not insured').length;
  const revaluationDueCount = held.filter((r) => r.valuationDue).length;

  const byTypeMap = new Map<string, { type: string; count: number; marketValue: number; fsv: number }>();
  for (const r of held) {
    const t = r.collateral.type;
    const cur = byTypeMap.get(t) ?? { type: t, count: 0, marketValue: 0, fsv: 0 };
    cur.count += 1;
    cur.marketValue += r.presentMarketValue;
    cur.fsv += r.forcedSaleValue;
    byTypeMap.set(t, cur);
  }
  const bySecurityType = [...byTypeMap.values()].sort((a, b) => b.marketValue - a.marketValue);

  const insuranceBreakdown = [
    { name: 'Active (>90d)', value: activeInsuranceCount, color: '#10b981' },
    { name: 'Expiring ≤60d', value: expiring60Count, color: '#f59e0b' },
    { name: 'Expiring 61–90d', value: expiring61to90Count, color: '#0ea5e9' },
    { name: 'Expired', value: expiredInsuranceCount, color: '#ef4444' },
    { name: 'Not insured', value: uninsuredCount, color: '#94a3b8' },
  ].filter((x) => x.value > 0);

  const loanCoverage = liveLoans.map((l) => {
    const fsv = held.filter((r) => r.collateral.loanId === l.id).reduce((s, r) => s + r.forcedSaleValue, 0);
    return { loan: l, fsv, ratio: l.outstanding > 0 ? fsv / l.outstanding : 0, secured: held.some((r) => r.collateral.loanId === l.id) };
  });

  const coverageBands = [
    { name: 'Unsecured', value: loanCoverage.filter((c) => !c.secured).length, color: '#94a3b8' },
    { name: 'Under-secured (<100%)', value: loanCoverage.filter((c) => c.secured && c.ratio < 1).length, color: '#ef4444' },
    { name: 'Adequate (100–150%)', value: loanCoverage.filter((c) => c.secured && c.ratio >= 1 && c.ratio < 1.5).length, color: '#f59e0b' },
    { name: 'Well-secured (>150%)', value: loanCoverage.filter((c) => c.secured && c.ratio >= 1.5).length, color: '#10b981' },
  ].filter((b) => b.value > 0);

  const shortfalls = loanCoverage
    .filter((c) => c.secured && c.ratio < 1)
    .map((c) => ({ name: c.loan.accountNo.slice(-9), shortfall: c.loan.outstanding - c.fsv }))
    .sort((a, b) => b.shortfall - a.shortfall)
    .slice(0, 8);

  return {
    totalSecurities: rows.length,
    heldSecurities: held.length,
    totalPresentMarketValue,
    totalForcedSaleValue,
    portfolioCoverPct,
    activeInsuranceCount,
    expiring60Count,
    expiring90Count,
    expiredInsuranceCount,
    uninsuredCount,
    revaluationDueCount,
    bySecurityType,
    insuranceBreakdown,
    coverageBands,
    shortfalls,
  };
}
