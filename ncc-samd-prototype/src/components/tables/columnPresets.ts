/**
 * Shared DataTable column sizing tokens.
 * Prefer rem for fixed-semantics cols (id / account / money / date);
 * use % only when the column should flex with the viewport.
 */
export const COL = {
  id: '7rem',
  cif: '5.5rem',
  account: '8.5rem',
  code: '6.5rem',
  status: '6.75rem',
  type: '6.5rem',
  dpd: '3.5rem',
  count: '4.25rem',
  date: '7rem',
  datetime: '9rem',
  money: '7rem',
  moneyWide: '8rem',
  person: '8.5rem',
  branch: '7.5rem',
  product: '7.5rem',
  phone: '7rem',
  name: '10rem',
  text: '12rem',
  actions: '5.75rem',
} as const;

/** Infer a sensible fixed width from a column header when none was set. */
export function inferColumnWidth(header: string, key: string): string | undefined {
  const h = `${header} ${key}`.toLowerCase();
  if (/\b(dpd)\b/.test(h)) return COL.dpd;
  if (/\b(cif)\b/.test(h)) return COL.cif;
  if (/\b(phone|mobile|contact)\b/.test(h)) return COL.phone;
  if (/\b(account|a\/c|loan no|loan account)\b/.test(h)) return COL.account;
  if (/\b(employee id|emp\.?\s*id|user id|session)\b/.test(h)) return COL.id;
  if (/\b(id|case no|ref|reference|voucher|batch|code)\b/.test(h) && !/\b(borrower|customer|name)\b/.test(h)) return COL.id;
  if (/\b(status|class|grade|priority|severity|channel|mode|source)\b/.test(h)) return COL.status;
  if (/\b(type|segment|role|bucket)\b/.test(h)) return COL.type;
  if (/\b(date|due|filed|raised|hearing|expiry|uploaded|login|logout|on)\b/.test(h) && !/\b(update|adjustment terms)\b/.test(h)) {
    return /\b(time|at|datetime|login|logout)\b/.test(h) ? COL.datetime : COL.date;
  }
  if (/\b(amount|outstanding|overdue|principal|interest|penal|charges|claim|recovery|exposure|sanction|target|collected|provision|cost|fee|mv|fsv)\b/.test(h)) {
    return COL.money;
  }
  if (/\b(count|loans|visits|ptp|cases|#%|%|ratio|score|pct|achievement)\b/.test(h)) return COL.count;
  if (/\b(rm|manager|lawyer|user|officer)\b/.test(h)) return COL.person;
  if (/\b(branch|region|district)\b/.test(h)) return COL.branch;
  if (/\b(product)\b/.test(h)) return COL.product;
  if (/\b(borrower|customer|name|title)\b/.test(h)) return COL.name;
  if (/\b(remark|reason|message|outcome|note|description|suggestion|terms|file)\b/.test(h)) return COL.text;
  return undefined;
}

/** Infer right-align for numeric / date columns when align was omitted. */
export function inferColumnAlign(header: string, key: string): 'left' | 'right' | undefined {
  const h = `${header} ${key}`.toLowerCase();
  if (/\b(amount|outstanding|overdue|principal|interest|penal|charges|claim|recovery|exposure|sanction|target|collected|provision|cost|fee|mv|fsv|dpd|count|loans|visits|#%|%|ratio|score|pct)\b/.test(h)) {
    return 'right';
  }
  if (/\b(date|due|filed|raised|hearing|expiry|uploaded|login|logout|time|at)\b/.test(h)) return 'right';
  return undefined;
}
