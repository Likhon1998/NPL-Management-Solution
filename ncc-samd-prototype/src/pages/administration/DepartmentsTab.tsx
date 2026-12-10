import { Ban, CheckCircle2 } from 'lucide-react';
import type { Department } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useCollection, useRefs } from '../../hooks/useData';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { updateRecord } from '../../services/repository';
import { getAll } from '../../services/storage';
import { branchOptions, regionOptions, toOptions } from '../../utils/options';

const TIERS: Department['tier'][] = ['Head Office', 'Region', 'Branch'];

const fields: FieldDef[] = [
  { name: 'code', label: 'Department code', type: 'text', required: true, placeholder: 'e.g. DEPT-09', validate: (v) => (/^[A-Z0-9-]{2,16}$/.test(String(v).trim()) ? undefined : 'Use 2–16 uppercase letters, digits or hyphens') },
  { name: 'name', label: 'Department name', type: 'text', required: true },
  { name: 'tier', label: 'Hierarchy tier', type: 'select', required: true, options: toOptions(TIERS), format: 'status' },
  { name: 'headName', label: 'Department head', type: 'text', required: true },
  { name: 'regionId', label: 'Linked region (for Region / Branch tier)', type: 'select', options: regionOptions, hidden: (v) => v.tier === 'Head Office', placeholder: 'Select region…' },
  { name: 'branchId', label: 'Linked branch (for Branch tier)', type: 'select', options: branchOptions, hidden: (v) => v.tier !== 'Branch', placeholder: 'Select branch…' },
  { name: 'email', label: 'Department email', type: 'email', required: true },
  { name: 'phone', label: 'Phone / PABX', type: 'tel', required: true },
  { name: 'description', label: 'Mandate / responsibilities', type: 'textarea', required: true, span: 2 },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
];

export function DepartmentsTab() {
  const users = useCollection('users');
  const units = useCollection('org_units');
  const refs = useRefs();
  const confirm = useConfirm();
  const toast = useToast();

  const toggleStatus = async (d: Department, nextStatus: 'Active' | 'Inactive') => {
    const verb = nextStatus === 'Inactive' ? 'Deactivate' : 'Activate';
    const ok = await confirm({
      title: `${verb} department?`,
      message: `${d.name} (${d.code}) will be set to ${nextStatus}.`,
      confirmLabel: verb,
      danger: nextStatus === 'Inactive',
    });
    if (ok === null) return;
    updateRecord('departments', d.id, { status: nextStatus }, { action: `${verb.toUpperCase()}_DEPARTMENT`, description: `${verb}d department ${d.name}` });
    toast.success(`Department ${nextStatus === 'Inactive' ? 'deactivated' : 'activated'}`, d.name);
  };

  const columns: Column<Department>[] = [
    { key: 'code', header: 'Code', render: (d) => <span className="font-mono text-xs font-semibold text-navy-800">{d.code}</span> },
    { key: 'name', header: 'Department', accessor: (d) => `${d.name} ${d.headName}`, render: (d) => <div><div className="font-medium text-slate-800">{d.name}</div><div className="text-[11px] text-slate-500">Head: {d.headName}</div></div> },
    { key: 'tier', header: 'Hierarchy Tier', render: (d) => <StatusBadge status={d.tier} /> },
    {
      key: 'scope',
      header: 'Location / Unit',
      accessor: (d) => (d.branchId ? refs.branchName(d.branchId) : d.regionId ? refs.regions.get(d.regionId)?.name ?? '' : 'Head Office'),
      render: (d) => (d.branchId ? refs.branchName(d.branchId) : d.regionId ? refs.regions.get(d.regionId)?.name ?? '—' : 'Head Office (Motijheel)'),
    },
    { key: 'contact', header: 'Contact', render: (d) => <div className="text-xs"><div>{d.email}</div><div className="text-[11px] text-slate-500">{d.phone}</div></div> },
    { key: 'units', header: 'Units', align: 'right', accessor: (d) => units.filter((u) => u.departmentId === d.id).length },
    { key: 'users', header: 'Users', align: 'right', accessor: (d) => users.filter((u) => u.departmentId === d.id).length },
    { key: 'status', header: 'Status', render: (d) => <StatusBadge status={d.status} /> },
  ];

  const filters: FilterDef<Department>[] = [
    { key: 'tier', label: 'Tier', options: toOptions(TIERS), accessor: (d) => d.tier },
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (d) => d.status },
  ];

  return (
    <CrudView
      collection="departments"
      entityLabel="Department"
      columns={columns}
      fields={fields}
      filters={filters}
      exportName="departments"
      nameOf={(d) => d.name}
      createLabel="Add department"
      modalSize="lg"
      defaultSort={{ key: 'code', dir: 'asc' }}
      defaults={() => ({ tier: 'Head Office', status: 'Active' })}
      deleteGuard={(d) => {
        const assigned = getAll('users').filter((u) => u.departmentId === d.id).length;
        const unitCount = getAll('org_units').filter((u) => u.departmentId === d.id).length;
        if (unitCount) return `${unitCount} unit(s) belong to "${d.name}". Move or delete those units first.`;
        return assigned ? `${assigned} user(s) are assigned to "${d.name}". Reassign or deactivate instead.` : undefined;
      }}
      prepare={(v, existing) => {
        const code = String(v.code ?? '').trim().toUpperCase();
        const name = String(v.name ?? '').trim();
        if (getAll('departments').some((d) => d.id !== existing?.id && (d.code.toUpperCase() === code || d.name.toLowerCase() === name.toLowerCase()))) {
          throw new Error('A department with this code or name already exists.');
        }
        return {
          ...(v as Partial<Department>),
          code,
          name,
          regionId: v.tier === 'Head Office' ? undefined : v.regionId ? String(v.regionId) : undefined,
          branchId: v.tier === 'Branch' && v.branchId ? String(v.branchId) : undefined,
        };
      }}
      rowActions={[
        { label: 'Deactivate', icon: <Ban size={15} />, danger: true, hidden: (d) => d.status !== 'Active', onClick: (d) => void toggleStatus(d, 'Inactive') },
        { label: 'Activate', icon: <CheckCircle2 size={15} className="text-emerald-600" />, hidden: (d) => d.status === 'Active', onClick: (d) => void toggleStatus(d, 'Active') },
      ]}
    />
  );
}
