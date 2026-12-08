import { useMemo } from 'react';
import { useCollection } from './useData';
import { useDataScope } from './useDataScope';
import { buildLinkedIndex, computeDashboard, type DashboardResult, type MonitoringData, type PortfolioFilters } from '../services/monitoring';
import { computeScopeInsights, type Scope } from '../services/analyticsEngine';
import {
  filterByLoanId,
  filterByRmId,
  filterCustomers,
  filterLoans,
  filterRms,
} from '../services/dataScope';
import { todayISO } from '../utils/format';

/** Live view of every collection the dashboards read. Re-renders when any of them changes. Scoped for RM / Supervisor. */
export function useMonitoringData(): MonitoringData {
  const scope = useDataScope();
  const loansRaw = useCollection('loans');
  const customersRaw = useCollection('customers');
  const branches = useCollection('branches');
  const rmsRaw = useCollection('rms');
  const recoveriesRaw = useCollection('recoveries');
  const ptpsRaw = useCollection('ptps');
  const legalRaw = useCollection('legal_cases');
  const writeOffsRaw = useCollection('write_offs');
  const visitsRaw = useCollection('visits');
  const callsRaw = useCollection('calls');
  const audits = useCollection('audit_logs');
  const historyRaw = useCollection('dpd_history');
  const collateralsRaw = useCollection('collaterals');
  const settlementsRaw = useCollection('settlements');
  const restructuringsRaw = useCollection('restructurings');
  return useMemo(() => {
    const loans = filterLoans(loansRaw, scope);
    const customers = filterCustomers(customersRaw, scope);
    const rms = filterRms(rmsRaw, scope);
    const recoveries = filterByRmId(recoveriesRaw, scope);
    const ptps = filterByRmId(ptpsRaw, scope);
    const legal = filterByLoanId(legalRaw, scope);
    const writeOffs = filterByLoanId(writeOffsRaw, scope);
    const visits = filterByRmId(visitsRaw, scope);
    const calls = filterByRmId(callsRaw, scope);
    const history = filterByLoanId(historyRaw, scope);
    const collaterals = filterByLoanId(collateralsRaw, scope);
    const settlements = filterByLoanId(settlementsRaw, scope);
    const restructurings = filterByLoanId(restructuringsRaw, scope);
    return {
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
    };
  }, [
    scope,
    loansRaw,
    customersRaw,
    branches,
    rmsRaw,
    recoveriesRaw,
    ptpsRaw,
    legalRaw,
    writeOffsRaw,
    visitsRaw,
    callsRaw,
    audits,
    historyRaw,
    collateralsRaw,
    settlementsRaw,
    restructuringsRaw,
  ]);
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
