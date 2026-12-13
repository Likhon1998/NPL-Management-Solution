import type { ReactNode } from 'react';
import { useBank } from '../../theme/bankTheme';

function useChartColors() {
  const id = useBank().id;
  if (id === 'nrb') return NRB_CHART_COLORS;
  if (id === 'asia') return ASIA_CHART_COLORS;
  return CHART_COLORS;
}
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatBDTCompact } from '../../utils/format';

export const CHART_COLORS = ['#173a74', '#38bdf8', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#64748b', '#f97316'];

/** NRB Bank site palette (nrbbankbd.com blues + #E31937 red) used when the NRB format is active. */
export const NRB_CHART_COLORS = ['#004a90', '#e31937', '#0b4d80', '#0080ff', '#901d2e', '#8eb4d4', '#515151', '#03274b'];

/** Bank Asia site palette (bankasia-bd.com #1b498a + coral/orange accents). */
export const ASIA_CHART_COLORS = ['#1b498a', '#e65636', '#2162af', '#f89721', '#002a64', '#7aa3d4', '#5a5a5a', '#0e1032'];

export interface Series {
  key: string;
  label: string;
  color?: string;
}

export function ChartCard({ title, subtitle, action, children, height = 260 }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode; height?: number }) {
  return (
    <div className="card flex flex-col overflow-hidden">
      <div className="chart-card-head flex items-start justify-between gap-2 px-4 pb-3 pt-3.5">
        <div>
          <h3 className="section-title">{title}</h3>
          {subtitle && <p className="mt-0.5 pl-3 text-[11px] text-slate-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div style={{ height }} className="w-full min-w-0 px-4 pb-4 pt-3">
        {children}
      </div>
    </div>
  );
}

const axisStyle = { fontSize: 11, fill: '#64748b' };

/** Split a category label into up to 2 short lines so wrapped X ticks stay compact. */
function wrappedCategoryLines(value: unknown): string[] {
  const words = String(value ?? '')
    .split(/[_\s/]+/)
    .filter(Boolean)
    .flatMap((w) => (w.length > 12 ? (w.match(/.{1,11}/g) ?? [w]) : [w]));
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length <= 12 || !line) line = candidate;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= 2) return lines;
  return [lines[0], `${lines[1]}…`];
}

function avgCategoryLen(data: Record<string, unknown>[], xKey: string): number {
  if (!data.length) return 0;
  return data.reduce((s, d) => s + String(d[xKey] ?? '').length, 0) / data.length;
}

/** Dense long labels → angled ticks; otherwise wrap on 1–2 lines. */
function shouldAngleCategoryAxis(data: Record<string, unknown>[], xKey: string): boolean {
  return data.length >= 5 && avgCategoryLen(data, xKey) >= 8;
}

function categoryAxisHeight(data: Record<string, unknown>[], xKey: string): number {
  if (shouldAngleCategoryAxis(data, xKey)) return 64;
  const maxLines = data.reduce((max, d) => Math.max(max, wrappedCategoryLines(d[xKey]).length), 1);
  return maxLines <= 1 ? 28 : 42;
}

function categoryAxisWidth(data: Record<string, unknown>[], xKey: string): number {
  const longest = data.reduce((max, d) => Math.max(max, String(d[xKey] ?? '').length), 0);
  return Math.min(148, Math.max(96, Math.round(longest * 6.2)));
}

/** X-axis tick: wrap short labels, or angle dense/long ones so neighbours never collide. */
function CategoryTick({
  x,
  y,
  payload,
  angled,
}: {
  x?: number;
  y?: number;
  payload?: { value?: unknown };
  angled?: boolean;
}) {
  if (angled) {
    const label = shortCategory(payload?.value, 18);
    return (
      <g transform={`translate(${x ?? 0},${y ?? 0})`}>
        <text transform="rotate(-32)" textAnchor="end" fontSize={10} fill="#64748b" dy={4} dx={-2}>
          {label}
        </text>
      </g>
    );
  }
  const lines = wrappedCategoryLines(payload?.value);
  return (
    <g transform={`translate(${x ?? 0},${y ?? 0})`}>
      <text textAnchor="middle" fontSize={10} fill="#64748b">
        {lines.map((line, i) => (
          <tspan key={i} x={0} dy={i === 0 ? 10 : 11}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
}

const shortCategory = (v: unknown, max = 18) => {
  const s = String(v ?? '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};
/** Legend labels stay dark slate — series colours are only for the swatch, so pale series remain readable. */
const legendProps = {
  wrapperStyle: { fontSize: 11, color: '#475569' },
  formatter: (value: string) => <span style={{ color: '#334155', fontWeight: 600 }}>{value}</span>,
};
const tooltipStyle = { borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, boxShadow: '0 4px 14px rgba(15,23,42,.08)' };

/**
 * Tooltip with dark slate text — Recharts' default colours each row with its series colour,
 * which makes pale series (e.g. the light target bars) unreadable. Series colour shows only in the swatch.
 */
function ChartTooltipContent({ active, payload, label, formatter }: { active?: boolean; payload?: Array<{ name?: string; value?: unknown; color?: string; payload?: { fill?: string } }>; label?: unknown; formatter?: Fmt }) {
  if (!active || !payload || payload.length === 0) return null;
  const fmt = formatter ?? defaultFmt;
  return (
    <div style={{ ...tooltipStyle, background: '#fff', padding: '8px 10px', color: '#1e293b' }}>
      {label !== undefined && label !== '' && <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>{String(label)}</div>}
      {payload.map((p, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, lineHeight: 1.5 }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: p.color ?? p.payload?.fill ?? '#173a74', flexShrink: 0 }} />
          <span style={{ color: '#334155', fontWeight: 600 }}>{p.name} :</span>
          <span style={{ color: '#0f172a', fontWeight: 700 }}>{fmt(Number(p.value))}</span>
        </div>
      ))}
    </div>
  );
}

type Fmt = (v: number) => string;
const defaultFmt: Fmt = (v) => v.toLocaleString('en-IN');
export const currencyFmt: Fmt = (v) => formatBDTCompact(v);

function NoData() {
  return <div className="flex h-full items-center justify-center text-xs text-slate-400">No data to display</div>;
}

export function BarChartCard({ title, subtitle, data, xKey, series, height, stacked, horizontal, valueFormatter = defaultFmt, action }: { title: string; subtitle?: string; data: Record<string, unknown>[]; xKey: string; series: Series[]; height?: number; stacked?: boolean; horizontal?: boolean; valueFormatter?: Fmt; action?: ReactNode }) {
  const colors = useChartColors();
  const angled = !horizontal && shouldAngleCategoryAxis(data, xKey);
  const yCatWidth = horizontal ? categoryAxisWidth(data, xKey) : 64;
  return (
    <ChartCard title={title} subtitle={subtitle} height={height} action={action}>
      {data.length === 0 ? (
        <NoData />
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            layout={horizontal ? 'vertical' : 'horizontal'}
            margin={{ top: 4, right: 8, left: horizontal ? 8 : 0, bottom: angled ? 8 : 0 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={!horizontal} horizontal={horizontal ? false : true} />
            {horizontal ? (
              <>
                <XAxis type="number" tick={axisStyle} tickFormatter={(v) => valueFormatter(Number(v))} axisLine={false} tickLine={false} />
                <YAxis
                  type="category"
                  dataKey={xKey}
                  tick={axisStyle}
                  tickFormatter={(v) => shortCategory(v, 22)}
                  width={yCatWidth}
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                />
              </>
            ) : (
              <>
                <XAxis
                  dataKey={xKey}
                  tick={<CategoryTick angled={angled} />}
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                  height={categoryAxisHeight(data, xKey)}
                  tickMargin={angled ? 10 : 6}
                />
                <YAxis tick={axisStyle} tickFormatter={(v) => valueFormatter(Number(v))} axisLine={false} tickLine={false} width={64} />
              </>
            )}
            <Tooltip content={<ChartTooltipContent formatter={valueFormatter} />} cursor={{ fill: 'rgba(23,58,116,.05)' }} />
            {series.length > 1 && <Legend {...legendProps} />}
            {series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={s.color ?? colors[i % colors.length]}
                stackId={stacked ? 'a' : undefined}
                radius={horizontal ? [0, 4, 4, 0] : stacked ? 0 : [4, 4, 0, 0]}
                maxBarSize={36}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}

export function LineChartCard({ title, subtitle, data, xKey, series, height, valueFormatter = defaultFmt, area, action }: { title: string; subtitle?: string; data: Record<string, unknown>[]; xKey: string; series: Series[]; height?: number; valueFormatter?: Fmt; area?: boolean; action?: ReactNode }) {
  const colors = useChartColors();
  return (
    <ChartCard title={title} subtitle={subtitle} height={height} action={action}>
      {data.length === 0 ? (
        <NoData />
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          {area ? (
            <AreaChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <defs>
                {series.map((s, i) => (
                  <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={s.color ?? colors[i % colors.length]} stopOpacity={0.35} />
                    <stop offset="95%" stopColor={s.color ?? colors[i % colors.length]} stopOpacity={0.02} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey={xKey} tick={<CategoryTick />} axisLine={false} tickLine={false} interval="preserveStartEnd" height={categoryAxisHeight(data, xKey)} tickMargin={6} />
              <YAxis tick={axisStyle} tickFormatter={(v) => valueFormatter(Number(v))} axisLine={false} tickLine={false} width={64} />
              <Tooltip content={<ChartTooltipContent formatter={valueFormatter} />} />
              {series.length > 1 && <Legend {...legendProps} />}
              {series.map((s, i) => (
                <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color ?? colors[i % colors.length]} strokeWidth={2} fill={`url(#grad-${s.key})`} />
              ))}
            </AreaChart>
          ) : (
            <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey={xKey} tick={<CategoryTick />} axisLine={false} tickLine={false} interval="preserveStartEnd" height={categoryAxisHeight(data, xKey)} tickMargin={6} />
              <YAxis tick={axisStyle} tickFormatter={(v) => valueFormatter(Number(v))} axisLine={false} tickLine={false} width={64} />
              <Tooltip content={<ChartTooltipContent formatter={valueFormatter} />} />
              {series.length > 1 && <Legend {...legendProps} />}
              {series.map((s, i) => (
                <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color ?? colors[i % colors.length]} strokeWidth={2} dot={{ r: 3 }} />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}

export interface Slice {
  name: string;
  value: number;
  color?: string;
}

export function DonutChartCard({ title, subtitle, data, height, valueFormatter = defaultFmt, action }: { title: string; subtitle?: string; data: Slice[]; height?: number; valueFormatter?: Fmt; action?: ReactNode }) {
  const colors = useChartColors();
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <ChartCard title={title} subtitle={subtitle} height={height} action={action}>
      {total === 0 ? (
        <NoData />
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="82%" paddingAngle={2} stroke="none">
              {data.map((d, i) => (
                <Cell key={d.name} fill={d.color ?? colors[i % colors.length]} />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltipContent formatter={valueFormatter} />} />
            <Legend {...legendProps} iconType="circle" iconSize={8} />
          </PieChart>
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}
