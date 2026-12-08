import type { Loan, MessageTemplate, Reminder } from '../types';
import { getAll, getItem } from './storage';
import { createAuditLog, createRecord, updateRecord } from './repository';
import { getActor } from './session';
import { renderTemplate } from '../utils/template';
import { formatBDT, addDays, todayISO } from '../utils/format';

export interface DispatchResult {
  created: number;
  delivered: number;
  opened: number;
  failed: number;
  sent: number;
  pending: number;
  gatewayMissing: boolean;
}

const MODULE = 'Reminder History & Monitoring';

export function buildMessage(tpl: MessageTemplate, loan: Loan): string {
  const customer = getAll('customers').find((c) => c.id === loan.customerId);
  const branch = getAll('branches').find((b) => b.id === loan.branchId);
  const rm = getAll('rms').find((r) => r.id === loan.rmId);
  return renderTemplate(tpl.body, {
    customerName: customer?.name ?? 'Customer',
    accountNo: loan.accountNo,
    overdueAmount: formatBDT(loan.overdue),
    outstanding: formatBDT(loan.outstanding),
    dpd: loan.dpd,
    branchName: branch?.name ?? '',
    rmName: rm?.name ?? '',
    rmPhone: rm?.phone ?? '',
    dueDate: addDays(todayISO(), 5),
  });
}

/**
 * Simulated reminder dispatch. No SMS/email/voice provider is contacted – results are generated locally.
 * Delivery fails when no active gateway exists for the channel.
 */
export function dispatchReminders(loans: Loan[], tpl: MessageTemplate, source: Reminder['source'], opts?: { system?: boolean }): DispatchResult {
  const gw = getAll('gateways').find((g) => g.channel === tpl.channel && g.status === 'Active');
  const gatewayOk = !!gw;
  const res: DispatchResult = { created: 0, delivered: 0, opened: 0, failed: 0, sent: 0, pending: 0, gatewayMissing: !gatewayOk };
  for (const loan of loans) {
    const cust = getItem('customers', loan.customerId);
    const branch = getItem('branches', loan.branchId);
    const r = Math.random();
    let status: Reminder['status'];
    let failureReason: string | undefined;
    let borrowerResponse: string | undefined;
    let respondedAt: string | undefined;
    let openedAt: string | undefined;
    const nowIso = new Date().toISOString();

    if (!gatewayOk) {
      status = 'Failed';
      failureReason = `No active ${tpl.channel} gateway configured`;
    } else if (r < 0.08) {
      status = 'Failed';
      failureReason =
        tpl.channel === 'Email'
          ? 'Mailbox unavailable / bounced (simulated)'
          : tpl.channel === 'SMS'
            ? 'Handset unreachable (simulated)'
            : 'Call not answered after retries (simulated)';
    } else if (r < 0.14) {
      status = 'Pending';
    } else if (r < 0.24) {
      status = 'Sent';
    } else if (r < 0.52 && tpl.channel !== 'SMS') {
      status = 'Opened';
      openedAt = nowIso;
      if (r < 0.36) {
        borrowerResponse = tpl.channel === 'BOT Call' ? 'DTMF 1: Promised payment within 5 days (simulated)' : 'Replied: Requested branch installment schedule (simulated)';
        respondedAt = nowIso;
      }
    } else {
      status = 'Delivered';
      if (r > 0.78) {
        borrowerResponse = tpl.channel === 'SMS' ? 'Reply: Will visit branch by next working day (simulated)' : 'Acknowledged receipt (simulated)';
        respondedAt = nowIso;
      }
    }

    const msg = buildMessage(tpl, loan);
    const rem = createRecord(
      'reminders',
      {
        loanId: loan.id,
        customerId: loan.customerId,
        branchId: loan.branchId,
        regionId: branch?.regionId,
        channel: tpl.channel,
        templateId: tpl.id,
        subject: tpl.subject || tpl.name,
        recipientAddress: tpl.channel === 'Email' ? cust?.email ?? 'sample@mail.test' : cust?.phone ?? '01700-000000',
        gatewayName: gw?.name ?? `Simulated ${tpl.channel} Gateway`,
        message: msg,
        status,
        sentAt: nowIso,
        source,
        failureReason,
        openedAt,
        borrowerResponse,
        respondedAt,
      },
      { silent: true, system: opts?.system },
    );

    createRecord(
      'unified_comm_logs',
      {
        loanId: loan.id,
        customerId: loan.customerId,
        borrowerName: cust?.name ?? 'Borrower',
        accountNo: loan.accountNo,
        channel: tpl.channel,
        triggerType: source === 'Scheduler' ? 'DPD Threshold' : source === 'Campaign' ? 'Campaign Wave' : 'Manual / Campaign',
        subject: tpl.subject || tpl.name,
        messageContent: msg,
        gatewayName: gw?.name ?? `Simulated ${tpl.channel} Gateway`,
        recipientAddress: tpl.channel === 'Email' ? cust?.email ?? 'sample@mail.test' : cust?.phone ?? '01700-000000',
        language: msg.includes('প্রিয়') ? 'Bangla' : 'English',
        sentAt: nowIso,
        status: status === 'Pending' ? 'Simulated' : status === 'Opened' ? 'Delivered' : status,
        response: borrowerResponse ?? failureReason ?? `${tpl.channel} gateway receipt OK (simulated, ref ${rem.id})`,
        source: source === 'Manual' ? 'Manual Dispatch' : source === 'Campaign' ? 'AI BOT Campaign (Simulated)' : 'Scheduler (Simulated)',
        simulated: true,
        simLabel: 'SIMULATED',
      },
      { silent: true, system: opts?.system },
    );

    res.created += 1;
    if (status === 'Delivered') res.delivered += 1;
    else if (status === 'Opened') res.opened += 1;
    else if (status === 'Failed') res.failed += 1;
    else if (status === 'Pending') res.pending += 1;
    else res.sent += 1;
  }

  if (res.created > 0) {
    createAuditLog({
      module: MODULE,
      action: 'COMM_DISPATCH',
      entityType: 'Reminder Batch',
      entityId: tpl.id,
      fieldChanged: 'remindersDispatched',
      oldValue: '0',
      newValue: `${res.created} (${res.delivered + res.opened} delivered/opened, ${res.failed} failed)`,
      description: `Simulated ${tpl.channel} reminder batch using "${tpl.name}": ${res.created} reminder(s) created (${source}).`,
    });
  }
  return res;
}

/** Re-trigger a failed reminder as a deterministic simulated retry. */
export function retriggerFailedReminder(reminderId: string, forceSuccess = true): Reminder | undefined {
  const orig = getItem('reminders', reminderId);
  if (!orig) return undefined;
  const loan = getItem('loans', orig.loanId);
  const cust = getItem('customers', orig.customerId);
  const branch = loan ? getItem('branches', loan.branchId) : undefined;
  const gw = getAll('gateways').find((g) => g.channel === orig.channel && g.status === 'Active');
  const nowIso = new Date().toISOString();

  const ok = forceSuccess || !!gw;
  const newStatus: Reminder['status'] = !gw ? 'Failed' : ok ? (orig.channel === 'Email' ? 'Opened' : 'Delivered') : 'Failed';
  const retry = createRecord(
    'reminders',
    {
      loanId: orig.loanId,
      customerId: orig.customerId,
      branchId: orig.branchId ?? loan?.branchId,
      regionId: orig.regionId ?? branch?.regionId,
      channel: orig.channel,
      templateId: orig.templateId,
      subject: orig.subject,
      recipientAddress: orig.recipientAddress ?? (orig.channel === 'Email' ? cust?.email : cust?.phone),
      gatewayName: gw?.name ?? orig.gatewayName ?? `Simulated ${orig.channel} Gateway`,
      message: orig.message,
      status: newStatus,
      sentAt: nowIso,
      source: 'Manual',
      retryOfId: orig.id,
      openedAt: newStatus === 'Opened' ? nowIso : undefined,
      failureReason: newStatus === 'Failed' ? (!gw ? `No active ${orig.channel} gateway` : 'Simulated retry bounce') : undefined,
      borrowerResponse: newStatus !== 'Failed' ? 'Simulated delivery confirmed on re-trigger' : undefined,
      respondedAt: newStatus !== 'Failed' ? nowIso : undefined,
    },
    {
      action: 'COMM_DISPATCH',
      description: `Re-triggered failed reminder ${orig.id} (${orig.channel}) → ${newStatus} (Simulated)`,
    },
  );

  createRecord(
    'unified_comm_logs',
    {
      loanId: orig.loanId,
      customerId: orig.customerId,
      borrowerName: cust?.name ?? 'Borrower',
      accountNo: loan?.accountNo ?? orig.loanId,
      channel: orig.channel,
      triggerType: 'Retry (Simulated)',
      subject: orig.subject ?? `${orig.channel} Retry`,
      messageContent: orig.message,
      gatewayName: gw?.name ?? orig.gatewayName ?? `Simulated ${orig.channel} Gateway`,
      recipientAddress: orig.recipientAddress ?? cust?.phone ?? '01700-000000',
      sentAt: nowIso,
      status: newStatus === 'Opened' ? 'Delivered' : newStatus,
      response: `[SIMULATED RETRY of ${orig.id}] → ${newStatus}`,
      source: 'Manual Dispatch',
      simulated: true,
      simLabel: 'SIMULATED',
    },
    { silent: true },
  );

  return retry;
}

/** Add a reminder record explicitly to the borrower's official timeline (`comm_logs` + stamped `timelineAddedAt`). */
export function addReminderToBorrowerTimeline(reminderId: string): { reminder: Reminder; commLogId: string } | undefined {
  const rem = getItem('reminders', reminderId);
  if (!rem) return undefined;
  if (rem.timelineAddedAt && rem.commLogId) return { reminder: rem, commLogId: rem.commLogId };

  const loan = getItem('loans', rem.loanId);
  const nowIso = new Date().toISOString();
  const comm = createRecord(
    'comm_logs',
    {
      loanId: rem.loanId,
      customerId: rem.customerId,
      rmId: loan?.rmId ?? '',
      channel: rem.channel === 'Email' ? 'Email' : 'SMS Reply',
      direction: 'Outbound',
      date: rem.sentAt,
      subject: rem.subject ?? `${rem.channel} Reminder (${rem.status})`,
      summary: `[Reminder ${rem.id} · ${rem.status}] ${rem.message.slice(0, 180)}${rem.borrowerResponse ? ` | Borrower response: ${rem.borrowerResponse}` : ''}`,
      loggedBy: getActor().name,
    },
    { silent: true },
  );

  const updated = updateRecord(
    'reminders',
    rem.id,
    { timelineAddedAt: nowIso, commLogId: comm.id },
    {
      action: 'ADD_TO_TIMELINE',
      description: `Added reminder ${rem.id} (${rem.channel}, ${loan?.accountNo ?? rem.loanId}) to borrower timeline (${comm.id})`,
    },
  );

  return updated ? { reminder: updated, commLogId: comm.id } : undefined;
}
