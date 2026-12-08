import { useMemo } from 'react';
import { useAuth } from './useAuth';
import { useCollection } from './useData';
import {
  filterByCustomerId,
  filterByLoanId,
  filterByRmId,
  filterCustomers,
  filterLoans,
  filterRms,
  isCustomerInScope,
  isLoanInScope,
  isRmInScope,
  resolveDataScope,
  type DataScope,
} from '../services/dataScope';
import type { Customer, Loan, RecoveryManager } from '../types';

/** Live persona scope — recompute when the signed-in user or portfolio assignments change. */
export function useDataScope(): DataScope {
  const { user, role } = useAuth();
  const rms = useCollection('rms');
  const loans = useCollection('loans');
  return useMemo(() => resolveDataScope(user, role), [user, role, rms, loans]);
}

export function useVisibleLoans(): Loan[] {
  const loans = useCollection('loans');
  const scope = useDataScope();
  return useMemo(() => filterLoans(loans, scope), [loans, scope]);
}

export function useVisibleRms(): RecoveryManager[] {
  const rms = useCollection('rms');
  const scope = useDataScope();
  return useMemo(() => filterRms(rms, scope), [rms, scope]);
}

export function useVisibleCustomers(): Customer[] {
  const customers = useCollection('customers');
  const scope = useDataScope();
  return useMemo(() => filterCustomers(customers, scope), [customers, scope]);
}

export function useCanAccessLoan(loanId: string | undefined): boolean {
  const scope = useDataScope();
  return isLoanInScope(loanId, scope);
}

export function useCanAccessCustomer(customerId: string | undefined): boolean {
  const scope = useDataScope();
  return isCustomerInScope(customerId, scope);
}

export function useCanAccessRm(rmId: string | undefined): boolean {
  const scope = useDataScope();
  return isRmInScope(rmId, scope);
}

export { filterByLoanId, filterByRmId, filterByCustomerId };
