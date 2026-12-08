import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock } from 'lucide-react';
import type { AuditLog, LegalCase, Ptp } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { useRefs } from '../../hooks/useData';
import type { LoanRow, RmActivity } from '../../services/monitoring';
import { formatBDT, formatBDTCompact, formatDate, timeAgo, todayISO } from '../../utils/format';
import { loanDetailsPath } from './links';

export function TableCard({ title, subtitle, to, linkLabel = 'View all', empty, isEmpty, children }: { title: string; subtitle?: string; to?: string; linkLabel?: string; empty: string; isEmpty: boolean; children: ReactNode }) {
  return (
    <div className="card flex flex-col overflow-hidden">
      <div className="chart-card-head flex items-start justify-between gap-2 px-4 pb-3 pt-3.5">
        <div>
          <h3 className="section-title">{title}</h3>
          {subtitle && <p className="mt-0.5 pl-3 text-[11px] text-slate-500">{subtitle}</p>}
        </div>
        {to && <Link to={to} className="shrink-0 rounded-full border border-navy-200 bg-white px-2.5 py-1 text-[11px] font-bold text-navy-700 shadow-sm transition hover:border-navy-400 hover:bg-navy-50">{linkLabel} →</Link>}
      </div>
      {isEmpty ? <p className="py-8 text-center text-xs text-slate-400">{empty}</p> : <div className="overflow-x-auto px-2 py-2">{children}</div>}
    </div>
  );
}

const th = 'px-2 py-1.5 text-left text-[10px] font-bold uppercase tracking-wide text-slate-500';
const td = 'px-2 py-1.5 text-xs text-slate-700';

export function TopOverdueTable({ rows, to }: { rows: LoanRow[]; to: string }) {
  const refs = useRefs();
  return (
    <TableCard title="Top overdue accounts" subtitle="Largest overdue amounts in the selected scope" to={to} empty="No overdue accounts for the selected filters." isEmpty={!rows.length}>
      <table className="w-full min-w-[36rem] table-fixed">
        <colgroup>
          <col style={{ width: '34%' }} />
          <col style={{ width: '22%' }} />
          <col style={{ width: '18%' }} />
          <col style={{ width: '10%' }} />
          <col style={{ width: '16%' }} />
        </colgroup>
        <thead><tr><th className={th}>Account / borrower</th><th className={th}>Branch</th><th className={`${th} text-right`}>Overdue</th><th className={`${th} text-right`}>DPD</th><th className={th}>Class</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.loan.id} className="hover:bg-slate-50">
              <td className={`${td} overflow-hidden`}><Link to={loanDetailsPath(r.loan.id)} className="font-semibold text-navy-700 hover:underline">{r.loan.accountNo}</Link><div className="truncate text-[11px] text-slate-500">{r.customerName}</div></td>
              <td className={`${td} truncate`}>{refs.branchName(r.loan.branchId)}</td>
              <td className={`${td} text-right font-semibold tabular-nums text-red-600`}>{formatBDT(r.overdue)}</td>
              <td className={`${td} text-right tabular-nums`}>{r.dpd}</td>
              <td className={`${td} overflow-hidden`}><StatusBadge status={r.classification} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableCard>
  );
}

export function PriorityTable({ rows }: { rows: { row: LoanRow; score: number; reasons: string[] }[] }) {
  return (
    <TableCard title="High priority recovery accounts" subtitle="Score = ageing + exposure + broken PTPs + contact gap + security shortfall" empty="No accounts at 30+ DPD for the selected filters." isEmpty={!rows.length}>
      <table className="w-full min-w-[36rem] table-fixed">
        <colgroup>
          <col style={{ width: '28%' }} />
          <col style={{ width: '16%' }} />
          <col style={{ width: '38%' }} />
          <col style={{ width: '18%' }} />
        </colgroup>
        <thead><tr><th className={th}>Account / borrower</th><th className={th}>Score</th><th className={th}>Why</th><th className={`${th} text-right`}>Overdue</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(({ row, score, reasons }) => (
            <tr key={row.loan.id} className="hover:bg-slate-50">
              <td className={`${td} overflow-hidden`}><Link to={loanDetailsPath(row.loan.id)} className="font-semibold text-navy-700 hover:underline">{row.loan.accountNo}</Link><div className="truncate text-[11px] text-slate-500">{row.customerName}</div></td>
              <td className={`${td} overflow-hidden`}>
                <div className="flex min-w-0 items-center gap-2">
                  <div className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-slate-100"><div className={`h-full ${score >= 70 ? 'bg-red-500' : score >= 50 ? 'bg-orange-500' : 'bg-amber-400'}`} style={{ width: `${score}%` }} /></div>
                  <span className="font-semibold tabular-nums">{score}</span>
                </div>
              </td>
              <td className={`${td} overflow-hidden`}><div className="flex flex-wrap gap-1">{reasons.slice(0, 3).map((x) => <span key={x} className="rounded bg-slate-100 px-1.5 py-px text-[10px] text-slate-600">{x}</span>)}</div></td>
              <td className={`${td} text-right tabular-nums`}>{formatBDTCompact(row.overdue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableCard>
  );
}

export function PtpTable({ rows }: { rows: Ptp[] }) {
  const refs = useRefs();
  const today = todayISO();
  return (
    <TableCard title="Upcoming PTP dates" subtitle="Pending promises due within 14 days (overdue ones first)" to="/ptp-calls?tab=list&filter=upcoming" empty="No pending promises due in the next 14 days." isEmpty={!rows.length}>
      <ul className="divide-y divide-slate-100">
        {rows.map((p) => (
          <li key={p.id}>
            <Link to={loanDetailsPath(p.loanId, 'ptp')} className="flex items-center gap-3 py-2 hover:bg-slate-50">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-slate-800">{refs.loanCustomer(p.loanId)}</div>
                <div className="text-[11px] text-slate-500">{refs.loanAccount(p.loanId)} · {formatBDT(p.promisedAmount)} · {refs.rmName(p.rmId)}</div>
              </div>
              <div className="text-right">
                <div className={`text-xs font-semibold ${p.promisedDate < today ? 'text-red-600' : 'text-slate-700'}`}>{formatDate(p.promisedDate)}</div>
                {p.promisedDate < today && <span className="text-[10px] text-red-500">Overdue</span>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </TableCard>
  );
}

export function HearingsTable({ rows }: { rows: LegalCase[] }) {
  const refs = useRefs();
  return (
    <TableCard title="Upcoming court hearings" subtitle="Next hearing dates of active cases" to="/legal" empty="No upcoming hearings for the selected filters." isEmpty={!rows.length}>
      <ul className="divide-y divide-slate-100">
        {rows.map((c) => (
          <li key={c.id}>
            <Link to={`/legal/cases/${c.id}`} className="flex items-center gap-3 py-2 hover:bg-slate-50">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700"><CalendarClock size={16} /></span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-slate-800">{c.caseNo} · {refs.loanCustomer(c.loanId)}</div>
                <div className="truncate text-[11px] text-slate-500">{c.court} · {c.stage}</div>
              </div>
              <div className="text-xs font-semibold text-slate-700">{formatDate(c.nextHearingDate)}</div>
            </Link>
          </li>
        ))}
      </ul>
    </TableCard>
  );
}

export function RmActivityTable({ rows }: { rows: RmActivity[] }) {
  const refs = useRefs();
  return (
    <TableCard title="Recent RM activities" subtitle="Recoveries, field visits and calls in the selected period" to="/rm-performance" empty="No RM activity in the selected period." isEmpty={!rows.length}>
      <ul className="divide-y divide-slate-100">
        {rows.map((a) => (
          <li key={`${a.type}-${a.id}`}>
            <Link to={loanDetailsPath(a.loanId, a.type === 'Recovery' ? 'recoveries' : 'ptp')} className="flex items-start gap-2 py-2 hover:bg-slate-50">
              <span className={`mt-0.5 inline-flex shrink-0 rounded px-1.5 py-px text-[10px] font-bold ${a.type === 'Recovery' ? 'bg-emerald-100 text-emerald-700' : a.type === 'Visit' ? 'bg-sky-100 text-sky-700' : 'bg-violet-100 text-violet-700'}`}>{a.type}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] text-slate-800">{refs.rmName(a.rmId)} · {refs.loanAccount(a.loanId)}{a.amount ? ` · ${formatBDT(a.amount)}` : ''}</div>
                <div className="truncate text-[11px] text-slate-500">{a.text} · {refs.loanCustomer(a.loanId)}</div>
              </div>
              <span className="shrink-0 text-[11px] text-slate-400">{timeAgo(a.at)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </TableCard>
  );
}

export function SystemActivityTable({ rows }: { rows: AuditLog[] }) {
  return (
    <TableCard title="Recent system activities" subtitle="Latest audit-log entries" to="/audit-log" linkLabel="Audit log" empty="No system activity in the selected period." isEmpty={!rows.length}>
      <ul className="divide-y divide-slate-100">
        {rows.map((a) => (
          <li key={a.id} className="py-2">
            <div className="flex items-center gap-2">
              <StatusBadge status={a.action === 'CREATE' || a.action === 'APPROVE' || a.action === 'LOGIN' || a.action.startsWith('CBS_IMPORT') && a.action !== 'CBS_IMPORT_REJECTED' ? 'Success' : a.action === 'DELETE' || a.action === 'REJECT' || a.action.includes('FAIL') || a.action.includes('REJECTED') ? 'Failed' : 'Info'} className="!px-1.5" />
              <span className="truncate text-[13px] text-slate-700">{a.description}</span>
            </div>
            <div className="mt-0.5 pl-1 text-[11px] text-slate-400">{a.userName} · {a.module} · {timeAgo(a.timestamp)}</div>
          </li>
        ))}
      </ul>
    </TableCard>
  );
}

