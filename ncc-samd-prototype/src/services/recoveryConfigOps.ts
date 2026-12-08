import type {
  BranchTargetConfig,
  DpdBucketRule,
  ProductTargetConfig,
  RecoveryConfig,
  RegionTargetConfig,
} from '../types';
import { createAuditLog, updateRecord } from './repository';
import { getAll, getItem } from './storage';

const MODULE = 'System Administration';

export function getActiveRecoveryConfig(): RecoveryConfig | undefined {
  const list = getAll('recovery_configs');
  return list.find((c) => c.status === 'Active') ?? list[0];
}

function requireConfig(): RecoveryConfig {
  const cfg = getActiveRecoveryConfig();
  if (!cfg) throw new Error('No active Recovery Configuration record exists.');
  return cfg;
}

export function saveRecoveryTargets(input: {
  regionTargets: RegionTargetConfig[];
  branchTargets: BranchTargetConfig[];
  productTargets: ProductTargetConfig[];
}): RecoveryConfig {
  const cfg = requireConfig();
  for (const r of input.regionTargets) {
    const label = getItem('regions', r.regionId)?.name ?? r.regionId;
    if (!Number.isFinite(r.monthlyTarget) || r.monthlyTarget < 0) throw new Error(`Invalid monthly target for ${label}.`);
    if (!Number.isFinite(r.quarterlyTarget) || r.quarterlyTarget < 0) throw new Error(`Invalid quarterly target for ${label}.`);
  }
  for (const b of input.branchTargets) {
    const label = getItem('branches', b.branchId)?.name ?? b.branchId;
    if (!Number.isFinite(b.monthlyTarget) || b.monthlyTarget < 0) throw new Error(`Invalid monthly target for ${label}.`);
    if (!Number.isFinite(b.quarterlyTarget) || b.quarterlyTarget < 0) throw new Error(`Invalid quarterly target for ${label}.`);
  }
  for (const p of input.productTargets) {
    if (!Number.isFinite(p.monthlyTarget) || p.monthlyTarget < 0) throw new Error(`Invalid monthly target for ${p.product}.`);
    if (!Number.isFinite(p.recoveryRateGoalPct) || p.recoveryRateGoalPct < 0 || p.recoveryRateGoalPct > 100) {
      throw new Error(`Target recovery rate for ${p.product} must be between 0% and 100%.`);
    }
  }
  const updated = updateRecord(
    'recovery_configs',
    cfg.id,
    {
      regionTargets: input.regionTargets,
      branchTargets: input.branchTargets,
      productTargets: input.productTargets,
    },
    {
      action: 'UPDATE_RECOVERY_TARGETS',
      description: `Updated recovery targets across ${input.regionTargets.length} region(s), ${input.branchTargets.length} branch(es), and ${input.productTargets.length} product(s).`,
    },
  )!;
  return updated;
}

export function saveDpdBuckets(dpdBuckets: DpdBucketRule[]): RecoveryConfig {
  const cfg = requireConfig();
  if (!dpdBuckets.length) throw new Error('At least one DPD bucket threshold is required.');
  for (const b of dpdBuckets) {
    if (!b.label.trim()) throw new Error('Every DPD bucket must have a label.');
    if (!Number.isFinite(b.minDpd) || b.minDpd < 0) throw new Error(`Invalid min DPD on bucket "${b.label}".`);
    if (!Number.isFinite(b.maxDpd) || b.maxDpd < b.minDpd) throw new Error(`Max DPD must be >= min DPD on bucket "${b.label}".`);
  }
  const updated = updateRecord(
    'recovery_configs',
    cfg.id,
    { dpdBuckets },
    {
      action: 'UPDATE_DPD_BUCKETS',
      description: `Updated ${dpdBuckets.length} DPD bucket threshold rules.`,
    },
  )!;

  // Sync matching classification DPD parameters in global parameters if present
  const paramMap: Record<string, string> = {
    SMA: 'CLS_SMA_DPD',
    'Sub-Standard': 'CLS_SS_DPD',
    Doubtful: 'CLS_DF_DPD',
    'Bad/Loss': 'CLS_BL_DPD',
  };
  const params = getAll('parameters');
  for (const [cls, code] of Object.entries(paramMap)) {
    const bucket = dpdBuckets.find((b) => b.classification === cls);
    const param = params.find((p) => p.code === code);
    if (bucket && param && Number(param.value) !== bucket.minDpd) {
      updateRecord('parameters', param.id, { value: String(bucket.minDpd) }, { silent: true });
    }
  }
  createAuditLog({
    module: MODULE,
    action: 'SYNC_CLS_DPD_PARAMETERS',
    entityType: 'Parameter',
    entityId: 'CLS_*',
    description: 'Synchronized DPD classification thresholds with Global System Parameters.',
  });
  return updated;
}

export function saveWorkloadCaps(rmWorkloadCap: RecoveryConfig['rmWorkloadCap']): RecoveryConfig {
  const cfg = requireConfig();
  if (!Number.isFinite(rmWorkloadCap.maxAccountsPerRm) || rmWorkloadCap.maxAccountsPerRm < 1) {
    throw new Error('Max accounts per RM must be at least 1.');
  }
  if (!Number.isFinite(rmWorkloadCap.maxExposurePerRm) || rmWorkloadCap.maxExposurePerRm <= 0) {
    throw new Error('Max exposure per RM must be greater than zero.');
  }
  if (!Number.isFinite(rmWorkloadCap.maxHighDpdAccounts) || rmWorkloadCap.maxHighDpdAccounts < 1) {
    throw new Error('Max high-DPD accounts per RM must be at least 1.');
  }
  if (!Number.isFinite(rmWorkloadCap.maxOpenTasks) || rmWorkloadCap.maxOpenTasks < 1) {
    throw new Error('Max open tasks per RM must be at least 1.');
  }
  return updateRecord(
    'recovery_configs',
    cfg.id,
    { rmWorkloadCap },
    {
      action: 'UPDATE_WORKLOAD_CAPS',
      description: `Updated RM workload caps: max ${rmWorkloadCap.maxAccountsPerRm} accounts, max ${rmWorkloadCap.maxHighDpdAccounts} high-DPD, enforce=${String(rmWorkloadCap.enforceOnAutoAllocation)}.`,
    },
  )!;
}

export function saveAutoAllocationConfig(autoAllocationRule: RecoveryConfig['autoAllocationRule']): RecoveryConfig {
  const cfg = requireConfig();
  const weights = [
    autoAllocationRule.geographyWeight,
    autoAllocationRule.borrowerTypeWeight,
    autoAllocationRule.productWeight,
    autoAllocationRule.dpdBucketWeight,
    autoAllocationRule.workloadWeight,
    autoAllocationRule.effectivenessWeight,
  ];
  if (weights.some((x) => !Number.isFinite(x) || x < 0 || x > 100)) {
    throw new Error('Every allocation weight must be between 0 and 100.');
  }
  if (!Number.isFinite(autoAllocationRule.minScoreMargin) || autoAllocationRule.minScoreMargin < 0) {
    throw new Error('Minimum score margin must be 0 or higher.');
  }
  if (!Number.isFinite(autoAllocationRule.maxMovesPerBatch) || autoAllocationRule.maxMovesPerBatch < 1) {
    throw new Error('Maximum moves per batch must be at least 1.');
  }
  return updateRecord(
    'recovery_configs',
    cfg.id,
    { autoAllocationRule },
    {
      action: 'UPDATE_AUTO_ALLOCATION_RULES',
      description: `Updated auto-allocation rules (margin ${autoAllocationRule.minScoreMargin}, max batch ${autoAllocationRule.maxMovesPerBatch}, move open items=${String(autoAllocationRule.moveOpenItemsByDefault)}).`,
    },
  )!;
}

export function saveEscalationConfig(escalationRules: RecoveryConfig['escalationRules']): RecoveryConfig {
  const cfg = requireConfig();
  if (escalationRules.brokenPtpThreshold < 1) throw new Error('Broken PTP threshold must be at least 1.');
  if (escalationRules.noContactDays < 1) throw new Error('No-contact days threshold must be at least 1.');
  if (escalationRules.overdueTaskGraceDays < 0) throw new Error('Overdue task grace days cannot be negative.');
  if (escalationRules.targetShortfallPct < 1 || escalationRules.targetShortfallPct > 100) {
    throw new Error('Target shortfall alert threshold must be between 1% and 100%.');
  }
  if (escalationRules.autoEscalateToHeadDays < 1) {
    throw new Error('Auto-escalate to Head Office timeframe must be at least 1 day.');
  }
  return updateRecord(
    'recovery_configs',
    cfg.id,
    { escalationRules },
    {
      action: 'UPDATE_ESCALATION_RULES',
      description: `Updated escalation rules & SLA timeframes (Broken PTP >= ${escalationRules.brokenPtpThreshold}, No contact >= ${escalationRules.noContactDays}d, Auto-escalate HO after ${escalationRules.autoEscalateToHeadDays}d).`,
    },
  )!;
}
