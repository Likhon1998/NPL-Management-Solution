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

/** Raw employee / account id number (no EID: prefix). */
export function employeeIdNumber(id?: string | null): string {
  return String(id ?? '')
    .trim()
    .replace(/^EID:\s*/i, '');
}

/**
 * Account / employee identity display: `EID: <id no>`.
 * Pass the raw id (e.g. NCC-1001); the EID: prefix is added here.
 */
export function formatEID(id?: string | null): string {
  const no = employeeIdNumber(id);
  return no ? `EID: ${no}` : '—';
}

/** Bank-aware EID label (NCC- → NRB- when bank is nrb). */
export function displayEID(id?: string | null, bank: 'ncc' | 'nrb' = 'ncc'): string {
  let no = employeeIdNumber(id);
  if (!no) return '—';
  if (bank === 'nrb') no = no.replace(/^NCC-/, 'NRB-');
  return formatEID(no);
}
