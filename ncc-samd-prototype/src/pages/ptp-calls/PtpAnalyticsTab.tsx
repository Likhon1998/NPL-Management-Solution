import { useMemo, useState } from 'react';
import { StatCard } from '../../components/common/StatCard';
import { BarChartCard, DonutChartCard, LineChartCard, currencyFmt } from '../../components/charts/Charts';
import { DataTable, type Column } from '../../components/tables/DataTable';
import { Banner, KpiGrid, Meter, RmFilterBar, Section, toneForPct, useRmData } from '../../components/rm/ui';
import { computePtpAnalytics, EMPTY_RM_FILTERS, type PtpGroupRow, type RmFilters } from '../../services/rmEngine';
import { formatBDTCompact, formatDate, formatNumber, formatPercent, todayISO } from '../../utils/format';
import { Banknote, CheckCircle2, Handshake, Percent } from 'lucide-react';

type Row = PtpGroupRow & { id: string };

function groupColumns(label: string): Column<Row>[] {
  return [
    { key: 'name', header: label, accessor: (r) => r.name, render: (r) => <span className="font-medium text-navy-800">{r.name}</span> },
    { key: 'total', header: 'Promises', align: 'right', accessor: (r) => r.total },
    { key: 'kept', header: 'Kept', align: 'right', accessor: (r) => r.kept },
    { key: 'broken', header: 'Broken', align: 'right', accessor: (r) => r.broken },
    { key: 'ratio', header: 'Kept ratio', accessor: (r) => r.keptRatio, render: (r) => <div className="w-24"><div className="mb-0.5 text-xs font-semibold">{formatPercent(r.keptRatio, 0)}</div><Meter pct={r.keptRatio} tone={toneForPct(r.keptRatio)} /></div> },
    { key: 'conv', header: 'Conversion', align: 'right', accessor: (r) => r.conversion, render: (r) => formatPercent(r.conversion, 0) },
    { key: 'promised', header: 'Promised (closed)', align: 'right', accessor: (r) => r.promised, render: (r) => formatBDTCompact(r.promised) },
    { key: 'paid', header: 'Paid', align: 'right', accessor: (r) => r.paid, render: (r) => <span className="font-semibold text-emerald-700">{formatBDTCompact(r.paid)}</span> },
    { key: 'real', header: 'Realisation', align: 'right', accessor: (r) => r.realization, render: (r) => formatPercent(r.realization, 0) },
  ];
}

export function PtpAnalyticsTab() {
  const data = useRmData();
  const today = todayISO();
  const [f, setF] = useState<RmFilters>({ ...EMPTY_RM_FILTERS });
  const [dim, setDim] = useState<'byRm' | 'byConfidence' | 'bySentiment' | 'byMode' | 'byBucket'>('byRm');
  const a = useMemo(() => computePtpAnalytics(data, f, today), [data, f, today]);
  const k = a.kpi;
  const dims = [
    { key: 'byRm' as const, label: 'Recovery Manager' },
    { key: 'byConfidence' as const, label: 'Confidence' },
    { key: 'bySentiment' as const, label: 'Sentiment' },
    { key: 'byMode' as const, label: 'Payment mode' },
    { key: 'byBucket' as const, label: 'DPD bucket' },
  ];
  const rows: Row[] = a[dim].map((r) => ({ ...r, id: r.name }));
  const funnelTop = a.funnel[0]?.value || 1;

  return (
    <div>
      <RmFilterBar value={f} onChange={setF} windowLabel={`Promises created ${formatDate(a.window.from)} – ${formatDate(a.window.to)}`} />
      <KpiGrid>
        <StatCard label="Promises obtained" value={formatNumber(k.total)} hint={`${k.closed} closed · ${k.open} open`} icon={Handshake} accent="violet" />
        <StatCard label="PTP kept ratio" value={formatPercent(k.keptRatio, 1)} hint="kept ÷ closed (kept + broken)" icon={CheckCircle2} accent="emerald" />
        <StatCard label="PTP conversion" value={formatPercent(k.conversion, 1)} hint="kept ÷ all obtained" icon={Percent} accent="navy" />
        <StatCard label="Cash realisation" value={formatPercent(k.realization, 1)} hint={`${formatBDTCompact(k.paid)} paid of ${formatBDTCompact(k.promised)}`} icon={Banknote} accent="sky" />
      </KpiGrid>
      <Banner className="mb-4" title="How these ratios are defined">
        Kept ratio counts Kept and Partially Kept against closed promises. Conversion divides kept promises by every promise obtained. Realisation uses only payments that were explicitly recorded, so a promise marked kept without a payment adds to the ratios but not to cash.
      </Banner>
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <LineChartCard title="Kept ratio and conversion trend" subtitle="Percent, last 6 months" data={a.monthly as unknown as Record<string, unknown>[]} xKey="month" series={[{ key: 'keptRatio', label: 'Kept ratio %', color: '#10b981' }, { key: 'conversion', label: 'Conversion %', color: '#173a74' }]} valueFormatter={(v) => `${v}%`} />
        <BarChartCard title="Promises by month" subtitle="Obtained, kept and broken" data={a.monthly as unknown as Record<string, unknown>[]} xKey="month" series={[{ key: 'obtained', label: 'Obtained', color: '#38bdf8' }, { key: 'kept', label: 'Kept', color: '#10b981' }, { key: 'broken', label: 'Broken', color: '#ef4444' }]} />
      </div>
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Section title="Call-to-cash funnel" subtitle="Calls and promises in the period">
          <ul className="space-y-2.5">
            {a.funnel.map((s) => (
              <li key={s.name}>
                <div className="mb-0.5 flex justify-between text-xs"><span className="text-slate-600">{s.name}</span><span className="font-semibold text-navy-800">{formatNumber(s.value)}</span></div>
                <Meter pct={(s.value / funnelTop) * 100} tone="navy" />
              </li>
            ))}
          </ul>
        </Section>
        <DonutChartCard title="Call outcomes" subtitle="Calls in the period" data={a.callOutcomes.filter((c) => c.value > 0).map((c, i) => ({ ...c, color: ['#10b981', '#38bdf8', '#94a3b8', '#ef4444', '#f59e0b', '#8b5cf6'][i % 6] }))} />
        <BarChartCard title="Kept ratio by confidence" subtitle="Does RM confidence predict the outcome?" data={a.byConfidence.map((r) => ({ name: r.name, keptRatio: Math.round(r.keptRatio) })) as unknown as Record<string, unknown>[]} xKey="name" series={[{ key: 'keptRatio', label: 'Kept ratio %', color: '#173a74' }]} valueFormatter={(v) => `${v}%`} />
      </div>
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <BarChartCard title="Promised vs paid by DPD bucket" subtitle="Closed promises" data={a.byBucket as unknown as Record<string, unknown>[]} xKey="name" series={[{ key: 'promised', label: 'Promised', color: '#cbd5e1' }, { key: 'paid', label: 'Paid', color: '#10b981' }]} valueFormatter={currencyFmt} />
        <BarChartCard title="Kept ratio by borrower sentiment" subtitle="Sentiment recorded with the promise" data={a.bySentiment.map((r) => ({ name: r.name, keptRatio: Math.round(r.keptRatio) })) as unknown as Record<string, unknown>[]} xKey="name" series={[{ key: 'keptRatio', label: 'Kept ratio %', color: '#8b5cf6' }]} valueFormatter={(v) => `${v}%`} />
      </div>
      <DataTable
        data={rows}
        columns={groupColumns(dims.find((d) => d.key === dim)!.label)}
        exportName={`ptp_analytics_${dim}`}
        defaultSort={{ key: 'total', dir: 'desc' }}
        header={
          <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
            <h3 className="section-title">Breakdown</h3>
            {dims.map((d) => (
              <button key={d.key} type="button" onClick={() => setDim(d.key)} className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${dim === d.key ? 'border-navy-700 bg-navy-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-navy-400'}`}>{d.label}</button>
            ))}
          </div>
        }
      />
    </div>
  );
}
