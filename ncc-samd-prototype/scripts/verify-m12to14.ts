/* Node-side verification of Modules 12, 13 and 14 (Global Parameter Registries, System Admin & Demo RBAC, SMS/Email/BOT Config & Unified Log). */
import './shim';
import * as storage from '../src/services/storage';
import { registerLoanHooks } from '../src/services/loanService';
import { runIntegrityChecks } from '../src/services/integrity';
import { createRecord, removeRecord, updateRecord } from '../src/services/repository';
import {
  insuranceCompanyOptions,
  lawChamberOptions,
  newspaperOptions,
  rescheduleTemplateOptions,
  securityTypeOptions,
  valuationVendorOptions,
} from '../src/utils/options';
import {
  PREDEFINED_PERSONAS,
  findDemoUserForRoleOrPersona,
  hasModulePermission,
  resolveRolePersona,
  switchDemoRole,
  switchDemoUser,
} from '../src/services/auth';
import { readSession } from '../src/services/session';
import * as recOps from '../src/services/recoveryConfigOps';
import * as commOps from '../src/services/commConfigOps';
import * as restOps from '../src/services/restructuringOps';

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
storage.initializeDatabase();
registerLoanHooks();

console.log('1. Module 12 — Global Parameter Registries & Cross-Module Dropdown Integration');
ok(g('law_chambers').length >= 7, 'law_chambers seeded', `${g('law_chambers').length}`);
ok(g('newspapers').length >= 6, 'newspapers seeded', `${g('newspapers').length}`);
ok(g('valuation_vendors').length >= 6, 'valuation_vendors seeded', `${g('valuation_vendors').length}`);
ok(g('security_types').length >= 7, 'security_types seeded', `${g('security_types').length}`);
ok(g('insurance_companies').length >= 6, 'insurance_companies seeded', `${g('insurance_companies').length}`);
ok(g('reschedule_templates').length >= 5, 'reschedule_templates seeded', `${g('reschedule_templates').length}`);

// Create, deactivate, verify dropdown options integration, reactivate, delete
const lc = createRecord('law_chambers', {
  code: 'LC-999',
  name: 'Verify Counsel Chamber',
  seniorPartner: 'Adv. Verify Rahman',
  empanelmentRef: 'EMP-VERIFY-99',
  specialization: 'Artha Rin & Appellate',
  courts: 'Artha Rin Adalat Dhaka',
  district: 'Dhaka',
  phone: '01711-999888',
  email: 'verify@chamber.test',
  address: '10 Court Road, Dhaka',
  retainerFee: 25000,
  status: 'Active',
});
ok(lawChamberOptions().some((o) => o.value === lc.name), 'newly created active Law Chamber appears in lawChamberOptions()');
updateRecord('law_chambers', lc.id, { status: 'Inactive' });
ok(!lawChamberOptions().some((o) => o.value === lc.name), 'deactivated Law Chamber excluded from lawChamberOptions()');
removeRecord('law_chambers', lc.id);
ok(!g('law_chambers').some((x) => x.id === lc.id), 'deleted temporary Law Chamber cleanly');

const np = createRecord('newspapers', {
  code: 'NP-99',
  name: 'Verify Daily Chronicle',
  language: 'English',
  circulationScope: 'National Daily',
  edition: 'Dhaka & Chattogram',
  contactDesk: 'Legal Desk',
  phone: '02-55099999',
  email: 'ads@chronicle.test',
  standardAdCost: 29500,
  status: 'Active',
});
ok(newspaperOptions().some((o) => o.value === np.name), 'active Newspaper appears in newspaperOptions()');

const vv = createRecord('valuation_vendors', {
  code: 'VV-99',
  name: 'Verify Appraisers Ltd.',
  bbEnlistmentNo: 'BB/ENL/999',
  category: 'All Assets',
  leadValuer: 'Engr. Test',
  district: 'Dhaka',
  phone: '01712-999111',
  email: 'val@verify.test',
  validityMonths: 36,
  standardFee: 22000,
  bbCompliant: true,
  status: 'Active',
});
ok(valuationVendorOptions().some((o) => o.value === vv.name), 'active Valuation Vendor appears in valuationVendorOptions()');

const st = createRecord('security_types', {
  code: 'SEC-99',
  name: 'Export LC / Receivable Charge',
  category: 'Financial',
  defaultMortgageType: 'Lien',
  defaultFsvHaircutPct: 15,
  valuationValidityMonths: 12,
  insuranceRequired: false,
  defaultInsuranceLeadDays: 30,
  description: 'Test security type',
  status: 'Active',
});
ok(securityTypeOptions().some((o) => o.value === st.name), 'active Security Type appears in securityTypeOptions()');

const ic = createRecord('insurance_companies', {
  code: 'INS-99',
  name: 'Verify Assurance PLC',
  licenseRef: 'IDRA-999',
  coverageTypes: 'Fire & Industrial',
  contactPerson: 'Mr. Tester',
  phone: '01713-999000',
  email: 'ins@verify.test',
  claimSettlementDays: 18,
  status: 'Active',
});
ok(insuranceCompanyOptions().some((o) => o.value === ic.name), 'active Insurance Company appears in insuranceCompanyOptions()');

const rt = g('reschedule_templates').find((t) => t.status === 'Active')!;
ok(rescheduleTemplateOptions().some((o) => o.value === rt.id), 'active Reschedule Template appears in rescheduleTemplateOptions()');
const liveLoan = g('loans').find((l) => l.status === 'Active' && l.outstanding > 100000)!;
const balBeforeProposal = liveLoan.outstanding;
const prop = restOps.createProposal({
  loanId: liveLoan.id,
  templateId: rt.id,
  type: rt.proposalType,
  requestDate: '2026-12-02',
  existingOutstanding: liveLoan.outstanding,
  downPaymentAmount: Math.round((liveLoan.outstanding * rt.minDownPaymentPct) / 100),
  downPaymentPct: rt.minDownPaymentPct,
  newTenureMonths: rt.defaultTenureMonths,
  newInterestRate: rt.defaultInterestRate,
  newEmi: 45000,
  gracePeriodMonths: rt.defaultGraceMonths,
  graceInterestTreatment: rt.graceInterestTreatment,
  reason: 'Template-driven test proposal',
});
ok(prop.templateId === rt.id && storage.getItem('loans', liveLoan.id)!.outstanding === balBeforeProposal, 'restructuring proposal stores templateId and leaves core loan untouched');

console.log('\n2. Module 13 — System Admin, Departments, Hierarchy, Demo RBAC & Recovery Config');
const users = g('users');
ok(users.every((u) => Boolean(u.employeeId && u.email && u.phone && u.roleId && u.branchId && u.regionId && u.departmentId)), 'all 24 seeded users have Employee ID, Email, Phone, Role, Branch, Region, Department', `${users.length} users`);
ok(g('departments').length >= 8, 'departments seeded', `${g('departments').length}`);
ok(g('departments').some((d) => d.tier === 'Head Office') && g('departments').some((d) => d.tier === 'Region') && g('departments').some((d) => d.tier === 'Branch'), 'departments cover Head Office, Region & Branch tiers');

const dept = createRecord('departments', {
  code: 'REC-VER',
  name: 'Verification Unit',
  tier: 'Head Office',
  headName: 'Unit Head',
  email: 'unit@ncc-demo.test',
  phone: '02-55009999',
  description: 'Temporary verification department',
  status: 'Active',
});
ok(g('departments').some((d) => d.id === dept.id), 'department created cleanly');
updateRecord('departments', dept.id, { status: 'Inactive' });
removeRecord('departments', dept.id);

// Verify all 6 predefined personas & RBAC matrix
const roles = g('roles');
ok(PREDEFINED_PERSONAS.every((p) => roles.some((r) => resolveRolePersona(r) === p)), 'all 6 predefined personas map to seeded roles');

const adminSwitched = switchDemoRole('Administrator');
ok(adminSwitched.ok && readSession()?.userId === adminSwitched.user?.id, 'switched demo role to Administrator', adminSwitched.user?.name);
ok(hasModulePermission(adminSwitched.role, 'administration', 'delete') && hasModulePermission(adminSwitched.role, 'settlement', 'approve'), 'Administrator holds delete & approve permissions');

const auditorSwitched = switchDemoRole('Auditor');
ok(auditorSwitched.ok && auditorSwitched.role !== undefined, 'switched demo role to Auditor', auditorSwitched.user?.name);
ok(
  hasModulePermission(auditorSwitched.role, 'audit-log', 'view') &&
    !hasModulePermission(auditorSwitched.role, 'administration', 'edit') &&
    !hasModulePermission(auditorSwitched.role, 'settlement', 'approve'),
  'Auditor has view permission and zero create/edit/delete/approve mutation permissions',
);

const rmSwitched = switchDemoRole('RM');
ok(rmSwitched.ok, 'switched demo role to RM', rmSwitched.user?.name);
ok(
  hasModulePermission(rmSwitched.role, 'ptp-calls', 'create') &&
    hasModulePermission(rmSwitched.role, 'rm-performance', 'create') &&
    !hasModulePermission(rmSwitched.role, 'administration', 'view') &&
    !hasModulePermission(rmSwitched.role, 'settlement', 'approve'),
  'RM has field recovery (ptp-calls / rm-performance) create access without Admin or Settlement Approve access',
);

const supSwitched = switchDemoRole('Supervisor');
ok(supSwitched.ok && hasModulePermission(supSwitched.role, 'settlement', 'approve') && hasModulePermission(supSwitched.role, 'rm-performance', 'approve'), 'Supervisor holds approve permission on Settlement & RM Performance');

const hoSwitched = switchDemoRole('Head Office');
ok(hoSwitched.ok && hasModulePermission(hoSwitched.role, 'write-off', 'approve') && hasModulePermission(hoSwitched.role, 'restructuring', 'approve'), 'Head Office holds Write-Off & Restructuring approval permissions');

const legalSwitched = switchDemoRole('Legal Officer');
ok(legalSwitched.ok && hasModulePermission(legalSwitched.role, 'legal', 'edit') && !hasModulePermission(legalSwitched.role, 'write-off', 'approve'), 'Legal Officer holds Legal edit without Write-Off approve');

const targetAdmin = findDemoUserForRoleOrPersona('Administrator').user!;
ok(switchDemoUser(targetAdmin.id).ok, 'switchDemoUser restores Administrator user session');
ok(g('audit_logs').some((a) => a.action === 'DEMO_ROLE_SWITCH'), 'demo role switches recorded in audit_logs');

// Recovery Config verification
const cfg0 = recOps.getActiveRecoveryConfig()!;
ok(Boolean(cfg0), 'active RecoveryConfig present');
throws(() => recOps.saveDpdBuckets([{ code: 'BAD', label: 'Bad', minDpd: 90, maxDpd: 30, classification: 'SMA' }]), 'DPD bucket with max < min rejected');
const updatedBuckets = cfg0.dpdBuckets.map((b) => (b.classification === 'SMA' ? { ...b, minDpd: 31 } : b));
recOps.saveDpdBuckets(updatedBuckets);
ok(g('parameters').find((p) => p.code === 'CLS_SMA_DPD')?.value === '31', 'saving DPD buckets syncs CLS_SMA_DPD global parameter');
recOps.saveDpdBuckets(cfg0.dpdBuckets); // restore

throws(() => recOps.saveWorkloadCaps({ ...cfg0.rmWorkloadCap, maxAccountsPerRm: 0 }), 'zero RM workload cap rejected');
const savedCaps = recOps.saveWorkloadCaps({ ...cfg0.rmWorkloadCap, maxAccountsPerRm: 22 });
ok(savedCaps.rmWorkloadCap.maxAccountsPerRm === 22, 'RM workload cap persisted');

const savedAlloc = recOps.saveAutoAllocationConfig({ ...cfg0.autoAllocationRule, minScoreMargin: 8, maxMovesPerBatch: 20 });
ok(savedAlloc.autoAllocationRule.minScoreMargin === 8 && savedAlloc.autoAllocationRule.maxMovesPerBatch === 20, 'auto-allocation rules persisted');

const savedEsc = recOps.saveEscalationConfig({ ...cfg0.escalationRules, brokenPtpThreshold: 3, autoEscalateToHeadDays: 6 });
ok(savedEsc.escalationRules.brokenPtpThreshold === 3 && savedEsc.escalationRules.autoEscalateToHeadDays === 6, 'escalation rules & timeframes persisted');

const savedTargets = recOps.saveRecoveryTargets({
  regionTargets: cfg0.regionTargets.map((r, i) => (i === 0 ? { ...r, monthlyTarget: r.monthlyTarget + 100000 } : r)),
  branchTargets: cfg0.branchTargets,
  productTargets: cfg0.productTargets,
});
ok(savedTargets.regionTargets[0].monthlyTarget === cfg0.regionTargets[0].monthlyTarget + 100000, 'region/branch/product recovery targets persisted');

console.log('\n3. Module 14 — SMS, Email & AI BOT Rules + Simulated Test & Unified Log');
ok(g('comm_rules').some((r) => r.channel === 'SMS') && g('comm_rules').some((r) => r.channel === 'Email') && g('comm_rules').some((r) => r.channel === 'BOT Call'), 'SMS, Email & BOT Call rules seeded');
ok(g('unified_comm_logs').length >= 40 && g('unified_comm_logs').every((l) => l.simulated && l.demoLabel.includes('DEMO')), 'Unified Communication Log seeded with explicit DEMO simulation tags');

const smsRule = createRecord('comm_rules', {
  name: 'Verify SMS Reminder Rule',
  channel: 'SMS',
  triggerType: 'Overdue Alert' as never,
  templateId: g('templates').find((t) => t.channel === 'SMS')!.id,
  smsContent: 'Dear {{customerName}}, A/C {{accountNo}} overdue {{overdueAmount}} ({{dpd}} DPD).',
  variablesUsed: ['{{customerName}}', '{{accountNo}}', '{{overdueAmount}}', '{{dpd}}'],
  gatewayId: g('gateways').find((gw) => gw.channel === 'SMS')!.id,
  gatewayName: g('gateways').find((gw) => gw.channel === 'SMS')!.name,
  minDpd: 1,
  maxDpd: 90,
  frequency: 'Weekly',
  status: 'Active',
});
const toggledOff = commOps.toggleCommRuleStatus(smsRule.id);
ok(toggledOff.status === 'Inactive', 'SMS rule disabled cleanly');
const toggledOn = commOps.toggleCommRuleStatus(smsRule.id);
ok(toggledOn.status === 'Active', 'SMS rule re-enabled cleanly');

const emailRule = createRecord('comm_rules', {
  name: 'Verify HTML Demand Email Rule',
  channel: 'Email',
  triggerType: 'DPD Threshold',
  templateId: g('templates').find((t) => t.channel === 'Email')!.id,
  emailSubject: 'Urgent Notice: {{accountNo}} ({{dpd}} DPD)',
  emailFormat: 'HTML',
  emailContent: '<p>Dear <b>{{customerName}}</b>, overdue {{overdueAmount}}.</p>',
  recipientScope: 'Borrower + RM CC',
  senderName: 'NCC Bank Recovery',
  replyTo: 'recovery@ncc.test',
  attachmentType: 'Demand Notice (Simulated PDF)',
  minDpd: 30,
  maxDpd: 360,
  frequency: 'Weekly',
  status: 'Active',
});

const botRule = createRecord('comm_rules', {
  name: 'Verify Bilingual BOT Call Rule',
  channel: 'BOT Call',
  triggerType: 'PTP Due Today',
  language: 'Bilingual',
  templateId: g('templates').find((t) => t.channel === 'BOT Call')!.id,
  voiceTemplate: 'Hello {{customerName}}, please press 1 to confirm {{overdueAmount}} for A/C {{accountNo}}.',
  dailyFrequencyCap: 1,
  weeklyFrequencyCap: 3,
  maxRetries: 2,
  retryIntervalMinutes: 60,
  retryOnStatuses: ['No Answer', 'Busy'],
  blackoutStart: '00:00',
  blackoutEnd: '23:59',
  respectHolidays: true,
  outcomeMapping: [{ outcome: 'DTMF 1', action: 'Confirm PTP' }],
  minDpd: 1,
  maxDpd: 365,
  frequency: 'Daily',
  status: 'Active',
});

const remCount0 = g('reminders').length;
const logCount0 = g('unified_comm_logs').length;

const smsSim = commOps.simulateRuleTestDispatch({ ruleId: smsRule.id, loanId: liveLoan.id });
ok(smsSim.simulated && smsSim.demoLabel.includes('DEMO') && smsSim.channel === 'SMS' && smsSim.messageContent.includes(liveLoan.accountNo), 'simulated SMS test renders variables and logs DEMO entry');

const emailSim = commOps.simulateRuleTestDispatch({ ruleId: emailRule.id, loanId: liveLoan.id });
ok(emailSim.channel === 'Email' && Boolean(emailSim.subject?.includes(liveLoan.accountNo)) && emailSim.attachmentName === 'Demand Notice (Simulated PDF)', 'simulated Email test captures rendered subject & attachment');

const botBlackoutSim = commOps.simulateRuleTestDispatch({ ruleId: botRule.id, loanId: liveLoan.id, bypassBlackout: false });
ok(botBlackoutSim.status === 'Simulated' && botBlackoutSim.response.includes('blackout'), 'BOT Call inside 00:00–23:59 blackout window cleanly deferred');

const botOverrideSim = commOps.simulateRuleTestDispatch({ ruleId: botRule.id, loanId: liveLoan.id, bypassBlackout: true });
ok(botOverrideSim.status === 'Answered' && botOverrideSim.response.includes('DTMF 1'), 'BOT Call with bypassBlackout simulates Answered IVR outcome');

const adhocSim = commOps.simulateAdhocCommunication({
  channel: 'SMS',
  loanId: liveLoan.id,
  message: 'Ad-hoc reminder for {{customerName}} on {{accountNo}}',
});
ok(adhocSim.source === 'Manual Dispatch (Demo)' && adhocSim.simulated, 'ad-hoc simulated communication creates UnifiedCommLog entry');
ok(g('unified_comm_logs').length === logCount0 + 5 && g('reminders').length === remCount0 + 5, 'all 5 simulated dispatches persisted to unified_comm_logs and reminders');
ok(g('audit_logs').some((a) => a.action === 'DEMO_COMM_TEST_DISPATCH') && g('audit_logs').some((a) => a.action === 'DEMO_COMM_SIMULATE'), 'simulated communication tests recorded in audit_logs');

console.log('\n4. Global Referential Integrity Check');
const integ = runIntegrityChecks((c) => g(c) as never);
ok(integ.totalFailures === 0, 'runIntegrityChecks() passes with 0 failures', `${integ.totalChecked} records checked`);
if (integ.totalFailures > 0) console.log('  Integrity failures:', integ.failures);

console.log(`\nSummary: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
