import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Brain, CheckCircle2, Eye, MessageSquare, RefreshCw, Send, Sparkles } from 'lucide-react';
import type { RepaymentScore } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DetailDrawer } from '../../components/modals/DetailDrawer';
import { Banner, KV, Meter, toneForPct, useAct } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { generateAllRepaymentScores, queueSimulatedAiSms } from '../../services/botOps';
import { formatBDT, formatDateTime } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';

export function RepaymentProbabilityTab() {
  const scores = useCollection('repayment_scores');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const refs = useRefs();
  const act = useAct();

  const [selected, setSelected] = useState<RepaymentScore | null>(null);
  const [smsLang, setSmsLang] = useState<'Bangla' | 'English'>('Bangla');
  const [smsDraft, setSmsDraft] = useState('');

  const loanMap = useMemo(() => new Map(loans.map((l) => [l.id, l])), [loans]);
  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const highCount = scores.filter((s) => s.band === 'High').length;
  const medCount = scores.filter((s) => s.band === 'Medium').length;
  const lowCount = scores.filter((s) => s.band === 'Low').length;
  const avgProb = scores.length ? Math.round(scores.reduce((s, r) => s + r.probabilityPct, 0) / scores.length) : 0;

  const openInspector = (s: RepaymentScore, lang: 'Bangla' | 'English' = 'Bangla') => {
    setSelected(s);
    setSmsLang(lang);
    setSmsDraft(lang === 'Bangla' ? s.suggestedSmsBn : s.suggestedSmsEn);
  };

  const switchSmsLang = (lang: 'Bangla' | 'English') => {
    setSmsLang(lang);
    if (selected) {
      setSmsDraft(lang === 'Bangla' ? selected.suggestedSmsBn : selected.suggestedSmsEn);
    }
  };

  const regenerate = () => {
    act(
      () => generateAllRepaymentScores(),
      'Simulated repayment probabilities regenerated',
      (r) => `${r.count} live overdue loans scored (${r.high} High · ${r.medium} Med · ${r.low} Low)`,
    );
  };

  const sendSimulatedSms = () => {
    if (!selected) return;
    act(
      () => queueSimulatedAiSms(selected.loanId, smsLang, smsDraft),
      `Simulated ${smsLang} AI SMS logged (no real SMS sent)`,
    );
  };

  const columns: Column<RepaymentScore>[] = [
    {
      key: 'probabilityPct',
      header: 'Repayment Prob. (Sim.)',
      accessor: (s) => s.probabilityPct,
      render: (s) => (
        <div className="min-w-[130px] space-y-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold tabular-nums text-navy-900">{s.probabilityPct}%</span>
            <StatusBadge status={s.band} />
          </div>
          <Meter pct={s.probabilityPct} tone={toneForPct(s.probabilityPct)} />
        </div>
      ),
    },
    {
      key: 'loan',
      header: 'Loan / Borrower',
      accessor: (s) => {
        const l = loanMap.get(s.loanId);
        const c = custMap.get(s.customerId);
        return `${l?.accountNo ?? s.loanId} ${c?.name ?? ''} ${c?.cif ?? ''}`;
      },
      render: (s) => {
        const l = loanMap.get(s.loanId);
        const c = custMap.get(s.customerId);
        return (
          <div>
            <Link to={`/loan-monitoring/loans/${s.loanId}`} className="font-medium text-navy-800 hover:underline" onClick={(e) => e.stopPropagation()}>
              {l?.accountNo ?? s.loanId}
            </Link>
            <div className="text-[11px] text-slate-500">
              {c?.name} · {c?.cif} · {c?.borrowerType}
            </div>
          </div>
        );
      },
    },
    {
      key: 'overdue',
      header: 'Overdue / DPD',
      align: 'right',
      accessor: (s) => loanMap.get(s.loanId)?.overdue ?? 0,
      render: (s) => {
        const l = loanMap.get(s.loanId);
        return (
          <div className="text-right">
            <div className="font-medium tabular-nums">{formatBDT(l?.overdue ?? 0)}</div>
            <div className="text-[11px] text-slate-500">{s.behaviorIndicators.dpd} DPD</div>
          </div>
        );
      },
    },
    {
      key: 'behavior',
      header: 'Borrower Behavior Indicators',
      accessor: (s) => `${s.behaviorIndicators.recentSentiment} ${s.behaviorIndicators.brokenPtps} ${s.behaviorIndicators.contactRatePct}`,
      render: (s) => {
        const b = s.behaviorIndicators;
        return (
          <div className="space-y-0.5 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge status={b.recentSentiment} />
              <span>Kept: <b>{b.keptRatioPct}%</b></span>
              <span>Broken: <b className={b.brokenPtps > 0 ? 'text-red-600' : ''}>{b.brokenPtps}</b></span>
            </div>
            <div>
              Contact: <b>{b.contactRatePct}%</b> · BOT Answer: <b>{b.botAnswerRatePct}%</b> · Last Pay:{' '}
              {b.daysSinceLastPayment !== undefined ? `${b.daysSinceLastPayment}d ago` : 'None'}
            </div>
          </div>
        );
      },
    },
    {
      key: 'recommendedChannel',
      header: 'AI Recommended',
      accessor: (s) => s.recommendedChannel,
      render: (s) => <StatusBadge status={s.recommendedChannel} />,
    },
  ];

  const filters: FilterDef<RepaymentScore>[] = [
    { key: 'band', label: 'Probability Band', options: toOptions(['High', 'Medium', 'Low']), accessor: (s) => s.band },
    { key: 'channel', label: 'Recommended', options: toOptions(['SMS', 'BOT Call', 'RM Follow-up']), accessor: (s) => s.recommendedChannel },
    {
      key: 'segment',
      label: 'Segment',
      options: toOptions(['Corporate', 'SME', 'Retail', 'Cards']),
      accessor: (s) => custMap.get(s.customerId)?.borrowerType,
    },
    assignedRmFilter(refs.rms.values(), (s) => loanMap.get(s.loanId)?.rmId),
  ];

  return (
    <div className="space-y-4">
      <Banner
        tone="info"
        title="Simulated Repayment Probability & AI-Driven SMS Suggestions"
        action={
          <button className="btn btn-primary btn-sm" onClick={regenerate}>
            <RefreshCw size={14} /> Generate simulated probabilities
          </button>
        }
      >
        Scores (0–100%), borrower behavior indicators, and tailored Bangla/English SMS suggestions are generated from transparent rule-based logic on DPD, PTP history, call contactability, payment recency, and sentiment. Queuing a suggested SMS records a simulated entry only — no real SMS is sent.
      </Banner>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Average repayment prob." value={`${avgProb}%`} hint={`${scores.length} overdue accounts scored`} icon={Brain} accent="navy" />
        <StatCard label="High probability (≥68%)" value={highCount} hint="Favourable cure outlook" icon={CheckCircle2} accent="emerald" />
        <StatCard label="Medium probability (40–67%)" value={medCount} hint="Responsive to reminders / restructuring" icon={Activity} accent="amber" />
        <StatCard label="Low probability (<40%)" value={lowCount} hint="Prioritise RM escalation / legal review" icon={Sparkles} accent="red" />
      </div>

      <DataTable<RepaymentScore>
        data={scores}
        columns={columns}
        filters={filters}
        exportName="simulated_repayment_probabilities"
        exportModule="AI BOT & Notifications"
        defaultSort={{ key: 'probabilityPct', dir: 'desc' }}
        searchPlaceholder="Search by loan account, borrower or CIF…"
        onRowClick={(s) => openInspector(s, 'Bangla')}
        toolbar={
          <button className="btn btn-secondary btn-sm" onClick={regenerate}>
            <RefreshCw size={14} /> Re-calculate scores
          </button>
        }
        actions={(s) => (
          <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <button className="btn btn-secondary btn-sm" onClick={() => openInspector(s, 'Bangla')}>
              <MessageSquare size={13} /> AI SMS
            </button>
            <button className="btn-icon" title="Inspect behavior" onClick={() => openInspector(s, 'English')}>
              <Eye size={15} />
            </button>
          </div>
        )}
      />

      <DetailDrawer
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `Repayment Probability — ${refs.loanAccount(selected.loanId)}` : ''}
        subtitle={selected ? `${custMap.get(selected.customerId)?.name ?? ''} (${custMap.get(selected.customerId)?.cif ?? ''}) · Simulated Analysis` : ''}
        width="lg"
        footer={
          selected && (
            <div className="flex items-center justify-between w-full">
              <span className="text-[11px] text-amber-700">Simulated SMS only — no real message is sent.</span>
              <button className="btn btn-primary btn-sm" onClick={sendSimulatedSms}>
                <Send size={13} /> Queue simulated {smsLang} SMS
              </button>
            </div>
          )
        }
      >
        {selected && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">Probability (Sim.)</div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-xl font-bold text-navy-900">{selected.probabilityPct}%</span>
                  <StatusBadge status={selected.band} />
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">Recommended channel</div>
                <div className="mt-1.5"><StatusBadge status={selected.recommendedChannel} /></div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">Generated at</div>
                <div className="mt-1 text-xs font-medium text-slate-700">{formatDateTime(selected.generatedAt)}</div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3">
              <h4 className="section-title mb-2">Borrower behavior indicators</h4>
              <div className="grid grid-cols-2 gap-x-6">
                <KV label="DPD" value={`${selected.behaviorIndicators.dpd} days`} />
                <KV label="Overdue / Outstanding" value={`${selected.behaviorIndicators.overdueRatioPct}%`} />
                <KV label="PTP Kept Ratio" value={`${selected.behaviorIndicators.keptRatioPct}%`} />
                <KV label="Broken PTP Count" value={selected.behaviorIndicators.brokenPtps} />
                <KV label="Call Contact Rate" value={`${selected.behaviorIndicators.contactRatePct}%`} />
                <KV label="BOT Call Answer Rate" value={`${selected.behaviorIndicators.botAnswerRatePct}%`} />
                <KV
                  label="Days Since Last Payment"
                  value={selected.behaviorIndicators.daysSinceLastPayment !== undefined ? `${selected.behaviorIndicators.daysSinceLastPayment} days` : 'No recent payment'}
                />
                <KV label="Recent Sentiment" value={<StatusBadge status={selected.behaviorIndicators.recentSentiment} />} />
                <KV label="Active Legal Case" value={selected.behaviorIndicators.hasOpenLegalCase ? 'Yes' : 'No'} />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3">
              <h4 className="section-title mb-1.5">Key probability drivers</h4>
              <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600">
                {selected.drivers.length > 0 ? selected.drivers.map((d) => <li key={d}>{d}</li>) : <li>Baseline portfolio profile.</li>}
              </ul>
            </div>

            <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="section-title text-sky-900">AI-driven SMS suggestion (Simulated)</h4>
                <div className="flex rounded-md border border-slate-200 bg-white p-0.5">
                  {(['Bangla', 'English'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => switchSmsLang(lang)}
                      className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                        smsLang === lang ? 'bg-navy-700 text-white' : 'text-slate-600'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={4}
                className="input bg-white text-xs leading-relaxed"
                value={smsDraft}
                onChange={(e) => setSmsDraft(e.target.value)}
              />
              <p className="text-[11px] text-slate-500">
                Clicking "Queue simulated SMS" records a simulated SMS entry in Reminder History and the Centralized Audit Log without contacting any external SMS provider.
              </p>
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
