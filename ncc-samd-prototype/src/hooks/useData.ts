import { useMemo, useSyncExternalStore } from 'react';
import type { CollectionMap, CollectionName } from '../types';
import { getAll, getVersion, subscribe } from '../services/storage';

/** Subscribe to a collection – re-renders whenever any record in it changes. */
export function useCollection<K extends CollectionName>(name: K): CollectionMap[K][] {
  return useSyncExternalStore(subscribe, () => getAll(name));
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
