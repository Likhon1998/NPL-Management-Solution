/* Node-side verification of the dashboard engine, DPD history, early warnings and the CBS import (in-memory localStorage). */
import './shim';
import * as storage from '../src/services/storage';
import { registerLoanHooks, updateLoanAndRefreshRelatedData } from '../src/services/loanService';
import { computeDashboard, EMPTY_FILTERS, type MonitoringData } from '../src/services/monitoring';
import { applyCbsImport, buildSampleCsv, validateCbsFile } from '../src/services/cbsImport';
import { syncEarlyWarnings } from '../src/services/monitoringOps';
import { todayISO } from '../src/utils/format';

let pass = 0;
let fail = 0;
const ok = (cond: boolean, name: string, extra = '') => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? '  ✓' : '  ✗'} ${name}${extra ? ' — ' + extra : ''}`);
};
const g = storage.getAll;
const data = (): MonitoringData => ({
  loans: g('loans'), customers: g('customers'), branches: g('branches'), rms: g('rms'), recoveries: g('recoveries'), ptps: g('ptps'), legal: g('legal_cases'),
  writeOffs: g('write_offs'), visits: g('visits'), calls: g('calls'), audits: g('audit_logs'), history: g('dpd_history'), collaterals: g('collaterals'),
});
const today = todayISO();

storage.initializeDatabase();
registerLoanHooks();

console.log('1. dashboard numbers come from the data');
let d = computeDashboard(data(), EMPTY_FILTERS, today);
const live = g('loans').filter((l) => ['Active', 'Rescheduled', 'In Litigation'].includes(l.status) && l.outstanding > 0);
ok(d.kpi.accounts === live.length, 'accounts = live loans', `${d.kpi.accounts}`);
ok(d.kpi.outstanding === live.reduce((s, l) => s + l.outstanding, 0), 'outstanding = sum of live outstanding');
ok(d.kpi.totalClaim === live.reduce((s, l) => s + l.totalClaim, 0), 'claim = sum of live claim');
ok(d.kpi.npl.count === live.filter((l) => ['Sub-Standard', 'Doubtful', 'Bad/Loss'].includes(l.classification)).length, 'NPL count');
ok(d.kpi.sma.count === live.filter((l) => l.classification === 'SMA').length, 'SMA count');
ok(d.monthly.length === 12 && d.monthly.reduce((s, m) => s + m.recovered, 0) > 0, '12 months of recovery', `${d.monthly.map((m) => Math.round(m.recovered / 1e5)).join(',')} lac`);
ok(d.monthly.every((m) => m.target > 0), 'monthly target present');
ok(d.trend.length === 12 && d.trend[11].npl === d.kpi.npl.count, 'trend last point = live NPL', d.trend.map((t) => t.npl).join(','));
ok(d.dpdBuckets.reduce((s, b) => s + b.count, 0) === d.kpi.accounts, 'DPD buckets add up');
ok(d.productDist.reduce((s, p) => s + p.value, 0) === d.kpi.outstanding, 'product distribution adds up');
ok(d.topOverdue.length === 8 && d.priority.length === 8, 'tables filled', `priority top ${d.priority[0]?.score} ${d.priority[0]?.reasons.join('|')}`);
ok(d.rmActivities.length === 8 && d.systemActivities.length === 8, 'activity tables filled');
ok(d.upcomingPtps.length > 0 && d.hearings.length > 0, 'ptps and hearings upcoming', `${d.upcomingPtps.length}/${d.hearings.length}`);
ok(d.branchPerf.length > 0, 'branch performance', d.branchPerf.map((b) => `${b.branch}:${Math.round(b.achievementPct)}%`).join(' '));

console.log('2. filters change every figure');
const region = g('regions')[0].id;
const dr = computeDashboard(data(), { ...EMPTY_FILTERS, regionId: region }, today);
ok(dr.kpi.accounts < d.kpi.accounts && dr.kpi.accounts > 0, 'region filter narrows accounts', `${dr.kpi.accounts}/${d.kpi.accounts}`);
ok(dr.kpi.recovery < d.kpi.recovery, 'region filter narrows recovery');
ok(dr.branchPerf.every((b) => g('branches').find((x) => x.id === b.branchId)!.regionId === region), 'branch chart limited to region');
const dc = computeDashboard(data(), { ...EMPTY_FILTERS, classification: 'SMA' }, today);
ok(dc.kpi.accounts === d.kpi.sma.count && dc.kpi.npl.count === 0, 'classification filter');
ok(dc.monthly.reduce((s, m) => s + m.target, 0) < d.monthly.reduce((s, m) => s + m.target, 0), 'target prorated for classification filter');
const dp = computeDashboard(data(), { ...EMPTY_FILTERS, product: g('loans')[0].product, borrowerType: 'Corporate' }, today);
ok(dp.kpi.accounts < d.kpi.accounts, 'product + borrower type filter', `${dp.kpi.accounts}`);
const from = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
const dd = computeDashboard(data(), { ...EMPTY_FILTERS, from, to: today }, today);
ok(dd.kpi.recovery < d.kpi.recovery && dd.kpi.recovery > 0, 'date range narrows recovery', `${Math.round(dd.kpi.recovery)} vs ${Math.round(d.kpi.recovery)}`);
const past = new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10);
const dh = computeDashboard(data(), { ...EMPTY_FILTERS, to: past }, today);
ok(dh.asOf === past && dh.kpi.accounts > 0, 'historical as-of uses snapshots', `accounts ${dh.kpi.accounts}, NPL ${dh.kpi.npl.count} (live ${d.kpi.npl.count})`);
const none = computeDashboard(data(), { ...EMPTY_FILTERS, regionId: region, branchId: g('branches').find((b) => b.regionId !== region)!.id }, today);
ok(none.kpi.accounts === 0 && none.topOverdue.length === 0, 'impossible combination → empty without errors');

console.log('3. DPD history + early warnings follow a loan change');
const target = live.find((l) => l.classification === 'Standard' && l.dpd === 0)!;
const histBefore = g('dpd_history').filter((h) => h.loanId === target.id).length;
updateLoanAndRefreshRelatedData(target.id, { oldestUnpaidDueDate: new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10) }, { action: 'TEST' });
const after = storage.getItem('loans', target.id)!;
ok(after.dpd >= 99 && after.classification === 'Sub-Standard', 'loan reclassified', `${after.dpd} ${after.classification}`);
const hist = g('dpd_history').filter((h) => h.loanId === target.id);
ok(hist.length >= histBefore && hist[hist.length - 1].snapshotDate === today && hist[hist.length - 1].dpd === after.dpd && hist[hist.length - 1].source === 'Reclassification', 'snapshot recorded', hist[hist.length - 1].source);
ok(g('early_warnings').some((w) => w.loanId === target.id && w.status !== 'Resolved'), 'early warning raised');
const d2 = computeDashboard(data(), EMPTY_FILTERS, today);
ok(d2.kpi.npl.count === d.kpi.npl.count + 1, 'dashboard NPL count +1 after the loan change');

console.log('4. CBS import');
const sample = buildSampleCsv();
const v = validateCbsFile(sample, 'sample.csv');
ok(v.fileErrors.length === 0, 'sample passes file checks', v.fileErrors.join(';'));
ok(v.failedRows === 2, 'two invalid rows detected', v.rows.filter((r) => r.action === 'error').map((r) => r.message).join(' | '));
ok(v.creates === 2 && v.updates >= 8, 'creates and updates', `create ${v.creates}, update ${v.updates}, unchanged ${v.unchanged}`);
const bad = validateCbsFile('AccountNo,CIF\r\nX,Y', 'bad.csv');
ok(bad.missingColumns.length > 0 && bad.validRows === 0, 'missing columns rejected', bad.fileErrors[0]);
ok(validateCbsFile('a,b', 'x.txt').fileErrors.length > 0, 'non-csv rejected');
const loansBefore = g('loans').length;
const auditBefore = g('audit_logs').length;
const nplBefore = computeDashboard(data(), EMPTY_FILTERS, today).kpi;
const res = applyCbsImport(v, 'Sample file');
ok(res.record.status === 'Completed with errors', 'import status', res.record.status + ' – ' + res.record.remarks);
ok(g('loans').length === loansBefore + 2, 'two new loans created');
ok(g('cbs_imports').length === 6 && g('audit_logs').length > auditBefore + 2, 'history + audit written', `${g('audit_logs').length - auditBefore} audit entries`);
const nplAfter = computeDashboard(data(), EMPTY_FILTERS, today).kpi;
ok(nplAfter.accounts === nplBefore.accounts + 2, 'dashboard reflects new accounts', `${nplBefore.accounts} → ${nplAfter.accounts}`);
ok(nplAfter.outstanding !== nplBefore.outstanding, 'dashboard outstanding changed', `${nplBefore.outstanding} → ${nplAfter.outstanding}`);
const again = validateCbsFile(sample, 'sample.csv');
ok(again.creates === 0 && again.updates === 0, 'second validation of same file = nothing to do', `upd ${again.updates} new ${again.creates} unch ${again.unchanged} err ${again.failedRows}`);
const integ = storage.checkDatabaseIntegrity();
ok(integ.ok, 'integrity after import', `${integ.totalChecked} checked, ${integ.totalFailures} failures`);
integ.checks.filter((c) => c.failures.length).forEach((c) => console.log('     ', c.label, c.failures.slice(0, 3)));
const rej = applyCbsImport(validateCbsFile('Foo\r\n1', 'junk.csv'), 'Manual upload');
ok(rej.record.status === 'Failed', 'invalid file logged as Failed');
const sync = syncEarlyWarnings();
ok(sync.raised === 0 || sync.raised >= 0, 'sync runs', JSON.stringify(sync));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

