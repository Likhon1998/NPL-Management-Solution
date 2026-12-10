import type { PortfolioFilters } from '../../services/monitoring';

export const loanDetailsPath = (loanId: string, tab?: string) => `/loan-monitoring/loans/${loanId}${tab ? `?tab=${tab}` : ''}`;

/** Link to the Loan Account List carrying the active dashboard filters. `view` = all | overdue | sma | npl. */
export function loanListLink(f: PortfolioFilters, view = 'all'): string {
  const p = new URLSearchParams({ tab: 'accounts' });
  if (view !== 'all') p.set('view', view);
  if (f.regionId) p.set('region', f.regionId);
  if (f.branchId) p.set('branch', f.branchId);
  if (f.product) p.set('product', f.product);
  if (f.subProduct) p.set('sub', f.subProduct);
  if (f.borrowerType) p.set('btype', f.borrowerType);
  if (f.loanSize) p.set('lsize', f.loanSize);
  if (f.classification) p.set('class', f.classification);
  if (f.rmId) p.set('rm', f.rmId);
  if (f.dpdBucket) p.set('bucket', f.dpdBucket);
  return `/loan-monitoring?${p.toString()}`;
}
