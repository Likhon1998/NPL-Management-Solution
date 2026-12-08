import { useState } from 'react';
import { Save } from 'lucide-react';
import type { RecoveryManager } from '../../types';
import { DataTable, type Column } from '../../components/tables/DataTable';
import { useCollection, useRefs } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { updateRecord } from '../../services/repository';
import { rmStats } from '../../services/analytics';
import { formatBDT, monthKey, todayISO } from '../../utils/format';

function TargetEditor({ rm }: { rm: RecoveryManager }) {
  const toast = useToast();
  const [value, setValue] = useState(String(rm.monthlyTarget));
  const num = Number(value);
  const invalid = !value || Number.isNaN(num) || num <= 0;
  const dirty = !invalid && num !== rm.monthlyTarget;
  return (
    <div className="flex items-center gap-2">
      <div className="relative w-40">
        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">৳</span>
        <input aria-label={`Target for ${rm.name}`} type="number" min={1} className={`input py-1.5 pl-6 text-right text-sm ${invalid ? 'input-error' : ''}`} value={value} onChange={(e) => setValue(e.target.value)} />
      </div>
      <button
        className="btn btn-primary btn-sm"
        disabled={!dirty}
        onClick={() => {
          updateRecord('rms', rm.id, { monthlyTarget: num });
          toast.success('Target updated', `${rm.name}: ${formatBDT(num)} per month`);
        }}
      >
        <Save size={13} /> Save
      </button>
    </div>
  );
}

export function TargetsTab() {
  const rms = useCollection('rms');
  const loans = useCollection('loans');
  const recoveries = useCollection('recoveries');
  const ptps = useCollection('ptps');
  const visits = useCollection('visits');
  const refs = useRefs();
  const month = monthKey(todayISO());
  const stats = rmStats(rms, loans, recoveries, ptps, visits, month);

  const columns: Column<RecoveryManager>[] = [
    { key: 'name', header: 'Recovery Manager', accessor: (r) => r.name, render: (r) => <div><div className="font-medium text-slate-800">{r.name}</div><div className="text-[11px] text-slate-500">{refs.branchName(r.branchId)}</div></div> },
    { key: 'achieved', header: 'Recovered this month', align: 'right', accessor: (r) => stats.find((s) => s.rm.id === r.id)?.achieved ?? 0, render: (r) => formatBDT(stats.find((s) => s.rm.id === r.id)?.achieved ?? 0) },
    { key: 'pct', header: 'vs target', align: 'right', accessor: (r) => Math.round(stats.find((s) => s.rm.id === r.id)?.achievementPct ?? 0), render: (r) => `${(stats.find((s) => s.rm.id === r.id)?.achievementPct ?? 0).toFixed(0)}%` },
    { key: 'monthlyTarget', header: 'Monthly target (edit)', sortable: true, accessor: (r) => r.monthlyTarget, render: (r) => <TargetEditor key={`${r.id}-${r.monthlyTarget}`} rm={r} />, exportable: true },
  ];

  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-500">Set monthly recovery targets inline. Each change is saved to LocalStorage, written to the field-level history and immediately reflected on the performance dashboard.</p>
      <DataTable data={rms} columns={columns} exportName="rm_targets" exportModule="RM Performance" searchPlaceholder="Search RMs…" />
    </div>
  );
}
