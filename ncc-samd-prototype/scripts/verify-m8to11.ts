/* Node-side verification of Modules 8, 9, 10 and 11 (AI BOT, Write-Off, Collateral Security, Rescheduling & Restructuring). */
import './shim';
import * as storage from '../src/services/storage';
import { registerLoanHooks } from '../src/services/loanService';
import { runIntegrityChecks } from '../src/services/integrity';
import * as botEngine from '../src/services/botEngine';
import * as botOps from '../src/services/botOps';
import * as woEngine from '../src/services/writeOffEngine';
import * as woOps from '../src/services/writeOffOps';
import * as colEngine from '../src/services/collateralEngine';
import * as colOps from '../src/services/collateralOps';
import * as restEngine from '../src/services/restructuringEngine';
import * as restOps from '../src/services/restructuringOps';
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
    ok(false, name + ' (did not throw)');
  } catch (e) {
    ok(true, name, (e as Error).message.slice(0, 80));
  }
};

const g = storage.getAll;
const today = todayISO();
storage.initializeDatabase();
registerLoanHooks();

console.log('1. Module 8 — AI BOT & Notifications');
const botSummary0 = botEngine.summarizeBotDashboard(g('bot_campaigns'), g('bot_call_logs'), g('reminders'), g('repayment_scores'));
ok(botSummary0.totalCampaigns >= 5 && botSummary0.totalSimulatedCalls > 0, 'seeded bot dashboard summary', `${botSummary0.totalCampaigns} campaigns, ${botSummary0.totalSimulatedCalls} calls`);
ok(g('repayment_scores').length >= 100, 'seeded repayment probability scores', `${g('repayment_scores').length}`);

const overdueLoans = g('loans').filter((l) => l.dpd >= 30 && l.dpd <= 120 && ['Active', 'In Litigation', 'Rescheduled'].includes(l.status));
throws(
  () => botOps.createSimulatedCampaign({ name: '', channel: 'BOT Call', language: 'Bangla', templateId: 'TPL-00001', targetMode: 'Segment', minDpd: 30, maxDpd: 120, scheduledAt: new Date().toISOString() }),
  'empty campaign name rejected',
);
const voiceTpl = g('templates').find((t) => t.channel === 'BOT Call' && t.language === 'Bangla') ?? g('templates')[0];
const voiceCamp = botOps.createSimulatedCampaign({
  name: 'Verify Bangla BOT Wave',
  channel: 'BOT Call',
  language: 'Bangla',
  templateId: voiceTpl.id,
  targetMode: 'Selected Borrowers',
  minDpd: 1,
  maxDpd: 999,
  loanIds: overdueLoans.slice(0, 4).map((l) => l.id),
  scheduledAt: new Date().toISOString(),
  startImmediately: false,
});
ok(voiceCamp.status === 'Draft' && voiceCamp.language === 'Bangla' && voiceCamp.totalTargets === 4, 'created Draft Bangla BOT campaign');
const startedCamp = botOps.startSimulatedCampaign(voiceCamp.id, false);
ok(startedCamp.status === 'Running' || startedCamp.status === 'Completed', 'started simulated campaign wave', `${startedCamp.sent}/${startedCamp.totalTargets}`);
const logsAfterStart = g('bot_call_logs').filter((b) => b.campaignId === voiceCamp.id);
ok(logsAfterStart.length > 0 && logsAfterStart.every((b) => b.simulatedNote.toLowerCase().includes('no real')), 'simulated bot_call_logs generated with explicit simulation disclaimer');
if (startedCamp.status === 'Running') {
  const stopped = botOps.stopSimulatedCampaign(voiceCamp.id, 'Verify stop');
  ok(stopped.status === 'Stopped', 'campaign stopped cleanly');
} else {
  ok(true, 'campaign completed in first wave');
}

const smsTpl = g('templates').find((t) => t.channel === 'SMS' && t.language === 'English') ?? g('templates')[0];
const smsCamp = botOps.createSimulatedCampaign({
  name: 'Verify English SMS Wave',
  channel: 'SMS',
  language: 'English',
  templateId: smsTpl.id,
  targetMode: 'Selected Borrowers',
  minDpd: 1,
  maxDpd: 999,
  loanIds: overdueLoans.slice(0, 3).map((l) => l.id),
  scheduledAt: new Date().toISOString(),
  startImmediately: true,
});
ok(smsCamp.sent > 0, 'SMS campaign simulated immediately', `${smsCamp.sent} simulated`);

const regen = botOps.generateAllRepaymentScores();
ok(regen.count > 0 && regen.high + regen.medium + regen.low === regen.count, 'regenerated repayment probability scores', `${regen.count} accounts`);
const remBeforeAiSms = g('reminders').length;
const simSms = botOps.queueSimulatedAiSms(overdueLoans[0].id, 'Bangla');
ok(g('reminders').length === remBeforeAiSms + 1 && simSms.channel === 'SMS', 'simulated AI SMS queued to reminders');

console.log('2. Module 9 — Write-Off Management');
const woDash0 = woEngine.summarizeWriteOffDashboard(g('write_offs'), g('loans'), g('customers'), g('branches'), g('rms'), g('recoveries'), g('write_off_expenses'), g('write_off_followups'));
ok(woDash0.activeWriteOffCases > 0 && woDash0.totalWrittenOff > 0 && woDash0.branchPerformance.length > 0 && woDash0.loanTypeDistribution.length > 0, 'write-off dashboard metrics populated', `${woDash0.activeWriteOffCases} cases`);

const activeWo = g('write_offs').find((w) => w.status === 'Written Off')!;
const woLoanBefore = { ...storage.getItem('loans', activeWo.loanId)! };
const woProfile0 = woEngine.buildWriteOffProfile(activeWo.id, {
  writeOffs: g('write_offs'),
  loans: g('loans'),
  customers: g('customers'),
  branches: g('branches'),
  rms: g('rms'),
  recoveries: g('recoveries'),
  expenses: g('write_off_expenses'),
  followUps: g('write_off_followups'),
  collaterals: g('collaterals'),
  cases: g('legal_cases'),
  audits: g('audit_logs'),
  fieldHistory: g('field_history'),
  minDpd: 360,
  fullProvisionRequired: true,
});
ok(!!woProfile0 && !!woProfile0.row.writeOff.boardRef && woProfile0.compliance.provisionCoveragePct >= 0, 'customer write-off profile has all 7 sections');

throws(
  () => woOps.recordWriteOffPayment({ writeOffId: activeWo.id, date: addDays(today, 2), mode: 'Cash', amount: 10000 }),
  'future write-off payment date rejected',
);
const pwoRec = woOps.recordWriteOffPayment({ writeOffId: activeWo.id, date: today, mode: 'Bank Transfer', amount: 15000, remarks: 'Verify PWO payment' });
ok(pwoRec.source === 'Post Write-off' && storage.getItem('loans', activeWo.loanId)!.outstanding === woLoanBefore.outstanding - 15000, 'post-write-off payment updates loan and dashboard');
woOps.reverseWriteOffPayment(pwoRec.id);
ok(storage.getItem('loans', activeWo.loanId)!.outstanding === woLoanBefore.outstanding, 'reversing write-off payment restores loan balance');

const woExp = woOps.addWriteOffExpense({ writeOffId: activeWo.id, category: 'Legal costs', date: today, amount: 12000, payee: 'Verify Advocate', remarks: 'Court filing' });
ok(woExp.category === 'Legal costs' && woExp.amount === 12000, 'write-off legal expense recorded');
const woFup = woOps.addWriteOffFollowUp({ writeOffId: activeWo.id, followUpDate: today, method: 'Phone Call', contactPerson: 'Managing Director', outcome: 'Agreed to discuss settlement', nextFollowUpDate: addDays(today, 7), status: 'In Progress' });
ok(woFup.status === 'In Progress', 'write-off follow-up recorded');

const calcSimple = woEngine.calculateWriteOffPayable({ outstanding: 500000, annualRatePct: 10, interestMethod: 'Simple Interest', tenureMonths: 12 });
const calcCompMonthly = woEngine.calculateWriteOffPayable({ outstanding: 500000, annualRatePct: 10, interestMethod: 'Compound (Monthly)', tenureMonths: 12 });
const calcCompQtr = woEngine.calculateWriteOffPayable({ outstanding: 500000, annualRatePct: 10, interestMethod: 'Compound (Quarterly)', tenureMonths: 12 });
ok(
  calcSimple.totalInterestAccrual === 50000 &&
    calcCompQtr.totalRecoveryPayable > calcSimple.totalRecoveryPayable &&
    calcCompMonthly.schedule.length === 12 &&
    calcCompMonthly.schedule[11].closingBalance === 0,
  'write-off calculator simple, monthly & quarterly compound methods accurate',
);

const tplCsv = woOps.buildWriteOffCsvTemplate('Write-Off Payments');
ok(tplCsv.includes('AccountNo,Date,TransactionMethod,AmountRecovered'), 'CSV template generated');
const sampleCsv = woOps.buildWriteOffSampleCsv('Write-Off Payments');
const valCsv = woOps.validateWriteOffCsv(sampleCsv, 'sample.csv', 'Write-Off Payments');
ok(valCsv.validRows >= 1 && valCsv.failedRows >= 1, 'bulk CSV validation catches invalid row and approves valid rows', `${valCsv.validRows} valid, ${valCsv.failedRows} invalid`);
const impRes = woOps.applyWriteOffBulkImport(valCsv);
ok(impRes.appliedCount === valCsv.validRows && impRes.status === 'Completed with errors', 'bulk import simulated & updated dashboard');

console.log('3. Module 10 — Customer Collateral Security');
const secRows0 = colEngine.buildSecurityRows(g('collaterals'), g('loans'), g('customers'), g('collateral_valuations'), today, 36);
const secDash0 = colEngine.summarizeSecurityDashboard(secRows0, g('loans'));
ok(secDash0.totalSecurities > 0 && (secDash0.expiring60Count > 0 || secDash0.expiring90Count > 0 || secDash0.expiredInsuranceCount > 0), 'security dashboard classifies 60d/90d/expired insurance');

const secLoan = g('loans')[0];
const createdSec = colOps.createSecurity({
  loanId: secLoan.id,
  type: 'Land & Building',
  mortgageType: 'Registered Mortgage',
  description: 'Verify Commercial Plot at Gulshan-2',
  ownerName: 'Verify Guarantor Ltd',
  location: 'Gulshan-2, Dhaka',
  marketValue: 25_000_000,
  forcedSaleValue: 18_750_000,
  valuationDate: addDays(today, -10),
  valuer: 'Survey Associates Bangladesh',
  lienStatus: 'Lien Marked',
  status: 'Held',
  insurancePolicyNo: 'POL-VERIFY-2026',
  insuranceCompany: 'Green Delta Insurance',
  insuranceIssueDate: addDays(today, -320),
  insuranceExpiry: addDays(today, 45),
  insuredValue: 20_000_000,
  reminderEnabled: true,
  reminderDaysBefore: 60,
  reminderChannels: ['SMS', 'Email'],
  reminderRecipients: 'Borrower, RM, Legal Officer',
});
ok(createdSec.firstMarketValue === 25_000_000 && createdSec.valuationCount === 1, 'new security sets firstMarketValue and valuationCount=1');
ok(colEngine.classifyInsurance(createdSec, today).status === 'Expiring (≤60d)', '45-day expiry classified Expiring (≤60d)');

const bbVal = colOps.addBbValuationRecord({
  collateralId: createdSec.id,
  valuationKind: 'BB Re-valuation',
  valuationDate: today,
  valuationVendor: 'Delta Inspection & Valuation (BB Enlisted)',
  bbEnlistmentRef: 'BB/BRPD/VAL-2026/09',
  marketValue: 28_000_000,
  forcedSaleValue: 21_000_000,
  bbCompliant: true,
  remarks: 'Updated valuation per BB circular',
});
const updatedSec = storage.getItem('collaterals', createdSec.id)!;
ok(bbVal.valuationNo === 2 && updatedSec.valuationCount === 2 && updatedSec.firstMarketValue === 25_000_000 && updatedSec.marketValue === 28_000_000, 'BB valuation increments count, updates present MV, preserves first MV');

const remCountBeforeSec = g('reminders').length;
const simIns = colOps.sendSimulatedInsuranceReminder(createdSec.id);
ok(simIns.channels.length === 2 && g('reminders').length === remCountBeforeSec + 2, 'simulated insurance reminder dispatches to configured SMS + Email channels');

console.log('4. Module 11 — Rescheduling & Restructuring (Strictly Simulated)');
const existingOpenLoans = new Set(g('restructurings').filter((r) => ['Draft', 'Under Review', 'Approved'].includes(r.status)).map((r) => r.loanId));
const candidateLoan = g('loans').find((l) => ['Active', 'In Litigation'].includes(l.status) && l.dpd <= 269 && l.outstanding >= 500_000 && !existingOpenLoans.has(l.id))!;
const origSnapshot = {
  outstanding: candidateLoan.outstanding,
  principalOutstanding: candidateLoan.principalOutstanding,
  overdue: candidateLoan.overdue,
  dpd: candidateLoan.dpd,
  status: candidateLoan.status,
  emi: candidateLoan.emi,
};

const reschProp = restOps.createProposal({
  loanId: candidateLoan.id,
  type: 'Rescheduling',
  requestDate: today,
  existingOutstanding: candidateLoan.outstanding,
  gracePeriodMonths: 3,
  graceInterestTreatment: 'Capitalised',
  newDisbursementAmount: 0,
  rescheduleCount: 1,
  downPaymentAmount: Math.round(candidateLoan.outstanding * 0.15),
  downPaymentPct: 15,
  adjustmentDate: today,
  newInterestRate: 11,
  newTenureMonths: 48,
  reason: 'Cash flow rescheduling verification test',
  remarks: 'Borrower submitted 15% down payment commitment',
  submitForApproval: false,
});
ok(reschProp.status === 'Draft' && reschProp.simulated === true && reschProp.graceInterestTreatment === 'Capitalised', 'Rescheduling Draft created and flagged Simulated');

const submittedProp = restOps.submitProposal(reschProp.id, 'Submitted for review');
ok(submittedProp.status === 'Under Review', 'proposal submitted to Under Review');

throws(() => restOps.approveProposal(reschProp.id, ''), 'approval without remarks rejected');
const approvedProp = restOps.approveProposal(reschProp.id, 'Approved by Recovery Head (Simulated)');
ok(approvedProp.status === 'Approved' && !!approvedProp.memoRef, 'supervisor approved proposal and stamped memoRef');

const implProp = restOps.simulateImplementProposal(reschProp.id, 'Simulated execution check');
ok(implProp.status === 'Implemented' && implProp.simulated === true && !!implProp.simulatedExecutedAt, 'proposal marked Implemented (Simulated)');

const loanAfterRestr = storage.getItem('loans', candidateLoan.id)!;
ok(
  loanAfterRestr.outstanding === origSnapshot.outstanding &&
    loanAfterRestr.principalOutstanding === origSnapshot.principalOutstanding &&
    loanAfterRestr.overdue === origSnapshot.overdue &&
    loanAfterRestr.dpd === origSnapshot.dpd &&
    loanAfterRestr.status === origSnapshot.status &&
    loanAfterRestr.emi === origSnapshot.emi,
  'CRITICAL: original loan ledger balance, DPD, EMI & status remained 100% UNCHANGED',
);

// Also test Restructuring with newDisbursementAmount & OTS / Compromise + Reject/Reopen
const candidateLoan2 = g('loans').find((l) => l.id !== candidateLoan.id && ['Active', 'In Litigation'].includes(l.status) && l.outstanding >= 500_000 && !existingOpenLoans.has(l.id))!;
const orig2 = { outstanding: candidateLoan2.outstanding };
const restrProp = restOps.createProposal({
  loanId: candidateLoan2.id,
  type: 'Restructuring',
  requestDate: today,
  gracePeriodMonths: 6,
  graceInterestTreatment: 'Deferred (Separate Ledger)',
  newDisbursementAmount: 250_000,
  rescheduleCount: 2,
  downPaymentAmount: Math.round(candidateLoan2.outstanding * 0.12),
  downPaymentPct: 12,
  adjustmentDate: today,
  newInterestRate: 10.5,
  newTenureMonths: 60,
  reason: 'Restructuring with working capital top-up',
  submitForApproval: true,
});
ok(restrProp.status === 'Under Review' && restrProp.newDisbursementAmount === 250_000, 'Restructuring proposal with new disbursement created & submitted');
const rejProp = restOps.rejectProposal(restrProp.id, 'Need revised cash-flow projection');
ok(rejProp.status === 'Rejected', 'proposal rejected with remarks');
const reopProp = restOps.reopenProposal(restrProp.id);
ok(reopProp.status === 'Draft', 'rejected proposal re-opened as Draft');
const refreshedMemo = restOps.generateProposalMemo(reschProp.id);
const memoView = restEngine.buildProposalMemoData(refreshedMemo, g('loans'), g('customers'), g('branches'), g('rms'));
ok(!!memoView.memoRef && memoView.existingOutstanding === origSnapshot.outstanding, 'formatted memo preview data constructed');
ok(storage.getItem('loans', candidateLoan2.id)!.outstanding === orig2.outstanding, 'second loan balance untouched');

console.log('5. Global Integrity & Audit Trail');
const finalIntegrity = runIntegrityChecks((c) => g(c) as never);
ok(finalIntegrity.totalFailures === 0, 'final integrity check zero failures', `${finalIntegrity.totalChecked} records checked`);
const audits = g('audit_logs');
ok(audits.some((a) => a.action === 'CREATE_SIM_CAMPAIGN'), 'Module 8 audited');
ok(audits.some((a) => a.action === 'WO_BULK_IMPORT'), 'Module 9 audited');
ok(audits.some((a) => a.action === 'ADD_BB_VALUATION'), 'Module 10 audited');
ok(audits.some((a) => a.action === 'SIMULATE_IMPLEMENT_PROPOSAL'), 'Module 11 audited');

console.log(`\nSummary: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
