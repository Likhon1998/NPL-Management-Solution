import { useMemo } from 'react';
import type { LegalCase } from '../../types';
import { FormModal } from '../../components/modals/FormModal';
import type { FieldDef } from '../../components/forms/types';
import { useAct } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { CASE_STAGES, CASE_TYPES, COST_STATUSES, COST_TYPES, COURTS, DIARY_TYPES, DISTRICTS, isOpenCase } from '../../services/legalEngine';
import { addDiaryEntry, addLegalCost, assignLawyer, createLegalCase, recordHearing, setCaseStatus, updateLegalCase, type CaseInput } from '../../services/legalOps';
import { useConfirm } from '../../hooks/useConfirm';
import { getActor } from '../../services/session';
import { formatBDT, formatDate, todayISO, addDays } from '../../utils/format';
import { legalOfficerOptions, lawyerOptions, loanOptions, toOptions } from '../../utils/options';

const LIVE = ['Active', 'Rescheduled', 'In Litigation'];
const FORM_STAGES = CASE_STAGES.filter((s) => s !== 'Disposed');
const today = () => todayISO();

/* ------------------------------ create / edit case ------------------------------ */
export function CaseFormModal({ open, existing, loanId, fromReferral, onClose, onSaved }: { open: boolean; existing?: LegalCase; loanId?: string; fromReferral?: boolean; onClose: () => void; onSaved?: (c: LegalCase) => void }) {
  const act = useAct();
  const isEdit = !!existing;
  const fields: FieldDef[] = useMemo(
    () => [
      { name: 'loanId', label: 'Loan account', type: 'select', required: true, span: 2, options: () => loanOptions((l) => LIVE.includes(l.status) || l.id === (existing?.loanId ?? loanId)), disabled: (_v, edit) => edit || !!loanId, hint: 'Cases can be filed only on live loan accounts.' },
      { name: 'caseNo', label: 'Case number', type: 'text', placeholder: 'Auto-generated if left blank', hint: 'e.g. ARA Suit No. 214/2026' },
      { name: 'caseType', label: 'Case type', type: 'select', required: true, options: toOptions(CASE_TYPES) },
      { name: 'court', label: 'Court / tribunal', type: 'select', required: true, options: toOptions(COURTS), span: 2 },
      { name: 'district', label: 'District', type: 'select', required: true, options: toOptions(DISTRICTS) },
      { name: 'lawyerId', label: 'Assigned panel lawyer', type: 'select', required: true, options: lawyerOptions },
      { name: 'filingDate', label: 'Filing date', type: 'date', required: true, validate: (v) => (v > today() ? 'The filing date cannot be in the future' : undefined) },
      { name: 'stage', label: 'Case stage', type: 'select', required: true, options: toOptions(isEdit && existing?.stage === 'Disposed' ? CASE_STAGES : FORM_STAGES), hint: 'Use "Record hearing update" or "Close case" to dispose a case.' },
      { name: 'nextHearingDate', label: 'Next hearing date', type: 'date', hint: 'Creates / moves the scheduled hearing in the Court Diary.' },
      { name: 'claimAmount', label: 'Claim amount', type: 'number', min: 1, prefix: '৳', hint: 'Leave blank to use the loan\'s total claim (principal + interest + charges).' },
      { name: 'legalOfficerId', label: 'Legal officer', type: 'select', options: legalOfficerOptions, placeholder: 'Me (current user)' },
      { name: 'remarks', label: 'Remarks', type: 'textarea' },
    ],
    [existing, loanId, isEdit],
  );
  return (
    <FormModal
      open={open}
      title={isEdit ? `Edit case ${existing!.caseNo}` : 'Create legal case'}
      subtitle={isEdit ? 'The case cannot move backwards in stage; closing a case is a separate action.' : 'Moves the loan to "In Litigation" and starts the court diary.'}
      size="lg"
      isEdit={isEdit}
      fields={fields}
      defaultValues={
        existing
          ? { ...existing }
          : { loanId: loanId ?? '', stage: 'Filed', filingDate: today(), nextHearingDate: addDays(today(), 21), legalOfficerId: getActor().id }
      }
      submitLabel={isEdit ? 'Save case' : 'Create case'}
      onClose={onClose}
      onSubmit={(v) => {
        const input: CaseInput = {
          caseNo: v.caseNo ? String(v.caseNo) : undefined,
          loanId: String(existing?.loanId ?? v.loanId ?? loanId),
          caseType: String(v.caseType),
          court: String(v.court),
          district: String(v.district),
          lawyerId: String(v.lawyerId),
          legalOfficerId: v.legalOfficerId ? String(v.legalOfficerId) : undefined,
          filingDate: String(v.filingDate),
          claimAmount: v.claimAmount ? Number(v.claimAmount) : undefined,
          stage: v.stage as LegalCase['stage'],
          nextHearingDate: v.nextHearingDate ? String(v.nextHearingDate) : undefined,
          remarks: v.remarks ? String(v.remarks) : '',
        };
        const r = act(() => (existing ? updateLegalCase(existing.id, input) : createLegalCase(input, { fromReferral })), isEdit ? 'Case updated' : 'Case created', (c) => `${c.caseNo} · claim ${formatBDT(c.claimAmount)}`);
        if (r) {
          onSaved?.(r);
          onClose();
        }
      }}
    />
  );
}

/** Close / hold / resume / reopen a case, asking for the reason first. */
export function useCaseStatusAction() {
  const act = useAct();
  const confirm = useConfirm();
  return async (c: LegalCase, status: LegalCase['status']) => {
    const verb = status === 'Closed' ? 'Close case' : status === 'On Hold' ? 'Put case on hold' : c.status === 'Closed' ? 'Reopen case' : 'Resume case';
    const reason = await confirm({
      title: verb,
      message: status === 'Closed' ? `${c.caseNo} will be closed, scheduled diary entries cancelled and the loan returned to Active if it has no other open case.` : `${verb}: ${c.caseNo}.`,
      confirmLabel: verb,
      danger: status === 'Closed',
      remarks: { label: status === 'Closed' ? 'Closure reason (e.g. settled, decree satisfied, withdrawn)' : 'Reason', required: true },
    });
    if (reason === null) return;
    act(() => setCaseStatus(c.id, status, reason), `${verb} – done`);
  };
}

/* ------------------------------ hearing update ------------------------------ */
export function HearingModal({ open, caseRec, diaryId, onClose }: { open: boolean; caseRec: LegalCase; diaryId?: string; onClose: () => void }) {
  const act = useAct();
  const diary = useCollection('court_diary');
  const entry = diaryId ? diary.find((e) => e.id === diaryId) : undefined;
  const stageOptions = toOptions(CASE_STAGES.slice(CASE_STAGES.indexOf(caseRec.stage)));
  const fields: FieldDef[] = [
    { name: 'date', label: 'Hearing date', type: 'date', required: true, validate: (v) => (v > today() ? 'Only past or today\'s hearings can be recorded' : undefined) },
    { name: 'result', label: 'Result', type: 'select', required: true, options: toOptions(['Completed', 'Adjourned']) },
    { name: 'outcome', label: 'Order / outcome', type: 'textarea', required: true, placeholder: 'e.g. Written statement filed; time prayed by defendant' },
    { name: 'stageAfter', label: 'Case stage after hearing', type: 'select', required: true, options: stageOptions, hint: 'Choose "Disposed" to close the case.' },
    { name: 'nextDate', label: 'Next hearing date', type: 'date', hidden: (v) => v.stageAfter === 'Disposed', validate: (v, all) => (all.stageAfter !== 'Disposed' && !v ? 'Enter the next hearing date' : v && v <= all.date ? 'The next hearing must be after this hearing' : v && v < today() ? 'The next date cannot be in the past' : undefined) },
    { name: 'remarks', label: 'Additional notes', type: 'textarea' },
  ];
  return (
    <FormModal
      open={open}
      title="Record hearing update"
      subtitle={`${caseRec.caseNo} · ${caseRec.court}${entry ? ` · scheduled ${formatDate(entry.date)}` : ''}`}
      size="lg"
      fields={fields}
      defaultValues={{ date: entry && entry.date <= today() ? entry.date : today(), result: 'Adjourned', stageAfter: caseRec.stage, nextDate: addDays(today(), 28) }}
      submitLabel="Save hearing update"
      onClose={onClose}
      onSubmit={(v) => {
        const r = act(
          () => recordHearing({ caseId: caseRec.id, diaryId, date: String(v.date), result: v.result as 'Completed' | 'Adjourned', outcome: String(v.outcome), stageAfter: v.stageAfter as LegalCase['stage'], nextDate: v.nextDate ? String(v.nextDate) : undefined, remarks: v.remarks ? String(v.remarks) : undefined }),
          'Hearing recorded',
          (c) => (c.status === 'Closed' ? 'Case disposed and closed' : `Next hearing ${formatDate(c.nextHearingDate)}`),
        );
        if (r) onClose();
      }}
    />
  );
}

/* ------------------------------ diary entry ------------------------------ */
export function DiaryEntryModal({ open, caseId, onClose }: { open: boolean; caseId?: string; onClose: () => void }) {
  const act = useAct();
  const cases = useCollection('legal_cases');
  const options = cases.filter(isOpenCase).map((c) => ({ value: c.id, label: `${c.caseNo} – ${c.court}` }));
  const fields: FieldDef[] = [
    { name: 'caseId', label: 'Case', type: 'select', required: true, options, span: 2, disabled: !!caseId },
    { name: 'entryType', label: 'Entry type', type: 'select', required: true, options: toOptions(DIARY_TYPES), hint: 'A "Hearing" entry becomes the case\'s next hearing date.' },
    { name: 'date', label: 'Date', type: 'date', required: true },
    { name: 'time', label: 'Time', type: 'time' },
    { name: 'title', label: 'Title', type: 'text', required: true, span: 2, placeholder: 'e.g. Submit certified copy of decree' },
    { name: 'notes', label: 'Notes', type: 'textarea' },
  ];
  return (
    <FormModal
      open={open}
      title="Add court diary entry"
      subtitle="Future dates are scheduled; past dates are recorded as completed."
      fields={fields}
      defaultValues={{ caseId: caseId ?? '', entryType: 'Hearing', date: addDays(today(), 14), time: '10:30' }}
      submitLabel="Add entry"
      onClose={onClose}
      onSubmit={(v) => {
        const r = act(() => addDiaryEntry({ caseId: String(caseId ?? v.caseId), entryType: v.entryType as never, date: String(v.date), time: v.time ? String(v.time) : undefined, title: String(v.title), notes: v.notes ? String(v.notes) : undefined }), 'Diary entry added');
        if (r) onClose();
      }}
    />
  );
}

/* ------------------------------ assign lawyer ------------------------------ */
export function AssignLawyerModal({ open, caseRec, onClose }: { open: boolean; caseRec: LegalCase; onClose: () => void }) {
  const act = useAct();
  const fields: FieldDef[] = [
    { name: 'lawyerId', label: 'Panel lawyer', type: 'select', required: true, options: () => lawyerOptions().filter((o) => o.value !== caseRec.lawyerId), hint: `Currently: ${caseRec.lawyer || 'not assigned'}` },
    { name: 'reason', label: 'Reason for assignment / change', type: 'textarea', required: true },
  ];
  return (
    <FormModal
      open={open}
      title="Assign panel lawyer"
      subtitle={caseRec.caseNo}
      fields={fields}
      defaultValues={{}}
      submitLabel="Assign lawyer"
      onClose={onClose}
      onSubmit={(v) => {
        const r = act(() => assignLawyer(caseRec.id, String(v.lawyerId), String(v.reason)), 'Lawyer assigned', (c) => `${c.lawyer} now handles ${c.caseNo}`);
        if (r) onClose();
      }}
    />
  );
}

/* ------------------------------ legal cost ------------------------------ */
export function CostModal({ open, caseId, auctionId, onClose }: { open: boolean; caseId?: string; auctionId?: string; onClose: () => void }) {
  const act = useAct();
  const cases = useCollection('legal_cases');
  const auctions = useCollection('auctions');
  const options = cases.map((c) => ({ value: c.id, label: `${c.caseNo} – ${c.status}` }));
  const fields: FieldDef[] = [
    { name: 'caseId', label: 'Case', type: 'select', required: true, options, span: 2, disabled: !!caseId },
    { name: 'costType', label: 'Cost type', type: 'select', required: true, options: toOptions(COST_TYPES) },
    { name: 'amount', label: 'Amount', type: 'number', required: true, min: 1, prefix: '৳' },
    { name: 'date', label: 'Date', type: 'date', required: true },
    { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(COST_STATUSES), hint: 'Paid costs need a voucher number.' },
    { name: 'payee', label: 'Paid to', type: 'text', required: true, placeholder: 'Court / lawyer / vendor' },
    { name: 'voucherNo', label: 'Voucher no.', type: 'text', hidden: (v) => v.status !== 'Paid', validate: (v, all) => (all.status === 'Paid' && !v ? 'Enter the payment voucher number' : undefined) },
    { name: 'auctionId', label: 'Related auction', type: 'select', hidden: (v) => v.costType !== 'Auction-related', options: (v) => auctions.filter((a) => a.caseId === (caseId ?? v.caseId)).map((a) => ({ value: a.id, label: `${a.auctionNo} – ${formatDate(a.auctionDate)}` })), placeholder: 'Not linked to a specific auction' },
    { name: 'description', label: 'Description', type: 'text', required: true, span: 2 },
    { name: 'recoverable', label: 'Recoverable from borrower', type: 'checkbox' },
  ];
  return (
    <FormModal
      open={open}
      title="Add legal cost"
      subtitle="Court fee, professional fee, miscellaneous or auction-related cost."
      size="lg"
      fields={fields}
      defaultValues={{ caseId: caseId ?? '', costType: auctionId ? 'Auction-related' : 'Court Fee', date: today(), status: 'Estimated', auctionId: auctionId ?? '', recoverable: true }}
      submitLabel="Add cost"
      onClose={onClose}
      onSubmit={(v) => {
        const r = act(
          () => addLegalCost({ caseId: String(caseId ?? v.caseId), costType: v.costType as never, amount: Number(v.amount), date: String(v.date), description: String(v.description), payee: String(v.payee), status: v.status as never, voucherNo: v.voucherNo ? String(v.voucherNo) : undefined, auctionId: v.auctionId ? String(v.auctionId) : undefined, recoverable: Boolean(v.recoverable) }),
          'Cost added',
          (c) => `${c.costType} · ${formatBDT(c.amount)} · ${c.status}`,
        );
        if (r) onClose();
      }}
    />
  );
}
