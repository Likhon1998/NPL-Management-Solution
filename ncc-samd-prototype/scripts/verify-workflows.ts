/* End-to-end verification of LocalStorage lifecycle + Workflows A through F. */
import './shim';
import * as storage from '../src/services/storage';
import { registerLoanHooks } from '../src/services/loanService';
import { runIntegrityChecks } from '../src/services/integrity';
import { createRecord, removeRecord, updateRecord } from '../src/services/repository';
import { allocateLoans, createPtp, createTask, recordCall, recordPtpPayment, recordVisitOutcome, scheduleVisit, setPtpStatus, setTaskStatus } from '../src/services/rmOps';
import { computePtpAnalytics, computeRmDashboard, EMPTY_RM_FILTERS, EMPTY_PTP_FILTERS } from '../src/services/rmEngine';
import { calculatePTPKeptRatio } from '../src/services/business';
import { buildTimeline, expiryAlerts } from '../src/services/infoEngine';
import { timelineDataNow } from '../src/services/infoOps';
import { computeDashboard, EMPTY_FILTERS } from '../src/services/monitoring';
import { monitoringSnapshot, runReport } from '../src/services/reportEngine';
import { addDiaryEntry, addLegalCost, assignLawyer, createLegalCase, recordHearing } from '../src/services/legalOps';
import { CASE_TYPES, COURTS, identifyLegalCandidates, legalDashboard } from '../src/services/legalEngine';
import { addBbValuationRecord, createSecurity } from '../src/services/collateralOps';
import { buildSecurityRows } from '../src/services/collateralEngine';
import { advanceSettlementWorkflow, createSettlementProposal, prefillFromLoan, recordSettlementPayment, submitDraftSettlement } from '../src/services/settlementOps';
import { addWriteOffExpense, addWriteOffFollowUp, executeWriteOffAccount, recordWriteOffPayment } from '../src/services/writeOffOps';
import { summarizeWriteOffDashboard } from '../src/services/writeOffEngine';
import { isLiveLoan } from '../src/services/derived';
import { addDays, todayISO } from '../src/utils/format';

let pass = 0;
let fail = 0;
const ok = (cond: boolean, name: string, extra = '') => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? '  ✓' : '  ✗'} ${name}${extra ? ' — ' + extra : ''}`);
};

const today = todayISO();
const g = storage.getAll;
storage.resetDemoData();
registerLoanHooks();

console.log('1. LocalStorage Lifecycle (Create / Edit / Delete / Refresh / Export / Import / Reset)');
const initialLoanCount = g('loans').length;
const tmpHoliday = createRecord('holidays', { date: addDays(today, 20), name: 'Verification Test Holiday', type: 'Bank' });
ok(g('holidays').some((h) => h.id === tmpHoliday.id), 'Create persists record in LocalStorage');
updateRecord('holidays', tmpHoliday.id, { name: 'Verification Holiday Edited' });
ok(g('holidays').find((h) => h.id === tmpHoliday.id)?.name === 'Verification Holiday Edited', 'Edit updates record in LocalStorage');
const initAfterRefresh = storage.initializeDatabase();
ok(initAfterRefresh.seeded.length === 0 && g('loans').length === initialLoanCount, 'Simulated refresh preserves edits and never duplicates seed data');
ok(g('holidays').find((h) => h.id === tmpHoliday.id)?.name === 'Verification Holiday Edited', 'Edited record survives simulated refresh');
removeRecord('holidays', tmpHoliday.id);
ok(!g('holidays').some((h) => h.id === tmpHoliday.id), 'Delete removes record cleanly');
const backupJson = storage.exportAllData();
ok(backupJson.collections.loans.length === initialLoanCount, 'Export captures full database JSON');
storage.importAllData(backupJson);
ok(g('loans').length === initialLoanCount, 'Import restores database JSON cleanly');

console.log('\n2. Workflow A — Loan Recovery');
const wfALoan = g('loans').find((l) => isLiveLoan(l) && l.dpd > 60 && l.outstanding > 500000)!;
const targetRm = g('rms').find((r) => r.status === 'Active' && r.id !== wfALoan.rmId)!;
const allocRes = allocateLoans([wfALoan.id], targetRm.id, { method: 'Reassignment', reason: 'Workflow A verification assignment', moveOpenItems: true });
ok(allocRes.moved === 1 && storage.getItem('loans', wfALoan.id)?.rmId === targetRm.id, 'Loan assigned to RM cleanly');
const taskA = createTask({ title: 'Follow up with borrower for Workflow A', description: 'Verify cash flow', rmId: targetRm.id, loanId: wfALoan.id, category: 'Call', priority: 'High', dueDate: today });
setTaskStatus(taskA.id, 'Completed', 'Borrower contacted and follow-up scheduled');
const callA = recordCall({ loanId: wfALoan.id, callDate: new Date().toISOString(), direction: 'Outbound', outcome: 'Commitment', durationSec: 180, sentiment: 'Cooperative', notes: 'Workflow A verification call' });
const ptpDateA = addDays(today, 11);
const ptpA = createPtp({ loanId: wfALoan.id, promisedAmount: 50000, promisedDate: ptpDateA, mode: 'Bank Transfer', confidence: 'High', sentiment: 'Cooperative', remarks: 'Workflow A PTP' });
const visitA = scheduleVisit({ loanId: wfALoan.id, rmId: targetRm.id, visitDate: today, visitTime: '11:30', purpose: 'Recovery Follow-up', notes: 'Workflow A field visit' });
recordVisitOutcome(visitA.id, { outcome: 'Borrower Met – Payment Promised', notes: 'Met MD at office', borrowerMet: true, date: today, time: '11:45', gps: { lat: 23.733, lng: 90.417, accuracyM: 12 } });
const rmDataNow = () => ({
  rms: g('rms'), users: g('users'), loans: g('loans'), customers: g('customers'), branches: g('branches'),
  recoveries: g('recoveries'), ptps: g('ptps'), calls: g('calls'), visits: g('visits'), tasks: g('rm_tasks'),
  schedules: g('call_schedules'), escalations: g('escalations'), allocations: g('allocations'),
  history: g('dpd_history'), collaterals: g('collaterals'), legal: g('legal_cases'), warnings: g('early_warnings'),
});

const rmDashA = computeRmDashboard(rmDataNow(), { ...EMPTY_RM_FILTERS, rmId: targetRm.id }, today);
ok(rmDashA.total.assignedLoans >= 1 && rmDashA.total.callsMade >= 1 && rmDashA.total.visitsCompleted >= 1 && rmDashA.total.ptpObtained >= 1, 'RM dashboard reflects assigned loan, call, PTP & visit');
const tlA = buildTimeline(timelineDataNow(), { loanId: wfALoan.id });
ok(['Allocation', 'Task', 'Call', 'PTP', 'Visit'].every((k) => tlA.some((e) => e.kind === k)), 'Recovery activity timeline contains Allocation, Task, Call, PTP, and Visit events');
ok(!!callA.call.id && !!ptpA.id, 'Call and PTP persisted');

console.log('\n3. Workflow B — PTP and Payment');
const ptpDateB = addDays(today, 12);
const wfBLoan = g('loans').find((l) => isLiveLoan(l) && l.id !== wfALoan.id && l.outstanding > 200000 && !g('ptps').some((p) => p.loanId === l.id && p.promisedDate === ptpDateB))!;
const outBeforeB = wfBLoan.outstanding;
const dashBeforeB = computeDashboard(monitoringSnapshot(), EMPTY_FILTERS, today);
const ptpB = createPtp({ loanId: wfBLoan.id, promisedAmount: 40000, promisedDate: ptpDateB, mode: 'Cheque', confidence: 'Medium', sentiment: 'Cooperative', remarks: 'Workflow B PTP' });
setPtpStatus(ptpB.id, 'Kept', { remarks: 'Marked kept before payment' });
ok(storage.getItem('loans', wfBLoan.id)?.outstanding === outBeforeB, 'Marking PTP Kept alone does NOT alter loan balance');
const payResB = recordPtpPayment(ptpB.id, { amount: 40000, date: today, mode: 'Cheque', reference: 'CHQ-WFB-001', remarks: 'Workflow B simulated payment' });
const outAfterB = storage.getItem('loans', wfBLoan.id)!.outstanding;
const dashAfterB = computeDashboard(monitoringSnapshot(), EMPTY_FILTERS, today);
const ptpAnaB = computePtpAnalytics(rmDataNow(), EMPTY_PTP_FILTERS, today);
ok(payResB.recovery.amount === 40000 && outAfterB === outBeforeB - 40000, 'Separate simulated payment updates loan recovery balance');
ok(dashAfterB.kpi.recovery >= dashBeforeB.kpi.recovery + 40000, 'Executive dashboard metrics reflect recovery payment');
ok(calculatePTPKeptRatio(g('ptps')).kept >= 1 && ptpAnaB.kpi.kept >= 1, 'PTP analytics updated');
ok(g('audit_logs').some((a) => a.entityId === payResB.recovery.id || a.description.includes('CHQ-WFB-001')), 'Audit log records payment & PTP actions');

console.log('\n4. Workflow C — Legal');
const legalData0 = {
  loans: g('loans'), customers: g('customers'), cases: g('legal_cases'), notices: g('legal_notices'),
  diary: g('court_diary'), costs: g('legal_costs'), auctions: g('auctions'), workOrders: g('work_orders'),
  section33: g('section33'), referrals: g('legal_referrals'), lawyers: g('panel_lawyers'), ptps: g('ptps'),
  collaterals: g('collaterals'), recoveries: g('recoveries'),
};
const cand = identifyLegalCandidates(legalData0, today);
ok(cand.candidates.length > 0, 'Legal identification finds candidate loan(s)');
const targetLoanC = cand.candidates.find((r) => !g('legal_cases').some((c) => c.loanId === r.loan.id && c.status !== 'Closed'))?.loan
  ?? g('loans').find((l) => isLiveLoan(l) && !g('legal_cases').some((c) => c.loanId === l.id))!;
const lawyers = g('panel_lawyers').filter((w) => w.status === 'Active');
const lawyer1 = lawyers[0];
const lawyer2 = lawyers[1] ?? lawyers[0];
const caseC = createLegalCase({
  loanId: targetLoanC.id, caseType: CASE_TYPES[0], court: COURTS[0],
  district: 'Dhaka', filingDate: today, stage: 'Filed', lawyerId: lawyer1.id, claimAmount: targetLoanC.totalClaim, remarks: 'Workflow C suit filed',
}, { fromReferral: true });
if (lawyer2.id !== lawyer1.id) assignLawyer(caseC.id, lawyer2.id, 'Conflict check reassignment');
const hearingEntryC = addDiaryEntry({ caseId: caseC.id, entryType: 'Hearing', date: addDays(today, 14), time: '10:30', title: 'First hearing', notes: 'Summons return' });
const costC = addLegalCost({ caseId: caseC.id, costType: 'Court Fee', amount: 25000, date: today, description: 'Stamp duty for plaint', payee: 'Artha Rin Court Cash', status: 'Paid', voucherNo: 'VCH-WFC-01' });
recordHearing({ caseId: caseC.id, diaryId: hearingEntryC.id, date: today, result: 'Completed', outcome: 'Summons issued against borrower', stageAfter: 'Summons', nextDate: addDays(today, 30) });
const legalDashC = legalDashboard({ ...legalData0, loans: g('loans'), cases: g('legal_cases'), diary: g('court_diary'), costs: g('legal_costs') }, today);
const caseRepC = runReport({ reportType: 'Dynamic Case Report', groupBy: 'None (detail list)' });
ok(legalDashC.kpi.openCases >= 1 && g('legal_cases').find((c) => c.id === caseC.id)?.stage === 'Summons', 'Case stage updated & reflected in Legal Dashboard');
ok(caseRepC.rows.some((r) => r.caseNo === caseC.caseNo && Number(r.cost) >= costC.amount), 'Legal case & legal cost reflected in Legal Reports');

console.log('\n5. Workflow D — Collateral');
const loanD = g('loans').find((l) => isLiveLoan(l))!;
const expSoon = addDays(today, 25);
const secD = createSecurity({
  loanId: loanD.id, type: 'Commercial Property', mortgageType: 'Registered Mortgage',
  description: 'Workflow D Commercial Floor', ownerName: 'Md. Workflow Owner', location: 'Banani, Dhaka',
  marketValue: 12000000, forcedSaleValue: 9000000, valuationDate: today, valuer: 'Dhaka Valuers Ltd.',
  lienStatus: 'Registered', status: 'Held', insurancePolicyNo: 'POL-WFD-99', insuranceCompany: 'Sadharan Bima',
  insuranceIssueDate: addDays(today, -340), insuranceExpiry: expSoon, insuredValue: 10000000, reminderEnabled: true, reminderDaysBefore: 60,
});
addBbValuationRecord({
  collateralId: secD.id, valuationKind: 'Revaluation', valuationDate: today, valuationVendor: 'Apex Survey BD',
  bbEnlistmentRef: 'BB-VAL-2026', marketValue: 13000000, forcedSaleValue: 9750000, bbCompliant: true, remarks: 'Workflow D revaluation',
});
const secRowsD = buildSecurityRows(g('collaterals'), g('loans'), g('customers'), g('collateral_valuations'), today, 36);
const secRowD = secRowsD.find((r) => r.securityId === secD.id)!;
const alertsD = expiryAlerts({ documents: g('documents'), customers: g('customers'), collaterals: g('collaterals'), loans: g('loans') }, today, 60, 36);
ok(secRowD.valuationCount === 2 && secRowD.presentMarketValue === 13000000 && secRowD.insuranceStatus === 'Expiring (≤60d)', 'Security, BB revaluation, and 60d insurance alert updated');
ok(alertsD.some((a) => a.collateralId === secD.id), 'Expiry alert appears in unified Expiry Alerts');
ok(g('collaterals').some((c) => c.id === secD.id && c.loanId === loanD.id), 'Security linked to borrower loan for Borrower Profile');

console.log('\n6. Workflow E — Settlement');
const loanE = g('loans').find((l) => isLiveLoan(l) && l.id !== wfALoan.id && l.id !== wfBLoan.id && l.interest > 10000 && l.outstanding > 300000 && !g('settlements').some((s) => s.loanId === l.id && !['Rejected', 'Settled'].includes(s.status)))!;
const outBeforeE = loanE.outstanding;
const dashRecBeforeE = computeDashboard(monitoringSnapshot(), EMPTY_FILTERS, today).kpi.recovery;
const preE = prefillFromLoan(loanE);
const propE = createSettlementProposal({
  ...preE,
  loanId: loanE.id,
  waivedChargedInterest: Math.round(preE.chargedInterest * 0.4),
  waivedInterestSuspense: 0,
  waivedUnappliedInterest: 0,
  penaltyWaiver: preE.penalAndCharges,
  costOfFund: 0, legalCost: 0, auctionCost: 0, miscCost: 0,
  installmentCount: 1, interestRatePct: 0, gracePeriodMonths: 0,
  startDate: today, expiryDate: addDays(today, 30), justification: 'Workflow E settlement proposal',
}, 'Draft');
submitDraftSettlement(propE.id);
advanceSettlementWorkflow(propE.id, 'Branch Approved', 'Branch recommended');
const approvedE = advanceSettlementWorkflow(propE.id, 'Approved', 'Recovery Head approved')!;
ok(approvedE.status === 'Approved' && storage.getItem('loans', loanE.id)?.outstanding === outBeforeE, 'Approving settlement does NOT alter loan balance');
ok(computeDashboard(monitoringSnapshot(), EMPTY_FILTERS, today).kpi.recovery === dashRecBeforeE, 'Recovery dashboard untouched before settlement payment is recorded');
const payAmtE = Math.min(approvedE.settlementAmount, 100000);
recordSettlementPayment(approvedE.id, payAmtE, today, 'Bank Transfer', 'PO-WFE-01', 'Workflow E settlement tranche');
const dashRecAfterE = computeDashboard(monitoringSnapshot(), EMPTY_FILTERS, today).kpi.recovery;
ok(storage.getItem('loans', loanE.id)!.outstanding < outBeforeE && dashRecAfterE >= dashRecBeforeE + payAmtE, 'Recording separate settlement payment updates loan balance and recovery dashboard');

console.log('\n7. Workflow F — Write-Off');
const loanF = g('loans').find((l) => isLiveLoan(l) && l.id !== loanE.id && l.classification === 'Bad/Loss')!;
const woF = createRecord('write_offs', {
  loanId: loanF.id, proposedDate: today, proposedAmount: loanF.outstanding, interestSuspense: loanF.interestSuspense,
  provisionHeld: loanF.outstanding, reason: 'Workflow F write-off test', status: 'Approved', proposedBy: 'Test Officer',
  approver: 'Recovery Head', targetRecoveryAmount: Math.round(loanF.outstanding * 0.3),
});
executeWriteOffAccount(woF.id, 'Executed for Workflow F verification');
addWriteOffExpense({ writeOffId: woF.id, category: 'Legal costs', date: today, amount: 15000, payee: 'Panel Counsel', voucherNo: 'EXP-WFF-1', remarks: 'Execution fee' });
addWriteOffFollowUp({ writeOffId: woF.id, followUpDate: today, method: 'Phone Call', contactPerson: 'Borrower MD', outcome: 'Agreed partial deposit', nextFollowUpDate: addDays(today, 7), status: 'In Progress' });
const woDashBefore = summarizeWriteOffDashboard(g('write_offs'), g('loans'), g('customers'), g('branches'), g('rms'), g('recoveries'), g('write_off_expenses'), g('write_off_followups'));
recordWriteOffPayment({ writeOffId: woF.id, date: today, mode: 'Cash', amount: 85000, reference: 'WO-PAY-F1', remarks: 'Workflow F post-write-off recovery' });
const woDashAfter = summarizeWriteOffDashboard(g('write_offs'), g('loans'), g('customers'), g('branches'), g('rms'), g('recoveries'), g('write_off_expenses'), g('write_off_followups'));
ok(woDashAfter.totalRecovered >= woDashBefore.totalRecovered + 85000, 'Post-write-off recovery updates Write-Off Dashboard');
ok(storage.getItem('loans', loanF.id)?.status === 'Written Off', 'Loan preserves Written Off status after post-WO payment');

console.log('\n8. Final Referential Integrity + Clean Demo Reset');
const integrity = runIntegrityChecks(g);
ok(integrity.totalFailures === 0, 'Global integrity check passes after all workflows', `${integrity.totalChecked} records, ${integrity.totalFailures} failures`);
storage.resetDemoData();
ok(g('loans').length === initialLoanCount && !g('legal_cases').some((c) => c.id === caseC.id), 'Demo reset cleanly restores initial seed state');

console.log(`\nSummary: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
