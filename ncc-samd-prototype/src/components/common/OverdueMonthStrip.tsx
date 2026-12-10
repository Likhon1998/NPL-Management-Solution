import { monthTitle } from './MonthFilter';
import { cn } from '../../utils/cn';
import { formatDate } from '../../utils/format';
import { overdueMonthLabel, recentMonthKeys, type OverdueMonthState } from '../../utils/overdueMonths';

function shortMonth(key: string): string {
  const [year, month] = key.split('-').map(Number);
  if (!year || !month) return key;
  return new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit' }).format(new Date(year, month - 1, 1));
}

export function OverdueMonthStrip({
  months,
  selected,
  onSelect,
  since,
  title = 'Overdue months',
}: {
  months: Map<string, OverdueMonthState>;
  selected?: string;
  onSelect?: (month: string) => void;
  since?: string;
  title?: string;
}) {
  const keys = recentMonthKeys();
  const overdueInWindow = keys.filter((key) => months.has(key));
  const currentCount = overdueInWindow.filter((key) => months.get(key) === 'current').length;

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3" aria-label={title}>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-navy-900">{title}</h4>
          <p className="text-[11px] text-slate-500">
            {overdueInWindow.length
              ? `${overdueInWindow.length} overdue month${overdueInWindow.length === 1 ? '' : 's'} in the last 12 months${currentCount ? ` · ${currentCount} still overdue` : ''}${since ? ` · overdue since ${formatDate(since)}` : ''}.`
              : 'No overdue months in the last 12 months.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-600">
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-red-500" /> Still overdue</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> Was overdue</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm border border-slate-300 bg-white" /> Not overdue</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {keys.map((key) => {
          const state = months.get(key);
          const label = overdueMonthLabel(state);
          const className = cn(
            'min-w-[4.6rem] rounded-md border px-2 py-1 text-left text-[11px] font-medium',
            state === 'current' && 'border-red-300 bg-red-100 text-red-800 ring-1 ring-red-200',
            state === 'past' && 'border-amber-300 bg-amber-100 text-amber-900 ring-1 ring-amber-200',
            !state && 'border-slate-200 bg-slate-50 text-slate-600',
            selected === key && 'ring-2 ring-navy-600',
            onSelect && 'cursor-pointer hover:brightness-95',
          );
          const content = (
            <>
              <span className="block">{shortMonth(key)}</span>
              <span className="block text-[9px] font-semibold uppercase tracking-wide">{label ?? 'Clear'}</span>
            </>
          );
          if (!onSelect) {
            return (
              <span key={key} className={className} data-month={key} data-overdue-month={state ?? 'none'} title={`${monthTitle(key)}${label ? ` · ${label}` : ''}`}>
                {content}
              </span>
            );
          }
          return (
            <button
              key={key}
              type="button"
              className={className}
              data-month={key}
              data-overdue-month={state ?? 'none'}
              aria-pressed={selected === key}
              aria-label={`${monthTitle(key)}${label ? `, ${label}` : ', not overdue'}`}
              title={`${monthTitle(key)}${label ? ` · ${label}` : ''}`}
              onClick={() => onSelect(selected === key ? '' : key)}
            >
              {content}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function OverdueMonthMark({ state, dateLabel }: { state?: OverdueMonthState; dateLabel: string }) {
  const label = overdueMonthLabel(state);
  return (
    <span
      data-overdue-month={state ?? 'none'}
      className={cn(
        'inline-flex flex-col',
        state === 'current' && 'font-semibold text-red-700',
        state === 'past' && 'font-semibold text-amber-800',
      )}
    >
      <span>{dateLabel}</span>
      {label && <span className="text-[10px] font-semibold uppercase tracking-wide">{label}</span>}
    </span>
  );
}
