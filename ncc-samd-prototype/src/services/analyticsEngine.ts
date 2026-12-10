/**
 * Scope dashboards (Head Office / Regional Office / Branch): collection vs target with variance, recovery effectiveness,
 * legal progress and a comparison of the units one level below the scope. PURE – built on computeDashboard().
 *
 *  - Variance = collected − target. Target = sum of the Recovery Managers' monthly targets in scope × months in the period
 *    (prorated by the dashboard engine when product / segment / size / class / DPD filters are active).
 *  - Recovery effectiveness = collected ÷ (collected + overdue still outstanding).
 */
import type { LegalCase, Loan, Recovery } from '../types';
import { ageingBucket } from '../utils/classification';
import { loanSizeBand } from '../utils/loanSize';
import { addDays } from '../utils/format';
import { computeDashboard, matchesBorrowerFilter, type DashboardResult, type MonitoringData, type PortfolioFilters } from './monitoring';
import { matchesSubProduct } from '../utils/subProduct';
import { CASE_STAGES, isOpenCase } from './legalEngine';

export type Scope = 'head' | 'region' | 'branch';

export interface UnitRow {
  id: string;
  name: string;
  accounts: number;
  outstanding: number;
  nplOutstanding: number;
  nplRatio: number;
  smaCount: number;
  overdue: number;
  collected: number;
  target: number;
  variance: number;
  achievement: number;
  openCases: number;
}

export interface ScopeInsights {
  collected: number;
  target: number;
  variance: number;
  achievement: number;
  effectiveness: number;
  monthly: { month: string; recovered: number; target: number; variance: number; achievement: number }[];
  bySource: { name: string; value: number }[];
  legal: {
    open: number;
    onHold: number;
    claim: number;
    filedInPeriod: number;
    hearingsNext7: number;
    overdueHearings: number;
    nplUnderLegalPct: number;
    byStage: { stage: string; count: number; claim: number }[];
  };
  unitLabel: string;
  units: UnitRow[];
}

const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0);
const pct = (a: number, b: number) => (b ? (a / b) * 100 : 0);

function loanInScope(data: MonitoringData, f: PortfolioFilters) {
  const cust = new Map(data.customers.map((c) => [c.id, c]));
  const br = new Map(data.branches.map((b) => [b.id, b]));
  return (l: Loan) => {
    if (f.regionId && br.get(l.branchId)?.regionId !== f.regionId) return false;
    if (f.branchId && l.branchId !== f.branchId) return false;
    if (f.product && l.product !== f.product) return false;
    if (f.subProduct && !matchesSubProduct(l, f.subProduct)) return false;
    if (!matchesBorrowerFilter(f.borrowerType, cust.get(l.customerId)?.borrowerType)) return false;
    if (f.loanSize && loanSizeBand(l.sanctionAmount) !== f.loanSize) return false;
    if (f.rmId && l.rmId !== f.rmId) return false;
    if (f.classification && l.classification !== f.classification) return false;
    if (f.dpdBucket && ageingBucket(l.dpd) !== f.dpdBucket) return false;
    return true;
  };
}

function totals(d: DashboardResult) {
  const collected = sum(d.monthly, (m) => m.recovered);
  const target = sum(d.monthly, (m) => m.target);
  return { collected, target };
}

export function computeScopeInsights(data: MonitoringData, f: PortfolioFilters, today: string, d: DashboardResult, scope: Scope): ScopeInsights {
  const inScope = loanInScope(data, f);
  const loans = data.loans.filter(inScope);
  const ids = new Set(loans.map((l) => l.id));
  const { collected, target } = totals(d);
  const inRange = (x: string) => (!f.from || x.slice(0, 10) >= f.from) && (!f.to || x.slice(0, 10) <= f.to);
  const recs: Recovery[] = data.recoveries.filter((r) => ids.has(r.loanId) && (!f.from && !f.to ? d.window.months.includes(r.date.slice(0, 7)) : inRange(r.date)));
  const sources = new Map<string, number>();
  recs.forEach((r) => sources.set(r.source ?? 'Collection', (sources.get(r.source ?? 'Collection') ?? 0) + r.amount));

  const cases: LegalCase[] = data.legal.filter((c) => ids.has(c.loanId));
  const open = cases.filter(isOpenCase);
  const nplRows = d.rows.filter((r) => ['Sub-Standard', 'Doubtful', 'Bad/Loss'].includes(r.classification));
  const legalLoans = new Set(open.map((c) => c.loanId));
  const horizon = addDays(today, 7);

  const childFilters = (): { id: string; name: string; f: PortfolioFilters }[] => {
    if (scope === 'head' && !f.regionId) return [...new Set(data.branches.map((b) => b.regionId))].map((id) => ({ id, name: id, f: { ...f, regionId: id, branchId: '', rmId: '' } }));
    if (scope !== 'branch' && !f.branchId) return data.branches.filter((b) => !f.regionId || b.regionId === f.regionId).map((b) => ({ id: b.id, name: b.name.replace(' Corporate', ''), f: { ...f, branchId: b.id, rmId: '' } }));
    return data.rms.filter((r) => r.status === 'Active' && (!f.branchId || r.branchId === f.branchId) && (!f.regionId || r.regionId === f.regionId)).map((r) => ({ id: r.id, name: r.name, f: { ...f, rmId: r.id } }));
  };
  const units: UnitRow[] = childFilters()
    .map((u) => {
      const cd = computeDashboard(data, u.f, today);
      const t = totals(cd);
      const ls = new Set(data.loans.filter(loanInScope(data, u.f)).map((l) => l.id));
      return { id: u.id, name: u.name, accounts: cd.kpi.accounts, outstanding: cd.kpi.outstanding, nplOutstanding: cd.kpi.npl.outstanding, nplRatio: cd.kpi.nplRatio, smaCount: cd.kpi.sma.count, overdue: cd.kpi.overdue, collected: t.collected, target: t.target, variance: t.collected - t.target, achievement: pct(t.collected, t.target), openCases: data.legal.filter((c) => ls.has(c.loanId) && isOpenCase(c)).length };
    })
    .filter((u) => u.accounts > 0 || u.collected > 0 || u.target > 0);
  // region names are resolved by the caller (the engine only knows ids)
  return {
    collected,
    target,
    variance: collected - target,
    achievement: pct(collected, target),
    effectiveness: pct(collected, collected + d.kpi.overdue),
    monthly: d.monthly.map((m) => ({ month: m.month, recovered: m.recovered, target: m.target, variance: m.recovered - m.target, achievement: m.achievementPct })),
    bySource: [...sources.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    legal: {
      open: cases.filter((c) => c.status === 'Open').length,
      onHold: cases.filter((c) => c.status === 'On Hold').length,
      claim: sum(open, (c) => c.claimAmount),
      filedInPeriod: cases.filter((c) => (!f.from && !f.to) || inRange(c.filingDate)).length,
      hearingsNext7: open.filter((c) => c.status === 'Open' && c.nextHearingDate && c.nextHearingDate >= today && c.nextHearingDate <= horizon).length,
      overdueHearings: open.filter((c) => c.status === 'Open' && c.nextHearingDate && c.nextHearingDate < today).length,
      nplUnderLegalPct: pct(sum(nplRows.filter((r) => legalLoans.has(r.loan.id)), (r) => r.outstanding), sum(nplRows, (r) => r.outstanding)),
      byStage: CASE_STAGES.map((stage) => ({ stage, count: open.filter((c) => c.stage === stage).length, claim: sum(open.filter((c) => c.stage === stage), (c) => c.claimAmount) })),
    },
    unitLabel: scope === 'head' && !f.regionId ? 'Region' : scope !== 'branch' && !f.branchId ? 'Branch' : 'Recovery Manager',
    units,
  };
}
