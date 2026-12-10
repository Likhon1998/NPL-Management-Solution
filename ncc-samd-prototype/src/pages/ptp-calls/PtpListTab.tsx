import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Banknote, CalendarClock, CheckCircle2, Eye, MoreVertical, Pencil, Plus, RotateCcw, Trash2, Undo2, Upload, XCircle } from 'lucide-react';
import type { Ptp } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { AttachmentGallery, AttachmentPicker, Banner, LoanCell, MiniTable, useAct, useConfirm, useRmData } from '../../components/rm/ui';
import { useRefs } from '../../hooks/useData';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { useToast } from '../../hooks/useToast';
import { deletePtp, uploadPtpVisitReport } from '../../services/rmOps';
import { PAYMENT_MODES, PTP_CONFIDENCE, SENTIMENTS, isOpenPtp } from '../../services/rmEngine';
import { addDays, formatBDT, formatDate, formatDateTime, todayISO } from '../../utils/format';
import type { AttachmentDraft } from '../../utils/files';
import { toOptions } from '../../utils/options';
import { cn } from '../../utils/cn';
import { PtpEditModal, PtpPaymentModal, PtpRescheduleModal, PtpStatusModal } from './PtpModals';

const STATUSES = ['Pending', 'Rescheduled', 'Kept', 'Partially Kept', 'Broken'];

export function PtpListTab() {
  const data = useRmData();
  const refs = useRefs();
  const act = useAct();
  const confirm = useConfirm();
  const stepBack = useStepBack();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const today = todayISO();
  const [statusModal, setStatusModal] = useState<{ ptp: Ptp; status: 'Kept' | 'Broken' | 'Pending' } | null>(null);
  const [payModal, setPayModal] = useState<Ptp | null>(null);
  const [reschedModal, setReschedModal] = useState<Ptp | null>(null);
  const [editModal, setEditModal] = useState<Ptp | null>(null);
  const [detail, setDetail] = useState<string | null>(null);

  const columns: Column<Ptp>[] = [
    { key: 'id', header: 'PTP', width: '5.5rem', accessor: (p) => p.id, render: (p) => <span className="text-[10px] text-slate-500">{p.id.replace(/^PTP-0*/, 'PTP-')}</span> },
    { key: 'loan', header: 'Loan / borrower', width: '11rem', accessor: (p) => refs.loanLabel(p.loanId), render: (p) => <LoanCell loanId={p.loanId} /> },
    { key: 'rm', header: 'RM', width: '8.5rem', accessor: (p) => refs.rmName(p.rmId), render: (p) => <span className="line-clamp-2">{refs.rmName(p.rmId)}</span> },
    { key: 'amount', header: 'Promised', width: '7rem', align: 'right', accessor: (p) => p.promisedAmount, render: (p) => formatBDT(p.promisedAmount) },
    { key: 'paid', header: 'Received', width: '7rem', align: 'right', accessor: (p) => p.paidAmount, render: (p) => (p.paidAmount ? <span className="font-medium text-emerald-700">{formatBDT(p.paidAmount)}</span> : <span className="text-slate-400">—</span>) },
    { key: 'date', header: 'Due', width: '7rem', align: 'right', accessor: (p) => p.promisedDate, render: (p) => <span className={cn('text-[11px]', isOpenPtp(p) && p.promisedDate < today && 'font-semibold text-red-600')}>{formatDate(p.promisedDate)}{isOpenPtp(p) && p.promisedDate < today && <span className="block text-[10px]">overdue</span>}{isOpenPtp(p) && p.promisedDate === today && <span className="block text-[10px] text-amber-700">today</span>}</span> },
    { key: 'mode', header: 'Mode', width: '6.5rem', render: (p) => <span className="truncate text-[11px]">{p.mode}</span> },
    { key: 'confidence', header: 'Conf.', width: '6.5rem', accessor: (p) => p.confidence ?? '', render: (p) => (p.confidence ? <StatusBadge status={p.confidence} /> : '—') },
    { key: 'sentiment', header: 'Sent.', width: '6.5rem', accessor: (p) => p.sentiment ?? '', render: (p) => (p.sentiment ? <StatusBadge status={p.sentiment} /> : '—') },
    { key: 'status', header: 'Status', width: '6.75rem', render: (p) => <StatusBadge status={p.status} /> },
  ];
  const filters: FilterDef<Ptp>[] = [
    { key: 'status', label: 'Status', options: toOptions(STATUSES), accessor: (p) => p.status },
    { key: 'timing', label: 'Timing', options: [{ value: 'overdue', label: 'Overdue (open)' }, { value: 'today', label: 'Due today' }, { value: 'week', label: 'Due in 7 days' }, { value: 'nopay', label: 'Kept – payment not posted' }], accessor: (p) => (isOpenPtp(p) ? (p.promisedDate < today ? 'overdue' : p.promisedDate === today ? 'today' : p.promisedDate <= addDays(today, 7) ? 'week' : undefined) : p.status === 'Kept' && p.paidAmount === 0 ? 'nopay' : undefined) },
    { key: 'rm', label: 'Recovery Manager', options: data.rms.map((r) => ({ value: r.id, label: r.name })), accessor: (p) => p.rmId },
    { key: 'confidence', label: 'Confidence', options: toOptions(PTP_CONFIDENCE), accessor: (p) => p.confidence },
    { key: 'sentiment', label: 'Sentiment', options: toOptions(SENTIMENTS), accessor: (p) => p.sentiment },
    { key: 'mode', label: 'Mode', options: toOptions(PAYMENT_MODES), accessor: (p) => p.mode },
  ];

  const initial: Record<string, string> = {};
  const f = params.get('filter');
  if (f === 'due') initial.timing = 'today';
  else if (f === 'overdue') initial.timing = 'overdue';
  else if (f === 'upcoming') initial.timing = 'week';
  else if (f === 'pending') initial.status = 'Pending';
  else if (f === 'kept') initial.status = 'Kept';
  else if (f === 'broken') initial.status = 'Broken';
  if (params.get('rm')) initial.rm = params.get('rm')!;

  const remove = async (p: Ptp) => {
    const ok = await confirm({ title: 'Delete promise', message: `Delete ${p.id} for ${refs.loanAccount(p.loanId)}? This is recorded in the audit trail.`, danger: true, confirmLabel: 'Delete' });
    if (ok !== null) act(() => deletePtp(p.id), 'Promise deleted');
  };

  const sel = detail ? data.ptps.find((p) => p.id === detail) : undefined;

  return (
    <div>
      <Banner className="mb-3">
        Recording or marking a promise <b>never</b> changes the loan balance. Only <b>Record payment</b> (or ticking “record the payment” when marking a promise kept) posts a simulated payment, creates a recovery linked to the promise and reduces the outstanding.
      </Banner>
      <DataTable
        key={`${params.get('filter') ?? ''}|${params.get('rm') ?? ''}`}
        data={data.ptps}
        columns={columns}
        filters={filters}
        initialFilters={Object.keys(initial).length ? initial : undefined}
        dateFilter={{ label: 'Expected', accessor: (p) => p.promisedDate }}
        exportName="ptp_list"
        searchPlaceholder="Search account, borrower, RM, notes…"
        searchText={(p) => `${p.id} ${refs.loanLabel(p.loanId)} ${refs.rmName(p.rmId)} ${p.remarks}`}
        defaultSort={{ key: 'date', dir: 'desc' }}
        onRowClick={(p) => setDetail(p.id)}
        toolbar={<button className="btn btn-primary btn-sm" onClick={() => nav('/ptp-calls?tab=new')}><Plus size={14} /> Record new PTP</button>}
        actions={(p) => (
          <PopoverMenu
            trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label="PTP actions" onClick={(e) => { e.stopPropagation(); toggle(); }}><MoreVertical size={16} /></button>}
            items={[
              { label: 'View details', icon: <Eye size={14} />, onClick: () => setDetail(p.id) },
              { label: 'Mark as kept', icon: <CheckCircle2 size={14} />, hidden: p.status === 'Kept' || p.status === 'Broken', onClick: () => setStatusModal({ ptp: p, status: 'Kept' }) },
              { label: 'Record payment', icon: <Banknote size={14} />, hidden: p.status === 'Broken' || p.paidAmount >= p.promisedAmount, onClick: () => setPayModal(p) },
              { label: 'Mark as broken', icon: <XCircle size={14} />, hidden: !isOpenPtp(p), onClick: () => setStatusModal({ ptp: p, status: 'Broken' }) },
              { label: 'Set back to pending', icon: <RotateCcw size={14} />, hidden: p.status === 'Pending' || p.paidAmount > 0 || p.status === 'Rescheduled', onClick: () => setStatusModal({ ptp: p, status: 'Pending' }) },
              { label: 'Step back one stage', icon: <Undo2 size={14} />, hidden: !describeStepBack('ptp', p.id), onClick: () => void stepBack('ptp', p.id, p.id) },
              { label: 'Reschedule', icon: <CalendarClock size={14} />, hidden: !isOpenPtp(p), onClick: () => setReschedModal(p) },
              { label: 'Edit', icon: <Pencil size={14} />, divider: true, onClick: () => setEditModal(p) },
              { label: 'Delete', icon: <Trash2 size={14} />, danger: true, hidden: p.paidAmount > 0, onClick: () => void remove(p) },
            ]}
          />
        )}
      />
      <PtpStatusModal ptp={statusModal?.ptp ?? null} status={statusModal?.status ?? 'Kept'} onClose={() => setStatusModal(null)} />
      <PtpPaymentModal ptp={payModal} onClose={() => setPayModal(null)} />
      <PtpRescheduleModal ptp={reschedModal} onClose={() => setReschedModal(null)} />
      <PtpEditModal ptp={editModal} onClose={() => setEditModal(null)} />
      <PtpDrawer ptp={sel ?? null} onClose={() => setDetail(null)} onAction={(a) => { if (!sel) return; if (a === 'pay') setPayModal(sel); else if (a === 'kept') setStatusModal({ ptp: sel, status: 'Kept' }); else if (a === 'broken') setStatusModal({ ptp: sel, status: 'Broken' }); else if (a === 'resched') setReschedModal(sel); else if (a === 'edit') setEditModal(sel); }} />
    </div>
  );
}

function PtpDrawer({ ptp, onClose, onAction }: { ptp: Ptp | null; onClose: () => void; onAction: (a: 'pay' | 'kept' | 'broken' | 'resched' | 'edit') => void }) {
  const data = useRmData();
  const refs = useRefs();
  const act = useAct();
  const toast = useToast();
  const [reportDrafts, setReportDrafts] = useState<AttachmentDraft[]>([]);
  const [reportNote, setReportNote] = useState('');
  const [seenPtp, setSeenPtp] = useState<string | null>(null);
  if (ptp && seenPtp !== ptp.id) {
    setSeenPtp(ptp.id);
    setReportDrafts([]);
    setReportNote('');
  }
  if (!ptp) return null;
  const loan = refs.loans.get(ptp.loanId);
  const payments = data.recoveries.filter((r) => r.ptpId === ptp.id);
  const call = ptp.callId ? data.calls.find((c) => c.id === ptp.callId) : undefined;
  const open = isOpenPtp(ptp);
  const saveReports = () => {
    if (!reportDrafts.length) {
      toast.error('Choose a PDF', 'Select a visit report PDF first.');
      return;
    }
    let ok = 0;
    for (const d of reportDrafts) {
      if (act(() => uploadPtpVisitReport(ptp.id, d, reportNote), 'Visit report uploaded', (a) => a.fileName)) ok += 1;
    }
    if (ok) {
      setReportDrafts([]);
      setReportNote('');
    }
  };
  return (
    <DetailDrawer
      open
      onClose={onClose}
      width="lg"
      title={`${ptp.id} · ${formatBDT(ptp.promisedAmount)}`}
      subtitle={`${refs.loanAccount(ptp.loanId)} · ${refs.loanCustomer(ptp.loanId)}`}
      headerExtra={<div className="flex gap-2"><StatusBadge status={ptp.status} />{ptp.confidence && <StatusBadge status={ptp.confidence} />}{ptp.sentiment && <StatusBadge status={ptp.sentiment} />}</div>}
      footer={
        <>
          <button className="btn btn-secondary" onClick={() => onAction('edit')}>Edit</button>
          {open && <button className="btn btn-secondary" onClick={() => onAction('resched')}>Reschedule</button>}
          {open && ptp.status !== 'Kept' && <button className="btn btn-secondary" onClick={() => onAction('kept')}>Mark kept</button>}
          {open && <button className="btn btn-danger" onClick={() => onAction('broken')}>Mark broken</button>}
          {ptp.status !== 'Broken' && ptp.paidAmount < ptp.promisedAmount && <button className="btn btn-primary" onClick={() => onAction('pay')}>Record payment</button>}
        </>
      }
    >
      <div className="space-y-4">
        <DetailGrid items={[
          { label: 'Recovery Manager', value: refs.rmName(ptp.rmId) },
          { label: 'Expected payment date', value: formatDate(ptp.promisedDate) },
          { label: 'Original date', value: ptp.originalDate ? formatDate(ptp.originalDate) : '—' },
          { label: 'Rescheduled', value: `${ptp.rescheduleCount ?? 0} time(s)` },
          { label: 'Promised amount', value: formatBDT(ptp.promisedAmount) },
          { label: 'Received so far', value: formatBDT(ptp.paidAmount) },
          { label: 'Payment mode', value: ptp.mode },
          { label: 'Created', value: formatDateTime(ptp.createdAt) },
          { label: 'RM notes', value: ptp.remarks, wide: true },
        ]} />
        {ptp.status === 'Kept' && ptp.paidAmount === 0 && <Banner tone="warning" title="Kept, but no payment is recorded">The loan balance has not changed. Use “Record payment” when the money is received.</Banner>}
        <div className="rounded-lg border border-slate-200 p-3 text-[13px]">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Loan now</div>
          <div className="flex justify-between"><span className="text-slate-500">Outstanding</span><b>{formatBDT(loan?.outstanding)}</b></div>
          <div className="flex justify-between"><span className="text-slate-500">Overdue · DPD</span><b>{formatBDT(loan?.overdue)} · {loan?.dpd}</b></div>
        </div>
        {call && <div><h4 className="section-title mb-1.5">Obtained on call</h4><p className="rounded-lg border border-slate-200 p-2.5 text-xs text-slate-700">{formatDateTime(call.callDate)} · {call.outcome} · {call.notes}</p></div>}
        <div>
          <h4 className="section-title mb-1.5">Payments recorded against this promise</h4>
          <MiniTable rows={payments} empty="No payment has been recorded against this promise." cols={[{ header: 'Date', cell: (r) => formatDate(r.date) }, { header: 'Reference', cell: (r) => r.reference }, { header: 'Mode', cell: (r) => r.mode }, { header: 'Amount', cell: (r) => formatBDT(r.amount), right: true }]} />
        </div>
        <div className="space-y-2 rounded-lg border border-slate-200 p-3">
          <h4 className="section-title">Visit report (PDF)</h4>
          <p className="text-[11px] text-slate-500">Attach the field visit report for this promise. PDF only — stored in this browser.</p>
          <AttachmentGallery ownerType="ptp" ownerId={ptp.id} removable />
          <AttachmentPicker kinds={['other']} pdfOnly multiple={false} drafts={reportDrafts} onChange={setReportDrafts} label="Upload PDF visit report" />
          {reportDrafts.length > 0 && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[12rem] flex-1">
                <label className="label" htmlFor={`ptp-report-note-${ptp.id}`}>Note (optional)</label>
                <input id={`ptp-report-note-${ptp.id}`} className="input" value={reportNote} onChange={(e) => setReportNote(e.target.value)} placeholder="e.g. Visit completed – borrower met" />
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={saveReports}><Upload size={13} /> Save report</button>
            </div>
          )}
        </div>
        <AuditHistoryTimeline collection="ptps" recordId={ptp.id} />
      </div>
    </DetailDrawer>
  );
}
