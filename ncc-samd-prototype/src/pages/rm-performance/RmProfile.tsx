import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { StatusBadge } from '../../components/common/StatusBadge';
import { KV, LoanCell, Meter, MiniTable, SubTabs, toneForPct, useRmData } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useCanAccessRm } from '../../hooks/useDataScope';
import { computeRmMetrics, isLiveLoan, isOpenPtp, isOpenTask, resolveWindow } from '../../services/rmEngine';
import { displayEID, formatBDT, formatDate, formatDateTime, formatPercent, todayISO } from '../../utils/format';
import { getBank } from '../../theme/bankTheme';

type Part = 'portfolio' | 'activity' | 'incentive' | 'allocation';

/** Full profile of one Recovery Manager: scorecard, portfolio, activity, incentives and allocation history. */
export function RmProfileDrawer({ rmId, from = '', to = '', onClose }: { rmId: string | null; from?: string; to?: string; onClose: () => void }) {
  const data = useRmData();
  const refs = useRefs();
  const nav = useNavigate();
  const allowed = useCanAccessRm(rmId ?? undefined);
  const [part, setPart] = useState<Part>('portfolio');
  const today = todayISO();
  const rm = rmId && allowed ? data.rms.find((r) => r.id === rmId) : undefined;
  const win = resolveWindow({ from, to }, today);
  const m = useMemo(() => (rm ? computeRmMetrics(data, [rm], win.from, win.to, today, rm.id) : undefined), [data, rm, win.from, win.to, today]);
  if (!rm || !m) return null;
  const loans = data.loans.filter((l) => l.rmId === rm.id && isLiveLoan(l)).sort((a, b) => b.overdue - a.overdue);
  const tasks = data.tasks.filter((t) => t.rmId === rm.id && isOpenTask(t)).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1));
  const ptps = data.ptps.filter((p) => p.rmId === rm.id && isOpenPtp(p)).sort((a, b) => (a.promisedDate < b.promisedDate ? -1 : 1));
  const visits = data.visits.filter((v) => v.rmId === rm.id && v.status === 'Planned').sort((a, b) => (a.visitDate < b.visitDate ? -1 : 1));
  const allocs = data.allocations.filter((a) => a.toRmId === rm.id || a.fromRmId === rm.id).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 12);
  return (
    <DetailDrawer
      open
      width="xl"
      onClose={onClose}
      title={rm.name}
      subtitle={`${displayEID(rm.employeeId, getBank())} · ${rm.designation} · ${refs.branchName(rm.branchId)} · ${refs.regionName(rm.regionId)}`}
      headerExtra={<div className="flex items-center gap-2"><StatusBadge status={rm.status} /><span className="text-[11px] text-slate-500">Performance score <b className="text-navy-800">{m.score}</b>/100 · {formatDate(win.from)} – {formatDate(win.to)}</span></div>}
      footer={
        <>
          <button className="btn btn-secondary" onClick={() => window.print()}><Printer size={14} /> Print</button>
          <button className="btn btn-secondary" onClick={() => nav(`/rm-performance?tab=allocation&rm=${rm.id}`)}>Allocate accounts</button>
          <button className="btn btn-secondary" onClick={() => nav(`/rm-performance?tab=tasks&rm=${rm.id}`)}>View tasks</button>
          <button className="btn btn-primary" onClick={onClose}>Close</button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Recovery</div>
            <KV label="Recovered">{formatBDT(m.recovery)}</KV>
            <KV label="Target (prorated)">{formatBDT(m.target)}</KV>
            <div className="py-1"><Meter pct={m.recoveryPct} tone={toneForPct(m.recoveryPct)} /></div>
            <KV label="Recovery %">{formatPercent(m.recoveryPct, 1)}</KV>
            <KV label="Portfolio">{m.assignedLoans} loans · {formatBDT(m.outstanding)}</KV>
            <KV label="Overdue assigned">{formatBDT(m.overdue)}</KV>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Activity</div>
            <KV label="PTP obtained / kept / broken">{m.ptpObtained} / {m.ptpKept} / {m.ptpBroken}</KV>
            <KV label="PTP conversion">{formatPercent(m.ptpConversion, 1)}</KV>
            <KV label="Visits completed / scheduled">{m.visitsCompleted} / {m.visitsScheduled}</KV>
            <KV label="Visit adherence">{formatPercent(m.visitAdherence, 1)}</KV>
            <KV label="Calls made · contact ratio">{m.callsMade} · {formatPercent(m.contactRatio, 1)}</KV>
            <KV label="Open tasks · overdue">{m.tasksOpen} · <span className={m.tasksOverdue ? 'text-red-600' : ''}>{m.tasksOverdue}</span></KV>
          </div>
        </div>
        <DetailGrid
          items={[
            { label: 'Mobile', value: rm.phone },
            { label: 'Email', value: rm.email },
            { label: 'Supervisor', value: refs.userName(rm.supervisorId) },
            { label: 'Zone', value: rm.zone },
            { label: 'Joined', value: formatDate(rm.joinDate) },
            { label: 'Monthly target', value: formatBDT(rm.monthlyTarget) },
          ]}
        />
        <SubTabs<Part> tabs={[{ key: 'portfolio', label: 'Portfolio' }, { key: 'activity', label: 'Open work' }, { key: 'incentive', label: 'Incentives' }, { key: 'allocation', label: 'Allocation history' }]} active={part} onChange={setPart} />
        {part === 'portfolio' && (
          <MiniTable
            rows={loans.slice(0, 15)}
            empty="No live loans are assigned to this RM."
            cols={[
              { header: 'Loan / borrower', cell: (l) => <LoanCell loanId={l.id} /> },
              { header: 'DPD', cell: (l) => l.dpd, right: true },
              { header: 'Class', cell: (l) => <StatusBadge status={l.classification} /> },
              { header: 'Overdue', cell: (l) => formatBDT(l.overdue), right: true },
            ]}
          />
        )}
        {part === 'activity' && (
          <div className="space-y-3">
            <div>
              <h4 className="section-title mb-1.5">Open tasks ({tasks.length})</h4>
              <MiniTable rows={tasks.slice(0, 6)} empty="No open tasks." cols={[{ header: 'Task', cell: (t) => t.title }, { header: 'Priority', cell: (t) => <StatusBadge status={t.priority} /> }, { header: 'Due', cell: (t) => <span className={t.dueDate < today ? 'font-semibold text-red-600' : ''}>{formatDate(t.dueDate)}</span> }]} />
            </div>
            <div>
              <h4 className="section-title mb-1.5">Pending promises ({ptps.length})</h4>
              <MiniTable rows={ptps.slice(0, 6)} empty="No pending promises." cols={[{ header: 'Loan', cell: (p) => <LoanCell loanId={p.loanId} /> }, { header: 'Expected', cell: (p) => formatDate(p.promisedDate) }, { header: 'Amount', cell: (p) => formatBDT(p.promisedAmount), right: true }]} />
            </div>
            <div>
              <h4 className="section-title mb-1.5">Planned visits ({visits.length})</h4>
              <MiniTable rows={visits.slice(0, 6)} empty="No planned visits." cols={[{ header: 'Loan', cell: (v) => <LoanCell loanId={v.loanId} /> }, { header: 'When', cell: (v) => `${formatDate(v.visitDate)} ${v.visitTime ?? ''}` }, { header: 'Purpose', cell: (v) => v.purpose }]} />
            </div>
          </div>
        )}
        {part === 'incentive' && <RmIncentives rmId={rm.id} />}
        {part === 'allocation' && (
          <MiniTable
            rows={allocs}
            empty="No allocation history for this RM."
            cols={[
              { header: 'When', cell: (a) => formatDateTime(a.createdAt) },
              { header: 'Loan', cell: (a) => <LoanCell loanId={a.loanId} /> },
              { header: 'Direction', cell: (a) => (a.toRmId === rm.id ? <span className="text-emerald-700">Received</span> : <span className="text-amber-700">Moved away</span>) },
              { header: 'Method', cell: (a) => <StatusBadge status={a.method} /> },
            ]}
          />
        )}
      </div>
    </DetailDrawer>
  );
}

function RmIncentives({ rmId }: { rmId: string }) {
  const incentives = useCollection('incentives').filter((i) => i.rmId === rmId).sort((a, b) => (a.period < b.period ? 1 : -1));
  return (
    <div className="space-y-2">
      <p className="text-[11px] text-slate-500">Incentives use configurable rates – a prototype assumption.</p>
      <MiniTable rows={incentives} empty="No incentive has been calculated for this RM." cols={[{ header: 'Period', cell: (i) => i.period }, { header: 'Recovery', cell: (i) => formatBDT(i.recoveryAmount), right: true }, { header: 'Incentive', cell: (i) => formatBDT(i.incentiveAmount), right: true }, { header: 'Status', cell: (i) => <StatusBadge status={i.status} /> }]} />
    </div>
  );
}
