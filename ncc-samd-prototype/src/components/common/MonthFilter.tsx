import { monthKey } from '../../utils/format';
import { cn } from '../../utils/cn';
import type { OverdueMonthState } from '../../utils/overdueMonths';

export function monthTitle(key: string): string {
  const [y, m] = key.split('-').map(Number);
  if (!y || !m) return key;
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1));
}

export function monthsFrom(dates: Array<string | undefined>): string[] {
  return [...new Set(dates.map((d) => (d ? monthKey(d) : '')).filter((k) => /^\d{4}-\d{2}$/.test(k)))].sort((a, b) => b.localeCompare(a));
}

export function inMonth(dateValue: string | undefined, month: string): boolean {
  if (!month) return true;
  if (!dateValue) return false;
  return monthKey(dateValue) === month;
}

export function MonthFilter({
  value,
  onChange,
  months,
  label = 'Month',
  overdueMonths,
}: {
  value: string;
  onChange: (value: string) => void;
  months: string[];
  label?: string;
  overdueMonths?: Map<string, OverdueMonthState>;
}) {
  const selected = value ? overdueMonths?.get(value) : undefined;
  const optionMonths = value && /^\d{4}-\d{2}$/.test(value) && !months.includes(value)
    ? [value, ...months].sort((a, b) => b.localeCompare(a))
    : months;
  return (
    <label className="flex items-center gap-1.5 text-xs text-slate-600">
      <span className="font-medium">{label}</span>
      <select
        className={cn(
          'input w-auto min-w-[9.5rem] py-1 text-xs',
          selected === 'current' && 'border-red-300 bg-red-50 font-semibold text-red-800',
          selected === 'past' && 'border-amber-300 bg-amber-50 font-semibold text-amber-900',
        )}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">All months</option>
        {optionMonths.map((month) => {
          const state = overdueMonths?.get(month);
          const suffix = state === 'current' ? ' · Overdue' : state === 'past' ? ' · Was overdue' : '';
          return (
            <option key={month} value={month}>
              {monthTitle(month)}
              {suffix}
            </option>
          );
        })}
      </select>
    </label>
  );
}
