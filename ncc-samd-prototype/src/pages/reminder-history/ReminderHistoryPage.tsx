import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BellRing,
  Building2,
  CalendarPlus,
  CheckCheck,
  FileText,
  LayoutDashboard,
  ListChecks,
  MailWarning,
  MessageSquareReply,
  RefreshCcw,
  Send,
  Users,
} from 'lucide-react';
import type { Reminder } from '../../types';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { StatCard } from '../../components/common/StatCard';
import { Banner } from '../../components/rm/ui';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { useCollection, useRefs } from '../../hooks/useData';
import { assignedRmFilter } from '../../utils/rmFilter';
import { useDataScope, useVisibleCustomers, useVisibleLoans } from '../../hooks/useDataScope';
import { useToast } from '../../hooks/useToast';
import {
  addReminderToBorrowerTimeline,
  buildMessage,
  dispatchReminders,
  retriggerFailedReminder,
} from '../../services/reminders';
import { getItem } from '../../services/storage';
import { isLiveLoan } from '../../services/derived';
import { formatDateTime, todayISO } from '../../utils/format';
import { loanOptions, toOptions } from '../../utils/options';
import {
  BranchReminderView,
  HeadOfficeReminderDashboard,
  PerBorrowerReminderView,
  REM_CHANNELS,
  REM_STATUSES,
  ReminderDetailDrawer,
  type ReminderLookups,
} from './ReminderViews';

const SOURCES: Reminder['source'][] = ['Manual', 'Scheduler', 'Campaign'];

export function ReminderHistoryPage() {
  const scope = useDataScope();
  const remindersRaw = useCollection('reminders');
  const loans = useVisibleLoans();
  const customers = useVisibleCustomers();
  const branches = useCollection('branches');
  const regions = useCollection('regions');
  const templates = useCollection('templates');
  const reminders = useMemo(
    () =>
      scope.locked
        ? remindersRaw.filter((r) => (r.loanId ? scope.loanIds!.has(r.loanId) : r.customerId ? scope.customerIds!.has(r.customerId) : false))
        : remindersRaw,
    [remindersRaw, scope],
  );
  const toast = useToast();
  const refs = useRefs();
  const [, setSearchParams] = useSearchParams();

  const [manual, setManual] = useState(false);
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const [selectedRegion, setSelectedRegion] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('');

  const lookups: ReminderLookups = useMemo(
    () => ({
      loanById: new Map(loans.map((l) => [l.id, l])),
      custById: new Map(customers.map((c) => [c.id, c])),
      branchById: new Map(branches.map((b) => [b.id, b])),
      regionById: new Map(regions.map((r) => [r.id, r])),
    }),
    [loans, customers, branches, regions],
  );

  const inspecting = useMemo(
    () => (inspectingId ? reminders.find((r) => r.id === inspectingId) ?? null : null),
    [reminders, inspectingId],
  );

  const stats = useMemo(() => {
    const total = reminders.length;
    const delivered = reminders.filter((r) => r.status === 'Delivered' || r.status === 'Opened').length;
    const responded = reminders.filter((r) => !!r.borrowerResponse).length;
    const failed = reminders.filter((r) => r.status === 'Failed').length;
    const today = todayISO();
    const todayCount = reminders.filter((r) => r.sentAt.slice(0, 10) === today).length;
    return {
      total,
      delivered,
      responded,
      failed,
      todayCount,
      deliveryRate: total ? (delivered / total) * 100 : 0,
      responseRate: delivered ? (responded / delivered) * 100 : 0,
    };
  }, [reminders]);

  const detailColumns: Column<Reminder>[] = [
    { key: 'sentAt', header: 'Sent', accessor: (r) => r.sentAt, render: (r) => formatDateTime(r.sentAt) },
    {
      key: 'loan',
      header: 'Loan Account / Borrower',
      accessor: (r) => `${lookups.loanById.get(r.loanId)?.accountNo ?? r.loanId} ${lookups.custById.get(r.customerId)?.name ?? ''}`,
      render: (r) => (
        <div>
          <div className="font-medium text-navy-800">{lookups.loanById.get(r.loanId)?.accountNo ?? r.loanId}</div>
          <div className="text-[11px] text-slate-500">{lookups.custById.get(r.customerId)?.name ?? r.customerId}</div>
        </div>
      ),
    },
    {
      key: 'branch',
      header: 'Region / Branch',
      accessor: (r) => {
        const bId = r.branchId ?? lookups.loanById.get(r.loanId)?.branchId ?? '';
        const b = lookups.branchById.get(bId);
        const reg = lookups.regionById.get(r.regionId ?? b?.regionId ?? '');
        return `${reg?.name ?? ''} ${b?.name ?? ''}`.trim();
      },
      render: (r) => {
        const bId = r.branchId ?? lookups.loanById.get(r.loanId)?.branchId ?? '';
        const b = lookups.branchById.get(bId);
        const reg = lookups.regionById.get(r.regionId ?? b?.regionId ?? '');
        return (
          <div className="text-xs">
            <div className="text-slate-700">{b?.name ?? '—'}</div>
            <div className="text-[11px] text-slate-400">{reg?.name ?? '—'}</div>
          </div>
        );
      },
    },
    { key: 'channel', header: 'Channel' },
    {
      key: 'message',
      header: 'Reminder Content',
      render: (r) => <span className="line-clamp-1 max-w-[210px] text-xs text-slate-600">{r.message}</span>,
    },
    {
      key: 'borrowerResponse',
      header: 'Borrower Response',
      accessor: (r) => r.borrowerResponse ?? '',
      render: (r) => (
        <span className="line-clamp-1 max-w-[180px] text-xs text-slate-600">
          {r.borrowerResponse ? <span className="text-emerald-700">{r.borrowerResponse}</span> : <span className="text-slate-400">—</span>}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (r) => r.status,
      render: (r) => (
        <div>
          <StatusBadge status={r.status} />
          {r.failureReason && (
            <div className="mt-0.5 max-w-[160px] truncate text-[10px] text-red-500" title={r.failureReason}>
              {r.failureReason}
            </div>
          )}
        </div>
      ),
    },
  ];

  const detailFilters: FilterDef<Reminder>[] = [
    {
      key: 'region',
      label: 'Region',
      options: regions.map((r) => ({ value: r.id, label: r.name })),
      accessor: (r) => {
        const bId = r.branchId ?? lookups.loanById.get(r.loanId)?.branchId ?? '';
        return r.regionId ?? lookups.branchById.get(bId)?.regionId ?? '';
      },
    },
    {
      key: 'branch',
      label: 'Branch',
      options: branches.map((b) => ({ value: b.id, label: b.name })),
      accessor: (r) => r.branchId ?? lookups.loanById.get(r.loanId)?.branchId ?? '',
    },
    {
      key: 'loanId',
      label: 'Loan Account',
      options: loans.slice(0, 60).map((l) => ({ value: l.id, label: l.accountNo })),
      accessor: (r) => r.loanId,
    },
    {
      key: 'customerId',
      label: 'Borrower',
      options: customers.slice(0, 60).map((c) => ({ value: c.id, label: `${c.name} (${c.cif})` })),
      accessor: (r) => r.customerId,
    },
    { key: 'channel', label: 'Channel', options: toOptions(REM_CHANNELS), accessor: (r) => r.channel },
    { key: 'status', label: 'Status', options: toOptions(REM_STATUSES), accessor: (r) => r.status },
    { key: 'source', label: 'Source', options: toOptions(SOURCES), accessor: (r) => r.source },
    assignedRmFilter(refs.rms.values(), (r) => lookups.loanById.get(r.loanId)?.rmId),
  ];

  const detailPanel = (
    <DataTable
      data={reminders}
      columns={detailColumns}
      filters={detailFilters}
      dateFilter={{ label: 'Sent Date', accessor: (r) => r.sentAt }}
      exportName="reminder_history_detailed"
      exportModule="Reminder History & Monitoring"
      searchPlaceholder="Search loan account, borrower, message, response…"
      defaultSort={{ key: 'sentAt', dir: 'desc' }}
      onRowClick={(r) => setInspectingId(r.id)}
      actions={(r) => (
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {r.status === 'Failed' && (
            <button
              className="btn btn-ghost px-2 py-1 text-[11px] text-amber-700"
              title="Re-trigger failed reminder (simulated)"
              onClick={() => {
                const ret = retriggerFailedReminder(r.id);
                if (ret) toast.success('Failed reminder re-triggered (simulated)', `${ret.id} → ${ret.status}`);
              }}
            >
              <RefreshCcw size={13} /> Retry
            </button>
          )}
          {!r.timelineAddedAt && (
            <button
              className="btn btn-ghost px-2 py-1 text-[11px] text-navy-700"
              title="Add reminder to borrower timeline"
              onClick={() => {
                const res = addReminderToBorrowerTimeline(r.id);
                if (res) toast.success('Added to borrower timeline', `Linked as ${res.commLogId}`);
              }}
            >
              <CalendarPlus size={13} /> Timeline
            </button>
          )}
        </div>
      )}
    />
  );

  return (
    <ModulePage
      moduleKey="reminder-history"
      actions={
        <div className="flex flex-wrap gap-2">
          <Link to="/reminder-letters" className="btn btn-secondary">
            <FileText size={15} /> Reminder Letters
          </Link>
          <button className="btn btn-primary" onClick={() => setManual(true)}>
            <Send size={15} /> Send Manual Reminder
          </button>
        </div>
      }
    >
      <Banner tone="warning" title="Simulated Reminder Monitoring:" className="mb-3" dismissKey="reminder-simulated">
        All SMS, Email, and BOT Call dispatches, delivery receipts, and borrower responses are locally simulated in browser storage.
      </Banner>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total Reminders Sent" value={stats.total} hint={`${stats.todayCount} dispatched today`} icon={BellRing} accent="navy" />
        <StatCard label="Delivery Rate" value={`${stats.deliveryRate.toFixed(1)}%`} hint={`${stats.delivered} delivered / opened`} icon={CheckCheck} accent="emerald" />
        <StatCard label="Response Rate" value={`${stats.responseRate.toFixed(1)}%`} hint={`${stats.responded} borrower responses`} icon={MessageSquareReply} accent="sky" />
        <StatCard label="Failed Reminders" value={stats.failed} hint="Click Retry to simulate resend" icon={MailWarning} accent={stats.failed ? 'red' : 'emerald'} />
      </div>

      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'Head Office Reminder Dashboard', icon: LayoutDashboard },
          { key: 'branch', label: 'Branch Reminder View', icon: Building2 },
          { key: 'borrower', label: 'Per-Borrower Reminder History', icon: Users },
          { key: 'details', label: 'Reminder Details', icon: ListChecks, count: reminders.length },
        ]}
        panels={{
          dashboard: (
            <HeadOfficeReminderDashboard
              reminders={reminders}
              branches={branches}
              regions={regions}
              lookups={lookups}
              onSelectBranch={(regId, bId) => {
                setSelectedRegion(regId);
                setSelectedBranch(bId);
                setSearchParams({ tab: 'branch' }, { replace: true });
              }}
            />
          ),
          branch: (
            <BranchReminderView
              reminders={reminders}
              branches={branches}
              regions={regions}
              lookups={lookups}
              selectedRegion={selectedRegion}
              selectedBranch={selectedBranch}
              onRegionChange={setSelectedRegion}
              onBranchChange={setSelectedBranch}
              onInspect={(r) => setInspectingId(r.id)}
            />
          ),
          borrower: (
            <PerBorrowerReminderView
              reminders={reminders}
              customers={customers}
              lookups={lookups}
              onInspect={(r) => setInspectingId(r.id)}
            />
          ),
          details: detailPanel,
        }}
      />

      <ReminderDetailDrawer
        reminder={inspecting}
        lookups={lookups}
        onClose={() => setInspectingId(null)}
      />

      <FormModal
        open={manual}
        title="Send Manual Reminder (Simulated)"
        subtitle="Generates a local simulated reminder record and logs delivery to Reminder History."
        size="md"
        submitLabel="Send Simulated Reminder"
        fields={[
          { name: 'loanId', label: 'Loan Account', type: 'select', required: true, options: () => loanOptions((l) => isLiveLoan(l)), span: 2 },
          {
            name: 'templateId',
            label: 'Communication Template',
            type: 'select',
            required: true,
            span: 2,
            options: () =>
              templates
                .filter((t) => t.status === 'Active')
                .map((t) => ({ value: t.id, label: `${t.name} [${t.channel}, ${t.language}]` })),
          },
        ]}
        defaultValues={{}}
        onClose={() => setManual(false)}
        onSubmit={(v) => {
          const loan = getItem('loans', String(v.loanId));
          const tpl = getItem('templates', String(v.templateId));
          if (!loan || !tpl) return toast.error('Select a loan and template');
          const res = dispatchReminders([loan], tpl, 'Manual');
          if (res.failed) {
            toast.warning('Reminder logged as Failed (simulated)', res.gatewayMissing ? `No active ${tpl.channel} gateway configured.` : 'Simulated delivery bounce.');
          } else {
            toast.success('Simulated reminder logged', buildMessage(tpl, loan).slice(0, 80));
          }
          setManual(false);
        }}
      />
    </ModulePage>
  );
}
