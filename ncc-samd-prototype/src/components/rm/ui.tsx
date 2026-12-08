import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, FileAudio, FileImage, FileVideo, FileText, Filter, Info, Paperclip, Trash2, Upload, X } from 'lucide-react';
import { useDismissible } from '../../hooks/useDismissible';
import type { Attachment } from '../../types';
import { useCollection, useRefs } from '../../hooks/useData';
import { useDataScope } from '../../hooks/useDataScope';
import { useToast } from '../../hooks/useToast';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import { addDays, addMonths, formatBDT, todayISO } from '../../utils/format';
import { formatSize, readFileAsDraft, type AttachmentDraft } from '../../utils/files';
import { ATTACHMENT_BUDGET_CHARS, attachmentBudgetUsed, removeAttachment } from '../../services/rmOps';
import { applyRmDataScope, filterLoans, filterRms } from '../../services/dataScope';
import { EMPTY_RM_FILTERS, type RmData, type RmFilters } from '../../services/rmEngine';
import { cn } from '../../utils/cn';

/** Every collection the RM engine reads, subscribed so pages re-render on any change. Scoped for RM / Supervisor personas. */
export function useRmData(): RmData {
  const scope = useDataScope();
  const rms = useCollection('rms');
  const users = useCollection('users');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const branches = useCollection('branches');
  const recoveries = useCollection('recoveries');
  const ptps = useCollection('ptps');
  const calls = useCollection('calls');
  const visits = useCollection('visits');
  const tasks = useCollection('rm_tasks');
  const schedules = useCollection('call_schedules');
  const escalations = useCollection('escalations');
  const allocations = useCollection('allocations');
  const history = useCollection('dpd_history');
  const collaterals = useCollection('collaterals');
  const legal = useCollection('legal_cases');
  const warnings = useCollection('early_warnings');
  return useMemo(
    () =>
      applyRmDataScope(
        { rms, users, loans, customers, branches, recoveries, ptps, calls, visits, tasks, schedules, escalations, allocations, history, collaterals, legal, warnings },
        scope,
      ),
    [scope, rms, users, loans, customers, branches, recoveries, ptps, calls, visits, tasks, schedules, escalations, allocations, history, collaterals, legal, warnings],
  );
}

/** Run a service call; show a toast on success and the error message on failure. Returns true when it succeeded. */
export function useAct() {
  const toast = useToast();
  return useCallback(
    <T,>(fn: () => T, title: string, message?: string | ((r: T) => string | undefined)): T | undefined => {
      try {
        const r = fn();
        toast.success(title, typeof message === 'function' ? message(r) : message);
        return r ?? (true as unknown as T);
      } catch (e) {
        toast.error('Action not completed', (e as Error).message);
        return undefined;
      }
    },
    [toast],
  );
}

export { useConfirm };

/** Does the signed-in role hold this action on a module? (approval gates in the RM and PTP pages) */
export function useCan() {
  const { role } = useAuth();
  return useCallback((moduleKey: string, action: string) => !!role?.permissions[moduleKey]?.includes(action), [role]);
}

/** Plain text of a React node, used to key banner dismissals. */
function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (typeof node === 'object' && 'props' in node) return textOf((node as { props: { children?: ReactNode } }).props.children);
  return '';
}

/**
 * Informational notice banner. Dismissible (×) — closing reclaims the space
 * for the rest of the session instead of the notice sitting there permanently.
 */
export function Banner({ tone = 'info', title, action, children, className, dismissKey, dismissible = true }: { tone?: 'info' | 'warning' | 'danger' | 'success'; title?: string; action?: ReactNode; children: ReactNode; className?: string; dismissKey?: string; dismissible?: boolean }) {
  const style = {
    info: 'border-sky-200 bg-sky-50 text-sky-900',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
    danger: 'border-red-200 bg-red-50 text-red-900',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  }[tone];
  const Icon = tone === 'info' || tone === 'success' ? Info : AlertTriangle;
  const key = dismissKey ?? `${tone}:${title ?? textOf(children).slice(0, 80)}`;
  const [dismissed, dismiss] = useDismissible(key);
  if (dismissible && dismissed) return null;
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed', style, className)} role={tone === 'danger' ? 'alert' : 'note'}>
      <div className="flex min-w-0 flex-1 gap-2.5">
        <Icon size={16} className="mt-0.5 shrink-0" />
        <div className="min-w-0">
          {title && <div className="mb-0.5 font-semibold">{title}</div>}
          {children}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
      {dismissible && (
        <button type="button" onClick={dismiss} aria-label="Dismiss notification" title="Dismiss" className="-mr-1 shrink-0 rounded p-1 opacity-60 transition hover:bg-black/5 hover:opacity-100">
          <X size={14} />
        </button>
      )}
    </div>
  );
}

export function Section({ title, subtitle, action, children, className }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('card p-4', className)}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="section-title">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[11px] text-slate-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function KpiGrid({ children, cols = 4 }: { children: ReactNode; cols?: 3 | 4 | 5 }) {
  return <div className={cn('mb-4 grid gap-3 sm:grid-cols-2', cols === 3 ? 'lg:grid-cols-3' : cols === 5 ? 'lg:grid-cols-3 xl:grid-cols-5' : 'lg:grid-cols-4')}>{children}</div>;
}

/** Small switch between sub-views inside a tab. */
export function SubTabs<T extends string>({ tabs, active, onChange }: { tabs: { key: T; label: string; count?: number }[]; active: T; onChange: (k: T) => void }) {
  return (
    <div className="mb-3 inline-flex rounded-lg border border-slate-200 bg-white p-0.5" role="tablist">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={active === t.key} onClick={() => onChange(t.key)} className={cn('ncc-subtab rounded-md px-3 py-1.5 text-xs font-medium transition', active === t.key ? 'bg-navy-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function LoanCell({ loanId }: { loanId?: string }) {
  const refs = useRefs();
  if (!loanId) return <span className="text-slate-400">—</span>;
  const account = refs.loanAccount(loanId);
  const customer = refs.loanCustomer(loanId);
  return (
    <div className="min-w-0">
      <div className="truncate font-medium text-navy-800" title={account}>{account}</div>
      <div className="truncate text-[10px] text-slate-500" title={customer}>{customer}</div>
    </div>
  );
}

/** Searchable loan selector (account number or borrower name). Scoped to the signed-in RM/Supervisor portfolio. */
export function LoanPicker({ value, onChange, label = 'Loan account', required, onlyLive = true }: { value: string; onChange: (id: string) => void; label?: string; required?: boolean; onlyLive?: boolean }) {
  const scope = useDataScope();
  const loansRaw = useCollection('loans');
  const loans = useMemo(() => filterLoans(loansRaw, scope), [loansRaw, scope]);
  const refs = useRefs();
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const pool = loans.filter((l) => !onlyLive || l.status === 'Active' || l.status === 'Rescheduled' || l.status === 'In Litigation');
  const matches = pool.filter((l) => !term || l.accountNo.toLowerCase().includes(term) || refs.loanCustomer(l.id).toLowerCase().includes(term));
  const shown = matches.slice(0, 80);
  const selected = value ? loans.find((l) => l.id === value) : undefined;
  const options = selected && !shown.some((l) => l.id === selected.id) ? [selected, ...shown] : shown;
  return (
    <div>
      <label className="label">{label}{required && <span className="text-red-500"> *</span>}</label>
      <input className="input mb-1.5" placeholder="Search by account no. or borrower name…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search loans" />
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        <option value="">{matches.length ? `Select a loan (${matches.length} match${matches.length === 1 ? '' : 'es'})…` : 'No loan matches'}</option>
        {options.map((l) => <option key={l.id} value={l.id}>{l.accountNo} – {refs.loanCustomer(l.id)} · DPD {l.dpd}</option>)}
      </select>
      {matches.length > shown.length && <p className="mt-1 text-[11px] text-slate-500">Showing the first {shown.length} – type to narrow the list.</p>}
    </div>
  );
}

export const Money = ({ v }: { v: number }) => <span className="tabular-nums">{formatBDT(v)}</span>;

/* ------------------------------ RM filter bar ------------------------------ */
export function RmFilterBar({ value: f, onChange, windowLabel }: { value: RmFilters; onChange: (f: RmFilters) => void; windowLabel?: string }) {
  const scope = useDataScope();
  const regions = useCollection('regions');
  const branches = useCollection('branches');
  const rmsRaw = useCollection('rms');
  const rms = useMemo(() => filterRms(rmsRaw, scope), [rmsRaw, scope]);
  const users = useCollection('users');
  const today = todayISO();
  const first = `${today.slice(0, 8)}01`;
  const presets = useMemo(
    () => [
      { key: 'month', label: 'This month', from: first, to: today },
      { key: '30d', label: 'Last 30 days', from: addDays(today, -29), to: today },
      { key: '3m', label: 'Last 3 months', from: '', to: '' },
      { key: '6m', label: 'Last 6 months', from: addMonths(first, -5), to: today },
      { key: 'ytd', label: 'Year to date', from: `${today.slice(0, 4)}-01-01`, to: today },
    ],
    [first, today],
  );
  // Lock RM persona to their own id so filters cannot widen the portfolio.
  useEffect(() => {
    if (scope.mode !== 'rm' || !scope.selfRmId) return;
    if (f.rmId === scope.selfRmId && !f.supervisorId) return;
    onChange({ ...f, rmId: scope.selfRmId, supervisorId: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-lock when identity drifts
  }, [scope.mode, scope.selfRmId, f.rmId, f.supervisorId]);
  const active = presets.find((p) => p.from === f.from && p.to === f.to)?.key;
  const set = (patch: Partial<RmFilters>) => onChange({ ...f, ...patch });
  const supervisors = useMemo(() => {
    const ids = new Set(rms.map((r) => r.supervisorId).filter(Boolean) as string[]);
    return users.filter((u) => ids.has(u.id));
  }, [rms, users]);
  const dirty = f.rmId || f.regionId || f.branchId || f.supervisorId || f.from || f.to;
  const lockRm = scope.mode === 'rm';
  return (
    <div className="card mb-4 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-slate-500"><Filter size={12} /> Period</span>
        {presets.map((p) => (
          <button key={p.key} type="button" onClick={() => set({ from: p.from, to: p.to })} className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition', active === p.key ? 'border-navy-700 bg-navy-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-navy-400')}>
            {p.label}
          </button>
        ))}
        <label className="ml-2 flex items-center gap-1 text-[11px] text-slate-500">
          From
          <input type="date" aria-label="From date" className="input w-auto py-1 text-xs" value={f.from} max={f.to || today} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label className="flex items-center gap-1 text-[11px] text-slate-500">
          To
          <input type="date" aria-label="To date" className="input w-auto py-1 text-xs" value={f.to} min={f.from || undefined} max={today} onChange={(e) => set({ to: e.target.value })} />
        </label>
        {windowLabel && <span className="ml-auto text-[11px] text-slate-500">Showing {windowLabel}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!lockRm && (
          <>
            <select aria-label="Region" className="input w-auto py-1.5 text-xs" value={f.regionId} onChange={(e) => set({ regionId: e.target.value, branchId: '', rmId: '' })}>
              <option value="">Region: All</option>
              {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <select aria-label="Branch" className="input w-auto max-w-[200px] py-1.5 text-xs" value={f.branchId} onChange={(e) => set({ branchId: e.target.value, rmId: '' })}>
              <option value="">Branch: All</option>
              {branches.filter((b) => !f.regionId || b.regionId === f.regionId).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <select aria-label="Supervisor" className="input w-auto max-w-[200px] py-1.5 text-xs" value={f.supervisorId} onChange={(e) => set({ supervisorId: e.target.value, rmId: '' })}>
              <option value="">Supervisor: All</option>
              {supervisors.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </>
        )}
        <select
          aria-label="Recovery Manager"
          className="input w-auto max-w-[220px] py-1.5 text-xs"
          value={lockRm ? (scope.selfRmId ?? f.rmId) : f.rmId}
          disabled={lockRm}
          onChange={(e) => set({ rmId: e.target.value })}
        >
          {!lockRm && <option value="">Recovery Manager: All</option>}
          {rms.filter((r) => (!f.regionId || r.regionId === f.regionId) && (!f.branchId || r.branchId === f.branchId) && (!f.supervisorId || r.supervisorId === f.supervisorId)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        {dirty && !lockRm && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ ...EMPTY_RM_FILTERS })}>
            <Filter size={13} /> Reset filters
          </button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------ attachments ------------------------------ */
const ACCEPT: Record<Attachment['kind'], string> = { image: 'image/*', video: 'video/*', audio: 'audio/*', other: '*/*' };
const KIND_ICON = { image: FileImage, video: FileVideo, audio: FileAudio, other: FileText };

export function AttachmentPicker({ kinds, drafts, onChange, label, hint, multiple = true, pdfOnly = false }: { kinds: Attachment['kind'][]; drafts: AttachmentDraft[]; onChange: (d: AttachmentDraft[]) => void; label: string; hint?: string; multiple?: boolean; /** Restrict selection to PDF visit reports / documents */ pdfOnly?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const accept = pdfOnly ? '.pdf,application/pdf' : kinds.map((k) => ACCEPT[k]).join(',');
  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const next = multiple ? [...drafts] : [];
    for (const file of Array.from(files)) {
      try {
        next.push(await readFileAsDraft(file, pdfOnly ? ['other'] : kinds, { pdfOnly }));
      } catch (e) {
        toast.error('File not added', (e as Error).message);
      }
    }
    onChange(next);
    setBusy(false);
  };
  const used = attachmentBudgetUsed();
  const full = used > ATTACHMENT_BUDGET_CHARS * 0.9;
  return (
    <div>
      <div className="label">{label}</div>
      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5 text-xs text-slate-600 transition hover:border-navy-400 hover:bg-white">
        <Upload size={15} className="text-navy-600" />
        <span>{busy ? 'Reading file…' : pdfOnly ? `Choose PDF file${multiple ? '(s)' : ''} from this computer` : `Choose ${kinds.join(' / ')} file${multiple ? '(s)' : ''} from this computer`}</span>
        <input type="file" className="sr-only" accept={accept} multiple={multiple} onChange={(e) => { void pick(e.target.files); e.target.value = ''; }} aria-label={label} />
      </label>
      <p className="mt-1 text-[11px] text-slate-500">{hint ?? (pdfOnly ? 'PDF visit reports stay in this browser (LocalStorage). Larger files keep file details only.' : 'Files stay in this browser (LocalStorage). Large files keep only their details.')}{full && ' Attachment storage is almost full.'}</p>
      {drafts.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {drafts.map((d, i) => {
            const Icon = KIND_ICON[d.kind];
            return (
              <li key={`${d.fileName}-${i}`} className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs">
                {d.kind === 'image' && d.dataUrl ? <img src={d.dataUrl} alt="" className="h-9 w-9 rounded object-cover" /> : <Icon size={16} className="text-slate-500" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-slate-700">{d.fileName}</div>
                  <div className="truncate text-[11px] text-slate-500">{formatSize(d.sizeKb)} · {d.contentStored ? 'stored locally' : 'details only'}{d.note && !d.contentStored ? ` – ${d.note}` : ''}</div>
                </div>
                <button type="button" className="btn-icon" aria-label={`Remove ${d.fileName}`} onClick={() => onChange(drafts.filter((_, j) => j !== i))}>
                  <Trash2 size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function AttachmentGallery({ ownerType, ownerId, removable }: { ownerType: Attachment['ownerType']; ownerId: string; removable?: boolean }) {
  const all = useCollection('attachments');
  const confirm = useConfirm();
  const toast = useToast();
  const list = all.filter((a) => a.ownerType === ownerType && a.ownerId === ownerId);
  if (!list.length) return <p className="rounded-lg border border-dashed border-slate-200 py-4 text-center text-xs text-slate-400">No attachments.</p>;
  return (
    <ul className="space-y-2">
      {list.map((a) => {
        const Icon = KIND_ICON[a.kind];
        return (
          <li key={a.id} className="rounded-lg border border-slate-200 p-2.5 text-xs">
            <div className="flex items-center gap-2">
              <Icon size={15} className="text-slate-500" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-slate-700">{a.fileName}</div>
                <div className="text-[11px] text-slate-500">{formatSize(a.sizeKb)} · {a.uploadedByName}{!a.contentStored && ' · file details only'}</div>
              </div>
              {removable && (
                <button
                  className="btn-icon"
                  aria-label={`Remove ${a.fileName}`}
                  onClick={async () => {
                    const ok = await confirm({ title: 'Remove attachment', message: `Remove "${a.fileName}"?`, danger: true, confirmLabel: 'Remove' });
                    if (ok === null) return;
                    removeAttachment(a.id);
                    toast.success('Attachment removed');
                  }}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
            {a.contentStored && a.dataUrl && a.kind === 'image' && <img src={a.dataUrl} alt={a.fileName} className="mt-2 max-h-48 rounded-md border border-slate-200" />}
            {a.contentStored && a.dataUrl && a.kind === 'video' && <video src={a.dataUrl} controls className="mt-2 max-h-48 w-full rounded-md" />}
            {a.contentStored && a.dataUrl && a.kind === 'audio' && <audio src={a.dataUrl} controls className="mt-2 w-full" />}
            {a.contentStored && a.dataUrl && (a.mimeType === 'application/pdf' || a.fileName.toLowerCase().endsWith('.pdf')) && (
              <a href={a.dataUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-navy-700 hover:underline">
                <FileText size={12} /> Open / download PDF
              </a>
            )}
            {!a.contentStored && a.note && <p className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-500"><Paperclip size={11} /> {a.note}</p>}
          </li>
        );
      })}
    </ul>
  );
}

/** Label/value line used in profile panels. */
export function KV({ label, value, children }: { label: string; value?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1 text-[13px]">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-medium text-slate-800">{value ?? children}</span>
    </div>
  );
}

/** Compact table for drawers and summary panels. */
export function MiniTable<T extends object>({
  rows,
  cols,
  empty,
  onRowClick,
}: {
  rows: T[];
  cols: { header: string; cell: (r: T) => ReactNode; right?: boolean }[];
  empty: string;
  onRowClick?: (r: T) => void;
}) {
  if (!rows.length) return <p className="rounded-lg border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">{empty}</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-[28rem] table-fixed text-xs">
        <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
          <tr>{cols.map((c) => <th key={c.header} className={cn('truncate px-2 py-1.5 font-semibold', c.right && 'text-right')} title={c.header}>{c.header}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r, i) => (
            <tr
              key={(r as { id?: string }).id ?? i}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={onRowClick ? 'cursor-pointer hover:bg-slate-50' : undefined}
            >
              {cols.map((c) => (
                <td key={c.header} className={cn('max-w-0 truncate px-2 py-1.5', c.right && 'text-right tabular-nums')}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Progress bar with a label. */
export function Meter({ pct, tone = 'navy' }: { pct: number; tone?: 'navy' | 'green' | 'amber' | 'red' }) {
  const color = { navy: 'bg-navy-600', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500' }[tone];
  return (
    <div className="h-1.5 w-full rounded-full bg-slate-100">
      <div className={cn('h-1.5 rounded-full', color)} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}
export const toneForPct = (p: number): 'green' | 'amber' | 'red' => (p >= 90 ? 'green' : p >= 60 ? 'amber' : 'red');
