import type { DpdSnapshot, Loan } from '../types';
import { addDays, monthKey, todayISO } from './format';

export type OverdueMonthState = 'current' | 'past';

type LoanOverdueSource = Pick<Loan, 'id' | 'dpd' | 'overdue' | 'oldestUnpaidDueDate' | 'status'>;
type SnapshotSource = Pick<DpdSnapshot, 'loanId' | 'snapshotDate' | 'dpd' | 'overdue'>;

/** Move a YYYY-MM key by whole calendar months. */
export function shiftMonth(key: string, delta: number): string {
  const [year, month] = key.split('-').map(Number);
  const index = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12) + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}

/** Calendar months ending at the as-of month, oldest first. */
export function recentMonthKeys(asOf = todayISO(), count = 12): string[] {
  const end = monthKey(asOf);
  return Array.from({ length: count }, (_, i) => shiftMonth(end, i - (count - 1)));
}

function markRange(map: Map<string, OverdueMonthState>, fromKey: string, toKey: string, state: OverdueMonthState) {
  if (!/^\d{4}-\d{2}$/.test(fromKey) || !/^\d{4}-\d{2}$/.test(toKey) || fromKey > toKey) return;
  let cursor = fromKey;
  for (let guard = 0; guard < 240 && cursor <= toKey; guard += 1) {
    if (state === 'current' || !map.has(cursor)) map.set(cursor, state);
    cursor = shiftMonth(cursor, 1);
  }
}

/**
 * Months in which a loan was overdue.
 * Current months run from the oldest unpaid due date through today while the loan is still overdue.
 * Earlier months stay marked when DPD history shows the account was overdue then.
 */
export function overdueMonthMap(loan: LoanOverdueSource, snapshots: SnapshotSource[], asOf = todayISO()): Map<string, OverdueMonthState> {
  const map = new Map<string, OverdueMonthState>();
  for (const snapshot of snapshots) {
    if (snapshot.loanId && snapshot.loanId !== loan.id) continue;
    if (!(snapshot.dpd > 0 || snapshot.overdue > 0)) continue;
    const end = monthKey(snapshot.snapshotDate);
    const start = snapshot.dpd > 0 ? monthKey(addDays(snapshot.snapshotDate, -snapshot.dpd)) : end;
    markRange(map, start, end, 'past');
  }

  const closed = loan.status === 'Settled' || loan.status === 'Closed';
  const currentlyOverdue = !closed && (loan.dpd > 0 || loan.overdue > 0) && !!loan.oldestUnpaidDueDate && loan.oldestUnpaidDueDate <= asOf;
  if (currentlyOverdue && loan.oldestUnpaidDueDate) {
    markRange(map, monthKey(loan.oldestUnpaidDueDate), monthKey(asOf), 'current');
  }
  return map;
}

export function snapshotsForLoan(snapshots: SnapshotSource[], loanId: string): SnapshotSource[] {
  return snapshots.filter((snapshot) => snapshot.loanId === loanId);
}

/** Combine several loans: a month is current if any loan is currently overdue in it. */
export function mergeOverdueMonths(maps: Array<Map<string, OverdueMonthState>>): Map<string, OverdueMonthState> {
  const merged = new Map<string, OverdueMonthState>();
  for (const map of maps) {
    map.forEach((state, key) => {
      if (state === 'current' || !merged.has(key)) merged.set(key, state);
    });
  }
  return merged;
}

export function overdueMonthRowClass(state: OverdueMonthState | undefined): string | undefined {
  if (state === 'current') return 'bg-red-50/80';
  if (state === 'past') return 'bg-amber-50/80';
  return undefined;
}

export function overdueMonthLabel(state: OverdueMonthState | undefined): string | undefined {
  if (state === 'current') return 'Overdue month';
  if (state === 'past') return 'Was overdue';
  return undefined;
}
