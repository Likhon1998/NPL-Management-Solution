/**
 * RM Manual Parking Entry Against Loan (End of Month).
 * Temporary month-end holds posted by RMs until cleared against official/CBS posting.
 */
import type { ParkingEntry, ParkingStatus, ParkingType } from '../types';
import { todayISO } from '../utils/format';
import { assertAnyModulePermission } from './auth';
import { createRecord, updateRecord } from './repository';
import { getActor } from './session';
import { getItem } from './storage';
import { notifySupervisorsOfRmActivity } from './supervisorNotify';
import { formatBDT } from '../utils/format';

export const PARKING_TYPES: ParkingType[] = [
  'Recovery Parking',
  'Interest Parking',
  'Charge Parking',
  'Adjustment Parking',
  'Suspense Parking',
];

export const PARKING_STATUSES: ParkingStatus[] = ['Draft', 'Posted', 'Cleared', 'Reversed'];

const MODULE_KEY = 'rm-parking';

export function currentParkingMonth(asOf: string = todayISO()): string {
  return asOf.slice(0, 7);
}

export function parkingMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' });
}

export function monthEndDate(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0);
  const dd = String(last.getDate()).padStart(2, '0');
  return `${ym}-${dd}`;
}

export interface ParkingInput {
  loanId: string;
  parkingMonth?: string;
  entryDate?: string;
  amount: number;
  parkingType: ParkingType;
  reference?: string;
  remarks: string;
  rmId?: string;
  /** When true, create as Posted immediately */
  postNow?: boolean;
}

export function createParkingEntry(input: ParkingInput): ParkingEntry {
  assertAnyModulePermission(MODULE_KEY, ['create'], 'Create parking entry');
  const loan = getItem('loans', input.loanId);
  if (!loan) throw new Error('Select a valid loan account.');
  if (loan.status === 'Closed' || loan.status === 'Settled') {
    throw new Error(`Cannot park against a ${loan.status} loan.`);
  }
  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Amount must be greater than zero.');

  const parkingMonth = input.parkingMonth || currentParkingMonth();
  if (!/^\d{4}-\d{2}$/.test(parkingMonth)) throw new Error('Parking month must be YYYY-MM.');

  const entryDate = input.entryDate || todayISO();
  if (entryDate > todayISO()) throw new Error('Entry date cannot be in the future.');
  if (entryDate.slice(0, 7) > parkingMonth) {
    throw new Error('Entry date cannot be after the selected parking month.');
  }

  if (!PARKING_TYPES.includes(input.parkingType)) throw new Error('Select a parking type.');
  if (!input.remarks?.trim()) throw new Error('Remarks are required.');

  const rmId = input.rmId || loan.rmId;
  if (!rmId) throw new Error('Loan has no assigned RM — select an RM.');

  const actor = getActor();
  const postNow = !!input.postNow;
  const now = new Date().toISOString();
  const ref = input.reference?.trim() || `PRK-${parkingMonth.replace('-', '')}-${Math.floor(1000 + Math.random() * 9000)}`;

  const entry = createRecord(
    'parking_entries',
    {
      loanId: loan.id,
      customerId: loan.customerId,
      rmId,
      branchId: loan.branchId,
      parkingMonth,
      entryDate,
      amount,
      parkingType: input.parkingType,
      status: postNow ? 'Posted' : 'Draft',
      reference: ref,
      remarks: input.remarks.trim(),
      ...(postNow ? { postedAt: now, postedByName: actor.name } : {}),
    },
    {
      action: postNow ? 'PARKING_POST' : 'PARKING_DRAFT',
      description: `${postNow ? 'Posted' : 'Draft'} parking ${ref} for ${loan.accountNo} (${parkingMonthLabel(parkingMonth)})`,
    },
  );
  if (postNow) {
    notifySupervisorsOfRmActivity({
      kind: 'Parking',
      title: 'RM parking posted',
      message: `${input.parkingType} ${formatBDT(amount)} posted (${ref}) for ${parkingMonth}.`,
      type: 'Info',
      route: '/rm-performance?tab=parking',
      rmId,
      loanId: loan.id,
    });
  }
  return entry;
}

export function postParkingEntry(id: string): ParkingEntry {
  assertAnyModulePermission(MODULE_KEY, ['create', 'edit'], 'Post parking entry');
  const row = getItem('parking_entries', id);
  if (!row) throw new Error('Parking entry not found.');
  if (row.status !== 'Draft') throw new Error('Only Draft entries can be posted.');
  const actor = getActor();
  const posted = updateRecord(
    'parking_entries',
    id,
    { status: 'Posted', postedAt: new Date().toISOString(), postedByName: actor.name },
    { action: 'PARKING_POST', description: `Parking ${row.reference} posted for month-end ${row.parkingMonth}` },
  )!;
  notifySupervisorsOfRmActivity({
    kind: 'Parking',
    title: 'RM parking posted',
    message: `${row.parkingType} ${formatBDT(row.amount)} posted (${row.reference}) for ${row.parkingMonth}.`,
    type: 'Info',
    route: '/rm-performance?tab=parking',
    rmId: row.rmId,
    loanId: row.loanId,
  });
  return posted;
}

/** Post many Draft entries in one action. Returns how many were posted. */
export function postParkingEntries(ids: string[]): { posted: number; failed: { id: string; message: string }[] } {
  assertAnyModulePermission(MODULE_KEY, ['create', 'edit'], 'Post parking entries');
  let posted = 0;
  const failed: { id: string; message: string }[] = [];
  for (const id of ids) {
    try {
      postParkingEntry(id);
      posted += 1;
    } catch (e) {
      failed.push({ id, message: e instanceof Error ? e.message : 'Failed' });
    }
  }
  return { posted, failed };
}

export function clearParkingEntry(id: string, clearRemarks?: string): ParkingEntry {
  assertAnyModulePermission(MODULE_KEY, ['edit', 'approve'], 'Clear parking entry');
  const row = getItem('parking_entries', id);
  if (!row) throw new Error('Parking entry not found.');
  if (row.status !== 'Posted') throw new Error('Only Posted entries can be cleared.');
  const actor = getActor();
  return updateRecord(
    'parking_entries',
    id,
    {
      status: 'Cleared',
      clearedAt: new Date().toISOString(),
      clearedByName: actor.name,
      clearRemarks: clearRemarks?.trim() || 'Cleared against official / CBS posting',
    },
    { action: 'PARKING_CLEAR', description: `Parking ${row.reference} cleared` },
  )!;
}

export function reverseParkingEntry(id: string, reverseRemarks?: string): ParkingEntry {
  assertAnyModulePermission(MODULE_KEY, ['edit', 'approve'], 'Reverse parking entry');
  const row = getItem('parking_entries', id);
  if (!row) throw new Error('Parking entry not found.');
  if (row.status !== 'Draft' && row.status !== 'Posted') {
    throw new Error('Only Draft or Posted entries can be reversed.');
  }
  if (!reverseRemarks?.trim()) throw new Error('Reversal remarks are required.');
  const actor = getActor();
  return updateRecord(
    'parking_entries',
    id,
    {
      status: 'Reversed',
      reversedAt: new Date().toISOString(),
      reversedByName: actor.name,
      reverseRemarks: reverseRemarks.trim(),
    },
    { action: 'PARKING_REVERSE', description: `Parking ${row.reference} reversed` },
  )!;
}

export function parkingStats(entries: ParkingEntry[], month?: string) {
  const list = month ? entries.filter((e) => e.parkingMonth === month) : entries;
  const sum = (status: ParkingStatus) => list.filter((e) => e.status === status).reduce((s, e) => s + e.amount, 0);
  const count = (status: ParkingStatus) => list.filter((e) => e.status === status).length;
  return {
    draftCount: count('Draft'),
    draftAmount: sum('Draft'),
    postedCount: count('Posted'),
    postedAmount: sum('Posted'),
    clearedCount: count('Cleared'),
    clearedAmount: sum('Cleared'),
    reversedCount: count('Reversed'),
    openAmount: sum('Draft') + sum('Posted'),
  };
}

export function monthEndSummary(entries: ParkingEntry[], month: string) {
  const list = entries.filter((e) => e.parkingMonth === month && e.status !== 'Reversed');
  const byRm = new Map<string, { rmId: string; count: number; amount: number; posted: number; draft: number }>();
  for (const e of list) {
    const cur = byRm.get(e.rmId) ?? { rmId: e.rmId, count: 0, amount: 0, posted: 0, draft: 0 };
    cur.count += 1;
    cur.amount += e.amount;
    if (e.status === 'Posted') cur.posted += e.amount;
    if (e.status === 'Draft') cur.draft += e.amount;
    byRm.set(e.rmId, cur);
  }
  const byType = PARKING_TYPES.map((t) => ({
    type: t,
    count: list.filter((e) => e.parkingType === t).length,
    amount: list.filter((e) => e.parkingType === t).reduce((s, e) => s + e.amount, 0),
  })).filter((r) => r.count > 0);

  return {
    month,
    label: parkingMonthLabel(month),
    totalCount: list.length,
    totalAmount: list.reduce((s, e) => s + e.amount, 0),
    byRm: [...byRm.values()].sort((a, b) => b.amount - a.amount),
    byType,
  };
}
