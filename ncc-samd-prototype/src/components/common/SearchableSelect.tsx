import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '../../utils/cn';

export type SearchableOption = { value: string; label: string; disabled?: boolean };

export interface SearchableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SearchableOption[];
  /** Shown when value is empty (also used as the empty/clear option label when allowEmpty). */
  placeholder?: string;
  /** When true, includes a blank option that clears the value. */
  allowEmpty?: boolean;
  disabled?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
  /** Compact control for filter bars / table toolbars. */
  size?: 'sm' | 'md';
  /** Hide type-to-search when the list is tiny (default 6). Set 0 to always show. */
  searchThreshold?: number;
}

/**
 * Drop-in replacement for native &lt;select&gt; with type-to-filter.
 * Portal panel so it is not clipped inside cards/tables/modals.
 */
export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  allowEmpty = true,
  disabled,
  className,
  id,
  'aria-label': ariaLabel,
  size = 'md',
  searchThreshold = 6,
}: SearchableSelectProps) {
  const autoId = useId();
  const listId = `${id ?? autoId}-listbox`;
  const searchId = `${id ?? autoId}-search`;
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);
  const display = selected?.label ?? (value ? value : placeholder);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q));
  }, [options, query]);

  const showSearch = options.length >= searchThreshold;

  const rows = useMemo(() => {
    const list: { value: string; label: string; disabled?: boolean; empty?: boolean }[] = [];
    if (allowEmpty) list.push({ value: '', label: placeholder, empty: true });
    for (const o of filtered) list.push(o);
    return list;
  }, [allowEmpty, filtered, placeholder]);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const place = () => {
      const r = btnRef.current!.getBoundingClientRect();
      const panelH = Math.min(320, window.innerHeight - 16);
      const below = r.bottom + 4;
      const spaceBelow = window.innerHeight - below - 8;
      const spaceAbove = r.top - 8;
      let top = below;
      let maxHeight = Math.min(panelH, spaceBelow);
      if (maxHeight < 160 && spaceAbove > spaceBelow) {
        maxHeight = Math.min(panelH, spaceAbove);
        top = Math.max(8, r.top - maxHeight - 4);
      }
      const width = Math.max(r.width, 180);
      let left = r.left;
      left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
      setPos({ top, left, width, maxHeight });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, rows.length, showSearch]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const selectedIdx = rows.findIndex((r) => r.value === value);
    setActive(selectedIdx >= 0 ? selectedIdx : 0);
    const t = window.setTimeout(() => searchRef.current?.focus(), 0);
    const close = (e: Event) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (panelRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', close);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- reset only when opening

  useEffect(() => {
    if (!open) return;
    setActive(0);
  }, [query, open]);

  useEffect(() => {
    if (!open || !panelRef.current) return;
    const el = panelRef.current.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
    btnRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      btnRef.current?.focus();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, Math.max(0, rows.length - 1)));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const row = rows[active];
      if (row && !row.disabled) pick(row.value);
      return;
    }
  };

  const sm = size === 'sm';

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        id={id}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className={cn(
          'input relative flex w-full items-center justify-between gap-2 text-left',
          sm && 'py-1.5 text-xs',
          !selected && 'text-slate-500',
          disabled && 'cursor-not-allowed opacity-50',
          className,
        )}
        onClick={() => !disabled && setOpen((o) => !o)}
        onKeyDown={onKeyDown}
      >
        <span className="min-w-0 flex-1 truncate">{display}</span>
        <span className="flex shrink-0 items-center gap-0.5">
          {value && allowEmpty && !disabled && (
            <span
              aria-hidden
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange('');
              }}
            >
              <X size={sm ? 12 : 14} />
            </span>
          )}
          <ChevronDown size={sm ? 13 : 15} className={cn('text-slate-400 transition', open && 'rotate-180')} />
        </span>
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            role="presentation"
            className="fixed z-[95] overflow-hidden rounded-md border border-slate-200 bg-white shadow-xl"
            style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }}
            onKeyDown={onKeyDown}
          >
            {showSearch && (
              <div className="border-b border-slate-100 p-1.5">
                <label htmlFor={searchId} className="sr-only">
                  Search options
                </label>
                <div className="relative">
                  <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    ref={searchRef}
                    id={searchId}
                    className="input w-full py-1.5 pl-8 pr-2 text-xs"
                    placeholder="Type to search…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    autoComplete="off"
                  />
                </div>
              </div>
            )}
            <ul id={listId} role="listbox" aria-label={ariaLabel ?? placeholder} className="max-h-[inherit] overflow-y-auto py-1" style={{ maxHeight: showSearch ? pos.maxHeight - 48 : pos.maxHeight }}>
              {rows.length === 0 && <li className="px-3 py-2 text-xs text-slate-500">No matches</li>}
              {rows.map((row, idx) => {
                const isSelected = row.value === value;
                const isActive = idx === active;
                return (
                  <li key={`${row.value}-${idx}`} role="option" aria-selected={isSelected} data-idx={idx}>
                    <button
                      type="button"
                      disabled={row.disabled}
                      className={cn(
                        'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm',
                        sm && 'py-1 text-xs',
                        row.empty && 'text-slate-500',
                        isActive && 'bg-slate-100',
                        isSelected && 'font-semibold text-navy-700',
                        !isActive && !isSelected && 'text-slate-700 hover:bg-slate-50',
                        row.disabled && 'cursor-not-allowed opacity-40',
                      )}
                      onMouseEnter={() => setActive(idx)}
                      onClick={() => !row.disabled && pick(row.value)}
                    >
                      <Check size={14} className={cn('shrink-0', isSelected ? 'opacity-100' : 'opacity-0')} />
                      <span className="min-w-0 truncate">{row.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
}
