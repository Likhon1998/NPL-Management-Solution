import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ban, CalendarClock, FilePlus2, Gavel, Mail, MoreHorizontal, Undo2 } from 'lucide-react';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import type { FieldDef } from '../../components/forms/types';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatusBadge } from '../../components/common/StatusBadge';
import { StatCard } from '../../components/common/StatCard';
import { Banner, KpiGrid, SubTabs, useAct } from '../../components/rm/ui';
import { useLegalData, useLegalParams } from '../../hooks/useModuleData';
import { identifyLegalCandidates, type LegalCandidate } from '../../services/legalEngine';
import { issueLegalNotice, recordReferralDecision } from '../../services/legalOps';
import { addDays, formatBDT, formatBDTCompact, formatDate, formatPercent, todayISO } from '../../utils/format';
import { lawyerOptions, toOptions } from '../../utils/options';
import { CaseFormModal } from './LegalModals';
import { NOTICE_TYPES } from './NoticesTab';
import { CLASSIFICATIONS } from '../../utils/classification';
import { assignedRmFilter } from '../../utils/rmFilter';
import { useRefs } from '../../hooks/useData';

type Row = LegalCandidate & { id: string };
type View = 'review' | 'deferred' | 'none';
type Dialog = { kind: 'notice' | 'defer' | 'none' | 'reopen' | 'case'; row: Row } | null;

/** Legal Account Identification: accounts that meet the legal-action rules and have no open case. */
export function IdentificationTab() {
  const d = useLegalData();
  const refs = useRefs();
  const params = useLegalParams();
  const act = useAct();
  const nav = useNavigate();
  const today = todayISO();
  const [view, setView] = useState<View>('review');
  const [dialog, setDialog] = useState<Dialog>(null);
  const id = useMemo(() => identifyLegalCandidates(d, today, params), [d, today, params]);
  const toRow = (c: LegalCandidate): Row => ({ ...c, id: c.loan.id });
  const rows = (view === 'review' ? id.candidates : view === 'deferred' ? id.deferred : id.notRequired).map(toRow);
  const close = () => setDialog(null);

  const columns: Column<Row>[] = [
    { key: 'loan', header: 'Loan / borrower', accessor: (r) => `${r.loan.accountNo} ${r.customer?.name ?? ''}`, render: (r) => <div><div className="font-medium text-navy-800">{r.loan.accountNo}</div><div className="text-[11px] text-slate-500">{r.customer?.name}</div></div> },
    { key: 'assignedRm', header: 'RM', accessor: (r) => refs.rmName(r.loan.rmId), render: (r) => <span className="text-[11px]">{r.loan.rmId ? refs.rmName(r.loan.rmId) : 'Unassigned'}</span> },
    { key: 'dpd', header: 'DPD', align: 'right', accessor: (r) => r.loan.dpd },
    { key: 'class', header: 'Class', accessor: (r) => r.loan.classification, render: (r) => <StatusBadge status={r.loan.classification} /> },
    { key: 'out', header: 'Outstanding', align: 'right', accessor: (r) => r.loan.outstanding, render: (r) => formatBDT(r.loan.outstanding) },
    { key: 'ptp', header: 'Broken PTPs', align: 'right', accessor: (r) => r.brokenPtps },
    { key: 'cov', header: 'Security cover', align: 'right', accessor: (r) => Math.round(r.coverage * 100), render: (r) => (r.securityValue ? `${formatPercent(r.coverage * 100, 0)} of claim` : 'No security') },
    { key: 'notice', header: 'Notice', accessor: (r) => r.noticeStatus, render: (r) => <span className="text-xs">{r.noticeStatus}</span> },
    { key: 'reasons', header: 'Why flagged', accessor: (r) => r.reasons.join('; '), render: (r) => <div className="flex max-w-[240px] flex-wrap gap-1">{r.reasons.map((x) => <span key={x} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{x}</span>)}</div> },
    { key: 'score', header: 'Priority', align: 'right', accessor: (r) => r.score, render: (r) => <b className={r.score >= 70 ? 'text-red-600' : r.score >= 50 ? 'text-amber-600' : 'text-slate-600'}>{r.score}</b> },
    { key: 'rec', header: 'Recommended next step', accessor: (r) => r.recommendation, render: (r) => <span className="text-xs font-medium text-navy-700">{r.recommendation}</span> },
    ...(view !== 'review'
      ? [{ key: 'decision', header: 'Decision', accessor: (r: Row) => r.referral?.reason ?? '', render: (r: Row) => <div className="max-w-[220px] text-xs"><StatusBadge status={r.referral?.decision} /><div className="mt-0.5 text-slate-500">{r.referral?.reason}{r.referral?.deferUntil ? ` · review ${formatDate(r.referral.deferUntil)}` : ''}</div></div> } as Column<Row>]
      : []),
  ];
  const filters: FilterDef<Row>[] = [
    { key: 'class', label: 'Class', options: toOptions(CLASSIFICATIONS), accessor: (r) => r.loan.classification },
    { key: 'sec', label: 'Security', options: toOptions(['Secured', 'Unsecured']), accessor: (r) => (r.securityValue > 0 ? 'Secured' : 'Unsecured') },
    { key: 'notice', label: 'Notice', options: toOptions(['No notice sent', 'Sent']), accessor: (r) => (r.latestNotice ? 'Sent' : 'No notice sent') },
    assignedRmFilter(refs.rms.values(), (r) => r.loan.rmId),
  ];

  const open = (kind: NonNullable<Dialog>['kind'], row: Row) => setDialog({ kind, row });
  const actions = (r: Row) => (
    <PopoverMenu
      width={230}
      items={[
        { label: 'Create legal case', icon: <Gavel size={15} />, onClick: () => open('case', r), hidden: view !== 'review' },
        { label: 'Issue legal notice', icon: <Mail size={15} />, onClick: () => open('notice', r), hidden: view !== 'review' },
        { label: 'Defer decision', icon: <CalendarClock size={15} />, onClick: () => open('defer', r), hidden: view !== 'review' },
        { label: 'Mark legal action not required', icon: <Ban size={15} />, onClick: () => open('none', r), hidden: view !== 'review', danger: true },
        { label: 'Bring back for review', icon: <Undo2 size={15} />, onClick: () => open('reopen', r), hidden: view === 'review' },
        { label: 'Open loan account', icon: <FilePlus2 size={15} />, onClick: () => nav(`/loan-monitoring/loans/${r.loan.id}`), divider: true },
      ]}
      trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label={`Actions for ${r.loan.accountNo}`} onClick={toggle}><MoreHorizontal size={16} /></button>}
    />
  );

  const row = dialog?.row;
  const noticeFields: FieldDef[] = [
    { name: 'noticeType', label: 'Notice type', type: 'select', required: true, options: toOptions(NOTICE_TYPES) },
    { name: 'lawyerId', label: 'Issuing panel lawyer', type: 'select', required: true, options: lawyerOptions },
    { name: 'remarks', label: 'Remarks', type: 'textarea' },
  ];
  const deferFields: FieldDef[] = [
    { name: 'reason', label: 'Reason for deferring', type: 'textarea', required: true },
    { name: 'deferUntil', label: 'Review again on', type: 'date', required: true, validate: (v) => (v <= today ? 'Choose a future date' : undefined) },
  ];
  const reasonField = (label: string): FieldDef[] => [{ name: 'reason', label, type: 'textarea', required: true }];

  return (
    <div className="space-y-4">
      <KpiGrid cols={4}>
        <StatCard label="Accounts to review" value={id.candidates.length} hint={`Exposure ${formatBDTCompact(id.candidates.reduce((s, c) => s + c.loan.outstanding, 0))}`} icon={Gavel} accent="red" />
        <StatCard label="Deferred" value={id.deferred.length} hint="Will reappear on the review date" icon={CalendarClock} accent="amber" />
        <StatCard label="Legal action not required" value={id.notRequired.length} icon={Ban} accent="navy" />
        <StatCard label="Without legal notice" value={id.candidates.filter((c) => !c.latestNotice).length} hint="Issue a notice before filing" icon={Mail} accent="sky" />
      </KpiGrid>
      <Banner tone="info" title="How accounts are identified (prototype rule)">
        A live loan with <b>no open case</b>, outstanding of at least <b>{formatBDT(params.minOutstanding)}</b> and either <b>DPD ≥ {params.minDpd}</b>, or <b>DPD above 90 with {params.brokenPtps}+ broken promises to pay</b>. Thresholds are Global Parameters (LEG_ACTION_*). The priority score combines DPD, broken promises, exposure, security cover and notice status.
      </Banner>
      <SubTabs<View> tabs={[{ key: 'review', label: 'To review', count: id.candidates.length }, { key: 'deferred', label: 'Deferred', count: id.deferred.length }, { key: 'none', label: 'Not required', count: id.notRequired.length }]} active={view} onChange={setView} />
      <DataTable<Row>
        key={view}
        data={rows}
        columns={columns}
        filters={filters}
        actions={actions}
        exportName={`legal_identification_${view}`}
        exportModule="Legal Management"
        searchPlaceholder="Search account, borrower, reason…"
        defaultSort={{ key: 'score', dir: 'desc' }}
        emptyTitle={view === 'review' ? 'No accounts need legal action right now' : 'Nothing here'}
        emptyMessage={view === 'review' ? 'Every account that meets the rule already has an open case or a recorded decision.' : undefined}
      />

      <CaseFormModal open={dialog?.kind === 'case'} loanId={row?.loan.id} fromReferral onClose={close} onSaved={(c) => nav(`/legal/cases/${c.id}`)} />
      <FormModal
        open={dialog?.kind === 'notice'}
        title="Issue legal notice"
        subtitle={row ? `${row.loan.accountNo} · ${row.customer?.name} · compliance period 15 days` : undefined}
        fields={noticeFields}
        defaultValues={{ noticeType: 'Legal Notice (Pre-suit)' }}
        submitLabel="Issue notice"
        onClose={close}
        onSubmit={(v) => { if (row && act(() => issueLegalNotice(row.loan.id, String(v.noticeType), String(v.lawyerId), v.remarks ? String(v.remarks) : ''), 'Notice issued (simulated dispatch)')) close(); }}
      />
      <FormModal
        open={dialog?.kind === 'defer'}
        title="Defer legal decision"
        subtitle={row ? `${row.loan.accountNo} · ${row.customer?.name}` : undefined}
        fields={deferFields}
        defaultValues={{ deferUntil: addDays(today, 30) }}
        submitLabel="Defer"
        onClose={close}
        onSubmit={(v) => { if (row && act(() => recordReferralDecision({ loanId: row.loan.id, decision: 'Defer', reason: String(v.reason), deferUntil: String(v.deferUntil) }), 'Decision deferred', `Account returns to review on ${formatDate(String(v.deferUntil))}`)) close(); }}
      />
      <FormModal
        open={dialog?.kind === 'none'}
        title="Legal action not required"
        subtitle={row ? `${row.loan.accountNo} · ${row.customer?.name}` : undefined}
        fields={reasonField('Reason (kept in the audit trail)')}
        defaultValues={{}}
        submitLabel="Record decision"
        onClose={close}
        onSubmit={(v) => { if (row && act(() => recordReferralDecision({ loanId: row.loan.id, decision: 'Not required', reason: String(v.reason) }), 'Decision recorded')) close(); }}
      />
      <FormModal
        open={dialog?.kind === 'reopen'}
        title="Bring back for review"
        subtitle={row ? `${row.loan.accountNo} · ${row.customer?.name}` : undefined}
        fields={reasonField('Reason')}
        defaultValues={{}}
        submitLabel="Return to review list"
        onClose={close}
        onSubmit={(v) => { if (row && act(() => recordReferralDecision({ loanId: row.loan.id, decision: 'Refer for legal action', reason: String(v.reason) }), 'Account returned to the review list')) close(); }}
      />
    </div>
  );
}
