/**
 * Persona-based data isolation.
 *
 * Recovery Managers only see their own assigned portfolio.
 * Supervisors only see RMs they supervise (and those RMs’ loans).
 * Head Office / Admin / Legal / Auditor remain unrestricted.
 */
import type { Customer, Loan, RecoveryManager, Role, User } from '../types';
import { resolveRolePersona } from './auth';
import { getCurrentRole, getCurrentUser } from './session';
import { getAll, getItem } from './storage';

export type ScopeMode = 'all' | 'rm' | 'supervisor';

export interface DataScope {
  mode: ScopeMode;
  /** null = unrestricted */
  rmIds: Set<string> | null;
  loanIds: Set<string> | null;
  customerIds: Set<string> | null;
  selfRmId?: string;
  locked: boolean;
}

export function resolveDataScope(user: User | undefined = getCurrentUser(), role: Role | undefined = getCurrentRole()): DataScope {
  const persona = resolveRolePersona(role);
  const allRms = getAll('rms');
  const allLoans = getAll('loans');

  if (persona === 'RM') {
    const self = user ? allRms.find((r) => r.userId === user.id) : undefined;
    const rmIds = new Set(self ? [self.id] : []);
    const loans = allLoans.filter((l) => Boolean(l.rmId) && rmIds.has(l.rmId));
    return {
      mode: 'rm',
      rmIds,
      loanIds: new Set(loans.map((l) => l.id)),
      customerIds: new Set(loans.map((l) => l.customerId)),
      selfRmId: self?.id,
      locked: true,
    };
  }

  if (persona === 'Supervisor') {
    const team = user ? allRms.filter((r) => r.supervisorId === user.id) : [];
    const rmIds = new Set(team.map((r) => r.id));
    const loans = allLoans.filter((l) => Boolean(l.rmId) && rmIds.has(l.rmId));
    return {
      mode: 'supervisor',
      rmIds,
      loanIds: new Set(loans.map((l) => l.id)),
      customerIds: new Set(loans.map((l) => l.customerId)),
      locked: true,
    };
  }

  return { mode: 'all', rmIds: null, loanIds: null, customerIds: null, locked: false };
}

export function isLoanInScope(loanId: string | undefined, scope: DataScope = resolveDataScope()): boolean {
  if (!scope.locked || !scope.loanIds) return true;
  return Boolean(loanId && scope.loanIds.has(loanId));
}

export function isRmInScope(rmId: string | undefined, scope: DataScope = resolveDataScope()): boolean {
  if (!scope.locked || !scope.rmIds) return true;
  return Boolean(rmId && scope.rmIds.has(rmId));
}

export function isCustomerInScope(customerId: string | undefined, scope: DataScope = resolveDataScope()): boolean {
  if (!scope.locked || !scope.customerIds) return true;
  return Boolean(customerId && scope.customerIds.has(customerId));
}

export function filterLoans<T extends Loan>(loans: T[], scope: DataScope): T[] {
  if (!scope.locked || !scope.loanIds) return loans;
  return loans.filter((l) => scope.loanIds!.has(l.id));
}

export function filterRms<T extends RecoveryManager>(rms: T[], scope: DataScope): T[] {
  if (!scope.locked || !scope.rmIds) return rms;
  return rms.filter((r) => scope.rmIds!.has(r.id));
}

export function filterCustomers<T extends Customer>(customers: T[], scope: DataScope): T[] {
  if (!scope.locked || !scope.customerIds) return customers;
  return customers.filter((c) => scope.customerIds!.has(c.id));
}

export function filterByRmId<T extends { rmId?: string }>(rows: T[], scope: DataScope): T[] {
  if (!scope.locked || !scope.rmIds) return rows;
  return rows.filter((r) => Boolean(r.rmId) && scope.rmIds!.has(r.rmId!));
}

export function filterByLoanId<T extends { loanId?: string }>(rows: T[], scope: DataScope): T[] {
  if (!scope.locked || !scope.loanIds) return rows;
  return rows.filter((r) => Boolean(r.loanId) && scope.loanIds!.has(r.loanId!));
}

export function filterByCustomerId<T extends { customerId?: string }>(rows: T[], scope: DataScope): T[] {
  if (!scope.locked || !scope.customerIds) return rows;
  return rows.filter((r) => Boolean(r.customerId) && scope.customerIds!.has(r.customerId!));
}

export function filterAllocations<T extends { loanId: string; toRmId: string; fromRmId?: string }>(rows: T[], scope: DataScope): T[] {
  if (!scope.locked || !scope.rmIds || !scope.loanIds) return rows;
  return rows.filter(
    (a) => scope.rmIds!.has(a.toRmId) || (a.fromRmId ? scope.rmIds!.has(a.fromRmId) : false) || scope.loanIds!.has(a.loanId),
  );
}

/** Apply portfolio isolation to the RM engine snapshot used by dashboards and lists. */
export function applyRmDataScope<T extends {
  rms: RecoveryManager[];
  loans: Loan[];
  customers: Customer[];
  recoveries: { rmId?: string; loanId?: string }[];
  ptps: { rmId?: string; loanId?: string }[];
  calls: { rmId?: string; loanId?: string }[];
  visits: { rmId?: string; loanId?: string }[];
  tasks: { rmId?: string; loanId?: string }[];
  schedules: { rmId?: string; loanId?: string }[];
  escalations: { rmId?: string; loanId?: string }[];
  allocations: { loanId: string; toRmId: string; fromRmId?: string }[];
  history: { loanId: string }[];
  collaterals: { loanId: string }[];
  legal: { loanId: string }[];
  warnings: { loanId: string }[];
}>(data: T, scope: DataScope): T {
  if (!scope.locked) return data;
  return {
    ...data,
    rms: filterRms(data.rms, scope),
    loans: filterLoans(data.loans, scope),
    customers: filterCustomers(data.customers, scope),
    recoveries: filterByRmId(data.recoveries, scope),
    ptps: filterByRmId(data.ptps, scope),
    calls: filterByRmId(data.calls, scope),
    visits: filterByRmId(data.visits, scope),
    tasks: filterByRmId(data.tasks, scope),
    schedules: filterByRmId(data.schedules, scope),
    escalations: filterByRmId(data.escalations, scope),
    allocations: filterAllocations(data.allocations, scope),
    history: filterByLoanId(data.history, scope),
    collaterals: filterByLoanId(data.collaterals, scope),
    legal: filterByLoanId(data.legal, scope),
    warnings: filterByLoanId(data.warnings, scope),
  };
}

export function assertLoanInScope(loanId: string): void {
  if (!isLoanInScope(loanId)) {
    throw new Error('Not allowed: this account is not assigned to you.');
  }
}

export function assertRmInScope(rmId: string): void {
  if (!isRmInScope(rmId)) {
    throw new Error('Not allowed: you cannot access another Recovery Manager’s data.');
  }
}

export function assertCustomerInScope(customerId: string): void {
  if (!isCustomerInScope(customerId)) {
    throw new Error('Not allowed: this borrower is not linked to your assigned accounts.');
  }
}

/** Resolve a loan and enforce scope in one step (for service-layer ops). */
export function requireScopedLoan(loanId: string | undefined): Loan {
  const loan = loanId ? getItem('loans', loanId) : undefined;
  if (!loan) throw new Error('Select a valid loan account.');
  assertLoanInScope(loan.id);
  return loan;
}
