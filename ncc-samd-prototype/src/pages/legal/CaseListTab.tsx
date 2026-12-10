import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarPlus, Coins, Eye, Gavel, MoreHorizontal, Pencil, PauseCircle, PlayCircle, Plus, Trash2, Undo2, UserCog, XCircle } from 'lucide-react';
import type { LegalCase } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAct, useConfirm } from '../../components/rm/ui';
import { useLegalData } from '../../hooks/useModuleData';
import { CASE_STAGES, CASE_STATUSES, CASE_TYPES, COURTS, DISTRICTS, summarizeCases, type CaseSummary } from '../../services/legalEngine';
import { deleteLegalCase } from '../../services/legalOps';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { formatBDT, formatDate, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';
import { useRefs } from '../../hooks/useData';
import { AssignLawyerModal, CaseFormModal, CostModal, DiaryEntryModal, HearingModal, useCaseStatusAction } from './LegalModals';

type Row = CaseSummary & { id: string };
type Dialog = { kind: 'edit' | 'hearing' | 'assign' | 'cost' | 'diary'; c: LegalCase } | { kind: 'new' } | null;

export function CaseListTab() {
  const d = useLegalData();
  const refs = useRefs();
  const nav = useNavigate();
  const act = useAct();
  const confirm = useConfirm();
  const changeStatus = useCaseStatusAction();
  const stepBack = useStepBack();
  const [params] = useSearchParams();
  const [dialog, setDialog] = useState<Dialog>(null);
  const today = todayISO();
  const rows: Row[] = useMemo(() => summarizeCases(d, today).map((s) => ({ ...s, id: s.c.id })), [d, today]);
  const close = () => setDialog(null);
  const lawyerOpts = d.lawyers.map((l) => ({ value: l.name, label: l.name }));

  const columns: Column<Row>[] = [
    { key: 'caseNo', header: 'Case number', width: '7rem', accessor: (r) => r.c.caseNo, render: (r) => <button className="truncate font-semibold text-navy-700 hover:underline" onClick={() => nav(`/legal/cases/${r.c.id}`)}>{r.c.caseNo}</button> },
    { key: 'loan', header: 'Loan account', width: '8.5rem', accessor: (r) => r.loan?.accountNo ?? '', render: (r) => <button className="truncate text-navy-700 hover:underline" onClick={() => nav(`/loan-monitoring/loans/${r.c.loanId}`)}>{r.loan?.accountNo}</button> },
    { key: 'borrower', header: 'Borrower', width: '10rem', accessor: (r) => r.customer?.name ?? '', render: (r) => <span className="line-clamp-2 font-medium text-slate-800">{r.customer?.name ?? ''}</span> },
    { key: 'assignedRm', header: 'RM', width: '7rem', accessor: (r) => refs.rmName(r.loan?.rmId), render: (r) => <span className="line-clamp-2 text-[11px]">{r.loan?.rmId ? refs.rmName(r.loan.rmId) : 'Unassigned'}</span> },
    { key: 'court', header: 'Court', width: '8rem', accessor: (r) => r.c.court, render: (r) => <span className="line-clamp-2 text-xs">{r.c.court}</span> },
    { key: 'district', header: 'District', width: '7rem', accessor: (r) => r.c.district ?? '', render: (r) => <span className="truncate">{r.c.district ?? ''}</span> },
    { key: 'type', header: 'Case type', width: '6.5rem', accessor: (r) => r.c.caseType, render: (r) => <span className="truncate text-xs">{r.c.caseType}</span> },
    { key: 'lawyer', header: 'Assigned lawyer', width: '9rem', accessor: (r) => r.c.lawyer, render: (r) => <span className="line-clamp-2">{r.c.lawyer}</span> },
    { key: 'filing', header: 'Filing date', width: '7rem', align: 'right', accessor: (r) => r.c.filingDate, render: (r) => formatDate(r.c.filingDate) },
    { key: 'hearing', header: 'Next hearing', width: '7.5rem', align: 'right', accessor: (r) => r.c.nextHearingDate ?? '', render: (r) => (r.c.nextHearingDate ? <span className={r.hearingOverdue ? 'font-semibold text-red-600' : ''}>{formatDate(r.c.nextHearingDate)}{r.hearingOverdue ? ' · overdue' : ''}</span> : <span className="text-slate-400">—</span>) },
    { key: 'stage', header: 'Case stage', width: '6.75rem', accessor: (r) => r.c.stage, render: (r) => <StatusBadge status={r.c.stage} /> },
    { key: 'status', header: 'Status', width: '6.75rem', accessor: (r) => r.c.status, render: (r) => <StatusBadge status={r.c.status} /> },
    { key: 'claim', header: 'Claim', width: '7.5rem', align: 'right', accessor: (r) => r.c.claimAmount, render: (r) => formatBDT(r.c.claimAmount) },
    { key: 'remarks', header: 'Remarks', width: '12rem', accessor: (r) => r.c.remarks, render: (r) => <span className="line-clamp-2 text-xs text-slate-600">{r.c.remarks || '—'}</span> },
  ];
  const filters: FilterDef<Row>[] = [
    { key: 'status', label: 'Status', options: toOptions(CASE_STATUSES), accessor: (r) => r.c.status },
    { key: 'stage', label: 'Stage', options: toOptions(CASE_STAGES), accessor: (r) => r.c.stage },
    { key: 'type', label: 'Type', options: toOptions(CASE_TYPES), accessor: (r) => r.c.caseType },
    { key: 'court', label: 'Court', options: toOptions(COURTS), accessor: (r) => r.c.court },
    { key: 'district', label: 'District', options: toOptions(DISTRICTS), accessor: (r) => r.c.district },
    { key: 'lawyer', label: 'Lawyer', options: lawyerOpts, accessor: (r) => r.c.lawyer },
    { key: 'hearing', label: 'Hearing', options: toOptions(['Overdue outcome', 'Next 7 days', 'None scheduled']), accessor: (r) => (r.hearingOverdue ? 'Overdue outcome' : r.c.nextHearingDate && (r.daysToHearing ?? 99) <= 7 && (r.daysToHearing ?? -1) >= 0 ? 'Next 7 days' : !r.c.nextHearingDate ? 'None scheduled' : undefined) },
    assignedRmFilter(refs.rms.values(), (r) => r.loan?.rmId),
  ];
  const initial: Record<string, string> = {};
  ['status', 'stage', 'hearing', 'lawyer'].forEach((k) => params.get(k) && (initial[k] = params.get(k)!));

  const remove = async (c: LegalCase) => {
    const ok = await confirm({ title: 'Delete case', message: `Delete ${c.caseNo}? Only cases with no recorded hearings, paid costs, auctions or Section 33 files can be deleted.`, danger: true, confirmLabel: 'Delete' });
    if (ok === null) return;
    act(() => deleteLegalCase(c.id), 'Case deleted');
  };
  const actions = (r: Row) => {
    const c = r.c;
    const openCase = c.status !== 'Closed';
    return (
      <PopoverMenu
        width={230}
        items={[
          { label: 'View case details', icon: <Eye size={15} />, onClick: () => nav(`/legal/cases/${c.id}`) },
          { label: 'Record hearing update', icon: <Gavel size={15} />, onClick: () => setDialog({ kind: 'hearing', c }), hidden: !openCase },
          { label: 'Add court diary entry', icon: <CalendarPlus size={15} />, onClick: () => setDialog({ kind: 'diary', c }), hidden: !openCase },
          { label: 'Add legal cost', icon: <Coins size={15} />, onClick: () => setDialog({ kind: 'cost', c }) },
          { label: 'Assign / change lawyer', icon: <UserCog size={15} />, onClick: () => setDialog({ kind: 'assign', c }), hidden: !openCase },
          { label: 'Edit case', icon: <Pencil size={15} />, onClick: () => setDialog({ kind: 'edit', c }), hidden: !openCase, divider: true },
          { label: 'Put on hold', icon: <PauseCircle size={15} />, onClick: () => void changeStatus(c, 'On Hold'), hidden: c.status !== 'Open' },
          { label: 'Resume case', icon: <PlayCircle size={15} />, onClick: () => void changeStatus(c, 'Open'), hidden: c.status !== 'On Hold' },
          { label: 'Close case', icon: <XCircle size={15} />, onClick: () => void changeStatus(c, 'Closed'), hidden: !openCase },
          { label: 'Reopen case', icon: <PlayCircle size={15} />, onClick: () => void changeStatus(c, 'Open'), hidden: openCase },
          { label: 'Step back one stage', icon: <Undo2 size={15} />, hidden: !describeStepBack('legalCaseStage', c.id), onClick: () => void stepBack('legalCaseStage', c.id, c.caseNo) },
          { label: 'Step back status', icon: <Undo2 size={15} />, hidden: !describeStepBack('legalCaseStatus', c.id), onClick: () => void stepBack('legalCaseStatus', c.id, c.caseNo) },
          { label: 'Delete case', icon: <Trash2 size={15} />, onClick: () => void remove(c), danger: true },
        ]}
        trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label={`Actions for ${c.caseNo}`} onClick={toggle}><MoreHorizontal size={16} /></button>}
      />
    );
  };

  return (
    <>
      <DataTable<Row>
        data={rows}
        columns={columns}
        filters={filters}
        initialFilters={initial}
        actions={actions}
        dateFilter={{ label: 'Filed', accessor: (r) => r.c.filingDate }}
        exportName="legal_cases"
        exportModule="Legal Management"
        searchPlaceholder="Search case no., borrower, court, lawyer…"
        defaultSort={{ key: 'filing', dir: 'desc' }}
        rowClassName={(r) => (r.hearingOverdue ? 'bg-red-50/40' : r.c.status === 'Closed' ? 'opacity-70' : undefined)}
        toolbar={<button className="btn btn-primary btn-sm" onClick={() => setDialog({ kind: 'new' })}><Plus size={14} /> New case</button>}
      />
      <CaseFormModal open={dialog?.kind === 'new'} onClose={close} onSaved={(c) => nav(`/legal/cases/${c.id}`)} />
      {dialog && dialog.kind !== 'new' && (
        <>
          <CaseFormModal open={dialog.kind === 'edit'} existing={dialog.c} onClose={close} />
          <HearingModal open={dialog.kind === 'hearing'} caseRec={dialog.c} onClose={close} />
          <AssignLawyerModal open={dialog.kind === 'assign'} caseRec={dialog.c} onClose={close} />
          <CostModal open={dialog.kind === 'cost'} caseId={dialog.c.id} onClose={close} />
          <DiaryEntryModal open={dialog.kind === 'diary'} caseId={dialog.c.id} onClose={close} />
        </>
      )}
    </>
  );
}
