import { useState } from 'react';
import { AlarmClockOff, ArrowUpCircle, CheckCircle2, MoreVertical, Plus, ScanSearch, ShieldAlert, Siren, Undo2 } from 'lucide-react';
import type { Escalation } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { Banner, KpiGrid, LoanCell, useAct, useConfirm, useRmData } from '../../components/rm/ui';
import { useRefs } from '../../hooks/useData';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { assignEscalation, escalateToHead, raiseEscalation, runEscalationScan, setEscalationStatus } from '../../services/rmOps';
import { ESCALATION_STATUSES, ESCALATION_TYPES, isEscalationOpen } from '../../services/rmEngine';
import { formatDate, todayISO } from '../../utils/format';
import { loanOptions, toOptions, usersWithRole } from '../../utils/options';
import { cn } from '../../utils/cn';

const SEVERITIES = ['Critical', 'High', 'Medium', 'Low'];

export function EscalationsTab() {
  const data = useRmData();
  const refs = useRefs();
  const act = useAct();
  const confirm = useConfirm();
  const stepBack = useStepBack();
  const today = todayISO();
  const [form, setForm] = useState(false);
  const [assign, setAssign] = useState<Escalation | null>(null);
  const [detail, setDetail] = useState<Escalation | null>(null);

  const list = data.escalations;
  const open = list.filter(isEscalationOpen);
  const overdue = (e: Escalation) => isEscalationOpen(e) && e.dueBy < today;
  const month = today.slice(0, 7);

  const columns: Column<Escalation>[] = [
    { key: 'sev', header: 'Severity', accessor: (e) => ['Low', 'Medium', 'High', 'Critical'].indexOf(e.severity), render: (e) => <StatusBadge status={e.severity} /> },
    { key: 'title', header: 'Escalation', accessor: (e) => e.title, render: (e) => <div className="max-w-sm"><div className="font-medium text-slate-800">{e.title}</div><div className="text-[11px] text-slate-500">{e.type} · {e.source}</div></div> },
    { key: 'rm', header: 'Recovery Manager', accessor: (e) => refs.rmName(e.rmId) },
    { key: 'loan', header: 'Loan / borrower', accessor: (e) => refs.loanLabel(e.loanId), render: (e) => (e.loanId ? <LoanCell loanId={e.loanId} /> : <span className="text-slate-400">—</span>) },
    { key: 'owner', header: 'With', accessor: (e) => `${e.level} ${refs.userName(e.supervisorId)}`, render: (e) => <div><div className="text-slate-800">{refs.userName(e.supervisorId)}</div><div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{e.level === 2 ? 'Recovery Head' : 'Supervisor'}</div></div> },
    { key: 'raised', header: 'Raised', accessor: (e) => e.raisedOn, render: (e) => formatDate(e.raisedOn) },
    { key: 'due', header: 'SLA due', accessor: (e) => e.dueBy, render: (e) => <span className={cn(overdue(e) && 'font-semibold text-red-600')}>{formatDate(e.dueBy)}{overdue(e) && ' · breached'}</span> },
    { key: 'status', header: 'Status', render: (e) => <StatusBadge status={e.status} /> },
  ];
  const filters: FilterDef<Escalation>[] = [
    { key: 'status', label: 'Status', options: toOptions(ESCALATION_STATUSES), accessor: (e) => e.status },
    { key: 'sev', label: 'Severity', options: toOptions(SEVERITIES), accessor: (e) => e.severity },
    { key: 'type', label: 'Type', options: toOptions(ESCALATION_TYPES), accessor: (e) => e.type },
    { key: 'rm', label: 'Recovery Manager', options: data.rms.map((r) => ({ value: r.id, label: r.name })), accessor: (e) => e.rmId },
    { key: 'level', label: 'Level', options: [{ value: '1', label: 'Supervisor' }, { value: '2', label: 'Recovery Head' }], accessor: (e) => String(e.level) },
    { key: 'sla', label: 'SLA', options: [{ value: 'breached', label: 'Breached' }], accessor: (e) => (overdue(e) ? 'breached' : undefined) },
    { key: 'source', label: 'Source', options: toOptions(['Auto-detected', 'Manual']), accessor: (e) => e.source },
  ];

  const resolve = async (e: Escalation, status: 'Resolved' | 'Closed (No Action)') => {
    const note = await confirm({ title: status === 'Resolved' ? 'Resolve escalation' : 'Close without action', message: e.title, confirmLabel: status === 'Resolved' ? 'Resolve' : 'Close', remarks: { label: status === 'Resolved' ? 'Resolution' : 'Why is no action needed?', required: true } });
    if (note !== null) act(() => setEscalationStatus(e.id, status, note), status === 'Resolved' ? 'Escalation resolved' : 'Escalation closed');
  };
  const toHead = async (e: Escalation) => {
    const note = await confirm({ title: 'Escalate to Recovery Head', message: `${e.title}. Severity is raised one level and the SLA restarts.`, confirmLabel: 'Escalate', remarks: { label: 'Reason for escalating', required: true } });
    if (note !== null) act(() => escalateToHead(e.id, note), 'Escalated to the Recovery Head');
  };

  return (
    <div>
      <Banner className="mb-4" title="Supervisor escalations">
        Escalations are raised automatically when an RM breaks promises repeatedly, checks in outside the geofence, has overdue tasks, makes no contact with a high-DPD borrower, misses visits, or falls far below target – or manually by a supervisor. Each has an SLA by severity (Critical 1 day, High 2, Medium 4, Low 7).
      </Banner>
      <KpiGrid cols={5}>
        <StatCard label="Open escalations" value={open.length} icon={Siren} accent={open.length ? 'amber' : 'emerald'} hint={`${list.length} in total`} />
        <StatCard label="SLA breached" value={list.filter(overdue).length} icon={AlarmClockOff} accent={list.some(overdue) ? 'red' : 'emerald'} hint="open past due date" />
        <StatCard label="Critical / High open" value={open.filter((e) => e.severity === 'Critical' || e.severity === 'High').length} icon={ShieldAlert} accent="red" />
        <StatCard label="With Recovery Head" value={open.filter((e) => e.level === 2).length} icon={ArrowUpCircle} accent="violet" />
        <StatCard label="Resolved this month" value={list.filter((e) => e.status === 'Resolved' && (e.resolvedOn ?? '').startsWith(month)).length} icon={CheckCircle2} accent="emerald" />
      </KpiGrid>
      <DataTable
        data={list}
        columns={columns}
        filters={filters}
        exportName="supervisor_escalations"
        searchPlaceholder="Search escalation, RM, borrower…"
        searchText={(e) => `${e.title} ${refs.rmName(e.rmId)} ${refs.loanLabel(e.loanId)}`}
        defaultSort={{ key: 'raised', dir: 'desc' }}
        onRowClick={setDetail}
        toolbar={
          <>
            <button className="btn btn-secondary btn-sm" onClick={() => act(() => runEscalationScan(), 'Detection scan finished', (r) => (r.raised ? `${r.raised} new escalation(s) raised` : 'No new issue found'))}><ScanSearch size={14} /> Run detection</button>
            <button className="btn btn-primary btn-sm" onClick={() => setForm(true)}><Plus size={14} /> Raise escalation</button>
          </>
        }
        actions={(e) => (
          <PopoverMenu
            trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label="Escalation actions" onClick={(ev) => { ev.stopPropagation(); toggle(); }}><MoreVertical size={16} /></button>}
            items={[
              { label: 'View details', onClick: () => setDetail(e) },
              { label: 'Acknowledge', hidden: e.status !== 'Open', onClick: () => act(() => setEscalationStatus(e.id, 'Acknowledged'), 'Escalation acknowledged') },
              { label: 'Start work', hidden: e.status !== 'Open' && e.status !== 'Acknowledged', onClick: () => act(() => setEscalationStatus(e.id, 'In Progress'), 'Escalation in progress') },
              { label: 'Assign supervisor', hidden: !isEscalationOpen(e), onClick: () => setAssign(e) },
              { label: 'Escalate to Recovery Head', hidden: !isEscalationOpen(e) || e.level === 2, onClick: () => void toHead(e) },
              { label: 'Resolve', hidden: !isEscalationOpen(e), divider: true, onClick: () => void resolve(e, 'Resolved') },
              { label: 'Close – no action needed', hidden: !isEscalationOpen(e), onClick: () => void resolve(e, 'Closed (No Action)') },
              { label: 'Reopen', hidden: isEscalationOpen(e), onClick: () => act(() => setEscalationStatus(e.id, 'Open'), 'Escalation reopened') },
              { label: 'Step back one stage', icon: <Undo2 size={15} />, hidden: !describeStepBack('escalation', e.id), onClick: () => void stepBack('escalation', e.id, e.title) },
            ]}
          />
        )}
      />

      <FormModal
        open={form}
        title="Raise escalation"
        subtitle="Flag an RM performance or conduct concern to the supervisor"
        size="lg"
        fields={[
          { name: 'rmId', label: 'Recovery Manager', type: 'select', required: true, options: () => data.rms.map((r) => ({ value: r.id, label: r.name })) },
          { name: 'loanId', label: 'Related loan (optional)', type: 'select', options: () => loanOptions() },
          { name: 'type', label: 'Type', type: 'select', required: true, options: toOptions(ESCALATION_TYPES) },
          { name: 'severity', label: 'Severity', type: 'select', required: true, options: toOptions(SEVERITIES), hint: 'Sets the SLA: Critical 1 day · High 2 · Medium 4 · Low 7.' },
          { name: 'title', label: 'Title', type: 'text', required: true, span: 2 },
          { name: 'description', label: 'Description', type: 'textarea', required: true },
          { name: 'supervisorId', label: 'Assign to supervisor', type: 'select', options: () => usersWithRole('Recovery Supervisor', 'Recovery Head'), hint: 'Defaults to the RM’s reporting supervisor.' },
        ]}
        defaultValues={{ severity: 'Medium', type: 'Other' }}
        submitLabel="Raise escalation"
        onClose={() => setForm(false)}
        onSubmit={(v) => { if (act(() => raiseEscalation({ rmId: String(v.rmId), loanId: v.loanId ? String(v.loanId) : undefined, type: v.type as Escalation['type'], severity: v.severity as Escalation['severity'], title: String(v.title), description: String(v.description), supervisorId: v.supervisorId ? String(v.supervisorId) : undefined }), 'Escalation raised', (x) => `Due by ${formatDate(x.dueBy)}`)) setForm(false); }}
      />
      <FormModal
        open={!!assign}
        title="Assign supervisor"
        subtitle={assign?.title}
        fields={[{ name: 'supervisorId', label: 'Supervisor', type: 'select', required: true, span: 2, options: () => usersWithRole('Recovery Supervisor', 'Recovery Head') }]}
        defaultValues={{ supervisorId: assign?.supervisorId }}
        submitLabel="Assign"
        onClose={() => setAssign(null)}
        onSubmit={(v) => { if (assign && act(() => assignEscalation(assign.id, String(v.supervisorId)), 'Supervisor assigned')) setAssign(null); }}
      />
      <DetailDrawer open={!!detail} onClose={() => setDetail(null)} title={detail?.title ?? ''} subtitle={detail ? `${detail.id} · ${detail.type}` : undefined} headerExtra={detail && <div className="flex gap-2"><StatusBadge status={detail.severity} /><StatusBadge status={detail.status} /><StatusBadge status={detail.source} /></div>}>
        {detail && (() => {
          const d = data.escalations.find((x) => x.id === detail.id) ?? detail;
          return (
            <div className="space-y-4">
              <DetailGrid items={[
                { label: 'Recovery Manager', value: refs.rmName(d.rmId) },
                { label: 'Loan', value: d.loanId ? refs.loanLabel(d.loanId) : '—' },
                { label: 'Raised', value: `${formatDate(d.raisedOn)} by ${d.raisedByName}` },
                { label: 'SLA due', value: formatDate(d.dueBy) },
                { label: 'With', value: `${refs.userName(d.supervisorId)} (${d.level === 2 ? 'Recovery Head' : 'Supervisor'})` },
                { label: 'Resolved', value: d.resolvedOn ? `${formatDate(d.resolvedOn)} by ${d.resolvedByName ?? ''}` : '—' },
                { label: 'Description', value: d.description, wide: true },
                { label: 'Resolution', value: d.resolution, wide: true },
              ]} />
              <AuditHistoryTimeline collection="escalations" recordId={d.id} />
            </div>
          );
        })()}
      </DetailDrawer>
    </div>
  );
}
