/* Node-side verification of Modules 5, 6 and 7: legal ops, report engine (all reports + filters), documents, borrower profile. */
import './shim';
import * as storage from '../src/services/storage';
import { registerLoanHooks } from '../src/services/loanService';
import { runIntegrityChecks } from '../src/services/integrity';
import * as legal from '../src/services/legalOps';
import * as info from '../src/services/infoOps';
import { identifyLegalCandidates } from '../src/services/legalEngine';
import { REPORT_CATALOG, runReport } from '../src/services/reportEngine';
import { buildTimeline, expiryAlerts } from '../src/services/infoEngine';
import { computeDashboard, EMPTY_FILTERS } from '../src/services/monitoring';
import { computeScopeInsights } from '../src/services/analyticsEngine';
import { addDays, todayISO } from '../src/utils/format';

let pass = 0;
let fail = 0;
const ok = (cond: boolean, name: string, extra = '') => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? '  ✓' : '  ✗'} ${name}${extra ? ' — ' + extra : ''}`);
};
const throws = (fn: () => unknown, name: string) => {
  try {
    fn();
    ok(false, name + ' (no error)');
  } catch (e) {
    ok(true, name, (e as Error).message.slice(0, 80));
  }
};
const g = storage.getAll;
const today = todayISO();
storage.initializeDatabase();
registerLoanHooks();

console.log('1. seed + integrity');
for (const c of ['court_diary', 'legal_costs', 'auctions', 'work_orders', 'section33', 'legal_referrals', 'guarantors'] as const) ok(g(c).length > 0, `${c} seeded`, `${g(c).length}`);
const rep = runIntegrityChecks((c) => g(c) as never);
ok(rep.totalFailures === 0, 'integrity', `${rep.totalChecked} checked; ${rep.checks.filter((c) => c.failures.length).map((c) => c.id + ':' + c.failures[0]).join(' | ')}`);

console.log('2. legal identification & cases');
const ident = identifyLegalCandidates(legal.legalDataNow(), today, legal.legalParamsNow());
ok(ident.candidates.length > 0, 'candidates identified', `${ident.candidates.length}`);
const liveWithOpenCase = new Set(g('legal_cases').filter((c) => c.status !== 'Closed').map((c) => c.loanId));
ok(ident.candidates.every((c) => !liveWithOpenCase.has(c.loan.id)), 'no candidate already has an open case');
const cand = ident.candidates[0];
const lawyer = g('panel_lawyers')[0];
const loanBefore = { ...storage.getItem('loans', cand.loan.id)! };
const auditBefore = g('audit_logs').length;
throws(() => legal.createLegalCase({ loanId: cand.loan.id, caseType: 'Civil Suit', court: '', district: 'Dhaka', lawyerId: lawyer.id, filingDate: today, stage: 'Filed' }), 'case without court rejected');
const nc = legal.createLegalCase({ loanId: cand.loan.id, caseType: 'Artha Rin Adalat Suit', court: 'Artha Rin Adalat, Dhaka (1st Court)', district: 'Dhaka', lawyerId: lawyer.id, filingDate: addDays(today, -3), stage: 'Filed', nextHearingDate: addDays(today, 10), remarks: 'verify' });
ok(g('audit_logs').length > auditBefore, 'case creation audited');
ok(storage.getItem('legal_cases', nc.id)?.nextHearingDate === addDays(today, 10), 'next hearing stored');
ok(g('court_diary').some((e) => e.caseId === nc.id && e.date === addDays(today, 10) && e.status === 'Scheduled'), 'hearing diary entry created');
const loanAfter = storage.getItem('loans', cand.loan.id)!;
ok(loanAfter.outstanding === loanBefore.outstanding && loanAfter.overdue === loanBefore.overdue, 'opening a case does not change the balance');
ok(!identifyLegalCandidates(legal.legalDataNow(), today, legal.legalParamsNow()).candidates.some((c) => c.loan.id === cand.loan.id), 'loan no longer a candidate');
throws(() => legal.createLegalCase({ loanId: cand.loan.id, caseType: 'Artha Rin Adalat Suit', court: 'Artha Rin Adalat, Dhaka (1st Court)', district: 'Dhaka', lawyerId: lawyer.id, filingDate: today, stage: 'Filed' }), 'duplicate open case of the same type rejected');

console.log('3. diary & hearings');
const other = g('panel_lawyers').find((l) => l.id !== lawyer.id)!;
const asg = legal.assignLawyer(nc.id, other.id, 'verify reassignment');
ok(asg.lawyerId === other.id, 'lawyer reassigned');
legal.addDiaryEntry({ caseId: nc.id, entryType: 'Hearing', date: addDays(today, 4), title: 'Earlier hearing', notes: '' });
ok(storage.getItem('legal_cases', nc.id)!.nextHearingDate === addDays(today, 4), 'next hearing = earliest scheduled');
const diary = g('court_diary').find((e) => e.caseId === nc.id && e.date === addDays(today, 4))!;
throws(() => legal.recordHearing({ caseId: nc.id, diaryId: diary.id, date: today, result: 'Completed', outcome: '', stageAfter: 'Filed' }), 'hearing without outcome rejected');
const after = legal.recordHearing({ caseId: nc.id, diaryId: diary.id, date: today, result: 'Adjourned', outcome: 'Adjourned for evidence', stageAfter: 'Hearing', nextDate: addDays(today, 20) });
ok(after.stage === 'Hearing', 'stage updated after hearing');
ok(g('court_diary').find((e) => e.id === diary.id)?.status === 'Adjourned', 'diary entry marked adjourned');
ok(storage.getItem('legal_cases', nc.id)!.nextHearingDate === addDays(today, 20), 'next hearing = date fixed at the latest hearing');
ok(g('court_diary').filter((e) => e.caseId === nc.id && e.status === 'Scheduled' && e.entryType === 'Hearing').length === 1, 'only one hearing remains scheduled');

console.log('4. costs');
const lc = legal.addLegalCost({ caseId: nc.id, costType: 'Court Fee', amount: 25000, date: today, description: 'Filing fee', payee: 'Court', status: 'Paid', voucherNo: 'V-1' });
ok(lc.amount === 25000 && storage.getItem('loans', cand.loan.id)!.outstanding === loanBefore.outstanding, 'cost recorded; loan untouched');
throws(() => legal.addLegalCost({ caseId: nc.id, costType: 'Court Fee', amount: -5, date: today, description: 'bad', payee: 'x', status: 'Paid' }), 'negative cost rejected');

console.log('5. auction: readiness, result, proceeds');
const colls = g('collaterals').filter((c) => c.loanId === cand.loan.id);
ok(colls.length > 0, 'candidate loan has collateral', `${colls.length}`);
const au = legal.createAuction({ caseId: nc.id, collateralId: colls[0].id, auctionType: 'Mortgage property auction (Artha Rin)', reservePrice: 1_000_000, auctionDate: addDays(today, 30), venue: 'Court', attempt: 1 });
ok(au.status !== 'Sold', 'auction created', au.status);
throws(() => legal.recordAuctionResult(au.id, { result: 'Sold', bidder: 'X', soldAmount: 400_000, saleDate: today }), 'sale below 50% of reserve rejected');
throws(() => legal.addPublication(au.id, { newspaper: 'Late Paper', language: 'English', publishedOn: addDays(today, 40), adRef: 'X', cost: 0, recordCost: false }), 'publication dated in the future rejected');
legal.addPublication(au.id, { newspaper: 'Prothom Alo', language: 'Bangla', publishedOn: addDays(today, -1), adRef: 'AD-1', cost: 20000, recordCost: true });
legal.addPublication(au.id, { newspaper: 'The Daily Star', language: 'English', publishedOn: addDays(today, -1), adRef: 'AD-2', cost: 25000, recordCost: true });
ok(g('legal_costs').filter((c) => c.auctionId === au.id).length === 2, 'publication costs recorded as auction costs');
// make the auction date today-or-past to record a result
legal.updateAuction(au.id, { auctionDate: today });
try {
  const sold = legal.recordAuctionResult(au.id, { result: 'Sold', bidder: 'Verify Bidder', soldAmount: 1_200_000, saleDate: today });
  ok(sold.status === 'Sold', 'auction sold');
  const lnow = storage.getItem('loans', cand.loan.id)!;
  ok(lnow.outstanding === loanBefore.outstanding, 'recording a sale never changes the loan');
  const recBefore = g('recoveries').length;
  const posted = legal.postAuctionProceeds(au.id, { amount: 500_000, date: today, mode: 'Bank Transfer', reference: 'AUC-1' });
  ok(g('recoveries').length === recBefore + 1 && posted.recovery.source === 'Auction / Legal', 'explicit proceeds create one recovery (Auction / Legal)');
  ok(storage.getItem('loans', cand.loan.id)!.outstanding < loanBefore.outstanding, 'loan reduced only after explicit posting');
  throws(() => legal.postAuctionProceeds(au.id, { amount: 800_000, date: today, mode: 'Bank Transfer' }), 'posting more than the sale amount rejected');
} catch (e) {
  ok(false, 'auction result flow', (e as Error).message);
}

console.log('6. work orders');
const wo = legal.createWorkOrder({ loanId: cand.loan.id, caseId: nc.id, collateralId: colls[0].id, vendorName: 'Verify Docs Ltd', vendorType: 'Registration agent', workType: 'Mutation (khatian) update', orderDate: addDays(today, -2), dueDate: addDays(today, 30), totalFee: 100000, advance: 30000 });
ok(wo.payments.length === 1 && wo.payments[0].kind === 'Advance', 'advance recorded as first payment');
throws(() => legal.recordWorkOrderPayment(wo.id, { kind: 'Remaining', amount: 50000, date: today }), 'final payment that does not clear the balance rejected');
throws(() => legal.recordWorkOrderPayment(wo.id, { kind: 'Part', amount: 90000, date: today }), 'part payment exceeding the balance rejected');
legal.recordWorkOrderPayment(wo.id, { kind: 'Part', amount: 20000, date: today });
legal.recordWorkOrderPayment(wo.id, { kind: 'Remaining', amount: 50000, date: today });
ok(storage.getItem('work_orders', wo.id)!.payments.reduce((s, p) => s + p.amount, 0) === 100000, 'payments total the fee exactly');

console.log('7. Section 33');
const s33 = legal.createSection33('33(5)', nc.id);
ok(s33.pendingDocs.length > 0, '33(5) record with pending documents', `${s33.pendingDocs.length}`);
throws(() => legal.createSection33('33(5)', nc.id), 'duplicate 33(5) rejected');
legal.setSection33Doc(s33.id, s33.pendingDocs[0].name, true);
ok(storage.getItem('section33', s33.id)!.pendingDocs[0].received === true, 'document marked received');

console.log('8. close case');
throws(() => legal.setCaseStatus(nc.id, 'Closed', ''), 'closing without a reason rejected');

console.log('9. report engine: every report runs; filters change results');
let allRun = true;
for (const r of REPORT_CATALOG) {
  try {
    const res = runReport({ reportType: r.type, groupBy: r.groupBy?.[0] });
    if (!res.columns.length || !res.title) allRun = false;
    console.log(`     ${r.type.padEnd(36)} rows=${String(res.rows.length).padStart(4)} cols=${res.columns.length}`);
  } catch (e) {
    allRun = false;
    console.log(`     ✗ ${r.type}: ${(e as Error).message}`);
  }
}
ok(allRun, `all ${REPORT_CATALOG.length} reports run`);
const rAll = runReport({ reportType: 'Dynamic Recovery Report', groupBy: 'None (detail list)' });
const reg = g('regions')[0].id;
const rReg = runReport({ reportType: 'Dynamic Recovery Report', groupBy: 'None (detail list)', regionId: reg });
ok(rReg.rows.length > 0 && rReg.rows.length < rAll.rows.length, 'region filter narrows Dynamic Recovery Report', `${rAll.rows.length} → ${rReg.rows.length}`);
const rProd = runReport({ reportType: 'Classified Loan List', product: g('loans')[0].product });
const rCl = runReport({ reportType: 'Classified Loan List' });
ok(rProd.rows.length <= rCl.rows.length, 'product filter on classified list', `${rCl.rows.length} → ${rProd.rows.length}`);
const rDate = runReport({ reportType: 'Dynamic Call Report', groupBy: 'None (detail list)', from: addDays(today, -30), to: today });
const rCalls = runReport({ reportType: 'Dynamic Call Report', groupBy: 'None (detail list)' });
ok(rDate.rows.length <= rCalls.rows.length, 'date filter on call report', `${rCalls.rows.length} → ${rDate.rows.length}`);
const rGrp = runReport({ reportType: 'Dynamic Recovery Report', groupBy: 'Branch' });
const sumAmt = (rows: typeof rAll.rows, key: string) => rows.reduce((s, r) => s + Number(r[key] ?? 0), 0);
const key = rGrp.columns.find((c) => /collect|amount|recover/i.test(c.header) && c.numeric)?.key;
const keyD = rAll.columns.find((c) => /amount/i.test(c.header) && c.numeric)?.key;
if (key && keyD) ok(Math.abs(sumAmt(rGrp.rows, key) - sumAmt(rAll.rows, keyD)) < 2, 'grouped total equals detail total', `${sumAmt(rGrp.rows, key)} vs ${sumAmt(rAll.rows, keyD)}`);
else ok(false, 'could not find numeric columns to compare', `${rGrp.columns.map((c) => c.header).join(',')} | ${rAll.columns.map((c) => c.header).join(',')}`);
const top3 = runReport({ reportType: 'Top RM Performance', topN: 3 });
ok(top3.rows.length <= 3 && top3.rows.length > 0, 'Top RM Performance honours top N', `${top3.rows.length}`);

console.log('10. scope insights');
const data = {
  loans: g('loans'), customers: g('customers'), branches: g('branches'), rms: g('rms'), recoveries: g('recoveries'), ptps: g('ptps'), legal: g('legal_cases'),
  writeOffs: g('write_offs'), visits: g('visits'), calls: g('calls'), audits: [], history: g('dpd_history'), collaterals: g('collaterals'),
};
const dHead = computeDashboard(data, EMPTY_FILTERS, today);
const iHead = computeScopeInsights(data, EMPTY_FILTERS, today, dHead, 'head');
ok(iHead.variance === iHead.collected - iHead.target, 'variance = collected − target');
ok(iHead.units.length === g('regions').length, 'head scope compares regions', `${iHead.units.length}`);
const fReg = { ...EMPTY_FILTERS, regionId: reg };
const dReg = computeDashboard(data, fReg, today);
const iReg = computeScopeInsights(data, fReg, today, dReg, 'region');
ok(dReg.kpi.outstanding < dHead.kpi.outstanding && iReg.unitLabel === 'Branch', 'region scope narrows and compares branches', `${iReg.units.length} branches`);
ok(Math.abs(iReg.units.reduce((s, u) => s + u.outstanding, 0) - dReg.kpi.outstanding) < 2, 'branch outstandings add up to the region');
ok(iHead.legal.byStage.reduce((s, x) => s + x.count, 0) === iHead.legal.open + iHead.legal.onHold || iHead.legal.byStage.length > 0, 'legal stage breakdown present');

console.log('11. documents');
const cust = g('customers')[0];
const myLoan = g('loans').find((l) => l.customerId === cust.id)!;
throws(() => info.addDocument({ title: 'X', category: 'Loan Documents', docType: '' }), 'document without type rejected');
throws(() => info.addDocument({ title: 'Orphan', category: 'Loan Documents', docType: 'Sanction Letter' }), 'borrower document without borrower rejected');
const d1 = info.addDocument({ title: 'Verify Trade License', category: 'KYC Documents', docType: 'Trade License', customerId: cust.id, loanId: myLoan.id, issueDate: addDays(today, -300), expiryDate: addDays(today, 20) });
ok(!!d1.dmsRef && d1.dmsStatus === 'Pending sync', 'DMS reference generated locally, status Pending sync', d1.dmsRef);
const al = expiryAlerts({ documents: g('documents'), collaterals: g('collaterals'), customers: g('customers'), loans: g('loans') } as never, today, 60, 36);
ok(al.some((a) => a.documentId === d1.id || a.title?.includes('Verify Trade License')), 'expiring document appears in alerts');
throws(() => info.renewDocument(d1.id, { expiryDate: addDays(today, 10) }), 'renew with earlier expiry rejected');
const d2 = info.renewDocument(d1.id, { expiryDate: addDays(today, 400) });
ok(d2.version === 2 && d2.expiryDate === addDays(today, 400), 'renewal raises version and expiry');
ok(info.simulateDmsSync([d1.id]) === 1 && storage.getItem('documents', d1.id)!.dmsStatus === 'Synced', 'simulated DMS sync');
throws(() => info.deleteDocument(d1.id), 'active document cannot be deleted');
info.setDocumentStatus(d1.id, 'Archived');
info.deleteDocument(d1.id);
ok(!storage.getItem('documents', d1.id), 'archived document deleted');

console.log('12. borrower profile, guarantors, communications, timeline');
throws(() => info.updateBorrowerProfile(cust.id, { phone: 'abc' }), 'invalid phone rejected');
info.updateBorrowerProfile(cust.id, { occupation: 'Verified Occupation' });
ok(storage.getItem('customers', cust.id)!.occupation === 'Verified Occupation', 'profile updated');
const kyc = info.verifyKyc(cust.id, 'Checked NID and TL');
ok(kyc.kycStatus === 'Verified' && !!kyc.kycReviewDue, 'KYC verified with next review date');
const gu = info.addGuarantor({ loanId: myLoan.id, name: 'Verify Guarantor', relation: 'Brother', guaranteeType: 'Personal', nid: '1234567890123', phone: '01711111111', address: 'Dhaka', occupation: 'Business', netWorth: 5_000_000, guaranteeAmount: 2_000_000, kycStatus: 'Verified' });
ok(gu.customerId === cust.id && gu.status === 'Active', 'guarantor added to the borrower');
throws(() => info.addGuarantor({ loanId: myLoan.id, name: 'Verify Guarantor', relation: 'Brother', guaranteeType: 'Personal', nid: '1234567890123', phone: '01711111111', address: 'Dhaka', occupation: 'Business', netWorth: 1, guaranteeAmount: 1, kycStatus: 'Verified' }), 'duplicate guarantor rejected');
const cm = info.logCommunication({ loanId: myLoan.id, channel: 'Email', direction: 'Outbound', subject: 'Verify mail', summary: 'Sent reminder' });
ok(cm.customerId === cust.id, 'communication logged against borrower');
const tl = buildTimeline(info.timelineDataNow(), { customerId: cust.id });
ok(tl.length > 0 && tl.every((e, i, a) => i === 0 || a[i - 1].at >= e.at), 'timeline sorted newest first', `${tl.length} events`);
ok(tl.some((e) => e.kind === 'Communication') && tl.some((e) => e.kind === 'Payment' || e.kind === 'PTP' || e.kind === 'Call'), 'timeline mixes communications and recovery actions');
const tlLegal = buildTimeline(info.timelineDataNow(), { customerId: myLoan.customerId });
ok(tlLegal.every((e) => !e.customerId || e.customerId === cust.id), 'timeline limited to the borrower');

const rep2 = runIntegrityChecks((c) => g(c) as never);
ok(rep2.totalFailures === 0, 'integrity after all operations', rep2.checks.filter((c) => c.failures.length).map((c) => c.id + ':' + c.failures[0]).join(' | '));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
