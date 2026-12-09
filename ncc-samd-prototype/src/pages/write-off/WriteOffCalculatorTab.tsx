import { useMemo, useState } from 'react';
import { Calculator, Download } from 'lucide-react';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { Section } from '../../components/rm/ui';
import { MiniTable } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { calculateWriteOffPayable, type WriteOffCalcMethod } from '../../services/writeOffEngine';
import { toCsv } from '../../services/cbsImport';
import { downloadBlob } from '../../utils/export';
import { formatBDT } from '../../utils/format';

const METHODS: WriteOffCalcMethod[] = ['Simple Interest', 'Compound (Monthly)', 'Compound (Quarterly)', 'Flat Rate'];

export function WriteOffCalculatorTab() {
  const writeOffs = useCollection('write_offs');
  const recoveries = useCollection('recoveries');
  const refs = useRefs();

  const [selectedWoId, setSelectedWoId] = useState('');
  const [outstanding, setOutstanding] = useState(1_250_000);
  const [annualRatePct, setAnnualRatePct] = useState(9.5);
  const [interestMethod, setInterestMethod] = useState<WriteOffCalcMethod>('Simple Interest');
  const [tenureMonths, setTenureMonths] = useState(24);

  const handlePrefill = (woId: string) => {
    setSelectedWoId(woId);
    const wo = writeOffs.find((w) => w.id === woId);
    if (!wo) return;
    const since = wo.status === 'Written Off' ? wo.approvalDate ?? wo.proposedDate : undefined;
    const rec = since ? recoveries.filter((r) => r.loanId === wo.loanId && r.date >= since).reduce((s, r) => s + r.amount, 0) : 0;
    const rem = Math.max(0, wo.proposedAmount - rec);
    setOutstanding(rem || wo.proposedAmount);
  };

  const result = useMemo(
    () =>
      calculateWriteOffPayable({
        outstanding,
        annualRatePct,
        interestMethod,
        tenureMonths,
      }),
    [outstanding, annualRatePct, interestMethod, tenureMonths],
  );

  const exportSchedule = () => {
    const csv = toCsv([
      ['Month', 'Opening Balance (BDT)', 'Principal (BDT)', 'Interest (BDT)', 'Proposed Monthly Recovery (BDT)', 'Closing Balance (BDT)'],
      ...result.schedule.map((s) => [s.month, s.openingBalance, s.principalPart, s.interestPart, s.installment, s.closingBalance]),
    ]);
    downloadBlob('\ufeff' + csv, 'write_off_recovery_schedule.csv', 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Write-Off Recovery Calculator" subtitle="Compute interest accrual and proposed monthly recovery schedule">
          <div className="space-y-3">
            <div>
              <label className="label">Prefill from Write-Off Account (optional)</label>
              <SearchableSelect
                value={selectedWoId}
                onChange={handlePrefill}
                placeholder="Custom amount…"
                options={writeOffs.map((w) => ({
                  value: w.id,
                  label: `${refs.loanAccount(w.loanId)} — ${refs.loanCustomer(w.loanId)} (${w.status})`,
                }))}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="wo-calc-out">Outstanding amount (৳)</label>
                <input
                  id="wo-calc-out"
                  type="number"
                  className="input"
                  min={0}
                  step={1000}
                  value={outstanding}
                  onChange={(e) => setOutstanding(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="label" htmlFor="wo-calc-rate">Interest rate (% p.a.)</label>
                <input
                  id="wo-calc-rate"
                  type="number"
                  className="input"
                  min={0}
                  max={40}
                  step={0.25}
                  value={annualRatePct}
                  onChange={(e) => setAnnualRatePct(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="wo-calc-method">Interest method</label>
                <select
                  id="wo-calc-method"
                  className="input"
                  value={interestMethod}
                  onChange={(e) => setInterestMethod(e.target.value as WriteOffCalcMethod)}
                >
                  {METHODS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="wo-calc-tenure">Tenure (months)</label>
                <input
                  id="wo-calc-tenure"
                  type="number"
                  className="input"
                  min={1}
                  max={360}
                  value={tenureMonths}
                  onChange={(e) => setTenureMonths(Number(e.target.value))}
                />
              </div>
            </div>
          </div>
        </Section>

        <Section
          title="Calculated Recovery Summary"
          subtitle={`${result.interestMethod} · ${result.tenureMonths} months @ ${result.annualRatePct}% p.a.`}
          action={
            <button className="btn btn-secondary btn-sm" onClick={exportSchedule}>
              <Download size={14} /> Export schedule CSV
            </button>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-200 p-3">
              <div className="text-[11px] text-slate-500">Outstanding amount</div>
              <div className="mt-0.5 text-lg font-bold text-navy-900">{formatBDT(result.outstanding)}</div>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
              <div className="text-[11px] text-amber-800">Total interest accrual</div>
              <div className="mt-0.5 text-lg font-bold text-amber-900">
                {formatBDT(result.totalInterestAccrual)}
                <span className="ml-1.5 text-xs font-normal">({result.effectiveInterestPct}%)</span>
              </div>
            </div>
            <div className="rounded-lg border border-navy-200 bg-navy-50/50 p-3">
              <div className="text-[11px] text-navy-700">Total recovery payable</div>
              <div className="mt-0.5 text-lg font-bold text-navy-900">{formatBDT(result.totalRecoveryPayable)}</div>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
              <div className="flex items-center gap-1 text-[11px] text-emerald-800">
                <Calculator size={12} /> Proposed monthly recovery
              </div>
              <div className="mt-0.5 text-lg font-bold text-emerald-900">{formatBDT(result.proposedMonthlyRecovery)}</div>
            </div>
          </div>
        </Section>
      </div>

      <Section title={`Amortisation / Recovery Schedule (${result.schedule.length} months)`}>
        <MiniTable
          rows={result.schedule.slice(0, 36)}
          empty="Enter valid positive values."
          cols={[
            { header: 'Month', cell: (s) => `#${s.month}` },
            { header: 'Opening Balance', right: true, cell: (s) => formatBDT(s.openingBalance) },
            { header: 'Principal Component', right: true, cell: (s) => formatBDT(s.principalPart) },
            { header: 'Interest Component', right: true, cell: (s) => formatBDT(s.interestPart) },
            { header: 'Proposed Monthly Recovery', right: true, cell: (s) => <b className="text-navy-900">{formatBDT(s.installment)}</b> },
            { header: 'Closing Balance', right: true, cell: (s) => formatBDT(s.closingBalance) },
          ]}
        />
        {result.schedule.length > 36 && (
          <p className="mt-2 text-xs text-slate-500">Showing first 36 months. Click "Export schedule CSV" for all {result.schedule.length} months.</p>
        )}
      </Section>
    </div>
  );
}
