import type { Option } from '../types';

/** CBS sub-product names grouped by loan product. Names are distinct from the parent product. */
export const SUB_PRODUCTS: Record<string, string[]> = {
  'Term Loan': ['Industrial Term Loan', 'Commercial Term Loan', 'Project Bridging Term Loan'],
  'Working Capital': ['Cash Credit Working Capital', 'Overdraft Working Capital', 'SOD Working Capital'],
  'Project Loan': ['Greenfield Project Loan', 'Expansion Project Loan'],
  'Trade Finance (LTR)': ['Import LTR', 'Export LTR'],
  'Demand Loan': ['Demand Loan against FDR', 'Demand Loan against Work Order'],
  'SME Term Loan': ['SME Machinery Term Loan', 'SME Construction Term Loan'],
  'SME Working Capital': ['SME Cash Credit', 'SME Overdraft'],
  'Agri Loan': ['Crop Loan', 'Agri Equipment Loan', 'Fisheries Loan'],
  'Cash Credit (Hypo)': ['Hypothecation Cash Credit', 'Pledge Cash Credit'],
  'Home Loan': ['Apartment Purchase Loan', 'Home Construction Loan', 'Home Renovation Loan'],
  'Car Loan': ['New Car Loan', 'Reconditioned Car Loan'],
  'Personal Loan': ['Salaried Personal Loan', 'Professional Personal Loan', 'Consumer Durable Loan'],
  'Credit Card – Classic': ['Classic Domestic Card', 'Classic International Card'],
  'Credit Card – Gold': ['Gold Domestic Card', 'Gold International Card'],
  'Credit Card – Platinum': ['Platinum Domestic Card', 'Platinum International Card'],
};

export interface SubProductLoan {
  id?: string;
  accountNo?: string;
  product: string;
  subProduct?: string;
}

export function allSubProductNames(): string[] {
  return [...new Set(Object.values(SUB_PRODUCTS).flat())].sort((a, b) => a.localeCompare(b));
}

export function subProductsFor(product?: string): string[] {
  if (product && SUB_PRODUCTS[product]) return SUB_PRODUCTS[product];
  if (!product) return allSubProductNames();
  return ['General Facility'];
}

function hashKey(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Stable CBS catalogue name for a loan that has no stored sub-product name. */
export function assignSubProduct(product: string, key: string): string {
  const list = subProductsFor(product);
  return list[hashKey(`${product}|${key}`) % list.length];
}

export function resolveSubProduct(loan: SubProductLoan): string {
  const stored = loan.subProduct?.trim();
  if (stored) return stored;
  return assignSubProduct(loan.product, loan.accountNo || loan.id || '');
}

export function canonicalSubProduct(product: string, name: string): string | undefined {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return undefined;
  return subProductsFor(product).find((n) => n.toLowerCase() === wanted);
}

/** True when the name belongs to a different configured product. */
export function subProductBelongsElsewhere(product: string, name: string): boolean {
  const wanted = name.trim().toLowerCase();
  if (!wanted || canonicalSubProduct(product, name)) return false;
  return Object.entries(SUB_PRODUCTS).some(([p, names]) => p !== product && names.some((n) => n.toLowerCase() === wanted));
}

export function subProductOptions(product?: string): Option[] {
  return subProductsFor(product).map((n) => ({ value: n, label: n }));
}

export function subProductFilterOptions(loans?: SubProductLoan[], product?: string): Option[] {
  const names = new Set(product ? subProductsFor(product) : allSubProductNames());
  loans?.forEach((loan) => {
    if (product && loan.product !== product) return;
    names.add(resolveSubProduct(loan));
  });
  return [...names].filter(Boolean).sort((a, b) => a.localeCompare(b)).map((n) => ({ value: n, label: n }));
}

export function matchesSubProduct(loan: SubProductLoan, filter: string): boolean {
  if (!filter) return true;
  return resolveSubProduct(loan) === filter;
}
