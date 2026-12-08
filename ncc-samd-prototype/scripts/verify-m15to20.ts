/* Node-side verification of Modules 15, 16, 17, 18, 19 and 20. */
import './shim';
import * as storage from '../src/services/storage';
import { registerLoanHooks } from '../src/services/loanService';
import { runIntegrityChecks } from '../src/services/integrity';
import { createRecord, recordReadAudit, updateRecord } from '../src/services/repository';
import { addReminderToBorrowerTimeline, retriggerFailedReminder } from '../src/services/reminders';
import { acknowledgeJobAlert, retryFailedJobRun, runJob } from '../src/services/jobRunner';
import { simulateGpsPing } from '../src/services/gps';
import { calculateDetailedSettlement } from '../src/services/business';
import {
  advanceSettlementWorkflow,
  createSettlementProposal,
  prefillFromLoan,
  recordSettlementPayment,
  submitDraftSettlement,
} from '../src/services/settlementOps';
import { isLiveLoan } from '../src/services/derived';
import { addDays, addMonths, todayISO } from '../src/utils/format';

let pass = 0;
let fail = 0;
const ok = (cond: boolean, name: string, extra = '') => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? '  ✓' : '  ✗'} ${name}${extra ? ' — ' + extra : ''}`);
};

const g = storage.getAll;
storage.initializeDatabase();
registerLoanHooks();

console.log('1. Module 15 — Reminder History & Monitoring');
const rems = g('reminders');
const remStatuses = new Set(rems.map((r) => r.status));
ok(rems.length >= 300, '300+ reminders seeded', `${rems.length}`);
ok(
  ['Pending', 'Sent', 'Delivered', 'Failed', 'Opened'].every((s) => remStatuses.has(s as never)),
  'all 5 reminder statuses present (Pending, Sent, Delivered, Failed, Opened)',
);
ok(rems.some((r) => !!r.borrowerResponse && !!r.branchId && !!r.regionId), 'reminders include branch, region & borrower responses');

const failedRem = rems.find((r) => r.status === 'Failed')!;
const retriedRem = retriggerFailedReminder(failedRem.id);
ok(!!retriedRem && retriedRem.retryOfId === failedRem.id && retriedRem.status !== 'Failed', 're-trigger failed reminder creates simulated retry record', retriedRem?.id);

const tlTarget = rems.find((r) => !r.timelineAddedAt)!;
const commBefore = g('comm_logs').length;
const tlRes = addReminderToBorrowerTimeline(tlTarget.id);
ok(!!tlRes && g('comm_logs').length === commBefore + 1 && !!storage.getItem('reminders', tlTarget.id)?.timelineAddedAt, 'add reminder to borrower timeline links comm_log');

console.log('\n2. Module 16 — Scheduler Management');
const jobs = g('jobs');
const runs0 = g('job_runs');
ok(jobs.some((j) => j.jobType === 'CBS_CMS_SYNC'), 'CBS/CMS Sync job seeded');
ok(jobs.some((j) => j.jobType === 'DPD_REFRESH') && jobs.some((j) => j.jobType === 'REMINDER_DISPATCH'), 'DPD & Notification jobs seeded');
ok(runs0.some((r) => r.status === 'Failed' && !r.alertAcknowledged), 'open failure alert seeded for Failure Alerts');

const cbsJob = jobs.find((j) => j.jobType === 'CBS_CMS_SYNC')!;
const cbsImports0 = g('cbs_imports').length;
const cbsRun = runJob(cbsJob, 'Manual');
ok(cbsRun.status === 'Success' && cbsRun.recordsProcessed > 0 && g('cbs_imports').length === cbsImports0 + 1, 'CBS/CMS sync simulation logs execution and simulated import batch');

const failSim = runJob(cbsJob, 'Manual', { simulateFailure: true });
ok(failSim.status === 'Failed' && !failSim.alertAcknowledged, 'simulated job failure raises unacknowledged alert');
const retriedRun = retryFailedJobRun(failSim.id);
ok(!!retriedRun && retriedRun.status === 'Success' && !!storage.getItem('job_runs', failSim.id)?.alertAcknowledged, 'retry failed job run succeeds and acknowledges prior alert');
const otherAlert = g('job_runs').find((r) => r.status === 'Failed' && !r.alertAcknowledged);
if (otherAlert) acknowledgeJobAlert(otherAlert.id);
ok(!otherAlert || !!storage.getItem('job_runs', otherAlert.id)?.alertAcknowledged, 'failure alert acknowledgment persisted');

console.log('\n3. Module 17 — Centralized Audit Log');
const audits0 = g('audit_logs');
const actionSet = new Set(audits0.map((a) => a.action));
ok(
  ['CREATE', 'READ', 'UPDATE', 'LOGIN', 'LOGOUT', 'LOGIN_FAILED', 'JOB_RUN', 'CBS_IMPORT', 'COMM_DISPATCH', 'CONFIG_CHANGE'].every((a) => actionSet.has(a)),
  'audit log covers all required system, auth, CRUD, scheduler, import, comm & config events',
);
ok(audits0.every((a) => !!a.userId && !!a.userName && !!a.timestamp && !!a.module && !!a.action && !!a.entityId && a.fieldChanged !== undefined), 'every audit record includes User ID, Employee name, Timestamp, Module, Action, Record ID & Field Changed');
const beforeReadCount = audits0.length;
recordReadAudit('Centralized Audit Log', 'Audit Register', 'VERIFY-READ', 'Node verification read test');
ok(g('audit_logs').length === beforeReadCount + 1 && g('audit_logs').at(-1)?.action === 'READ', 'append-only READ audit log works');

console.log('\n4. Module 18 — GPS Tracking & RM Activity');
const rms = g('rms');
ok(
  rms.some((r) => r.fieldStatus === 'Active') && rms.some((r) => r.fieldStatus === 'Out of Office') && rms.some((r) => r.fieldStatus === 'Inactive'),
  'RMs seeded with Active, Inactive, and Out of Office field statuses',
);
const rm0 = rms[0];
const rmLoan = g('loans').find((l) => l.rmId === rm0.id && isLiveLoan(l))!;
const gpsCount0 = g('gps_logs').length;
const ping = simulateGpsPing(rm0.id, 'Visit', rmLoan.id);
ok(!!ping && g('gps_logs').length === gpsCount0 + 1, 'simulated GPS ping recorded without device GPS');
updateRecord('rms', rm0.id, { fieldStatus: 'Out of Office' }, { action: 'RM_STATUS_CHANGE', description: 'Verify RM status toggle' });
ok(storage.getItem('rms', rm0.id)?.fieldStatus === 'Out of Office', 'RM field status toggle persists');

console.log('\n5. Module 19 — Compliance Requirement');
const comp = g('compliance_items');
const groups = new Set(comp.map((c) => c.registerGroup));
ok(
  groups.has('Bangladesh Bank NPL Circulars') && groups.has('Internal SAM Protocols') && groups.has('CBS Controls (Apr 2024 v2.0)') && groups.has('DC/DR Infrastructure'),
  'all 4 compliance registers seeded (BB NPL, Internal SAM, CBS Controls Apr 2024 v2.0, DC/DR)',
);
ok(comp.every((c) => (c.demoValidationNote ?? '').toLowerCase().includes('demo')), 'compliance entries carry demo validation note');
const createdComp = createRecord('compliance_items', {
  reference: 'TEST-DCDR-99',
  title: 'Test DC/DR verification drill (Demo)',
  authority: 'IT Infrastructure',
  category: 'DC/DR Infrastructure',
  registerGroup: 'DC/DR Infrastructure',
  circularOrPolicyRef: 'DC/DR Requirement (Demo)',
  owner: 'Md. Rafiqul Islam',
  frequency: 'Quarterly',
  dueDate: addDays(todayISO(), 10),
  status: 'Pending',
  evidence: 'Pending upload',
  evidenceRef: 'EVD-TEST-99',
  evidenceFileName: 'dr_test_plan_demo.pdf',
  remarks: 'Added during verification',
  demoValidationNote: 'Demo example requiring bank validation',
});
ok(!!createdComp && storage.getItem('compliance_items', createdComp.id)?.evidenceFileName === 'dr_test_plan_demo.pdf', 'compliance item creation with evidence metadata persists');

console.log('\n6. Module 20 — Settlement Management');
const openLoanIds = new Set(g('settlements').filter((s) => !['Rejected', 'Settled'].includes(s.status)).map((s) => s.loanId));
const targetLoan = g('loans').find((l) => isLiveLoan(l) && !openLoanIds.has(l.id) && l.dpd >= 60)!;
const origOutstanding = targetLoan.outstanding;
const pf = prefillFromLoan(targetLoan);
const calc = calculateDetailedSettlement({
  ...pf,
  startDate: todayISO(),
  expiryDate: addMonths(todayISO(), 4),
  gracePeriodMonths: 1,
  interestRatePct: 6,
  installmentCount: 4,
  minRecoveryPct: 60,
});
ok(calc.finalSettlementAmount > 0 && calc.schedule.length === 4 && calc.waivedInterest > 0, 'detailed settlement calculator allocates waivers across charged, suspense & unapplied interest and builds schedule');

const draft = createSettlementProposal(
  {
    loanId: targetLoan.id,
    ...pf,
    startDate: todayISO(),
    expiryDate: addMonths(todayISO(), 4),
    gracePeriodMonths: 1,
    interestRatePct: 6,
    installmentCount: 4,
    justification: 'Verification test proposal',
  },
  'Draft',
);
ok(draft.status === 'Draft' && storage.getItem('loans', targetLoan.id)?.outstanding === origOutstanding, 'saving Draft settlement leaves original loan balance unchanged');

submitDraftSettlement(draft.id);
advanceSettlementWorkflow(draft.id, 'Branch Approved', 'Branch verified');
advanceSettlementWorkflow(draft.id, 'Approved', 'HO approved');
ok(
  storage.getItem('settlements', draft.id)?.status === 'Approved' &&
    storage.getItem('loans', targetLoan.id)?.outstanding === origOutstanding,
  'approving settlement does NOT alter original loan balance',
);

const halfPay = Math.round((draft.finalSettlementAmount ?? draft.settlementAmount) * 0.4);
const pay1 = recordSettlementPayment(draft.id, halfPay, todayISO(), 'Bank Transfer', 'SET-PAY-1', 'First installment');
ok(
  pay1.settlement.status === 'Partially Paid' &&
    !pay1.done &&
    storage.getItem('loans', targetLoan.id)!.outstanding < origOutstanding,
  'only simulated payment reduces loan balance & updates installment schedule',
);
const remPay = (draft.finalSettlementAmount ?? draft.settlementAmount) - pay1.settlement.paidAmount;
const pay2 = recordSettlementPayment(draft.id, remPay, todayISO(), 'Bank Transfer', 'SET-PAY-2', 'Final installment');
ok(pay2.done && pay2.settlement.status === 'Settled' && storage.getItem('loans', targetLoan.id)?.status === 'Settled', 'final simulated payment marks settlement & loan Settled');

console.log('\n7. Full Seed & Mutation Integrity Check');
const report = runIntegrityChecks(storage.getAll);
ok(report.totalFailures === 0, 'full data integrity check passed', `${report.totalChecked} records, ${report.totalFailures} failures`);

console.log(`\nSUMMARY: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
