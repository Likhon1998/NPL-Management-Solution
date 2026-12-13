/** Bangladesh-oriented formatting helpers (BDT currency, dd MMM yyyy dates). */

const TZ = 'Asia/Dhaka';

export function formatNumber(n: number | undefined | null): string {
  if (n === undefined || n === null || Number.isNaN(n)) return '—';
  return n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

/** Full BDT with lakh/crore digit grouping, e.g. ৳ 12,50,000 */
export function formatBDT(n: number | undefined | null): string {
  if (n === undefined || n === null || Number.isNaN(n)) return '—';
  return `৳ ${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

/** Compact BDT using Lakh / Crore units. */
export function formatBDTCompact(n: number | undefined | null): string {
  if (n === undefined || n === null || Number.isNaN(n)) return '—';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_00_00_000) return `${sign}৳ ${(abs / 1_00_00_000).toFixed(2)} Cr`;
  if (abs >= 1_00_000) return `${sign}৳ ${(abs / 1_00_000).toFixed(2)} Lac`;
  return `${sign}৳ ${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function formatPercent(n: number | undefined | null, digits = 1): string {
  if (n === undefined || n === null || Number.isNaN(n)) return '—';
  return `${n.toFixed(digits)}%`;
}

function toDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

/** 05 Mar 2026 */
export function formatDate(value?: string | Date | null): string {
  if (!value) return '—';
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ }).format(d);
}

/** 05 Mar 2026, 03:45 PM */
export function formatDateTime(value?: string | Date | null): string {
  if (!value) return '—';
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: TZ,
  }).format(d);
}

export function formatTime(value?: string | Date | null): string {
  if (!value) return '—';
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: TZ }).format(d);
}

export function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export function timeAgo(value: string): string {
  const diff = Date.now() - new Date(value).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days} day${days > 1 ? 's' : ''} ago`;
  return formatDate(value);
}

/**
 * Parse common CSV/Excel date strings into YYYY-MM-DD.
 * Accepts YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, and MM/DD/YYYY when unambiguous.
 * Bangladesh bank files usually use DD/MM/YYYY when Excel rewrites the cell.
 */
export function parseFlexibleDate(value?: string | null): string | null {
  if (!value) return null;
  const s = value.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : s;
  }
  const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const y = Number(m[3]);
  let day: number;
  let month: number;
  if (a > 12 && b <= 12) {
    day = a;
    month = b;
  } else if (b > 12 && a <= 12) {
    month = a;
    day = b;
  } else {
    // Ambiguous (both ≤ 12): prefer DD/MM (BD bank convention)
    day = a;
    month = b;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const iso = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime()) || d.getFullYear() !== y || d.getMonth() + 1 !== month || d.getDate() !== day) return null;
  return iso;
}

/** YYYY-MM-DD in local time */
export function todayISO(): string {
  return dateToISO(new Date());
}

export function dateToISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  d.setDate(d.getDate() + days);
  return dateToISO(d);
}

export function addMonths(iso: string, months: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  d.setMonth(d.getMonth() + months);
  return dateToISO(d);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}

export function nowISO(): string {
  return new Date().toISOString();
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit' }).format(new Date(y, m - 1, 1));
}

/** Standard equated monthly instalment. rate is annual percent. */
export function calcEmi(principal: number, annualRatePct: number, months: number): number {
  if (months <= 0) return principal;
  const r = annualRatePct / 12 / 100;
  if (r === 0) return Math.round(principal / months);
  const f = Math.pow(1 + r, months);
  return Math.round((principal * r * f) / (f - 1));
}

export function titleCase(s: string): string {
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Raw employee / account id number, without EID:, NCC-, or NRB- prefixes. */
export function employeeIdNumber(id?: string | null): string {
  return String(id ?? '')
    .trim()
    .replace(/^EID:\s*/i, '')
    .replace(/^(NCC|NRB)[-_\s]*/i, '')
    .replace(/^EID:\s*/i, '');
}

/**
 * Account / employee identity display: `EID: <id no>`.
 * Bank prefixes such as NCC- or NRB- are omitted.
 */
export function formatEID(id?: string | null): string {
  const no = employeeIdNumber(id);
  return no ? `EID: ${no}` : '—';
}

/** EID label used across bank formats: `EID: <id no>`. */
export function displayEID(id?: string | null, _bank: 'ncc' | 'nrb' | 'asia' = 'ncc'): string {
  return formatEID(id);
}
