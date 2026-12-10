import type { Loan, ParkingEntry, RecoveryManager } from '../../types';
import { base, isoAt, TODAY } from './base';

/** Sample end-of-month RM parking entries for the current and prior month. */
export function buildParkingEntries(loans: Loan[], rms: RecoveryManager[]): ParkingEntry[] {
  const live = loans.filter((l) => l.rmId && ['Active', 'In Litigation', 'Rescheduled'].includes(l.status) && l.dpd > 30);
  const cur = TODAY.slice(0, 7);
  const [y, m] = cur.split('-').map(Number);
  const prevDate = new Date(y, m - 2, 1);
  const prev = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  const defs: [string, string, number, ParkingEntry['parkingType'], ParkingEntry['status'], string][] = [];
  live.slice(0, 4).forEach((l, i) => {
    const rm = rms.find((r) => r.id === l.rmId) ?? rms[0];
    if (!rm) return;
    defs.push([
      l.id,
      rm.id,
      Math.round((l.overdue || l.outstanding * 0.05) / 1000) * 1000 || 25000,
      (['Recovery Parking', 'Interest Parking', 'Charge Parking', 'Adjustment Parking'] as const)[i % 4],
      i === 0 ? 'Draft' : i === 1 ? 'Posted' : i === 2 ? 'Cleared' : 'Posted',
      i < 2 ? cur : prev,
    ]);
  });

  return defs.map((d, i) => {
    const loan = loans.find((l) => l.id === d[0])!;
    const month = d[5];
    const entryDate = `${month}-28`;
    const status = d[4];
    return {
      ...base('parking_entries', i + 1, status === 'Cleared' ? 35 : 5),
      loanId: loan.id,
      customerId: loan.customerId,
      rmId: d[1],
      branchId: loan.branchId,
      parkingMonth: month,
      entryDate,
      amount: d[2],
      parkingType: d[3],
      status,
      reference: `PRK-${month.replace('-', '')}-${String(i + 1).padStart(3, '0')}`,
      remarks: 'Month-end manual parking (seed sample)',
      ...(status === 'Posted' || status === 'Cleared'
        ? { postedAt: isoAt(entryDate, 16, 10), postedByName: rms.find((r) => r.id === d[1])?.name ?? 'RM' }
        : {}),
      ...(status === 'Cleared'
        ? {
            clearedAt: isoAt(TODAY, 11, 0),
            clearedByName: 'Recovery Supervisor',
            clearRemarks: 'Matched to CBS recovery posting',
          }
        : {}),
    };
  });
}
