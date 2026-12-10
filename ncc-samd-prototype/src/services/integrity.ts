/**
 * Relationship / integrity checker for the sample database.
 * Pure: it reads through an accessor so it can validate the live LocalStorage DB, a seed, or an import payload.
 */
import type { CollectionName } from '../types';
import { calculateOutstanding, calculateTotalClaim } from './business';

export type Accessor = <T = Record<string, unknown>>(collection: CollectionName) => T[];

export interface IntegrityCheck {
  id: string;
  label: string;
  checked: number;
  failures: string[];
}

export interface IntegrityReport {
  generatedAt: string;
  checks: IntegrityCheck[];
  totalChecked: number;
  totalFailures: number;
  ok: boolean;
  counts: Record<string, number>;
}

type Rec = Record<string, unknown> & { id: string };

const COUNTED: CollectionName[] = [
  'regions', 'branches', 'departments', 'org_units', 'users', 'rms', 'panel_lawyers', 'customers', 'loans', 'collaterals', 'ptps', 'recoveries', 'parking_entries', 'calls', 'visits',
  'legal_cases', 'legal_notices', 'write_offs', 'settlements', 'restructurings', 'comm_logs', 'reminders', 'jobs', 'audit_logs', 'dpd_history', 'early_warnings', 'cbs_imports',
  'rm_tasks', 'allocations', 'call_schedules', 'incentive_configs', 'incentives', 'escalations', 'attachments',
  'bot_call_logs', 'repayment_scores', 'write_off_expenses', 'write_off_followups', 'write_off_imports', 'rm_assignment_imports', 'collateral_valuations',
  'law_chambers', 'newspapers', 'valuation_vendors', 'security_types', 'insurance_companies', 'reschedule_templates', 'recovery_configs', 'unified_comm_logs',
  'rescheduled_loan_inputs', 'rescheduled_loan_imports',
];

export function runIntegrityChecks(get: Accessor): IntegrityReport {
  const all = (c: CollectionName) => get<Rec>(c);
  const idSet = (c: CollectionName) => new Set(all(c).map((r) => r.id));
  const checks: IntegrityCheck[] = [];

  const regions = idSet('regions');
  const branches = idSet('branches');
  const users = idSet('users');
  const rmSet = idSet('rms');
  const customers = idSet('customers');
  const loans = idSet('loans');
  const lawyers = idSet('panel_lawyers');
  const roles = idSet('roles');

  /** every record in `collection` must point to an existing record via `field` (skipped when the field is empty and optional) */
  const ref = (id: string, label: string, collection: CollectionName, field: string, target: Set<string>, optional = false) => {
    const rows = all(collection);
    const failures: string[] = [];
    for (const r of rows) {
      const v = r[field];
      if (v === undefined || v === null || v === '') {
        if (!optional) failures.push(`${r.id}: ${field} is empty`);
        continue;
      }
      if (typeof v !== 'string' || !target.has(v)) failures.push(`${r.id}: ${field} "${String(v)}" does not exist`);
    }
    checks.push({ id, label, checked: rows.length, failures });
  };
  const custom = (id: string, label: string, run: () => { checked: number; failures: string[] }) => {
    const { checked, failures } = run();
    checks.push({ id, label, checked, failures });
  };

  ref('loan-customer', 'Every loan belongs to an existing borrower', 'loans', 'customerId', customers);
  ref('loan-rm', 'Every assigned loan references an existing RM', 'loans', 'rmId', rmSet, true);
  ref('loan-branch', 'Every loan references an existing branch', 'loans', 'branchId', branches);
  ref('loan-monitor', 'Every loan has an existing monitoring officer', 'loans', 'monitoringOfficerId', users);
  ref('rm-branch', 'Every RM belongs to an existing branch', 'rms', 'branchId', branches);
  ref('rm-region', 'Every RM belongs to an existing region', 'rms', 'regionId', regions);
  ref('rm-user', 'Every RM has a login user', 'rms', 'userId', users, true);
  ref('rm-supervisor', 'Every RM reports to an existing supervisor', 'rms', 'supervisorId', users, true);
  ref('branch-region', 'Every branch belongs to an existing region', 'branches', 'regionId', regions);
  ref('customer-branch', 'Every borrower references an existing branch', 'customers', 'branchId', branches);
  ref('user-role', 'Every user has an existing role', 'users', 'roleId', roles);
  ref('user-branch', 'Every user references an existing branch', 'users', 'branchId', branches, true);
  ref('user-region', 'Every user with a region references an existing region', 'users', 'regionId', regions, true);
  ref('user-department', 'Every user with a department references an existing department', 'users', 'departmentId', idSet('departments'), true);
  ref('user-unit', 'Every user with a unit references an existing organizational unit', 'users', 'unitId', idSet('org_units'), true);
  ref('dept-region', 'Departments assigned to a region reference an existing region', 'departments', 'regionId', regions, true);
  ref('dept-branch', 'Departments assigned to a branch reference an existing branch', 'departments', 'branchId', branches, true);
  ref('unit-department', 'Every organizational unit belongs to an existing department', 'org_units', 'departmentId', idSet('departments'));
  ref('unit-region', 'Units assigned to a region reference an existing region', 'org_units', 'regionId', regions, true);
  ref('unit-branch', 'Units assigned to a branch reference an existing branch', 'org_units', 'branchId', branches, true);
  ref('unit-head', 'Units with a head reference an existing user', 'org_units', 'headUserId', users, true);
  custom('user-unit-department', 'A user assigned to a unit sits in that unit\'s department', () => {
    const units = new Map(all('org_units').map((u) => [u.id, u]));
    const rows = all('users').filter((u) => u.unitId);
    const failures: string[] = [];
    for (const u of rows) {
      const unit = units.get(u.unitId as string);
      if (unit && u.departmentId && unit.departmentId !== u.departmentId) {
        failures.push(`${u.id}: unit ${String(u.unitId)} belongs to department ${String(unit.departmentId)}, user is in ${String(u.departmentId)}`);
      }
    }
    return { checked: rows.length, failures };
  });
  ref('ucomm-loan', 'Unified comm logs with a loan reference link to a loan', 'unified_comm_logs', 'loanId', loans, true);
  ref('ucomm-customer', 'Unified comm logs with a customer reference link to a customer', 'unified_comm_logs', 'customerId', customers, true);
  const loanChildren: [string, string, CollectionName][] = [
    ['collateral-loan', 'Collateral records link to a loan', 'collaterals'],
    ['ptp-loan', 'PTPs link to a loan', 'ptps'],
    ['recovery-loan', 'Recovery activities link to a loan', 'recoveries'],
    ['call-loan', 'Calls link to a loan', 'calls'],
    ['visit-loan', 'Field visits link to a loan', 'visits'],
    ['case-loan', 'Legal cases link to a loan', 'legal_cases'],
    ['notice-loan', 'Legal notices link to a loan', 'legal_notices'],
    ['settlement-loan', 'Settlement proposals link to a loan', 'settlements'],
    ['writeoff-loan', 'Write-off records link to a loan', 'write_offs'],
    ['restructuring-loan', 'Rescheduling proposals link to a loan', 'restructurings'],
    ['rescheduled-input-loan', 'Manually entered rescheduled-loan records link to a loan', 'rescheduled_loan_inputs'],
    ['comm-loan', 'Communication logs link to a loan', 'comm_logs'],
    ['reminder-loan', 'Reminders link to a loan', 'reminders'],
    ['dpd-loan', 'DPD history snapshots link to a loan', 'dpd_history'],
    ['ewa-loan', 'Early-warning alerts link to a loan', 'early_warnings'],
  ];
  loanChildren.forEach(([id, label, c]) => ref(id, label, c, 'loanId', loans));
  ref('doc-loan', 'Documents with a loan reference link to a loan', 'documents', 'loanId', loans, true);
  ref('gps-loan', 'GPS check-ins with a loan reference link to a loan', 'gps_logs', 'loanId', loans, true);
  (['recoveries', 'ptps', 'calls', 'visits', 'comm_logs', 'gps_logs'] as CollectionName[]).forEach((c) =>
    ref(`${c}-rm`, `${c} reference an existing RM`, c, 'rmId', rmSet),
  );
  ref('reminder-customer', 'Reminders reference an existing borrower', 'reminders', 'customerId', customers);
  ref('comm-customer', 'Communication logs reference an existing borrower', 'comm_logs', 'customerId', customers);
  ref('case-lawyer', 'Legal cases reference an existing panel lawyer', 'legal_cases', 'lawyerId', lawyers, true);
  ref('case-officer', 'Legal cases reference an existing legal officer', 'legal_cases', 'legalOfficerId', users, true);
  ref('notice-lawyer', 'Legal notices reference an existing panel lawyer', 'legal_notices', 'lawyerId', lawyers, true);
  ref('recovery-ptp', 'Recoveries tagged to a PTP reference an existing PTP', 'recoveries', 'ptpId', idSet('ptps'), true);

  custom('loan-consistency', 'Loan RM covers the loan\'s branch or region (a cross-region RM needs a recorded allocation)', () => {
    const rmBranch = new Map(all('rms').map((r) => [r.id, r.branchId as string]));
    const rmRegion = new Map(all('rms').map((r) => [r.id, r.regionId as string]));
    const branchRegion = new Map(all('branches').map((b) => [b.id, b.regionId as string]));
    const allocated = new Set(all('allocations').map((a) => `${String(a.loanId)}|${String(a.toRmId)}`));
    const failures: string[] = [];
    const rows = all('loans');
    for (const l of rows) {
      const rb = rmBranch.get(l.rmId as string);
      if (!rb || rb === l.branchId) continue;
      if (rmRegion.get(l.rmId as string) === branchRegion.get(l.branchId as string)) continue;
      if (allocated.has(`${l.id}|${String(l.rmId)}`)) continue;
      failures.push(`${l.id}: RM belongs to a different region without a recorded allocation (${rb} vs ${String(l.branchId)})`);
    }
    return { checked: rows.length, failures };
  });

  ref('task-rm', 'RM tasks reference an existing RM', 'rm_tasks', 'rmId', rmSet);
  ref('task-loan', 'RM tasks with a loan reference link to a loan', 'rm_tasks', 'loanId', loans, true);
  ref('alloc-loan', 'Allocation history links to a loan', 'allocations', 'loanId', loans);
  ref('alloc-rm', 'Allocation history references an existing RM', 'allocations', 'toRmId', rmSet);
  ref('schedule-loan', 'Scheduled calls link to a loan', 'call_schedules', 'loanId', loans);
  ref('schedule-rm', 'Scheduled calls reference an existing RM', 'call_schedules', 'rmId', rmSet);
  ref('escalation-rm', 'Escalations reference an existing RM', 'escalations', 'rmId', rmSet);
  ref('escalation-loan', 'Escalations with a loan reference link to a loan', 'escalations', 'loanId', loans, true);
  ref('incentive-rm', 'Incentive records reference an existing RM', 'incentives', 'rmId', rmSet);
  ref('incentive-config', 'Incentive records reference a rate configuration', 'incentives', 'configId', idSet('incentive_configs'));
  custom('attachment-owner', 'Attachments belong to an existing visit, call, task or PTP', () => {
    const owners: Record<string, Set<string>> = { visit: idSet('visits'), call: idSet('calls'), task: idSet('rm_tasks'), ptp: idSet('ptps') };
    const rows = all('attachments');
    const failures = rows.filter((a) => !owners[a.ownerType as string]?.has(a.ownerId as string)).map((a) => `${a.id}: owner ${String(a.ownerType)} ${String(a.ownerId)} does not exist`);
    return { checked: rows.length, failures };
  });
  custom('ptp-payment', 'A PTP never shows more cash than the recoveries posted against it', () => {
    const paid = new Map<string, number>();
    all('recoveries').forEach((r) => r.ptpId && paid.set(r.ptpId as string, (paid.get(r.ptpId as string) ?? 0) + Number(r.amount ?? 0)));
    const rows = all('ptps');
    const failures = rows.filter((p) => Number(p.paidAmount ?? 0) - (paid.get(p.id) ?? 0) > 1).map((p) => `${p.id}: paid ${String(p.paidAmount)} but only ${paid.get(p.id) ?? 0} recorded as recoveries`);
    return { checked: rows.length, failures };
  });
  custom('borrower-type', 'Borrower type is valid and retail sub-type is set only for Retail', () => {
    const failures: string[] = [];
    const rows = all('customers');
    const retailOk = new Set(['Home', 'Car', 'Personal']);
    const types = new Set(['Corporate', 'SME', 'Retail', 'Cards']);
    for (const c of rows) {
      if (!types.has(c.borrowerType as string)) failures.push(`${c.id}: invalid borrowerType "${String(c.borrowerType)}"`);
      else if (c.borrowerType === 'Retail' && !retailOk.has(c.retailType as string)) failures.push(`${c.id}: Retail borrower without Home/Car/Personal type`);
      else if (c.borrowerType !== 'Retail' && c.retailType) failures.push(`${c.id}: retailType set on ${String(c.borrowerType)} borrower`);
    }
    return { checked: rows.length, failures };
  });

  custom('loan-cif', 'Retail sub-type is set on Retail loans only; CIF and account numbers are unique', () => {
    const failures: string[] = [];
    const cust = new Map(all('customers').map((c) => [c.id, c]));
    const cifs = new Set<string>();
    const accts = new Set<string>();
    const rows = all('loans');
    for (const l of rows) {
      const c = cust.get(l.customerId as string);
      if (c && c.borrowerType === 'Retail' && !l.retailType) failures.push(`${l.id}: retail loan without Home/Car/Personal type`);
      if (c && c.borrowerType !== 'Retail' && l.retailType) failures.push(`${l.id}: retailType set on a ${String(c.borrowerType)} loan`);
      if (accts.has(l.accountNo as string)) failures.push(`${l.id}: duplicate account no ${String(l.accountNo)}`);
      accts.add(l.accountNo as string);
    }
    for (const c of all('customers')) {
      if (cifs.has(c.cif as string)) failures.push(`${c.id}: duplicate CIF ${String(c.cif)}`);
      cifs.add(c.cif as string);
    }
    return { checked: rows.length, failures };
  });

  custom('loan-balances', 'Loan totals follow the rules (outstanding = P+I+penal+charges; claim = outstanding + unapplied)', () => {
    const failures: string[] = [];
    const rows = all('loans');
    for (const l of rows) {
      const num = (k: string) => Number(l[k] ?? 0);
      const parts = { principalOutstanding: num('principalOutstanding'), interest: num('interest'), penalInterest: num('penalInterest'), charges: num('charges'), unappliedInterest: num('unappliedInterest') };
      if (l.status === 'Closed' || l.status === 'Settled' || l.status === 'Written Off') continue;
      if (Math.abs(calculateOutstanding(parts) - num('outstanding')) > 1) failures.push(`${l.id}: outstanding ${num('outstanding')} ≠ components`);
      if (Math.abs(calculateTotalClaim(parts) - num('totalClaim')) > 1) failures.push(`${l.id}: totalClaim ${num('totalClaim')} ≠ outstanding + unapplied`);
      if (num('overdue') - num('outstanding') > 1) failures.push(`${l.id}: overdue exceeds outstanding`);
    }
    return { checked: rows.length, failures };
  });

  custom('unique-ids', 'Record IDs are unique within every collection', () => {
    const failures: string[] = [];
    let checked = 0;
    for (const c of COUNTED) {
      const seen = new Set<string>();
      for (const r of all(c)) {
        checked += 1;
        if (seen.has(r.id)) failures.push(`${c}: duplicate id ${r.id}`);
        seen.add(r.id);
      }
    }
    return { checked, failures };
  });

  custom('writeoff-state', 'Executed write-offs belong to loans with Written Off status', () => {
    const lm = new Map(all('loans').map((l) => [l.id, l]));
    const rows = all('write_offs').filter((w) => w.status === 'Written Off');
    const failures = rows.filter((w) => lm.get(w.loanId as string)?.status !== 'Written Off').map((w) => `${w.id}: loan ${String(w.loanId)} is not Written Off`);
    return { checked: rows.length, failures };
  });

  /* ---- Modules 5 and 7: legal, documents, guarantors ---- */
  const caseSet = idSet('legal_cases');
  ref('diary-case', 'Court diary entries link to a legal case', 'court_diary', 'caseId', caseSet);
  ref('diary-loan', 'Court diary entries link to a loan', 'court_diary', 'loanId', loans);
  ref('cost-case', 'Legal costs link to a legal case', 'legal_costs', 'caseId', caseSet);
  ref('auction-case', 'Auctions link to a legal case', 'auctions', 'caseId', caseSet);
  ref('auction-collateral', 'Auctions reference an existing collateral', 'auctions', 'collateralId', idSet('collaterals'), true);
  ref('workorder-loan', 'Work orders link to a loan', 'work_orders', 'loanId', loans);
  ref('workorder-case', 'Work orders reference an existing legal case', 'work_orders', 'caseId', caseSet, true);
  ref('s33-case', 'Section 33 records link to a legal case', 'section33', 'caseId', caseSet);
  ref('referral-loan', 'Legal referral decisions link to a loan', 'legal_referrals', 'loanId', loans);
  ref('guarantor-customer', 'Guarantors link to an existing borrower', 'guarantors', 'customerId', customers);
  ref('guarantor-loan', 'Guarantors link to a loan', 'guarantors', 'loanId', loans);
  ref('doc-customer', 'Documents with a borrower reference link to a borrower', 'documents', 'customerId', customers, true);
  ref('doc-case', 'Documents with a case reference link to a legal case', 'documents', 'caseId', caseSet, true);

  custom('case-next-hearing', 'A case\u2019s next hearing date equals its earliest scheduled hearing in the court diary', () => {
    const sched = new Map<string, string>();
    all('court_diary').forEach((e) => {
      if (e.entryType !== 'Hearing' || e.status !== 'Scheduled') return;
      const cur = sched.get(e.caseId as string);
      if (!cur || (e.date as string) < cur) sched.set(e.caseId as string, e.date as string);
    });
    const rows = all('legal_cases').filter((c) => c.status === 'Open' && sched.has(c.id));
    const failures = rows.filter((c) => (c.nextHearingDate as string | undefined) !== sched.get(c.id)).map((c) => `${c.id}: next hearing ${String(c.nextHearingDate)} ≠ earliest scheduled ${sched.get(c.id)}`);
    return { checked: rows.length, failures };
  });
  custom('workorder-payments', 'Work-order payments never exceed the agreed fee', () => {
    const rows = all('work_orders');
    const failures = rows
      .filter((w) => ((w.payments as { amount: number }[] | undefined) ?? []).reduce((s, p) => s + p.amount, 0) - Number(w.totalFee ?? 0) > 1)
      .map((w) => `${w.id}: payments exceed fee ${String(w.totalFee)}`);
    return { checked: rows.length, failures };
  });
  custom('auction-proceeds', 'Auction proceeds posted to a loan never exceed the sale amount', () => {
    const rows = all('auctions').filter((a) => a.proceedsPosted !== undefined);
    const failures = rows.filter((a) => Number(a.proceedsPosted) - Number(a.soldAmount ?? 0) > 1).map((a) => `${a.id}: posted ${String(a.proceedsPosted)} > sold ${String(a.soldAmount)}`);
    return { checked: rows.length, failures };
  });

  /* ---- Modules 8, 9, 10, 11 ---- */
  ref('botcall-campaign', 'Simulated BOT call logs link to a campaign', 'bot_call_logs', 'campaignId', idSet('bot_campaigns'));
  ref('botcall-loan', 'Simulated BOT call logs link to a loan', 'bot_call_logs', 'loanId', loans);
  ref('botcall-customer', 'Simulated BOT call logs link to a customer', 'bot_call_logs', 'customerId', customers);
  ref('repayscore-loan', 'Repayment scores link to a loan', 'repayment_scores', 'loanId', loans);
  ref('repayscore-customer', 'Repayment scores link to a customer', 'repayment_scores', 'customerId', customers);
  ref('woexp-wo', 'Write-off expenses link to a write-off record', 'write_off_expenses', 'writeOffId', idSet('write_offs'));
  ref('woexp-loan', 'Write-off expenses link to a loan', 'write_off_expenses', 'loanId', loans);
  ref('wofup-wo', 'Write-off follow-ups link to a write-off record', 'write_off_followups', 'writeOffId', idSet('write_offs'));
  ref('wofup-loan', 'Write-off follow-ups link to a loan', 'write_off_followups', 'loanId', loans);
  ref('colval-col', 'BB security valuations link to a collateral record', 'collateral_valuations', 'collateralId', idSet('collaterals'));
  ref('colval-loan', 'BB security valuations link to a loan', 'collateral_valuations', 'loanId', loans);
  custom('colval-fsv', 'Collateral valuation FSV never exceeds market value', () => {
    const rows = all('collateral_valuations');
    const failures = rows.filter((v) => Number(v.forcedSaleValue ?? 0) > Number(v.marketValue ?? 0)).map((v) => `${v.id}: FSV > MV`);
    return { checked: rows.length, failures };
  });

  const counts: Record<string, number> = {};
  COUNTED.forEach((c) => (counts[c] = all(c).length));
  const totalChecked = checks.reduce((s, c) => s + c.checked, 0);
  const totalFailures = checks.reduce((s, c) => s + c.failures.length, 0);
  return { generatedAt: new Date().toISOString(), checks, totalChecked, totalFailures, ok: totalFailures === 0, counts };
}

