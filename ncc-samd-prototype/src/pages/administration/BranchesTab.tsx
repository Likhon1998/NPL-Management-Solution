import { useMemo, useState } from 'react';
import { Building2, ChevronDown, ChevronRight, Landmark, MapPinned } from 'lucide-react';
import type { Branch } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Section } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { getAll, getItem } from '../../services/storage';
import { getActiveRecoveryConfig } from '../../services/recoveryConfigOps';
import { formatBDTCompact } from '../../utils/format';
import { regionOptions, toOptions } from '../../utils/options';
import { useBank } from '../../theme/bankTheme';

const DIVISIONS = ['Dhaka', 'Chattogram', 'Khulna', 'Rajshahi', 'Sylhet', 'Barishal', 'Rangpur', 'Mymensingh'];

const fields: FieldDef[] = [
  { name: 'code', label: 'Branch code', type: 'text', required: true, validate: (v) => (/^[A-Z0-9-]{2,10}$/.test(String(v)) ? undefined : 'Use 2–10 upper-case letters / digits') },
  { name: 'name', label: 'Branch name', type: 'text', required: true },
  { name: 'regionId', label: 'Region', type: 'select', required: true, options: regionOptions },
  { name: 'district', label: 'District', type: 'text', required: true },
  { name: 'division', label: 'Division', type: 'select', required: true, options: toOptions(DIVISIONS) },
  { name: 'manager', label: 'Branch manager', type: 'text', required: true },
  { name: 'phone', label: 'Phone', type: 'tel', required: true },
  { name: 'lat', label: 'Latitude', type: 'number', required: true, min: 20.5, max: 26.7, hint: 'Bangladesh: 20.5 – 26.7' },
  { name: 'lng', label: 'Longitude', type: 'number', required: true, min: 88, max: 92.8, hint: 'Bangladesh: 88.0 – 92.8' },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
];

export function BranchHierarchyCard() {
  const bank = useBank();
  const regions = useCollection('regions');
  const branches = useCollection('branches');
  const departments = useCollection('departments');
  const users = useCollection('users');
  const rms = useCollection('rms');
  const loans = useCollection('loans');
  const [expanded, setExpanded] = useState(true);
  const cfg = getActiveRecoveryConfig();

  const hoDepts = useMemo(() => departments.filter((d) => d.tier === 'Head Office'), [departments]);
  const branchTargetMap = useMemo(
    () => new Map((cfg?.branchTargets ?? []).map((t) => [t.branchId, t])),
    [cfg],
  );

  return (
    <Section
      className="mb-4"
      title="Organizational Hierarchy: Head Office → Region → Branch"
      subtitle="Live structural tree across Head Office divisions, Regional Offices, Branches, Departments and RMs"
      action={
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setExpanded((e) => !e)}>
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {expanded ? 'Collapse tree' : 'Expand tree'}
        </button>
      }
    >
      {expanded && (
        <div className="space-y-3">
          {/* Tier 1: Head Office */}
          <div className="rounded-lg border border-navy-200 bg-navy-50/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Landmark size={16} className="text-navy-700" />
                <span className="text-xs font-bold uppercase tracking-wide text-navy-900">
                  {bank.legal} · Head Office (Recovery &amp; Governance)
                </span>
                <StatusBadge status="Head Office" />
              </div>
              <div className="text-[11px] text-slate-600">
                {hoDepts.length} Head Office Dept(s) · {regions.length} Region(s) · {branches.length} Branch(es)
              </div>
            </div>
            {hoDepts.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {hoDepts.map((d) => (
                  <span key={d.id} className="rounded-md border border-navy-200 bg-white px-2 py-0.5 text-[11px] text-navy-800">
                    {d.name} <span className="text-slate-400">({d.headName})</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Tier 2: Regions → Tier 3: Branches */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {regions.map((reg) => {
              const regBranches = branches.filter((b) => b.regionId === reg.id);
              const regLoans = loans.filter((l) => regBranches.some((b) => b.id === l.branchId));
              const regRms = rms.filter((m) => m.regionId === reg.id);
              return (
                <div key={reg.id} className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="mb-2 flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-bold text-navy-900">
                        <MapPinned size={14} className="text-sky-700" /> {reg.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Head: {reg.head} · {regRms.length} RMs · {regLoans.length} loans
                      </div>
                    </div>
                    <StatusBadge status="Region" />
                  </div>
                  <div className="space-y-1.5 pl-2 border-l-2 border-sky-200">
                    {regBranches.map((b) => {
                      const bLoans = loans.filter((l) => l.branchId === b.id);
                      const bUsers = users.filter((u) => u.branchId === b.id);
                      const bTarget = branchTargetMap.get(b.id);
                      return (
                        <div key={b.id} className="rounded border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-xs">
                          <div className="flex items-center justify-between gap-1">
                            <span className="flex items-center gap-1 font-semibold text-slate-800">
                              <Building2 size={12} className="text-slate-500" /> {b.name}
                            </span>
                            <span className="font-mono text-[10px] text-slate-500">#{b.code}</span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500">
                            <span>Mgr: {b.manager}</span>
                            <span>{bLoans.length} loans · {bUsers.length} users</span>
                          </div>
                          {bTarget && (
                            <div className="mt-0.5 text-[10px] text-navy-700">
                              Monthly Target: <b>{formatBDTCompact(bTarget.monthlyTarget)}</b>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {!regBranches.length && <p className="text-[11px] text-slate-400">No branches assigned.</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Section>
  );
}

export function BranchesTab() {
  const columns: Column<Branch>[] = [
    { key: 'code', header: 'Code', render: (b) => <span className="font-mono text-xs font-semibold text-navy-800">{b.code}</span> },
    { key: 'name', header: 'Branch' },
    { key: 'region', header: 'Region', accessor: (b) => getItem('regions', b.regionId)?.name ?? b.regionId },
    { key: 'district', header: 'District' },
    { key: 'division', header: 'Division' },
    { key: 'manager', header: 'Manager' },
    { key: 'users', header: 'Users', align: 'right', accessor: (b) => getAll('users').filter((u) => u.branchId === b.id).length },
    { key: 'loans', header: 'Loans', align: 'right', accessor: (b) => getAll('loans').filter((l) => l.branchId === b.id).length },
    { key: 'status', header: 'Status', render: (b) => <StatusBadge status={b.status} /> },
  ];
  return (
    <div>
      <BranchHierarchyCard />
      <CrudView
        collection="branches"
        entityLabel="Branch"
        columns={columns}
        fields={fields}
        filters={[{ key: 'region', label: 'Region', options: regionOptions(), accessor: (b) => b.regionId }, { key: 'division', label: 'Division', options: toOptions(DIVISIONS), accessor: (b) => b.division }, { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (b) => b.status }]}
        exportName="branches"
        nameOf={(b) => `${b.name} (${b.code})`}
        createLabel="Add branch"
        modalSize="lg"
        defaults={() => ({ status: 'Active', division: 'Dhaka', lat: 23.78, lng: 90.4 })}
        deleteGuard={(b) => {
          const refs = [
            ['users', getAll('users').filter((x) => x.branchId === b.id).length],
            ['customers', getAll('customers').filter((x) => x.branchId === b.id).length],
            ['loans', getAll('loans').filter((x) => x.branchId === b.id).length],
            ['recovery managers', getAll('rms').filter((x) => x.branchId === b.id).length],
          ].filter(([, n]) => (n as number) > 0);
          return refs.length ? `Branch is referenced by ${refs.map(([k, n]) => `${n} ${k}`).join(', ')}. Mark it Inactive instead.` : undefined;
        }}
        prepare={(v, existing) => {
          if (getAll('branches').some((b) => b.id !== existing?.id && b.code === v.code)) throw new Error(`Branch code ${String(v.code)} already exists.`);
          return v as Partial<Branch>;
        }}
      />
    </div>
  );
}
