import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlarmClock, CheckCircle2, ClipboardList, Lightbulb, ListTodo, MoreVertical, Plus, Timer, Undo2 } from 'lucide-react';
import type { RmTask } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { Modal } from '../../components/modals/Modal';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { Banner, KpiGrid, LoanCell, useAct, useConfirm, useRmData } from '../../components/rm/ui';
import type { FieldDef } from '../../components/forms/types';
import { useRefs } from '../../hooks/useData';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { createTask, createTasksFromSuggestions, reassignTask, setTaskStatus, updateTask } from '../../services/rmOps';
import { PRIORITY_RANK, TASK_CATEGORIES, TASK_PRIORITIES, TASK_STATUSES, isOpenTask, isTaskOverdue, suggestTasks, isLiveLoan } from '../../services/rmEngine';
import { formatDate, formatDateTime, todayISO } from '../../utils/format';
import { loanOptions, toOptions } from '../../utils/options';
import { cn } from '../../utils/cn';

export function TasksTab() {
  const data = useRmData();
  const refs = useRefs();
  const act = useAct();
  const confirm = useConfirm();
  const stepBack = useStepBack();
  const [params, setParams] = useSearchParams();
  const today = todayISO();
  const [form, setForm] = useState<{ task?: RmTask; presetLoanId?: string; presetRmId?: string } | null>(null);
  const [reassign, setReassign] = useState<RmTask | null>(null);
  const [suggest, setSuggest] = useState(false);
  const [detail, setDetail] = useState<RmTask | null>(null);
  const activeRms = data.rms.filter((r) => r.status === 'Active');

  const loanParam = params.get('loan');
  const newParam = params.get('new');
  useEffect(() => {
    if (!newParam && !loanParam) return;
    if (newParam === '1') {
      const targetLoan = loanParam ? refs.loans.get(loanParam) : undefined;
      setForm({ presetLoanId: targetLoan?.id, presetRmId: targetLoan?.rmId });
      const next = new URLSearchParams(params);
      next.delete('new');
      next.delete('loan');
      setParams(next, { replace: true });
    }
  }, [newParam, loanParam, params, setParams, refs.loans]);

  const open = useMemo(() => data.tasks.filter(isOpenTask), [data.tasks]);
  const suggestionCount = useMemo(() => suggestTasks(data, today).filter((s) => !open.some((t) => t.loanId === s.loanId && t.category === s.category)).length, [data, today, open]);
  const stat = {
    open: open.length,
    progress: data.tasks.filter((t) => t.status === 'In Progress').length,
    overdue: open.filter((t) => isTaskOverdue(t, today)).length,
    dueToday: open.filter((t) => t.dueDate === today).length,
    done: data.tasks.filter((t) => t.status === 'Completed' && (t.completedAt ?? '').slice(0, 7) === today.slice(0, 7)).length,
  };

  const columns: Column<RmTask>[] = [
    { key: 'title', header: 'Task', width: '12rem', accessor: (t) => t.title, render: (t) => <div className="min-w-0"><div className="line-clamp-2 font-medium text-slate-800">{t.title}</div>{t.source === 'Suggested' && <span className="line-clamp-1 text-[10px] font-semibold uppercase tracking-wide text-violet-600">Suggested · {t.reason}</span>}</div> },
    { key: 'loan', header: 'Loan / borrower', width: '11rem', accessor: (t) => refs.loanLabel(t.loanId), render: (t) => <LoanCell loanId={t.loanId} /> },
    { key: 'rm', header: 'Assigned to', width: '8.5rem', accessor: (t) => refs.rmName(t.rmId), render: (t) => <span className="line-clamp-2">{refs.rmName(t.rmId)}</span> },
    { key: 'category', header: 'Category', width: '6.5rem', render: (t) => <span className="truncate text-[11px]">{t.category}</span> },
    { key: 'priority', header: 'Priority', width: '6.75rem', accessor: (t) => PRIORITY_RANK[t.priority], render: (t) => <StatusBadge status={t.priority} /> },
    { key: 'due', header: 'Due', width: '7rem', align: 'right', accessor: (t) => t.dueDate, render: (t) => <span className={cn(isTaskOverdue(t, today) && 'font-semibold text-red-600')}>{formatDate(t.dueDate)}{isTaskOverdue(t, today) && ' · overdue'}</span> },
    { key: 'status', header: 'Status', width: '6.75rem', render: (t) => <StatusBadge status={t.status} /> },
  ];
  const filters: FilterDef<RmTask>[] = [
    { key: 'rm', label: 'Assigned to', options: data.rms.map((r) => ({ value: r.id, label: r.name })), accessor: (t) => t.rmId },
    { key: 'status', label: 'Status', options: toOptions(TASK_STATUSES), accessor: (t) => t.status },
    { key: 'priority', label: 'Priority', options: toOptions(TASK_PRIORITIES), accessor: (t) => t.priority },
    { key: 'category', label: 'Category', options: toOptions(TASK_CATEGORIES), accessor: (t) => t.category },
    { key: 'due', label: 'Timing', options: [{ value: 'overdue', label: 'Overdue' }, { value: 'today', label: 'Due today' }, { value: 'week', label: 'Due in 7 days' }], accessor: (t) => (!isOpenTask(t) ? undefined : t.dueDate < today ? 'overdue' : t.dueDate === today ? 'today' : t.dueDate <= `${today.slice(0, 8)}${String(Math.min(28, Number(today.slice(8)) + 7)).padStart(2, '0')}` ? 'week' : undefined) },
    { key: 'source', label: 'Source', options: toOptions(['Manual', 'Suggested']), accessor: (t) => t.source },
  ];

  const complete = async (t: RmTask) => {
    const notes = await confirm({ title: 'Complete task', message: t.title, confirmLabel: 'Mark completed', remarks: { label: 'Completion notes', required: true, placeholder: 'What was done and what is the result?' } });
    if (notes !== null) act(() => setTaskStatus(t.id, 'Completed', notes), 'Task completed');
  };
  const cancel = async (t: RmTask) => {
    const reason = await confirm({ title: 'Cancel task', message: t.title, danger: true, confirmLabel: 'Cancel task', remarks: { label: 'Reason', required: true } });
    if (reason !== null) act(() => setTaskStatus(t.id, 'Cancelled', reason), 'Task cancelled');
  };

  const fields: FieldDef[] = [
    { name: 'title', label: 'Task title', type: 'text', required: true, span: 2 },
    { name: 'loanId', label: 'Loan account (optional)', type: 'select', span: 2, options: () => loanOptions(isLiveLoan), disabled: (_v, isEdit) => isEdit },
    { name: 'rmId', label: 'Assign to', type: 'select', required: true, options: () => activeRms.map((r) => ({ value: r.id, label: r.name })), hint: 'Select the Recovery Manager responsible.' },
    { name: 'category', label: 'Category', type: 'select', required: true, options: toOptions(TASK_CATEGORIES) },
    { name: 'priority', label: 'Priority', type: 'select', required: true, options: toOptions(TASK_PRIORITIES) },
    { name: 'dueDate', label: 'Due date', type: 'date', required: true, validate: (v, _all) => (v < today && !form?.task ? 'The due date cannot be in the past' : undefined) },
    { name: 'description', label: 'Description', type: 'textarea' },
  ];

  return (
    <div>
      <KpiGrid cols={5}>
        <StatCard label="Open tasks" value={stat.open} hint={`${stat.progress} in progress`} icon={ListTodo} onClick={() => { const p = new URLSearchParams(params); p.set('tab', 'tasks'); p.set('filter', 'open'); setParams(p, { replace: true }); }} />
        <StatCard label="Overdue" value={stat.overdue} hint="open and past due date" icon={AlarmClock} accent={stat.overdue ? 'red' : 'emerald'} onClick={() => { const p = new URLSearchParams(params); p.set('tab', 'tasks'); p.set('filter', 'overdue'); setParams(p, { replace: true }); }} />
        <StatCard label="Due today" value={stat.dueToday} icon={Timer} accent="amber" onClick={() => { const p = new URLSearchParams(params); p.set('tab', 'tasks'); p.set('filter', 'today'); setParams(p, { replace: true }); }} />
        <StatCard label="Completed this month" value={stat.done} icon={CheckCircle2} accent="emerald" onClick={() => { const p = new URLSearchParams(params); p.set('tab', 'tasks'); p.set('filter', 'completed'); setParams(p, { replace: true }); }} />
        <StatCard label="Suggested (not yet tasked)" value={suggestionCount} hint="from risk and DPD rules" icon={Lightbulb} accent="violet" onClick={() => setSuggest(true)} />
      </KpiGrid>
      <DataTable
        key={`${params.get('filter') ?? ''}|${params.get('rm') ?? ''}`}
        data={data.tasks}
        columns={columns}
        filters={filters}
        initialFilters={
          params.get('rm') ? { rm: params.get('rm')! }
            : params.get('filter') === 'overdue' ? { due: 'overdue' }
              : params.get('filter') === 'today' ? { due: 'today' }
                : params.get('filter') === 'open' ? { status: 'Open' }
                  : params.get('filter') === 'completed' ? { status: 'Completed' }
                    : undefined
        }
        exportName="rm_tasks"
        searchPlaceholder="Search task, borrower, RM…"
        searchText={(t) => `${t.title} ${refs.loanLabel(t.loanId)} ${refs.rmName(t.rmId)}`}
        defaultSort={{ key: 'due', dir: 'asc' }}
        onRowClick={setDetail}
        toolbar={
          <>
            <button className="btn btn-secondary btn-sm" onClick={() => setSuggest(true)}><Lightbulb size={14} /> Suggested tasks</button>
            <button className="btn btn-primary btn-sm" onClick={() => setForm({})}><Plus size={14} /> New task</button>
          </>
        }
        actions={(t) => (
          <PopoverMenu
            trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label="Task actions" onClick={(e) => { e.stopPropagation(); toggle(); }}><MoreVertical size={16} /></button>}
            items={[
              { label: 'Start work', onClick: () => act(() => setTaskStatus(t.id, 'In Progress'), 'Task started'), hidden: t.status !== 'Open' },
              { label: 'Mark completed', onClick: () => void complete(t), hidden: !isOpenTask(t) },
              { label: 'Edit', onClick: () => setForm({ task: t }), hidden: !isOpenTask(t) },
              { label: 'Reassign', onClick: () => setReassign(t), hidden: !isOpenTask(t) },
              { label: 'Reopen', onClick: () => act(() => setTaskStatus(t.id, 'Open'), 'Task reopened'), hidden: t.status !== 'In Progress' },
              { label: 'Step back one stage', icon: <Undo2 size={15} />, hidden: !describeStepBack('task', t.id), onClick: () => void stepBack('task', t.id, t.title) },
              { label: 'Cancel task', danger: true, divider: true, onClick: () => void cancel(t), hidden: !isOpenTask(t) },
            ]}
          />
        )}
      />

      <FormModal
        open={!!form}
        title={form?.task ? 'Edit task' : 'New task'}
        subtitle={form?.task ? form.task.id : 'Create a task and assign it to a Recovery Manager'}
        isEdit={!!form?.task}
        size="lg"
        fields={fields}
        defaultValues={form?.task ? { ...form.task } : { category: 'Call', priority: 'Medium', dueDate: today, ...(form?.presetLoanId ? { loanId: form.presetLoanId } : {}), ...(form?.presetRmId ? { rmId: form.presetRmId } : {}) }}
        onClose={() => setForm(null)}
        onSubmit={(v) => {
          const input = { title: String(v.title), description: String(v.description ?? ''), rmId: String(v.rmId ?? ''), loanId: v.loanId ? String(v.loanId) : undefined, category: v.category as RmTask['category'], priority: v.priority as RmTask['priority'], dueDate: String(v.dueDate) };
          const ok = form?.task ? act(() => updateTask(form.task!.id, input), 'Task updated') : act(() => createTask(input), 'Task created', (t) => `Assigned to ${refs.rmName(t.rmId)}`);
          if (ok) setForm(null);
        }}
      />
      <FormModal
        open={!!reassign}
        title="Reassign task"
        subtitle={reassign?.title}
        fields={[{ name: 'rmId', label: 'Assign to', type: 'select', required: true, span: 2, options: () => activeRms.filter((r) => r.id !== reassign?.rmId).map((r) => ({ value: r.id, label: r.name })) }]}
        defaultValues={{}}
        submitLabel="Reassign"
        onClose={() => setReassign(null)}
        onSubmit={(v) => { if (reassign && act(() => reassignTask(reassign.id, String(v.rmId)), 'Task reassigned', `Now with ${refs.rmName(String(v.rmId))}`)) setReassign(null); }}
      />
      <SuggestModal open={suggest} onClose={() => setSuggest(false)} />
      <DetailDrawer open={!!detail} onClose={() => setDetail(null)} title={detail?.title ?? ''} subtitle={detail ? `${detail.id} · ${detail.category}` : undefined} headerExtra={detail && <div className="flex gap-2"><StatusBadge status={detail.status} /><StatusBadge status={detail.priority} /></div>}>
        {detail && (
          <div className="space-y-4">
            <DetailGrid items={[
              { label: 'Assigned to', value: refs.rmName(detail.rmId) },
              { label: 'Assigned by', value: detail.assignedByName },
              { label: 'Loan', value: detail.loanId ? refs.loanLabel(detail.loanId) : '—', wide: true },
              { label: 'Due date', value: formatDate(detail.dueDate) },
              { label: 'Source', value: detail.source },
              { label: 'Reason', value: detail.reason, wide: true },
              { label: 'Description', value: detail.description, wide: true },
              { label: 'Completed', value: detail.completedAt ? formatDateTime(detail.completedAt) : '—' },
              { label: 'Completion notes', value: detail.completionNotes, wide: true },
            ]} />
            <AuditHistoryTimeline collection="rm_tasks" recordId={detail.id} />
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}

/* --------------------------------- suggested tasks --------------------------------- */
function SuggestModal({ open: isOpen, onClose }: { open: boolean; onClose: () => void }) {
  const data = useRmData();
  const refs = useRefs();
  const act = useAct();
  const today = todayISO();
  const [rm, setRm] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const list = useMemo(() => {
    if (!isOpen) return [];
    const open = data.tasks.filter(isOpenTask);
    return suggestTasks(data, today).filter((s) => !open.some((t) => t.loanId === s.loanId && t.category === s.category) && (!rm || s.rmId === rm));
  }, [isOpen, data, today, rm]);
  const shown = list.slice(0, 60);
  const close = () => { setPicked(new Set()); setRm(''); onClose(); };
  return (
    <Modal
      open={isOpen}
      onClose={close}
      size="xl"
      title="Suggested tasks"
      subtitle="Generated from loan risk, DPD bucket, overdue promises, missing visits and collateral / legal signals"
      footer={
        <>
          <button className="btn btn-secondary" onClick={close}>Close</button>
          <button className="btn btn-primary" disabled={!picked.size} onClick={() => { const chosen = list.filter((s) => picked.has(s.key)); const r = act(() => createTasksFromSuggestions(chosen), 'Tasks created', (x) => `${x.created} task(s) assigned${x.skipped ? ` · ${x.skipped} skipped as duplicates` : ''}`); if (r) close(); }}>
            <ClipboardList size={14} /> Create {picked.size || ''} task(s)
          </button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select className="input w-auto py-1.5 text-xs" value={rm} onChange={(e) => { setRm(e.target.value); setPicked(new Set()); }} aria-label="Recovery Manager">
          <option value="">All Recovery Managers</option>
          {data.rms.filter((r) => r.status === 'Active').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <button className="btn btn-ghost btn-sm" onClick={() => setPicked(new Set(shown.slice(0, 15).map((s) => s.key)))}>Select top 15</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setPicked(new Set())}>Clear</button>
        <span className="ml-auto text-[11px] text-slate-500">{list.length} suggestion(s) · showing {shown.length}, highest priority first</span>
      </div>
      {!shown.length ? (
        <Banner tone="success">No new suggestions – every flagged account already has a matching open task.</Banner>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="w-8 px-3 py-2" /><th className="px-3 py-2">Suggested task</th><th className="px-3 py-2">RM</th><th className="px-3 py-2">Priority</th><th className="px-3 py-2">Due</th><th className="px-3 py-2">Why</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((s) => (
                <tr key={s.key}>
                  <td className="px-3 py-2"><input type="checkbox" className="h-4 w-4 rounded border-slate-300" aria-label={`Select ${s.title}`} checked={picked.has(s.key)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(s.key); else n.delete(s.key); setPicked(n); }} /></td>
                  <td className="px-3 py-2"><div className="font-medium text-slate-800">{s.title}</div><div className="text-[11px] text-slate-500">{refs.loanCustomer(s.loanId)} · {s.category}</div></td>
                  <td className="px-3 py-2">{refs.rmName(s.rmId)}</td>
                  <td className="px-3 py-2"><StatusBadge status={s.priority} /></td>
                  <td className="px-3 py-2">{formatDate(s.dueDate)}</td>
                  <td className="px-3 py-2 text-slate-600">{s.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
