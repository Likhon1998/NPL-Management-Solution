/** Loan size bands, based on the sanctioned limit (BDT). 1 Lac = 100,000 · 1 Crore = 10,000,000. */
export const LOAN_SIZE_BANDS = ['Up to 10 Lac', '10 Lac – 1 Crore', '1 – 5 Crore', '5 – 25 Crore', 'Above 25 Crore'] as const;
export type LoanSizeBand = (typeof LOAN_SIZE_BANDS)[number];

export function loanSizeBand(sanctionAmount: number): LoanSizeBand {
  if (sanctionAmount < 1_000_000) return 'Up to 10 Lac';
  if (sanctionAmount < 10_000_000) return '10 Lac – 1 Crore';
  if (sanctionAmount < 50_000_000) return '1 – 5 Crore';
  if (sanctionAmount < 250_000_000) return '5 – 25 Crore';
  return 'Above 25 Crore';
}
