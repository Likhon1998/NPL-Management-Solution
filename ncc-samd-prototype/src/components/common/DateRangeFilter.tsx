import { CalendarRange } from 'lucide-react';

export interface DateRange {
  from: string;
  to: string;
}

interface DateRangeFilterProps {
  value: DateRange;
  onChange: (v: DateRange) => void;
  label?: string;
}

export function DateRangeFilter({ value, onChange, label = 'Date' }: DateRangeFilterProps) {
  return (
    <div className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-500">
      <CalendarRange size={14} className="text-slate-400" />
      <span className="hidden font-medium sm:inline">{label}</span>
      <input type="date" aria-label={`${label} from`} className="rounded border-0 bg-transparent px-1 py-1 text-xs text-slate-700 focus:outline-none" value={value.from} max={value.to || undefined} onChange={(e) => onChange({ ...value, from: e.target.value })} />
      <span>–</span>
      <input type="date" aria-label={`${label} to`} className="rounded border-0 bg-transparent px-1 py-1 text-xs text-slate-700 focus:outline-none" value={value.to} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} />
      {(value.from || value.to) && (
        <button className="rounded px-1 text-[11px] font-semibold text-navy-600 hover:underline" onClick={() => onChange({ from: '', to: '' })}>
          Clear
        </button>
      )}
    </div>
  );
}

export function inRange(dateValue: string | undefined, range: DateRange): boolean {
  if (!range.from && !range.to) return true;
  if (!dateValue) return false;
  const d = dateValue.slice(0, 10);
  if (range.from && d < range.from) return false;
  if (range.to && d > range.to) return false;
  return true;
}
