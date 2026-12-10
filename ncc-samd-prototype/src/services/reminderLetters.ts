import type { Customer, Guarantor, Loan, ReminderLetter } from '../types';
import { getAll, getItem } from './storage';
import { createAuditLog, createRecord, updateRecord } from './repository';
import { getActor } from './session';
import { renderTemplate } from '../utils/template';
import { formatBDT, formatDate, todayISO } from '../utils/format';

const MODULE = 'Reminder Letter Creation & Bulk Printing';

export const LETTER_TEMPLATE_VARS = [
  '{{customerName}}',
  '{{cif}}',
  '{{accountNo}}',
  '{{overdueAmount}}',
  '{{outstanding}}',
  '{{dpd}}',
  '{{classification}}',
  '{{branchName}}',
  '{{rmName}}',
  '{{rmPhone}}',
  '{{customerAddress}}',
  '{{guarantorName}}',
  '{{recipientName}}',
  '{{letterDate}}',
  '{{referenceNo}}',
  '{{dueDate}}',
];

function letterVars(
  loan: Loan,
  customer: Customer | undefined,
  recipientName: string,
  referenceNo: string,
  guarantorName = '',
): Record<string, string | number> {
  const branch = getItem('branches', loan.branchId);
  const rm = getItem('rms', loan.rmId);
  return {
    customerName: customer?.name ?? 'Customer',
    cif: customer?.cif ?? '',
    accountNo: loan.accountNo,
    overdueAmount: formatBDT(loan.overdue),
    outstanding: formatBDT(loan.outstanding),
    dpd: loan.dpd,
    classification: loan.classification,
    branchName: branch?.name ?? '',
    rmName: rm?.name ?? '',
    rmPhone: rm?.phone ?? '',
    customerAddress: customer?.address ?? '',
    guarantorName: guarantorName || recipientName,
    recipientName,
    letterDate: formatDate(todayISO()),
    referenceNo,
    dueDate: todayISO(),
  };
}

function nextBatchId(): string {
  const existing = getAll('reminder_letters');
  const n = 1 + new Set(existing.map((l) => l.batchId)).size;
  return `LB-${String(n).padStart(5, '0')}`;
}

function nextReference(batchId: string, seq: number): string {
  return `${batchId}-${String(seq).padStart(3, '0')}`;
}

export interface GenerateLetterBatchResult {
  batchId: string;
  created: ReminderLetter[];
  skippedNoGuarantor: number;
}

/** Merge selected loans with a letter template into printable ReminderLetter records. */
export function generateLetterBatch(loanIds: string[], templateId: string): GenerateLetterBatchResult {
  const tpl = getItem('letter_templates', templateId);
  if (!tpl || tpl.status !== 'Active') throw new Error('Select an active letter template');
  if (!loanIds.length) throw new Error('Select at least one loan');

  const batchId = nextBatchId();
  const actor = getActor();
  const created: ReminderLetter[] = [];
  let skippedNoGuarantor = 0;
  let seq = 0;

  for (const loanId of loanIds) {
    const loan = getItem('loans', loanId);
    if (!loan) continue;
    const customer = getItem('customers', loan.customerId);
    const guarantors = getAll('guarantors').filter((g) => g.loanId === loanId && g.status === 'Active');

    const targets: { type: 'Borrower' | 'Guarantor'; name: string; address: string; gName: string }[] = [];
    if (tpl.recipientMode === 'Borrower' || tpl.recipientMode === 'Borrower And Guarantor') {
      targets.push({
        type: 'Borrower',
        name: customer?.name ?? 'Borrower',
        address: customer?.address ?? '',
        gName: '',
      });
    }
    if (tpl.recipientMode === 'Guarantor' || tpl.recipientMode === 'Borrower And Guarantor') {
      if (!guarantors.length) {
        skippedNoGuarantor += 1;
      } else {
        guarantors.forEach((g: Guarantor) => {
          targets.push({ type: 'Guarantor', name: g.name, address: g.address || customer?.address || '', gName: g.name });
        });
      }
    }

    for (const t of targets) {
      seq += 1;
      const referenceNo = nextReference(batchId, seq);
      const vars = letterVars(loan, customer, t.name, referenceNo, t.gName);
      const subject = renderTemplate(tpl.subject, vars);
      const body = renderTemplate(tpl.body, vars);
      const letter = createRecord(
        'reminder_letters',
        {
          batchId,
          referenceNo,
          loanId: loan.id,
          customerId: loan.customerId,
          templateId: tpl.id,
          templateName: tpl.name,
          letterType: tpl.letterType,
          language: tpl.language,
          recipientType: t.type,
          recipientName: t.name,
          recipientAddress: t.address,
          subject,
          body,
          status: 'Generated',
          branchId: loan.branchId,
          accountNo: loan.accountNo,
        } satisfies Partial<ReminderLetter>,
        {
          description: `Reminder letter ${referenceNo} generated for ${loan.accountNo} (${t.type})`,
        },
      );
      created.push(letter);
    }
  }

  createAuditLog({
    module: MODULE,
    action: 'GENERATE_BATCH',
    entityType: 'Letter Batch',
    entityId: batchId,
    description: `${actor.name} generated letter batch ${batchId}: ${created.length} letter(s)`,
    after: { batchId, count: created.length, templateId },
  });

  return { batchId, created, skippedNoGuarantor };
}

/** Mark letters Printed and optionally write Comm Log entries. */
export function markLettersPrinted(letterIds: string[]): number {
  const now = new Date().toISOString();
  const actor = getActor();
  let n = 0;
  for (const id of letterIds) {
    const letter = getItem('reminder_letters', id);
    if (!letter) continue;
    let commLogId = letter.commLogId;
    if (!commLogId) {
      const loan = getItem('loans', letter.loanId);
      const log = createRecord(
        'comm_logs',
        {
          loanId: letter.loanId,
          customerId: letter.customerId,
          rmId: loan?.rmId ?? '',
          date: now,
          channel: 'Letter',
          direction: 'Outbound',
          subject: letter.subject,
          summary: `Printed reminder letter ${letter.referenceNo} (${letter.letterType}) to ${letter.recipientType}: ${letter.recipientName}`,
          loggedBy: actor.name,
        },
        { silent: true },
      );
      commLogId = log.id;
    }
    updateRecord(
      'reminder_letters',
      id,
      { status: 'Printed', printedAt: now, commLogId },
      { action: 'PRINT', description: `Letter ${letter.referenceNo} marked Printed` },
    );
    n += 1;
  }
  return n;
}

export function markLettersDispatched(letterIds: string[], note?: string): number {
  const now = new Date().toISOString();
  let n = 0;
  for (const id of letterIds) {
    const letter = getItem('reminder_letters', id);
    if (!letter) continue;
    updateRecord(
      'reminder_letters',
      id,
      {
        status: 'Dispatched',
        dispatchedAt: now,
        dispatchNote: note?.trim() || letter.dispatchNote || 'Handed to courier / registered post (simulated)',
        printedAt: letter.printedAt ?? now,
      },
      { action: 'DISPATCH', description: `Letter ${letter.referenceNo} marked Dispatched` },
    );
    n += 1;
  }
  return n;
}

export function previewLetterBody(loanId: string, templateId: string): { subject: string; body: string; recipientName: string; recipientAddress: string } | null {
  const loan = getItem('loans', loanId);
  const tpl = getItem('letter_templates', templateId);
  if (!loan || !tpl) return null;
  const customer = getItem('customers', loan.customerId);
  const g = getAll('guarantors').find((x) => x.loanId === loanId && x.status === 'Active');
  const isG = tpl.recipientMode === 'Guarantor';
  const name = isG ? g?.name ?? customer?.name ?? 'Recipient' : customer?.name ?? 'Borrower';
  const address = isG ? g?.address || customer?.address || '' : customer?.address ?? '';
  const vars = letterVars(loan, customer, name, 'PREVIEW-001', g?.name ?? '');
  return {
    subject: renderTemplate(tpl.subject, vars),
    body: renderTemplate(tpl.body, vars),
    recipientName: name,
    recipientAddress: address,
  };
}
