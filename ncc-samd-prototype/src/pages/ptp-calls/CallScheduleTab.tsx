import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlarmClock, CalendarCheck, CalendarX, MoreVertical, PhoneCall, PhoneForwarded, Plus, Undo2 } from 'lucide-react';
import type { CallSchedule } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { KpiGrid, LoanCell, useAct, useConfirm, useRmData } from '../../components/rm/ui';
import type { FieldDef } from '../../components/forms/types';
import { useRefs } from '../../hooks/useData';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { rescheduleCall, scheduleCall, setCallScheduleStatus } from '../../services/rmOps';
import { CALL_PURPOSES, PRIORITY_RANK, TASK_PRIORITIES, isLiveLoan } from '../../services/rmEngine';
import { addDays, formatDateTime, todayISO } from '../../utils/format';
import { loanOptions, toOptions } from '../../utils/options';
import { cn } from '../../utils/cn';
import { RecordCallModal, toLocalInput } from './CallModals';

const STATUSES = ['Scheduled', 'Completed', 'Missed', 'Cancelled'];

export function CallScheduleTab() {
  const data = useRmData();
  const refs = useRefs();
  const act = useAct();
  const confirm = useConfirm();
  const stepBack = useStepBack();
  const [params, setParams] = useSearchParams();
  const today = todayISO();
  const [form, setForm] = useState(false);
  const [record, setRecord] = useState<CallSchedule | null>(null);
  const [resched, setResched] = useState<CallSchedule | null>(null);
  const [detail, setDetail] = useState<CallSchedule | null>(null);
  const now = Date.now();
  const list = data.schedules;
  const scheduled = list.filter((s) => s.status === 'Scheduled');
  const late = (s: CallSchedule) => s.status === 'Scheduled' && new Date(s.scheduledFor).getTime() < now - 30 * 60_000;
  const dayOf = (s: CallSchedule) => toLocalInput(new Date(s.scheduledFor)).slice(0, 10);
  const timing = (s: CallSchedule) => (s.status !== 'Scheduled' ? undefined : late(s) ? 'late' : dayOf(s) === today ? 'today' : dayOf(s) <= addDays(today, 7) ? 'week' : 'later');

  const columns: Column<CallSchedule>[] = [
    { key: 'when', header: 'Scheduled for', width: '16%', accessor: (s) => s.scheduledFor, render: (s) => <div><div className={cn('text-[11px] font-medium', late(s) ? 'text-red-600' : 'text-slate-800')}>{formatDateTime(s.scheduledFor)}</div>{late(s) && <div className="text-[10px] font-semibold uppercase text-red-600">Overdue</div>}{dayOf(s) === today && s.status === 'Scheduled' && !late(s) && <div className="text-[10px] font-semibold uppercase text-amber-700">Today</div>}</div> },
    { key: 'loan', header: 'Loan / borrower', width: '16%', accessor: (s) => refs.loanLabel(s.loanId), render: (s) => <LoanCell loanId={s.loanId} /> },
    { key: 'rm', header: 'RM', width: '12%', accessor: (s) => refs.rmName(s.rmId), render: (s) => <span className="line-clamp-2 text-[11px]">{refs.rmName(s.rmId)}</span> },
    { key: 'purpose', header: 'Purpose', width: '14%', render: (s) => <span className="line-clamp-2 text-[11px]">{s.purpose}</span> },
    { key: 'priority', header: 'Priority', width: '9%', accessor: (s) => PRIORITY_RANK[s.priority], render: (s) => <StatusBadge status={s.priority} /> },
    { key: 'dpd', header: 'DPD', width: '6%', align: 'right', accessor: (s) => refs.loans.get(s.loanId)?.dpd ?? 0 },
    { key: 'status', header: 'Status', width: '12%', render: (s) => <StatusBadge status={s.status} /> },
  ];
  const filters: FilterDef<CallSchedule>[] = [
    { key: 'status', label: 'Status', options: toOptions(STATUSES), accessor: (s) => s.status },
    { key: 'timing', label: 'Timing', options: [{ value: 'late', label: 'Overdue (not made)' }, { value: 'today', label: 'Today' }, { value: 'week', label: 'Next 7 days' }, { value: 'later', label: 'Later' }], accessor: timing },
    { key: 'rm', label: 'Recovery Manager', options: data.rms.map((r) => ({ value: r.id, label: r.name })), accessor: (s) => s.rmId },
    { key: 'priority', label: 'Priority', options: toOptions(TASK_PRIORITIES), accessor: (s) => s.priority },
    { key: 'purpose', label: 'Purpose', options: toOptions(CALL_PURPOSES), accessor: (s) => s.purpose },
  ];

  const fields: FieldDef[] = [
    { name: 'loanId', label: 'Loan account', type: 'select', required: true, span: 2, options: () => loanOptions(isLiveLoan) },
    { name: 'scheduledFor', label: 'Call date & time', type: 'datetime', required: true, validate: (v) => (new Date(v).getTime() < Date.now() - 60_000 ? 'A call cannot be scheduled in the past' : undefined) },
    { name: 'priority', label: 'Priority', type: 'select', required: true, options: toOptions(TASK_PRIORITIES) },
    { name: 'purpose', label: 'Purpose', type: 'select', required: true, options: toOptions(CALL_PURPOSES) },
    { name: 'rmId', label: 'Recovery Manager', type: 'select', options: () => data.rms.filter((r) => r.status === 'Active').map((r) => ({ value: r.id, label: r.name })), hint: 'Defaults to the loan’s assigned RM.' },
    { name: 'notes', label: 'Notes', type: 'textarea' },
  ];

  return (
    <div>
      <KpiGrid>
        <StatCard label="Calls today" value={scheduled.filter((s) => dayOf(s) === today).length} icon={PhoneCall} accent="sky" hint="scheduled for today" onClick={() => setParams({ tab: 'schedule', filter: 'today' }, { replace: true })} />
        <StatCard label="Overdue – not made" value={scheduled.filter(late).length} icon={AlarmClock} accent={scheduled.some(late) ? 'red' : 'emerald'} onClick={() => setParams({ tab: 'schedule', filter: 'overdue' }, { replace: true })} />
        <StatCard label="Next 7 days" value={scheduled.filter((s) => dayOf(s) > today && dayOf(s) <= addDays(today, 7)).length} icon={PhoneForwarded} accent="violet" onClick={() => setParams({ tab: 'schedule', filter: 'week' }, { replace: true })} />
        <StatCard label="Completed (7 days)" value={list.filter((s) => s.status === 'Completed' && dayOf(s) >= addDays(today, -7)).length} icon={CalendarCheck} accent="emerald" hint={`${list.filter((s) => s.status === 'Missed').length} missed in total`} onClick={() => setParams({ tab: 'schedule', filter: 'completed' }, { replace: true })} />
      </KpiGrid>
      <DataTable
        key={params.get('filter') ?? 'scheduled'}
        data={list}
        columns={columns}
        filters={filters}
        initialFilters={
          params.get('filter') === 'today' ? { timing: 'today', status: 'Scheduled' }
            : params.get('filter') === 'overdue' ? { timing: 'late', status: 'Scheduled' }
              : params.get('filter') === 'week' ? { timing: 'week', status: 'Scheduled' }
                : params.get('filter') === 'completed' ? { status: 'Completed' }
                  : { status: 'Scheduled' }
        }
        dateFilter={{ label: 'Scheduled', accessor: (s) => s.scheduledFor }}
        exportName="call_schedule"
        searchPlaceholder="Search account, borrower, RM…"
        searchText={(s) => `${refs.loanLabel(s.loanId)} ${refs.rmName(s.rmId)} ${s.purpose}`}
        defaultSort={{ key: 'when', dir: 'asc' }}
        actionsWidth="5.75rem"
        onRowClick={(s) => setDetail(s)}
        toolbar={<button className="btn btn-primary btn-sm" onClick={() => setForm(true)}><Plus size={14} /> Schedule call</button>}
        actions={(s) => (
          <>
            {s.status === 'Scheduled' && (
              <button
                type="button"
                className="btn-icon text-navy-800 hover:bg-navy-100"
                title="Record call"
                aria-label="Record call"
                onClick={(e) => { e.stopPropagation(); setRecord(s); }}
              >
                <PhoneCall size={15} />
              </button>
            )}
            {(s.status === 'Scheduled' || s.status === 'Missed' || describeStepBack('callSchedule', s.id)) && (
              <PopoverMenu
                trigger={({ toggle, ref }) => <button ref={ref} type="button" className="btn-icon" aria-label="Call actions" title="More actions" onClick={(e) => { e.stopPropagation(); toggle(); }}><MoreVertical size={15} /></button>}
                items={[
                  { label: 'Record call outcome', hidden: s.status !== 'Scheduled', onClick: () => setRecord(s) },
                  { label: 'Reschedule', hidden: s.status !== 'Scheduled' && s.status !== 'Missed', onClick: () => setResched(s) },
                  { label: 'Mark as missed', hidden: s.status !== 'Scheduled' || new Date(s.scheduledFor).getTime() > now, onClick: async () => { const r = await confirm({ title: 'Mark call as missed', message: `${refs.loanAccount(s.loanId)} · ${formatDateTime(s.scheduledFor)}`, confirmLabel: 'Mark missed', remarks: { label: 'Reason', required: true } }); if (r !== null) act(() => setCallScheduleStatus(s.id, 'Missed', r), 'Call marked missed'); } },
                  { label: 'Cancel call', danger: true, divider: true, hidden: s.status !== 'Scheduled', onClick: async () => { const r = await confirm({ title: 'Cancel scheduled call', message: `${refs.loanAccount(s.loanId)} · ${formatDateTime(s.scheduledFor)}`, danger: true, confirmLabel: 'Cancel call', remarks: { label: 'Reason', required: true } }); if (r !== null) act(() => setCallScheduleStatus(s.id, 'Cancelled', r), 'Call cancelled'); } },
                  { label: 'Step back one stage', icon: <Undo2 size={14} />, hidden: !describeStepBack('callSchedule', s.id), onClick: () => void stepBack('callSchedule', s.id, refs.loanAccount(s.loanId)) },
                ]}
              />
            )}
          </>
        )}
        emptyMessage="No scheduled calls match. Use “Schedule call” to plan one."
      />
      <FormModal
        open={form}
        size="lg"
        title="Schedule a call"
        subtitle="Completing it creates an entry in Call History"
        fields={fields}
        defaultValues={{ scheduledFor: new Date(Date.now() + 3600_000).toISOString(), priority: 'Medium', purpose: CALL_PURPOSES[0] }}
        submitLabel="Schedule call"
        onClose={() => setForm(false)}
        onSubmit={(v) => { if (act(() => scheduleCall({ loanId: String(v.loanId), rmId: v.rmId ? String(v.rmId) : undefined, scheduledFor: String(v.scheduledFor), purpose: String(v.purpose), priority: v.priority as CallSchedule['priority'], notes: String(v.notes ?? '') }), 'Call scheduled', (s) => `${formatDateTime(s.scheduledFor)} · ${refs.rmName(s.rmId)}`)) setForm(false); }}
      />
      <FormModal
        open={!!resched}
        title="Reschedule call"
        subtitle={resched ? `${refs.loanAccount(resched.loanId)} · currently ${formatDateTime(resched.scheduledFor)}` : undefined}
        fields={[
          { name: 'scheduledFor', label: 'New date & time', type: 'datetime', required: true, validate: (v) => (new Date(v).getTime() < Date.now() - 60_000 ? 'Choose a future time' : undefined) },
          { name: 'reason', label: 'Reason', type: 'textarea', required: true },
        ]}
        defaultValues={{ scheduledFor: new Date(Date.now() + 3600_000).toISOString() }}
        submitLabel="Reschedule"
        onClose={() => setResched(null)}
        onSubmit={(v) => { if (resched && act(() => rescheduleCall(resched.id, String(v.scheduledFor), String(v.reason)), 'Call rescheduled')) setResched(null); }}
      />
      <RecordCallModal open={!!record} schedule={record} onClose={() => setRecord(null)} />
      <DetailDrawer
        open={!!detail}
        onClose={() => setDetail(null)}
        width="lg"
        title={detail ? `${detail.purpose} · ${formatDateTime(detail.scheduledFor)}` : ''}
        subtitle={detail ? `${refs.loanAccount(detail.loanId)} · ${refs.loanCustomer(detail.loanId)}` : undefined}
        headerExtra={detail && <div className="flex gap-2"><StatusBadge status={detail.status} /><StatusBadge status={detail.priority} /></div>}
        footer={
          detail && (detail.status === 'Scheduled' || detail.status === 'Missed') ? (
            <>
              {detail.status === 'Scheduled' && <button className="btn btn-primary" onClick={() => { setRecord(detail); setDetail(null); }}>Record call</button>}
              <button className="btn btn-secondary" onClick={() => { setResched(detail); setDetail(null); }}>Reschedule</button>
            </>
          ) : undefined
        }
      >
        {detail && (
          <div className="space-y-4">
            <DetailGrid
              items={[
                { label: 'Scheduled for', value: formatDateTime(detail.scheduledFor) },
                { label: 'Recovery Manager', value: refs.rmName(detail.rmId) },
                { label: 'Purpose', value: detail.purpose },
                { label: 'Priority', value: detail.priority },
                { label: 'Status', value: detail.status },
                { label: 'Notes', value: detail.notes || '—', wide: true },
              ]}
            />
            <AuditHistoryTimeline collection="call_schedules" recordId={detail.id} />
          </div>
        )}
      </DetailDrawer>
      <span className="sr-only"><CalendarX size={1} /></span>
    </div>
  );
}
