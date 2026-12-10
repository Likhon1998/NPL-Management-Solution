import { useMemo, useState } from 'react';
import { AlertTriangle, Eye, Mail, MessageSquare, PhoneCall, Send } from 'lucide-react';
import type { UnifiedCommLog } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { StatCard } from '../../components/common/StatCard';
import { Modal } from '../../components/modals/Modal';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { useAct } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { isLiveLoan } from '../../services/derived';
import { renderCommPreviewForLoan, simulateAdhocCommunication } from '../../services/commConfigOps';
import { formatDateTime } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';
import { useToast } from '../../hooks/useToast';

export function UnifiedCommLogTab() {
  const logs = useCollection('unified_comm_logs');
  const loans = useCollection('loans');
  const rules = useCollection('comm_rules');
  const refs = useRefs();
  const act = useAct();
  const toast = useToast();

  const liveLoans = useMemo(() => loans.filter(isLiveLoan), [loans]);
  const sortedLogs = useMemo(() => [...logs].sort((a, b) => b.sentAt.localeCompare(a.sentAt)), [logs]);

  const [detail, setDetail] = useState<UnifiedCommLog | null>(null);
  const [simOpen, setSimOpen] = useState(false);

  const [loanId, setLoanId] = useState(liveLoans[0]?.id ?? loans[0]?.id ?? '');
  const [channel, setChannel] = useState<'SMS' | 'Email' | 'BOT Call'>('SMS');
  const [subject, setSubject] = useState('Overdue Account Notice — {{accountNo}}');
  const [content, setContent] = useState(
    'Dear {{customerName}}, please regularise overdue {{overdueAmount}} on A/C {{accountNo}} ({{dpd}} DPD). Contact {{rmName}} ({{rmPhone}}).',
  );
  const [language, setLanguage] = useState<'Bangla' | 'English' | 'Bilingual'>('Bangla');

  const stats = useMemo(
    () => ({
      total: sortedLogs.length,
      sms: sortedLogs.filter((l) => l.channel === 'SMS').length,
      email: sortedLogs.filter((l) => l.channel === 'Email').length,
      bot: sortedLogs.filter((l) => l.channel === 'BOT Call').length,
      delivered: sortedLogs.filter((l) => ['Delivered', 'Answered', 'Sent'].includes(l.status)).length,
    }),
    [sortedLogs],
  );

  const loadSampleFromChannel = (ch: 'SMS' | 'Email' | 'BOT Call') => {
    setChannel(ch);
    const r = rules.find((x) => x.channel === ch && x.status === 'Active') ?? rules.find((x) => x.channel === ch);
    if (!r) return;
    if (ch === 'SMS' && r.smsContent) setContent(r.smsContent);
    if (ch === 'Email') {
      if (r.emailSubject) setSubject(r.emailSubject);
      if (r.emailContent) setContent(r.emailContent);
    }
    if (ch === 'BOT Call') {
      if (r.voiceTemplate) setContent(r.voiceTemplate);
      if (r.language) setLanguage(r.language);
    }
  };

  const runAdhocSimulation = () => {
    if (!loanId) return toast.error('Validation error', 'Select a loan account.');
    if (!content.trim()) return toast.error('Validation error', 'Message content is required.');
    const created = act(
      () =>
        simulateAdhocCommunication({
          loanId,
          channel,
          subject: channel === 'Email' ? subject.trim() : undefined,
          message: content.trim(),
          language: channel === 'BOT Call' ? language : undefined,
        }),
      `Simulated ${channel} dispatched `,
      (l) => `${l.borrowerName} · ${l.status}`,
    );
    if (created) setSimOpen(false);
  };

  const columns: Column<UnifiedCommLog>[] = [
    {
      key: 'borrower',
      header: 'Borrower',
      accessor: (l) => `${l.borrowerName} ${l.recipientAddress ?? ''}`,
      render: (l) => (
        <div>
          <div className="font-medium text-slate-800">{l.borrowerName}</div>
          {l.recipientAddress && <div className="text-[11px] text-slate-500">{l.recipientAddress}</div>}
        </div>
      ),
    },
    {
      key: 'accountNo',
      header: 'Loan Account',
      accessor: (l) => l.accountNo,
      render: (l) => <span className="font-mono text-xs text-navy-900">{l.accountNo}</span>,
    },
    {
      key: 'channel',
      header: 'Channel',
      accessor: (l) => l.channel,
      render: (l) => (
        <div className="flex items-center gap-1.5">
          <StatusBadge status={l.channel} />
          <StatusBadge status="SIMULATED" />
        </div>
      ),
    },
    {
      key: 'content',
      header: 'Message Content',
      accessor: (l) => `${l.subject ?? ''} ${l.messageContent}`,
      render: (l) => (
        <div className="max-w-sm">
          {l.subject && <div className="truncate text-xs font-semibold text-navy-900">{l.subject}</div>}
          <div className="line-clamp-2 text-xs text-slate-600">{l.messageContent.replace(/<[^>]+>/g, ' ')}</div>
        </div>
      ),
    },
    {
      key: 'sentAt',
      header: 'Date / Time',
      accessor: (l) => l.sentAt,
      render: (l) => <span className="text-xs text-slate-600">{formatDateTime(l.sentAt)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (l) => l.status,
      render: (l) => <StatusBadge status={l.status} />,
    },
    {
      key: 'response',
      header: 'Response',
      accessor: (l) => l.response ?? '',
      render: (l) => <span className="line-clamp-2 max-w-[220px] text-xs text-slate-700">{l.response ?? '—'}</span>,
    },
  ];

  const filters: FilterDef<UnifiedCommLog>[] = [
    { key: 'channel', label: 'Channel', options: toOptions(['SMS', 'Email', 'BOT Call']), accessor: (l) => l.channel },
    {
      key: 'status',
      label: 'Status',
      options: toOptions(['Delivered', 'Sent', 'Answered', 'No Answer', 'Busy', 'Failed', 'Simulated']),
      accessor: (l) => l.status,
    },
    {
      key: 'source',
      label: 'Source',
      options: toOptions(['Rule Test', 'Manual Dispatch', 'Scheduler (Simulated)', 'AI BOT Campaign (Simulated)']),
      accessor: (l) => l.source,
    },
    assignedRmFilter(refs.rms.values(), (l) => (l.loanId ? refs.loans.get(l.loanId)?.rmId : undefined)),
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Total Logged " value={stats.total} hint="Persisted in LocalStorage" icon={Send} accent="navy" />
        <StatCard label="SMS Dispatches" value={stats.sms} hint="Simulated gateway" icon={MessageSquare} accent="sky" />
        <StatCard label="Email Dispatches" value={stats.email} hint="Simulated SMTP" icon={Mail} accent="navy" />
        <StatCard label="AI BOT Calls" value={stats.bot} hint="Simulated IVR/Voice" icon={PhoneCall} accent="amber" />
        <StatCard label="Delivered / Answered" value={stats.delivered} hint="Simulated engagement" icon={AlertTriangle} accent="emerald" />
      </div>

      <DataTable<UnifiedCommLog>
        data={sortedLogs}
        columns={columns}
        filters={filters}
        exportName="unified_communication_log"
        exportModule="Unified Communication Log "
        searchPlaceholder="Search borrower, loan account, message content or response…"
        onRowClick={setDetail}
        toolbar={
          <button
            className="btn btn-primary btn-sm"
            onClick={() => {
              if (!loanId && liveLoans[0]) setLoanId(liveLoans[0].id);
              setSimOpen(true);
            }}
          >
            <Send size={14} /> Simulate Communication 
          </button>
        }
        actions={(l) => (
          <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
            <button className="btn-icon" title="View full dispatch log" onClick={() => setDetail(l)}>
              <Eye size={15} />
            </button>
          </div>
        )}
      />

      <Modal
        open={simOpen}
        onClose={() => setSimOpen(false)}
        size="lg"
        title="Simulate Borrower Communication"
        subtitle="Creates a simulated SMS, Email or AI BOT Call entry in Unified Communication Log without sending any real message"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setSimOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={runAdhocSimulation}>
              <Send size={14} /> Dispatch Simulated {channel} 
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <AlertTriangle size={14} className="shrink-0" />
            <span><b>SIMULATION:</b> No real SMS, email, or phone call will be triggered.</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Target Loan Account *</label>
              <select className="input" value={loanId} onChange={(e) => setLoanId(e.target.value)}>
                {liveLoans.map((l) => (
                  <option key={l.id} value={l.id}>{l.accountNo} — {refs.loanCustomer(l.id)} ({l.dpd} DPD)</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Channel *</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['SMS', 'Email', 'BOT Call'] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => loadSampleFromChannel(ch)}
                    className={`rounded-md border px-2 py-2 text-xs font-medium transition ${
                      channel === ch ? 'border-navy-700 bg-navy-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {channel === 'Email' && (
            <div>
              <label className="label">Email Subject *</label>
              <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />
            </div>
          )}

          {channel === 'BOT Call' && (
            <div>
              <label className="label">Voice Language</label>
              <select className="input" value={language} onChange={(e) => setLanguage(e.target.value as 'Bangla' | 'English' | 'Bilingual')}>
                <option value="Bangla">Bangla</option>
                <option value="English">English</option>
                <option value="Bilingual">Bilingual</option>
              </select>
            </div>
          )}

          <div>
            <label className="label">Message / Script Template *</label>
            <textarea rows={4} className="input text-xs" value={content} onChange={(e) => setContent(e.target.value)} />
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="mb-1 flex items-center justify-between font-semibold text-navy-900">
              <span>Live Rendered Preview</span>
              <StatusBadge status="SIMULATED" />
            </div>
            {channel === 'Email' && <div className="mb-1 font-semibold">{renderCommPreviewForLoan(subject, loanId)}</div>}
            <p className="whitespace-pre-line text-slate-700">{renderCommPreviewForLoan(content, loanId).replace(/<[^>]+>/g, ' ')}</p>
          </div>
        </div>
      </Modal>

      <DetailDrawer
        open={!!detail}
        title={detail ? `${detail.channel} Dispatch · ${detail.accountNo}` : ''}
        subtitle={detail ? `${detail.borrowerName} · ${formatDateTime(detail.sentAt)}` : ''}
        onClose={() => setDetail(null)}
        headerExtra={
          detail && (
            <div className="flex items-center gap-1.5">
              <StatusBadge status="SIMULATED" />
              <StatusBadge status={detail.status} />
            </div>
          )
        }
      >
        {detail && (
          <div className="space-y-4">
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <b>RECORD:</b> Simulated {detail.channel} communication stored in LocalStorage ({detail.source}).
            </div>
            <DetailGrid
              items={[
                { label: 'Borrower', value: detail.borrowerName },
                { label: 'Loan Account', value: detail.accountNo },
                { label: 'Channel', value: detail.channel },
                { label: 'Recipient', value: detail.recipientAddress ?? 'Borrower Primary Contact' },
                { label: 'Date / Time', value: formatDateTime(detail.sentAt) },
                { label: 'Rule Applied', value: detail.ruleName ?? 'Manual Simulation' },
                { label: 'Gateway', value: detail.gatewayName ?? 'Simulated Gateway' },
                { label: 'Triggered By', value: detail.triggeredByName ?? detail.source },
                ...(detail.language ? [{ label: 'Voice Language', value: detail.language }] : []),
                ...(detail.attachmentName ? [{ label: 'Attachment', value: detail.attachmentName }] : []),
                ...(detail.subject ? [{ label: 'Subject', value: detail.subject, wide: true }] : []),
                { label: 'Message Content', value: detail.messageContent.replace(/<[^>]+>/g, ' '), wide: true },
                { label: 'Simulated Response', value: detail.response ?? '—', wide: true },
              ]}
            />
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
