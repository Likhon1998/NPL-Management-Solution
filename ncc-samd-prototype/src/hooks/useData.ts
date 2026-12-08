import { useMemo, useSyncExternalStore } from 'react';
import type { CollectionMap, CollectionName } from '../types';
import {
  filterAllocations,
  filterByCustomerId,
  filterByLoanId,
  filterByRmId,
  filterCustomers,
  filterLoans,
  filterRms,
  resolveDataScope,
} from '../services/dataScope';
import { getAll, getVersion, SESSION_KEY, subscribe } from '../services/storage';

function subscribeSession(cb: () => void) {
  window.addEventListener('ncc-session-change', cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener('ncc-session-change', cb);
    window.removeEventListener('storage', cb);
  };
}
const sessionSnap = () => localStorage.getItem(SESSION_KEY);

/** Apply persona isolation to collections that carry portfolio data. */
function scopeCollection<K extends CollectionName>(name: K, rows: CollectionMap[K][]): CollectionMap[K][] {
  const scope = resolveDataScope();
  if (!scope.locked) return rows;
  switch (name) {
    case 'loans':
      return filterLoans(rows as CollectionMap['loans'][], scope) as CollectionMap[K][];
    case 'rms':
      return filterRms(rows as CollectionMap['rms'][], scope) as CollectionMap[K][];
    case 'customers':
      return filterCustomers(rows as CollectionMap['customers'][], scope) as CollectionMap[K][];
    case 'recoveries':
    case 'ptps':
    case 'calls':
    case 'visits':
    case 'rm_tasks':
    case 'call_schedules':
    case 'escalations':
    case 'gps_logs':
    case 'incentives':
      return filterByRmId(rows as { rmId?: string }[], scope) as CollectionMap[K][];
    case 'dpd_history':
    case 'collaterals':
    case 'legal_cases':
    case 'legal_notices':
    case 'legal_costs':
    case 'court_diary':
    case 'auctions':
    case 'work_orders':
    case 'section33':
    case 'legal_referrals':
    case 'settlements':
    case 'restructurings':
    case 'write_offs':
    case 'early_warnings':
      return filterByLoanId(rows as { loanId?: string }[], scope) as CollectionMap[K][];
    case 'allocations':
      return filterAllocations(rows as CollectionMap['allocations'][], scope) as CollectionMap[K][];
    case 'guarantors':
      return filterByCustomerId(rows as CollectionMap['guarantors'][], scope) as CollectionMap[K][];
    case 'documents':
    case 'comm_logs':
    case 'reminders':
      return (rows as { loanId?: string; customerId?: string }[]).filter((r) =>
        r.loanId ? scope.loanIds!.has(r.loanId) : r.customerId ? scope.customerIds!.has(r.customerId) : false,
      ) as CollectionMap[K][];
    default:
      return rows;
  }
}

/** Subscribe to a collection – re-renders whenever any record in it changes. Persona-scoped for RM / Supervisor. */
export function useCollection<K extends CollectionName>(name: K): CollectionMap[K][] {
  const raw = useSyncExternalStore(subscribe, () => getAll(name));
  const session = useSyncExternalStore(subscribeSession, sessionSnap);
  // Portfolio assignment changes (loan.rmId) must refresh scope even when reading a non-loan collection.
  const loans = useSyncExternalStore(subscribe, () => getAll('loans'));
  const rms = useSyncExternalStore(subscribe, () => getAll('rms'));
  return useMemo(() => scopeCollection(name, raw), [name, raw, session, loans, rms]);
}

/** Re-render on any data change. Returns a monotonically increasing version. */
export function useDataVersion(): number {
  return useSyncExternalStore(subscribe, getVersion);
}

/** Pre-built lookup maps for related records (consistent IDs across modules). */
export function useRefs() {
  const customers = useCollection('customers');
  const branches = useCollection('branches');
  const rms = useCollection('rms');
  const loans = useCollection('loans');
  const users = useCollection('users');
  const templates = useCollection('templates');
  const regions = useCollection('regions');
  return useMemo(() => {
    const m = <T extends { id: string }>(arr: T[]) => new Map(arr.map((x) => [x.id, x]));
    const customerMap = m(customers);
    const branchMap = m(branches);
    const regionMap = m(regions);
    const rmMap = m(rms);
    const loanMap = m(loans);
    return {
      customers: customerMap,
      branches: branchMap,
      regions: regionMap,
      regionName: (id?: string) => (id ? regionMap.get(id)?.name ?? id : '—'),
      /** Region of a branch (loans inherit their region from the branch). */
      branchRegionName: (branchId?: string) => {
        const b = branchId ? branchMap.get(branchId) : undefined;
        return b ? regionMap.get(b.regionId)?.name ?? b.regionId : '—';
      },
      userName: (id?: string) => (id ? m(users).get(id)?.name ?? id : '—'),
      rms: rmMap,
      loans: loanMap,
      users: m(users),
      templates: m(templates),
      customerName: (id?: string) => (id ? customerMap.get(id)?.name ?? id : '—'),
      branchName: (id?: string) => (id ? branchMap.get(id)?.name ?? id : '—'),
      rmName: (id?: string) => (id ? rmMap.get(id)?.name ?? id : '—'),
      loanLabel: (id?: string) => {
        const l = id ? loanMap.get(id) : undefined;
        return l ? `${l.accountNo} – ${customerMap.get(l.customerId)?.name ?? ''}` : id ?? '—';
      },
      loanAccount: (id?: string) => (id ? loanMap.get(id)?.accountNo ?? id : '—'),
      loanCustomer: (loanId?: string) => {
        const l = loanId ? loanMap.get(loanId) : undefined;
        return l ? customerMap.get(l.customerId)?.name ?? '—' : '—';
      },
    };
  }, [customers, branches, rms, loans, users, templates, regions]);
}

export type Refs = ReturnType<typeof useRefs>;
