/**
 * Module 11 — Rescheduling & Restructuring operations (VALIDATED + AUDITED).
 *
 * CRITICAL PROTOTYPE GUARANTEE:
 * Every proposal, approval, rejection, OTS offer, memo generation and simulated
 * execution in this module is STRICTLY SIMULATED and NEVER modifies the original
 * loan ledger balance in LocalStorage.
 */
import type { GraceInterestTreatment, ProposalType, Restructuring } from '../types';
import { formatBDT, todayISO } from '../utils/format';
import { evaluateProposalEligibility, projectProposalFinancials } from './restructuringEngine';
import { assertAnyModulePermission, assertModulePermission } from './auth';
import { createRecord, pushNotification, updateRecord } from './repository';
import { getActor } from './session';
import { getAll, getItem } from './storage';

export interface ProposalInput {
  loanId: string;
  templateId?: string;
  type: ProposalType;
  requestDate: string;
  existingOutstanding?: number;
  proposedTerms?: string;
  gracePeriodMonths: number;
  gracePeriodExpiryDate?: string;
  graceInterestTreatment: GraceInterestTreatment;
  newDisbursementAmount: number;
  rescheduleCount: number;
  downPaymentAmount: number;
  downPaymentPct: number;
  adjustmentDate: string;
  newInterestRate: number;
  newEmi?: number;
  newTenureMonths: number;
  otsOfferAmount?: number;
  reason: string;
  remarks?: string;
  submitForApproval?: boolean;
}

function buildProposalPayload(input: ProposalInput, existing?: Restructuring) {
  const loan = getItem('loans', input.loanId);
  if (!loan) throw new Error('Select a valid loan account.');
  const existingOutstanding = Math.round(Number(input.existingOutstanding) || loan.outstanding);
  if (existingOutstanding <= 0 && !existing) throw new Error('Selected loan has zero outstanding balance.');

  const proj = projectProposalFinancials({
    type: input.type,
    existingOutstanding,
    downPaymentAmount: input.downPaymentAmount,
    newDisbursementAmount: input.newDisbursementAmount,
    gracePeriodMonths: input.gracePeriodMonths,
    graceInterestTreatment: input.graceInterestTreatment,
    interestRate: input.newInterestRate,
    tenureMonths: input.newTenureMonths,
    adjustmentDate: input.adjustmentDate,
    otsOfferAmount: input.otsOfferAmount,
  });

  const elig = evaluateProposalEligibility(loan, input.type, proj.downPaymentPct, input.newTenureMonths, input.rescheduleCount);
  if (!elig.eligible) {
    throw new Error(`Policy check failed: ${elig.checks.filter((c) => !c.ok).map((c) => `${c.label} (${c.detail})`).join('; ')}`);
  }

  if (!existing) {
    const openSame = getAll('restructurings').find(
      (r) => r.loanId === loan.id && ['Draft', 'Under Review', 'Approved'].includes(r.status),
    );
    if (openSame) {
      throw new Error(`Account ${loan.accountNo} already has an active proposal (${openSame.id} – ${openSame.status}).`);
    }
  }

  const reason = (input.reason ?? '').trim();
  if (!reason) throw new Error('Business justification / remarks are required.');

  const finalEmi = input.newEmi && Number(input.newEmi) > 0 ? Math.round(Number(input.newEmi)) : proj.installmentAmount;
  const memoRef = existing?.memoRef ?? `NCC/REC/MEMO/${todayISO().slice(0, 4)}/${String(getAll('restructurings').length + 1).padStart(4, '0')}`;

  return {
    loanId: loan.id,
    templateId: input.templateId || existing?.templateId || undefined,
    type: input.type,
    requestDate: input.requestDate || todayISO(),
    existingOutstanding,
    proposedTerms: (input.proposedTerms ?? '').trim() || proj.recommendedTermsSummary,
    gracePeriodMonths: proj.gracePeriodMonths,
    gracePeriodExpiryDate: input.gracePeriodExpiryDate || proj.gracePeriodExpiryDate,
    graceInterestTreatment: input.graceInterestTreatment,
    newDisbursementAmount: proj.newDisbursementAmount,
    rescheduleCount: Math.max(1, Math.round(Number(input.rescheduleCount) || 1)),
    downPaymentAmount: proj.downPaymentAmount,
    downPaymentPct: proj.downPaymentPct,
    adjustmentDate: input.adjustmentDate || todayISO(),
    newTenureMonths: Math.max(1, Math.round(Number(input.newTenureMonths) || 1)),
    newInterestRate: Number(input.newInterestRate) || 0,
    newEmi: finalEmi,
    otsOfferAmount: input.type === 'OTS / Compromise' ? Math.round(Number(input.otsOfferAmount ?? proj.totalPayable)) : undefined,
    otsWaiverAmount: input.type === 'OTS / Compromise' ? proj.otsWaiverAmount : undefined,
    reason,
    remarks: (input.remarks ?? '').trim() || reason,
    memoRef,
    simulated: true as const,
  };
}

export function createProposal(input: ProposalInput): Restructuring {
  const payload = buildProposalPayload(input);
  const loan = getItem('loans', payload.loanId)!;
  const status: Restructuring['status'] = input.submitForApproval ? 'Under Review' : 'Draft';
  const rec = createRecord(
    'restructurings',
    {
      ...payload,
      status,
      memoGeneratedAt: new Date().toISOString(),
    },
    {
      action: input.submitForApproval ? 'CREATE_AND_SUBMIT_PROPOSAL' : 'CREATE_PROPOSAL',
      description: `[SIMULATED] Created ${payload.type} proposal on ${loan.accountNo} (Existing: ${formatBDT(payload.existingOutstanding)}, Down pay: ${formatBDT(payload.downPaymentAmount)}). Original loan balance untouched.`,
    },
  );
  if (status === 'Under Review') {
    pushNotification({
      title: `${payload.type} proposal submitted for approval`,
      message: `${rec.id} for ${loan.accountNo} (${formatBDT(payload.existingOutstanding)}) awaits supervisor review (Simulated).`,
      type: 'Info',
      route: '/restructuring?tab=approvals',
      source: 'Rescheduling & Restructuring',
    });
  }
  return rec;
}

export function updateProposal(id: string, input: ProposalInput): Restructuring {
  const existing = getItem('restructurings', id);
  if (!existing) throw new Error('Proposal not found.');
  if (!['Draft', 'Rejected'].includes(existing.status)) {
    throw new Error('Only Draft or Rejected proposals can be edited.');
  }
  const payload = buildProposalPayload(input, existing);
  return updateRecord(
    'restructurings',
    id,
    payload,
    {
      action: 'UPDATE_PROPOSAL',
      description: `[SIMULATED] Updated ${payload.type} proposal ${id}. Original loan balance untouched.`,
    },
  )!;
}

export function submitProposal(id: string, remarks?: string): Restructuring {
  assertAnyModulePermission('restructuring', ['create', 'edit'], 'Submit proposal');
  const r = getItem('restructurings', id);
  if (!r) throw new Error('Proposal not found.');
  if (r.status !== 'Draft') throw new Error('Only Draft proposals can be submitted.');
  const loan = getItem('loans', r.loanId);
  const updated = updateRecord(
    'restructurings',
    id,
    {
      status: 'Under Review',
      ...(remarks?.trim() ? { remarks: remarks.trim() } : {}),
    },
    {
      action: 'SUBMIT_PROPOSAL',
      description: `[SIMULATED] Submitted ${r.type} proposal ${id} (${loan?.accountNo ?? r.loanId}) for supervisor approval.`,
    },
  )!;
  pushNotification({
    title: `${r.type} proposal awaiting supervisor review`,
    message: `${id} (${loan?.accountNo ?? r.loanId}) submitted by ${getActor().name} (Simulated).`,
    type: 'Info',
    route: '/restructuring?tab=approvals',
    source: 'Rescheduling & Restructuring',
  });
  return updated;
}

export function approveProposal(id: string, remarks: string): Restructuring {
  assertModulePermission('restructuring', 'approve', 'Approve proposal');
  const r = getItem('restructurings', id);
  if (!r) throw new Error('Proposal not found.');
  if (r.status !== 'Under Review') throw new Error('Only Under Review proposals can be approved.');
  if (!remarks.trim()) throw new Error('Supervisor approval remarks are required.');
  const actor = getActor();
  const nowIso = new Date().toISOString();
  const loan = getItem('loans', r.loanId);
  const memoRef = r.memoRef ?? `NCC/REC/MEMO/${todayISO().slice(0, 4)}/${r.id}`;
  const updated = updateRecord(
    'restructurings',
    id,
    {
      status: 'Approved',
      approver: actor.name,
      approvedAt: nowIso,
      approvalRemarks: remarks.trim(),
      memoRef,
      memoGeneratedAt: nowIso,
      simulated: true,
    },
    {
      action: 'APPROVE_PROPOSAL',
      description: `[SIMULATED] Supervisor ${actor.name} approved ${r.type} proposal ${id} (${loan?.accountNo ?? r.loanId}). Original loan balance preserved untouched.`,
    },
  )!;
  pushNotification({
    title: `${r.type} proposal approved (Simulated)`,
    message: `${id} for ${loan?.accountNo ?? r.loanId} approved by ${actor.name}. Memo ${memoRef} ready.`,
    type: 'Success',
    route: '/restructuring?tab=memos',
    source: 'Rescheduling & Restructuring',
  });
  return updated;
}

export function rejectProposal(id: string, remarks: string): Restructuring {
  assertModulePermission('restructuring', 'approve', 'Reject proposal');
  const r = getItem('restructurings', id);
  if (!r) throw new Error('Proposal not found.');
  if (r.status !== 'Under Review') throw new Error('Only Under Review proposals can be rejected.');
  if (!remarks.trim()) throw new Error('Rejection remarks are required.');
  const actor = getActor();
  const loan = getItem('loans', r.loanId);
  const updated = updateRecord(
    'restructurings',
    id,
    {
      status: 'Rejected',
      approver: actor.name,
      approvedAt: new Date().toISOString(),
      approvalRemarks: remarks.trim(),
      simulated: true,
    },
    {
      action: 'REJECT_PROPOSAL',
      description: `[SIMULATED] Rejected ${r.type} proposal ${id} (${loan?.accountNo ?? r.loanId}): ${remarks.trim()}`,
    },
  )!;
  pushNotification({
    title: `${r.type} proposal rejected`,
    message: `${id} (${loan?.accountNo ?? r.loanId}) rejected: ${remarks.trim()}`,
    type: 'Warning',
    route: '/restructuring?tab=approvals',
    source: 'Rescheduling & Restructuring',
  });
  return updated;
}

/**
 * Simulated execution: marks the proposal as Implemented (Simulated) and generates/timestamps
 * the official memo reference WITHOUT modifying the original loan balance in LocalStorage.
 */
export function simulateImplementProposal(id: string, remarks?: string): Restructuring {
  assertModulePermission('restructuring', 'approve', 'Simulate implement proposal');
  const r = getItem('restructurings', id);
  if (!r) throw new Error('Proposal not found.');
  if (r.status !== 'Approved') throw new Error('Only Approved proposals can be simulated as Implemented.');
  const loan = getItem('loans', r.loanId);
  const nowIso = new Date().toISOString();
  const memoRef = r.memoRef ?? `NCC/REC/MEMO/${todayISO().slice(0, 4)}/${r.id}`;
  const updated = updateRecord(
    'restructurings',
    id,
    {
      status: 'Implemented',
      simulated: true,
      simulatedExecutedAt: nowIso,
      memoRef,
      memoGeneratedAt: nowIso,
      ...(remarks?.trim() ? { approvalRemarks: `${r.approvalRemarks ? `${r.approvalRemarks} | ` : ''}[Simulated Execution] ${remarks.trim()}` } : {}),
    },
    {
      action: 'SIMULATE_IMPLEMENT_PROPOSAL',
      description: `[SIMULATED] Marked ${r.type} proposal ${id} (${loan?.accountNo ?? r.loanId}) as Implemented (Simulated). Original loan balance (${formatBDT(loan?.outstanding ?? r.existingOutstanding)}) preserved unchanged.`,
    },
  )!;
  pushNotification({
    title: `${r.type} simulated execution recorded`,
    message: `${id} (${loan?.accountNo ?? r.loanId}) marked Implemented (Simulated). Original loan ledger balance untouched.`,
    type: 'Success',
    route: '/restructuring?tab=memos',
    source: 'Rescheduling & Restructuring',
  });
  return updated;
}

export function reopenProposal(id: string): Restructuring {
  assertAnyModulePermission('restructuring', ['create', 'edit'], 'Re-open proposal');
  const r = getItem('restructurings', id);
  if (!r) throw new Error('Proposal not found.');
  if (r.status !== 'Rejected') throw new Error('Only Rejected proposals can be re-opened.');
  return updateRecord(
    'restructurings',
    id,
    { status: 'Draft', simulated: true },
    {
      action: 'REOPEN_PROPOSAL',
      description: `[SIMULATED] Re-opened rejected proposal ${id} back to Draft.`,
    },
  )!;
}

export function generateProposalMemo(id: string): Restructuring {
  const r = getItem('restructurings', id);
  if (!r) throw new Error('Proposal not found.');
  const memoRef = r.memoRef ?? `NCC/REC/MEMO/${todayISO().slice(0, 4)}/${r.id}`;
  return updateRecord(
    'restructurings',
    id,
    { memoRef, memoGeneratedAt: new Date().toISOString(), simulated: true },
    {
      action: 'GENERATE_PROPOSAL_MEMO',
      description: `[SIMULATED] Generated / refreshed credit memo ${memoRef} for proposal ${id}.`,
    },
  )!;
}
