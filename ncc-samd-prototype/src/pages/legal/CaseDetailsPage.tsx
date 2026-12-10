import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarPlus, CheckCircle2, Coins, FileText, Gavel, Hammer, History, LayoutList, MoreHorizontal, Pencil, PauseCircle, PlayCircle, Printer, Stamp, Undo2, UserCog, Wrench, XCircle } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatusBadge } from '../../components/common/StatusBadge';
import { StatCard } from '../../components/common/StatCard';
import { TabbedPanels } from '../../components/common/Tabs';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { Banner, KV, KpiGrid, MiniTable, Section, useAct, useConfirm } from '../../components/rm/ui';
import { DocumentTable, DmsBanner } from '../../components/docs/DocComponents';
import { useCollection } from '../../hooks/useData';
import { useLegalData } from '../../hooks/useModuleData';
import { summarizeCases } from '../../services/legalEngine';
import { cancelDiaryEntry, completeDiaryEntry } from '../../services/legalOps';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { formatBDT, formatBDTCompact, formatDate, todayISO } from '../../utils/format';
import { AssignLawyerModal, CaseFormModal, CostModal, DiaryEntryModal, HearingModal, useCaseStatusAction } from './LegalModals';
import { AuctionManager } from './AuctionsTab';
import { CostManager, WorkOrderManager } from './CostingTab';
import { Section33Manager } from './Section33Tab';
import type { CourtDiaryEntry } from '../../types';

type Dlg = 'hearing' | 'diary' | 'assign' | 'edit' | 'cost' | null;

export function CaseDetailsPage() {
  const { caseId = '' } = useParams();
  const nav = useNavigate();
  const d = useLegalData();
  const docs = useCollection('documents');
  const act = useAct();
  const confirm = useConfirm();
  const changeStatus = useCaseStatusAction();
  const stepBack = useStepBack();
  const [dlg, setDlg] = useState<Dlg>(null);
  const [hearingEntry, setHearingEntry] = useState<string | undefined>();
  const today = todayISO();
  const sum = useMemo(() => summarizeCases(d, today).find((s) => s.c.id === caseId), [d, today, caseId]);

  if (!sum) {
    return (
      <div className="card mx-auto mt-10 max-w-lg p-10 text-center">
        <div className="text-lg font-semibold text-navy-800">Case not found</div>
        <p className="mt-1 text-sm text-slate-500">This case may have been deleted.</p>
        <Link to="/legal?tab=cases" className="btn btn-primary mt-4">Back to case list</Link>
      </div>
    );
  }
  const { c, loan, customer } = sum;
  const openCase = c.status !== 'Closed';
  const diary = d.diary.filter((e) => e.caseId === c.id).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const caseDocs = docs.filter((x) => x.caseId === c.id);
  const notices = d.notices.filter((n) => n.loanId === c.loanId);
  const lawyer = d.lawyers.find((l) => l.id === c.lawyerId);
  const pendingHearing = diary.find((e) => e.status === 'Scheduled' && e.entryType === 'Hearing' && e.date <= today);

  const completeEntry = async (e: CourtDiaryEntry) => {
    const outcome = await confirm({ title: 'Complete diary entry', message: e.title, confirmLabel: 'Mark completed', remarks: { label: 'Outcome', required: true } });
    if (outcome === null) return;
    act(() => completeDiaryEntry(e.id, outcome), 'Entry completed');
  };
  const cancelEntry = async (e: CourtDiaryEntry) => {
    const reason = await confirm({ title: 'Cancel diary entry', message: e.title, danger: true, confirmLabel: 'Cancel entry', remarks: { label: 'Reason', required: true } });
    if (reason === null) return;
    act(() => cancelDiaryEntry(e.id, reason), 'Entry cancelled');
  };

  const overview = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Section title="Case information" className="lg:col-span-2">
          <div className="grid gap-x-8 sm:grid-cols-2">
            <div>
              <KV label="Case number">{c.caseNo}</KV>
              <KV label="Case type">{c.caseType}</KV>
              <KV label="Court / tribunal">{c.court}</KV>
              <KV label="District">{c.district ?? '—'}</KV>
              <KV label="Filing date">{formatDate(c.filingDate)}</KV>
              <KV label="Case age">{sum.ageDays} days</KV>
            </div>
            <div>
              <KV label="Case stage"><StatusBadge status={c.stage} /></KV>
              <KV label="Status"><StatusBadge status={c.status} /></KV>
              <KV label="Next hearing date">{c.nextHearingDate ? <span className={sum.hearingOverdue ? 'text-red-600' : ''}>{formatDate(c.nextHearingDate)}{sum.hearingOverdue ? ' (outcome overdue)' : ''}</span> : '—'}</KV>
              <KV label="Last hearing">{c.lastHearingDate ? formatDate(c.lastHearingDate) : '—'}</KV>
              <KV label="Assigned lawyer">{c.lawyer || '—'}</KV>
              <KV label="Claim amount">{formatBDT(c.claimAmount)}</KV>
              {c.closedOn && <KV label="Closed on">{formatDate(c.closedOn)}</KV>}
            </div>
          </div>
          <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">Remarks</div>
            <p className="whitespace-pre-line leading-relaxed">{c.remarks || '—'}</p>
            {c.closureReason && <p className="mt-1.5 font-medium">Closure reason: {c.closureReason}</p>}
          </div>
        </Section>
        <div className="space-y-4">
          <Section title="Loan & borrower">
            <KV label="Loan account"><Link className="text-navy-700 hover:underline" to={`/loan-monitoring/loans/${c.loanId}`}>{loan?.accountNo}</Link></KV>
            <KV label="Borrower">{customer ? <Link className="text-navy-700 hover:underline" to={`/documentation/borrowers/${customer.id}`}>{customer.name}</Link> : '—'}</KV>
            <KV label="Classification"><StatusBadge status={loan?.classification} /></KV>
            <KV label="DPD">{loan?.dpd}</KV>
            <KV label="Outstanding">{formatBDT(loan?.outstanding)}</KV>
            <KV label="Total claim (loan)">{formatBDT(loan?.totalClaim)}</KV>
            <KV label="Recovered since filing">{formatBDT(sum.recoveredSinceFiling)}</KV>
          </Section>
          <Section title="Panel lawyer">
            <KV label="Name">{lawyer?.name ?? c.lawyer}</KV>
            <KV label="Chamber">{lawyer?.chamber ?? '—'}</KV>
            <KV label="Phone">{lawyer?.phone ?? '—'}</KV>
          </Section>
        </div>
      </div>
      <Section title="Legal notices on this loan">
        <MiniTable rows={notices} empty="No notice issued." cols={[{ header: 'Notice', cell: (n) => n.noticeType }, { header: 'Issued', cell: (n) => formatDate(n.issuedDate) }, { header: 'Due', cell: (n) => formatDate(n.dueDate) }, { header: 'Lawyer', cell: (n) => n.lawyer }, { header: 'Status', cell: (n) => <StatusBadge status={n.deliveryStatus} /> }]} />
      </Section>
    </div>
  );

  const hearings = (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {openCase && <button className="btn btn-primary btn-sm" onClick={() => { setHearingEntry(pendingHearing?.id); setDlg('hearing'); }}><Gavel size={14} /> Record hearing update</button>}
        {openCase && <button className="btn btn-secondary btn-sm" onClick={() => setDlg('diary')}><CalendarPlus size={14} /> Add diary entry</button>}
      </div>
      <div className="card overflow-hidden">
        <table className="w-full">
          <thead><tr><th className="th">Date</th><th className="th">Entry</th><th className="th">Status</th><th className="th">Outcome / notes</th><th className="th">Entered by</th><th className="th" /></tr></thead>
          <tbody>
            {diary.map((e) => (
              <tr key={e.id} className="hover:bg-navy-50/40">
                <td className="td whitespace-nowrap">{formatDate(e.date)}{e.time ? <div className="text-[11px] text-slate-500">{e.time}</div> : null}</td>
                <td className="td"><div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{e.entryType}</div><div className="font-medium">{e.title}</div></td>
                <td className="td"><StatusBadge status={e.status} /></td>
                <td className="td max-w-[320px] text-xs text-slate-600">{e.outcome ?? e.notes ?? '—'}{e.nextDate ? ` · next ${formatDate(e.nextDate)}` : ''}</td>
                <td className="td text-xs text-slate-500">{e.enteredByName}</td>
                <td className="td w-px">
                  {((e.status === 'Scheduled' && openCase) || describeStepBack('diary', e.id)) && (
                    <PopoverMenu
                      items={[
                        { label: 'Record hearing update', icon: <Gavel size={15} />, hidden: e.status !== 'Scheduled' || !openCase || e.entryType !== 'Hearing' || e.date > today, onClick: () => { setHearingEntry(e.id); setDlg('hearing'); } },
                        { label: 'Mark completed', icon: <CheckCircle2 size={15} />, hidden: e.status !== 'Scheduled' || !openCase || e.entryType === 'Hearing' || e.date > today, onClick: () => void completeEntry(e) },
                        { label: 'Cancel entry', icon: <XCircle size={15} />, danger: true, hidden: e.status !== 'Scheduled' || !openCase, onClick: () => void cancelEntry(e) },
                        { label: 'Step back one stage', icon: <Undo2 size={15} />, hidden: !describeStepBack('diary', e.id), onClick: () => void stepBack('diary', e.id, e.title) },
                      ]}
                      trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label="Entry actions" onClick={toggle}><MoreHorizontal size={16} /></button>}
                    />
                  )}
                </td>
              </tr>
            ))}
            {diary.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-xs text-slate-400">No diary entries yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );

  const tabs = [
    { key: 'overview', label: 'Overview', icon: LayoutList },
    { key: 'hearings', label: 'Hearings & diary', icon: Gavel, count: diary.length },
    { key: 'costs', label: 'Costs', icon: Coins, count: d.costs.filter((x) => x.caseId === c.id).length },
    { key: 'auctions', label: 'Auctions', icon: Hammer, count: d.auctions.filter((x) => x.caseId === c.id).length },
    { key: 'workorders', label: 'Work orders', icon: Wrench, count: d.workOrders.filter((x) => x.caseId === c.id || x.loanId === c.loanId).length },
    { key: 's33', label: 'Section 33(5) / 33(7)', icon: Stamp, count: d.section33.filter((x) => x.caseId === c.id).length },
    { key: 'documents', label: 'Documents', icon: FileText, count: caseDocs.length },
    { key: 'history', label: 'Audit history', icon: History },
  ];

  return (
    <div>
      <PageHeader
        title={c.caseNo}
        icon={Gavel}
        titleExtra={<StatusBadge status={c.status} />}
        description={
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-slate-700">{c.caseType}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span>{c.court}</span>
            {customer?.name && (
              <>
                <span className="text-slate-300" aria-hidden>·</span>
                <span>{customer.name}</span>
              </>
            )}
            {loan?.accountNo && (
              <>
                <span className="text-slate-300" aria-hidden>·</span>
                <span>{loan.accountNo}</span>
              </>
            )}
          </div>
        }
        actions={
          <div className="no-print flex flex-wrap gap-2">
            <button className="btn btn-ghost btn-sm" onClick={() => nav('/legal?tab=cases')}><ArrowLeft size={14} /> Case list</button>
            <button className="btn btn-secondary btn-sm" onClick={() => window.print()}><Printer size={14} /> Print</button>
            {openCase && <button className="btn btn-primary btn-sm" onClick={() => { setHearingEntry(pendingHearing?.id); setDlg('hearing'); }}><Gavel size={14} /> Record hearing update</button>}
            {describeStepBack('legalCaseStage', c.id) && (
              <button className="btn btn-secondary btn-sm" onClick={() => void stepBack('legalCaseStage', c.id, c.caseNo)}><Undo2 size={14} /> Step back one stage</button>
            )}
            <PopoverMenu
              width={230}
              items={[
                { label: 'Assign / change lawyer', icon: <UserCog size={15} />, hidden: !openCase, onClick: () => setDlg('assign') },
                { label: 'Add legal cost', icon: <Coins size={15} />, onClick: () => setDlg('cost') },
                { label: 'Edit case', icon: <Pencil size={15} />, hidden: !openCase, onClick: () => setDlg('edit') },
                { label: 'Put on hold', icon: <PauseCircle size={15} />, hidden: c.status !== 'Open', divider: true, onClick: () => void changeStatus(c, 'On Hold') },
                { label: 'Resume case', icon: <PlayCircle size={15} />, hidden: c.status !== 'On Hold', divider: true, onClick: () => void changeStatus(c, 'Open') },
                { label: 'Close case', icon: <XCircle size={15} />, hidden: !openCase, onClick: () => void changeStatus(c, 'Closed') },
                { label: 'Reopen case', icon: <PlayCircle size={15} />, hidden: openCase, divider: true, onClick: () => void changeStatus(c, 'Open') },
                { label: 'Step back one stage', icon: <Undo2 size={15} />, hidden: !describeStepBack('legalCaseStage', c.id), onClick: () => void stepBack('legalCaseStage', c.id, c.caseNo) },
                { label: 'Step back status', icon: <Undo2 size={15} />, hidden: !describeStepBack('legalCaseStatus', c.id), onClick: () => void stepBack('legalCaseStatus', c.id, c.caseNo) },
              ]}
              trigger={({ toggle, ref }) => <button ref={ref} className="btn btn-secondary btn-sm" onClick={toggle}><MoreHorizontal size={14} /> More actions</button>}
            />
          </div>
        }
      />
      {sum.hearingOverdue && <Banner tone="warning" className="mb-4" title="Hearing outcome overdue">The hearing on {formatDate(c.nextHearingDate)} has passed. Record the order and the next date.</Banner>}
      {c.status === 'On Hold' && <Banner tone="info" className="mb-4">This case is on hold. Resume it from <b>More actions</b> to continue.</Banner>}
      <KpiGrid cols={5}>
        <StatCard label="Stage" value={c.stage} hint={`Age ${sum.ageDays} days`} icon={Gavel} accent="violet" />
        <StatCard label="Claim amount" value={formatBDTCompact(c.claimAmount)} icon={Coins} accent="navy" />
        <StatCard label="Next hearing" value={c.nextHearingDate ? formatDate(c.nextHearingDate) : '—'} hint={sum.daysToHearing !== undefined ? (sum.daysToHearing >= 0 ? `In ${sum.daysToHearing} days` : `${-sum.daysToHearing} days ago`) : 'Not scheduled'} icon={CalendarPlus} accent={sum.hearingOverdue ? 'red' : 'sky'} />
        <StatCard label="Legal cost" value={formatBDTCompact(sum.totalCost)} hint={`${formatBDTCompact(sum.paidCost)} paid · ${formatBDTCompact(sum.pendingCost)} pending`} icon={Coins} accent="amber" />
        <StatCard label="Recovered since filing" value={formatBDTCompact(sum.recoveredSinceFiling)} icon={CheckCircle2} accent="emerald" />
      </KpiGrid>

      <TabbedPanels
        tabs={tabs}
        panels={{
          overview,
          hearings,
          costs: <CostManager caseId={c.id} />,
          auctions: <AuctionManager caseId={c.id} />,
          workorders: <WorkOrderManager caseId={c.id} loanId={c.loanId} />,
          s33: (
            <div className="space-y-6">
              <Section title="Certificate 33(5)"><Section33Manager kind="33(5)" caseId={c.id} /></Section>
              <Section title="Ownership 33(7)"><Section33Manager kind="33(7)" caseId={c.id} /></Section>
            </div>
          ),
          documents: (
            <div className="space-y-3">
              <DmsBanner />
              <DocumentTable docs={caseDocs} hideBorrower defaults={{ customerId: customer?.id, loanId: c.loanId, caseId: c.id, category: 'Legal Documents', docType: 'Court Order' }} exportName={`case_${c.id}_documents`} />
            </div>
          ),
          history: (
            <div className="card p-4">
              <AuditHistoryTimeline collection="legal_cases" recordId={c.id} />
            </div>
          ),
        }}
      />

      {dlg === 'hearing' && <HearingModal open caseRec={c} diaryId={hearingEntry} onClose={() => setDlg(null)} />}
      {dlg === 'diary' && <DiaryEntryModal open caseId={c.id} onClose={() => setDlg(null)} />}
      {dlg === 'assign' && <AssignLawyerModal open caseRec={c} onClose={() => setDlg(null)} />}
      {dlg === 'edit' && <CaseFormModal open existing={c} onClose={() => setDlg(null)} />}
      {dlg === 'cost' && <CostModal open caseId={c.id} onClose={() => setDlg(null)} />}
    </div>
  );
}
