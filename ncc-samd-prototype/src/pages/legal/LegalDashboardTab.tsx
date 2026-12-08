import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CalendarClock, Coins, FileCheck2, Gavel, Hammer, Search, Stamp, TrendingUp, Wallet } from 'lucide-react';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BarChartCard, DonutChartCard, LineChartCard, currencyFmt } from '../../components/charts/Charts';
import { Banner, KpiGrid, MiniTable, Section } from '../../components/rm/ui';
import { useLegalData, useLegalParams } from '../../hooks/useModuleData';
import { legalDashboard, type CaseSummary } from '../../services/legalEngine';
import { formatBDT, formatBDTCompact, formatDate, todayISO } from '../../utils/format';

type Row = CaseSummary & { id: string };

export function LegalDashboardTab() {
  const d = useLegalData();
  const params = useLegalParams();
  const nav = useNavigate();
  const today = todayISO();
  const db = useMemo(() => legalDashboard(d, today, params), [d, today, params]);
  const k = db.kpi;
  const cols = (daysLabel: string) => [
    { header: 'Case', cell: (s: Row) => <button className="font-medium text-navy-700 hover:underline" onClick={() => nav(`/legal/cases/${s.c.id}`)}>{s.c.caseNo}</button> },
    { header: 'Borrower', cell: (s: Row) => s.customer?.name ?? '—' },
    { header: 'Court', cell: (s: Row) => <span className="text-[11px]">{s.c.court}</span> },
    { header: 'Stage', cell: (s: Row) => <StatusBadge status={s.c.stage} /> },
    { header: daysLabel, cell: (s: Row) => (s.c.nextHearingDate ? formatDate(s.c.nextHearingDate) : '—') },
  ];
  const withId = (l: CaseSummary[]): Row[] => l.map((s) => ({ ...s, id: s.c.id }));
  return (
    <div className="space-y-4">
      {k.overdueHearings > 0 && (
        <Banner tone="warning" title={`${k.overdueHearings} hearing date(s) have passed without an outcome`}>
          Open the case and choose <b>Record hearing update</b> to capture the order and the next date.
        </Banner>
      )}
      <KpiGrid cols={5}>
        <StatCard label="Open cases" value={k.openCases} hint={`${k.onHold} on hold · ${k.closed} closed`} icon={Gavel} accent="violet" onClick={() => nav('/legal?tab=cases')} />
        <StatCard label="Claim in litigation" value={formatBDTCompact(k.claimInLitigation)} hint={`Avg. case age ${k.avgCaseAge} days`} icon={Wallet} accent="navy" />
        <StatCard label="Hearings in next days" value={k.hearingsNext7} hint={k.overdueHearings ? `${k.overdueHearings} past due` : `${params.hearingAlertDays}-day window`} icon={CalendarClock} accent={k.overdueHearings ? 'red' : 'sky'} onClick={() => nav('/legal?tab=diary')} />
        <StatCard label="Accounts to review" value={k.candidates} hint={`Exposure ${formatBDTCompact(k.candidateExposure)}`} icon={Search} accent="amber" onClick={() => nav('/legal?tab=identify')} />
        <StatCard label="Recovered on litigated loans" value={formatBDTCompact(k.recoveredOnLitigated)} hint="Since case filing" icon={TrendingUp} accent="emerald" />
      </KpiGrid>
      <KpiGrid cols={5}>
        <StatCard label="Open auctions" value={k.openAuctions} icon={Hammer} accent="amber" onClick={() => nav('/legal?tab=auctions')} />
        <StatCard label="Open work orders" value={k.woOpen} hint={`Balance payable ${formatBDTCompact(k.woRemaining)}`} icon={FileCheck2} accent="sky" onClick={() => nav('/legal?tab=costs&view=workorders')} />
        <StatCard label="Certificate 33(5) issued" value={k.s335Issued} hint={`${k.s33Pending} 33(5)/33(7) files pending`} icon={Stamp} accent="emerald" onClick={() => nav('/legal?tab=s335')} />
        <StatCard label="Ownership 33(7) vested" value={k.s337Vested} icon={Stamp} accent="emerald" onClick={() => nav('/legal?tab=s337')} />
        <StatCard label="Legal cost paid" value={formatBDTCompact(k.legalCostPaid)} icon={Coins} accent="red" onClick={() => nav('/legal?tab=costs')} />
      </KpiGrid>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <BarChartCard title="Open cases by stage" subtitle="Count of open / on-hold cases" data={db.byStage.map((s) => ({ name: s.stage, count: s.count, claim: s.claim }))} xKey="name" series={[{ key: 'count', label: 'Cases', color: '#173a74' }]} />
        </div>
        <DonutChartCard title="Open cases by type" data={db.byType} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <BarChartCard title="Claim by stage" subtitle="Amount at each stage" data={db.byStage.map((s) => ({ name: s.stage, claim: s.claim }))} xKey="name" valueFormatter={currencyFmt} series={[{ key: 'claim', label: 'Claim', color: '#8b5cf6' }]} />
        <BarChartCard title="Open cases per lawyer" data={db.byLawyer.map((l) => ({ name: l.name.replace('Barrister ', 'B. ').replace('Adv. ', 'A. '), open: l.open }))} xKey="name" series={[{ key: 'open', label: 'Open cases', color: '#38bdf8' }]} />
        <DonutChartCard title="Legal cost by type" valueFormatter={currencyFmt} data={db.costByType} />
      </div>
      <LineChartCard title="Legal cost by month" subtitle="All cost entries by cost date" data={db.costTrend} xKey="month" valueFormatter={currencyFmt} area series={[{ key: 'value', label: 'Cost', color: '#ef4444' }]} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Section title="Upcoming hearings" subtitle="Next scheduled dates of open cases">
          <MiniTable rows={withId(db.upcoming)} cols={cols('Hearing')} empty="No upcoming hearings." />
        </Section>
        <Section title="Hearing outcome overdue" subtitle="Date has passed – outcome not recorded" action={db.overdue.length ? <AlertTriangle size={16} className="text-red-500" /> : undefined}>
          <MiniTable rows={withId(db.overdue)} cols={cols('Was due')} empty="Every past hearing has an outcome." />
        </Section>
      </div>
      {db.stuck.length > 0 && (
        <Section title="Cases with no next hearing date" subtitle="Open cases beyond the notice stage that have nothing scheduled">
          <MiniTable rows={withId(db.stuck)} cols={[...cols('Next hearing').slice(0, 4), { header: 'Claim', cell: (s: Row) => formatBDT(s.c.claimAmount), right: true }]} empty="" />
        </Section>
      )}
    </div>
  );
}
