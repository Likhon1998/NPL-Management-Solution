import { ArrowDownRight, ArrowUpRight, type LucideIcon } from 'lucide-react';
import { cn } from '../../utils/cn';

type Accent = 'navy' | 'sky' | 'emerald' | 'amber' | 'red' | 'violet';

/** Light pastel icon chips — soft tint background, deep icon, defined ring for crisp contrast. */
const ACCENT: Record<Accent, string> = {
  navy: 'bg-navy-100/70 text-navy-800 ring-navy-200',
  sky: 'bg-sky-100/70 text-sky-800 ring-sky-200',
  emerald: 'bg-emerald-100/70 text-emerald-800 ring-emerald-200',
  amber: 'bg-amber-100/70 text-amber-800 ring-amber-200',
  red: 'bg-red-100/70 text-red-800 ring-red-200',
  violet: 'bg-violet-100/70 text-violet-800 ring-violet-200',
};

interface StatCardProps {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
  accent?: Accent;
  trend?: { value: string; positive: boolean };
  onClick?: () => void;
}

export function StatCard({ label, value, hint, icon: Icon, accent = 'navy', trend, onClick }: StatCardProps) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={cn('card flex h-full w-full flex-col p-3.5 text-left', onClick && 'card-hover cursor-pointer')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 pt-0.5 text-[11px] font-bold uppercase leading-tight tracking-wider text-slate-600">{label}</div>
        {Icon && (
          <div className={cn('stat-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ring-1', ACCENT[accent])}>
            <Icon size={18} strokeWidth={1.9} />
          </div>
        )}
      </div>
      <div className="mt-1.5 truncate text-[23px] font-extrabold leading-none tracking-tight text-navy-900">{value}</div>
      <div className="mt-1.5 flex min-h-[16px] items-center gap-2 text-[11px] leading-tight text-slate-600">
        {trend && (
          <span className={cn('inline-flex shrink-0 items-center rounded-full px-1.5 py-px font-bold ring-1', trend.positive ? 'bg-emerald-100/70 text-emerald-800 ring-emerald-200' : 'bg-red-100/70 text-red-800 ring-red-200')}>
            {trend.positive ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
            {trend.value}
          </span>
        )}
        {hint && <span className="truncate">{hint}</span>}
      </div>
    </Tag>
  );
}
