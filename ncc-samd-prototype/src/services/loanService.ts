/**
 * Loan service – the single place where a loan's derived fields and the records that depend on it
 * are recalculated. Every write that can change a loan (recovery, restructuring, settlement,
 * write-off, manual edit, scheduler) goes through updateLoanAndRefreshRelatedData().
 */
import type { Collateral, DpdSnapshotSource, FieldHistory, Loan, Recovery } from '../types';
import { todayISO } from '../utils/format';
import { recordDpdSnapshots, syncEarlyWarnings } from './monitoringOps';
import { applyPaymentToLoan, computeLoanRecord, isLiveStatus, normalizeLoan, reversePaymentOnLoan, type LoanContext } from './business';
import { getThresholds } from './derived';
import { createAuditLog, pushNotification, registerAfterWriteHook, updateRecord, type WriteOptions } from './repository';
import { appendMany, getAll, getItem, setAll } from './storage';
import { getActor, SYSTEM_ACTOR } from './session';

/** Write options for loan updates; `dpdSource` labels the DPD-history snapshot that the change produces. */
export interface LoanWriteOptions extends WriteOptions {
  dpdSource?: DpdSnapshotSource;
}

/* ------------------------------ context ------------------------------ */
function buildCtx(): LoanContext {
  const collaterals = new Map<string, Collateral[]>();
  for (const c of getAll('collaterals')) {
    const arr = collaterals.get(c.loanId);
    if (arr) arr.push(c);
    else collaterals.set(c.loanId, [c]);
  }
  return {
    collaterals,
    ptps: getAll('ptps'),
    legal: getAll('legal_cases'),
    settlements: getAll('settlements'),
    writeOffs: getAll('write_offs'),
    restructurings: getAll('restructurings'),
  };
}

/** Compute the complete, consistent loan record after applying `patch` (no writes). */
function computeLoan(loan: Loan, patch: Partial<Loan>, ctx: LoanContext, asOf: string): Loan {
  return computeLoanRecord(loan, patch, ctx, asOf, getThresholds());
}
const SAME = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function changedFields(before: Loan, after: Loan): Partial<Loan> {
  const out: Record<string, unknown> = {};
  (Object.keys(after) as (keyof Loan)[]).forEach((k) => {
    if (k === 'updatedAt' || k === 'updatedBy') return;
    if (!SAME(before[k], after[k])) out[k] = after[k];
  });
  return out as Partial<Loan>;
}

/** Refresh claim amounts and proposal amounts of related workflow records after the loan's money changed. */
function refreshRelated(before: Loan, after: Loan, opts: WriteOptions) {
  const quiet: WriteOptions = { silent: true, skipHooks: true, system: opts.system };
  if (before.totalClaim !== after.totalClaim) {
    getAll('legal_cases')
      .filter((c) => c.loanId === after.id && (c.status === 'Open' || c.status === 'On Hold') && c.claimAmount !== after.totalClaim)
      .forEach((c) => updateRecord('legal_cases', c.id, { claimAmount: after.totalClaim }, quiet));
  }
  if (before.outstanding !== after.outstanding || before.interestSuspense !== after.interestSuspense) {
    getAll('write_offs')
      .filter((w) => w.loanId === after.id && ['Proposed', 'Under Review', 'Approved'].includes(w.status))
      .forEach((w) => updateRecord('write_offs', w.id, { proposedAmount: after.outstanding, interestSuspense: after.interestSuspense }, quiet));
  }
  if (isLiveStatus(before.status) && after.status === 'Closed') {
    const open =
      getAll('legal_cases').some((c) => c.loanId === after.id && c.status !== 'Closed') ||
      getAll('settlements').some((s) => s.loanId === after.id && !['Rejected', 'Settled'].includes(s.status)) ||
      getAll('write_offs').some((w) => w.loanId === after.id && ['Proposed', 'Under Review', 'Approved'].includes(w.status));
    pushNotification({
      title: 'Loan fully recovered',
      message: `${after.accountNo} has no outstanding balance and was closed.${open ? ' Review its open legal / settlement / write-off records.' : ''}`,
      type: open ? 'Warning' : 'Success',
      route: '/loan-monitoring?tab=accounts',
      source: 'Loan Monitoring',
    });
  }
}

/**
 * Apply a patch to a loan, recompute every derived field (outstanding, overdue, DPD, classification,
 * total claim, due amount, recovery status, collateral summary) and refresh related records.
 * Returns the updated loan.
 */
export function updateLoanAndRefreshRelatedData(loanId: string, patch: Partial<Loan>, opts: LoanWriteOptions = {}): Loan | undefined {
  const loan = getItem('loans', loanId);
  if (!loan) return undefined;
  const asOf = todayISO();
  const next = computeLoan(loan, patch, buildCtx(), asOf);
  const diff = changedFields(loan, next);
  if (!Object.keys(diff).length) {
    // nothing changed on the loan, but a related record may have (PTP, collateral, …) – keep its alerts current
    syncEarlyWarnings([loanId]);
    return loan;
  }
  const { dpdSource, ...writeOpts } = opts;
  const updated = updateRecord('loans', loanId, diff, { ...writeOpts, skipHooks: true });
  if (updated) {
    refreshRelated(loan, updated, writeOpts);
    // history + alerts follow the loan: DPD / classification / balance movements are recorded as snapshots
    const source: DpdSnapshotSource = dpdSource ?? (loan.classification !== updated.classification ? 'Reclassification' : writeOpts.action === 'RECOVERY_APPLIED' ? 'Payment' : 'Manual edit');
    recordDpdSnapshots([updated], source);
    syncEarlyWarnings([loanId]);
  }
  return updated;
}

/** Recompute derived fields without user attribution or audit noise (used after related records change). */
export function refreshLoanDerived(loanId: string): void {
  updateLoanAndRefreshRelatedData(loanId, {}, { silent: true, system: true });
}

/**
 * Recompute derived fields of every loan in one write. DPD is date based, so this "ages" the portfolio
 * when days pass. Writes one audit entry plus RECLASSIFY entries for loans whose classification moved.
 */
export function recomputeAllLoans(opts: { source: string; actorSystem?: boolean } = { source: 'System' }): { checked: number; changed: number; reclassified: number } {
  const loans = getAll('loans');
  const ctx = buildCtx();
  const asOf = todayISO();
  const actor = opts.actorSystem === false ? getActor() : SYSTEM_ACTOR;
  let changed = 0;
  const reclass: { before: Loan; after: Loan }[] = [];
  const next = loans.map((l) => {
    const after = computeLoan(l, {}, ctx, asOf);
    const diff = changedFields(l, after);
    if (!Object.keys(diff).length) return l;
    changed += 1;
    if (l.classification !== after.classification) reclass.push({ before: l, after });
    return { ...after, updatedAt: new Date().toISOString(), updatedBy: actor.id };
  });
  if (changed) {
    setAll('loans', next);
    const now = new Date().toISOString();
    const hist: FieldHistory[] = [];
    let seq = getAll('field_history').reduce((m, h) => Math.max(m, parseInt(h.id.split('-')[1] ?? '0', 10) || 0), 0);
    loans.forEach((before, index) => {
      const after = next[index];
      if (after === before) return;
      const fields = (Object.keys(after) as (keyof Loan)[]).filter((field) => field !== 'updatedAt' && field !== 'updatedBy' && JSON.stringify(before[field] ?? null) !== JSON.stringify(after[field] ?? null));
      fields.forEach((field) => {
        seq += 1;
        hist.push({
          id: `FLD-${String(seq).padStart(5, '0')}`,
          createdAt: now,
          updatedAt: now,
          collection: 'loans',
          recordId: after.id,
          field,
          oldValue: before[field] === undefined || before[field] === null ? '' : String(typeof before[field] === 'object' ? JSON.stringify(before[field]) : before[field]),
          newValue: after[field] === undefined || after[field] === null ? '' : String(typeof after[field] === 'object' ? JSON.stringify(after[field]) : after[field]),
          changedBy: actor.id,
          changedByName: actor.name,
          changedAt: now,
        });
      });
      if (fields.length) {
        createAuditLog({
          module: 'Loan Monitoring',
          action: before.classification !== after.classification ? 'RECLASSIFY' : 'DPD_REFRESH',
          entityType: 'Loan',
          entityId: after.id,
          fieldChanged: fields.join(', '),
          oldValue: fields.map((field) => `${field}: ${before[field] ?? ''}`).join(' | '),
          newValue: fields.map((field) => `${field}: ${after[field] ?? ''}`).join(' | '),
          description:
            before.classification !== after.classification
              ? `Loan ${after.accountNo} reclassified ${before.classification} → ${after.classification} (DPD ${after.dpd})`
              : `Loan ${after.accountNo} derived fields refreshed (${fields.join(', ')})`,
          before,
          after,
          actor,
        });
      }
    });
    if (hist.length) appendMany('field_history', hist);
    recordDpdSnapshots(getAll('loans'), 'Daily sync');
  }
  syncEarlyWarnings();
  createAuditLog({
    module: 'Loan Monitoring',
    action: 'DPD_REFRESH',
    entityType: 'Loan',
    entityId: 'PORTFOLIO',
    description: `${opts.source}: DPD & derived fields recalculated for ${loans.length} loans – ${changed} updated, ${reclass.length} reclassified`,
    actor,
  });
  return { checked: loans.length, changed, reclassified: reclass.length };
}

/* ------------------------------ recoveries ------------------------------ */
/** Apply (direction 1) or reverse (-1) a recovery on its loan using the payment waterfall. */
export function applyRecoveryEffect(rec: Recovery, direction: 1 | -1): void {
  const loan = getItem('loans', rec.loanId);
  if (!loan) return;
  const thresholds = getThresholds();
  if (direction === 1) {
    const base = normalizeLoan(loan);
    const { patch, allocation } = applyPaymentToLoan(base, rec.amount, rec.date, thresholds);
    if (getItem('recoveries', rec.id)) updateRecord('recoveries', rec.id, { allocation }, { silent: true, skipHooks: true });
    updateLoanAndRefreshRelatedData(loan.id, patch, { action: 'RECOVERY_APPLIED', description: `Recovery of ৳ ${rec.amount.toLocaleString('en-IN')} applied to loan ${loan.accountNo}` });
  } else {
    const base = normalizeLoan(loan);
    const patch = rec.allocation ? reversePaymentOnLoan(base, rec.allocation, thresholds) : { principalOutstanding: base.principalOutstanding + rec.amount };
    updateLoanAndRefreshRelatedData(loan.id, patch, { action: 'RECOVERY_REVERSED', description: `Recovery of ৳ ${rec.amount.toLocaleString('en-IN')} reversed on loan ${loan.accountNo}` });
  }
}

/* ------------------------------ hooks ------------------------------ */
const LINKED = new Set(['ptps', 'collaterals', 'legal_cases', 'settlements', 'write_offs', 'restructurings', 'loans']);

/** Keep loan-derived fields (recovery status, collateral summary, derived balances) in sync with related records. */
export function registerLoanHooks(): void {
  registerAfterWriteHook((collection, record) => {
    if (!LINKED.has(collection)) return;
    const loanId = collection === 'loans' ? record.id : (record as { loanId?: string }).loanId;
    if (loanId) refreshLoanDerived(loanId);
  });
}

