import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../utils/cn';

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  hidden?: boolean;
  divider?: boolean;
  /** Marks the current selection (shown like the active item in the nccbank.com.bd dropdown). */
  active?: boolean;
}

interface PopoverMenuProps {
  trigger: (props: { open: boolean; toggle: () => void; ref: React.RefObject<HTMLButtonElement | null> }) => ReactNode;
  items: MenuItem[];
  align?: 'left' | 'right';
  width?: number;
}

/** Portal-based dropdown so menus are never clipped by scrolling table containers. */
export function PopoverMenu({ trigger, items, align = 'right', width = 220 }: PopoverMenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const ref = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const contentHeight = Math.min(items.filter((i) => !i.hidden).length * 36 + 12, 420);
    const belowTop = r.bottom + 6;
    const spaceBelow = window.innerHeight - belowTop - 8;
    const spaceAbove = r.top - 14;
    let top = belowTop;
    let maxHeight = Math.min(contentHeight, spaceBelow);
    if (maxHeight < Math.min(contentHeight, 180) && spaceAbove > spaceBelow) {
      maxHeight = Math.min(contentHeight, spaceAbove);
      top = Math.max(8, r.top - maxHeight - 6);
    }
    let left = align === 'right' ? r.right - width : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    setPos({ top, left, maxHeight: Math.max(120, maxHeight) });
  }, [open, align, width, items]);

  /* bring the current selection into view when a long menu opens */
  useEffect(() => {
    if (!open || !pos) return;
    const raf = requestAnimationFrame(() => {
      const menu = menuRef.current;
      const active = menu?.querySelector<HTMLElement>('.ncc-dropdown-item.is-active');
      if (!menu || !active) return;
      const viewTop = menu.scrollTop;
      const viewBottom = viewTop + menu.clientHeight;
      if (active.offsetTop < viewTop || active.offsetTop + active.offsetHeight > viewBottom) {
        menu.scrollTop = Math.max(0, active.offsetTop - menu.clientHeight / 2 + active.offsetHeight / 2);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [open, pos]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || ref.current?.contains(t)) return;
      setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const closeAny = () => setOpen(false);
    /* scrolling inside the menu itself must never close it — only page scrolls do */
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', closeAny);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('resize', closeAny);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  const visible = items.filter((i) => !i.hidden);

  return (
    <>
      {trigger({ open, toggle: () => setOpen((o) => !o), ref })}
      {open &&
        pos &&
        createPortal(
          <div ref={menuRef} role="menu" className="ncc-dropdown ncc-pop-menu anim-pop no-print fixed z-[90] overflow-y-auto shadow-xl" style={{ top: pos.top, left: pos.left, width, maxHeight: pos.maxHeight }}>
            {visible.length === 0 && <div className="px-4 py-2 text-xs text-white/80">No actions available</div>}
            {visible.map((item, i) => (
              <div key={`${item.label}-${i}`}>
                {item.divider && <div className="border-t-2 border-[#004e87]" />}
                <button
                  role="menuitem"
                  disabled={item.disabled}
                  aria-current={item.active ? 'true' : undefined}
                  className={cn('ncc-dropdown-item disabled:cursor-not-allowed disabled:opacity-40', item.danger && 'is-danger', item.active && 'is-active')}
                  onClick={() => {
                    setOpen(false);
                    item.onClick();
                  }}
                >
                  {item.icon && <span className="shrink-0 opacity-90">{item.icon}</span>}
                  {item.label}
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
