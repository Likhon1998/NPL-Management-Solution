import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BarChart3 } from 'lucide-react';
import type { RecoveryManager } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useRmData } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { computeRmMetrics, resolveWindow } from '../../services/rmEngine';
import { displayEID, formatBDT, formatDate, todayISO } from '../../utils/format';
import { branchOptions, regionOptions, supervisorOptions, toOptions, userOptions } from '../../utils/options';
import { getItem } from '../../services/storage';
import { RmProfileDrawer } from './RmProfile';
import { useBank } from '../../theme/bankTheme';

const DESIGNATIONS = ['Senior Recovery Manager', 'Recovery Manager', 'Assistant Recovery Manager'];

const fields: FieldDef[] = [
  { name: 'employeeId', label: 'Account ID (EID)', type: 'text', required: true, placeholder: 'NCC-2100', hint: 'Shown as EID: <id no>' },
  { name: 'name', label: 'Full name', type: 'text', required: true },
  { name: 'designation', label: 'Designation', type: 'select', required: true, options: toOptions(DESIGNATIONS) },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
  { name: 'phone', label: 'Mobile', type: 'tel', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'branchId', label: 'Home branch', type: 'select', required: true, options: branchOptions },
  {
    name: 'regionId',
    label: 'Region',
    type: 'select',
    required: true,
    options: regionOptions,
    validate: (v, all) => {
      const b = all.branchId ? getItem('branches', all.branchId) : undefined;
      return b && v && b.regionId !== v ? `The selected branch belongs to ${getItem('regions', b.regionId)?.name ?? 'another region'}` : undefined;
    },
    hint: 'Must match the region of the home branch.',
  },
  { name: 'supervisorId', label: 'Recovery supervisor', type: 'select', options: supervisorOptions },
  { name: 'userId', label: 'Login user', type: 'select', options: userOptions },
  { name: 'zone', label: 'Zone / territory', type: 'text', required: true },
  { name: 'joinDate', label: 'Joining date', type: 'date', required: true, validate: (v) => (v > todayISO() ? 'Joining date cannot be in the future' : undefined) },
  { name: 'monthlyTarget', label: 'Monthly recovery target', type: 'number', required: true, min: 1, prefix: '৳', format: 'currency' },
  { name: 'lat', label: 'Base latitude', type: 'number', required: true, min: 20, max: 27, step: 0.0001, hint: 'Used for the simulated GPS map' },
  { name: 'lng', label: 'Base longitude', type: 'number', required: true, min: 87, max: 93, step: 0.0001 },
];

export function RmDirectoryTab() {
  const bank = useBank();
  const formFields = fields.map((f) => (f.name === 'employeeId' && bank.id === 'nrb' ? { ...f, placeholder: 'NRB-2100' } : f));
  const refs = useRefs();
  const loans = useCollection('loans');
  const data = useRmData();
  const [params, setParams] = useSearchParams();
  const [profile, setProfile] = useState<string | null>(null);
  const today = todayISO();

  /* Global search / deep links: ?profile=<rmId> opens the performance drawer */
  useEffect(() => {
    const id = params.get('profile');
    if (!id || !data.rms.some((r) => r.id === id)) return;
    setProfile(id);
    const next = new URLSearchParams(params);
    next.delete('profile');
    setParams(next, { replace: true });
  }, [params, setParams, data.rms]);
  const metrics = useMemo(() => {
    const w = resolveWindow({ from: '', to: '' }, today);
    return new Map(data.rms.map((r) => [r.id, computeRmMetrics(data, [r], w.from, w.to, today, r.id)]));
  }, [data, today]);

  const columns: Column<RecoveryManager>[] = [
    { key: 'name', header: 'Recovery Manager', accessor: (r) => `${r.name} ${displayEID(r.employeeId, bank.id)}`, render: (r) => <div><div className="font-medium text-slate-800">{r.name}</div><div className="text-[11px] text-slate-500">{displayEID(r.employeeId, bank.id)}</div></div> },
    { key: 'designation', header: 'Designation' },
    { key: 'branch', header: 'Branch', accessor: (r) => refs.branchName(r.branchId) },
    { key: 'region', header: 'Region', accessor: (r) => refs.regionName(r.regionId) },
    { key: 'supervisor', header: 'Supervisor', accessor: (r) => refs.userName(r.supervisorId) },
    { key: 'zone', header: 'Zone' },
    { key: 'monthlyTarget', header: 'Monthly target', align: 'right', accessor: (r) => r.monthlyTarget, render: (r) => formatBDT(r.monthlyTarget) },
    { key: 'accounts', header: 'Assigned loans', align: 'right', accessor: (r) => loans.filter((l) => l.rmId === r.id).length },
    { key: 'recoveryPct', header: 'Recovery % (3m)', align: 'right', accessor: (r) => Math.round(metrics.get(r.id)?.recoveryPct ?? 0), render: (r) => `${Math.round(metrics.get(r.id)?.recoveryPct ?? 0)}%` },
    { key: 'score', header: 'Score', align: 'right', accessor: (r) => metrics.get(r.id)?.score ?? 0 },
    { key: 'joinDate', header: 'Joined', accessor: (r) => r.joinDate, render: (r) => formatDate(r.joinDate) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  ];
  const filters: FilterDef<RecoveryManager>[] = [
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (r) => r.status },
    { key: 'designation', label: 'Designation', options: toOptions(DESIGNATIONS), accessor: (r) => r.designation },
    { key: 'region', label: 'Region', options: [...refs.regions.values()].map((g) => ({ value: g.id, label: g.name })), accessor: (r) => r.regionId },
  ];
  return (
    <>
      <CrudView
        collection="rms"
        entityLabel="Recovery Manager"
        columns={columns}
        fields={formFields}
        filters={filters}
        exportName="recovery_managers"
        nameOf={(r) => r.name}
        modalSize="lg"
        rowActions={[{ label: 'Performance profile', icon: <BarChart3 size={14} />, onClick: (r) => setProfile(r.id) }]}
        defaults={() => ({ status: 'Active', designation: 'Recovery Manager', joinDate: todayISO(), monthlyTarget: 5_000_000, lat: 23.7461, lng: 90.3742 })}
        deleteGuard={(r) => {
          const n = loans.filter((l) => l.rmId === r.id).length;
          return n ? `${n} loan account(s) are assigned to this RM. Reassign them first or mark the RM Inactive.` : undefined;
        }}
      />
      <RmProfileDrawer rmId={profile} onClose={() => setProfile(null)} />
    </>
  );
}
