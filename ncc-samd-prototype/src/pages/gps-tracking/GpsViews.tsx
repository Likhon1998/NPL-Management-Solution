import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  MapPin,
  Navigation,
  Route as RouteIcon,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { Branch, Customer, GpsLog, Loan, RecoveryManager, Region, Visit } from '../../types';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BarChartCard } from '../../components/charts/Charts';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { DetailDrawer } from '../../components/modals/DetailDrawer';
import { useToast } from '../../hooks/useToast';
import { getParamNumber, isLiveLoan } from '../../services/derived';
import { haversineM, simulateGpsPing } from '../../services/gps';
import { createRecord, updateRecord } from '../../services/repository';
import { formatBDTCompact, formatDate, formatDateTime, formatEID, timeAgo, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { GeofenceMap } from '../rm-performance/VisitsTab';
import { ActivityTimeline } from './ActivityTimeline';
import { BangladeshMap, type MapMarker } from './BangladeshMap';

const RM_STATUSES: NonNullable<RecoveryManager['fieldStatus']>[] = ['Active', 'Inactive', 'Out of Office'];

export const rmStatusColor = (s?: RecoveryManager['fieldStatus']) =>
  s === 'Inactive' ? '#64748b' : s === 'Out of Office' ? '#f59e0b' : '#10b981';

export interface GpsLookups {
  branchById: Map<string, Branch>;
  regionById: Map<string, Region>;
  rmById: Map<string, RecoveryManager>;
  loanById: Map<string, Loan>;
  custById: Map<string, Customer>;
}

export function RmAccountsDrawer({
  rm,
  loans,
  visits,
  gpsLogs,
  lookups,
  onClose,
}: {
  rm: RecoveryManager | null;
  loans: Loan[];
  visits: Visit[];
  gpsLogs: GpsLog[];
  lookups: GpsLookups;
  onClose: () => void;
}) {
  if (!rm) return null;
  const branch = lookups.branchById.get(rm.branchId);
  const region = lookups.regionById.get(rm.regionId);
  const myLoans = loans.filter((l) => l.rmId === rm.id && isLiveLoan(l));
  const myVisits = visits.filter((v) => v.rmId === rm.id);
  const lastLog = gpsLogs.filter((g) => g.rmId === rm.id).sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))[0];

  const rows = myLoans.map((l) => {
    const lv = myVisits.filter((v) => v.loanId === l.id).sort((a, b) => (a.visitDate < b.visitDate ? 1 : -1))[0];
    const cust = lookups.custById.get(l.customerId);
    return {
      id: l.id,
      accountNo: l.accountNo,
      borrower: cust?.name ?? l.customerId,
      outstanding: l.outstanding,
      dpd: l.dpd,
      visitStatus: lv?.status ?? 'Not Scheduled',
      visitDate: lv?.visitDate,
      geofence: lv?.geofence ?? '—',
    };
  });

  return (
    <DetailDrawer
      open={!!rm}
      onClose={onClose}
      title={`${rm.name} (${formatEID(rm.employeeId)})`}
      subtitle={`${branch?.name ?? rm.branchId} · ${region?.name ?? rm.regionId} · ${rm.zone}`}
      width="xl"
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4">
          <div>
            <div className="text-[11px] text-slate-400">Field Status</div>
            <div className="mt-0.5"><StatusBadge status={rm.fieldStatus ?? 'Active'} /></div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Last Activity</div>
            <div className="mt-0.5 font-medium text-slate-800">{timeAgo(lastLog ? lastLog.timestamp : (rm.lastFieldActivityAt ?? rm.updatedAt))}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Assigned Live Loans</div>
            <div className="mt-0.5 font-bold text-navy-800">{myLoans.length}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Visits Completed / Total</div>
            <div className="mt-0.5 font-bold text-emerald-700">
              {myVisits.filter((v) => v.status === 'Completed').length} / {myVisits.length}
            </div>
          </div>
        </div>

        <div>
          <h4 className="section-title mb-2">Assigned Loan Accounts & Visit Status</h4>
          <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Account</th>
                  <th className="px-3 py-2">Borrower</th>
                  <th className="px-3 py-2 text-right">Outstanding</th>
                  <th className="px-3 py-2 text-right">DPD</th>
                  <th className="px-3 py-2">Visit Status</th>
                  <th className="px-3 py-2">Geofence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono">
                      <Link className="text-navy-700 hover:underline" to={`/loan-monitoring/loans/${r.id}`}>
                        {r.accountNo}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{r.borrower}</td>
                    <td className="px-3 py-2 text-right">{formatBDTCompact(r.outstanding)}</td>
                    <td className="px-3 py-2 text-right">{r.dpd}d</td>
                    <td className="px-3 py-2"><StatusBadge status={r.visitStatus} /></td>
                    <td className="px-3 py-2"><StatusBadge status={r.geofence === '—' ? 'Other' : r.geofence} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h4 className="section-title mb-2">RM Activity Timeline</h4>
          <ActivityTimeline initialRm={rm.id} />
        </div>
      </div>
    </DetailDrawer>
  );
}

export function RmActivityStatusPanel({
  rms,
  loans,
  visits,
  gpsLogs,
  lookups,
  onSelectRm,
}: {
  rms: RecoveryManager[];
  loans: Loan[];
  visits: Visit[];
  gpsLogs: GpsLog[];
  lookups: GpsLookups;
  onSelectRm: (rm: RecoveryManager) => void;
}) {
  const toast = useToast();

  const rows = useMemo(() => {
    return rms.map((rm) => {
      const myLoans = loans.filter((l) => l.rmId === rm.id && isLiveLoan(l));
      const myVisits = visits.filter((v) => v.rmId === rm.id);
      const last = gpsLogs.filter((g) => g.rmId === rm.id).sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))[0];
      return {
        ...rm,
        fieldStatus: rm.fieldStatus ?? 'Active',
        branchName: lookups.branchById.get(rm.branchId)?.name ?? rm.branchId,
        regionName: lookups.regionById.get(rm.regionId)?.name ?? rm.regionId,
        assignedCount: myLoans.length,
        completedVisits: myVisits.filter((v) => v.status === 'Completed').length,
        totalVisits: myVisits.length,
        lastActivity: last?.timestamp ?? rm.lastFieldActivityAt ?? rm.updatedAt,
        lastLocation: last?.locationLabel ?? `${lookups.branchById.get(rm.branchId)?.name ?? ''} Branch`,
      };
    });
  }, [rms, loans, visits, gpsLogs, lookups]);

  const cols: Column<(typeof rows)[number]>[] = [
    {
      key: 'name',
      header: 'Recovery Manager',
      accessor: (r) => `${r.name} ${formatEID(r.employeeId)}`,
      render: (r) => (
        <div>
          <div className="font-medium text-navy-800">{r.name}</div>
          <div className="text-[11px] text-slate-500">{formatEID(r.employeeId)} · {r.designation}</div>
        </div>
      ),
    },
    {
      key: 'branchName',
      header: 'Branch / Region',
      accessor: (r) => `${r.branchName} ${r.regionName}`,
      render: (r) => (
        <div>
          <div>{r.branchName}</div>
          <div className="text-[11px] text-slate-400">{r.regionName}</div>
        </div>
      ),
    },
    {
      key: 'fieldStatus',
      header: 'Field Status',
      accessor: (r) => r.fieldStatus,
      render: (r) => <StatusBadge status={r.fieldStatus} />,
    },
    {
      key: 'lastActivity',
      header: 'Last Activity',
      accessor: (r) => r.lastActivity,
      render: (r) => (
        <div>
          <div className="text-xs">{formatDateTime(r.lastActivity)}</div>
          <div className="text-[11px] text-slate-400">{r.lastLocation}</div>
        </div>
      ),
    },
    { key: 'assignedCount', header: 'Assigned Accounts', align: 'right' },
    {
      key: 'completedVisits',
      header: 'Visits (Done/Total)',
      align: 'right',
      render: (r) => `${r.completedVisits} / ${r.totalVisits}`,
    },
  ];

  const filters: FilterDef<(typeof rows)[number]>[] = [
    { key: 'region', label: 'Region', options: [...lookups.regionById.values()].map((r) => ({ value: r.id, label: r.name })), accessor: (r) => r.regionId },
    { key: 'branch', label: 'Branch', options: [...lookups.branchById.values()].map((b) => ({ value: b.id, label: b.name })), accessor: (r) => r.branchId },
    { key: 'status', label: 'Status', options: toOptions(RM_STATUSES), accessor: (r) => r.fieldStatus },
  ];

  return (
    <DataTable
      data={rows}
      columns={cols}
      filters={filters}
      exportName="rm_activity_status"
      exportModule="GPS Tracking & RM Activity"
      onRowClick={(r) => onSelectRm(r)}
      actions={(r) => (
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <select
            className="input h-7 px-1.5 text-[11px]"
            aria-label={`Status for ${r.name}`}
            value={r.fieldStatus}
            onChange={(e) => {
              const next = e.target.value as RecoveryManager['fieldStatus'];
              updateRecord(
                'rms',
                r.id,
                { fieldStatus: next, lastFieldActivityAt: new Date().toISOString() },
                { action: 'RM_STATUS_CHANGE', description: `RM ${r.name} field status set to ${next} (simulated)` },
              );
              toast.info('RM status updated (simulated)', `${r.name} → ${next}`);
            }}
          >
            {RM_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      )}
    />
  );
}

export function HistoricalVisitTrackingPanel({
  rms,
  gpsLogs,
  lookups,
}: {
  rms: RecoveryManager[];
  gpsLogs: GpsLog[];
  lookups: GpsLookups;
}) {
  const [rmId, setRmId] = useState(rms[0]?.id ?? '');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const trail = useMemo(() => {
    return gpsLogs
      .filter((g) => {
        if (rmId && g.rmId !== rmId) return false;
        const d = g.timestamp.slice(0, 10);
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
        return true;
      })
      .sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1));
  }, [gpsLogs, rmId, fromDate, toDate]);

  const markers: MapMarker[] = trail.map((g, idx) => ({
    id: g.id,
    lat: g.lat,
    lng: g.lng,
    kind: 'checkin',
    verified: g.verified,
    label: `#${idx + 1} ${g.event}: ${g.locationLabel} (${formatDateTime(g.timestamp)})`,
  }));

  const routePoints = trail.map((g) => ({ lat: g.lat, lng: g.lng }));

  const cols: Column<GpsLog>[] = [
    { key: 'timestamp', header: 'Timestamp', accessor: (g) => g.timestamp, render: (g) => formatDateTime(g.timestamp) },
    { key: 'event', header: 'Activity Event', render: (g) => <StatusBadge status={g.event} /> },
    { key: 'locationLabel', header: 'Location / Premises' },
    {
      key: 'loanId',
      header: 'Loan / Borrower',
      accessor: (g) => (g.loanId ? lookups.loanById.get(g.loanId)?.accountNo ?? g.loanId : ''),
      render: (g) => (g.loanId ? lookups.loanById.get(g.loanId)?.accountNo ?? g.loanId : '—'),
    },
    { key: 'coords', header: 'Fictional Coordinates', render: (g) => <span className="font-mono text-[11px]">{g.lat.toFixed(4)}, {g.lng.toFixed(4)}</span> },
    { key: 'distanceFromTargetM', header: 'Target Distance', align: 'right', render: (g) => `${g.distanceFromTargetM} m` },
    { key: 'verified', header: 'Geofence', render: (g) => <StatusBadge status={g.verified ? 'Inside' : 'Outside'} /> },
  ];

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end justify-between gap-3 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Recovery Manager</label>
            <SearchableSelect
              className="h-9 min-w-[230px]"
              allowEmpty={false}
              value={rmId}
              onChange={setRmId}
              options={rms.map((r) => ({
                value: r.id,
                label: `${r.name} (${lookups.branchById.get(r.branchId)?.name})`,
              }))}
              placeholder="Recovery Manager"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">From Date</label>
            <input type="date" className="input h-9" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">To Date</label>
            <input type="date" className="input h-9" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <RouteIcon size={15} className="text-sky-600" />
          <span><strong>{trail.length}</strong> simulated route checkpoints displayed</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="card p-3 lg:col-span-2">
          <div className="mb-2 text-xs font-semibold text-navy-800">Simulated Route Breadcrumb</div>
          <div className="h-[360px] overflow-hidden rounded-xl border border-[#b7cbe3] shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_10px_24px_-14px_rgba(13,42,84,0.35)]">
            <BangladeshMap
              markers={markers}
              routes={[{ id: 'route', points: routePoints, color: '#0284c7', label: 'Simulated RM historical route' }]}
            />
          </div>
        </div>
        <div className="lg:col-span-3">
          <DataTable
            data={trail}
            columns={cols}
            exportName={`historical_route_${rmId}`}
            exportModule="GPS Tracking & RM Activity"
            pageSize={8}
          />
        </div>
      </div>
    </div>
  );
}

export function GeofencingValidationPanel({
  gpsLogs,
  rms,
  loans,
  lookups,
}: {
  gpsLogs: GpsLog[];
  rms: RecoveryManager[];
  loans: Loan[];
  lookups: GpsLookups;
}) {
  const toast = useToast();
  const radius = getParamNumber('VISIT_GEOFENCE_M', 200);
  const [onlyMismatches, setOnlyMismatches] = useState(false);
  const [selectedLog, setSelectedLog] = useState<GpsLog | null>(null);
  const [simRmId, setSimRmId] = useState(rms[0]?.id ?? '');
  const [simLoanId, setSimLoanId] = useState('');

  const logs = useMemo(() => {
    const base = gpsLogs.filter((g) => g.event === 'Visit' || !g.verified);
    return (onlyMismatches ? base.filter((g) => !g.verified || g.distanceFromTargetM > radius) : base).sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
  }, [gpsLogs, onlyMismatches, radius]);

  const activeLog = selectedLog ?? logs[0] ?? null;
  const activeBranch = activeLog
    ? lookups.branchById.get((activeLog.loanId ? lookups.loanById.get(activeLog.loanId)?.branchId : lookups.rmById.get(activeLog.rmId)?.branchId) ?? '')
    : undefined;

  const rmLoans = useMemo(
    () => loans.filter((l) => l.rmId === simRmId && isLiveLoan(l)),
    [loans, simRmId],
  );

  const simulateValidation = (forceMismatch: boolean) => {
    const rm = lookups.rmById.get(simRmId);
    if (!rm) return;
    const loan = lookups.loanById.get(simLoanId || rmLoans[0]?.id || '');
    const branch = lookups.branchById.get(loan?.branchId ?? rm.branchId);
    const targetLat = branch?.lat ?? rm.lat;
    const targetLng = branch?.lng ?? rm.lng;
    const delta = forceMismatch ? 0.0055 : 0.0007;
    const lat = +(targetLat + delta).toFixed(5);
    const lng = +(targetLng + delta).toFixed(5);
    const dist = haversineM(lat, lng, targetLat, targetLng);
    const verified = dist <= radius;
    const created = createRecord(
      'gps_logs',
      {
        rmId: rm.id,
        loanId: loan?.id,
        timestamp: new Date().toISOString(),
        lat,
        lng,
        accuracyM: 12,
        event: 'Visit',
        locationLabel: loan ? `${lookups.custById.get(loan.customerId)?.name ?? 'Borrower'} (Simulated Check)` : `${branch?.name ?? 'Branch'} Check`,
        distanceFromTargetM: dist,
        verified,
      },
      { action: 'GEOFENCE_CHECK_SIM', description: `Simulated geofence check for ${rm.name}: ${dist}m (${verified ? 'Inside' : 'Mismatch flagged'})` },
    );
    setSelectedLog(created);
    if (verified) toast.success('Geofence verified (Inside)', `${dist}m ≤ ${radius}m threshold`);
    else toast.warning('Geofence mismatch flagged', `${dist}m exceeds ${radius}m geofence threshold`);
  };

  const cols: Column<GpsLog>[] = [
    { key: 'timestamp', header: 'Timestamp', accessor: (g) => g.timestamp, render: (g) => formatDateTime(g.timestamp) },
    { key: 'rmId', header: 'RM', accessor: (g) => lookups.rmById.get(g.rmId)?.name ?? g.rmId },
    { key: 'locationLabel', header: 'Visit Target / Location' },
    { key: 'distanceFromTargetM', header: 'Deviation', align: 'right', render: (g) => <span className={g.distanceFromTargetM > radius ? 'font-bold text-red-600' : 'text-emerald-700'}>{g.distanceFromTargetM} m</span> },
    {
      key: 'verified',
      header: 'Geofence Result',
      accessor: (g) => (g.verified ? 'Inside' : 'Outside'),
      render: (g) => <StatusBadge status={g.verified ? 'Inside' : 'Outside'} />,
    },
  ];

  const mismatches = gpsLogs.filter((g) => !g.verified || g.distanceFromTargetM > radius).length;

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end justify-between gap-3 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">RM</label>
            <SearchableSelect
              className="h-9"
              allowEmpty={false}
              value={simRmId}
              onChange={(id) => {
                setSimRmId(id);
                setSimLoanId('');
              }}
              options={rms.map((r) => ({ value: r.id, label: r.name }))}
              placeholder="RM"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Target Account</label>
            <SearchableSelect
              className="h-9 min-w-[200px]"
              value={simLoanId}
              onChange={setSimLoanId}
              placeholder="First assigned overdue loan"
              options={rmLoans.map((l) => ({
                value: l.id,
                label: `${l.accountNo} (${lookups.custById.get(l.customerId)?.name})`,
              }))}
            />
          </div>
          <button className="btn btn-secondary text-xs" onClick={() => simulateValidation(false)}>
            <ShieldCheck size={14} className="text-emerald-600" /> Simulate Valid Check-in
          </button>
          <button className="btn btn-secondary text-xs" onClick={() => simulateValidation(true)}>
            <ShieldAlert size={14} className="text-red-600" /> Simulate Mismatch Flag
          </button>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
          <input type="checkbox" checked={onlyMismatches} onChange={(e) => setOnlyMismatches(e.target.checked)} />
          Flagged Mismatches Only ({mismatches}) · Radius {radius}m
        </label>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <DataTable
            data={logs}
            columns={cols}
            exportName="geofencing_validation_log"
            exportModule="GPS Tracking & RM Activity"
            pageSize={8}
            onRowClick={setSelectedLog}
          />
        </div>

        <div className="card p-4">
          <h4 className="section-title mb-2">Geofence Validation Preview</h4>
          {activeLog && activeBranch ? (
            <div className="space-y-3 text-xs">
              <GeofenceMap
                target={{ lat: activeBranch.lat, lng: activeBranch.lng }}
                fix={{ lat: activeLog.lat, lng: activeLog.lng }}
                radius={radius}
              />
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-navy-800">{lookups.rmById.get(activeLog.rmId)?.name}</span>
                  <StatusBadge status={activeLog.verified ? 'Inside' : 'Outside'} />
                </div>
                <div className="mt-1 text-slate-600">{activeLog.locationLabel}</div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  Distance: {activeLog.distanceFromTargetM}m (Threshold: {radius}m)
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-400">Select a visit log to preview geofence check.</div>
          )}
        </div>
      </div>
    </div>
  );
}

export function VisitAdherenceReportPanel({
  branches,
  regions,
  visits,
  gpsLogs,
  lookups,
}: {
  branches: Branch[];
  regions: Region[];
  visits: Visit[];
  gpsLogs: GpsLog[];
  lookups: GpsLookups;
}) {
  const [groupBy, setGroupBy] = useState<'branch' | 'region'>('branch');

  const branchRows = useMemo(() => {
    return branches.map((b) => {
      const reg = lookups.regionById.get(b.regionId);
      const bv = visits.filter((v) => lookups.loanById.get(v.loanId)?.branchId === b.id || lookups.rmById.get(v.rmId)?.branchId === b.id);
      const scheduled = bv.length;
      const completed = bv.filter((v) => v.status === 'Completed').length;
      const missed = bv.filter((v) => v.status === 'Missed' || (v.status === 'Planned' && v.visitDate < todayISO())).length;
      const verified = gpsLogs.filter((g) => g.event === 'Visit' && g.verified && lookups.rmById.get(g.rmId)?.branchId === b.id).length;
      const adherencePct = scheduled ? Math.round((completed / scheduled) * 100) : 0;
      return { id: b.id, name: b.name, region: reg?.name ?? '—', scheduled, completed, missed, verified, adherencePct };
    });
  }, [branches, visits, gpsLogs, lookups]);

  const regionRows = useMemo(() => {
    return regions.map((r) => {
      const sub = branchRows.filter((b) => b.region === r.name);
      const scheduled = sub.reduce((s, x) => s + x.scheduled, 0);
      const completed = sub.reduce((s, x) => s + x.completed, 0);
      const missed = sub.reduce((s, x) => s + x.missed, 0);
      const verified = sub.reduce((s, x) => s + x.verified, 0);
      return { id: r.id, name: r.name, region: r.head, scheduled, completed, missed, verified, adherencePct: scheduled ? Math.round((completed / scheduled) * 100) : 0 };
    });
  }, [regions, branchRows]);

  const activeRows = groupBy === 'branch' ? branchRows : regionRows;

  const cols: Column<(typeof activeRows)[number]>[] = [
    { key: 'name', header: groupBy === 'branch' ? 'Branch' : 'Region', render: (r) => <span className="font-medium text-navy-800">{r.name}</span> },
    { key: 'region', header: groupBy === 'branch' ? 'Region' : 'Regional Head' },
    { key: 'scheduled', header: 'Scheduled Visits', align: 'right' },
    { key: 'completed', header: 'Completed', align: 'right', render: (r) => <span className="font-semibold text-emerald-700">{r.completed}</span> },
    { key: 'missed', header: 'Missed / Overdue', align: 'right', render: (r) => <span className={r.missed ? 'font-semibold text-red-600' : 'text-slate-400'}>{r.missed}</span> },
    { key: 'verified', header: 'Geofence Verified', align: 'right' },
    { key: 'adherencePct', header: 'Adherence %', align: 'right', render: (r) => <span className="font-bold text-navy-800">{r.adherencePct}%</span> },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-2">
          <button className={`btn text-xs ${groupBy === 'branch' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setGroupBy('branch')}>
            Branch-wise Report
          </button>
          <button className={`btn text-xs ${groupBy === 'region' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setGroupBy('region')}>
            Region-wise Report
          </button>
        </div>
      </div>

      <BarChartCard
        title={`${groupBy === 'branch' ? 'Branch' : 'Region'} Scheduled vs Completed Visits`}
        data={activeRows}
        xKey="name"
        height={220}
        series={[
          { key: 'scheduled', label: 'Scheduled', color: '#94a3b8' },
          { key: 'completed', label: 'Completed', color: '#10b981' },
          { key: 'missed', label: 'Missed', color: '#ef4444' },
        ]}
      />

      <DataTable
        data={activeRows}
        columns={cols}
        exportName={`visit_adherence_${groupBy}`}
        exportModule="GPS Tracking & RM Activity"
      />
    </div>
  );
}

export function LiveRmDashboardPanel({
  rms,
  branches,
  regions,
  loans,
  visits,
  gpsLogs,
  lookups,
  onOpenDrawer,
}: {
  rms: RecoveryManager[];
  branches: Branch[];
  regions: Region[];
  loans: Loan[];
  visits: Visit[];
  gpsLogs: GpsLog[];
  lookups: GpsLookups;
  onOpenDrawer: (rm: RecoveryManager) => void;
}) {
  const toast = useToast();
  const [regionId, setRegionId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [rmFilterId, setRmFilterId] = useState('');
  const [selectedId, setSelectedId] = useState<string>(rms[0]?.id ?? '');
  const [simLoanId, setSimLoanId] = useState('');

  const filteredBranches = useMemo(
    () => (regionId ? branches.filter((b) => b.regionId === regionId) : branches),
    [branches, regionId],
  );

  const visibleRms = useMemo(() => {
    return rms.filter((r) => {
      if (regionId && r.regionId !== regionId) return false;
      if (branchId && r.branchId !== branchId) return false;
      if (rmFilterId && r.id !== rmFilterId) return false;
      return true;
    });
  }, [rms, regionId, branchId, rmFilterId]);

  const activeRm = visibleRms.find((r) => r.id === selectedId) ?? visibleRms[0] ?? rms[0];

  const latestByRm = useMemo(() => {
    const map = new Map<string, GpsLog>();
    gpsLogs.forEach((g) => {
      const cur = map.get(g.rmId);
      if (!cur || g.timestamp > cur.timestamp) map.set(g.rmId, g);
    });
    return map;
  }, [gpsLogs]);

  const markers: MapMarker[] = [
    ...filteredBranches.map((b) => ({ id: b.id, lat: b.lat, lng: b.lng, kind: 'branch' as const, label: `${b.name} Branch` })),
    ...gpsLogs
      .filter((g) => visibleRms.some((r) => r.id === g.rmId))
      .slice(-45)
      .map((g) => ({
        id: g.id,
        lat: g.lat,
        lng: g.lng,
        kind: 'checkin' as const,
        verified: g.verified,
        label: `${lookups.rmById.get(g.rmId)?.name ?? ''}: ${g.locationLabel}`,
      })),
    ...visibleRms.map((r) => {
      const last = latestByRm.get(r.id);
      return {
        id: r.id,
        lat: last?.lat ?? r.lat,
        lng: last?.lng ?? r.lng,
        kind: 'rm' as const,
        color: rmStatusColor(r.fieldStatus),
        selected: activeRm?.id === r.id,
        label: `${r.name} [${r.fieldStatus ?? 'Active'}] (${lookups.branchById.get(r.branchId)?.name})`,
      };
    }),
  ];

  const assignedLoans = useMemo(
    () => (activeRm ? loans.filter((l) => l.rmId === activeRm.id && isLiveLoan(l)) : []),
    [loans, activeRm],
  );
  const rmVisits = useMemo(
    () => (activeRm ? visits.filter((v) => v.rmId === activeRm.id) : []),
    [visits, activeRm],
  );

  const ping = () => {
    if (!activeRm) return;
    const g = simulateGpsPing(activeRm.id, simLoanId ? 'Visit' : 'Check-in', simLoanId || undefined);
    if (!g) return;
    updateRecord('rms', activeRm.id, { lastFieldActivityAt: g.timestamp }, { silent: true });
    if (g.verified) toast.success('Simulated ping verified', `${activeRm.name} · ${g.locationLabel} (${g.distanceFromTargetM}m)`);
    else toast.warning('Geofence mismatch flagged (simulated)', `${g.distanceFromTargetM}m from target`);
  };

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end justify-between gap-3 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Region</label>
            <SearchableSelect
              className="h-9"
              value={regionId}
              onChange={(id) => {
                setRegionId(id);
                setBranchId('');
              }}
              placeholder="All Regions"
              options={regions.map((r) => ({ value: r.id, label: r.name }))}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Branch</label>
            <SearchableSelect
              className="h-9"
              value={branchId}
              onChange={setBranchId}
              placeholder="All Branches"
              options={filteredBranches.map((b) => ({ value: b.id, label: b.name }))}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">RM</label>
            <SearchableSelect
              className="h-9"
              value={rmFilterId}
              onChange={setRmFilterId}
              placeholder={`All RMs (${rms.length})`}
              options={rms.map((r) => ({ value: r.id, label: r.name }))}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Active</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Out of Office</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Inactive</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-red-500" /> Geofence Mismatch</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="card flex flex-col overflow-hidden lg:col-span-5">
          <div className="chart-card-head flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div>
              <h3 className="section-title flex items-center gap-1.5"><MapPin size={14} className="text-navy-700" /> Fictional RM Location Map</h3>
              <p className="mt-0.5 pl-3 text-[11px] text-slate-500">Simulated live field positions across Bangladesh</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700 ring-1 ring-emerald-200">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              Simulated Live
            </span>
          </div>
          <div className="flex-1 p-3">
            <div className="min-h-[380px] flex-1 overflow-hidden rounded-xl border border-[#b7cbe3] shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_10px_24px_-14px_rgba(13,42,84,0.35)]">
              <BangladeshMap
                markers={markers}
                onSelect={(id) => {
                  if (id.startsWith('RM-')) setSelectedId(id);
                }}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#dbe6f2] bg-[#f4f9fd] px-4 py-2.5 text-[11px] text-slate-600">
            <span>
              <strong className="text-navy-900">{visibleRms.length}</strong> RMs · <strong className="text-navy-900">{filteredBranches.length}</strong> branches on map
            </span>
            <span>{activeRm ? <>Selected: <strong className="text-navy-900">{activeRm.name}</strong> — click a marker to inspect</> : 'Click an RM marker to inspect'}</span>
          </div>
        </div>

        <div className="space-y-4 lg:col-span-7">
          <div className="card p-4">
            <h3 className="section-title mb-2 flex items-center gap-1.5"><UserCheck size={14} /> Field RM Roster (Click RM to inspect assigned accounts)</h3>
            <div className="grid max-h-48 grid-cols-1 gap-2 overflow-auto sm:grid-cols-2">
              {visibleRms.map((r) => {
                const last = latestByRm.get(r.id);
                const isSel = activeRm?.id === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={`flex items-center justify-between rounded-lg border p-2.5 text-left text-xs transition-colors ${isSel ? 'border-navy-700 bg-navy-50/70' : 'border-slate-200 hover:bg-slate-50'}`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-navy-900">{r.name}</div>
                      <div className="truncate text-[11px] text-slate-500">
                        {lookups.branchById.get(r.branchId)?.name} · Last: {timeAgo(last ? last.timestamp : (r.lastFieldActivityAt ?? r.updatedAt))}
                      </div>
                    </div>
                    <StatusBadge status={r.fieldStatus ?? 'Active'} />
                  </button>
                );
              })}
            </div>
          </div>

          {activeRm && (
            <div className="card space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-bold text-navy-900">{activeRm.name}</h4>
                    <StatusBadge status={activeRm.fieldStatus ?? 'Active'} />
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {lookups.branchById.get(activeRm.branchId)?.name} · {lookups.regionById.get(activeRm.regionId)?.name} · Last activity:{' '}
                    {formatDateTime(latestByRm.get(activeRm.id)?.timestamp ?? activeRm.lastFieldActivityAt)}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <SearchableSelect
                    size="sm"
                    className="h-8 max-w-[180px]"
                    value={simLoanId}
                    onChange={setSimLoanId}
                    placeholder="Branch Check-in"
                    options={assignedLoans.slice(0, 12).map((l) => ({ value: l.id, label: l.accountNo }))}
                  />
                  <button className="btn btn-secondary px-2.5 py-1 text-xs" onClick={ping}>
                    <Navigation size={13} /> Simulate GPS Ping
                  </button>
                  <button className="btn btn-primary px-2.5 py-1 text-xs" onClick={() => onOpenDrawer(activeRm)}>
                    Full Dossier
                  </button>
                </div>
              </div>

              <div className="max-h-52 overflow-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-1.5">Assigned Account</th>
                      <th className="px-3 py-1.5">Borrower</th>
                      <th className="px-3 py-1.5 text-right">DPD</th>
                      <th className="px-3 py-1.5">Visit Status</th>
                      <th className="px-3 py-1.5">Last Visit Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {assignedLoans.slice(0, 8).map((l) => {
                      const lv = rmVisits.filter((v) => v.loanId === l.id).sort((a, b) => (a.visitDate < b.visitDate ? 1 : -1))[0];
                      return (
                        <tr key={l.id} className="hover:bg-slate-50">
                          <td className="px-3 py-1.5 font-mono text-navy-800">{l.accountNo}</td>
                          <td className="px-3 py-1.5">{lookups.custById.get(l.customerId)?.name ?? l.customerId}</td>
                          <td className="px-3 py-1.5 text-right">{l.dpd}d</td>
                          <td className="px-3 py-1.5"><StatusBadge status={lv?.status ?? 'Planned'} /></td>
                          <td className="px-3 py-1.5 text-slate-500">{lv ? formatDate(lv.visitDate) : 'Not scheduled'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
