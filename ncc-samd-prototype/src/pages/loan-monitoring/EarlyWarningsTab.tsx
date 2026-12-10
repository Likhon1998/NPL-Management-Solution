import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, CheckCheck, CheckCircle2, Eye, Info, RefreshCw, ShieldAlert, Siren, Undo2 } from 'lucide-react';
import type { EarlyWarning } from '../../types';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { cn } from '../../utils/cn';
import { useCollection, useRefs } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { addDays, formatDate, todayISO } from '../../utils/format';
import { EARLY_WARNING_RULES, SEVERITY_ORDER } from '../../services/earlyWarnings';
import { acknowledgeWarning, resolveWarning, runEarlyWarningScan } from '../../services/monitoringOps';
import { loanDetailsPath } from '../../components/monitoring/links';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';

type Mode = 'active' | 'resolved' | 'all';

/** Early Warning Alerts: rule-based alerts raised from DPD, PTP, collateral, contact and exposure data. */
export function EarlyWarningsTab() {
  const warnings = useCollection('early_warnings');
  const refs = useRefs();
  const toast = useToast();
  const stepBack = useStepBack();
  const [mode, setMode] = useState<Mode>('active');
  const [action, setAction] = useState<{ kind: 'ack' | 'resolve'; w: EarlyWarning } | null>(null);
  const [showRules, setShowRules] = useState(false);
  const today = todayISO();

  const active = warnings.filter((w) => w.status !== 'Resolved');
  const stat = (sev: string) => active.filter((w) => w.severity === sev).length;
  const resolvedRecent = warnings.filter((w) => w.status === 'Resolved' && (w.resolvedOn ?? '') >= addDays(today, -30)).length;
  const data = useMemo(() => warnings.filter((w) => (mode === 'all' ? true : mode === 'active' ? w.status !== 'Resolved' : w.status === 'Resolved')), [warnings, mode]);

  const columns: Column<EarlyWarning>[] = [
    { key: 'severity', header: 'Severity', width: '6.75rem', accessor: (w) => SEVERITY_ORDER[w.severity], render: (w) => <StatusBadge status={w.severity} /> },
    { key: 'rule', header: 'Alert', width: '10rem', accessor: (w) => `${w.ruleCode} ${w.ruleName}`, render: (w) => <div className="min-w-0"><div className="truncate font-medium text-slate-800">{w.ruleName}</div><div className="truncate text-[11px] text-slate-400">{w.ruleCode}</div></div> },
    { key: 'account', header: 'Account', width: '8.5rem', accessor: (w) => refs.loanAccount(w.loanId), render: (w) => <Link to={loanDetailsPath(w.loanId)} className="block truncate font-semibold text-navy-700 hover:underline" onClick={(e) => e.stopPropagation()}>{refs.loanAccount(w.loanId)}</Link> },
    { key: 'borrower', header: 'Borrower', width: '10rem', accessor: (w) => refs.loanCustomer(w.loanId), render: (w) => <span className="line-clamp-2 font-medium text-slate-800">{refs.loanCustomer(w.loanId)}</span> },
    { key: 'branch', header: 'Branch', width: '7.5rem', accessor: (w) => refs.branchName(refs.loans.get(w.loanId)?.branchId), render: (w) => <span className="line-clamp-2 text-[11px]">{refs.branchName(refs.loans.get(w.loanId)?.branchId)}</span> },
    { key: 'dpd', header: 'DPD', width: '3.5rem', align: 'right', accessor: (w) => refs.loans.get(w.loanId)?.dpd ?? 0 },
    { key: 'message', header: 'Details', width: '12rem', accessor: (w) => w.message, render: (w) => <span className="line-clamp-2 text-xs text-slate-600">{w.message}</span> },
    { key: 'raised', header: 'Raised', width: '7rem', align: 'right', accessor: (w) => w.raisedOn, render: (w) => formatDate(w.raisedOn) },
    { key: 'status', header: 'Status', width: '6.75rem', accessor: (w) => w.status, render: (w) => <div><StatusBadge status={w.status} />{w.status === 'Acknowledged' && <div className="mt-0.5 truncate text-[10px] text-slate-400">{refs.userName(w.acknowledgedBy)}</div>}</div> },
  ];

  const filters: FilterDef<EarlyWarning>[] = [
    { key: 'severity', label: 'Severity', options: toOptions(['Critical', 'High', 'Medium', 'Low']), accessor: (w) => w.severity },
    { key: 'rule', label: 'Alert type', options: EARLY_WARNING_RULES.map((r) => ({ value: r.code, label: `${r.code} ${r.name}` })), accessor: (w) => w.ruleCode },
    { key: 'status', label: 'Status', options: toOptions(['Open', 'Acknowledged', 'Resolved']), accessor: (w) => w.status },
    { key: 'branch', label: 'Branch', options: [...refs.branches.values()].map((b) => ({ value: b.id, label: b.name })), accessor: (w) => refs.loans.get(w.loanId)?.branchId },
  ];

  const scan = () => {
    const r = runEarlyWarningScan('Manual scan');
    toast.success('Early-warning scan complete', `${r.raised} raised · ${r.resolved} auto-resolved · ${r.updated} refreshed`);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Active alerts" value={active.length} hint={`${new Set(active.map((w) => w.loanId)).size} accounts`} icon={BellRing} accent="navy" />
        <StatCard label="Critical" value={stat('Critical')} hint="Immediate attention" icon={Siren} accent="red" />
        <StatCard label="High" value={stat('High')} hint="Act this week" icon={ShieldAlert} accent="amber" />
        <StatCard label="Acknowledged" value={active.filter((w) => w.status === 'Acknowledged').length} hint="Being handled" icon={CheckCheck} accent="sky" />
        <StatCard label="Resolved (30 days)" value={resolvedRecent} hint="Condition cleared" icon={CheckCircle2} accent="emerald" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5" role="group" aria-label="Alert view">
          {(['active', 'resolved', 'all'] as Mode[]).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={cn('rounded-full border px-3 py-1 text-xs font-medium capitalize transition', mode === m ? 'border-navy-700 bg-navy-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-navy-400')}>{m === 'active' ? 'Active' : m === 'resolved' ? 'Resolved' : 'All'}</button>
          ))}
        </div>
        <button className="btn btn-ghost btn-sm" onClick={() => setShowRules((v) => !v)}><Info size={14} /> {showRules ? 'Hide' : 'Show'} alert rules</button>
      </div>

      {showRules && (
        <div className="card overflow-x-auto p-3">
          <table className="w-full min-w-max">
            <thead><tr><th className="th">Code</th><th className="th">Alert</th><th className="th">Base severity</th><th className="th">Condition</th></tr></thead>
            <tbody>{EARLY_WARNING_RULES.map((r) => <tr key={r.code}><td className="td font-medium">{r.code}</td><td className="td">{r.name}</td><td className="td"><StatusBadge status={r.severity} /></td><td className="td whitespace-normal text-slate-600">{r.description}</td></tr>)}</tbody>
          </table>
        </div>
      )}

      <DataTable<EarlyWarning>
        key={mode}
        data={data}
        columns={columns}
        filters={filters}
        searchPlaceholder="Search account, borrower or alert…"
        searchText={(w) => `${refs.loanAccount(w.loanId)} ${refs.loanCustomer(w.loanId)} ${w.ruleName} ${w.message}`}
        exportName="early_warnings"
        exportModule="Loan Monitoring"
        defaultSort={{ key: 'severity', dir: 'asc' }}
        emptyTitle="No alerts"
        emptyMessage="Nothing to show for this view. Run a scan to re-evaluate the portfolio."
        toolbar={<button className="btn btn-secondary btn-sm" onClick={scan}><RefreshCw size={14} /> Re-scan portfolio</button>}
        actions={(w) => (
          <div className="flex items-center justify-end gap-1">
            <Link to={loanDetailsPath(w.loanId)} className="btn-icon" title="Open loan" aria-label="Open loan"><Eye size={16} /></Link>
            {w.status === 'Open' && <button className="btn btn-secondary btn-sm" onClick={() => setAction({ kind: 'ack', w })}>Acknowledge</button>}
            {w.status !== 'Resolved' && <button className="btn btn-secondary btn-sm" onClick={() => setAction({ kind: 'resolve', w })}>Resolve</button>}
            {describeStepBack('warning', w.id) && (
              <button className="btn btn-ghost btn-sm" title="Step back one stage" onClick={() => void stepBack('warning', w.id, w.ruleName)}>
                <Undo2 size={13} /> Step back
              </button>
            )}
          </div>
        )}
      />

      <FormModal
        open={!!action}
        title={action?.kind === 'ack' ? 'Acknowledge alert' : 'Resolve alert'}
        subtitle={action ? `${action.w.ruleName} · ${refs.loanAccount(action.w.loanId)}` : undefined}
        fields={[{ name: 'remarks', label: 'Remarks', type: 'textarea', required: action?.kind === 'resolve', placeholder: action?.kind === 'ack' ? 'Action planned (optional)' : 'Why is this alert closed?', span: 2 }]}
        defaultValues={{}}
        submitLabel={action?.kind === 'ack' ? 'Acknowledge' : 'Resolve'}
        onClose={() => setAction(null)}
        onSubmit={(v) => {
          if (!action) return;
          const remarks = String(v.remarks ?? '');
          if (action.kind === 'ack') acknowledgeWarning(action.w.id, remarks);
          else resolveWarning(action.w.id, remarks);
          toast.success(action.kind === 'ack' ? 'Alert acknowledged' : 'Alert resolved', refs.loanAccount(action.w.loanId));
          setAction(null);
        }}
      />
    </div>
  );
}

