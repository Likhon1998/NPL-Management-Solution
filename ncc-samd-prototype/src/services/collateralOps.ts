/**
 * Module 10 — Customer Collateral Security operations (VALIDATED + AUDITED).
 */
import type { Collateral, CollateralValuation } from '../types';
import { addMonths, formatBDT, todayISO } from '../utils/format';
import { getParamNumber } from './derived';
import { createAuditLog, createRecord, pushNotification, updateRecord } from './repository';
import { getActor } from './session';
import { getAll, getItem } from './storage';

export interface SecurityInput {
  loanId: string;
  type: string;
  mortgageType: string;
  description: string;
  ownerName: string;
  location: string;
  firstMarketValue?: number;
  firstValuationDate?: string;
  marketValue: number;
  forcedSaleValue: number;
  valuationDate: string;
  valuer: string;
  nextValuationDate?: string;
  lienStatus: Collateral['lienStatus'];
  status: Collateral['status'];
  insurancePolicyNo?: string;
  insuranceCompany?: string;
  insuranceIssueDate?: string;
  insuranceExpiry?: string;
  insuredValue?: number;
  reminderEnabled?: boolean;
  reminderDaysBefore?: number;
  reminderChannels?: ('SMS' | 'Email')[];
  reminderRecipients?: string;
}

function validateSecurityInput(input: SecurityInput): void {
  if (!input.loanId) throw new Error('Loan account is required.');
  if (!getItem('loans', input.loanId)) throw new Error('Selected loan account does not exist.');
  if (!input.type.trim()) throw new Error('Security type is required.');
  if (!input.description.trim()) throw new Error('Security description is required.');
  if (!input.ownerName.trim()) throw new Error('Owner name is required.');
  if (!input.location.trim()) throw new Error('Location is required.');
  const mv = Number(input.marketValue);
  const fsv = Number(input.forcedSaleValue);
  if (!Number.isFinite(mv) || mv <= 0) throw new Error('Present market value must be greater than zero.');
  if (!Number.isFinite(fsv) || fsv <= 0) throw new Error('Forced sale value must be greater than zero.');
  if (fsv > mv) throw new Error('Forced sale value cannot exceed present market value.');
  if (!input.valuationDate || input.valuationDate > todayISO()) {
    throw new Error('Valuation date is required and cannot be in the future.');
  }
  if (!input.valuer.trim()) throw new Error('Valuation vendor is required.');
  if (input.insuranceIssueDate && input.insuranceExpiry && input.insuranceExpiry < input.insuranceIssueDate) {
    throw new Error('Insurance expiry date must be on or after policy issue date.');
  }
}

export function createSecurity(input: SecurityInput): Collateral {
  validateSecurityInput(input);
  const valMonths = getParamNumber('COL_VALUATION_VALIDITY', 36);
  const firstMv = Number(input.firstMarketValue) > 0 ? Number(input.firstMarketValue) : Number(input.marketValue);
  const firstVd = input.firstValuationDate || input.valuationDate;
  const nextValDate = input.nextValuationDate || addMonths(input.valuationDate, valMonths);

  const col = createRecord(
    'collaterals',
    {
      loanId: input.loanId,
      type: input.type.trim(),
      mortgageType: input.mortgageType.trim() || 'Registered Mortgage',
      description: input.description.trim(),
      ownerName: input.ownerName.trim(),
      location: input.location.trim(),
      firstMarketValue: firstMv,
      firstValuationDate: firstVd,
      marketValue: Number(input.marketValue),
      forcedSaleValue: Number(input.forcedSaleValue),
      valuationDate: input.valuationDate,
      valuer: input.valuer.trim(),
      valuationCount: 1,
      nextValuationDate: nextValDate,
      lienStatus: input.lienStatus,
      status: input.status,
      insurancePolicyNo: input.insurancePolicyNo?.trim() || undefined,
      insuranceCompany: input.insuranceCompany?.trim() || undefined,
      insuranceIssueDate: input.insuranceIssueDate || undefined,
      insuranceExpiry: input.insuranceExpiry || undefined,
      insuredValue: input.insuredValue ? Number(input.insuredValue) : undefined,
      reminderEnabled: input.reminderEnabled ?? true,
      reminderDaysBefore: input.reminderDaysBefore ?? 60,
      reminderChannels: input.reminderChannels?.length ? input.reminderChannels : ['SMS', 'Email'],
      reminderRecipients: input.reminderRecipients?.trim() || 'Borrower, Assigned RM, Branch Manager',
    },
    {
      action: 'CREATE_SECURITY',
      description: `Added collateral security (${input.type}) on loan ${getItem('loans', input.loanId)?.accountNo ?? input.loanId}`,
    },
  );

  createRecord(
    'collateral_valuations',
    {
      collateralId: col.id,
      loanId: col.loanId,
      valuationNo: 1,
      valuationKind: 'Initial',
      valuationDate: col.valuationDate,
      nextValuationDate: nextValDate,
      valuationVendor: col.valuer,
      marketValue: col.marketValue,
      forcedSaleValue: col.forcedSaleValue,
      bbCompliant: true,
      remarks: 'Initial security valuation recorded on registration.',
      recordedByName: getActor().name,
    },
    { silent: true },
  );

  return col;
}

export function updateSecurity(collateralId: string, input: SecurityInput): Collateral {
  const existing = getItem('collaterals', collateralId);
  if (!existing) throw new Error('Collateral security not found.');
  validateSecurityInput(input);
  const valMonths = getParamNumber('COL_VALUATION_VALIDITY', 36);
  const nextValDate = input.nextValuationDate || addMonths(input.valuationDate, valMonths);

  const updated = updateRecord(
    'collaterals',
    collateralId,
    {
      loanId: input.loanId,
      type: input.type.trim(),
      mortgageType: input.mortgageType.trim() || existing.mortgageType,
      description: input.description.trim(),
      ownerName: input.ownerName.trim(),
      location: input.location.trim(),
      firstMarketValue: input.firstMarketValue ? Number(input.firstMarketValue) : existing.firstMarketValue ?? existing.marketValue,
      firstValuationDate: input.firstValuationDate || existing.firstValuationDate || existing.valuationDate,
      marketValue: Number(input.marketValue),
      forcedSaleValue: Number(input.forcedSaleValue),
      valuationDate: input.valuationDate,
      valuer: input.valuer.trim(),
      nextValuationDate: nextValDate,
      lienStatus: input.lienStatus,
      status: input.status,
      insurancePolicyNo: input.insurancePolicyNo?.trim() || undefined,
      insuranceCompany: input.insuranceCompany?.trim() || undefined,
      insuranceIssueDate: input.insuranceIssueDate || undefined,
      insuranceExpiry: input.insuranceExpiry || undefined,
      insuredValue: input.insuredValue ? Number(input.insuredValue) : undefined,
      reminderEnabled: input.reminderEnabled ?? existing.reminderEnabled ?? true,
      reminderDaysBefore: input.reminderDaysBefore ?? existing.reminderDaysBefore ?? 60,
      reminderChannels: input.reminderChannels?.length ? input.reminderChannels : existing.reminderChannels ?? ['SMS', 'Email'],
      reminderRecipients: input.reminderRecipients?.trim() || existing.reminderRecipients || 'Borrower, Assigned RM, Branch Manager',
    },
    {
      action: 'UPDATE_SECURITY',
      description: `Updated collateral security ${existing.id} (${input.type})`,
    },
  )!;
  return updated;
}

export interface BbValuationInput {
  collateralId: string;
  valuationKind: CollateralValuation['valuationKind'];
  valuationDate: string;
  nextValuationDate?: string;
  valuationVendor: string;
  bbEnlistmentRef?: string;
  marketValue: number;
  forcedSaleValue: number;
  bbCompliant: boolean;
  remarks?: string;
}

export function addBbValuationRecord(input: BbValuationInput): CollateralValuation {
  const col = getItem('collaterals', input.collateralId);
  if (!col) throw new Error('Select a valid security record.');
  const mv = Number(input.marketValue);
  const fsv = Number(input.forcedSaleValue);
  if (!Number.isFinite(mv) || mv <= 0) throw new Error('Present market value must be greater than zero.');
  if (!Number.isFinite(fsv) || fsv <= 0 || fsv > mv) {
    throw new Error('Forced sale value must be > 0 and cannot exceed present market value.');
  }
  if (!input.valuationDate || input.valuationDate > todayISO()) {
    throw new Error('Valuation date is required and cannot be in the future.');
  }
  if (!input.valuationVendor.trim()) throw new Error('Valuation vendor is required.');

  const valMonths = getParamNumber('COL_VALUATION_VALIDITY', 36);
  const nextValDate = input.nextValuationDate || addMonths(input.valuationDate, valMonths);
  const existingVals = getAll('collateral_valuations').filter((v) => v.collateralId === col.id);
  const nextNo = Math.max(col.valuationCount ?? 1, existingVals.length) + 1;

  const val = createRecord(
    'collateral_valuations',
    {
      collateralId: col.id,
      loanId: col.loanId,
      valuationNo: nextNo,
      valuationKind: input.valuationKind,
      valuationDate: input.valuationDate,
      nextValuationDate: nextValDate,
      valuationVendor: input.valuationVendor.trim(),
      bbEnlistmentRef: input.bbEnlistmentRef?.trim() || undefined,
      marketValue: mv,
      forcedSaleValue: fsv,
      previousMarketValue: col.marketValue,
      bbCompliant: input.bbCompliant,
      remarks: (input.remarks ?? '').trim() || 'Bangladesh Bank compliant security valuation recorded.',
      recordedByName: getActor().name,
    },
    {
      action: 'ADD_BB_VALUATION',
      description: `BB Valuation #${nextNo} recorded for ${col.id}: Market value ${formatBDT(mv)} (FSV ${formatBDT(fsv)}) by ${input.valuationVendor}`,
    },
  );

  // Update Collateral present market value, valuation date, count, and next valuation date while preserving firstMarketValue
  updateRecord(
    'collaterals',
    col.id,
    {
      firstMarketValue: col.firstMarketValue ?? col.marketValue,
      firstValuationDate: col.firstValuationDate ?? col.valuationDate,
      marketValue: mv,
      forcedSaleValue: fsv,
      valuationDate: input.valuationDate,
      valuer: input.valuationVendor.trim(),
      valuationCount: nextNo,
      nextValuationDate: nextValDate,
    },
    {
      action: 'REVALUED',
      description: `Present valuation updated for ${col.id} to ${formatBDT(mv)} (Valuation #${nextNo})`,
    },
  );

  return val;
}

export interface InsuranceReminderSettingsInput {
  reminderEnabled: boolean;
  reminderDaysBefore: number;
  reminderChannels: ('SMS' | 'Email')[];
  reminderRecipients: string;
}

export function updateSecurityReminderSettings(collateralId: string, settings: InsuranceReminderSettingsInput): Collateral {
  const col = getItem('collaterals', collateralId);
  if (!col) throw new Error('Collateral security not found.');
  if (!settings.reminderChannels.length) throw new Error('Select at least one reminder channel (SMS or Email).');
  if (!settings.reminderRecipients.trim()) throw new Error('Specify at least one reminder recipient.');

  return updateRecord(
    'collaterals',
    collateralId,
    {
      reminderEnabled: settings.reminderEnabled,
      reminderDaysBefore: Math.max(7, Math.min(180, Number(settings.reminderDaysBefore) || 60)),
      reminderChannels: settings.reminderChannels,
      reminderRecipients: settings.reminderRecipients.trim(),
    },
    {
      action: 'UPDATE_INSURANCE_REMINDER_CONFIG',
      description: `Updated insurance reminder settings for ${col.id} (${settings.reminderChannels.join('+')} · ${settings.reminderDaysBefore}d before · ${settings.reminderRecipients})`,
    },
  )!;
}

export function applyDefaultReminderRuleToExpiring(settings: InsuranceReminderSettingsInput): number {
  if (!settings.reminderChannels.length) throw new Error('Select at least one reminder channel.');
  if (!settings.reminderRecipients.trim()) throw new Error('Specify reminder recipients.');
  const targets = getAll('collaterals').filter((c) => c.status === 'Held' && !!c.insuranceExpiry);
  targets.forEach((c) => {
    updateRecord(
      'collaterals',
      c.id,
      {
        reminderEnabled: settings.reminderEnabled,
        reminderDaysBefore: Math.max(7, Math.min(180, Number(settings.reminderDaysBefore) || 60)),
        reminderChannels: settings.reminderChannels,
        reminderRecipients: settings.reminderRecipients.trim(),
      },
      { silent: true },
    );
  });
  createAuditLog({
    module: 'Customer Collateral Security',
    action: 'BULK_INSURANCE_REMINDER_CONFIG',
    entityType: 'Collateral',
    entityId: 'INSURANCE_POLICY_GROUP',
    description: `Applied insurance reminder configuration (${settings.reminderChannels.join(', ')}, ${settings.reminderDaysBefore}d lead, recipients: ${settings.reminderRecipients}) to ${targets.length} insured collateral records.`,
  });
  return targets.length;
}

export function sendSimulatedInsuranceReminder(collateralId: string): { channels: ('SMS' | 'Email')[] } {
  const col = getItem('collaterals', collateralId);
  if (!col) throw new Error('Collateral security not found.');
  const loan = getItem('loans', col.loanId);
  if (!loan) throw new Error('Linked loan account not found.');
  const cust = getItem('customers', loan.customerId);
  const channels: ('SMS' | 'Email')[] = col.reminderChannels?.length ? col.reminderChannels : ['SMS', 'Email'];
  const recipients = col.reminderRecipients || 'Borrower, Assigned RM';
  const now = new Date().toISOString();

  channels.forEach((ch) => {
    const gatewayOk = getAll('gateways').some((g) => g.channel === ch && g.status === 'Active');
    createRecord(
      'reminders',
      {
        loanId: loan.id,
        customerId: loan.customerId,
        channel: ch,
        message: `[SIMULATED INSURANCE REMINDER] Policy ${col.insurancePolicyNo || col.id} (${col.type}) for A/C ${loan.accountNo} (${cust?.name ?? ''}) expires on ${col.insuranceExpiry ?? 'N/A'}. Recipients: ${recipients}. No real message sent.`,
        status: gatewayOk ? 'Delivered' : 'Failed',
        sentAt: now,
        source: 'Manual',
        failureReason: gatewayOk ? undefined : `No active ${ch} gateway (simulated)`,
      },
      { silent: true },
    );
  });

  createAuditLog({
    module: 'Customer Collateral Security',
    action: 'SIMULATED_INSURANCE_REMINDER',
    entityType: 'Collateral',
    entityId: col.id,
    description: `Dispatched simulated ${channels.join(' & ')} insurance expiry reminder for ${col.id} (Policy ${col.insurancePolicyNo ?? 'N/A'}) to ${recipients}.`,
  });
  pushNotification({
    title: 'Simulated insurance reminder logged',
    message: `${channels.join(' & ')} reminder simulated for ${col.type} (${loan.accountNo}) → ${recipients}.`,
    type: 'Info',
    route: '/collateral?tab=insurance',
    source: 'Collateral Security',
  });
  return { channels };
}
