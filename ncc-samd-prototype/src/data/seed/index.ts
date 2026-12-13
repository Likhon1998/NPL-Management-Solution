import type { AppNotification, AuditLog, CollectionMap, CollectionName, FieldHistory, JobRun, Reminder, Session } from '../../types';
import { addDays, formatBDT } from '../../utils/format';
import { seedId } from '../../utils/id';
import { renderTemplate } from '../../utils/template';
import { base, isoAt, rel, TODAY } from './base';
import { buildBranches, buildCustomers, buildLoans, buildPanelLawyers, buildRegions, buildRms, buildRoles, buildUsers } from './core';
import { buildOperations, type AuditEvent } from './operations';
import { buildBankReportTemplates, buildCampaigns, buildCommRules, buildCompliance, buildGateways, buildHolidays, buildJobs, buildLetterTemplates, buildLookups, buildParameters, buildSavedReports, buildTemplates } from './config';
import { createRng } from './rng';
import { buildCbsImports, buildDpdHistory, buildEarlyWarnings } from './monitoring';
import { buildRmWork } from './rmwork';
import { buildLegalInfo } from './legalinfo';
import { buildM8To11 } from './m8to11';
import {
  buildDepartments,
  buildOrgUnits,
  buildInsuranceCompanies,
  buildLawChambers,
  buildNewspapers,
  buildRecoveryConfigs,
  buildRescheduleTemplates,
  buildSecurityTypes,
  buildUnifiedCommLogs,
  buildValuationVendors,
  enrichCommRules,
} from './m12to14';
import {
  applyAuditFieldDiff,
  buildExtraAuditEvents,
  buildSeedJobRuns,
  enrichReminders,
  enrichSettlements,
} from './m15to20';
import { buildParkingEntries } from './parking';

export type SeedData = { [K in CollectionName]?: CollectionMap[K][] };

function fakeIp(userId: string): string {
  let h = 0;
  for (const ch of userId) h = (h * 31 + ch.charCodeAt(0)) % 250;
  return `10.20.${(h % 40) + 1}.${(h % 200) + 20}`;
}

/**
 * Build the complete fictional seed dataset. All names, IDs and amounts are fictional.
 * Records are generated through one pipeline so every module shares the same borrowers, loans, RMs and branches.
 */
export function buildSeedData(): SeedData {
  const rng = createRng(909);
  const regions = buildRegions();
  const branches = buildBranches();
  const roles = buildRoles();
  const users = buildUsers();
  const rms = buildRms();
  const lawyers = buildPanelLawyers();
  const customers = buildCustomers();
  const baseLoans = buildLoans(customers, rms);
  const ops = buildOperations({ loans: baseLoans, customers, rms, users, branches, lawyers });
  const loans = ops.loans;
  const templates = buildTemplates();
  const letter_templates = buildLetterTemplates();
  const gateways = buildGateways();
  const commRules = enrichCommRules(buildCommRules(), gateways, templates);
  const departments = buildDepartments();
  const org_units = buildOrgUnits();
  const recovery_configs = buildRecoveryConfigs(regions, branches, rms, loans);

  const branchById = new Map(branches.map((b) => [b.id, b]));
  const rmById = new Map(rms.map((r) => [r.id, r]));
  const customerById = new Map(customers.map((c) => [c.id, c]));
  const userById = new Map(users.map((u) => [u.id, u]));
  const roleById = new Map(roles.map((r) => [r.id, r]));
  const actorOf = (userId: string) => {
    const u = userById.get(userId);
    if (!u) return { id: 'SYSTEM', name: 'System Scheduler', role: 'System' };
    return { id: u.id, name: u.name, role: roleById.get(u.roleId)?.name ?? 'User' };
  };

  /* ------------------------------ Reminders (simulated delivery) ------------------------------ */
  const reminders: Reminder[] = [];
  const remLoans = loans.filter((l) => l.dpd > 0 && (l.status === 'Active' || l.status === 'In Litigation'));
  const REASONS = ['Invalid mobile number (simulated)', 'Handset unreachable (simulated)', 'Mailbox full (simulated)'];
  let li = 0;
  while (reminders.length < 310 && remLoans.length) {
    const loan = remLoans[li % remLoans.length];
    const rounds = loan.dpd < 30 ? 1 : loan.dpd < 90 ? 2 : loan.dpd < 180 ? 3 : 2;
    const cust = customerById.get(loan.customerId)!;
    const rm = rmById.get(loan.rmId)!;
    for (let k = 0; k < rounds && reminders.length < 310; k++) {
      const daysAgo = rng.int(0, 45);
      const dpdThen = Math.max(1, loan.dpd - daysAgo);
      const rules = commRules.filter((r) => dpdThen >= r.minDpd && dpdThen <= r.maxDpd);
      const rule = rules.length ? rules[(li + k) % rules.length] : commRules[0];
      const tpl = templates.find((t) => t.id === rule.templateId) ?? templates[0];
      const n = reminders.length + 1;
      const status: Reminder['status'] = n % 13 === 4 ? 'Failed' : n % 9 === 2 ? 'Sent' : 'Delivered';
      const sentAt = isoAt(addDays(TODAY, -daysAgo), rng.int(9, 18), rng.int(0, 59));
      reminders.push({
        ...base('reminders', n, daysAgo),
        loanId: loan.id,
        customerId: cust.id,
        channel: tpl.channel,
        templateId: tpl.id,
        message: renderTemplate(tpl.body, {
          customerName: cust.name,
          accountNo: loan.accountNo,
          overdueAmount: formatBDT(loan.overdue),
          outstanding: formatBDT(loan.outstanding),
          dpd: dpdThen,
          branchName: branchById.get(loan.branchId)?.name ?? '',
          rmName: rm.name,
          rmPhone: rm.phone,
          dueDate: rel(5),
        }),
        status,
        sentAt,
        source: n % 4 === 0 ? 'Manual' : n % 4 === 1 ? 'Campaign' : 'Scheduler',
        failureReason: status === 'Failed' ? rng.pick(REASONS) : undefined,
      });
    }
    li += 1;
  }

  const enrichedReminders = enrichReminders(reminders, loans, customers, branches, gateways);

  /* ------------------------------ Notifications ------------------------------ */
  const notifDefs: [string, string, AppNotification['type'], string, string, boolean][] = [
    ['Court hearing in 3 days', 'ARA Suit hearing scheduled for a Bad/Loss account – review case file.', 'Warning', '/legal', 'Legal', false],
    ['PTP due today', 'Promises-to-pay are due today. Confirm collections with RMs.', 'Info', '/ptp-calls', 'PTP', false],
    ['Insurance expiring on collateral', 'Several collateral policies expire within 60 days.', 'Warning', '/collateral', 'Collateral', false],
    ['Documents expiring soon', 'Borrower documents (licenses, insurance, valuations) are expiring – review the Expiry Alerts.', 'Warning', '/documentation?tab=expiry', 'Documents', false],
    ['Auction notice pending publication', 'An auction is scheduled soon – confirm newspaper publications are complete.', 'Info', '/legal?tab=auctions', 'Legal', false],
    ['Compliance item overdue', 'A regulatory return is past its due date.', 'Critical', '/compliance', 'Compliance', false],
    ['Write-off proposal awaiting review', 'A write-off proposal is waiting for Recovery Head review.', 'Info', '/write-off', 'Write-Off', false],
    ['Reminder batch completed', 'Scheduled reminder dispatch finished with simulated failures.', 'Success', '/reminder-history', 'Scheduler', true],
    ['New settlement proposal', 'A one-time settlement offer was submitted by an RM.', 'Info', '/settlement', 'Settlement', true],
    ['Account locked after failed logins', 'User audit.tahmina was locked after 5 failed attempts.', 'Critical', '/authentication', 'Security', true],
    ['Restructuring awaiting approval', 'Rescheduling applications are Under Review.', 'Info', '/restructuring', 'Restructuring', true],
    ['Scheduler job disabled', 'Nightly Data Backup (Simulated) is currently inactive.', 'Warning', '/scheduler', 'Scheduler', true],
  ];
  const notifications: AppNotification[] = notifDefs.map((d, i) => ({
    ...base('notifications', i + 1, i),
    title: d[0],
    message: d[1],
    type: d[2],
    route: d[3],
    source: d[4],
    read: d[5],
  }));

  /* -------------------------------- Sessions -------------------------------- */
  const sessions: Session[] = Array.from({ length: 10 }, (_, i) => {
    const u = users[[0, 1, 3, 7, 12, 4, 13, 10, 2, 14][i]];
    const login = new Date(Date.now() - (i + 1) * 3600_000 * 9).toISOString();
    return {
      ...base('sessions', i + 1, i),
      userId: u.id,
      userName: u.name,
      role: roleById.get(u.roleId)?.name ?? '',
      loginAt: login,
      lastActivityAt: new Date(new Date(login).getTime() + 3600_000 * 2).toISOString(),
      logoutAt: i === 0 ? undefined : new Date(new Date(login).getTime() + 3600_000 * 3).toISOString(),
      ip: `10.20.${i + 3}.${20 + i * 7}`,
      device: rng.pick(['Chrome / Windows 11', 'Edge / Windows 10', 'Chrome / macOS', 'Firefox / Ubuntu']),
      status: (i === 0 ? 'Active' : i === 3 ? 'Terminated' : 'Ended') as Session['status'],
    };
  });

  /* -------------------------------- Scheduler -------------------------------- */
  const jobs = buildJobs();
  const job_runs: JobRun[] = buildSeedJobRuns(jobs);

  /* --------------------- Loan monitoring: DPD history, early warnings, CBS imports --------------------- */
  const dpd_history = buildDpdHistory(loans, ops.recoveries, ops.write_offs);
  const supervisorIds = users.filter((u) => roleById.get(u.roleId)?.name === 'Recovery Supervisor').map((u) => u.id);
  const early_warnings = buildEarlyWarnings({ loans, ptps: ops.ptps, collaterals: ops.collaterals, recoveries: ops.recoveries, visits: ops.visits, calls: ops.calls, history: dpd_history, supervisorIds });

  /* --------------------- RM performance, PTP & call management --------------------- */
  const parameters = buildParameters();
  const geofenceM = Number(parameters.find((p) => p.code === 'VISIT_GEOFENCE_M')?.value ?? 200) || 200;
  const rmWork = buildRmWork({ loans, customers, rms, users, branches, ptps: ops.ptps, calls: ops.calls, visits: ops.visits, recoveries: ops.recoveries, collaterals: ops.collaterals, legal: ops.legal_cases, history: dpd_history, warnings: early_warnings, headUserId: users.find((u) => u.username === 'recovery.head')?.id ?? users[0].id, geofenceM });
  /* --------------------- Legal management, borrower profiles, document register --------------------- */
  const legalInfo = buildLegalInfo({ loans, customers, users, lawyers, collaterals: ops.collaterals, legal_cases: ops.legal_cases, legal_notices: ops.legal_notices, uploaders: ['Dr. Farhana Akter', 'Barrister Tanvir Hossain', 'Nusrat Jahan', 'Md. Rafiqul Islam'] });
  /* --------------------- Modules 8–11: AI BOT, Write-off, Collateral, Restructuring ---------------- */
  const rawCampaigns = buildCampaigns();
  const m8to11 = buildM8To11({
    loans,
    customers,
    rms,
    users,
    ptps: rmWork.ptps,
    calls: rmWork.calls,
    recoveries: ops.recoveries,
    legal_cases: ops.legal_cases,
    templates,
    bot_campaigns: rawCampaigns,
    write_offs: ops.write_offs,
    collaterals: ops.collaterals,
    restructurings: ops.restructurings,
  });
  /* ---------------------------------- Audit logs ---------------------------------- */
  const events: AuditEvent[] = [
    ...ops.auditEvents,
    ...rmWork.auditEvents,
    ...legalInfo.auditEvents,
    ...m8to11.auditEvents,
    ...buildExtraAuditEvents(users, jobs),
  ];
  // historic CBS uploads (Loan Monitoring) – each one leaves an audit entry
  const cbs_imports = buildCbsImports(loans, users);
  const headUser = users.find((u) => u.username === 'recovery.head') ?? users[0];
  cbs_imports.forEach((imp) => events.push({ at: imp.uploadedAt, userId: imp.source === 'Manual upload' ? headUser.id : 'SYSTEM', module: 'Loan Monitoring', action: 'CBS_IMPORT', entityType: 'CBS Import', entityId: imp.id, description: `CBS file ${imp.fileName}: ${imp.totalRows} row(s) – ${imp.validRows} valid, ${imp.failedRows} failed. ${imp.remarks}` }));
  const at = (daysAgo: number, hh: number, mm = 0) => isoAt(addDays(TODAY, -daysAgo), hh, mm);
  // sign-ins of every active user in the last three weeks
  users.forEach((u, i) => {
    if (u.status !== 'Active') return;
    const times = 1 + (i % 3);
    for (let k = 0; k < times; k++) {
      events.push({ at: at(rng.int(0, 21), rng.int(8, 10), rng.int(0, 59)), userId: u.id, module: 'User Login & Authentication', action: 'LOGIN', entityType: 'Session', entityId: seedIdSession(i * 3 + k), description: `${u.name} logged in successfully` });
    }
  });
  events.push({ at: at(12, 17, 20), userId: users[11].id, module: 'User Login & Authentication', action: 'ACCOUNT_LOCKED', entityType: 'User', entityId: users[11].id, description: 'Account locked after 5 failed attempts' });
  events.push({ at: at(30, 11, 5), userId: users[0].id, module: 'Global Parameter Definition', action: 'UPDATE', entityType: 'Parameter', entityId: seedId('parameters', 10), description: 'Parameter PTP_GRACE_DAYS changed', before: { value: '2' }, after: { value: '3' } });
  events.push({ at: at(44, 15, 40), userId: users[1].id, module: 'Global Parameter Definition', action: 'UPDATE', entityType: 'Parameter', entityId: seedId('parameters', 16), description: 'Parameter SETTLE_MIN_RECOVERY changed', before: { value: '55' }, after: { value: '60' } });
  events.push({ at: at(60, 10, 10), userId: users[0].id, module: 'System Administration', action: 'CREATE', entityType: 'User', entityId: users[22].id, description: `User ${users[22].username} created and assigned role Recovery Manager` });
  events.push({ at: at(61, 10, 30), userId: users[0].id, module: 'System Administration', action: 'UPDATE', entityType: 'Role', entityId: seedId('roles', 7), description: 'Role "Recovery Supervisor" permission matrix updated', before: { settlement: ['view'] }, after: { settlement: ['view', 'create', 'edit', 'approve'] } });
  [3, 9, 17, 25].forEach((d, i) => events.push({ at: at(d, 16, 10 + i), userId: users[[1, 3, 10, 2][i]].id, module: 'Analytics & Reporting', action: 'EXPORT', entityType: 'Report', entityId: `RPT-EXP-${i + 1}`, description: ['Classification report exported to CSV', 'Branch-wise recovery report exported', 'Audit trail extract exported', 'Portfolio ageing report exported'][i] }));
  ops.collaterals.slice(0, 12).forEach((c, i) => events.push({ at: isoAt(addDays(c.valuationDate, 1), 12, 5), userId: users[7 + (i % 3)].id, module: 'Customer Collateral Security', action: 'UPDATE', entityType: 'Collateral', entityId: c.id, description: `Collateral valuation recorded (${c.type})`, before: { marketValue: Math.round(c.marketValue * 0.92) }, after: { marketValue: c.marketValue } }));

  const nowMs = Date.now();
  const audit_logs: AuditLog[] = events
    .filter((e) => new Date(e.at).getTime() <= nowMs)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map((e, i) => {
      const a = actorOf(e.userId);
      return applyAuditFieldDiff({
        id: seedId('audit_logs', i + 1),
        createdAt: e.at,
        updatedAt: e.at,
        timestamp: e.at,
        userId: a.id,
        userName: a.name,
        role: a.role,
        module: e.module,
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId,
        description: e.description,
        before: e.before,
        after: e.after,
        ip: fakeIp(a.id),
      });
    });

  /* ------------------------------ Field-level history ------------------------------ */
  const histRows: { collection: string; recordId: string; field: string; oldValue: string; newValue: string; userId: string; at: string }[] = [...ops.fieldChanges];
  loans
    .filter((l) => l.historicalClassification !== l.classification && l.status !== 'Written Off')
    .slice(0, 14)
    .forEach((l, i) => histRows.push({ collection: 'loans', recordId: l.id, field: 'classification', oldValue: l.historicalClassification, newValue: l.classification, userId: l.monitoringOfficerId, at: at(2 + i * 3, 1, 5) }));
  histRows.push({ collection: 'loans', recordId: loans[1].id, field: 'rmId', oldValue: seedId('rms', 2), newValue: loans[1].rmId, userId: users[1].id, at: at(40, 11, 0) });
  histRows.push({ collection: 'parameters', recordId: seedId('parameters', 10), field: 'value', oldValue: '2', newValue: '3', userId: users[0].id, at: at(30, 11, 5) });
  histRows.push({ collection: 'parameters', recordId: seedId('parameters', 16), field: 'value', oldValue: '55', newValue: '60', userId: users[1].id, at: at(44, 15, 40) });
  ops.collaterals.slice(0, 12).forEach((c, i) => histRows.push({ collection: 'collaterals', recordId: c.id, field: 'marketValue', oldValue: String(Math.round(c.marketValue * 0.92)), newValue: String(c.marketValue), userId: users[7 + (i % 3)].id, at: isoAt(addDays(c.valuationDate, 1), 12, 5) }));
  const field_history: FieldHistory[] = histRows
    .filter((h) => new Date(h.at).getTime() <= nowMs)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map((h, i) => {
      const a = actorOf(h.userId);
      return { id: seedId('field_history', i + 1), createdAt: h.at, updatedAt: h.at, collection: h.collection, recordId: h.recordId, field: h.field, oldValue: h.oldValue, newValue: h.newValue, changedBy: a.id, changedByName: a.name, changedAt: h.at };
    });

  /* Unassign a handful of live accounts so Bulk Allocation → Unassigned is demonstrable */
  loans
    .filter((l) => (l.status === 'Active' || l.status === 'In Litigation') && l.dpd > 0 && l.rmId)
    .sort((a, b) => b.outstanding - a.outstanding)
    .filter((_, i) => i % 3 === 0)
    .slice(0, 8)
    .forEach((l) => {
      l.rmId = '';
    });

  return {
    dpd_history,
    early_warnings,
    cbs_imports,
    regions,
    branches,
    roles,
    users,
    rms,
    panel_lawyers: lawyers,
    customers,
    loans,
    recoveries: ops.recoveries,
    parking_entries: buildParkingEntries(loans, rms),
    ptps: rmWork.ptps,
    calls: rmWork.calls,
    visits: rmWork.visits,
    call_schedules: rmWork.call_schedules,
    rm_tasks: rmWork.rm_tasks,
    allocations: rmWork.allocations,
    incentive_configs: rmWork.incentive_configs,
    incentives: rmWork.incentives,
    escalations: rmWork.escalations,
    attachments: rmWork.attachments,
    comm_logs: ops.comm_logs,
    legal_cases: ops.legal_cases,
    legal_notices: ops.legal_notices,
    documents: legalInfo.documents,
    court_diary: legalInfo.court_diary,
    legal_costs: legalInfo.legal_costs,
    auctions: legalInfo.auctions,
    work_orders: legalInfo.work_orders,
    section33: legalInfo.section33,
    legal_referrals: legalInfo.legal_referrals,
    guarantors: legalInfo.guarantors,
    notifications,
    bot_campaigns: m8to11.bot_campaigns,
    bot_call_logs: m8to11.bot_call_logs,
    repayment_scores: m8to11.repayment_scores,
    write_offs: m8to11.write_offs,
    write_off_expenses: m8to11.write_off_expenses,
    write_off_followups: m8to11.write_off_followups,
    write_off_imports: m8to11.write_off_imports,
    rm_assignment_imports: [],
    collaterals: m8to11.collaterals,
    collateral_valuations: m8to11.collateral_valuations,
    restructurings: m8to11.restructurings,
    parameters,
    lookups: buildLookups(),
    holidays: buildHolidays(),
    templates,
    letter_templates,
    reminder_letters: [],
    gateways,
    comm_rules: commRules,
    reminders: enrichedReminders,
    jobs,
    job_runs,
    audit_logs,
    field_history,
    gps_logs: ops.gps_logs,
    compliance_items: buildCompliance(),
    settlements: enrichSettlements(ops.settlements, loans, m8to11.collaterals),
    sessions,
    saved_reports: buildSavedReports(),
    bank_report_templates: buildBankReportTemplates(),
    law_chambers: buildLawChambers(),
    newspapers: buildNewspapers(),
    valuation_vendors: buildValuationVendors(),
    security_types: buildSecurityTypes(),
    insurance_companies: buildInsuranceCompanies(),
    reschedule_templates: buildRescheduleTemplates(),
    departments,
    org_units,
    recovery_configs,
    unified_comm_logs: buildUnifiedCommLogs(loans, customers, enrichedReminders, m8to11.bot_call_logs, commRules, gateways),
    rescheduled_loan_inputs: [],
    rescheduled_loan_imports: [],
  };
}

function seedIdSession(n: number): string {
  return seedId('sessions', (n % 10) + 1);
}

