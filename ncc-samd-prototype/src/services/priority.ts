/**
 * Pure helpers shared by the dashboards, the RM engine and the seed: DPD-history lookups and the explainable
 * recovery-priority score. (Kept free of LocalStorage access so the seed can import it without a cycle.)
 */
import type { Collateral, CallLog, DpdSnapshot, Loan, Ptp, Recovery, Visit } from '../types';
import { addDays } from '../utils/format';

export interface PriorityInput {
  ptps: Ptp[];
  collaterals: Collateral[];
  recoveries: Recovery[];
  visits: Visit[];
  calls: CallLog[];
}
export type SnapIndex = Map<string, DpdSnapshot[]>;
export function buildSnapIndex(history: DpdSnapshot[]): SnapIndex {
  const m: SnapIndex = new Map();
  for (const h of history) {
    const a = m.get(h.loanId);
    if (a) a.push(h);
    else m.set(h.loanId, [h]);
  }
  m.forEach((a) => a.sort((x, y) => (x.snapshotDate < y.snapshotDate ? -1 : x.snapshotDate > y.snapshotDate ? 1 : x.id < y.id ? -1 : 1)));
  return m;
}

export function snapshotAsOf(list: DpdSnapshot[] | undefined, asOf: string): DpdSnapshot | undefined {
  if (!list) return undefined;
  let hit: DpdSnapshot | undefined;
  for (const s of list) {
    if (s.snapshotDate <= asOf) hit = s;
    else break;
  }
  return hit;
}

export interface PriorityResult {
  score: number;
  reasons: string[];
}

export interface PriorityContext {
  broken90: Map<string, number>;
  fsv: Map<string, number>;
  lastContact: Map<string, string>;
}

/**
 * ASSUMPTION – explainable recovery priority score (0–100):
 *  ageing 0–35 (DPD ÷ 270 × 35) + exposure 0–25 (overdue ৳1 Lac → 0, ৳1 Crore → 25) + broken PTPs in 90 days 8 each (max 16)
 *  + no contact in 30 days 10 + security shortfall 9 (FSV < outstanding) or large unsecured exposure 5.
 */
export function calculateRecoveryPriority(l: Loan, pc: PriorityContext, today: string): PriorityResult {
  const reasons: string[] = [];
  const age = Math.min(35, Math.round((l.dpd / 270) * 35));
  if (l.dpd >= 90) reasons.push(`${l.dpd} DPD`);
  const exposure = l.overdue > 1_00_000 ? Math.min(25, Math.round((25 * Math.log10(l.overdue / 1_00_000)) / 2)) : 0;
  if (exposure >= 12) reasons.push('large overdue');
  const broken = Math.min(2, pc.broken90.get(l.id) ?? 0);
  if (broken) reasons.push(`${broken} broken PTP`);
  const last = pc.lastContact.get(l.id);
  const noContact = l.dpd >= 30 && (!last || last < addDays(today, -30));
  if (noContact) reasons.push('no contact 30d');
  const fsv = pc.fsv.get(l.id);
  let security = 0;
  if (fsv !== undefined && fsv < l.outstanding) {
    security = 9;
    reasons.push('security shortfall');
  } else if (fsv === undefined && l.outstanding >= 25_00_000 && l.dpd >= 30) {
    security = 5;
    reasons.push('unsecured');
  }
  return { score: Math.min(100, age + exposure + broken * 8 + (noContact ? 10 : 0) + security), reasons };
}

export function buildPriorityContext(data: PriorityInput, today: string): PriorityContext {
  const broken90 = new Map<string, number>();
  const d90 = addDays(today, -90);
  data.ptps.forEach((p) => {
    if (p.status === 'Broken' && p.promisedDate >= d90) broken90.set(p.loanId, (broken90.get(p.loanId) ?? 0) + 1);
  });
  const fsv = new Map<string, number>();
  data.collaterals.forEach((c) => {
    if (c.status === 'Held' || c.status === 'Under Auction') fsv.set(c.loanId, (fsv.get(c.loanId) ?? 0) + c.forcedSaleValue);
  });
  const lastContact = new Map<string, string>();
  const touch = (loanId: string, d: string) => {
    const dd = d.slice(0, 10);
    if (dd <= today && dd > (lastContact.get(loanId) ?? '')) lastContact.set(loanId, dd);
  };
  data.recoveries.forEach((r) => touch(r.loanId, r.date));
  data.visits.forEach((v) => v.status === 'Completed' && touch(v.loanId, v.visitDate));
  data.calls.forEach((k) => touch(k.loanId, k.callDate));
  data.ptps.forEach((p) => touch(p.loanId, p.createdAt));
  return { broken90, fsv, lastContact };
}
