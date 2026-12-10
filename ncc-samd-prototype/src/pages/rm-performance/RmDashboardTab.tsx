import { useMemo, useState } from 'react';
import { Activity, AlarmClock, Banknote, CalendarCheck, CalendarClock, CheckCircle2, Footprints, Gauge, Handshake, Layers, PhoneCall, Target, ThumbsDown, ThumbsUp, Wallet, TrendingDown } from 'lucide-react';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DataTable, type Column } from '../../components/tables/DataTable';
import { BarChartCard, DonutChartCard, currencyFmt } from '../../components/charts/Charts';
import { KpiGrid, Meter, RmFilterBar, toneForPct, useRmData } from '../../components/rm/ui';
import { computeRmDashboard, EMPTY_RM_FILTERS, type RmFilters, type RmMetrics } from '../../services/rmEngine';
import type { RecoveryManager } from '../../types';
import { formatBDT, formatBDTCompact, formatDate, formatEID, formatNumber, formatPercent, todayISO } from '../../utils/format';
import { useRefs } from '../../hooks/useData';
import { RmProfileDrawer } from './RmProfile';
import { SupervisorLiveAlerts } from '../../components/rm/SupervisorLiveAlerts';
import { DayWisePtpReminder } from '../../components/rm/DayWisePtpReminder';
import { useNavigate } from 'react-router-dom';

type Row = RmMetrics & { rm: RecoveryManager; id: string };

export function RmDashboardTab() {
  const data = useRmData();
  const refs = useRefs();
  const nav = useNavigate();
  const [f, setF] = useState<RmFilters>({ ...EMPTY_RM_FILTERS });
  const [open, setOpen] = useState<string | null>(null);
  const today = todayISO();
  const dash = useMemo(() => computeRmDashboard(data, f, today), [data, f, today]);
  const t = dash.total;
  const rows: Row[] = dash.rows.map((r) => ({ ...r, id: r.rm.id }));

  const columns: Column<Row>[] = [
    { key: 'rm', header: 'Recovery Manager', accessor: (r) => r.rm.name, render: (r) => <div><div className="font-medium text-navy-800">{r.rm.name}</div><div className="text-[11px] text-slate-500">{formatEID(r.rm.employeeId)} · {refs.branchName(r.rm.branchId)}</div></div> },
    { key: 'assigned', header: 'Loans', align: 'right', accessor: (r) => r.assignedLoans },
    { key: 'outstanding', header: 'Outstanding', align: 'right', accessor: (r) => r.outstanding, render: (r) => formatBDTCompact(r.outstanding) },
    { key: 'overdue', header: 'Overdue', align: 'right', accessor: (r) => r.overdue, render: (r) => formatBDTCompact(r.overdue) },
    { key: 'recovery', header: 'Recovered', align: 'right', accessor: (r) => r.recovery, render: (r) => <span className="font-semibold text-emerald-700">{formatBDTCompact(r.recovery)}</span> },
    { key: 'target', header: 'Target', align: 'right', accessor: (r) => r.target, render: (r) => formatBDTCompact(r.target) },
    { key: 'pct', header: 'Recovery %', accessor: (r) => r.recoveryPct, render: (r) => <div className="w-24"><div className="mb-0.5 text-xs font-semibold">{formatPercent(r.recoveryPct, 0)}</div><Meter pct={r.recoveryPct} tone={toneForPct(r.recoveryPct)} /></div> },
    { key: 'ptp', header: 'PTP obt/kept/brk', align: 'center', accessor: (r) => r.ptpObtained, render: (r) => `${r.ptpObtained} / ${r.ptpKept} / ${r.ptpBroken}` },
    { key: 'conv', header: 'PTP conv.', align: 'right', accessor: (r) => r.ptpConversion, render: (r) => formatPercent(r.ptpConversion, 0) },
    { key: 'visits', header: 'Visits done/sched.', align: 'center', accessor: (r) => r.visitsScheduled, render: (r) => `${r.visitsCompleted} / ${r.visitsScheduled}` },
    { key: 'adh', header: 'Visit adh.', align: 'right', accessor: (r) => r.visitAdherence, render: (r) => formatPercent(r.visitAdherence, 0) },
    { key: 'contact', header: 'Contact', align: 'right', accessor: (r) => r.contactRatio, render: (r) => formatPercent(r.contactRatio, 0) },
    { key: 'fu', header: 'Follow-ups due', align: 'right', accessor: (r) => r.followUpsDue, render: (r) => <span className={r.followUpsDue ? 'font-semibold text-amber-700' : ''}>{r.followUpsDue}</span> },
    { key: 'score', header: 'Score', align: 'right', accessor: (r) => r.score, render: (r) => <span className="rounded-md bg-navy-50 px-1.5 py-0.5 font-bold text-navy-800">{r.score}</span> },
  ];

  const byRm = [...rows].sort((a, b) => b.recoveryPct - a.recoveryPct).map((r) => ({ name: r.rm.name.split(' ').slice(0, 2).join(' '), pct: Math.round(r.recoveryPct) }));
  const ptpDonut = [
    { name: 'Kept', value: t.ptpKept, color: '#10b981' },
    { name: 'Broken', value: t.ptpBroken, color: '#ef4444' },
    { name: 'Open', value: t.ptpOpen, color: '#38bdf8' },
  ].filter((s) => s.value > 0);

  return (
    <div>
      <DayWisePtpReminder />
      <SupervisorLiveAlerts />
      <RmFilterBar value={f} onChange={setF} windowLabel={`${formatDate(dash.window.from)} – ${formatDate(dash.window.to)} · ${dash.rms.length} RM(s)`} />
      <KpiGrid>
        <StatCard label="Assigned loan portfolio" value={formatNumber(t.assignedLoans)} hint={`${t.nplAccounts} NPL accounts`} icon={Layers} onClick={() => nav('/loan-monitoring?tab=accounts')} />
        <StatCard label="Total outstanding assigned" value={formatBDTCompact(t.outstanding)} hint={formatBDT(t.outstanding)} icon={Wallet} accent="sky" onClick={() => nav('/loan-monitoring?tab=accounts')} />
        <StatCard label="Total overdue assigned" value={formatBDTCompact(t.overdue)} hint={formatBDT(t.overdue)} icon={TrendingDown} accent="red" onClick={() => nav('/loan-monitoring?tab=accounts&view=overdue')} />
        <StatCard label="Recovery amount" value={formatBDTCompact(t.recovery)} hint={`${formatNumber(t.recoveryCount)} receipts · target ${formatBDTCompact(t.target)}`} icon={Banknote} accent="emerald" onClick={() => nav('/rm-performance?tab=recoveries')} />
        <StatCard label="Follow-ups due" value={formatNumber(t.followUpsDue)} hint={`${t.followUps.tasks} tasks · ${t.followUps.calls} calls · ${t.followUps.ptps} PTPs`} icon={AlarmClock} accent="amber" onClick={() => nav('/rm-performance?tab=tasks&filter=overdue')} />
        <StatCard label="PTP obtained" value={formatNumber(t.ptpObtained)} hint={`${formatBDTCompact(t.ptpPromised)} promised`} icon={Handshake} accent="violet" onClick={() => nav('/ptp-calls?tab=list')} />
        <StatCard label="PTP kept" value={formatNumber(t.ptpKept)} hint={`kept ratio ${formatPercent(t.ptpKeptRatio, 0)}`} icon={ThumbsUp} accent="emerald" onClick={() => nav('/ptp-calls?tab=list&filter=kept')} />
        <StatCard label="PTP broken" value={formatNumber(t.ptpBroken)} hint={`${t.ptpOpen} still open`} icon={ThumbsDown} accent="red" onClick={() => nav('/ptp-calls?tab=list&filter=broken')} />
        <StatCard label="Visits scheduled" value={formatNumber(t.visitsScheduled)} hint={`${t.visitsDue} were due by today`} icon={CalendarClock} accent="sky" onClick={() => nav('/rm-performance?tab=visits')} />
        <StatCard label="Visits completed" value={formatNumber(t.visitsCompleted)} hint={`${t.visitsFlagged} flagged outside radius`} icon={Footprints} accent="emerald" onClick={() => nav('/rm-performance?tab=visits&view=history')} />
        <StatCard label="Recovery percentage" value={formatPercent(t.recoveryPct, 1)} hint="recovered ÷ prorated target" icon={Target} accent={t.recoveryPct >= 90 ? 'emerald' : t.recoveryPct >= 60 ? 'amber' : 'red'} onClick={() => nav('/rm-performance?tab=recoveries')} />
        <StatCard label="Contact ratio" value={formatPercent(t.contactRatio, 1)} hint={`${t.callsConnected} of ${t.callsMade} calls reached the borrower`} icon={PhoneCall} accent="sky" onClick={() => nav('/ptp-calls?tab=history')} />
        <StatCard label="Visit adherence" value={formatPercent(t.visitAdherence, 1)} hint="completed ÷ due visits" icon={CalendarCheck} accent="navy" onClick={() => nav('/rm-performance?tab=visits')} />
        <StatCard label="PTP conversion ratio" value={formatPercent(t.ptpConversion, 1)} hint="kept ÷ promises obtained" icon={CheckCircle2} accent="violet" onClick={() => nav('/ptp-calls?tab=analytics')} />
        <StatCard label="Open tasks" value={formatNumber(t.tasksOpen)} hint={`${t.tasksOverdue} overdue`} icon={Activity} accent={t.tasksOverdue ? 'amber' : 'navy'} onClick={() => nav(t.tasksOverdue ? '/rm-performance?tab=tasks&filter=overdue' : '/rm-performance?tab=tasks')} />
        <StatCard label="Average RM score" value={rows.length ? Math.round(rows.reduce((s, r) => s + r.score, 0) / rows.length) : 0} hint="weighted scorecard 0-100" icon={Gauge} accent="navy" onClick={() => nav('/rm-performance?tab=directory')} />
      </KpiGrid>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <BarChartCard title="Recovery vs target" subtitle="Last 6 months, selected RMs" data={dash.monthly as unknown as Record<string, unknown>[]} xKey="month" series={[{ key: 'recovered', label: 'Recovered', color: '#10b981' }, { key: 'target', label: 'Target', color: '#cbd5e1' }]} valueFormatter={currencyFmt} />
        </div>
        <DonutChartCard title="PTP outcome" subtitle="Promises obtained in the period" data={ptpDonut} />
      </div>
      <div className="mb-4">
        <BarChartCard title="Recovery % by Recovery Manager" subtitle="Recovered ÷ prorated target (100 = target met)" data={byRm} xKey="name" series={[{ key: 'pct', label: 'Recovery %', color: '#173a74' }]} height={300} valueFormatter={(v) => `${v}%`} />
      </div>

      <DataTable
        data={rows}
        columns={columns}
        exportName="rm_scorecard"
        searchPlaceholder="Search Recovery Manager…"
        searchText={(r) => `${r.rm.name} ${formatEID(r.rm.employeeId)}`}
        onRowClick={(r) => setOpen(r.rm.id)}
        defaultSort={{ key: 'score', dir: 'desc' }}
        header={<div className="flex flex-wrap items-center gap-2 px-4 pt-3"><h3 className="section-title">Recovery Manager scorecard</h3><StatusBadge status="Active" /><span className="text-[11px] text-slate-500">Click a row for the full RM profile. Score = 50% recovery % + 20% PTP kept ratio + 15% visit adherence + 15% contact ratio.</span></div>}
      />
      <RmProfileDrawer rmId={open} from={f.from} to={f.to} onClose={() => setOpen(null)} />
    </div>
  );
}
