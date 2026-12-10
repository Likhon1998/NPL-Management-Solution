import { useMemo, useState } from 'react';
import { BadgeCheck, Calculator, CircleDollarSign, FileClock, Hourglass, MoreVertical, Save, Undo2 } from 'lucide-react';
import type { Incentive } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { Banner, KpiGrid, KV, Section, useAct, useCan, useConfirm, useRmData } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { useDataScope } from '../../hooks/useDataScope';
import { filterByRmId } from '../../services/dataScope';
import { approveIncentive, calculateIncentives, getIncentiveConfig, markIncentivePaid, rejectIncentive, saveIncentiveConfig, submitIncentive } from '../../services/rmOps';
import { addMonths, formatBDT, formatBDTCompact, formatDate, formatDateTime, formatEID, monthKey, monthLabel, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { useBank } from '../../theme/bankTheme';

const STATUSES = ['Calculated', 'Pending Approval', 'Approved', 'Paid'];

export function IncentivesTab() {
  const bank = useBank();
  const data = useRmData();
  const refs = useRefs();
  const act = useAct();
  const can = useCan();
  const confirm = useConfirm();
  const stepBack = useStepBack();
  const scope = useDataScope();
  const incentives = filterByRmId(useCollection('incentives'), scope);
  const configs = useCollection('incentive_configs');
  const cfg = configs.find((c) => c.status === 'Active') ?? configs[0] ?? getIncentiveConfig();
  const today = todayISO();
  const first = `${today.slice(0, 8)}01`;
  const periods = useMemo(() => Array.from({ length: 6 }, (_, i) => monthKey(addMonths(first, -i))), [first]);
  const [period, setPeriod] = useState(periods[0]);
  const [pay, setPay] = useState<Incentive | null>(null);
  const [detail, setDetail] = useState<Incentive | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const canApprove = can('rm-performance', 'approve');

  const val = (k: 'baseRatePct' | 'nplPremiumPct' | 'achievementBonusPct' | 'bonusThresholdPct' | 'monthlyCap') => draft[k] ?? String(cfg?.[k] ?? '');
  const changed = cfg ? (['baseRatePct', 'nplPremiumPct', 'achievementBonusPct', 'bonusThresholdPct', 'monthlyCap'] as const).some((k) => draft[k] !== undefined && Number(draft[k]) !== cfg[k]) : false;

  const inPeriod = incentives.filter((i) => i.period === period);
  const sum = (list: Incentive[]) => list.reduce((s, i) => s + i.incentiveAmount, 0);
  const by = (s: string) => inPeriod.filter((i) => i.status === s);

  const columns: Column<Incentive>[] = [
    { key: 'period', header: 'Period', accessor: (i) => i.period, render: (i) => monthLabel(i.period) },
    { key: 'rm', header: 'Recovery Manager', accessor: (i) => refs.rmName(i.rmId), render: (i) => <div><div className="font-medium text-slate-800">{refs.rmName(i.rmId)}</div><div className="text-[11px] text-slate-500">{formatEID(refs.rms.get(i.rmId)?.employeeId)}</div></div> },
    { key: 'recovery', header: 'Recovered', align: 'right', accessor: (i) => i.recoveryAmount, render: (i) => formatBDT(i.recoveryAmount) },
    { key: 'ach', header: 'Target achieved', align: 'right', accessor: (i) => i.achievementPct, render: (i) => `${i.achievementPct}%` },
    { key: 'base', header: 'Base', align: 'right', accessor: (i) => i.baseIncentive, render: (i) => formatBDT(i.baseIncentive) },
    { key: 'npl', header: 'NPL premium', align: 'right', accessor: (i) => i.nplPremium, render: (i) => formatBDT(i.nplPremium) },
    { key: 'bonus', header: 'Bonus', align: 'right', accessor: (i) => i.achievementBonus, render: (i) => formatBDT(i.achievementBonus) },
    { key: 'amount', header: 'Incentive', align: 'right', accessor: (i) => i.incentiveAmount, render: (i) => <span className="font-semibold text-navy-800">{formatBDT(i.incentiveAmount)}{i.capApplied && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800" title="Monthly cap applied">cap</span>}</span> },
    { key: 'status', header: 'Status', render: (i) => <StatusBadge status={i.status} /> },
  ];
  const filters: FilterDef<Incentive>[] = [
    { key: 'period', label: 'Period', options: periods.map((p) => ({ value: p, label: monthLabel(p) })), accessor: (i) => i.period },
    { key: 'status', label: 'Status', options: toOptions(STATUSES), accessor: (i) => i.status },
    { key: 'rm', label: 'Recovery Manager', options: data.rms.map((r) => ({ value: r.id, label: r.name })), accessor: (i) => i.rmId },
  ];

  return (
    <div>
      <Banner tone="warning" className="mb-4" title={`Configurable prototype assumption – not ${bank.legal} policy`}>
        The incentive rates, NPL premium, achievement bonus and cap below are <b>sample values</b> that you can change. They exist only to show how incentives are calculated from recovery amounts and carried through calculation → approval → payment. Nothing here is a real bank incentive scheme.
      </Banner>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Section
          className="lg:col-span-2"
          title="incentive rate configuration"
          subtitle={cfg ? `${cfg.name} · effective ${formatDate(cfg.effectiveFrom)}` : undefined}
          action={<button className="btn btn-primary btn-sm" disabled={!changed} onClick={() => { const patch: Record<string, number> = {}; Object.entries(draft).forEach(([k, v]) => { patch[k] = Number(v); }); if (act(() => saveIncentiveConfig(patch), 'Incentive rates saved', 'The change is audited. Recalculate the period to apply it.')) setDraft({}); }}><Save size={14} /> Save rates</button>}
        >
          {cfg && (
            <div className="grid gap-3 sm:grid-cols-5">
              {([
                ['baseRatePct', 'Base rate (% of recovery)', 0.1],
                ['nplPremiumPct', 'NPL premium (% of NPL recovery)', 0.05],
                ['achievementBonusPct', 'Achievement bonus (% uplift)', 1],
                ['bonusThresholdPct', 'Bonus threshold (% of target)', 5],
                ['monthlyCap', 'Monthly cap per RM (৳, 0 = none)', 10000],
              ] as const).map(([k, label, step]) => (
                <label key={k} className="text-xs text-slate-700">
                  {label}
                  <input type="number" className="input mt-1" min={0} step={step} value={val(k)} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} aria-label={label} />
                </label>
              ))}
            </div>
          )}
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
            Incentive = recovery × base rate + recovery from classified (Sub-Standard or worse) loans × NPL premium. When the RM reaches the bonus threshold of the monthly target, the achievement bonus % is added on top, and the total is limited to the monthly cap. Only recoveries actually posted in the month are counted.
          </p>
        </Section>
        <Section title="Selected period" subtitle={monthLabel(period)}>
          <select className="input mb-3" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Incentive period">
            {periods.map((p) => <option key={p} value={p}>{monthLabel(p)}</option>)}
          </select>
          <KV label="Total incentive">{formatBDT(sum(inPeriod))}</KV>
          <KV label="Calculated">{by('Calculated').length}</KV>
          <KV label="Pending approval">{by('Pending Approval').length}</KV>
          <KV label="Approved">{by('Approved').length}</KV>
          <KV label="Paid">{by('Paid').length}</KV>
          <button className="btn btn-secondary mt-3 w-full" onClick={async () => { const ok = await confirm({ title: `Calculate incentives – ${monthLabel(period)}`, message: 'Incentives are calculated (or recalculated) for every active RM from the recoveries posted in the month. Submitted, approved and paid incentives are not changed.', confirmLabel: 'Calculate' }); if (ok !== null) act(() => calculateIncentives(period), 'Incentives calculated', (r) => `${r.created} new · ${r.updated} recalculated · ${r.skipped} unchanged`); }}>
            <Calculator size={14} /> Calculate for {monthLabel(period)}
          </button>
        </Section>
      </div>

      <KpiGrid>
        <StatCard label="Calculated" value={formatBDTCompact(sum(by('Calculated')))} hint={`${by('Calculated').length} RM(s)`} icon={FileClock} accent="sky" />
        <StatCard label="Pending approval" value={formatBDTCompact(sum(by('Pending Approval')))} hint={`${by('Pending Approval').length} RM(s)`} icon={Hourglass} accent="amber" />
        <StatCard label="Approved" value={formatBDTCompact(sum(by('Approved')))} hint={`${by('Approved').length} RM(s)`} icon={BadgeCheck} accent="violet" />
        <StatCard label="Paid" value={formatBDTCompact(sum(by('Paid')))} hint={`${by('Paid').length} RM(s)`} icon={CircleDollarSign} accent="emerald" />
      </KpiGrid>

      {!canApprove && <Banner className="mb-3">Your role can calculate and submit incentives but cannot approve or pay them (requires the Approve permission on RM Performance).</Banner>}
      <DataTable
        data={incentives}
        columns={columns}
        filters={filters}
        initialFilters={{ period }}
        key={period}
        exportName="rm_incentives"
        searchPlaceholder="Search Recovery Manager…"
        searchText={(i) => refs.rmName(i.rmId)}
        defaultSort={{ key: 'amount', dir: 'desc' }}
        onRowClick={setDetail}
        emptyMessage="No incentive has been calculated for this selection. Use “Calculate” above."
        actions={(i) => (
          <PopoverMenu
            trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label="Incentive actions" onClick={(e) => { e.stopPropagation(); toggle(); }}><MoreVertical size={16} /></button>}
            items={[
              { label: 'View breakdown', onClick: () => setDetail(i) },
              { label: 'Submit for approval', hidden: i.status !== 'Calculated', onClick: () => act(() => submitIncentive(i.id), 'Submitted for approval') },
              { label: canApprove ? 'Approve' : 'Approve (needs approver role)', hidden: i.status !== 'Pending Approval', disabled: !canApprove, onClick: async () => { const r = await confirm({ title: 'Approve incentive', message: `${refs.rmName(i.rmId)} · ${monthLabel(i.period)} · ${formatBDT(i.incentiveAmount)}`, confirmLabel: 'Approve', remarks: { label: 'Remarks (optional)' } }); if (r !== null) act(() => approveIncentive(i.id, r), 'Incentive approved'); } },
              { label: 'Return for recalculation', hidden: i.status !== 'Pending Approval', disabled: !canApprove, onClick: async () => { const r = await confirm({ title: 'Return incentive', message: `${refs.rmName(i.rmId)} · ${monthLabel(i.period)}`, confirmLabel: 'Return', remarks: { label: 'Reason', required: true } }); if (r !== null) act(() => rejectIncentive(i.id, r), 'Incentive returned'); } },
              { label: canApprove ? 'Mark as paid' : 'Mark as paid (needs approver role)', hidden: i.status !== 'Approved', disabled: !canApprove, onClick: () => setPay(i) },
              { label: 'Step back one stage', icon: <Undo2 size={15} />, hidden: !describeStepBack('incentive', i.id), onClick: () => void stepBack('incentive', i.id, `${refs.rmName(i.rmId)} · ${i.period}`) },
            ]}
          />
        )}
      />

      <FormModal
        open={!!pay}
        title="Mark incentive as paid"
        subtitle={pay ? `${refs.rmName(pay.rmId)} · ${monthLabel(pay.period)} · ${formatBDT(pay.incentiveAmount)} (simulated payment)` : undefined}
        fields={[
          { name: 'paymentRef', label: 'Payment reference', type: 'text', required: true, placeholder: 'e.g. payroll batch no.' },
          { name: 'paidOn', label: 'Payment date', type: 'date', required: true, validate: (v) => (v > today ? 'The date cannot be in the future' : undefined) },
        ]}
        defaultValues={{ paidOn: today }}
        submitLabel="Mark paid"
        onClose={() => setPay(null)}
        onSubmit={(v) => { if (pay && act(() => markIncentivePaid(pay.id, String(v.paymentRef), String(v.paidOn)), 'Incentive marked paid')) setPay(null); }}
      />

      <DetailDrawer open={!!detail} onClose={() => setDetail(null)} title={detail ? `${refs.rmName(detail.rmId)} · ${monthLabel(detail.period)}` : ''} subtitle={detail?.id} headerExtra={detail && <StatusBadge status={detail.status} />}>
        {detail && (() => {
          const d = incentives.find((x) => x.id === detail.id) ?? detail;
          return (
            <div className="space-y-4">
              <Banner tone="warning">Calculated with sample rates (prototype assumption).</Banner>
              <div className="rounded-lg border border-slate-200 p-3">
                <KV label="Recovery posted in month">{formatBDT(d.recoveryAmount)}</KV>
                <KV label={`Base incentive @ ${d.rates.baseRatePct}%`}>{formatBDT(d.baseIncentive)}</KV>
                <KV label={`NPL recovery ${formatBDT(d.nplRecoveryAmount)} @ ${d.rates.nplPremiumPct}%`}>{formatBDT(d.nplPremium)}</KV>
                <KV label={`Achievement ${d.achievementPct}% of ${formatBDT(d.target)} (bonus from ${d.rates.bonusThresholdPct}%, +${d.rates.achievementBonusPct}%)`}>{formatBDT(d.achievementBonus)}</KV>
                <KV label="Gross">{formatBDT(d.grossIncentive)}</KV>
                <KV label={d.rates.monthlyCap ? `Monthly cap ${formatBDT(d.rates.monthlyCap)}${d.capApplied ? ' – applied' : ''}` : 'Monthly cap'}>{d.rates.monthlyCap ? (d.capApplied ? 'Capped' : 'Not reached') : 'None'}</KV>
                <div className="mt-1 flex items-center justify-between border-t border-slate-200 pt-2 text-sm font-bold text-navy-900"><span>Incentive payable</span><span>{formatBDT(d.incentiveAmount)}</span></div>
              </div>
              <DetailGrid items={[
                { label: 'Calculated', value: formatDateTime(d.calculatedAt) },
                { label: 'Submitted', value: d.submittedAt ? formatDateTime(d.submittedAt) : '—' },
                { label: 'Approved', value: d.approvedAt ? `${formatDateTime(d.approvedAt)} by ${d.approvedByName ?? ''}` : '—' },
                { label: 'Paid', value: d.paidAt ? `${formatDate(d.paidAt)} · ${d.paymentRef ?? ''}` : '—' },
                { label: 'Remarks', value: d.remarks, wide: true },
              ]} />
              <AuditHistoryTimeline collection="incentives" recordId={d.id} />
            </div>
          );
        })()}
      </DetailDrawer>
    </div>
  );
}
