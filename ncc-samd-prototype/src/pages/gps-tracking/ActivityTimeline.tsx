import { useMemo, useState } from 'react';
import { Banknote, CalendarCheck, MapPin, PhoneCall, type LucideIcon } from 'lucide-react';
import { useCollection, useRefs } from '../../hooks/useData';
import { EmptyState } from '../../components/common/States';
import { formatBDT, formatDateTime } from '../../utils/format';

interface Event {
  id: string;
  kind: 'gps' | 'visit' | 'call' | 'recovery';
  at: string;
  icon: LucideIcon;
  tone: string;
  title: string;
  detail: string;
}

export function ActivityTimeline({ initialRm }: { initialRm?: string }) {
  const rms = useCollection('rms');
  const gps = useCollection('gps_logs');
  const visits = useCollection('visits');
  const calls = useCollection('calls');
  const recoveries = useCollection('recoveries');
  const refs = useRefs();
  const [rmId, setRmId] = useState(initialRm ?? rms[0]?.id ?? '');
  const [type, setType] = useState('all');

  const events = useMemo<Event[]>(() => {
    const out: Event[] = [];
    gps.filter((g) => g.rmId === rmId).forEach((g) => out.push({ id: g.id, kind: 'gps', at: g.timestamp, icon: MapPin, tone: g.verified ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700', title: `${g.event} – ${g.locationLabel}`, detail: `${g.verified ? 'Verified' : 'Outside geofence'} · ${g.distanceFromTargetM} m from target · accuracy ±${g.accuracyM} m` }));
    visits.filter((v) => v.rmId === rmId).forEach((v) => out.push({ id: v.id, kind: 'visit', at: `${v.visitDate}T12:00:00`, icon: CalendarCheck, tone: 'bg-sky-100 text-sky-700', title: `Visit (${v.status}) – ${refs.loanCustomer(v.loanId)}`, detail: `${v.purpose}${v.outcome ? ` · ${v.outcome}` : ''}` }));
    calls.filter((c) => c.rmId === rmId).forEach((c) => out.push({ id: c.id, kind: 'call', at: c.callDate, icon: PhoneCall, tone: 'bg-violet-100 text-violet-700', title: `${c.direction} call – ${refs.loanCustomer(c.loanId)}`, detail: `${c.outcome}${c.notes ? ` · ${c.notes}` : ''}` }));
    recoveries.filter((r) => r.rmId === rmId).forEach((r) => out.push({ id: r.id, kind: 'recovery', at: `${r.date}T15:00:00`, icon: Banknote, tone: 'bg-amber-100 text-amber-700', title: `Recovery ${formatBDT(r.amount)} – ${refs.loanCustomer(r.loanId)}`, detail: `${r.mode} · ref ${r.reference}` }));
    return out
      .filter((e) => type === 'all' || e.kind === type)
      .sort((a, b) => (a.at < b.at ? 1 : -1))
      .slice(0, 60);
  }, [gps, visits, calls, recoveries, rmId, type, refs]);

  return (
    <div className="card p-4">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="act-rm">Recovery Manager</label>
          <select id="act-rm" className="input min-w-[240px]" value={rmId} onChange={(e) => setRmId(e.target.value)}>
            {rms.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.zone})</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="act-type">Activity type</label>
          <select id="act-type" className="input" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">All activity</option>
            <option value="gps">GPS check-ins</option>
            <option value="visit">Field visits</option>
            <option value="call">Calls</option>
            <option value="recovery">Recoveries</option>
          </select>
        </div>
        <p className="ml-auto text-xs text-slate-500">Showing latest {events.length} events</p>
      </div>
      {events.length === 0 ? (
        <EmptyState title="No activity" message="No recorded activity for this Recovery Manager and filter." />
      ) : (
        <ol className="relative space-y-4 border-l border-slate-200 pl-6">
          {events.map((e) => {
            const Icon = e.icon;
            return (
              <li key={e.id + e.at} className="relative">
                <span className={`absolute -left-[37px] flex h-7 w-7 items-center justify-center rounded-full ring-4 ring-white ${e.tone}`}><Icon size={14} /></span>
                <div className="text-sm font-medium text-slate-800">{e.title}</div>
                <div className="text-xs text-slate-500">{e.detail}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{formatDateTime(e.at)} · {e.id}</div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
