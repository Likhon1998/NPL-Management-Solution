import type { CommRule, UnifiedCommLog } from '../types';
import { addDays, formatBDT, todayISO } from '../utils/format';
import { renderTemplate } from '../utils/template';
import { getActor } from './session';
import { createAuditLog, createRecord, pushNotification, updateRecord } from './repository';
import { getAll, getItem } from './storage';
import { BANKS, getBank } from '../theme/bankTheme';

const MODULE = 'SMS, Email & BOT Call Configuration';

export const COMM_TRIGGER_TYPES: NonNullable<CommRule['triggerType']>[] = [
  'DPD Threshold',
  'PTP Due Today',
  'PTP Broken',
  'Insurance Expiring',
  'Hearing Upcoming',
  'Manual / Campaign',
];

export const BORROWER_SEGMENTS = ['All Segments', 'Corporate', 'SME', 'Retail', 'Cards'] as const;
export const CLASSIFICATION_FILTERS = ['All Classifications', 'SMA', 'Sub-Standard', 'Doubtful', 'Bad/Loss'] as const;
export const EMAIL_RECIPIENT_SCOPES: NonNullable<CommRule['recipientScope']>[] = [
  'Borrower Primary Email',
  'Borrower + RM CC',
  'Borrower + Guarantor + Branch Manager',
];
export const EMAIL_ATTACHMENTS: NonNullable<CommRule['attachmentType']>[] = [
  'None',
  'Statement of Account (Simulated PDF)',
  'Demand Notice (Simulated PDF)',
  'Repayment Schedule (Simulated PDF)',
];

export const BOT_RETRY_STATUSES = ['No Answer', 'Busy', 'Voicemail', 'Switched Off'] as const;

export function extractVariablesUsed(text: string): string[] {
  const hits = text.match(/\{\{[a-zA-Z0-9_]+\}\}/g) ?? [];
  return [...new Set(hits)];
}

export function isWithinBlackoutWindow(start?: string, end?: string, now = new Date()): boolean {
  if (!start || !end) return false;
  const toMin = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : -1;
  };
  const s = toMin(start);
  const e = toMin(end);
  if (s < 0 || e < 0) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  if (s <= e) return cur >= s && cur <= e;
  return cur >= s || cur <= e;
}

export function buildLoanTemplateVars(loanId: string): Record<string, string | number> {
  const loan = getItem('loans', loanId);
  const cust = loan ? getItem('customers', loan.customerId) : undefined;
  const branch = loan ? getItem('branches', loan.branchId) : undefined;
  const rm = loan ? getItem('rms', loan.rmId) : undefined;
  return {
    customerName: cust?.name ?? 'Valued Borrower',
    accountNo: loan?.accountNo ?? '1001-000-00000',
    overdueAmount: formatBDT(loan?.overdue ?? 0),
    outstanding: formatBDT(loan?.outstanding ?? 0),
    dpd: loan?.dpd ?? 0,
    branchName: branch?.name ?? `${BANKS[getBank()].legal} Branch`,
    rmName: rm?.name ?? 'Recovery Manager',
    rmPhone: rm?.phone ?? '01711-000000',
    dueDate: addDays(todayISO(), 5),
  };
}

export function renderCommPreviewForLoan(templateText: string, loanId?: string): string {
  const vars = loanId
    ? buildLoanTemplateVars(loanId)
    : {
        customerName: 'Md. Anwar Hossain',
        accountNo: 'NCC-TL-2024-00123',
        overdueAmount: '৳ 2,45,000',
        outstanding: '৳ 18,50,000',
        dpd: 47,
        branchName: 'Motijheel Corporate',
        rmName: 'Kamal Uddin',
        rmPhone: '01711-000000',
        dueDate: addDays(todayISO(), 5),
      };
  return renderTemplate(templateText || '', vars);
}

export function toggleCommRuleStatus(ruleId: string): CommRule {
  const rule = getItem('comm_rules', ruleId);
  if (!rule) throw new Error('Communication rule not found.');
  const nextStatus: CommRule['status'] = rule.status === 'Active' ? 'Inactive' : 'Active';
  return updateRecord(
    'comm_rules',
    rule.id,
    { status: nextStatus },
    {
      action: nextStatus === 'Active' ? 'ENABLE_COMM_RULE' : 'DISABLE_COMM_RULE',
      description: `${nextStatus === 'Active' ? 'Enabled' : 'Disabled'} ${rule.channel} rule "${rule.name}"`,
    },
  )!;
}

export function simulateRuleTestDispatch(input: {
  ruleId: string;
  loanId: string;
  bypassBlackout?: boolean;
}): UnifiedCommLog {
  const rule = getItem('comm_rules', input.ruleId);
  if (!rule) throw new Error('Select a valid communication rule.');
  const loan = getItem('loans', input.loanId);
  if (!loan) throw new Error('Select a valid loan account.');
  const cust = getItem('customers', loan.customerId);
  const tpl = getItem('templates', rule.templateId);
  const gateway = rule.gatewayId
    ? getItem('gateways', rule.gatewayId)
    : getAll('gateways').find((g) => g.channel === rule.channel && g.status === 'Active');

  const rawBody =
    rule.channel === 'SMS'
      ? rule.smsContent || tpl?.body || ''
      : rule.channel === 'Email'
        ? rule.emailContent || tpl?.body || ''
        : rule.voiceTemplate || tpl?.body || '';

  if (!rawBody.trim()) throw new Error('Rule message / voice template is empty.');

  const renderedBody = renderCommPreviewForLoan(rawBody, loan.id);
  const renderedSubject =
    rule.channel === 'Email'
      ? renderCommPreviewForLoan(rule.emailSubject || tpl?.subject || `${BANKS[getBank()].legal} Loan Recovery Notice`, loan.id)
      : undefined;

  const gatewayActive = !gateway || gateway.status === 'Active';
  const blackoutHit =
    rule.channel === 'BOT Call' &&
    !input.bypassBlackout &&
    isWithinBlackoutWindow(rule.blackoutStart, rule.blackoutEnd);

  const nowIso = new Date().toISOString();
  const actor = getActor();
  let status: UnifiedCommLog['status'] = 'Delivered';
  let response = '';

  if (!gatewayActive) {
    status = 'Failed';
    response = ` Gateway "${gateway?.name}" is Inactive — simulated delivery failed.`;
  } else if (blackoutHit) {
    status = 'Simulated';
    response = ` Deferred by blackout window (${rule.blackoutStart}–${rule.blackoutEnd}). No simulated call placed.`;
  } else if (rule.channel === 'SMS') {
    const ref = Math.floor(100000 + Math.random() * 899999);
    response = ` SMSC 200 OK · MsgID SIM-SMS-${ref} · To ${cust?.phone ?? '017XXXXXXXX'} (No real SMS sent)`;
  } else if (rule.channel === 'Email') {
    const ref = Math.floor(100000 + Math.random() * 899999);
    response = ` SMTP 250 OK · Ref SIM-MAIL-${ref} · Scope: ${rule.recipientScope ?? 'Borrower Primary Email'} (No real email sent)`;
  } else {
    status = 'Answered';
    response = ` Answered · DTMF 1 (Commitment to pay within 3 days) · Language: ${rule.language ?? 'Bangla'}`;
  }

  const log = createRecord(
    'unified_comm_logs',
    {
      ruleId: rule.id,
      ruleName: rule.name,
      loanId: loan.id,
      customerId: loan.customerId,
      borrowerName: cust?.name ?? 'Unknown Borrower',
      accountNo: loan.accountNo,
      channel: rule.channel,
      triggerType: rule.triggerType ?? 'Manual / Campaign',
      subject: renderedSubject,
      messageContent: renderedBody,
      gatewayName: rule.gatewayName ?? gateway?.name ?? `Simulated ${rule.channel} Gateway`,
      recipientAddress: rule.channel === 'Email' ? cust?.email ?? 'sample@example.test' : cust?.phone ?? '01700-000000',
      triggeredByName: actor.name,
      language: rule.language,
      attachmentName: rule.channel === 'Email' && rule.attachmentType !== 'None' ? rule.attachmentType : undefined,
      sentAt: nowIso,
      status,
      response,
      source: 'Rule Test',
      simulated: true,
      simLabel: 'SIMULATED',
    },
    { silent: true },
  );

  // Also log to reminders collection so Module 15 reflects simulated test dispatches
  const branch = getAll('branches').find((b) => b.id === loan.branchId);
  createRecord(
    'reminders',
    {
      loanId: loan.id,
      customerId: loan.customerId,
      branchId: loan.branchId,
      regionId: branch?.regionId,
      channel: rule.channel,
      templateId: rule.templateId || undefined,
      subject: renderedSubject || undefined,
      gatewayName: rule.gatewayName,
      recipientAddress: rule.channel === 'Email' ? cust?.email ?? 'sample@example.test' : cust?.phone ?? '01700-000000',
      message: `[TEST] ${renderedSubject ? `${renderedSubject} — ` : ''}${renderedBody}`,
      status: status === 'Delivered' || status === 'Answered' ? 'Delivered' : status === 'Failed' ? 'Failed' : 'Pending',
      sentAt: nowIso,
      source: 'Manual',
      failureReason: status === 'Failed' ? response : undefined,
    },
    { silent: true },
  );

  updateRecord(
    'comm_rules',
    rule.id,
    {
      lastDeliveryStatus: blackoutHit ? 'Blackout Deferred (Simulated)' : `${status} (Simulated)`,
      lastTestedAt: nowIso,
    },
    { silent: true },
  );

  createAuditLog({
    module: MODULE,
    action: 'COMM_TEST_DISPATCH',
    entityType: 'Communication Rule',
    entityId: rule.id,
    description: `[SIMULATED] Tested ${rule.channel} rule "${rule.name}" for ${loan.accountNo} (${cust?.name ?? ''}) → ${status}. No real message or call was sent.`,
  });

  pushNotification({
    title: ` ${rule.channel} test simulated`,
    message: `${rule.name} on ${loan.accountNo}: ${status}. No real ${rule.channel} was sent.`,
    type: status === 'Failed' ? 'Warning' : 'Info',
    route: '/communication-config?tab=unified-log',
    source: MODULE,
  });

  return log;
}

export function simulateAdhocCommunication(input: {
  channel: UnifiedCommLog['channel'];
  loanId: string;
  subject?: string;
  message: string;
  language?: string;
  attachmentName?: string;
  gatewayId?: string;
}): UnifiedCommLog {
  const loan = getItem('loans', input.loanId);
  if (!loan) throw new Error('Select a valid loan account.');
  if (!input.message.trim()) throw new Error('Message content is required.');
  const cust = getItem('customers', loan.customerId);
  const gateway = input.gatewayId
    ? getItem('gateways', input.gatewayId)
    : getAll('gateways').find((g) => g.channel === input.channel && g.status === 'Active');

  const renderedBody = renderCommPreviewForLoan(input.message, loan.id);
  const renderedSubject = input.channel === 'Email' ? renderCommPreviewForLoan(input.subject || `${BANKS[getBank()].legal} Recovery Notice`, loan.id) : undefined;
  const nowIso = new Date().toISOString();
  const actor = getActor();
  const status: UnifiedCommLog['status'] =
    gateway && gateway.status !== 'Active' ? 'Failed' : input.channel === 'BOT Call' ? 'Answered' : 'Delivered';
  const response =
    status === 'Failed'
      ? ` Gateway "${gateway?.name}" is Inactive — simulated delivery failed.`
      : input.channel === 'SMS'
        ? ` SMSC 200 OK · To ${cust?.phone ?? '017XXXXXXXX'} (No real SMS sent)`
        : input.channel === 'Email'
          ? ` SMTP 250 OK · To ${cust?.email ?? 'borrower@sample.test'} (No real email sent)`
          : ` IVR Call Simulated · DTMF 1 Acknowledgement (${input.language ?? 'Bangla'})`;

  const log = createRecord(
    'unified_comm_logs',
    {
      loanId: loan.id,
      customerId: loan.customerId,
      borrowerName: cust?.name ?? 'Unknown Borrower',
      accountNo: loan.accountNo,
      channel: input.channel,
      triggerType: 'Manual / Campaign',
      subject: renderedSubject,
      messageContent: renderedBody,
      gatewayName: gateway?.name ?? `Simulated ${input.channel} Gateway`,
      recipientAddress: input.channel === 'Email' ? cust?.email ?? 'sample@example.test' : cust?.phone ?? '01700-000000',
      triggeredByName: actor.name,
      language: input.language,
      attachmentName: input.channel === 'Email' && input.attachmentName && input.attachmentName !== 'None' ? input.attachmentName : undefined,
      sentAt: nowIso,
      status,
      response,
      source: 'Manual Dispatch',
      simulated: true,
      simLabel: 'SIMULATED',
    },
    { silent: true },
  );

  const branch2 = getAll('branches').find((b) => b.id === loan.branchId);
  createRecord(
    'reminders',
    {
      loanId: loan.id,
      customerId: loan.customerId,
      branchId: loan.branchId,
      regionId: branch2?.regionId,
      channel: input.channel,
      subject: renderedSubject || undefined,
      gatewayName: gateway?.name ?? `Simulated ${input.channel} Gateway`,
      recipientAddress: input.channel === 'Email' ? cust?.email ?? 'sample@example.test' : cust?.phone ?? '01700-000000',
      message: ` ${renderedSubject ? `${renderedSubject} — ` : ''}${renderedBody}`,
      status: status === 'Failed' ? 'Failed' : 'Delivered',
      sentAt: nowIso,
      source: 'Manual',
      failureReason: status === 'Failed' ? response : undefined,
    },
    { silent: true },
  );

  createAuditLog({
    module: MODULE,
    action: 'COMM_SIMULATE',
    entityType: 'Unified Communication Log',
    entityId: log.id,
    description: `[SIMULATED] Simulated ${input.channel} message to ${cust?.name ?? ''} (${loan.accountNo}) → ${status}.`,
  });

  return log;
}
