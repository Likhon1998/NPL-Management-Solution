import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarCheck, CalendarClock, CalendarX, Crosshair, Footprints, MapPinOff, MoreVertical, Plus, Radar, ShieldAlert, Undo2 } from 'lucide-react';
import type { Visit } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { Modal } from '../../components/modals/Modal';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { AttachmentGallery, AttachmentPicker, Banner, KpiGrid, LoanCell, SubTabs, useAct, useConfirm, useRmData } from '../../components/rm/ui';
import type { FieldDef } from '../../components/forms/types';
import type { AttachmentDraft } from '../../utils/files';
import { useRefs } from '../../hooks/useData';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { useToast } from '../../hooks/useToast';
import { cancelVisit, getGeofenceRadius, markVisitMissed, recordVisitOutcome, rescheduleVisit, scheduleVisit, setGeofenceRadius, simulateGps, targetOfLoan, type GpsFix, type GpsScenario } from '../../services/rmOps';
import { VISIT_OUTCOMES, VISIT_PURPOSES, isLiveLoan } from '../../services/rmEngine';
import { formatDate, formatDateTime, todayISO } from '../../utils/format';
import { loanOptions, toOptions } from '../../utils/options';
import { cn } from '../../utils/cn';

type View = 'schedule' | 'history';

export function VisitsTab() {
  const data = useRmData();
  const refs = useRefs();
  const act = useAct();
  const confirm = useConfirm();
  const stepBack = useStepBack();
  const today = todayISO();
  const [params, setParams] = useSearchParams();
  const viewParam = params.get('view');
  const [view, setView] = useState<View>(viewParam === 'history' ? 'history' : 'schedule');
  useEffect(() => {
    const next: View = viewParam === 'history' ? 'history' : 'schedule';
    setView((cur) => (cur === next ? cur : next));
  }, [viewParam]);
  const setVisitView = (next: View) => {
    setView(next);
    const p = new URLSearchParams(params);
    if (next === 'history') p.set('view', 'history');
    else p.delete('view');
    setParams(p, { replace: true });
  };
  const [form, setForm] = useState(false);
  const [presetLoan, setPresetLoan] = useState<{ loanId?: string; rmId?: string }>({});
  const [outcome, setOutcome] = useState<Visit | null>(null);
  const [resched, setResched] = useState<Visit | null>(null);
  const [detail, setDetail] = useState<Visit | null>(null);
  const radius = getGeofenceRadius();
  const [radiusInput, setRadiusInput] = useState(String(radius));

  const loanParam = params.get('loan');
  const newParam = params.get('new');
  useEffect(() => {
    if (newParam === '1') {
      const targetLoan = loanParam ? refs.loans.get(loanParam) : undefined;
      setPresetLoan({ loanId: targetLoan?.id, rmId: targetLoan?.rmId });
      setForm(true);
      const next = new URLSearchParams(params);
      next.delete('new');
      next.delete('loan');
      setParams(next, { replace: true });
    }
  }, [newParam, loanParam, params, setParams, refs.loans]);

  const visits = data.visits;
  const planned = visits.filter((v) => v.status === 'Planned');
  const kpi = useMemo(() => {
    const done30 = visits.filter((v) => v.status === 'Completed' && v.visitDate >= `${today.slice(0, 8)}01`);
    return {
      upcoming: planned.filter((v) => v.visitDate > today).length,
      due: planned.filter((v) => v.visitDate <= today).length,
      done: done30.length,
      flagged: visits.filter((v) => v.flagged).length,
      noGps: visits.filter((v) => v.status === 'Completed' && v.geofence === 'Not captured').length,
    };
  }, [visits, planned, today]);

  const rows = view === 'schedule' ? planned : visits.filter((v) => v.status !== 'Planned');
  const columns: Column<Visit>[] = [
    { key: 'when', header: 'Visit date & time', width: '14%', accessor: (v) => `${v.visitDate} ${v.visitTime ?? ''}`, render: (v) => <div><div className={cn('text-[11px] font-medium', v.status === 'Planned' && v.visitDate < today ? 'text-red-600' : 'text-slate-800')}>{formatDate(v.visitDate)} {v.visitTime}</div>{v.status === 'Planned' && v.visitDate < today && <div className="text-[10px] font-semibold uppercase text-red-600">Overdue – record outcome</div>}</div> },
    { key: 'loan', header: 'Loan / borrower', width: '16%', accessor: (v) => refs.loanLabel(v.loanId), render: (v) => <LoanCell loanId={v.loanId} /> },
    { key: 'rm', header: 'RM', width: '12%', accessor: (v) => refs.rmName(v.rmId), render: (v) => <span className="line-clamp-2 text-[11px]">{refs.rmName(v.rmId)}</span> },
    { key: 'purpose', header: 'Purpose', width: '14%', render: (v) => <span className="line-clamp-2 text-[11px]">{v.purpose}</span> },
    { key: 'outcome', header: 'Outcome', width: '14%', render: (v) => (v.status === 'Planned' ? <span className="text-slate-400">—</span> : <span className="line-clamp-2 text-[11px]" title={v.outcome}>{v.outcome}</span>) },
    { key: 'geofence', header: 'Geofence', width: '12%', accessor: (v) => v.geofence ?? '', render: (v) => (v.status === 'Completed' ? <div className="min-w-0"><StatusBadge status={v.geofence ?? 'Not captured'} />{v.distanceM !== undefined && <div className="text-[10px] text-slate-500">{v.distanceM} m / {v.radiusM} m</div>}</div> : <span className="text-slate-400">—</span>) },
    { key: 'status', header: 'Status', width: '12%', render: (v) => <div className="flex min-w-0 items-center gap-1"><StatusBadge status={v.status} />{v.flagged && <ShieldAlert size={14} className="shrink-0 text-red-600" aria-label="Flagged" />}</div> },
  ];
  const filters: FilterDef<Visit>[] = [
    { key: 'rm', label: 'Recovery Manager', options: data.rms.map((r) => ({ value: r.id, label: r.name })), accessor: (v) => v.rmId },
    { key: 'purpose', label: 'Purpose', options: toOptions(VISIT_PURPOSES), accessor: (v) => v.purpose },
    ...(view === 'history'
      ? [
          { key: 'status', label: 'Status', options: toOptions(['Completed', 'Missed', 'Cancelled']), accessor: (v: Visit) => v.status },
          { key: 'geofence', label: 'Geofence', options: toOptions(['Inside', 'Outside', 'Not captured']), accessor: (v: Visit) => (v.status === 'Completed' ? v.geofence : undefined) },
          { key: 'flag', label: 'Flagged', options: [{ value: 'yes', label: 'Flagged outside radius' }], accessor: (v: Visit) => (v.flagged ? 'yes' : undefined) },
        ]
      : [{ key: 'timing', label: 'Timing', options: [{ value: 'due', label: 'Due / overdue' }, { value: 'upcoming', label: 'Upcoming' }], accessor: (v: Visit) => (v.visitDate <= today ? 'due' : 'upcoming') }]),
  ];

  const fields: FieldDef[] = [
    { name: 'loanId', label: 'Loan account', type: 'select', required: true, span: 2, options: () => loanOptions(isLiveLoan) },
    { name: 'rmId', label: 'Recovery Manager', type: 'select', options: () => data.rms.filter((r) => r.status === 'Active').map((r) => ({ value: r.id, label: r.name })), hint: 'Defaults to the loan’s assigned RM.' },
    { name: 'purpose', label: 'Purpose', type: 'select', required: true, options: toOptions(VISIT_PURPOSES) },
    { name: 'visitDate', label: 'Visit date', type: 'date', required: true, validate: (v) => (v < today ? 'A visit cannot be scheduled in the past' : undefined) },
    { name: 'visitTime', label: 'Visit time', type: 'time', required: true },
    { name: 'notes', label: 'Instructions / notes', type: 'textarea' },
  ];

  return (
    <div>
      <KpiGrid cols={5}>
        <StatCard label="Upcoming visits" value={kpi.upcoming} icon={CalendarClock} accent="sky" />
        <StatCard label="Due / overdue (not recorded)" value={kpi.due} icon={CalendarX} accent={kpi.due ? 'amber' : 'emerald'} hint="planned for today or earlier" />
        <StatCard label="Completed this month" value={kpi.done} icon={Footprints} accent="emerald" />
        <StatCard label="Flagged outside radius" value={kpi.flagged} icon={ShieldAlert} accent={kpi.flagged ? 'red' : 'emerald'} />
        <StatCard label="Completed without GPS" value={kpi.noGps} icon={MapPinOff} accent="amber" />
      </KpiGrid>

      <div className="card mb-3 flex flex-wrap items-center gap-3 px-4 py-2.5 text-xs text-slate-600">
        <Radar size={16} className="text-navy-600" />
        <span>Geofence radius: a check-in further than this from the borrower location is flagged and escalated. GPS is <b>simulated</b> in this prototype.</span>
        <div className="ml-auto flex items-center gap-2">
          <input type="number" aria-label="Geofence radius in metres" className="input w-24 py-1 text-xs" min={20} max={5000} value={radiusInput} onChange={(e) => setRadiusInput(e.target.value)} />
          <span>metres</span>
          <button className="btn btn-secondary btn-sm" disabled={Number(radiusInput) === radius} onClick={() => act(() => setGeofenceRadius(Number(radiusInput)), 'Geofence radius updated', `${radiusInput} m (audited)`)}>Save</button>
        </div>
      </div>

      <SubTabs<View> tabs={[{ key: 'schedule', label: 'Visit schedule', count: planned.length }, { key: 'history', label: 'Visit history', count: visits.length - planned.length }]} active={view} onChange={setVisitView} />
      <div key={view}>
        <DataTable
          data={rows}
          columns={columns}
          filters={filters}
          dateFilter={{ label: 'Visit date', accessor: (v) => v.visitDate }}
          exportName={view === 'schedule' ? 'visit_schedule' : 'visit_history'}
          searchPlaceholder="Search account, borrower, RM…"
          searchText={(v) => `${refs.loanLabel(v.loanId)} ${refs.rmName(v.rmId)} ${v.outcome}`}
          defaultSort={{ key: 'when', dir: view === 'schedule' ? 'asc' : 'desc' }}
          onRowClick={setDetail}
          actionsWidth="5.75rem"
          toolbar={<button className="btn btn-primary btn-sm" onClick={() => setForm(true)}><Plus size={14} /> Schedule visit</button>}
          emptyMessage={view === 'schedule' ? 'No visit is planned. Use “Schedule visit” to plan one.' : 'No visit history yet.'}
          actions={(v) => (
            <div className="flex items-center justify-end gap-0.5">
              {(v.status === 'Planned' || v.status === 'Missed') && (
                <button
                  type="button"
                  className="btn-icon text-navy-800 hover:bg-navy-100"
                  title="Record outcome"
                  aria-label="Record outcome"
                  onClick={(e) => { e.stopPropagation(); setOutcome(v); }}
                >
                  <Crosshair size={15} />
                </button>
              )}
              <PopoverMenu
                trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label="Visit actions" title="More actions" onClick={(e) => { e.stopPropagation(); toggle(); }}><MoreVertical size={16} /></button>}
                items={[
                  { label: 'View details', onClick: () => setDetail(v) },
                  { label: 'Record outcome', onClick: () => setOutcome(v), hidden: v.status !== 'Planned' && v.status !== 'Missed' },
                  { label: 'Reschedule', onClick: () => setResched(v), hidden: v.status !== 'Planned' && v.status !== 'Missed' },
                  { label: 'Mark as missed', hidden: v.status !== 'Planned' || v.visitDate > today, onClick: async () => { const r = await confirm({ title: 'Mark visit as missed', message: `${refs.loanAccount(v.loanId)} · ${formatDate(v.visitDate)}`, confirmLabel: 'Mark missed', remarks: { label: 'Why did the visit not happen?', required: true } }); if (r !== null) act(() => markVisitMissed(v.id, r), 'Visit marked missed'); } },
                  { label: 'Cancel visit', danger: true, divider: true, hidden: v.status !== 'Planned', onClick: async () => { const r = await confirm({ title: 'Cancel visit', message: `${refs.loanAccount(v.loanId)} · ${formatDate(v.visitDate)}`, danger: true, confirmLabel: 'Cancel visit', remarks: { label: 'Reason', required: true } }); if (r !== null) act(() => cancelVisit(v.id, r), 'Visit cancelled'); } },
                  { label: 'Step back one stage', icon: <Undo2 size={15} />, hidden: !describeStepBack('visit', v.id), onClick: () => void stepBack('visit', v.id, refs.loanAccount(v.loanId)) },
                ]}
              />
            </div>
          )}
        />
      </div>

      <FormModal
        open={form}
        title="Schedule field visit"
        subtitle="The borrower location and geofence radius are captured at scheduling time"
        size="lg"
        fields={fields}
        defaultValues={{ visitDate: today, visitTime: '10:00', purpose: VISIT_PURPOSES[0], ...(presetLoan.loanId ? { loanId: presetLoan.loanId } : {}), ...(presetLoan.rmId ? { rmId: presetLoan.rmId } : {}) }}
        submitLabel="Schedule visit"
        onClose={() => { setForm(false); setPresetLoan({}); }}
        onSubmit={(v) => { if (act(() => scheduleVisit({ loanId: String(v.loanId), rmId: v.rmId ? String(v.rmId) : undefined, visitDate: String(v.visitDate), visitTime: String(v.visitTime), purpose: String(v.purpose), notes: String(v.notes ?? '') }), 'Visit scheduled', (x) => `${formatDate(x.visitDate)} ${x.visitTime} · ${refs.rmName(x.rmId)}`)) { setForm(false); setPresetLoan({}); } }}
      />
      <FormModal
        open={!!resched}
        title="Reschedule visit"
        subtitle={resched ? `${refs.loanAccount(resched.loanId)} · currently ${formatDate(resched.visitDate)} ${resched.visitTime ?? ''}` : undefined}
        fields={[
          { name: 'visitDate', label: 'New date', type: 'date', required: true, validate: (v) => (v < today ? 'Choose today or a future date' : undefined) },
          { name: 'visitTime', label: 'New time', type: 'time', required: true },
          { name: 'reason', label: 'Reason', type: 'textarea', required: true },
        ]}
        defaultValues={{ visitDate: resched && resched.visitDate >= today ? resched.visitDate : today, visitTime: resched?.visitTime ?? '10:00' }}
        submitLabel="Reschedule"
        onClose={() => setResched(null)}
        onSubmit={(v) => { if (resched && act(() => rescheduleVisit(resched.id, String(v.visitDate), String(v.visitTime), String(v.reason)), 'Visit rescheduled')) setResched(null); }}
      />
      <OutcomeModal visit={outcome} onClose={() => setOutcome(null)} />
      <VisitDrawer visit={detail ? data.visits.find((x) => x.id === detail.id) ?? detail : null} onClose={() => setDetail(null)} />
    </div>
  );
}

/* --------------------------------- geofence map --------------------------------- */
export function GeofenceMap({ target, fix, radius, className }: { target: { lat: number; lng: number }; fix?: { lat: number; lng: number }; radius: number; className?: string }) {
  const R = 6371000;
  const toXY = (p: { lat: number; lng: number }) => ({ x: ((p.lng - target.lng) * Math.PI * R * Math.cos((target.lat * Math.PI) / 180)) / 180, y: -((p.lat - target.lat) * Math.PI * R) / 180 });
  const f = fix ? toXY(fix) : undefined;
  const dist = f ? Math.hypot(f.x, f.y) : 0;
  const scale = Math.min(70 / radius, f ? 100 / Math.max(dist, 1) : 70 / radius);
  const inside = f ? dist <= radius : undefined;
  return (
    <svg viewBox="-120 -120 240 240" className={cn('h-52 w-52 rounded-lg border border-slate-200 bg-slate-50', className)} role="img" aria-label="Geofence view">
      <defs><pattern id="gf-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#e2e8f0" strokeWidth="0.6" /></pattern></defs>
      <rect x="-120" y="-120" width="240" height="240" fill="url(#gf-grid)" />
      <circle cx="0" cy="0" r={radius * scale} fill="rgba(16,185,129,.10)" stroke="#10b981" strokeDasharray="4 3" />
      <circle cx="0" cy="0" r="4" fill="#dc2626" />
      <text x="7" y="-6" fontSize="9" fill="#475569">Borrower</text>
      <text x={-radius * scale + 2} y={radius * scale > 40 ? -radius * scale * 0.72 : -radius * scale - 4} fontSize="8" fill="#047857">{radius} m</text>
      {f && (
        <>
          <line x1="0" y1="0" x2={f.x * scale} y2={f.y * scale} stroke={inside ? '#10b981' : '#ef4444'} strokeWidth="1" strokeDasharray="2 2" />
          <circle cx={f.x * scale} cy={f.y * scale} r="5" fill={inside ? '#059669' : '#dc2626'} stroke="#fff" strokeWidth="1.5" />
          <text x={f.x * scale + 8} y={f.y * scale + 3} fontSize="9" fill="#334155">RM · {Math.round(dist)} m</text>
        </>
      )}
    </svg>
  );
}

/* --------------------------------- record outcome --------------------------------- */
function OutcomeModal({ visit, onClose }: { visit: Visit | null; onClose: () => void }) {
  const toast = useToast();
  const refs = useRefs();
  const today = todayISO();
  const radius = getGeofenceRadius();
  const [outcome, setOutcome] = useState('');
  const [notes, setNotes] = useState('');
  const [met, setMet] = useState(true);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('10:00');
  const [fix, setFix] = useState<GpsFix | null>(null);
  const [files, setFiles] = useState<AttachmentDraft[]>([]);
  const [error, setError] = useState('');
  const [seen, setSeen] = useState<string | null>(null);
  if (visit && seen !== visit.id) {
    setSeen(visit.id);
    setOutcome(''); setNotes(''); setMet(true); setDate(visit.visitDate <= today ? visit.visitDate : today); setTime(visit.visitTime ?? '10:00'); setFix(null); setFiles([]); setError('');
  }
  if (!visit) return null;
  const target = visit.targetLat !== undefined && visit.targetLng !== undefined ? { lat: visit.targetLat, lng: visit.targetLng } : targetOfLoan(visit.loanId);
  const sim = (s: GpsScenario) => setFix(simulateGps(target, s, radius));
  const submit = () => {
    setError('');
    try {
      recordVisitOutcome(visit.id, { outcome, notes, borrowerMet: met, date, time, gps: fix ? { lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracyM } : null, attachments: files });
      if (fix && !fix.inside) toast.warning('Visit recorded and flagged', `Outside the ${radius} m radius – an escalation was raised`);
      else toast.success('Visit recorded', fix ? `Check-in verified ${fix.distanceM} m from the borrower` : 'No GPS captured');
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Modal
      open
      size="lg"
      title="Record visit outcome"
      subtitle={`${refs.loanAccount(visit.loanId)} · ${refs.loanCustomer(visit.loanId)} · ${visit.purpose}`}
      onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={submit}><CalendarCheck size={14} /> Save outcome</button></>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label">Outcome <span className="text-red-500">*</span></label>
          <select className="input" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="">Select outcome…</option>
            {VISIT_OUTCOMES.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </div>
        <div><label className="label">Visit date <span className="text-red-500">*</span></label><input type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></div>
        <div><label className="label">Visit time <span className="text-red-500">*</span></label><input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></div>
        <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2"><input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={met} onChange={(e) => setMet(e.target.checked)} /> Borrower / authorised person was met</label>
        <div className="sm:col-span-2"><label className="label">Visit notes <span className="text-red-500">*</span></label><textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was observed and agreed?" /></div>

        <div className="sm:col-span-2 rounded-lg border border-slate-200 p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-700">GPS check-in (simulated)</span>
            <span className="text-[11px] text-slate-500">Allowed radius {radius} m</span>
            <div className="ml-auto flex flex-wrap gap-1.5">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => sim('auto')}><Crosshair size={13} /> Capture GPS</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => sim('inside')}>Simulate inside</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => sim('outside')}>Simulate outside</button>
              {fix && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFix(null)}>Clear</button>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <GeofenceMap target={target} fix={fix ?? undefined} radius={radius} />
            <div className="min-w-[200px] flex-1 text-xs text-slate-600">
              {fix ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2"><StatusBadge status={fix.inside ? 'Inside' : 'Outside'} /><b>{fix.distanceM} m</b> from the borrower location</div>
                  <div>Latitude {fix.lat.toFixed(5)} · Longitude {fix.lng.toFixed(5)} · accuracy ±{fix.accuracyM} m</div>
                  {!fix.inside && <Banner tone="danger">This check-in is outside the allowed radius. It will be flagged on the visit and an escalation will be raised for the supervisor.</Banner>}
                </div>
              ) : (
                <p>No GPS fix yet. Capture one to validate the visit against the geofence, or save without GPS (the visit is then recorded as <i>Not captured</i>).</p>
              )}
            </div>
          </div>
        </div>
        <div className="sm:col-span-2"><AttachmentPicker kinds={['image', 'video', 'other']} drafts={files} onChange={setFiles} label="Photo / video / PDF visit report (optional)" hint="Stored in this browser only. Photos are resized automatically; PDFs and large videos keep content or file details only." /></div>
        {error && <div className="sm:col-span-2"><Banner tone="danger">{error}</Banner></div>}
      </div>
    </Modal>
  );
}

/* --------------------------------- detail drawer --------------------------------- */
function VisitDrawer({ visit, onClose }: { visit: Visit | null; onClose: () => void }) {
  const refs = useRefs();
  if (!visit) return null;
  const target = visit.targetLat !== undefined && visit.targetLng !== undefined ? { lat: visit.targetLat, lng: visit.targetLng } : undefined;
  const fix = visit.gpsLat !== undefined && visit.gpsLng !== undefined ? { lat: visit.gpsLat, lng: visit.gpsLng } : undefined;
  return (
    <DetailDrawer open onClose={onClose} width="lg" title={`${refs.loanAccount(visit.loanId)} · ${visit.purpose}`} subtitle={`${visit.id} · ${refs.loanCustomer(visit.loanId)}`} headerExtra={<div className="flex gap-2"><StatusBadge status={visit.status} />{visit.status === 'Completed' && <StatusBadge status={visit.geofence ?? 'Not captured'} />}{visit.flagged && <StatusBadge status="Flagged" className="!bg-red-100 !text-red-800" />}</div>}>
      <div className="space-y-4">
        <DetailGrid items={[
          { label: 'Recovery Manager', value: refs.rmName(visit.rmId) },
          { label: 'Planned for', value: `${formatDate(visit.visitDate)} ${visit.visitTime ?? ''}` },
          { label: 'Completed at', value: visit.completedAt ? formatDateTime(visit.completedAt) : '—' },
          { label: 'Borrower met', value: visit.borrowerMet === undefined ? '—' : visit.borrowerMet ? 'Yes' : 'No' },
          { label: 'Outcome', value: visit.outcome, wide: true },
          { label: 'Notes', value: visit.notes, wide: true },
          { label: 'Status reason', value: visit.statusReason, wide: true },
          { label: 'GPS distance from borrower', value: visit.distanceM !== undefined ? `${visit.distanceM} m (allowed ${visit.radiusM} m)` : 'Not captured' },
          { label: 'GPS coordinates', value: fix ? `${fix.lat.toFixed(5)}, ${fix.lng.toFixed(5)}` : '—' },
        ]} />
        {target && <div><h4 className="section-title mb-2">Geofence view</h4><GeofenceMap target={target} fix={fix} radius={visit.radiusM ?? getGeofenceRadius()} /></div>}
        <div><h4 className="section-title mb-2">Photos, videos & visit reports</h4><AttachmentGallery ownerType="visit" ownerId={visit.id} removable /></div>
        <AuditHistoryTimeline collection="visits" recordId={visit.id} />
      </div>
    </DetailDrawer>
  );
}
