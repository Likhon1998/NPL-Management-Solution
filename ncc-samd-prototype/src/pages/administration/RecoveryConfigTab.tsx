import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus, Save, Trash2 } from 'lucide-react';
import type {
  BranchTargetConfig,
  DpdBucketRule,
  ProductTargetConfig,
  RecoveryConfig,
  RegionTargetConfig,
} from '../../types';
import { Banner, Section, SubTabs, useAct, useCan } from '../../components/rm/ui';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useCollection, useRefs } from '../../hooks/useData';
import { isLiveLoan } from '../../services/derived';
import {
  saveAutoAllocationConfig,
  saveDpdBuckets,
  saveEscalationConfig,
  saveRecoveryTargets,
  saveWorkloadCaps,
} from '../../services/recoveryConfigOps';
import { formatBDT, formatBDTCompact, formatDateTime } from '../../utils/format';

type SubView = 'targets' | 'dpd' | 'caps' | 'allocation' | 'escalation';

const ALLOC_FIELDS: { key: keyof Pick<RecoveryConfig['autoAllocationRule'], 'geographyWeight' | 'borrowerTypeWeight' | 'productWeight' | 'dpdBucketWeight' | 'workloadWeight' | 'effectivenessWeight'>; label: string }[] = [
  { key: 'geographyWeight', label: 'Geography / branch proximity' },
  { key: 'borrowerTypeWeight', label: 'Borrower segment match' },
  { key: 'productWeight', label: 'Loan product specialization' },
  { key: 'dpdBucketWeight', label: 'DPD bucket experience' },
  { key: 'workloadWeight', label: 'Available RM workload capacity' },
  { key: 'effectivenessWeight', label: 'Historical recovery effectiveness' },
];

export function RecoveryConfigTab() {
  const configs = useCollection('recovery_configs');
  const loans = useCollection('loans');
  const rms = useCollection('rms');
  const tasks = useCollection('rm_tasks');
  const branches = useCollection('branches');
  const refs = useRefs();
  const act = useAct();
  const can = useCan();
  const canEdit = can('administration', 'edit');

  const cfg = configs.find((c) => c.status === 'Active') ?? configs[0];
  const [view, setView] = useState<SubView>('targets');

  const [regionTargets, setRegionTargets] = useState<RegionTargetConfig[]>([]);
  const [branchTargets, setBranchTargets] = useState<BranchTargetConfig[]>([]);
  const [productTargets, setProductTargets] = useState<ProductTargetConfig[]>([]);
  const [dpdBuckets, setDpdBuckets] = useState<DpdBucketRule[]>([]);
  const [workloadCap, setWorkloadCap] = useState<RecoveryConfig['rmWorkloadCap']>({
    maxAccountsPerRm: 18,
    maxExposurePerRm: 450_000_000,
    maxHighDpdAccounts: 10,
    maxOpenTasks: 25,
    enforceOnAutoAllocation: true,
  });
  const [allocRule, setAllocRule] = useState<RecoveryConfig['autoAllocationRule']>({
    enabled: true,
    geographyWeight: 25,
    borrowerTypeWeight: 15,
    productWeight: 15,
    dpdBucketWeight: 15,
    workloadWeight: 15,
    effectivenessWeight: 15,
    minScoreMargin: 6,
    maxMovesPerBatch: 15,
    moveOpenItemsByDefault: true,
  });
  const [escRules, setEscRules] = useState<RecoveryConfig['escalationRules']>({
    brokenPtpThreshold: 2,
    noContactDays: 15,
    overdueTaskGraceDays: 3,
    targetShortfallPct: 60,
    geofenceAlertEnabled: true,
    criticalSlaDays: 1,
    highSlaDays: 2,
    mediumSlaDays: 4,
    lowSlaDays: 7,
    autoEscalateToHeadDays: 5,
  });

  useEffect(() => {
    if (!cfg) return;
    setRegionTargets(JSON.parse(JSON.stringify(cfg.regionTargets)));
    setBranchTargets(JSON.parse(JSON.stringify(cfg.branchTargets)));
    setProductTargets(JSON.parse(JSON.stringify(cfg.productTargets)));
    setDpdBuckets(JSON.parse(JSON.stringify(cfg.dpdBuckets)));
    setWorkloadCap({ ...cfg.rmWorkloadCap });
    setAllocRule({ ...cfg.autoAllocationRule });
    setEscRules({ ...cfg.escalationRules });
  }, [cfg]);

  // Live RM utilization vs configured caps
  const rmUtilization = useMemo(() => {
    const liveLoans = loans.filter(isLiveLoan);
    const branchMap = new Map(branches.map((b) => [b.id, b.name]));
    return rms
      .filter((r) => r.status === 'Active')
      .map((rm) => {
        const myLoans = liveLoans.filter((l) => l.rmId === rm.id);
        const exposure = myLoans.reduce((s, l) => s + l.outstanding, 0);
        const highDpd = myLoans.filter((l) => l.dpd >= 180).length;
        const openTasks = tasks.filter((t) => t.rmId === rm.id && (t.status === 'Open' || t.status === 'In Progress')).length;
        const overCap =
          myLoans.length > workloadCap.maxAccountsPerRm ||
          exposure > workloadCap.maxExposurePerRm ||
          highDpd > workloadCap.maxHighDpdAccounts ||
          openTasks > workloadCap.maxOpenTasks;
        return {
          rm,
          branchName: branchMap.get(rm.branchId) ?? rm.branchId,
          accounts: myLoans.length,
          exposure,
          highDpd,
          openTasks,
          overCap,
        };
      });
  }, [loans, rms, tasks, branches, workloadCap]);

  if (!cfg) {
    return <Banner tone="warning">No active Recovery Configuration record was found in LocalStorage.</Banner>;
  }

  const totalWeight =
    allocRule.geographyWeight +
    allocRule.borrowerTypeWeight +
    allocRule.productWeight +
    allocRule.dpdBucketWeight +
    allocRule.workloadWeight +
    allocRule.effectivenessWeight;

  return (
    <div className="space-y-4">
      <Banner tone="info" title={`Recovery Policy & Configuration — ${cfg.name}`}>
        All targets, DPD bucket thresholds, RM workload caps, auto-allocation weights, and escalation SLA timeframes persist in LocalStorage (last updated {formatDateTime(cfg.updatedAt)}).
        {!canEdit && <span className="ml-1 font-semibold text-amber-800">(Read-only preview for your current role)</span>}
      </Banner>

      <SubTabs<SubView>
        tabs={[
          { key: 'targets', label: 'Recovery Targets (Region / Branch / Product)' },
          { key: 'dpd', label: 'DPD Bucket Thresholds', count: dpdBuckets.length },
          { key: 'caps', label: 'RM Workload Caps' },
          { key: 'allocation', label: 'Auto-Allocation Rules' },
          { key: 'escalation', label: 'Escalation Rules & Timeframes' },
        ]}
        active={view}
        onChange={setView}
      />

      {view === 'targets' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!canEdit}
              onClick={() => act(() => saveRecoveryTargets({ regionTargets, branchTargets, productTargets }), 'Recovery targets saved')}
            >
              <Save size={14} /> Save All Targets
            </button>
          </div>

          <Section title="Regional Recovery Targets" subtitle="Monthly & quarterly cash recovery targets by Region">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Region</th>
                    <th className="px-3 py-2">Monthly Target (৳)</th>
                    <th className="px-3 py-2">Quarterly Target (৳)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {regionTargets.map((r, idx) => (
                    <tr key={r.regionId}>
                      <td className="px-3 py-2 font-medium text-navy-900">{refs.regions.get(r.regionId)?.name ?? r.regionId}</td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          disabled={!canEdit}
                          className="input max-w-[200px] py-1 text-xs"
                          value={r.monthlyTarget}
                          onChange={(e) => {
                            const next = [...regionTargets];
                            next[idx] = { ...r, monthlyTarget: Number(e.target.value) || 0 };
                            setRegionTargets(next);
                          }}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          disabled={!canEdit}
                          className="input max-w-[200px] py-1 text-xs"
                          value={r.quarterlyTarget}
                          onChange={(e) => {
                            const next = [...regionTargets];
                            next[idx] = { ...r, quarterlyTarget: Number(e.target.value) || 0 };
                            setRegionTargets(next);
                          }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Section title="Branch Recovery Targets" subtitle="Monthly & quarterly targets per branch">
              <div className="max-h-[420px] overflow-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-2.5 py-2">Branch</th>
                      <th className="px-2.5 py-2">Monthly (৳)</th>
                      <th className="px-2.5 py-2">Quarterly (৳)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {branchTargets.map((b, idx) => (
                      <tr key={b.branchId}>
                        <td className="px-2.5 py-1.5 font-medium text-slate-800">{refs.branches.get(b.branchId)?.name ?? b.branchId}</td>
                        <td className="px-2.5 py-1.5">
                          <input
                            type="number"
                            disabled={!canEdit}
                            className="input py-1 text-xs"
                            value={b.monthlyTarget}
                            onChange={(e) => {
                              const next = [...branchTargets];
                              next[idx] = { ...b, monthlyTarget: Number(e.target.value) || 0 };
                              setBranchTargets(next);
                            }}
                          />
                        </td>
                        <td className="px-2.5 py-1.5">
                          <input
                            type="number"
                            disabled={!canEdit}
                            className="input py-1 text-xs"
                            value={b.quarterlyTarget}
                            onChange={(e) => {
                              const next = [...branchTargets];
                              next[idx] = { ...b, quarterlyTarget: Number(e.target.value) || 0 };
                              setBranchTargets(next);
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>

            <Section title="Product Recovery Targets" subtitle="Monthly targets and recovery rate goals by loan product">
              <div className="max-h-[420px] overflow-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-2.5 py-2">Product</th>
                      <th className="px-2.5 py-2">Monthly Target (৳)</th>
                      <th className="px-2.5 py-2">Goal Rate (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {productTargets.map((p, idx) => (
                      <tr key={p.product}>
                        <td className="px-2.5 py-1.5 font-medium text-slate-800">{p.product}</td>
                        <td className="px-2.5 py-1.5">
                          <input
                            type="number"
                            disabled={!canEdit}
                            className="input py-1 text-xs"
                            value={p.monthlyTarget}
                            onChange={(e) => {
                              const next = [...productTargets];
                              next[idx] = { ...p, monthlyTarget: Number(e.target.value) || 0 };
                              setProductTargets(next);
                            }}
                          />
                        </td>
                        <td className="px-2.5 py-1.5">
                          <input
                            type="number"
                            disabled={!canEdit}
                            step="0.5"
                            min={0}
                            max={100}
                            className="input py-1 text-xs"
                            value={p.recoveryRateGoalPct}
                            onChange={(e) => {
                              const next = [...productTargets];
                              next[idx] = { ...p, recoveryRateGoalPct: Number(e.target.value) || 0 };
                              setProductTargets(next);
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          </div>
        </div>
      )}

      {view === 'dpd' && (
        <Section
          title="DPD Bucket Thresholds & Classification Alignment"
          subtitle="Adjusting SMA / Sub-Standard / Doubtful / Bad/Loss boundaries synchronizes CLS_* global parameters automatically"
          action={
            <div className="flex gap-2">
              {canEdit && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setDpdBuckets([
                      ...dpdBuckets,
                      { code: `BKT-${dpdBuckets.length + 1}`, label: 'Custom Bucket', minDpd: 0, maxDpd: 30, classification: 'Standard' },
                    ])
                  }
                >
                  <Plus size={14} /> Add Bucket
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!canEdit}
                onClick={() => act(() => saveDpdBuckets(dpdBuckets), 'DPD bucket thresholds saved & synced')}
              >
                <Save size={14} /> Save DPD Thresholds
              </button>
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-2.5 py-2">Code</th>
                  <th className="px-2.5 py-2">Bucket Label</th>
                  <th className="px-2.5 py-2">Min DPD</th>
                  <th className="px-2.5 py-2">Max DPD</th>
                  <th className="px-2.5 py-2">Classification</th>
                  <th className="px-2.5 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dpdBuckets.map((b, idx) => (
                  <tr key={b.code + idx}>
                    <td className="px-2.5 py-1.5 font-mono text-xs font-semibold text-navy-800">{b.code}</td>
                    <td className="px-2.5 py-1.5">
                      <input
                        disabled={!canEdit}
                        className="input py-1 text-xs"
                        value={b.label}
                        onChange={(e) => {
                          const next = [...dpdBuckets];
                          next[idx] = { ...b, label: e.target.value };
                          setDpdBuckets(next);
                        }}
                      />
                    </td>
                    <td className="px-2.5 py-1.5">
                      <input
                        type="number"
                        disabled={!canEdit}
                        className="input w-20 py-1 text-xs"
                        value={b.minDpd}
                        onChange={(e) => {
                          const next = [...dpdBuckets];
                          next[idx] = { ...b, minDpd: Number(e.target.value) || 0 };
                          setDpdBuckets(next);
                        }}
                      />
                    </td>
                    <td className="px-2.5 py-1.5">
                      <input
                        type="number"
                        disabled={!canEdit}
                        className="input w-24 py-1 text-xs"
                        value={b.maxDpd}
                        onChange={(e) => {
                          const next = [...dpdBuckets];
                          next[idx] = { ...b, maxDpd: Number(e.target.value) || 0 };
                          setDpdBuckets(next);
                        }}
                      />
                    </td>
                    <td className="px-2.5 py-1.5">
                      <select
                        disabled={!canEdit}
                        className="input py-1 text-xs"
                        value={b.classification}
                        onChange={(e) => {
                          const next = [...dpdBuckets];
                          next[idx] = { ...b, classification: e.target.value as DpdBucketRule['classification'] };
                          setDpdBuckets(next);
                        }}
                      >
                        {['Standard', 'SMA', 'Sub-Standard', 'Doubtful', 'Bad/Loss'].map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2.5 py-1.5 text-right">
                      {canEdit && dpdBuckets.length > 1 && (
                        <button
                          type="button"
                          className="btn-icon hover:!text-red-600"
                          title="Remove bucket"
                          onClick={() => setDpdBuckets(dpdBuckets.filter((_, j) => j !== idx))}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {view === 'caps' && (
        <div className="space-y-4">
          <Section
            title="RM Workload Caps & Capacity Limits"
            subtitle="Define portfolio capacity limits per Recovery Manager"
            action={
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!canEdit}
                onClick={() => act(() => saveWorkloadCaps(workloadCap), 'RM workload caps saved')}
              >
                <Save size={14} /> Save Workload Caps
              </button>
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="label">Max Live Accounts per RM</label>
                <input
                  type="number"
                  disabled={!canEdit}
                  className="input"
                  min={1}
                  value={workloadCap.maxAccountsPerRm}
                  onChange={(e) => setWorkloadCap({ ...workloadCap, maxAccountsPerRm: Number(e.target.value) || 1 })}
                />
              </div>
              <div>
                <label className="label">Max Portfolio Exposure per RM (৳)</label>
                <input
                  type="number"
                  disabled={!canEdit}
                  className="input"
                  min={1000000}
                  step={1000000}
                  value={workloadCap.maxExposurePerRm}
                  onChange={(e) => setWorkloadCap({ ...workloadCap, maxExposurePerRm: Number(e.target.value) || 0 })}
                />
                <span className="text-[10px] text-slate-400">{formatBDTCompact(workloadCap.maxExposurePerRm)}</span>
              </div>
              <div>
                <label className="label">Max High-DPD (≥180d) Accounts</label>
                <input
                  type="number"
                  disabled={!canEdit}
                  className="input"
                  min={1}
                  value={workloadCap.maxHighDpdAccounts}
                  onChange={(e) => setWorkloadCap({ ...workloadCap, maxHighDpdAccounts: Number(e.target.value) || 1 })}
                />
              </div>
              <div>
                <label className="label">Max Open Follow-Up Tasks per RM</label>
                <input
                  type="number"
                  disabled={!canEdit}
                  className="input"
                  min={1}
                  value={workloadCap.maxOpenTasks}
                  onChange={(e) => setWorkloadCap({ ...workloadCap, maxOpenTasks: Number(e.target.value) || 1 })}
                />
              </div>
            </div>
            <label className="mt-3 flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={workloadCap.enforceOnAutoAllocation}
                onChange={(e) => setWorkloadCap({ ...workloadCap, enforceOnAutoAllocation: e.target.checked })}
              />
              Flag and penalize over-cap RMs during simulated automatic account allocation
            </label>
          </Section>

          <Section title="Live RM Capacity vs Configured Workload Caps" subtitle="Real-time portfolio load across active Recovery Managers">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Recovery Manager</th>
                    <th className="px-3 py-2">Branch</th>
                    <th className="px-3 py-2 text-right">Accounts (Cap {workloadCap.maxAccountsPerRm})</th>
                    <th className="px-3 py-2 text-right">Exposure (Cap {formatBDTCompact(workloadCap.maxExposurePerRm)})</th>
                    <th className="px-3 py-2 text-right">High DPD (Cap {workloadCap.maxHighDpdAccounts})</th>
                    <th className="px-3 py-2 text-right">Open Tasks (Cap {workloadCap.maxOpenTasks})</th>
                    <th className="px-3 py-2">Capacity Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rmUtilization.map((u) => (
                    <tr key={u.rm.id}>
                      <td className="px-3 py-2 font-medium text-navy-900">{u.rm.name}</td>
                      <td className="px-3 py-2 text-slate-600">{u.branchName}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${u.accounts > workloadCap.maxAccountsPerRm ? 'font-bold text-red-600' : ''}`}>{u.accounts}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${u.exposure > workloadCap.maxExposurePerRm ? 'font-bold text-red-600' : ''}`}>{formatBDT(u.exposure)}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${u.highDpd > workloadCap.maxHighDpdAccounts ? 'font-bold text-red-600' : ''}`}>{u.highDpd}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${u.openTasks > workloadCap.maxOpenTasks ? 'font-bold text-red-600' : ''}`}>{u.openTasks}</td>
                      <td className="px-3 py-2">
                        {u.overCap ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                            <AlertTriangle size={11} /> Over Cap
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <CheckCircle2 size={11} /> Within Cap
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        </div>
      )}

      {view === 'allocation' && (
        <Section
          title="Auto-Allocation Scoring Weights & Guardrails"
          subtitle="Used as the default configuration in Module 3 → Account Allocation → Automatic allocation (simulation)"
          action={
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!canEdit}
              onClick={() => act(() => saveAutoAllocationConfig(allocRule), 'Auto-allocation rules saved')}
            >
              <Save size={14} /> Save Auto-Allocation Rules
            </button>
          }
        >
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold text-navy-900">
                <span>Scoring Factor Weights</span>
                <span className={totalWeight === 100 ? 'text-emerald-700' : 'text-amber-700'}>Total: {totalWeight} points</span>
              </div>
              {ALLOC_FIELDS.map(({ key, label }) => (
                <label key={key} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-0.5 text-xs text-slate-700">
                  <span>{label}</span>
                  <span className="w-8 text-right font-semibold text-navy-800">{allocRule[key]}</span>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    disabled={!canEdit}
                    value={allocRule[key]}
                    className="col-span-2 accent-navy-700"
                    onChange={(e) => setAllocRule({ ...allocRule, [key]: Number(e.target.value) })}
                  />
                </label>
              ))}
            </div>
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={allocRule.enabled}
                  onChange={(e) => setAllocRule({ ...allocRule, enabled: e.target.checked })}
                />
                Enable simulated automatic allocation policy
              </label>
              <div>
                <label className="label">Minimum Score Margin for Reassignment</label>
                <input
                  type="number"
                  disabled={!canEdit}
                  className="input"
                  min={0}
                  max={50}
                  value={allocRule.minScoreMargin}
                  onChange={(e) => setAllocRule({ ...allocRule, minScoreMargin: Number(e.target.value) || 0 })}
                />
                <span className="text-[11px] text-slate-500">Only propose moving an account when the target RM scores at least this many points higher.</span>
              </div>
              <div>
                <label className="label">Maximum Account Moves per Batch</label>
                <input
                  type="number"
                  disabled={!canEdit}
                  className="input"
                  min={1}
                  max={200}
                  value={allocRule.maxMovesPerBatch}
                  onChange={(e) => setAllocRule({ ...allocRule, maxMovesPerBatch: Number(e.target.value) || 1 })}
                />
              </div>
              <label className="flex items-center gap-2 pt-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={allocRule.moveOpenItemsByDefault}
                  onChange={(e) => setAllocRule({ ...allocRule, moveOpenItemsByDefault: e.target.checked })}
                />
                Move open PTPs, tasks, planned visits, and scheduled calls with reassigned accounts by default
              </label>
            </div>
          </div>
        </Section>
      )}

      {view === 'escalation' && (
        <Section
          title="Escalation Triggers & SLA Timeframes"
          subtitle="Configure thresholds for auto-detecting RM escalations and supervisor/Head Office SLA response windows"
          action={
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!canEdit}
              onClick={() => act(() => saveEscalationConfig(escRules), 'Escalation rules & SLA timeframes saved')}
            >
              <Save size={14} /> Save Escalation Rules
            </button>
          }
        >
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-3 rounded-lg border border-slate-200 p-4">
              <h4 className="text-xs font-bold uppercase tracking-wide text-navy-800">Detection Triggers</h4>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Broken PTP Trigger Count</label>
                  <input
                    type="number"
                    disabled={!canEdit}
                    className="input"
                    min={1}
                    value={escRules.brokenPtpThreshold}
                    onChange={(e) => setEscRules({ ...escRules, brokenPtpThreshold: Number(e.target.value) || 1 })}
                  />
                </div>
                <div>
                  <label className="label">No-Contact Days Threshold</label>
                  <input
                    type="number"
                    disabled={!canEdit}
                    className="input"
                    min={1}
                    value={escRules.noContactDays}
                    onChange={(e) => setEscRules({ ...escRules, noContactDays: Number(e.target.value) || 1 })}
                  />
                </div>
                <div>
                  <label className="label">Overdue Task Grace (Days)</label>
                  <input
                    type="number"
                    disabled={!canEdit}
                    className="input"
                    min={0}
                    value={escRules.overdueTaskGraceDays}
                    onChange={(e) => setEscRules({ ...escRules, overdueTaskGraceDays: Number(e.target.value) || 0 })}
                  />
                </div>
                <div>
                  <label className="label">Target Shortfall Alert (%)</label>
                  <input
                    type="number"
                    disabled={!canEdit}
                    className="input"
                    min={1}
                    max={100}
                    value={escRules.targetShortfallPct}
                    onChange={(e) => setEscRules({ ...escRules, targetShortfallPct: Number(e.target.value) || 50 })}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 pt-1 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={escRules.geofenceAlertEnabled}
                  onChange={(e) => setEscRules({ ...escRules, geofenceAlertEnabled: e.target.checked })}
                />
                Automatically raise High-severity escalation on visit geofence breach
              </label>
            </div>

            <div className="space-y-3 rounded-lg border border-slate-200 p-4">
              <h4 className="text-xs font-bold uppercase tracking-wide text-navy-800">SLA Response Timeframes (Days)</h4>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label flex items-center gap-1.5"><StatusBadge status="Critical" /> SLA (Days)</label>
                  <input type="number" disabled={!canEdit} className="input" min={1} value={escRules.criticalSlaDays} onChange={(e) => setEscRules({ ...escRules, criticalSlaDays: Number(e.target.value) || 1 })} />
                </div>
                <div>
                  <label className="label flex items-center gap-1.5"><StatusBadge status="High" /> SLA (Days)</label>
                  <input type="number" disabled={!canEdit} className="input" min={1} value={escRules.highSlaDays} onChange={(e) => setEscRules({ ...escRules, highSlaDays: Number(e.target.value) || 1 })} />
                </div>
                <div>
                  <label className="label flex items-center gap-1.5"><StatusBadge status="Medium" /> SLA (Days)</label>
                  <input type="number" disabled={!canEdit} className="input" min={1} value={escRules.mediumSlaDays} onChange={(e) => setEscRules({ ...escRules, mediumSlaDays: Number(e.target.value) || 1 })} />
                </div>
                <div>
                  <label className="label flex items-center gap-1.5"><StatusBadge status="Low" /> SLA (Days)</label>
                  <input type="number" disabled={!canEdit} className="input" min={1} value={escRules.lowSlaDays} onChange={(e) => setEscRules({ ...escRules, lowSlaDays: Number(e.target.value) || 1 })} />
                </div>
              </div>
              <div>
                <label className="label">Auto-Escalate Unresolved Cases to Head Office After (Days)</label>
                <input
                  type="number"
                  disabled={!canEdit}
                  className="input"
                  min={1}
                  value={escRules.autoEscalateToHeadDays}
                  onChange={(e) => setEscRules({ ...escRules, autoEscalateToHeadDays: Number(e.target.value) || 1 })}
                />
              </div>
            </div>
          </div>
        </Section>
      )}
    </div>
  );
}
