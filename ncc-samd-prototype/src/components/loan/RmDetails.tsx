import type { RecoveryManager } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { useRefs } from '../../hooks/useData';
import { formatEID } from '../../utils/format';

export function rmDetailsText(rm: RecoveryManager | undefined, rmId?: string): string {
  if (!rmId) return 'Unassigned';
  if (!rm) return `RM record not found (${rmId})`;
  return `${rm.name} ${formatEID(rm.employeeId)} ${rm.designation} ${rm.phone} ${rm.email}`;
}

/** Compact RM identity used on loan account lists. */
export function RmDetailsCell({ rmId }: { rmId?: string }) {
  const refs = useRefs();
  if (!rmId) return <span className="text-[11px] text-slate-400">Unassigned</span>;
  const rm = refs.rms.get(rmId);
  if (!rm) return <span className="text-[11px] text-amber-700">RM record not found</span>;
  return (
    <span className="block min-w-[8.5rem] text-[11px] leading-snug" data-rm-details={rm.id}>
      <span className="block font-medium text-slate-800">{rm.name}</span>
      <span className="block text-slate-500">{formatEID(rm.employeeId)}</span>
      <span className="block text-slate-500">{rm.designation}</span>
      <span className="block text-slate-500">{rm.phone}</span>
      {rm.status !== 'Active' && <span className="block font-medium text-red-600">{rm.status}</span>}
    </span>
  );
}

/** Full assigned RM details for a loan account. */
export function RmDetailsPanel({ rmId, title = 'Assigned RM details' }: { rmId?: string; title?: string }) {
  const refs = useRefs();
  const rm = rmId ? refs.rms.get(rmId) : undefined;
  if (!rmId || !rm) {
    return (
      <section className="rounded-lg border border-dashed border-slate-200 p-3 text-xs text-slate-500">
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{title}</div>
        {rmId ? 'The assigned RM record is not available.' : 'No Recovery Manager is assigned to this account.'}
      </section>
    );
  }
  const rows: [string, string][] = [
    ['Name', rm.name],
    ['Employee ID', formatEID(rm.employeeId)],
    ['Designation', rm.designation],
    ['Mobile', rm.phone],
    ['Email', rm.email],
    ['Branch', refs.branchName(rm.branchId)],
    ['Region', refs.regionName(rm.regionId)],
    ['Zone', rm.zone || '—'],
    ['Supervisor', refs.userName(rm.supervisorId)],
    ['Status', rm.status],
  ];
  return (
    <section className="rounded-lg border border-slate-200 bg-slate-50/70 p-3" data-rm-details={rm.id}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
        <StatusBadge status={rm.status} />
      </div>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-start justify-between gap-3">
            <dt className="text-slate-500">{label}</dt>
            <dd className="text-right font-medium text-slate-800">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
