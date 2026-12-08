import { useMemo } from 'react';
import { useCollection } from './useData';
import { buildLinkedIndex, computeDashboard, type DashboardResult, type MonitoringData, type PortfolioFilters } from '../services/monitoring';
import { computeScopeInsights, type Scope } from '../services/analyticsEngine';
import { todayISO } from '../utils/format';

/** Live view of every collection the dashboards read. Re-renders when any of them changes. */
export function useMonitoringData(): MonitoringData {
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const branches = useCollection('branches');
  const rms = useCollection('rms');
  const recoveries = useCollection('recoveries');
  const ptps = useCollection('ptps');
  const legal = useCollection('legal_cases');
  const writeOffs = useCollection('write_offs');
  const visits = useCollection('visits');
  const calls = useCollection('calls');
  const audits = useCollection('audit_logs');
  const history = useCollection('dpd_history');
  const collaterals = useCollection('collaterals');
  const settlements = useCollection('settlements');
  const restructurings = useCollection('restructurings');
  return useMemo(
    () => ({
      loans,
      customers,
      branches,
      rms,
      recoveries,
      ptps,
      legal,
      writeOffs,
      visits,
      calls,
      audits,
      history,
      collaterals,
      linked: buildLinkedIndex([ptps, recoveries, legal, writeOffs, visits, calls, collaterals, settlements, restructurings]),
    }),
    [loans, customers, branches, rms, recoveries, ptps, legal, writeOffs, visits, calls, audits, history, collaterals, settlements, restructurings],
  );
}

/** Dashboard result plus scope insights (variance, effectiveness, legal progress, unit comparison). */
export function useScopeDashboard(filters: PortfolioFilters, scope: Scope) {
  const data = useMonitoringData();
  const regions = useCollection('regions');
  const today = todayISO();
  return useMemo(() => {
    const d = computeDashboard(data, filters, today);
    const insights = computeScopeInsights(data, filters, today, d, scope);
    const names = new Map(regions.map((r) => [r.id, r.name]));
    insights.units.forEach((u) => { if (names.has(u.id)) u.name = names.get(u.id)!; });
    return { d, insights };
  }, [data, filters, today, scope, regions]);
}

export function useDashboard(filters: PortfolioFilters): DashboardResult {
  const data = useMonitoringData();
  const today = todayISO();
  return useMemo(() => computeDashboard(data, filters, today), [data, filters, today]);
}
