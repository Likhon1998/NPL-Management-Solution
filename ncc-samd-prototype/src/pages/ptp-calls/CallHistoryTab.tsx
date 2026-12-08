import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Mic, PhoneCall, PhoneIncoming, PhoneMissed, PhoneOutgoing, Plus, Timer } from 'lucide-react';
import type { CallLog } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { AttachmentGallery, AttachmentPicker, KpiGrid, LoanCell, useAct, useRmData } from '../../components/rm/ui';
import type { AttachmentDraft } from '../../utils/files';
import { useRefs } from '../../hooks/useData';
import { attachCallRecording, updateCallNotes } from '../../services/rmOps';
import { CALL_OUTCOMES, CONTACT_OUTCOMES, SENTIMENTS } from '../../services/rmEngine';
import { formatBDT, formatDate, formatDateTime, formatDuration, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { RecordCallModal } from './CallModals';

export function CallHistoryTab() {
  const data = useRmData();
  const refs = useRefs();
  const act = useAct();
  const [params] = useSearchParams();
  const today = todayISO();
  const [log, setLog] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [editNotes, setEditNotes] = useState<CallLog | null>(null);
  const [rec, setRec] = useState<AttachmentDraft[]>([]);

  const calls = data.calls;
  const last30 = calls.filter((c) => c.callDate.slice(0, 10) >= new Date(Date.now() - 30 * 86400000).toLocaleDateString('en-CA'));
  const connected = last30.filter((c) => CONTACT_OUTCOMES.has(c.outcome)).length;
  const avg = (() => { const talk = last30.filter((c) => c.durationSec > 0); return talk.length ? Math.round(talk.reduce((s, c) => s + c.durationSec, 0) / talk.length) : 0; })();

  const columns: Column<CallLog>[] = [
    { key: 'date', header: 'Date & time', width: '12%', accessor: (c) => c.callDate, render: (c) => <span className="text-[11px]">{formatDateTime(c.callDate)}</span> },
    { key: 'loan', header: 'Loan / borrower', width: '16%', accessor: (c) => refs.loanLabel(c.loanId), render: (c) => <LoanCell loanId={c.loanId} /> },
    { key: 'rm', header: 'RM', width: '12%', accessor: (c) => refs.rmName(c.rmId), render: (c) => <span className="line-clamp-2 text-[11px]">{refs.rmName(c.rmId)}</span> },
    { key: 'dir', header: 'Dir.', width: '9%', accessor: (c) => c.direction, render: (c) => <span className="inline-flex items-center gap-1 text-[11px] text-slate-600">{c.direction === 'Inbound' ? <PhoneIncoming size={13} className="shrink-0" /> : <PhoneOutgoing size={13} className="shrink-0" />}<span className="truncate">{c.direction}</span></span> },
    { key: 'outcome', header: 'Outcome', width: '11%', render: (c) => <StatusBadge status={c.outcome} /> },
    { key: 'duration', header: 'Dur.', width: '7%', align: 'right', accessor: (c) => c.durationSec, render: (c) => (c.durationSec ? formatDuration(c.durationSec) : '—') },
    { key: 'sentiment', header: 'Sent.', width: '9%', accessor: (c) => c.sentiment ?? '', render: (c) => (c.sentiment ? <StatusBadge status={c.sentiment} /> : <span className="text-slate-400">—</span>) },
    { key: 'notes', header: 'Notes', width: '16%', render: (c) => <span className="line-clamp-2 text-[11px] text-slate-600" title={c.notes}>{c.notes}</span> },
    { key: 'links', header: 'Linked', width: '8%', accessor: (c) => `${c.ptpId ?? ''}${c.attachmentId ?? ''}`, render: (c) => <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">{c.ptpId && <span className="rounded bg-violet-50 px-1.5 py-0.5 font-semibold text-violet-700">PTP</span>}{c.attachmentId && <Mic size={13} className="text-navy-600" aria-label="Recording attached" />}{!c.ptpId && !c.attachmentId && '—'}</span> },
  ];
  const filters: FilterDef<CallLog>[] = [
    { key: 'outcome', label: 'Outcome', options: toOptions(CALL_OUTCOMES), accessor: (c) => c.outcome },
    { key: 'rm', label: 'Recovery Manager', options: data.rms.map((r) => ({ value: r.id, label: r.name })), accessor: (c) => c.rmId },
    { key: 'direction', label: 'Direction', options: toOptions(['Outbound', 'Inbound']), accessor: (c) => c.direction },
    { key: 'sentiment', label: 'Sentiment', options: toOptions(SENTIMENTS), accessor: (c) => c.sentiment },
    { key: 'ptp', label: 'Linked PTP', options: [{ value: 'yes', label: 'Has a PTP' }], accessor: (c) => (c.ptpId ? 'yes' : undefined) },
    { key: 'rec', label: 'Recording', options: [{ value: 'yes', label: 'Has a recording' }], accessor: (c) => (c.attachmentId ? 'yes' : undefined) },
  ];
  const sel = detail ? calls.find((c) => c.id === detail) : undefined;
  const ptp = sel?.ptpId ? data.ptps.find((p) => p.id === sel.ptpId) : undefined;
  const schedule = sel?.scheduleId ? data.schedules.find((s) => s.id === sel.scheduleId) : undefined;

  return (
    <div>
      <KpiGrid>
        <StatCard label="Calls (30 days)" value={last30.length} icon={PhoneCall} accent="sky" hint={`${calls.filter((c) => c.callDate.slice(0, 10) === today).length} today`} />
        <StatCard label="Contact ratio (30 days)" value={`${last30.length ? Math.round((connected / last30.length) * 100) : 0}%`} icon={PhoneIncoming} accent="emerald" hint="calls that reached the borrower" />
        <StatCard label="No response / wrong number" value={last30.filter((c) => c.outcome === 'No Response' || c.outcome === 'Wrong Number').length} icon={PhoneMissed} accent="amber" />
        <StatCard label="Average talk time" value={avg ? formatDuration(avg) : '—'} icon={Timer} accent="violet" hint="connected calls, 30 days" />
      </KpiGrid>
      <DataTable
        data={calls}
        columns={columns}
        filters={filters}
        initialFilters={params.get('rm') ? { rm: params.get('rm')! } : undefined}
        dateFilter={{ label: 'Call date', accessor: (c) => c.callDate }}
        exportName="call_history"
        searchPlaceholder="Search account, borrower, RM, notes…"
        searchText={(c) => `${refs.loanLabel(c.loanId)} ${refs.rmName(c.rmId)} ${c.notes}`}
        defaultSort={{ key: 'date', dir: 'desc' }}
        onRowClick={(c) => setDetail(c.id)}
        toolbar={<button className="btn btn-primary btn-sm" onClick={() => setLog(true)}><Plus size={14} /> Log a call</button>}
      />
      <RecordCallModal open={log} onClose={() => setLog(false)} />
      <FormModal
        open={!!editNotes}
        title="Edit call notes"
        subtitle={editNotes ? `${refs.loanAccount(editNotes.loanId)} · ${formatDateTime(editNotes.callDate)}` : undefined}
        fields={[
          { name: 'sentiment', label: 'Borrower sentiment', type: 'select', options: toOptions(SENTIMENTS), span: 2 },
          { name: 'notes', label: 'Call notes', type: 'textarea', required: true },
        ]}
        defaultValues={{ ...(editNotes ?? {}) }}
        isEdit
        onClose={() => setEditNotes(null)}
        onSubmit={(v) => { if (editNotes && act(() => updateCallNotes(editNotes.id, String(v.notes), v.sentiment ? (v.sentiment as CallLog['sentiment']) : undefined), 'Call notes updated')) setEditNotes(null); }}
      />
      <DetailDrawer
        open={!!sel}
        onClose={() => { setDetail(null); setRec([]); }}
        width="lg"
        title={sel ? `${sel.direction} call · ${sel.outcome}` : ''}
        subtitle={sel ? `${refs.loanAccount(sel.loanId)} · ${refs.loanCustomer(sel.loanId)}` : undefined}
        headerExtra={sel && <div className="flex gap-2"><StatusBadge status={sel.outcome} />{sel.sentiment && <StatusBadge status={sel.sentiment} />}</div>}
        footer={sel && <button className="btn btn-secondary" onClick={() => setEditNotes(sel)}>Edit notes</button>}
      >
        {sel && (
          <div className="space-y-4">
            <DetailGrid items={[
              { label: 'Date & time', value: formatDateTime(sel.callDate) },
              { label: 'Recovery Manager', value: refs.rmName(sel.rmId) },
              { label: 'Duration', value: sel.durationSec ? formatDuration(sel.durationSec) : '—' },
              { label: 'Follow-up date', value: sel.nextActionDate ? formatDate(sel.nextActionDate) : '—' },
              { label: 'Notes', value: sel.notes, wide: true },
              { label: 'Scheduled call', value: schedule ? `${schedule.id} · ${schedule.purpose}` : '—', wide: true },
              { label: 'Promise-to-pay from this call', value: ptp ? `${ptp.id} · ${formatBDT(ptp.promisedAmount)} by ${formatDate(ptp.promisedDate)} (${ptp.status})` : '—', wide: true },
            ]} />
            <div>
              <h4 className="section-title mb-2">Recording</h4>
              <AttachmentGallery ownerType="call" ownerId={sel.id} removable />
              <div className="mt-3 rounded-lg border border-slate-200 p-3">
                <AttachmentPicker kinds={['audio', 'video']} drafts={rec} onChange={setRec} multiple={false} label={sel.attachmentId ? 'Replace recording' : 'Attach a recording'} />
                {rec.length > 0 && <button className="btn btn-primary btn-sm mt-2" onClick={() => { if (act(() => attachCallRecording(sel.id, rec[0]), 'Recording attached')) setRec([]); }}>Save recording</button>}
              </div>
            </div>
            <AuditHistoryTimeline collection="calls" recordId={sel.id} />
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
