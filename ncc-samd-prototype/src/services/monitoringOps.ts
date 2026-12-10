/**
 * Loan-monitoring write operations: DPD history snapshots and early-warning synchronisation.
 * These are system-generated, so they write straight to storage (no per-record audit noise) – user actions
 * on alerts (acknowledge / resolve) are audited.
 */
import type { DpdSnapshot, DpdSnapshotSource, EarlyWarning, Loan } from '../types';
import { seedId } from '../utils/id';
import { addDays, todayISO } from '../utils/format';
import { evaluateLoanWarnings } from './earlyWarnings';
import { getThresholds } from './derived';
import { createAuditLog, pushNotification } from './repository';
import { getActor, SYSTEM_ACTOR } from './session';
import { getAll, setAll } from './storage';

const seqOf = (id: string) => parseInt(id.split('-')[1] ?? '0', 10) || 0;
const isLive = (l: Loan) => l.status === 'Active' || l.status === 'Rescheduled' || l.status === 'In Litigation';

/* ------------------------------------------------------------------ */
/* DPD history                                                         */
/* ------------------------------------------------------------------ */

/** Latest snapshot per loan. */
export function latestSnapshots(history: DpdSnapshot[]): Map<string, DpdSnapshot> {
  const m = new Map<string, DpdSnapshot>();
  for (const h of history) {
    const cur = m.get(h.loanId);
    if (!cur || h.snapshotDate > cur.snapshotDate || (h.snapshotDate === cur.snapshotDate && seqOf(h.id) > seqOf(cur.id))) m.set(h.loanId, h);
  }
  return m;
}

/**
 * Record a snapshot for each given loan when its DPD, classification or balances differ from the last snapshot.
 * A second snapshot on the same day replaces the first (one per loan per day). Returns the number written.
 */
export function recordDpdSnapshots(loans: Loan[], source: DpdSnapshotSource): number {
  if (!loans.length) return 0;
  const history = getAll('dpd_history');
  const latest = latestSnapshots(history);
  const today = todayISO();
  const now = new Date().toISOString();
  let seq = history.reduce((m, h) => Math.max(m, seqOf(h.id)), 0);
  const replaceKeys = new Set<string>();
  const add: DpdSnapshot[] = [];
  for (const l of loans) {
    const live = isLive(l);
    const out = live ? l.outstanding : 0;
    const dpd = live ? l.dpd : 0;
    const last = latest.get(l.id);
    if (last && last.dpd === dpd && last.classification === (live ? l.classification : 'Standard') && last.outstanding === out && last.overdue === (live ? l.overdue : 0)) continue;
    if (!last && !live) continue;
    seq += 1;
    if (last && last.snapshotDate === today) replaceKeys.add(last.id);
    add.push({ id: seedId('dpd_history', seq), createdAt: now, updatedAt: now, createdBy: 'SYSTEM', updatedBy: 'SYSTEM', loanId: l.id, snapshotDate: today, dpd, classification: live ? l.classification : 'Standard', outstanding: out, overdue: live ? l.overdue : 0, source });
  }
  if (!add.length) return 0;
  setAll('dpd_history', [...history.filter((h) => !replaceKeys.has(h.id)), ...add]);
  add.forEach((snap) => {
    const previous = history.find((h) => replaceKeys.has(h.id) && h.loanId === snap.loanId);
    createAuditLog({
      module: 'Loan Monitoring',
      action: previous ? 'DPD_SNAPSHOT_REPLACED' : 'DPD_SNAPSHOT',
      entityType: 'DPD Snapshot',
      entityId: snap.id,
      fieldChanged: 'dpd, classification, outstanding, overdue',
      oldValue: previous ? `dpd: ${previous.dpd} | classification: ${previous.classification} | outstanding: ${previous.outstanding} | overdue: ${previous.overdue}` : '',
      newValue: `dpd: ${snap.dpd} | classification: ${snap.classification} | outstanding: ${snap.outstanding} | overdue: ${snap.overdue}`,
      description: `${source}: DPD snapshot for ${snap.loanId} on ${snap.snapshotDate} – DPD ${snap.dpd}, ${snap.classification}, outstanding ${snap.outstanding}.`,
      before: previous,
      after: snap,
      actor: SYSTEM_ACTOR,
    });
  });
  return add.length;
}

/* ------------------------------------------------------------------ */
/* Early warnings                                                      */
/* ------------------------------------------------------------------ */

function warningContext(today: string) {
  return {
    today,
    thresholds: getThresholds(),
    ptps: getAll('ptps'),
    collaterals: getAll('collaterals'),
    recoveries: getAll('recoveries'),
    visits: getAll('visits'),
    calls: getAll('calls'),
    history: getAll('dpd_history'),
  };
}

/**
 * Re-evaluate the early-warning rules and reconcile the stored alerts:
 *  - a triggered rule without an Open / Acknowledged alert raises a new alert;
 *  - an alert whose rule no longer triggers is auto-resolved;
 *  - an alert that still triggers keeps its status (so an acknowledgement is not lost) but refreshes severity & message.
 * Pass loan ids to limit the scan (used after a single loan changes). Returns what changed.
 */
export function syncEarlyWarnings(loanIds?: string[]): { raised: number; resolved: number; updated: number } {
  const today = todayISO();
  const now = new Date().toISOString();
  const scope = loanIds ? new Set(loanIds) : null;
  const loans = getAll('loans').filter((l) => !scope || scope.has(l.id));
  const ctx = warningContext(today);
  const existing = getAll('early_warnings');
  let seq = existing.reduce((m, w) => Math.max(m, seqOf(w.id)), 0);
  const byKey = new Map<string, EarlyWarning>();
  existing.filter((w) => w.status !== 'Resolved').forEach((w) => byKey.set(`${w.loanId}|${w.ruleCode}`, w));

  // ASSUMPTION: an alert closed manually by a user is not raised again for 30 days (auto-resolved ones can re-trigger at once)
  const suppressed = new Set(
    existing.filter((w) => w.status === 'Resolved' && w.resolvedOn && w.resolvedOn >= addDays(today, -30) && !(w.remarks ?? '').startsWith('Auto-resolved') && w.updatedBy !== 'SYSTEM').map((w) => `${w.loanId}|${w.ruleCode}`),
  );
  const touched = new Map<string, EarlyWarning>();
  const created: EarlyWarning[] = [];
  let raised = 0;
  let resolved = 0;
  let updated = 0;
  const triggered = new Set<string>();

  for (const loan of loans) {
    for (const h of evaluateLoanWarnings(loan, ctx)) {
      const key = `${loan.id}|${h.ruleCode}`;
      triggered.add(key);
      const cur = byKey.get(key);
      if (!cur && suppressed.has(key)) continue;
      if (!cur) {
        seq += 1;
        raised += 1;
        created.push({ id: seedId('early_warnings', seq), createdAt: now, updatedAt: now, createdBy: 'SYSTEM', updatedBy: 'SYSTEM', loanId: loan.id, ruleCode: h.ruleCode, ruleName: h.ruleName, severity: h.severity, message: h.message, raisedOn: today, status: 'Open' });
      } else if (cur.severity !== h.severity || cur.message !== h.message) {
        updated += 1;
        touched.set(cur.id, { ...cur, severity: h.severity, message: h.message, updatedAt: now });
      }
    }
  }
  // auto-resolve
  for (const w of existing) {
    if (w.status === 'Resolved') continue;
    if (scope && !scope.has(w.loanId)) continue;
    if (!triggered.has(`${w.loanId}|${w.ruleCode}`)) {
      resolved += 1;
      touched.set(w.id, { ...w, status: 'Resolved', resolvedOn: today, updatedAt: now, updatedBy: 'SYSTEM', remarks: `Auto-resolved – condition no longer applies.${w.remarks ? ` (${w.remarks})` : ''}` });
    }
  }
  if (!created.length && !touched.size) return { raised, resolved, updated };
  setAll('early_warnings', [...existing.map((w) => touched.get(w.id) ?? w), ...created]);
  created.forEach((w) => {
    createAuditLog({
      module: 'Loan Monitoring',
      action: 'EWS_RAISED',
      entityType: 'Early Warning',
      entityId: w.id,
      fieldChanged: 'status',
      oldValue: '',
      newValue: w.status,
      description: `Early warning "${w.ruleName}" raised on ${w.loanId}: ${w.message}`,
      after: w,
      actor: SYSTEM_ACTOR,
    });
  });
  touched.forEach((w) => {
    const previous = existing.find((x) => x.id === w.id);
    const autoResolved = w.status === 'Resolved' && previous?.status !== 'Resolved';
    createAuditLog({
      module: 'Loan Monitoring',
      action: autoResolved ? 'EWS_AUTO_RESOLVE' : 'EWS_REFRESH',
      entityType: 'Early Warning',
      entityId: w.id,
      fieldChanged: autoResolved ? 'status' : 'severity, message',
      oldValue: previous ? `${previous.status} | ${previous.severity} | ${previous.message}` : '',
      newValue: `${w.status} | ${w.severity} | ${w.message}`,
      description: autoResolved
        ? `Early warning "${w.ruleName}" auto-resolved on ${w.loanId} because the condition no longer applies.`
        : `Early warning "${w.ruleName}" refreshed on ${w.loanId}: ${w.severity}.`,
      before: previous,
      after: w,
      actor: SYSTEM_ACTOR,
    });
  });
  return { raised, resolved, updated };
}

export function acknowledgeWarning(id: string, remarks: string): void {
  const all = getAll('early_warnings');
  const w = all.find((x) => x.id === id);
  if (!w) return;
  const actor = getActor();
  const now = new Date().toISOString();
  const next = { ...w, status: 'Acknowledged' as const, acknowledgedBy: actor.id, acknowledgedAt: now, remarks: remarks || w.remarks, updatedAt: now, updatedBy: actor.id };
  setAll('early_warnings', all.map((x) => (x.id === id ? next : x)));
  const loan = getAll('loans').find((l) => l.id === w.loanId);
  createAuditLog({
    module: 'Loan Monitoring',
    action: 'EWS_ACKNOWLEDGE',
    entityType: 'Early Warning',
    entityId: id,
    fieldChanged: 'status',
    oldValue: w.status,
    newValue: 'Acknowledged',
    description: `Early warning "${w.ruleName}" acknowledged on ${loan?.accountNo ?? w.loanId}${remarks ? `: ${remarks}` : ''}`,
    before: w,
    after: next,
  });
}

export function resolveWarning(id: string, remarks: string): void {
  const all = getAll('early_warnings');
  const w = all.find((x) => x.id === id);
  if (!w) return;
  const actor = getActor();
  const now = new Date().toISOString();
  const next = { ...w, status: 'Resolved' as const, resolvedOn: todayISO(), remarks: remarks || w.remarks, updatedAt: now, updatedBy: actor.id };
  setAll('early_warnings', all.map((x) => (x.id === id ? next : x)));
  const loan = getAll('loans').find((l) => l.id === w.loanId);
  createAuditLog({
    module: 'Loan Monitoring',
    action: 'EWS_RESOLVE',
    entityType: 'Early Warning',
    entityId: id,
    fieldChanged: 'status',
    oldValue: w.status,
    newValue: 'Resolved',
    description: `Early warning "${w.ruleName}" manually resolved on ${loan?.accountNo ?? w.loanId}${remarks ? `: ${remarks}` : ''}`,
    before: w,
    after: next,
  });
}

/** Full re-scan triggered by the user or after a CBS import; posts a notification when critical alerts exist. */
export function runEarlyWarningScan(source: string): { raised: number; resolved: number; updated: number } {
  const res = syncEarlyWarnings();
  const critical = getAll('early_warnings').filter((w) => w.status === 'Open' && w.severity === 'Critical').length;
  createAuditLog({ module: 'Loan Monitoring', action: 'EWS_SCAN', entityType: 'Early Warning', entityId: 'PORTFOLIO', description: `${source}: early-warning scan – ${res.raised} raised, ${res.resolved} auto-resolved, ${res.updated} refreshed` });
  if (res.raised > 0 && critical > 0) pushNotification({ title: 'Critical early warnings', message: `${critical} critical early-warning alert(s) are open.`, type: 'Critical', route: '/loan-monitoring?tab=alerts', source: 'Loan Monitoring' });
  return res;
}

