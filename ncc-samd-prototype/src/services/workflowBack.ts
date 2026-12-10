/**
 * One Step Back – restore a workflow record to its previous state or stage.
 * The previous value comes from the recorded trail when the record has moved
 * since this feature was added; otherwise the workflow's own previous step is used.
 */
import type { Auction, LegalCase, Loan, SettlementInstallment } from '../types';
import { CASE_STAGES, stagesOf } from './legalEngine';
import { assertAnyModulePermission } from './auth';
import { applyRecoveryEffect, updateLoanAndRefreshRelatedData } from './loanService';
import { removeRecord, updateRecord } from './repository';
import { getAll, getItem } from './storage';
import { peekWorkflowPrevious } from './workflowTrail';
import { todayISO } from '../utils/format';

export type WorkflowKind =
  | 'settlement'
  | 'writeOff'
  | 'restructuring'
  | 'legalCaseStage'
  | 'legalCaseStatus'
  | 'section33'
  | 'legalCost'
  | 'auction'
  | 'workOrder'
  | 'incentive'
  | 'task'
  | 'escalation'
  | 'parking'
  | 'notice'
  | 'ptp'
  | 'compliance'
  | 'collateral'
  | 'reminderLetter'
  | 'diary'
  | 'callSchedule'
  | 'visit'
  | 'followUp'
  | 'warning'
  | 'campaign';

export interface StepBackPreview {
  from: string;
  to: string;
  field: string;
}

function previousFromHistory(collection: string, id: string, field: string, current: string): string | undefined {
  const rows = getAll('field_history')
    .filter((h) => h.collection === collection && h.recordId === id && h.field === field)
    .sort((a, b) => a.changedAt.localeCompare(b.changedAt) || a.id.localeCompare(b.id));
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].newValue === current && rows[i].oldValue && rows[i].oldValue !== current) return rows[i].oldValue;
  }
  return undefined;
}

function resolvePrevious(collection: string, id: string, field: string, current: string, fallback?: string): string | undefined {
  const trailed = peekWorkflowPrevious(collection, id, field);
  if (trailed && trailed !== current) return trailed;
  const historic = previousFromHistory(collection, id, field, current);
  if (historic && historic !== current) return historic;
  return fallback && fallback !== current ? fallback : undefined;
}

function previousLoanStatus(loanId: string, current: string): Loan['status'] {
  const rows = getAll('field_history')
    .filter((h) => h.collection === 'loans' && h.recordId === loanId && h.field === 'status')
    .sort((a, b) => a.changedAt.localeCompare(b.changedAt) || a.id.localeCompare(b.id));
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].newValue === current && rows[i].oldValue) return rows[i].oldValue as Loan['status'];
  }
  const openLegal = getAll('legal_cases').some((c) => c.loanId === loanId && c.status !== 'Closed');
  return openLegal ? 'In Litigation' : 'Active';
}

function unwindInstallments(schedule: SettlementInstallment[] | undefined, amount: number): SettlementInstallment[] | undefined {
  if (!schedule?.length) return schedule;
  let rem = amount;
  const next = schedule.map((row) => ({ ...row }));
  for (let i = next.length - 1; i >= 0 && rem > 0; i--) {
    const take = Math.min(rem, next[i].paidAmount);
    next[i].paidAmount -= take;
    rem -= take;
    next[i].status = next[i].paidAmount <= 0 ? 'Pending' : next[i].paidAmount >= next[i].amount - 1 ? 'Paid' : 'Partial';
    if (next[i].status !== 'Paid') next[i].paidOn = undefined;
  }
  return next;
}

function settlementPrevious(status: string, id: string): string | undefined {
  if (status === 'Partially Paid' || status === 'Settled') {
    const s = getItem('settlements', id);
    if (!s) return undefined;
    if (status === 'Settled') return s.paidAmount > 0 ? 'Partially Paid' : 'Approved';
    return 'Approved';
  }
  const fallback: Record<string, string> = {
    Proposed: 'Draft',
    'Branch Approved': 'Proposed',
    Approved: 'Branch Approved',
    Rejected: 'Proposed',
  };
  return resolvePrevious('settlements', id, 'status', status, fallback[status]);
}

function auctionPrevious(a: Auction): string | undefined {
  if (a.status === 'Sold' && (a.proceedsPosted ?? 0) > 0) return 'Sold';
  const fallback: Record<string, string> = {
    'Notice Published': 'Planned',
    Held: a.publications.length ? 'Notice Published' : 'Planned',
    Sold: 'Held',
    Unsold: 'Held',
    Postponed: a.publications.length ? 'Notice Published' : 'Planned',
    Cancelled: 'Planned',
  };
  return resolvePrevious('auctions', a.id, 'status', a.status, fallback[a.status]);
}

export function describeStepBack(kind: WorkflowKind, id: string): StepBackPreview | null {
  switch (kind) {
    case 'settlement': {
      const s = getItem('settlements', id);
      if (!s || s.status === 'Draft') return null;
      const to = settlementPrevious(s.status, id);
      if (!to) return null;
      if (s.status === 'Partially Paid' || s.status === 'Settled') {
        const latest = latestSettlementPayment(s.loanId, s.id);
        const amount = latest?.amount ?? s.paidAmount;
        const paidAmount = Math.max(0, s.paidAmount - amount);
        const nextStatus = paidAmount <= 0.5 ? 'Approved' : 'Partially Paid';
        return { from: s.status, to: nextStatus, field: 'status' };
      }
      return { from: s.status, to, field: 'status' };
    }
    case 'writeOff': {
      const w = getItem('write_offs', id);
      if (!w || w.status === 'Proposed') return null;
      const fallback: Record<string, string> = { 'Under Review': 'Proposed', Approved: 'Under Review', Rejected: 'Under Review', 'Written Off': 'Approved' };
      const to = resolvePrevious('write_offs', id, 'status', w.status, fallback[w.status]);
      return to ? { from: w.status, to, field: 'status' } : null;
    }
    case 'restructuring': {
      const r = getItem('restructurings', id);
      if (!r || r.status === 'Draft') return null;
      const fallback: Record<string, string> = { 'Under Review': 'Draft', Approved: 'Under Review', Rejected: 'Under Review', Implemented: 'Approved' };
      const to = resolvePrevious('restructurings', id, 'status', r.status, fallback[r.status]);
      return to ? { from: r.status, to, field: 'status' } : null;
    }
    case 'legalCaseStage': {
      const c = getItem('legal_cases', id);
      if (!c) return null;
      const idx = CASE_STAGES.indexOf(c.stage);
      if (idx <= 0 && !peekWorkflowPrevious('legal_cases', id, 'stage')) return null;
      if (c.status === 'Closed' && c.stage !== 'Disposed') return null;
      const fallback = idx > 0 ? CASE_STAGES[idx - 1] : undefined;
      const to = resolvePrevious('legal_cases', id, 'stage', c.stage, fallback);
      return to ? { from: c.stage, to, field: 'stage' } : null;
    }
    case 'legalCaseStatus': {
      const c = getItem('legal_cases', id);
      if (!c || c.status === 'Open') return null;
      const fallback = c.status === 'On Hold' ? 'Open' : 'Open';
      const to = resolvePrevious('legal_cases', id, 'status', c.status, fallback);
      return to ? { from: c.status, to, field: 'status' } : null;
    }
    case 'section33': {
      const r = getItem('section33', id);
      if (!r) return null;
      const stages = stagesOf(r.kind);
      const idx = stages.indexOf(r.stage);
      if (idx <= 0) return null;
      const to = resolvePrevious('section33', id, 'stage', r.stage, stages[idx - 1]);
      return to ? { from: r.stage, to, field: 'stage' } : null;
    }
    case 'legalCost': {
      const x = getItem('legal_costs', id);
      if (!x || x.status === 'Estimated') return null;
      const fallback = x.status === 'Paid' ? 'Approved' : 'Estimated';
      const to = resolvePrevious('legal_costs', id, 'status', x.status, fallback);
      return to ? { from: x.status, to, field: 'status' } : null;
    }
    case 'auction': {
      const a = getItem('auctions', id);
      if (!a || a.status === 'Planned') return null;
      const to = auctionPrevious(a);
      if (!to) return null;
      if (a.status === 'Sold' && (a.proceedsPosted ?? 0) > 0) return { from: a.status, to: 'Sold, with the last proceeds posting reversed', field: 'proceedsPosted' };
      return { from: a.status, to, field: 'status' };
    }
    case 'workOrder': {
      const w = getItem('work_orders', id);
      if (!w || w.status === 'Issued') return null;
      const fallback: Record<string, string> = { 'In Progress': 'Issued', Completed: 'In Progress', Cancelled: 'Issued' };
      const to = resolvePrevious('work_orders', id, 'status', w.status, fallback[w.status]);
      return to ? { from: w.status, to, field: 'status' } : null;
    }
    case 'incentive': {
      const i = getItem('incentives', id);
      if (!i || i.status === 'Calculated') return null;
      const fallback: Record<string, string> = { 'Pending Approval': 'Calculated', Approved: 'Pending Approval', Paid: 'Approved' };
      const to = resolvePrevious('incentives', id, 'status', i.status, fallback[i.status]);
      return to ? { from: i.status, to, field: 'status' } : null;
    }
    case 'task': {
      const t = getItem('rm_tasks', id);
      if (!t || t.status === 'Open') return null;
      const fallback: Record<string, string> = { 'In Progress': 'Open', Completed: 'In Progress', Cancelled: 'Open' };
      const to = resolvePrevious('rm_tasks', id, 'status', t.status, fallback[t.status]);
      return to ? { from: t.status, to, field: 'status' } : null;
    }
    case 'escalation': {
      const e = getItem('escalations', id);
      if (!e || e.status === 'Open') return null;
      const fallback: Record<string, string> = { Acknowledged: 'Open', 'In Progress': 'Acknowledged', Resolved: 'In Progress', 'Closed (No Action)': 'In Progress' };
      const to = resolvePrevious('escalations', id, 'status', e.status, fallback[e.status]);
      return to ? { from: e.status, to, field: 'status' } : null;
    }
    case 'parking': {
      const p = getItem('parking_entries', id);
      if (!p || p.status === 'Draft') return null;
      const fallback: Record<string, string> = { Posted: 'Draft', Cleared: 'Posted', Reversed: p.postedAt ? 'Posted' : 'Draft' };
      const to = resolvePrevious('parking_entries', id, 'status', p.status, fallback[p.status]);
      return to ? { from: p.status, to, field: 'status' } : null;
    }
    case 'notice': {
      const n = getItem('legal_notices', id);
      if (!n || n.deliveryStatus === 'Draft') return null;
      const fallback: Record<string, string> = { Issued: 'Draft', Served: 'Issued', Returned: 'Issued' };
      const to = resolvePrevious('legal_notices', id, 'deliveryStatus', n.deliveryStatus, fallback[n.deliveryStatus]);
      return to ? { from: n.deliveryStatus, to, field: 'deliveryStatus' } : null;
    }
    case 'ptp': {
      const p = getItem('ptps', id);
      if (!p || p.status === 'Pending') return null;
      if (p.paidAmount > 0) {
        const payments = getAll('recoveries')
          .filter((r) => r.ptpId === p.id)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
        const amount = payments[0]?.amount ?? p.paidAmount;
        const paidAmount = Math.max(0, p.paidAmount - amount);
        return { from: p.status, to: paidAmount <= 0.5 ? 'Pending' : 'Partially Kept', field: 'status' };
      }
      const fallback: Record<string, string> = { Kept: 'Pending', 'Partially Kept': 'Pending', Broken: 'Pending', Rescheduled: 'Pending' };
      const to = resolvePrevious('ptps', id, 'status', p.status, fallback[p.status]);
      return to ? { from: p.status, to, field: 'status' } : null;
    }
    case 'compliance': {
      const c = getItem('compliance_items', id);
      if (!c || c.status === 'Pending') return null;
      const fallback: Record<string, string> = { 'In Progress': 'Pending', Compliant: 'In Progress', Overdue: 'Pending' };
      const raw = resolvePrevious('compliance_items', id, 'status', c.status, fallback[c.status]);
      if (!raw) return null;
      const to = raw === 'Pending' && c.dueDate < todayISO() ? 'Overdue' : raw;
      return to !== c.status ? { from: c.status, to, field: 'status' } : null;
    }
    case 'collateral': {
      const col = getItem('collaterals', id);
      if (!col || col.status === 'Held') return null;
      const fallback: Record<string, string> = { 'Under Auction': 'Held', Sold: 'Under Auction', Released: 'Held' };
      const to = resolvePrevious('collaterals', id, 'status', col.status, fallback[col.status]);
      return to ? { from: col.status, to, field: 'status' } : null;
    }
    case 'reminderLetter': {
      const letter = getItem('reminder_letters', id);
      if (!letter || letter.status === 'Generated') return null;
      const fallback: Record<string, string> = { Printed: 'Generated', Dispatched: 'Printed' };
      const to = resolvePrevious('reminder_letters', id, 'status', letter.status, fallback[letter.status]);
      return to ? { from: letter.status, to, field: 'status' } : null;
    }
    case 'diary': {
      const entry = getItem('court_diary', id);
      if (!entry || entry.status === 'Scheduled') return null;
      const to = resolvePrevious('court_diary', id, 'status', entry.status, 'Scheduled');
      return to ? { from: entry.status, to, field: 'status' } : null;
    }
    case 'callSchedule': {
      const call = getItem('call_schedules', id);
      if (!call || call.status === 'Scheduled') return null;
      const to = resolvePrevious('call_schedules', id, 'status', call.status, 'Scheduled');
      return to ? { from: call.status, to, field: 'status' } : null;
    }
    case 'visit': {
      const visit = getItem('visits', id);
      if (!visit || visit.status === 'Planned') return null;
      const to = resolvePrevious('visits', id, 'status', visit.status, 'Planned');
      return to ? { from: visit.status, to, field: 'status' } : null;
    }
    case 'followUp': {
      const follow = getItem('write_off_followups', id);
      if (!follow || follow.status === 'Scheduled') return null;
      const to = resolvePrevious('write_off_followups', id, 'status', follow.status, 'Scheduled');
      return to ? { from: follow.status, to, field: 'status' } : null;
    }
    case 'warning': {
      const warning = getItem('early_warnings', id);
      if (!warning || warning.status === 'Open') return null;
      const fallback = warning.status === 'Resolved' ? 'Acknowledged' : 'Open';
      const to = resolvePrevious('early_warnings', id, 'status', warning.status, fallback);
      return to ? { from: warning.status, to, field: 'status' } : null;
    }
    case 'campaign': {
      const campaign = getItem('bot_campaigns', id);
      if (!campaign || campaign.status === 'Draft') return null;
      const fallback: Record<string, string> = { Scheduled: 'Draft', Running: 'Scheduled', Paused: 'Running', Stopped: 'Running', Completed: 'Running' };
      const to = resolvePrevious('bot_campaigns', id, 'status', campaign.status, fallback[campaign.status]);
      return to ? { from: campaign.status, to, field: 'status' } : null;
    }
    default:
      return null;
  }
}

function latestSettlementPayment(loanId: string, settlementId: string) {
  const matched = getAll('recoveries')
    .filter((r) => r.loanId === loanId && r.source === 'Settlement' && (r.reference.includes(settlementId) || (r.remarks ?? '').includes(settlementId)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  if (matched[0]) return matched[0];
  return getAll('recoveries')
    .filter((r) => r.loanId === loanId && r.source === 'Settlement')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))[0];
}

function requireReason(reason: string): string {
  const text = reason.trim();
  if (text.length < 3) throw new Error('Enter a reason of at least 3 characters.');
  return text;
}

function stepSettlement(id: string, reason: string): void {
  assertAnyModulePermission('settlement', ['edit', 'approve'], 'Step settlement back');
  const s = getItem('settlements', id);
  if (!s) throw new Error('Settlement not found.');
  if (s.status === 'Draft') throw new Error('This settlement is already at Draft.');

  if (s.status === 'Partially Paid' || s.status === 'Settled') {
    const latest = latestSettlementPayment(s.loanId, s.id);
    const amount = latest?.amount ?? s.paidAmount;
    if (latest) {
      applyRecoveryEffect(latest, -1);
      removeRecord('recoveries', latest.id, { action: 'STEP_BACK', description: `Settlement payment ${latest.id} reversed while stepping ${s.id} back. ${reason}` });
    } else if (amount > 0) {
      const loan = getItem('loans', s.loanId);
      if (loan) updateLoanAndRefreshRelatedData(loan.id, { principalOutstanding: loan.principalOutstanding + amount }, { action: 'STEP_BACK', description: `Settlement ${s.id} payment of ${amount} reversed. ${reason}` });
    }
    const paidAmount = Math.max(0, s.paidAmount - amount);
    const nextStatus: 'Approved' | 'Partially Paid' = paidAmount <= 0.5 ? 'Approved' : 'Partially Paid';
    const loan = getItem('loans', s.loanId);
    if (loan && (loan.status === 'Settled' || loan.status === 'Closed')) {
      updateLoanAndRefreshRelatedData(loan.id, { status: previousLoanStatus(loan.id, loan.status) }, { action: 'STEP_BACK', description: `Loan ${loan.accountNo} restored after settlement ${s.id} stepped back. ${reason}` });
    }
    updateRecord(
      'settlements',
      id,
      { status: nextStatus, paidAmount, installmentSchedule: unwindInstallments(s.installmentSchedule, amount), approvalRemarks: `${s.approvalRemarks ? `${s.approvalRemarks} | ` : ''}Stepped back: ${reason}` },
      { action: 'STEP_BACK', description: `Settlement ${s.id} stepped back from ${s.status} to ${nextStatus}: ${reason}` },
    );
    return;
  }

  const to = settlementPrevious(s.status, id);
  if (!to) throw new Error('There is no previous settlement stage to restore.');
  updateRecord(
    'settlements',
    id,
    {
      status: to as typeof s.status,
      approvedAt: to === 'Approved' ? s.approvedAt : undefined,
      approver: to === 'Draft' || to === 'Proposed' ? undefined : s.approver,
      approvalRemarks: `${s.approvalRemarks ? `${s.approvalRemarks} | ` : ''}Stepped back: ${reason}`,
    },
    { action: 'STEP_BACK', description: `Settlement ${s.id} stepped back from ${s.status} to ${to}: ${reason}` },
  );
}

function stepWriteOff(id: string, reason: string): void {
  assertAnyModulePermission('write-off', ['edit', 'approve'], 'Step write-off back');
  const w = getItem('write_offs', id);
  if (!w) throw new Error('Write-off proposal not found.');
  const preview = describeStepBack('writeOff', id);
  if (!preview) throw new Error('This write-off is already at the first stage.');
  const to = preview.to as typeof w.status;
  updateRecord(
    'write_offs',
    id,
    {
      status: to,
      approver: to === 'Approved' || to === 'Written Off' ? w.approver : undefined,
      approvalDate: to === 'Approved' || to === 'Written Off' ? w.approvalDate : undefined,
      approvalRemarks: `${w.approvalRemarks ? `${w.approvalRemarks} | ` : ''}Stepped back: ${reason}`,
    },
    { action: 'STEP_BACK', description: `Write-off ${w.id} stepped back from ${w.status} to ${to}: ${reason}` },
  );
  if (w.status === 'Written Off') {
    const loan = getItem('loans', w.loanId);
    if (loan && loan.status === 'Written Off') {
      updateLoanAndRefreshRelatedData(loan.id, { status: previousLoanStatus(loan.id, 'Written Off') }, { action: 'STEP_BACK', description: `Loan ${loan.accountNo} restored after write-off ${w.id} stepped back. ${reason}` });
    }
  }
}

function stepRestructuring(id: string, reason: string): void {
  assertAnyModulePermission('restructuring', ['edit', 'approve', 'create'], 'Step proposal back');
  const r = getItem('restructurings', id);
  if (!r) throw new Error('Proposal not found.');
  const preview = describeStepBack('restructuring', id);
  if (!preview) throw new Error('This proposal is already at Draft.');
  const to = preview.to as typeof r.status;
  updateRecord(
    'restructurings',
    id,
    {
      status: to,
      approver: to === 'Approved' || to === 'Implemented' ? r.approver : undefined,
      approvedAt: to === 'Approved' || to === 'Implemented' ? r.approvedAt : undefined,
      simulatedExecutedAt: to === 'Implemented' ? r.simulatedExecutedAt : undefined,
      approvalRemarks: `${r.approvalRemarks ? `${r.approvalRemarks} | ` : ''}Stepped back: ${reason}`,
    },
    { action: 'STEP_BACK', description: `Proposal ${r.id} stepped back from ${r.status} to ${to}: ${reason}` },
  );
}

function stepLegalCaseStage(id: string, reason: string): void {
  assertAnyModulePermission('legal', ['edit', 'create'], 'Step legal stage back');
  const c = getItem('legal_cases', id);
  if (!c) throw new Error('Legal case not found.');
  const preview = describeStepBack('legalCaseStage', id);
  if (!preview) throw new Error('This case is already at the first stage.');
  const to = preview.to as LegalCase['stage'];
  const reopen = c.status === 'Closed' && c.stage === 'Disposed';
  updateRecord(
    'legal_cases',
    id,
    {
      stage: to,
      ...(reopen ? { status: 'Open' as const, closedOn: undefined, closureReason: undefined } : {}),
      remarks: `${c.remarks ? `${c.remarks} | ` : ''}Stage stepped back from ${c.stage} to ${to}: ${reason}`,
    },
    { action: 'STEP_BACK', description: `Case ${c.caseNo} stage stepped back from ${c.stage} to ${to}: ${reason}` },
  );
  if (reopen) {
    const loan = getItem('loans', c.loanId);
    if (loan && (loan.status === 'Active' || loan.status === 'Rescheduled')) {
      updateLoanAndRefreshRelatedData(loan.id, { status: 'In Litigation' }, { action: 'STEP_BACK', description: `Loan ${loan.accountNo} returned to In Litigation – case ${c.caseNo} stepped back from Disposed` });
    }
  }
}

function stepLegalCaseStatus(id: string, reason: string): void {
  assertAnyModulePermission('legal', ['edit', 'create'], 'Step legal status back');
  const c = getItem('legal_cases', id);
  if (!c) throw new Error('Legal case not found.');
  const preview = describeStepBack('legalCaseStatus', id);
  if (!preview) throw new Error('This case status is already at the first state.');
  const to = preview.to as LegalCase['status'];
  const stageBack = c.status === 'Closed' ? peekWorkflowPrevious('legal_cases', id, 'stage') : undefined;
  updateRecord(
    'legal_cases',
    id,
    {
      status: to,
      closedOn: to === 'Closed' ? c.closedOn : undefined,
      closureReason: to === 'Closed' ? c.closureReason : undefined,
      ...(stageBack ? { stage: stageBack as LegalCase['stage'] } : {}),
      remarks: `${c.remarks ? `${c.remarks} | ` : ''}Status stepped back from ${c.status} to ${to}: ${reason}`,
    },
    { action: 'STEP_BACK', description: `Case ${c.caseNo} status stepped back from ${c.status} to ${to}: ${reason}` },
  );
  if (c.status === 'Closed' && to !== 'Closed') {
    const loan = getItem('loans', c.loanId);
    if (loan && (loan.status === 'Active' || loan.status === 'Rescheduled')) {
      updateLoanAndRefreshRelatedData(loan.id, { status: 'In Litigation' }, { action: 'STEP_BACK', description: `Loan ${loan.accountNo} returned to In Litigation – case ${c.caseNo} stepped back` });
    }
  }
}

function stepSection33(id: string, reason: string): void {
  assertAnyModulePermission('legal', ['edit', 'create'], 'Step Section 33 back');
  const r = getItem('section33', id);
  if (!r) throw new Error('Section 33 record not found.');
  const preview = describeStepBack('section33', id);
  if (!preview) throw new Error('This record is already at the first stage.');
  updateRecord(
    'section33',
    id,
    { stage: preview.to, issuedDate: preview.to === stagesOf(r.kind)[stagesOf(r.kind).length - 1] ? r.issuedDate : undefined, remarks: `${r.remarks ? `${r.remarks} | ` : ''}Stepped back from ${r.stage} to ${preview.to}: ${reason}` },
    { action: 'STEP_BACK', description: `Section ${r.kind} stepped back from ${r.stage} to ${preview.to}: ${reason}` },
  );
}

function stepLegalCost(id: string, reason: string): void {
  assertAnyModulePermission('legal', ['edit', 'approve'], 'Step legal cost back');
  const x = getItem('legal_costs', id);
  if (!x) throw new Error('Cost entry not found.');
  const preview = describeStepBack('legalCost', id);
  if (!preview) throw new Error('This cost is already Estimated.');
  const to = preview.to as typeof x.status;
  updateRecord(
    'legal_costs',
    id,
    { status: to, paidOn: to === 'Paid' ? x.paidOn : undefined, voucherNo: to === 'Estimated' ? undefined : x.voucherNo },
    { action: 'STEP_BACK', description: `Legal cost ${x.id} stepped back from ${x.status} to ${to}: ${reason}` },
  );
}

function stepAuction(id: string, reason: string): void {
  assertAnyModulePermission('legal', ['edit', 'create'], 'Step auction back');
  const a = getItem('auctions', id);
  if (!a) throw new Error('Auction not found.');
  if (a.status === 'Sold' && (a.proceedsPosted ?? 0) > 0) {
    const posted = getAll('recoveries')
      .filter((r) => r.loanId === a.loanId && r.source === 'Auction / Legal' && (r.reference.includes(a.auctionNo) || r.remarks.includes(a.auctionNo)))
      .sort((x, y) => y.createdAt.localeCompare(x.createdAt) || y.id.localeCompare(x.id));
    const latest = posted[0];
    const amount = latest?.amount ?? a.proceedsPosted ?? 0;
    if (latest) {
      applyRecoveryEffect(latest, -1);
      removeRecord('recoveries', latest.id, { action: 'STEP_BACK', description: `Auction proceeds ${latest.id} reversed for ${a.auctionNo}. ${reason}` });
    }
    updateRecord('auctions', id, { proceedsPosted: Math.max(0, (a.proceedsPosted ?? 0) - amount), remarks: `${a.remarks ? `${a.remarks} | ` : ''}Last proceeds posting stepped back: ${reason}` }, { action: 'STEP_BACK', description: `Auction ${a.auctionNo} proceeds posting stepped back: ${reason}` });
    return;
  }
  const preview = describeStepBack('auction', id);
  if (!preview) throw new Error('This auction is already at the first stage.');
  const to = preview.to as Auction['status'];
  updateRecord(
    'auctions',
    id,
    {
      status: to,
      bidder: to === 'Sold' ? a.bidder : undefined,
      soldAmount: to === 'Sold' ? a.soldAmount : undefined,
      bidAmount: to === 'Sold' ? a.bidAmount : undefined,
      remarks: `${a.remarks ? `${a.remarks} | ` : ''}Stepped back from ${a.status} to ${to}: ${reason}`,
    },
    { action: 'STEP_BACK', description: `Auction ${a.auctionNo} stepped back from ${a.status} to ${to}: ${reason}` },
  );
  const col = a.collateralId ? getItem('collaterals', a.collateralId) : undefined;
  if (col && a.status === 'Sold') updateRecord('collaterals', col.id, { status: 'Under Auction' }, { action: 'STEP_BACK', description: `Collateral ${col.id} returned to Under Auction after ${a.auctionNo} stepped back` });
  if (col && a.status === 'Cancelled' && col.status === 'Held') updateRecord('collaterals', col.id, { status: 'Under Auction' }, { action: 'STEP_BACK', description: `Collateral ${col.id} returned to Under Auction after cancelled auction ${a.auctionNo} stepped back` });
}

function stepWorkOrder(id: string, reason: string): void {
  assertAnyModulePermission('legal', ['edit', 'create'], 'Step work order back');
  const w = getItem('work_orders', id);
  if (!w) throw new Error('Work order not found.');
  const preview = describeStepBack('workOrder', id);
  if (!preview) throw new Error('This work order is already Issued.');
  const to = preview.to as typeof w.status;
  updateRecord(
    'work_orders',
    id,
    { status: to, completedOn: to === 'Completed' ? w.completedOn : undefined, remarks: `${w.remarks ? `${w.remarks} | ` : ''}Stepped back from ${w.status} to ${to}: ${reason}` },
    { action: 'STEP_BACK', description: `Work order ${w.workOrderNo} stepped back from ${w.status} to ${to}: ${reason}` },
  );
}

function stepIncentive(id: string, reason: string): void {
  assertAnyModulePermission('rm-performance', ['edit', 'approve'], 'Step incentive back');
  const i = getItem('incentives', id);
  if (!i) throw new Error('Incentive not found.');
  const preview = describeStepBack('incentive', id);
  if (!preview) throw new Error('This incentive is already Calculated.');
  const to = preview.to as typeof i.status;
  updateRecord(
    'incentives',
    id,
    {
      status: to,
      submittedAt: to === 'Calculated' ? undefined : i.submittedAt,
      approvedAt: to === 'Approved' || to === 'Paid' ? i.approvedAt : undefined,
      approvedByName: to === 'Approved' || to === 'Paid' ? i.approvedByName : undefined,
      paidAt: to === 'Paid' ? i.paidAt : undefined,
      paymentRef: to === 'Paid' ? i.paymentRef : undefined,
      remarks: `${i.remarks ? `${i.remarks} | ` : ''}Stepped back from ${i.status} to ${to}: ${reason}`,
    },
    { action: 'STEP_BACK', description: `Incentive ${i.id} stepped back from ${i.status} to ${to}: ${reason}` },
  );
}

function stepTask(id: string, reason: string): void {
  assertAnyModulePermission('rm-performance', ['edit', 'create'], 'Step task back');
  const t = getItem('rm_tasks', id);
  if (!t) throw new Error('Task not found.');
  const preview = describeStepBack('task', id);
  if (!preview) throw new Error('This task is already Open.');
  const to = preview.to as typeof t.status;
  updateRecord(
    'rm_tasks',
    id,
    { status: to, completedAt: to === 'Completed' || to === 'Cancelled' ? t.completedAt : undefined, completionNotes: to === 'Completed' || to === 'Cancelled' ? t.completionNotes : undefined },
    { action: 'STEP_BACK', description: `Task "${t.title}" stepped back from ${t.status} to ${to}: ${reason}` },
  );
}

function stepEscalation(id: string, reason: string): void {
  assertAnyModulePermission('rm-performance', ['edit', 'approve'], 'Step escalation back');
  const e = getItem('escalations', id);
  if (!e) throw new Error('Escalation not found.');
  const preview = describeStepBack('escalation', id);
  if (!preview) throw new Error('This escalation is already Open.');
  const to = preview.to as typeof e.status;
  const stillClosed = to === 'Resolved' || to === 'Closed (No Action)';
  updateRecord(
    'escalations',
    id,
    { status: to, resolvedOn: stillClosed ? e.resolvedOn : undefined, resolvedByName: stillClosed ? e.resolvedByName : undefined, resolution: stillClosed ? e.resolution : undefined },
    { action: 'STEP_BACK', description: `Escalation "${e.title}" stepped back from ${e.status} to ${to}: ${reason}` },
  );
}

function stepParking(id: string, reason: string): void {
  assertAnyModulePermission('rm-parking', ['edit', 'approve', 'create'], 'Step parking back');
  const p = getItem('parking_entries', id);
  if (!p) throw new Error('Parking entry not found.');
  const preview = describeStepBack('parking', id);
  if (!preview) throw new Error('This parking entry is already Draft.');
  const to = preview.to as typeof p.status;
  updateRecord(
    'parking_entries',
    id,
    {
      status: to,
      postedAt: to === 'Draft' ? undefined : p.postedAt,
      postedByName: to === 'Draft' ? undefined : p.postedByName,
      clearedAt: to === 'Cleared' ? p.clearedAt : undefined,
      clearedByName: to === 'Cleared' ? p.clearedByName : undefined,
      reversedAt: to === 'Reversed' ? p.reversedAt : undefined,
      remarks: `${p.remarks ? `${p.remarks} | ` : ''}Stepped back from ${p.status} to ${to}: ${reason}`,
    },
    { action: 'STEP_BACK', description: `Parking ${p.reference} stepped back from ${p.status} to ${to}: ${reason}` },
  );
}

function stepNotice(id: string, reason: string): void {
  assertAnyModulePermission('legal', ['edit', 'create'], 'Step notice back');
  const n = getItem('legal_notices', id);
  if (!n) throw new Error('Notice not found.');
  const preview = describeStepBack('notice', id);
  if (!preview) throw new Error('This notice is already Draft.');
  updateRecord(
    'legal_notices',
    id,
    { deliveryStatus: preview.to as typeof n.deliveryStatus, remarks: `${n.remarks ? `${n.remarks} | ` : ''}Stepped back from ${n.deliveryStatus} to ${preview.to}: ${reason}` },
    { action: 'STEP_BACK', description: `${n.noticeType} stepped back from ${n.deliveryStatus} to ${preview.to}: ${reason}` },
  );
}

function stepPtp(id: string, reason: string): void {
  assertAnyModulePermission('ptp-calls', ['edit', 'create'], 'Step PTP back');
  const p = getItem('ptps', id);
  if (!p) throw new Error('PTP not found.');
  if (p.paidAmount > 0) {
    const payments = getAll('recoveries')
      .filter((r) => r.ptpId === p.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    const latest = payments[0];
    const amount = latest?.amount ?? p.paidAmount;
    if (latest) {
      applyRecoveryEffect(latest, -1);
      removeRecord('recoveries', latest.id, { action: 'STEP_BACK', description: `PTP payment ${latest.id} reversed while stepping ${p.id} back. ${reason}` });
    }
    const paidAmount = Math.max(0, p.paidAmount - amount);
    const status = paidAmount <= 0.5 ? 'Pending' : 'Partially Kept';
    updateRecord('ptps', id, { paidAmount, status, remarks: `${p.remarks ? `${p.remarks} | ` : ''}Stepped back: ${reason}` }, { action: 'STEP_BACK', description: `PTP ${p.id} stepped back from ${p.status} to ${status}: ${reason}` });
    return;
  }
  const preview = describeStepBack('ptp', id);
  if (!preview) throw new Error('This promise is already Pending.');
  const to = preview.to as typeof p.status;
  updateRecord(
    'ptps',
    id,
    {
      status: to,
      promisedDate: p.status === 'Rescheduled' && p.originalDate ? p.originalDate : p.promisedDate,
      remarks: `${p.remarks ? `${p.remarks} | ` : ''}Stepped back from ${p.status} to ${to}: ${reason}`,
    },
    { action: 'STEP_BACK', description: `PTP ${p.id} stepped back from ${p.status} to ${to}: ${reason}` },
  );
}

function stepSimple(
  id: string,
  reason: string,
  kind: WorkflowKind,
  collection: 'collaterals' | 'reminder_letters' | 'court_diary' | 'call_schedules' | 'visits' | 'write_off_followups' | 'early_warnings' | 'bot_campaigns',
  moduleKey: string,
  actions: string[],
  label: string,
  patchFor: (to: string, current: Record<string, unknown>) => Record<string, unknown>,
  nameOf: (row: Record<string, unknown>) => string,
): void {
  assertAnyModulePermission(moduleKey, actions, label);
  const row = getItem(collection, id) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Record not found.');
  const preview = describeStepBack(kind, id);
  if (!preview) throw new Error('This record is already at the first stage.');
  const from = String(row.status ?? '');
  updateRecord(
    collection,
    id,
    { status: preview.to, ...patchFor(preview.to, row) } as never,
    { action: 'STEP_BACK', description: `${nameOf(row)} stepped back from ${from} to ${preview.to}: ${reason}` },
  );
}

function stepCollateral(id: string, reason: string): void {
  stepSimple(id, reason, 'collateral', 'collaterals', 'collateral', ['edit', 'create'], 'Step security back', (to) => (
    to === 'Held' ? { lienStatus: 'Registered' } : to === 'Released' ? { lienStatus: 'Released' } : {}
  ), (row) => `Security ${String(row.id)}`);
}

function stepReminderLetter(id: string, reason: string): void {
  stepSimple(id, reason, 'reminderLetter', 'reminder_letters', 'reminder-letters', ['edit', 'create'], 'Step letter back', (to) => (
    to === 'Generated' ? { printedAt: undefined, dispatchedAt: undefined, dispatchNote: undefined } : to === 'Printed' ? { dispatchedAt: undefined, dispatchNote: undefined } : {}
  ), (row) => `Letter ${String(row.referenceNo ?? row.id)}`);
}

function stepDiary(id: string, reason: string): void {
  stepSimple(id, reason, 'diary', 'court_diary', 'legal', ['edit', 'create'], 'Step diary entry back', (to) => (
    to === 'Scheduled' ? { outcome: undefined, nextDate: undefined } : {}
  ), (row) => `Diary entry ${String(row.title ?? row.id)}`);
}

function stepCallSchedule(id: string, reason: string): void {
  stepSimple(id, reason, 'callSchedule', 'call_schedules', 'ptp-calls', ['edit', 'create'], 'Step scheduled call back', () => ({}), (row) => `Scheduled call ${String(row.id)}`);
}

function stepVisit(id: string, reason: string): void {
  stepSimple(id, reason, 'visit', 'visits', 'rm-performance', ['edit', 'create'], 'Step visit back', (to) => (
    to === 'Planned' ? { completedAt: undefined } : {}
  ), (row) => `Visit ${String(row.id)}`);
}

function stepFollowUp(id: string, reason: string): void {
  stepSimple(id, reason, 'followUp', 'write_off_followups', 'write-off', ['edit', 'create'], 'Step follow-up back', () => ({}), (row) => `Follow-up ${String(row.id)}`);
}

function stepWarning(id: string, reason: string): void {
  stepSimple(id, reason, 'warning', 'early_warnings', 'loan-monitoring', ['edit', 'create'], 'Step alert back', (to) => (
    to === 'Open'
      ? { acknowledgedBy: undefined, acknowledgedAt: undefined, resolvedOn: undefined }
      : to === 'Acknowledged'
        ? { resolvedOn: undefined }
        : {}
  ), (row) => `Alert ${String(row.ruleName ?? row.id)}`);
}

function stepCampaign(id: string, reason: string): void {
  stepSimple(id, reason, 'campaign', 'bot_campaigns', 'ai-notifications', ['edit', 'create'], 'Step campaign back', (to) => (
    to === 'Draft' || to === 'Scheduled' ? { startedAt: undefined, stoppedAt: undefined } : to === 'Running' ? { stoppedAt: undefined } : {}
  ), (row) => `Campaign ${String(row.name ?? row.id)}`);
}

function stepCompliance(id: string, reason: string): void {
  assertAnyModulePermission('compliance', ['edit', 'create'], 'Step compliance item back');
  const c = getItem('compliance_items', id);
  if (!c) throw new Error('Compliance item not found.');
  const preview = describeStepBack('compliance', id);
  if (!preview) throw new Error('This item is already Pending.');
  const to = preview.to === 'Pending' && c.dueDate < todayISO() ? 'Overdue' : preview.to;
  updateRecord(
    'compliance_items',
    id,
    { status: to as typeof c.status, remarks: `${c.remarks ? `${c.remarks} | ` : ''}Stepped back from ${c.status} to ${to}: ${reason}` },
    { action: 'STEP_BACK', description: `Compliance ${c.reference} stepped back from ${c.status} to ${to}: ${reason}` },
  );
}

export function stepBackWorkflow(kind: WorkflowKind, id: string, reason: string): StepBackPreview {
  const why = requireReason(reason);
  const preview = describeStepBack(kind, id);
  if (!preview) throw new Error('There is no previous state to restore.');
  switch (kind) {
    case 'settlement':
      stepSettlement(id, why);
      break;
    case 'writeOff':
      stepWriteOff(id, why);
      break;
    case 'restructuring':
      stepRestructuring(id, why);
      break;
    case 'legalCaseStage':
      stepLegalCaseStage(id, why);
      break;
    case 'legalCaseStatus':
      stepLegalCaseStatus(id, why);
      break;
    case 'section33':
      stepSection33(id, why);
      break;
    case 'legalCost':
      stepLegalCost(id, why);
      break;
    case 'auction':
      stepAuction(id, why);
      break;
    case 'workOrder':
      stepWorkOrder(id, why);
      break;
    case 'incentive':
      stepIncentive(id, why);
      break;
    case 'task':
      stepTask(id, why);
      break;
    case 'escalation':
      stepEscalation(id, why);
      break;
    case 'parking':
      stepParking(id, why);
      break;
    case 'notice':
      stepNotice(id, why);
      break;
    case 'ptp':
      stepPtp(id, why);
      break;
    case 'compliance':
      stepCompliance(id, why);
      break;
    case 'collateral':
      stepCollateral(id, why);
      break;
    case 'reminderLetter':
      stepReminderLetter(id, why);
      break;
    case 'diary':
      stepDiary(id, why);
      break;
    case 'callSchedule':
      stepCallSchedule(id, why);
      break;
    case 'visit':
      stepVisit(id, why);
      break;
    case 'followUp':
      stepFollowUp(id, why);
      break;
    case 'warning':
      stepWarning(id, why);
      break;
    case 'campaign':
      stepCampaign(id, why);
      break;
  }
  return preview;
}

export function stepBackLabel(kind: WorkflowKind, id: string): string | undefined {
  const preview = describeStepBack(kind, id);
  return preview ? `Step back to ${preview.to}` : undefined;
}
