import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, MessageSquare, Plus, Send, XCircle } from 'lucide-react';
import type { UnifiedCommLog } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { KpiGrid, LoanCell } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useDataScope } from '../../hooks/useDataScope';
import { filterLoans } from '../../services/dataScope';
import { formatDateTime, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';
import { SendSmsModal } from '../loan-monitoring/SendSmsModal';

/** Outbound SMS history (simulated) — mirrors Call History for PTP & Calls. */
export function SmsHistoryTab() {
  const scope = useDataScope();
  const logs = useCollection('unified_comm_logs');
  const loansRaw = useCollection('loans');
  const refs = useRefs();
  const scopedLoanIds = useMemo(() => new Set(filterLoans(loansRaw, scope).map((l) => l.id)), [loansRaw, scope]);

  const smsLogs = useMemo(
    () =>
      logs
        .filter((l) => l.channel === 'SMS' && (!l.loanId || scopedLoanIds.has(l.loanId)))
        .sort((a, b) => (a.sentAt < b.sentAt ? 1 : -1)),
    [logs, scopedLoanIds],
  );

  const today = todayISO();
  const last30Cut = new Date(Date.now() - 30 * 86400000).toLocaleDateString('en-CA');
  const last30 = smsLogs.filter((l) => l.sentAt.slice(0, 10) >= last30Cut);
  const delivered = last30.filter((l) => l.status === 'Delivered' || l.status === 'Sent').length;
  const failed = last30.filter((l) => l.status === 'Failed').length;

  const [compose, setCompose] = useState(false);
  const [detail, setDetail] = useState<UnifiedCommLog | null>(null);

  const columns: Column<UnifiedCommLog>[] = [
    {
      key: 'sentAt',
      header: 'Date & time',
      width: '12%',
      accessor: (l) => l.sentAt,
      render: (l) => <span className="text-[11px]">{formatDateTime(l.sentAt)}</span>,
    },
    {
      key: 'loan',
      header: 'Loan / borrower',
      width: '18%',
      accessor: (l) => `${l.accountNo} ${l.borrowerName}`,
      render: (l) =>
        l.loanId ? (
          <LoanCell loanId={l.loanId} />
        ) : (
          <div>
            <div className="font-mono text-xs text-navy-900">{l.accountNo}</div>
            <div className="text-[11px] text-slate-500">{l.borrowerName}</div>
          </div>
        ),
    },
    {
      key: 'mobile',
      header: 'Mobile',
      width: '11%',
      accessor: (l) => l.recipientAddress ?? '',
      render: (l) => <span className="font-mono text-[11px] text-slate-700">{l.recipientAddress || '—'}</span>,
    },
    {
      key: 'message',
      header: 'Message',
      width: '24%',
      accessor: (l) => l.messageContent,
      render: (l) => (
        <span className="line-clamp-2 text-[11px] text-slate-600" title={l.messageContent}>
          {l.messageContent}
        </span>
      ),
    },
    {
      key: 'gateway',
      header: 'Gateway',
      width: '12%',
      accessor: (l) => l.gatewayName ?? '',
      render: (l) => <span className="line-clamp-2 text-[11px] text-slate-600">{l.gatewayName || '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      width: '9%',
      accessor: (l) => l.status,
      render: (l) => <StatusBadge status={l.status} />,
    },
    {
      key: 'source',
      header: 'Source',
      width: '12%',
      accessor: (l) => l.source,
      render: (l) => <span className="text-[11px] text-slate-600">{l.source}</span>,
    },
  ];

  const filters: FilterDef<UnifiedCommLog>[] = [
    {
      key: 'status',
      label: 'Status',
      options: toOptions(['Delivered', 'Sent', 'Failed', 'Simulated']),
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
    <div>
      <KpiGrid>
        <StatCard
          label="SMS (30 days)"
          value={last30.length}
          icon={MessageSquare}
          accent="sky"
          hint={`${smsLogs.filter((l) => l.sentAt.slice(0, 10) === today).length} today`}
        />
        <StatCard
          label="Delivered / sent"
          value={delivered}
          icon={CheckCircle2}
          accent="emerald"
          hint={last30.length ? `${Math.round((delivered / last30.length) * 100)}% of last 30 days` : 'no dispatches yet'}
        />
        <StatCard label="Failed (30 days)" value={failed} icon={XCircle} accent="amber" hint="inactive gateway / sim failure" />
        <StatCard label="All SMS logged" value={smsLogs.length} icon={Send} accent="navy" hint="LocalStorage · simulated" />
      </KpiGrid>

      <DataTable
        data={smsLogs}
        columns={columns}
        filters={filters}
        dateFilter={{ label: 'Sent date', accessor: (l) => l.sentAt }}
        exportName="sms_history"
        exportModule="PTP & Call Management"
        searchPlaceholder="Search account, borrower, mobile, message…"
        searchText={(l) => `${l.accountNo} ${l.borrowerName} ${l.recipientAddress ?? ''} ${l.messageContent} ${l.gatewayName ?? ''} ${l.triggeredByName ?? ''}`}
        defaultSort={{ key: 'sentAt', dir: 'desc' }}
        onRowClick={setDetail}
        emptyTitle="No SMS history yet"
        emptyMessage="Send an SMS from a loan account, or use Comm. Config → Unified Comm Log."
        toolbar={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setCompose(true)}>
            <Plus size={14} /> Send SMS
          </button>
        }
      />

      <SendSmsModal open={compose} onClose={() => setCompose(false)} />

      <DetailDrawer
        open={!!detail}
        onClose={() => setDetail(null)}
        width="lg"
        title={detail ? `SMS · ${detail.status}` : ''}
        subtitle={detail ? `${detail.accountNo} · ${detail.borrowerName}` : undefined}
        headerExtra={
          detail && (
            <div className="flex flex-wrap gap-2">
              <StatusBadge status={detail.status} />
              <StatusBadge status="SIMULATED" />
            </div>
          )
        }
        footer={
          detail?.loanId ? (
            <Link to={`/loan-monitoring/loans/${detail.loanId}`} className="btn btn-secondary btn-sm">
              Open loan account
            </Link>
          ) : undefined
        }
      >
        {detail && (
          <div className="space-y-4">
            <DetailGrid
              items={[
                { label: 'Sent at', value: formatDateTime(detail.sentAt) },
                { label: 'Mobile', value: detail.recipientAddress || '—' },
                { label: 'Gateway', value: detail.gatewayName || '—' },
                { label: 'Source', value: detail.source },
                { label: 'Trigger', value: detail.triggerType || '—' },
                { label: 'Sent by', value: detail.triggeredByName || '—' },
                { label: 'Rule', value: detail.ruleName || '—', wide: true },
                { label: 'Delivery note', value: detail.response || '—', wide: true },
                { label: 'Message', value: detail.messageContent, wide: true },
              ]}
            />
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
