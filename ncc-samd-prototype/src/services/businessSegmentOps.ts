/**
 * Manual Business Segment Update — correct missing/wrong CBS business segment
 * on a customer and/or loan (Corporate / SME / Retail / Cards + retail subtype).
 */
import type { BorrowerType, Customer, Loan, RetailType } from '../types';
import { createAuditLog, pushNotification, updateRecord } from './repository';
import { updateLoanAndRefreshRelatedData } from './loanService';
import { getActor } from './session';
import { getAll, getItem } from './storage';

const MODULE = 'Loan Monitoring';
export const BUSINESS_SEGMENTS: BorrowerType[] = ['Corporate', 'SME', 'Retail', 'Cards'];
export const RETAIL_TYPES: RetailType[] = ['Home', 'Car', 'Personal'];

const RETAIL_PRODUCT: Record<string, RetailType> = {
  'Home Loan': 'Home',
  'Car Loan': 'Car',
  'Personal Loan': 'Personal',
};

export function formatSegment(borrowerType?: string | null, retailType?: string | null) {
  if (!borrowerType) return 'Missing / not set';
  return retailType ? `${borrowerType} · ${retailType}` : borrowerType;
}

export function segmentLooksIncomplete(c: Pick<Customer, 'borrowerType' | 'retailType'>) {
  if (!c.borrowerType) return true;
  if (c.borrowerType === 'Retail' && !c.retailType) return true;
  if (c.borrowerType !== 'Retail' && c.retailType) return true;
  return false;
}

function needReason(reason: string) {
  const r = reason.trim();
  if (r.length < 10) throw new Error('Enter a correction reason (at least 10 characters) explaining the CBS segment issue.');
  return r;
}

function validateSegment(segment: BorrowerType, retailType?: RetailType) {
  if (!BUSINESS_SEGMENTS.includes(segment)) throw new Error('Select a valid business segment (Corporate, SME, Retail or Cards).');
  if (segment === 'Retail' && !retailType) throw new Error('Select a retail subtype (Home, Car or Personal).');
  if (segment !== 'Retail' && retailType) throw new Error('Retail subtype applies only when segment is Retail.');
}

function retailForLoan(loan: Loan, segment: BorrowerType, retailType?: RetailType): RetailType | undefined {
  if (segment !== 'Retail') return undefined;
  return RETAIL_PRODUCT[loan.product] ?? retailType;
}

export interface ManualSegmentUpdateInput {
  /** Update by customer master (applies to customer; optionally cascades to loans). */
  customerId?: string;
  /** Update starting from a loan (also updates the linked customer master). */
  loanId?: string;
  segment: BorrowerType;
  retailType?: RetailType;
  /** Optional industry / business-type correction alongside segment */
  businessType?: string;
  reason: string;
  /** When true (default), sync retailType on all of the customer's live loans */
  cascadeToLoans?: boolean;
}

export interface ManualSegmentUpdateResult {
  customer: Customer;
  loansUpdated: number;
  fromLabel: string;
  toLabel: string;
}

/** Manually set business segment when CBS value is missing or incorrect. */
export function updateBusinessSegmentManually(input: ManualSegmentUpdateInput): ManualSegmentUpdateResult {
  const reason = needReason(input.reason);
  validateSegment(input.segment, input.retailType);

  let customerId = input.customerId;
  if (!customerId && input.loanId) {
    const loan = getItem('loans', input.loanId);
    if (!loan) throw new Error('Loan not found.');
    customerId = loan.customerId;
  }
  if (!customerId) throw new Error('Select a customer or loan.');

  const customer = getItem('customers', customerId);
  if (!customer) throw new Error('Borrower / customer not found.');

  const nextRetail: RetailType | undefined = input.segment === 'Retail' ? input.retailType : undefined;
  const fromLabel = formatSegment(customer.borrowerType, customer.retailType);
  const toLabel = formatSegment(input.segment, nextRetail);

  const cascade = input.cascadeToLoans !== false;
  const loans = getAll('loans').filter((l) => l.customerId === customer.id);
  const focusLoanId = input.loanId;
  const targets = cascade ? loans : focusLoanId ? loans.filter((l) => l.id === focusLoanId) : [];

  const loansNeedingSync = targets.filter((loan) => {
    const nextLoanRetail = retailForLoan(loan, input.segment, nextRetail);
    return (loan.retailType ?? undefined) !== (nextLoanRetail ?? undefined);
  });

  const sameSegment = customer.borrowerType === input.segment && (customer.retailType ?? undefined) === (nextRetail ?? undefined);
  const businessType = input.businessType?.trim();
  const sameBiz = businessType === undefined || businessType === '' || businessType === customer.businessType;
  if (sameSegment && sameBiz && loansNeedingSync.length === 0) {
    throw new Error('No change detected. Pick a different segment (or business type) before saving.');
  }

  let updated = customer;
  if (!sameSegment || !sameBiz) {
    const patch: Partial<Customer> = {
      borrowerType: input.segment,
      retailType: nextRetail,
    };
    if (businessType) patch.businessType = businessType;
    // Ensure non-Retail clears a leftover retailType key in persisted JSON
    if (input.segment !== 'Retail') patch.retailType = undefined;

    updated = updateRecord('customers', customer.id, patch, {
      action: 'BUSINESS_SEGMENT_UPDATED',
      description: `Manual business segment update for ${customer.cif} / ${customer.name}: ${fromLabel} → ${toLabel}. Reason: ${reason}`,
    })!;
  }

  let loansUpdated = 0;
  for (const loan of loansNeedingSync) {
    const nextLoanRetail = retailForLoan(loan, input.segment, nextRetail);
    const saved = updateLoanAndRefreshRelatedData(
      loan.id,
      { retailType: nextLoanRetail },
      {
        action: 'BUSINESS_SEGMENT_LOAN_SYNC',
        description: `Loan ${loan.accountNo} retail/segment flag synced to ${toLabel} after manual CBS segment correction`,
      },
    );
    if (saved) loansUpdated += 1;
  }

  createAuditLog({
    module: MODULE,
    action: 'MANUAL_BUSINESS_SEGMENT_UPDATE',
    entityType: 'Customer',
    entityId: customer.id,
    description: `${getActor().name} manually corrected CBS business segment for ${customer.cif}: ${fromLabel} → ${toLabel}${loansUpdated ? ` (${loansUpdated} loan flag(s) synced)` : ''}. ${reason}`,
    before: { borrowerType: customer.borrowerType, retailType: customer.retailType, businessType: customer.businessType },
    after: { borrowerType: updated.borrowerType, retailType: updated.retailType, businessType: updated.businessType, loansUpdated },
  });

  pushNotification({
    title: 'Business segment updated manually',
    message: `${customer.name} (${customer.cif}): ${fromLabel} → ${toLabel}. ${reason}`,
    type: 'Warning',
    route: `/documentation/borrowers/${customer.id}`,
    source: 'Business Segment',
    audience: 'Supervisor',
  });

  return { customer: updated, loansUpdated, fromLabel, toLabel };
}

export function recentBusinessSegmentUpdates(limit = 20) {
  return getAll('audit_logs')
    .filter((a) => a.action === 'MANUAL_BUSINESS_SEGMENT_UPDATE' || a.action === 'BUSINESS_SEGMENT_UPDATED')
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, limit);
}
