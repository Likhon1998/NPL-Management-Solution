import { buildSeedData } from '../src/data/seed';
import { runIntegrityChecks } from '../src/services/integrity';
import type { CollectionName } from '../src/types';

const t0 = Date.now();
const seed = buildSeedData() as Record<string, any[]>;
const ms = Date.now() - t0;
const get = (<T>(c: CollectionName) => (seed[c] ?? []) as T[]) as never;
const report = runIntegrityChecks(get);

console.log(`seed built in ${ms}ms`);
console.log('counts', JSON.stringify(report.counts));
console.log('bytes', Object.entries(seed).map(([k, v]) => `${k}:${JSON.stringify(v).length}`).join(' '));
console.log(`integrity: ${report.totalChecked} records checked, ${report.totalFailures} failures`);
for (const c of report.checks) if (c.failures.length) console.log(' ✗', c.label, '\n    ', c.failures.slice(0, 5).join('\n     '), c.failures.length > 5 ? `… (+${c.failures.length - 5})` : '');

const loans = seed.loans;
const by = (f: (l: any) => string) => loans.reduce((m: any, l) => ((m[f(l)] = (m[f(l)] ?? 0) + 1), m), {});
console.log('loan status', JSON.stringify(by((l) => l.status)));
console.log('classification', JSON.stringify(by((l) => l.classification)));
console.log('recoveryStatus', JSON.stringify(by((l) => l.recoveryStatus)));
const cust = seed.customers;
console.log('borrowerType', JSON.stringify(cust.reduce((m: any, c) => ((m[c.borrowerType] = (m[c.borrowerType] ?? 0) + 1), m), {})));
console.log('retailType', JSON.stringify(cust.reduce((m: any, c) => ((m[c.retailType ?? '-'] = (m[c.retailType ?? '-'] ?? 0) + 1), m), {})));
const roleOf = new Map(seed.roles.map((r) => [r.id, r.name]));
console.log('roles', JSON.stringify(seed.users.reduce((m: any, u) => ((m[roleOf.get(u.roleId)] = (m[roleOf.get(u.roleId)] ?? 0) + 1), m), {})));
console.log('ptp', JSON.stringify(seed.ptps.reduce((m: any, p) => ((m[p.status] = (m[p.status] ?? 0) + 1), m), {})));
console.log('settlement', JSON.stringify(seed.settlements.reduce((m: any, p) => ((m[p.status] = (m[p.status] ?? 0) + 1), m), {})));
console.log('writeoff', JSON.stringify(seed.write_offs.reduce((m: any, p) => ((m[p.status] = (m[p.status] ?? 0) + 1), m), {})));
console.log('restructuring', JSON.stringify(seed.restructurings.reduce((m: any, p) => ((m[p.status] = (m[p.status] ?? 0) + 1), m), {})));
const sum = (k: string) => loans.reduce((s, l) => s + (l[k] ?? 0), 0);
console.log('portfolio outstanding', sum('outstanding'), 'overdue', sum('overdue'), 'claim', sum('totalClaim'), 'suspense', sum('interestSuspense'));
console.log('sample loan', JSON.stringify(loans.find((l) => l.dpd > 120 && l.status === 'Active'), null, 1));
const bad = loans.filter((l) => [l.principalOutstanding, l.interest, l.penalInterest, l.charges, l.outstanding, l.overdue, l.dueAmount, l.totalClaim, l.dpd].some((n) => !Number.isFinite(n) || n < 0));
console.log('loans with invalid numbers', bad.length);
const future = ['recoveries', 'calls', 'visits', 'audit_logs', 'comm_logs'].map((c) => [c, seed[c].filter((r) => (r.createdAt ?? '') > new Date().toISOString()).length]);
console.log('future-dated createdAt', JSON.stringify(future));
