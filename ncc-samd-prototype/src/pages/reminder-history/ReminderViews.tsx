import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  MailWarning,
  MessageSquareText,
  RefreshCcw,
  UserCheck,
} from 'lucide-react';
import type { Branch, Customer, Loan, Region, Reminder } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DetailDrawer } from '../../components/modals/DetailDrawer';
import { BarChartCard, DonutChartCard } from '../../components/charts/Charts';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { useToast } from '../../hooks/useToast';
import { addReminderToBorrowerTimeline, retriggerFailedReminder } from '../../services/reminders';
import { addDays, formatDateTime, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';
import { useCollection } from '../../hooks/useData';

export const REM_CHANNELS: Reminder['channel'][] = ['SMS', 'Email', 'BOT Call'];
export const REM_STATUSES: Reminder['status'][] = ['Pending', 'Sent', 'Delivered', 'Failed', 'Opened'];

export interface ReminderLookups {
  loanById: Map<string, Loan>;
  custById: Map<string, Customer>;
  branchById: Map<string, Branch>;
  regionById: Map<string, Region>;
}

export function ReminderDetailDrawer({
  reminder,
  lookups,
  onClose,
}: {
  reminder: Reminder | null;
  lookups: ReminderLookups;
  onClose: () => void;
}) {
  const toast = useToast();
  if (!reminder) return null;

  const loan = lookups.loanById.get(reminder.loanId);
  const cust = lookups.custById.get(reminder.customerId);
  const branch = lookups.branchById.get(reminder.branchId ?? loan?.branchId ?? '');
  const region = lookups.regionById.get(reminder.regionId ?? branch?.regionId ?? '');

  const handleRetrigger = () => {
    const retried = retriggerFailedReminder(reminder.id);
    if (!retried) return toast.error('Re-trigger failed', 'Reminder could not be located.');
    if (retried.status === 'Failed') {
      toast.warning('Retry failed (simulated)', retried.failureReason ?? 'No active gateway configured.');
    } else {
      toast.success('Failed reminder re-triggered (simulated)', `${retried.id} → ${retried.status}`);
    }
  };

  const handleTimeline = () => {
    const res = addReminderToBorrowerTimeline(reminder.id);
    if (!res) return;
    toast.success('Added to borrower timeline', `Linked as ${res.commLogId} on ${cust?.name ?? reminder.customerId}`);
  };

  return (
    <DetailDrawer
      open={!!reminder}
      onClose={onClose}
      title={`Reminder ${reminder.id} · ${reminder.channel}`}
      subtitle={`${cust?.name ?? reminder.customerId} · ${loan?.accountNo ?? reminder.loanId}`}
      width="lg"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to={`/documentation/borrowers/${reminder.customerId}`} className="btn btn-ghost text-xs">
            <ExternalLink size={14} /> Open Borrower 360°
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            {reminder.status === 'Failed' && (
              <button className="btn btn-secondary text-xs" onClick={handleRetrigger}>
                <RefreshCcw size={14} /> Re-trigger Failed (Simulated)
              </button>
            )}
            <button
              className="btn btn-primary text-xs"
              disabled={!!reminder.timelineAddedAt}
              onClick={handleTimeline}
            >
              <CalendarPlus size={14} /> {reminder.timelineAddedAt ? 'Added to Timeline' : 'Add to Borrower Timeline'}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3">
          <div>
            <div className="text-[11px] text-slate-400">Status</div>
            <div className="mt-0.5"><StatusBadge status={reminder.status} /></div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Channel / Source</div>
            <div className="mt-0.5 font-medium text-slate-800">{reminder.channel} · {reminder.source}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Sent Timestamp</div>
            <div className="mt-0.5 font-medium text-slate-800">{formatDateTime(reminder.sentAt)}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Region / Branch</div>
            <div className="mt-0.5 font-medium text-slate-800">{region?.name ?? '—'} · {branch?.name ?? '—'}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Recipient</div>
            <div className="mt-0.5 font-mono text-slate-700">{reminder.recipientAddress ?? cust?.phone ?? '—'}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Gateway</div>
            <div className="mt-0.5 text-slate-700">{reminder.gatewayName ?? `Simulated ${reminder.channel} Gateway`}</div>
          </div>
        </div>

        <div>
          <h4 className="section-title mb-1.5 flex items-center gap-1.5">
            <MessageSquareText size={14} className="text-navy-700" /> Reminder Content
          </h4>
          {reminder.subject && (
            <div className="mb-1 rounded-md bg-slate-100 px-3 py-1.5 font-medium text-slate-700">
              Subject: {reminder.subject}
            </div>
          )}
          <div className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 leading-relaxed text-slate-700">
            {reminder.message}
          </div>
        </div>

        <div>
          <h4 className="section-title mb-1.5 flex items-center gap-1.5">
            <UserCheck size={14} className="text-emerald-700" /> Borrower Response & Delivery Telemetry
          </h4>
          {reminder.borrowerResponse ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-emerald-900">
              <div className="font-medium">{reminder.borrowerResponse}</div>
              {reminder.respondedAt && (
                <div className="mt-1 text-[11px] text-emerald-700">Responded at {formatDateTime(reminder.respondedAt)}</div>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-200 p-3 text-slate-400">
              No borrower response captured for this dispatch.
            </div>
          )}
          {reminder.openedAt && (
            <div className="mt-2 text-[11px] text-violet-700">Opened at {formatDateTime(reminder.openedAt)}</div>
          )}
          {reminder.failureReason && (
            <div className="mt-2 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
              <MailWarning size={14} /> <span>Failure Reason: {reminder.failureReason}</span>
            </div>
          )}
          {reminder.retryOfId && (
            <div className="mt-2 text-[11px] text-sky-700">Simulated re-trigger of original reminder <span className="font-mono">{reminder.retryOfId}</span>.</div>
          )}
          {reminder.timelineAddedAt && (
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-emerald-700">
              <CheckCircle2 size={13} /> Added to borrower timeline on {formatDateTime(reminder.timelineAddedAt)}
              {reminder.commLogId ? ` (${reminder.commLogId})` : ''}
            </div>
          )}
        </div>
      </div>
    </DetailDrawer>
  );
}

export function HeadOfficeReminderDashboard({
  reminders,
  branches,
  regions,
  lookups,
  onSelectBranch,
}: {
  reminders: Reminder[];
  branches: Branch[];
  regions: Region[];
  lookups: ReminderLookups;
  onSelectBranch: (regionId: string, branchId: string) => void;
}) {
  const byDay = useMemo(() => {
    const today = todayISO();
    return Array.from({ length: 14 }, (_, i) => {
      const d = addDays(today, i - 13);
      const day = reminders.filter((r) => r.sentAt.slice(0, 10) === d);
      return {
        day: `${d.slice(8)}/${d.slice(5, 7)}`,
        Delivered: day.filter((r) => r.status === 'Delivered' || r.status === 'Opened').length,
        SentPending: day.filter((r) => r.status === 'Sent' || r.status === 'Pending').length,
        Failed: day.filter((r) => r.status === 'Failed').length,
      };
    });
  }, [reminders]);

  const byChannel = REM_CHANNELS.map((c) => ({
    name: c,
    value: reminders.filter((r) => r.channel === c).length,
  })).filter((x) => x.value > 0);

  const byStatus = REM_STATUSES.map((s) => ({
    name: s,
    value: reminders.filter((r) => r.status === s).length,
  })).filter((x) => x.value > 0);

  const branchRows = useMemo(() => {
    return branches.map((b) => {
      const reg = regions.find((r) => r.id === b.regionId);
      const list = reminders.filter((r) => (r.branchId ?? lookups.loanById.get(r.loanId)?.branchId) === b.id);
      const deliv = list.filter((r) => r.status === 'Delivered' || r.status === 'Opened').length;
      const resp = list.filter((r) => !!r.borrowerResponse).length;
      const failed = list.filter((r) => r.status === 'Failed').length;
      return {
        id: b.id,
        branchName: b.name,
        regionId: b.regionId,
        regionName: reg?.name ?? '—',
        total: list.length,
        delivered: deliv,
        deliveryPct: list.length ? Math.round((deliv / list.length) * 100) : 0,
        responsePct: deliv ? Math.round((resp / deliv) * 100) : 0,
        failed,
        timelineCount: list.filter((r) => !!r.timelineAddedAt).length,
      };
    });
  }, [branches, regions, reminders, lookups.loanById]);

  const cols: Column<(typeof branchRows)[number]>[] = [
    { key: 'branchName', header: 'Branch', accessor: (r) => r.branchName, render: (r) => <span className="font-medium text-navy-800">{r.branchName}</span> },
    { key: 'regionName', header: 'Region' },
    { key: 'total', header: 'Total Sent', align: 'right' },
    { key: 'delivered', header: 'Delivered / Opened', align: 'right' },
    { key: 'deliveryPct', header: 'Delivery Rate', align: 'right', render: (r) => <span className="font-semibold text-emerald-700">{r.deliveryPct}%</span> },
    { key: 'responsePct', header: 'Response Rate', align: 'right', render: (r) => <span className="font-semibold text-sky-700">{r.responsePct}%</span> },
    { key: 'failed', header: 'Failed', align: 'right', render: (r) => <span className={r.failed ? 'font-semibold text-red-600' : 'text-slate-400'}>{r.failed}</span> },
    { key: 'timelineCount', header: 'In Timeline', align: 'right' },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <BarChartCard
            title="Head Office Reminder Trend (Last 14 Days)"
            subtitle="Delivered/Opened vs Pending/Sent vs Failed dispatches"
            data={byDay}
            xKey="day"
            stacked
            height={230}
            series={[
              { key: 'Delivered', label: 'Delivered / Opened', color: '#10b981' },
              { key: 'SentPending', label: 'Pending / Sent', color: '#f59e0b' },
              { key: 'Failed', label: 'Failed', color: '#ef4444' },
            ]}
          />
        </div>
        <div className="grid grid-cols-1 gap-4">
          <DonutChartCard title="Dispatch by Channel" data={byChannel} height={108} />
          <DonutChartCard title="Dispatch by Status" data={byStatus} height={108} />
        </div>
      </div>

      <DataTable
        data={branchRows}
        columns={cols}
        exportName="head_office_reminder_branch_summary"
        exportModule="Reminder History & Monitoring"
        searchPlaceholder="Search branch or region…"
        pageSize={10}
        onRowClick={(r) => onSelectBranch(r.regionId, r.id)}
        header={
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 text-xs text-slate-600">
            <span className="flex items-center gap-1.5 font-semibold text-navy-800">
              <Building2 size={14} /> Branch-wise Reminder Monitoring (click a branch to open Branch View)
            </span>
          </div>
        }
      />
    </div>
  );
}

export function BranchReminderView({
  reminders,
  branches,
  regions,
  lookups,
  selectedRegion,
  selectedBranch,
  onRegionChange,
  onBranchChange,
  onInspect,
}: {
  reminders: Reminder[];
  branches: Branch[];
  regions: Region[];
  lookups: ReminderLookups;
  selectedRegion: string;
  selectedBranch: string;
  onRegionChange: (id: string) => void;
  onBranchChange: (id: string) => void;
  onInspect: (r: Reminder) => void;
}) {
  const toast = useToast();
  const rms = useCollection('rms');
  const visibleBranches = useMemo(
    () => (selectedRegion ? branches.filter((b) => b.regionId === selectedRegion) : branches),
    [branches, selectedRegion],
  );

  const scoped = useMemo(() => {
    return reminders.filter((r) => {
      const loan = lookups.loanById.get(r.loanId);
      const bId = r.branchId ?? loan?.branchId ?? '';
      const regId = r.regionId ?? lookups.branchById.get(bId)?.regionId ?? '';
      if (selectedRegion && regId !== selectedRegion) return false;
      if (selectedBranch && bId !== selectedBranch) return false;
      return true;
    });
  }, [reminders, lookups, selectedRegion, selectedBranch]);

  const cols: Column<Reminder>[] = [
    { key: 'sentAt', header: 'Sent', accessor: (r) => r.sentAt, render: (r) => formatDateTime(r.sentAt) },
    {
      key: 'loan',
      header: 'Loan / Borrower',
      accessor: (r) => `${lookups.loanById.get(r.loanId)?.accountNo ?? r.loanId} ${lookups.custById.get(r.customerId)?.name ?? ''}`,
      render: (r) => (
        <div>
          <div className="font-medium text-navy-800">{lookups.loanById.get(r.loanId)?.accountNo ?? r.loanId}</div>
          <div className="text-[11px] text-slate-500">{lookups.custById.get(r.customerId)?.name ?? r.customerId}</div>
        </div>
      ),
    },
    { key: 'channel', header: 'Channel' },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} />, accessor: (r) => r.status },
    {
      key: 'borrowerResponse',
      header: 'Borrower Response',
      accessor: (r) => r.borrowerResponse ?? r.failureReason ?? '',
      render: (r) => (
        <span className="line-clamp-1 max-w-[220px] text-xs text-slate-600">
          {r.borrowerResponse ?? (r.failureReason ? `⚠ ${r.failureReason}` : '—')}
        </span>
      ),
    },
  ];

  const filters: FilterDef<Reminder>[] = [
    { key: 'channel', label: 'Channel', options: toOptions(REM_CHANNELS), accessor: (r) => r.channel },
    { key: 'status', label: 'Status', options: toOptions(REM_STATUSES), accessor: (r) => r.status },
    assignedRmFilter(rms, (r) => lookups.loanById.get(r.loanId)?.rmId),
  ];

  const deliv = scoped.filter((r) => r.status === 'Delivered' || r.status === 'Opened').length;
  const failed = scoped.filter((r) => r.status === 'Failed').length;

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Region</label>
            <select
              className="input h-9 min-w-[190px]"
              value={selectedRegion}
              onChange={(e) => {
                onRegionChange(e.target.value);
                onBranchChange('');
              }}
            >
              <option value="">All Regions</option>
              {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Branch</label>
            <select
              className="input h-9 min-w-[210px]"
              value={selectedBranch}
              onChange={(e) => onBranchChange(e.target.value)}
            >
              <option value="">All Branches in Scope</option>
              {visibleBranches.map((b) => <option key={b.id} value={b.id}>{b.code} – {b.name}</option>)}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap gap-4 text-xs">
          <div><span className="text-slate-400">Scoped Total:</span> <span className="font-bold text-navy-800">{scoped.length}</span></div>
          <div><span className="text-slate-400">Delivered/Opened:</span> <span className="font-bold text-emerald-700">{deliv}</span></div>
          <div><span className="text-slate-400">Failed:</span> <span className="font-bold text-red-600">{failed}</span></div>
        </div>
      </div>

      <DataTable
        data={scoped}
        columns={cols}
        filters={filters}
        dateFilter={{ label: 'Sent Date', accessor: (r) => r.sentAt }}
        exportName="branch_reminder_monitoring"
        exportModule="Reminder History & Monitoring"
        defaultSort={{ key: 'sentAt', dir: 'desc' }}
        onRowClick={onInspect}
        actions={(r) => (
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            {r.status === 'Failed' && (
              <button
                className="btn btn-ghost px-2 py-1 text-[11px] text-amber-700"
                title="Re-trigger failed reminder (simulated)"
                onClick={() => {
                  const ret = retriggerFailedReminder(r.id);
                  if (ret) toast.success('Re-triggered (Simulated)', `${ret.id} → ${ret.status}`);
                }}
              >
                <RefreshCcw size={13} /> Retry
              </button>
            )}
            <button
              className="btn btn-ghost px-2 py-1 text-[11px]"
              onClick={() => onInspect(r)}
            >
              Details
            </button>
          </div>
        )}
      />
    </div>
  );
}

export function PerBorrowerReminderView({
  reminders,
  customers,
  lookups,
  onInspect,
}: {
  reminders: Reminder[];
  customers: Customer[];
  lookups: ReminderLookups;
  onInspect: (r: Reminder) => void;
}) {
  const toast = useToast();
  const rms = useCollection('rms');
  const customersWithRem = useMemo(() => {
    const ids = new Set(reminders.map((r) => r.customerId));
    return customers.filter((c) => ids.has(c.id));
  }, [customers, reminders]);

  const [customerId, setCustomerId] = useState(() => customersWithRem[0]?.id ?? '');
  const activeCustomer = customers.find((c) => c.id === customerId) ?? customersWithRem[0];

  const rows = useMemo(
    () =>
      reminders
        .filter((r) => r.customerId === activeCustomer?.id)
        .sort((a, b) => (a.sentAt < b.sentAt ? 1 : -1)),
    [reminders, activeCustomer],
  );

  const cols: Column<Reminder>[] = [
    { key: 'sentAt', header: 'Sent At', accessor: (r) => r.sentAt, render: (r) => formatDateTime(r.sentAt) },
    { key: 'loanId', header: 'Loan Account', accessor: (r) => lookups.loanById.get(r.loanId)?.accountNo ?? r.loanId },
    { key: 'channel', header: 'Channel' },
    { key: 'message', header: 'Reminder Content', render: (r) => <span className="line-clamp-2 max-w-sm text-xs text-slate-700">{r.message}</span> },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} />, accessor: (r) => r.status },
    {
      key: 'timelineAddedAt',
      header: 'Timeline',
      accessor: (r) => (r.timelineAddedAt ? 'Added' : 'Not added'),
      render: (r) => (r.timelineAddedAt ? <span className="text-[11px] font-medium text-emerald-700">In Timeline</span> : <span className="text-[11px] text-slate-400">—</span>),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Select Borrower</label>
            <select
              className="input h-9 min-w-[280px]"
              value={activeCustomer?.id ?? ''}
              onChange={(e) => setCustomerId(e.target.value)}
            >
              {customersWithRem.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.cif})
                </option>
              ))}
            </select>
          </div>
          {activeCustomer && (
            <div className="text-xs text-slate-600">
              <div><span className="font-medium text-slate-800">{activeCustomer.businessName}</span> · {activeCustomer.phone}</div>
              <div className="text-[11px] text-slate-400">{activeCustomer.email} · {activeCustomer.district}</div>
            </div>
          )}
        </div>
        {activeCustomer && (
          <Link to={`/documentation/borrowers/${activeCustomer.id}`} className="btn btn-secondary text-xs">
            <ExternalLink size={14} /> Open Borrower Profile & Timeline
          </Link>
        )}
      </div>

      <DataTable<Reminder>
        data={rows}
        columns={cols}
        exportName={`borrower_reminders_${activeCustomer?.cif ?? 'all'}`}
        exportModule="Reminder History & Monitoring"
        onRowClick={onInspect}
        actions={(r) => (
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            {!r.timelineAddedAt && (
              <button
                className="btn btn-ghost px-2 py-1 text-[11px] text-navy-700"
                onClick={() => {
                  const res = addReminderToBorrowerTimeline(r.id);
                  if (res) toast.success('Added to borrower timeline', `Linked as ${res.commLogId}`);
                }}
              >
                <CalendarPlus size={13} /> Add to Timeline
              </button>
            )}
            {r.status === 'Failed' && (
              <button
                className="btn btn-ghost px-2 py-1 text-[11px] text-amber-700"
                onClick={() => {
                  const ret = retriggerFailedReminder(r.id);
                  if (ret) toast.success('Re-triggered (Simulated)', `${ret.id} → ${ret.status}`);
                }}
              >
                <RefreshCcw size={13} /> Retry
              </button>
            )}
          </div>
        )}
      />
    </div>
  );
}
