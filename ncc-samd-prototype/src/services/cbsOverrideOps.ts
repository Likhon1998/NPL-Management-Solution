/**
 * Override / correct customer & collateral data received incomplete or wrong from CBS.
 * Does not change CBS loan balances — only local SAM master data + audit trail.
 */
import type { Collateral, Customer, KycStatus } from '../types';
import { createAuditLog, pushNotification, updateRecord } from './repository';
import { getAll, getItem } from './storage';
import { getActor } from './session';
import { formatBDT } from '../utils/format';

const MODULE = 'Loan Monitoring';

export type CbsCustomerOverrideInput = {
  customerId: string;
  reason: string;
  name?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  district?: string;
  nid?: string;
  tin?: string;
  businessName?: string;
  businessType?: string;
  occupation?: string;
  kycStatus?: KycStatus;
};

export type CbsCollateralOverrideInput = {
  collateralId: string;
  reason: string;
  type?: string;
  description?: string;
  ownerName?: string;
  location?: string;
  mortgageType?: string;
  marketValue?: number;
  forcedSaleValue?: number;
  valuationDate?: string;
  valuer?: string;
  lienStatus?: Collateral['lienStatus'];
  status?: Collateral['status'];
  insurancePolicyNo?: string;
  insuranceCompany?: string;
  insuranceExpiry?: string;
  insuredValue?: number;
};

function needReason(reason: string) {
  const r = reason.trim();
  if (r.length < 10) throw new Error('Enter a correction reason (at least 10 characters) explaining the CBS data issue.');
  return r;
}

function changedKeys<T extends Record<string, unknown>>(before: T, after: Partial<T>): string[] {
  return Object.keys(after).filter((k) => {
    const nk = k as keyof T;
    return after[nk] !== undefined && String(after[nk] ?? '') !== String(before[nk] ?? '');
  });
}

/** Correct borrower / customer master fields when CBS feed was wrong or incomplete. */
export function overrideCustomerFromCbs(input: CbsCustomerOverrideInput): Customer {
  const c = getItem('customers', input.customerId);
  if (!c) throw new Error('Borrower not found.');
  const reason = needReason(input.reason);

  const patch: Partial<Customer> = {};
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.contactPerson !== undefined) patch.contactPerson = input.contactPerson.trim() || undefined;
  if (input.phone !== undefined) {
    if (!/^[0-9+\-\s]{7,20}$/.test(input.phone.trim())) throw new Error('Enter a valid phone number.');
    patch.phone = input.phone.trim();
  }
  if (input.email !== undefined) {
    const e = input.email.trim();
    if (e && !/^\S+@\S+\.\S+$/.test(e)) throw new Error('Enter a valid email address.');
    patch.email = e;
  }
  if (input.address !== undefined) patch.address = input.address.trim();
  if (input.district !== undefined) patch.district = input.district.trim();
  if (input.nid !== undefined) patch.nid = input.nid.trim();
  if (input.tin !== undefined) patch.tin = input.tin.trim();
  if (input.businessName !== undefined) patch.businessName = input.businessName.trim();
  if (input.businessType !== undefined) patch.businessType = input.businessType.trim();
  if (input.occupation !== undefined) patch.occupation = input.occupation.trim() || undefined;
  if (input.kycStatus !== undefined) patch.kycStatus = input.kycStatus;

  const beforeMap = c as unknown as Record<string, unknown>;
  const keys = changedKeys(beforeMap, patch as Record<string, unknown>);
  if (!keys.length) throw new Error('No customer fields changed. Update at least one value before saving the override.');

  const updated = updateRecord('customers', c.id, patch, {
    action: 'CBS_DATA_OVERRIDE',
    description: `CBS override on customer ${c.cif} / ${c.name}: ${keys.join(', ')}. Reason: ${reason}`,
  })!;
  const afterMap = updated as unknown as Record<string, unknown>;

  createAuditLog({
    module: MODULE,
    action: 'CBS_CUSTOMER_OVERRIDE',
    entityType: 'Customer',
    entityId: c.id,
    description: `${getActor().name} corrected CBS customer data for ${c.cif}: ${keys.join(', ')} — ${reason}`,
    before: Object.fromEntries(keys.map((k) => [k, beforeMap[k]])),
    after: Object.fromEntries(keys.map((k) => [k, afterMap[k]])),
  });

  pushNotification({
    title: 'CBS customer data overridden',
    message: `${c.name} (${c.cif}): ${keys.join(', ')} corrected locally. ${reason}`,
    type: 'Warning',
    route: `/documentation/borrowers/${c.id}`,
    source: 'CBS Override',
    audience: 'Supervisor',
  });

  return updated;
}

/** Correct collateral / security fields when CBS or feed data was wrong or incomplete. */
export function overrideCollateralFromCbs(input: CbsCollateralOverrideInput): Collateral {
  const col = getItem('collaterals', input.collateralId);
  if (!col) throw new Error('Collateral security not found.');
  const reason = needReason(input.reason);
  const loan = getItem('loans', col.loanId);

  const patch: Partial<Collateral> = {};
  if (input.type !== undefined) patch.type = input.type.trim();
  if (input.description !== undefined) patch.description = input.description.trim();
  if (input.ownerName !== undefined) patch.ownerName = input.ownerName.trim();
  if (input.location !== undefined) patch.location = input.location.trim();
  if (input.mortgageType !== undefined) patch.mortgageType = input.mortgageType.trim();
  if (input.marketValue !== undefined) {
    if (!Number.isFinite(input.marketValue) || input.marketValue <= 0) throw new Error('Market value must be greater than zero.');
    patch.marketValue = Math.round(input.marketValue);
  }
  if (input.forcedSaleValue !== undefined) {
    if (!Number.isFinite(input.forcedSaleValue) || input.forcedSaleValue <= 0) throw new Error('Forced sale value must be greater than zero.');
    patch.forcedSaleValue = Math.round(input.forcedSaleValue);
  }
  const nextMv = patch.marketValue ?? col.marketValue;
  const nextFsv = patch.forcedSaleValue ?? col.forcedSaleValue;
  if (nextFsv > nextMv) throw new Error('Forced sale value cannot exceed market value.');
  if (input.valuationDate !== undefined) patch.valuationDate = input.valuationDate;
  if (input.valuer !== undefined) patch.valuer = input.valuer.trim();
  if (input.lienStatus !== undefined) patch.lienStatus = input.lienStatus;
  if (input.status !== undefined) patch.status = input.status;
  if (input.insurancePolicyNo !== undefined) patch.insurancePolicyNo = input.insurancePolicyNo.trim() || undefined;
  if (input.insuranceCompany !== undefined) patch.insuranceCompany = input.insuranceCompany.trim() || undefined;
  if (input.insuranceExpiry !== undefined) patch.insuranceExpiry = input.insuranceExpiry || undefined;
  if (input.insuredValue !== undefined) {
    patch.insuredValue = input.insuredValue > 0 ? Math.round(input.insuredValue) : undefined;
  }

  const beforeMap = col as unknown as Record<string, unknown>;
  const keys = changedKeys(beforeMap, patch as Record<string, unknown>);
  if (!keys.length) throw new Error('No collateral fields changed. Update at least one value before saving the override.');

  const updated = updateRecord('collaterals', col.id, patch, {
    action: 'CBS_DATA_OVERRIDE',
    description: `CBS override on collateral ${col.id} (${loan?.accountNo ?? col.loanId}): ${keys.join(', ')}. Reason: ${reason}`,
  })!;
  const afterMap = updated as unknown as Record<string, unknown>;

  createAuditLog({
    module: MODULE,
    action: 'CBS_COLLATERAL_OVERRIDE',
    entityType: 'Collateral',
    entityId: col.id,
    description: `${getActor().name} corrected CBS collateral ${col.id} on ${loan?.accountNo ?? col.loanId}: ${keys.join(', ')} — ${reason}`,
    before: Object.fromEntries(keys.map((k) => [k, beforeMap[k]])),
    after: Object.fromEntries(keys.map((k) => [k, afterMap[k]])),
  });

  const mvNote = keys.includes('marketValue') ? ` Market value now ${formatBDT(updated.marketValue)}.` : '';
  pushNotification({
    title: 'CBS collateral data overridden',
    message: `${col.id} / ${loan?.accountNo ?? col.loanId}: ${keys.join(', ')} corrected locally.${mvNote} ${reason}`,
    type: 'Warning',
    route: `/collateral/securities/${col.id}`,
    source: 'CBS Override',
    audience: 'Supervisor',
  });

  return updated;
}

export function recentCbsOverrides(limit = 20) {
  return getAll('audit_logs')
    .filter((a) => a.action === 'CBS_CUSTOMER_OVERRIDE' || a.action === 'CBS_COLLATERAL_OVERRIDE' || a.action === 'CBS_DATA_OVERRIDE')
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, limit);
}
