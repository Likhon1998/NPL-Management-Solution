/* Node-side verification of storage hardening + cross-module behaviour (uses an in-memory localStorage shim). */
import { ls } from './shim';
import * as storage from '../src/services/storage';
import { registerLoanHooks, updateLoanAndRefreshRelatedData, recomputeAllLoans, applyRecoveryEffect } from '../src/services/loanService';
import * as repo from '../src/services/repository';
import * as biz from '../src/services/business';

let pass = 0;
let fail = 0;
const ok = (cond: boolean, name: string, extra = '') => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? '  ✓' : '  ✗'} ${name}${extra ? ' — ' + extra : ''}`);
};
const count = (c: any) => storage.getAll(c).length;

console.log('1. fresh start');
let rep = storage.initializeDatabase();
registerLoanHooks();
ok(rep.action === 'fresh-seed', 'first start seeds', rep.action);
const spec: [string, number][] = [['customers', 100], ['loans', 150], ['branches', 10], ['regions', 3], ['rms', 12], ['panel_lawyers', 5]];
spec.forEach(([c, n]) => ok(count(c) === n, `${c} = ${n}`, String(count(c))));
ok(count('users') === 24, 'users = 24 (1 admin, 1 head, 1 HO, 4 supervisors, 3 legal, 2 auditors, 12 RMs)');
const idsBefore = storage.getAll('loans').map((l) => l.id).join(',');
let integ = storage.checkDatabaseIntegrity();
ok(integ.ok, 'relationship integrity passes on fresh seed', `${integ.totalChecked} checked, ${integ.totalFailures} failures`);
integ.checks.filter((c) => c.failures.length).forEach((c) => console.log('     ', c.label, c.failures.slice(0, 3)));

console.log('2. refresh does not duplicate / keeps changes');
const loan0 = storage.getAll('loans').find((l) => l.status === 'Active' && l.outstanding > 0 && l.dpd > 0)!;
repo.updateRecord('loans', loan0.id, { charges: loan0.charges + 5000 } as any, { silent: true });
const edited = storage.getItem('loans', loan0.id)!;
rep = storage.initializeDatabase();
ok(rep.action === 'ok' && rep.seeded.length === 0, 'second start seeds nothing', `${rep.action}, seeded ${rep.seeded.length}`);
ok(count('loans') === 150 && storage.getAll('loans').map((l) => l.id).join(',') === idsBefore, 'no duplicate loans');
ok(storage.getItem('loans', loan0.id)!.charges === edited.charges, 'edit persisted');
ok(storage.getItem('loans', loan0.id)!.outstanding === biz.calculateOutstanding(storage.getItem('loans', loan0.id)!), 'outstanding re-derived from components after edit');

console.log('3. recovery -> loan balance update (waterfall) and reversal');
const l1 = storage.getItem('loans', loan0.id)!;
const amt = Math.min(100000, l1.outstanding);
const before = { out: l1.outstanding, claim: l1.totalClaim, ovd: l1.overdue };
const rec = repo.createRecord('recoveries', { loanId: l1.id, rmId: l1.rmId, amount: amt, date: new Date().toISOString().slice(0, 10), mode: 'Cash', reference: 'T-1', remarks: '' } as any);
applyRecoveryEffect(rec, 1);
const l2 = storage.getItem('loans', l1.id)!;
ok(l2.outstanding === before.out - amt, 'outstanding reduced by recovery', `${before.out} -> ${l2.outstanding}`);
ok(l2.totalClaim === before.claim - amt, 'total claim reduced by recovery');
ok(l2.overdue <= before.ovd, 'overdue not increased');
const recStored = storage.getItem('recoveries', rec.id)!;
ok(!!recStored.allocation, 'allocation stored on recovery for reversal');
applyRecoveryEffect(recStored, -1);
const l3 = storage.getItem('loans', l1.id)!;
ok(l3.outstanding === before.out && l3.totalClaim === before.claim, 'reversal restores balances');

console.log('4. updateLoanAndRefreshRelatedData: restructure + settle');
const target = storage.getAll('loans').find((l) => l.status === 'Active' && l.dpd > 30 && l.dpd < 200 && l.id !== loan0.id)!;
const rpatch = biz.restructureLoanPatch(target, { newTenureMonths: 48, newInterestRate: 10 });
const rl = updateLoanAndRefreshRelatedData(target.id, rpatch, {})!;
ok(rl.dpd === 0 && rl.status === 'Rescheduled' && rl.classification === 'Standard' && rl.overdue === 0, 'restructure resets DPD/overdue, status Rescheduled');
ok(rl.historicalClassification !== 'Standard' || target.historicalClassification === 'Standard', 'historical classification retained');
const sl = updateLoanAndRefreshRelatedData(target.id, biz.settleLoanPatch(storage.getItem('loans', target.id)!), {})!;
ok(sl.status === 'Settled' && sl.outstanding === 0 && sl.totalClaim === 0, 'settle zeroes balances');

console.log('5. related records refresh the loan');
const l5 = storage.getAll('loans').find((l) => l.status === 'Active' && l.dpd > 0 && l.recoveryStatus === 'Regular Follow-up' && !storage.getAll('legal_cases').some((c) => c.loanId === l.id) && !storage.getAll('ptps').some((p) => p.loanId === l.id && p.status === 'Pending'))!;
const rsBefore = l5.recoveryStatus;
repo.createRecord('ptps', { loanId: l5.id, rmId: l5.rmId, promisedDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10), promisedAmount: 10000, paidAmount: 0, mode: 'Cash', status: 'Pending', remarks: '' } as any);
ok(storage.getItem('loans', l5.id)!.recoveryStatus === 'PTP Active', 'new pending PTP sets loan recovery status', `${rsBefore} -> ${storage.getItem('loans', l5.id)!.recoveryStatus}`);
repo.createRecord('collaterals', { loanId: l5.id, type: 'Land', description: 'x', ownerName: 'x', location: 'x', marketValue: 1e7, forcedSaleValue: 8e6, valuationDate: '2026-01-01', valuer: 'x', mortgageType: 'Lien', lienStatus: 'Registered', status: 'Held' } as any);
ok(/FSV/.test(storage.getItem('loans', l5.id)!.collateralSummary), 'new collateral updates collateral summary', storage.getItem('loans', l5.id)!.collateralSummary);

console.log('6. DPD ages with calendar (recomputeAllLoans is idempotent)');
const r1 = recomputeAllLoans({ source: 'test' });
const r2 = recomputeAllLoans({ source: 'test' });
ok(r2.changed === 0, 'second recompute changes nothing', `first changed ${r1.changed}, second ${r2.changed}`);

console.log('7. audit trail');
ok(storage.getAll('audit_logs').some((a) => a.description.includes('Loan') && a.module), 'audit log has loan events');
ok(storage.getAll('field_history').length > 0, 'field history present');

console.log('8. export / import');
const exp = storage.exportAllData();
const json = JSON.stringify(exp);
const snapLoans = JSON.stringify(storage.getAll('loans'));
repo.updateRecord('customers', storage.getAll('customers')[0].id, { phone: '01700000000' } as any, { silent: true });
const imp = storage.importAllData(JSON.parse(json));
ok(JSON.stringify(storage.getAll('loans')) === snapLoans && imp.integrity.ok, 'export → import round-trip restores data', `integrity ok=${imp.integrity.ok}`);
const bad1 = JSON.parse(json);
delete bad1.collections.loans;
let threw = false;
try { storage.importAllData(bad1); } catch { threw = true; }
ok(threw && JSON.stringify(storage.getAll('loans')) === snapLoans, 'import missing core collection is rejected, data untouched');
const bad2 = JSON.parse(json);
bad2.collections.rms = [{ name: 'no id' }];
threw = false;
try { storage.importAllData(bad2); } catch { threw = true; }
ok(threw && count('rms') === 12, 'import with record lacking id is rejected, data untouched');
const bad3 = JSON.parse(json);
bad3.schemaVersion = undefined;
threw = false;
try { storage.importAllData(bad3); } catch { threw = true; }
ok(threw, 'legacy/unknown schema backup is rejected');
threw = false;
try { storage.importAllData('not an object'); } catch { threw = true; }
ok(threw, 'non-object import rejected');
const orphan = JSON.parse(json);
orphan.collections.ptps[0].loanId = 'LN-99999';
const imp2 = storage.importAllData(orphan);
ok(!imp2.integrity.ok && imp2.integrity.checks.some((c) => c.id === 'ptp-loan' && c.failures.length === 1), 'integrity checker flags an orphan PTP on import');
storage.importAllData(JSON.parse(json));

console.log('9. corrupted LocalStorage');
repo.updateRecord('customers', storage.getAll('customers')[1].id, { phone: '01711111111' } as any, { silent: true });
ls.setItem('ncc_demo_v1_audit_logs', '{not json');
rep = storage.initializeDatabase();
ok(rep.action === 'repaired' && count('audit_logs') > 0, 'corrupt non-core collection is repaired alone', rep.details[0]);
ok(storage.getAll('customers')[1].phone === '01711111111', 'other collections keep user changes');
ls.setItem('ncc_demo_v1_ptps', JSON.stringify([{ id: 'A' }, { id: 'A' }]));
rep = storage.initializeDatabase();
ok(rep.action === 'repaired' && count('ptps') === 112, 'duplicate ids detected', rep.details[0]);
ls.setItem('ncc_demo_v1_loans', 'null');
rep = storage.initializeDatabase();
ok(rep.action === 'reset' && count('loans') === 150 && storage.checkDatabaseIntegrity().ok, 'corrupt core collection triggers clean reset', rep.details.join(' | '));
ls.setItem('ncc_demo_v1_customers', JSON.stringify([1, 2, 3]));
rep = storage.initializeDatabase();
ok(rep.action === 'reset' && count('customers') === 100, 'wrongly shaped records trigger reset');
ls.setItem('ncc_demo_v1_meta', '%%%');
rep = storage.initializeDatabase();
ok(rep.action === 'schema-migrated' && count('loans') === 150, 'unreadable metadata → clean re-seed', rep.action);
ls.removeItem('ncc_demo_v1_ptps');
rep = storage.initializeDatabase();
ok(rep.seeded.length === 1 && rep.seeded[0] === 'ptps' && count('ptps') === 112, 'a missing collection is seeded on its own');

console.log('10. reset');
repo.updateRecord('customers', storage.getAll('customers')[0].id, { phone: '01722222222' } as any, { silent: true });
storage.resetDemoData();
ok(storage.getAll('customers')[0].phone !== '01722222222' && count('loans') === 150, 'reset restores seed');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
