import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Filter } from 'lucide-react';
import type { Option } from '../../types';
import { SearchInput } from '../common/SearchInput';
import { SearchableSelect } from '../common/SearchableSelect';
import { DateRangeFilter, inRange, type DateRange } from '../common/DateRangeFilter';
import { inMonth, MonthFilter, monthsFrom } from '../common/MonthFilter';
import { ExportMenu } from '../common/ExportMenu';
import { EmptyState } from '../common/States';
import { cn } from '../../utils/cn';
import { inferColumnAlign, inferColumnWidth } from './columnPresets';

export interface Column<T> {
  key: string;
  header: string;
  /** Plain value used for sorting, searching and exports */
  accessor?: (row: T) => string | number | boolean | null | undefined;
  render?: (row: T) => ReactNode;
  sortable?: boolean;
  align?: 'left' | 'right' | 'center';
  className?: string;
  exportable?: boolean;
  /** Optional CSS width for table-fixed layout (e.g. '8%', '6.5rem') */
  width?: string;
}

function resolveColumn<T>(c: Column<T>): Column<T> {
  return {
    ...c,
    width: c.width ?? inferColumnWidth(c.header, c.key),
    align: c.align ?? inferColumnAlign(c.header, c.key),
  };
}

export interface FilterDef<T> {
  key: string;
  label: string;
  options: Option[];
  accessor: (row: T) => string | undefined;
  /** Optional custom match, used when one row can belong to more than one filter value. */
  match?: (row: T, value: string) => boolean;
}

interface DataTableProps<T extends { id: string }> {
  data: T[];
  columns: Column<T>[];
  filters?: FilterDef<T>[];
  dateFilter?: { label: string; accessor: (row: T) => string | undefined };
  /** Month selector (YYYY-MM) applied to the same date used by the history view */
  monthFilter?: { label?: string; accessor: (row: T) => string | undefined };
  searchPlaceholder?: string;
  pageSize?: number;
  onRowClick?: (row: T) => void;
  actions?: (row: T) => ReactNode;
  toolbar?: ReactNode;
  exportName?: string;
  exportModule?: string;
  emptyTitle?: string;
  emptyMessage?: string;
  emptyAction?: ReactNode;
  dense?: boolean;
  rowClassName?: (row: T) => string | undefined;
  hideToolbar?: boolean;
  defaultSort?: { key: string; dir: 'asc' | 'desc' };
  /** Pre-selected filter values (filter key → option value), e.g. coming from a dashboard link */
  initialFilters?: Record<string, string>;
  /** Restrict the search box to this text instead of every column (e.g. name / CIF / account no.) */
  searchText?: (row: T) => string;
  /** Extra content rendered above the table inside the card */
  header?: ReactNode;
  /** Width reserved for the trailing actions column (default fits icon buttons). */
  actionsWidth?: string;
}

function valueOf<T>(col: Column<T>, row: T): string | number | boolean | null | undefined {
  if (col.accessor) return col.accessor(row);
  const v = (row as Record<string, unknown>)[col.key];
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : v == null ? undefined : String(v);
}

/** Minimum pixel width so table-fixed columns never crush into each other. */
function minWidthPx(width: string | undefined, fallback: number): number {
  if (!width) return fallback;
  const n = parseFloat(width);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  if (width.endsWith('rem')) return Math.round(n * 16);
  if (width.endsWith('px')) return Math.round(n);
  if (width.endsWith('%')) return Math.max(56, Math.round((n / 100) * 1120));
  return fallback;
}

function tableMinWidthPx<T>(columns: Column<T>[], hasActions: boolean, actionsWidth: string): number {
  const cols = columns.reduce((sum, c) => sum + minWidthPx(c.width, 92), 0);
  return cols + (hasActions ? minWidthPx(actionsWidth, 92) : 0);
}

export function DataTable<T extends { id: string }>({
  data,
  columns,
  filters = [],
  dateFilter,
  monthFilter,
  searchPlaceholder = 'Search records…',
  pageSize: initialPageSize = 10,
  onRowClick,
  actions,
  toolbar,
  exportName = 'export',
  exportModule,
  emptyTitle,
  emptyMessage,
  emptyAction,
  rowClassName,
  hideToolbar,
  defaultSort,
  initialFilters,
  searchText,
  header,
  actionsWidth = '5.75rem',
}: DataTableProps<T>) {
  const [query, setQuery] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, string>>(initialFilters ?? {});
  const [range, setRange] = useState<DateRange>({ from: '', to: '' });
  const [month, setMonth] = useState('');
  const monthOptions = useMemo(() => (monthFilter ? monthsFrom(data.map((row) => monthFilter.accessor(row))) : []), [data, monthFilter]);
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(defaultSort ?? null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const columnsResolved = useMemo(() => columns.map(resolveColumn), [columns]);
  const minTableWidth = tableMinWidthPx(columnsResolved, !!actions, actionsWidth);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.filter((row) => {
      for (const f of filters) {
        const fv = filterValues[f.key];
        if (fv && (f.match ? !f.match(row, fv) : f.accessor(row) !== fv)) return false;
      }
      if (dateFilter && !inRange(dateFilter.accessor(row), range)) return false;
      if (monthFilter && !inMonth(monthFilter.accessor(row), month)) return false;
      if (q) {
        const hay = (searchText ? searchText(row) : columnsResolved.map((c) => String(valueOf(c, row) ?? '')).join(' ')).toLowerCase();
        if (!hay.includes(q) && (searchText || !row.id.toLowerCase().includes(q))) return false;
      }
      return true;
    });
  }, [data, columnsResolved, filters, filterValues, range, month, query, dateFilter, monthFilter, searchText]);

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const col = columnsResolved.find((c) => c.key === sort.key);
    const dir = sort.dir === 'asc' ? 1 : -1;
    const read = (row: T) => {
      if (col) return valueOf(col, row);
      const raw = (row as Record<string, unknown>)[sort.key];
      return raw as string | number | boolean | null | undefined;
    };
    return [...filtered].sort((a, b) => {
      const va = read(a);
      const vb = read(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }, [filtered, sort, columnsResolved]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const pageRows = sorted.slice(start, start + pageSize);

  const toggleSort = (key: string) => {
    setSort((s) => (s?.key === key ? (s.dir === 'asc' ? { key, dir: 'desc' } : null) : { key, dir: 'asc' }));
  };

  const hasActiveFilters = !!query || Object.values(filterValues).some(Boolean) || !!range.from || !!range.to || !!month;
  const clearAll = () => {
    setQuery('');
    setFilterValues({});
    setRange({ from: '', to: '' });
    setMonth('');
    setPage(1);
  };

  const exportCols = columnsResolved.filter((c) => c.exportable !== false).map((c) => ({ header: c.header, value: (r: T) => valueOf(c, r) as string | number | boolean | null | undefined }));

  return (
    <div className="card overflow-hidden">
      {header}
      {!hideToolbar && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2.5">
          <SearchInput value={query} onChange={(v) => { setQuery(v); setPage(1); }} placeholder={searchPlaceholder} className="w-full min-w-[12rem] max-w-xs sm:w-64" />
          {filters.map((f) => (
            <SearchableSelect
              key={f.key}
              aria-label={f.label}
              size="sm"
              className="w-auto max-w-[min(100%,190px)] shrink"
              value={filterValues[f.key] ?? ''}
              placeholder={`${f.label}: All`}
              options={f.options}
              onChange={(v) => {
                setFilterValues((p) => ({ ...p, [f.key]: v }));
                setPage(1);
              }}
            />
          ))}
          {dateFilter && <DateRangeFilter label={dateFilter.label} value={range} onChange={(r) => { setRange(r); setPage(1); }} />}
          {monthFilter && (
            <MonthFilter
              label={monthFilter.label}
              value={month}
              months={monthOptions}
              onChange={(v) => {
                setMonth(v);
                setPage(1);
              }}
            />
          )}
          {hasActiveFilters && (
            <button className="btn btn-ghost btn-sm" onClick={clearAll}>
              <Filter size={13} /> Reset
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {toolbar}
            <ExportMenu rows={sorted} columns={exportCols} filename={exportName} moduleName={exportModule} />
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="data-grid w-full table-fixed border-collapse" style={{ minWidth: Math.max(minTableWidth, 640) }}>
          <colgroup>
            {columnsResolved.map((c) => (
              <col key={c.key} style={c.width ? { width: c.width } : undefined} />
            ))}
            {actions && <col style={{ width: actionsWidth }} />}
          </colgroup>
          <thead>
            <tr>
              {columnsResolved.map((c) => {
                const sortable = c.sortable !== false;
                const active = sort?.key === c.key;
                return (
                  <th key={c.key} title={c.header} className={cn('th', c.align === 'right' && 'text-right', c.align === 'center' && 'text-center', sortable && 'cursor-pointer select-none hover:text-navy-700', c.className)} onClick={sortable ? () => toggleSort(c.key) : undefined} aria-sort={active ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    <span className={cn('inline-flex max-w-full items-center gap-0.5', c.align === 'right' && 'flex-row-reverse')}>
                      <span className="min-w-0 truncate">{c.header}</span>
                      {sortable && (active ? sort?.dir === 'asc' ? <ArrowUp size={11} className="shrink-0" /> : <ArrowDown size={11} className="shrink-0" /> : <ArrowUpDown size={10} className="shrink-0 opacity-30" />)}
                    </span>
                  </th>
                );
              })}
              {actions && <th className="th text-right" title="Actions"> </th>}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => (
              <tr key={row.id} className={cn('group transition-colors hover:bg-navy-50/50', onRowClick && 'cursor-pointer', rowClassName?.(row))} onClick={onRowClick ? () => onRowClick(row) : undefined}>
                {columnsResolved.map((c) => {
                  const raw = c.render ? c.render(row) : valueOf(c, row);
                  const plain = raw == null || raw === '' ? '—' : raw;
                  const content = c.render ? plain : <span className="data-cell-text">{String(plain)}</span>;
                  return (
                    <td key={c.key} className={cn('td overflow-hidden', c.align === 'right' && 'text-right tabular-nums', c.align === 'center' && 'text-center', c.className)}>
                      <div className={cn('data-cell', c.align === 'right' && 'text-right', c.align === 'center' && 'text-center')}>{content as ReactNode}</div>
                    </td>
                  );
                })}
                {actions && (
                  <td className="td overflow-hidden whitespace-nowrap text-right align-middle" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex w-full items-center justify-end gap-0.5 overflow-hidden">{actions(row)}</div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {pageRows.length === 0 && (
          <EmptyState title={emptyTitle ?? (hasActiveFilters ? 'No matching records' : 'No records yet')} message={emptyMessage ?? (hasActiveFilters ? 'Try changing or resetting the search and filters.' : undefined)} action={hasActiveFilters ? <button className="btn btn-secondary btn-sm" onClick={clearAll}>Reset filters</button> : emptyAction} />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/60 px-3 py-2 text-xs text-slate-500">
        <div>
          {sorted.length === 0 ? '0 records' : `Showing ${start + 1}–${Math.min(start + pageSize, sorted.length)} of ${sorted.length}`}
          {sorted.length !== data.length && <span className="text-slate-400"> (filtered from {data.length})</span>}
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5">
            Rows
            <select className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
              {[10, 25, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-0.5">
            <button className="btn-icon h-7 w-7" disabled={safePage <= 1} onClick={() => setPage(1)} aria-label="First page"><ChevronsLeft size={15} /></button>
            <button className="btn-icon h-7 w-7" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} aria-label="Previous page"><ChevronLeft size={15} /></button>
            <span className="px-2 font-medium text-slate-700">
              {safePage} / {totalPages}
            </span>
            <button className="btn-icon h-7 w-7" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)} aria-label="Next page"><ChevronRight size={15} /></button>
            <button className="btn-icon h-7 w-7" disabled={safePage >= totalPages} onClick={() => setPage(totalPages)} aria-label="Last page"><ChevronsRight size={15} /></button>
          </div>
        </div>
      </div>
    </div>
  );
}

