import { KeyRound, LockOpen, ShieldCheck, UserX } from 'lucide-react';
import type { User } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useCollection, useRefs } from '../../hooks/useData';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { updateRecord, writeAudit } from '../../services/repository';
import { getAll, getItem } from '../../services/storage';
import { displayEID, employeeIdNumber, formatDateTime } from '../../utils/format';
import { useBank } from '../../theme/bankTheme';
import { branchOptions, departmentOptions, regionOptions, roleOptions, toOptions, unitOptions } from '../../utils/options';
import { validateUserUnit } from '../../services/unitOps';

const fields: FieldDef[] = [
  { name: 'employeeId', label: 'Account ID (EID)', type: 'text', required: true, placeholder: 'e.g. 1401', hint: 'Enter the ID number only. Shown as EID: <id no>.', validate: (v) => (/^[A-Z0-9-]{3,20}$/.test(employeeIdNumber(String(v))) ? undefined : 'Use 3–20 letters, digits or hyphens') },
  { name: 'name', label: 'Full name', type: 'text', required: true },
  { name: 'username', label: 'Username', type: 'text', required: true, disabled: (_v, isEdit) => isEdit, validate: (v) => (/^[a-z0-9._-]{3,24}$/.test(String(v)) ? undefined : 'Use 3–24 lowercase letters, digits, . _ -') },
  { name: 'designation', label: 'Designation', type: 'text', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'phone', label: 'Phone', type: 'tel', required: true },
  { name: 'roleId', label: 'Role', type: 'select', required: true, options: () => roleOptions() },
  {
    name: 'departmentId',
    label: 'Department',
    type: 'select',
    required: true,
    options: () => departmentOptions(),
    effects: ({ setValue }) => setValue('unitId', ''),
  },
  {
    name: 'unitId',
    label: 'Unit',
    type: 'select',
    required: true,
    options: (values) => unitOptions(values.departmentId ? String(values.departmentId) : undefined),
    hint: 'Unit must belong to the selected department.',
  },
  { name: 'branchId', label: 'Branch', type: 'select', required: true, options: () => branchOptions() },
  { name: 'regionId', label: 'Region', type: 'select', options: () => regionOptions(), hint: 'Leave blank to auto-derive from the selected branch.' },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive', 'Locked']), format: 'status' },
  { name: 'loginPassword', label: 'Login password', type: 'password', required: true, hidden: (_v, isEdit) => isEdit, hint: 'Prototype only – plain text credential. Default: pass123' },
];

export function UsersTab() {
  const bank = useBank();
  const formFields = fields;
  const refs = useRefs();
  const roles = useCollection('roles');
  const regions = useCollection('regions');
  const departments = useCollection('departments');
  const units = useCollection('org_units');
  const { user: me, switchUser } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();

  const regionName = (u: User) => {
    const rid = u.regionId || refs.branches.get(u.branchId)?.regionId;
    return (rid ? regions.find((r) => r.id === rid)?.name : undefined) ?? '—';
  };
  const deptName = (u: User) => (u.departmentId ? departments.find((d) => d.id === u.departmentId)?.name : undefined) ?? '—';
  const unitName = (u: User) => (u.unitId ? units.find((x) => x.id === u.unitId)?.name : undefined) ?? 'Unassigned';

  const columns: Column<User>[] = [
    { key: 'employeeId', header: 'Account ID', width: '7.5rem', accessor: (u) => displayEID(u.employeeId, bank.id), render: (u) => <span className="truncate font-mono text-xs font-semibold text-navy-800">{displayEID(u.employeeId, bank.id)}</span> },
    { key: 'name', header: 'User', width: '11rem', render: (u) => <div className="min-w-0"><div className="truncate font-medium text-slate-800">{u.name}</div><div className="truncate text-[11px] text-slate-500">@{u.username} · {u.email}</div></div>, accessor: (u) => `${u.employeeId ?? ''} ${u.name} ${u.username} ${u.email} ${u.phone}` },
    { key: 'phone', header: 'Phone', width: '7rem', accessor: (u) => u.phone, render: (u) => <span className="truncate tabular-nums">{u.phone}</span> },
    { key: 'role', header: 'Role', width: '8rem', accessor: (u) => roles.find((r) => r.id === u.roleId)?.name ?? '', render: (u) => <span className="line-clamp-2 text-[11px]">{roles.find((r) => r.id === u.roleId)?.name ?? ''}</span> },
    { key: 'branch', header: 'Branch', width: '7.5rem', accessor: (u) => refs.branchName(u.branchId), render: (u) => <span className="line-clamp-2 text-[11px]">{refs.branchName(u.branchId)}</span> },
    { key: 'region', header: 'Region', width: '7.5rem', accessor: (u) => regionName(u), render: (u) => <span className="truncate text-[11px]">{regionName(u)}</span> },
    { key: 'department', header: 'Department', width: '8rem', accessor: (u) => deptName(u), render: (u) => <span className="line-clamp-2 text-[11px]">{deptName(u)}</span> },
    { key: 'unit', header: 'Unit', width: '8rem', accessor: (u) => unitName(u), render: (u) => <span className="line-clamp-2 text-[11px]">{unitName(u)}</span> },
    { key: 'lastLoginAt', header: 'Last login', width: '9rem', align: 'right', accessor: (u) => u.lastLoginAt, render: (u) => formatDateTime(u.lastLoginAt) },
    { key: 'status', header: 'Status', width: '6.75rem', render: (u) => <StatusBadge status={u.status} /> },
  ];
  const filters: FilterDef<User>[] = [
    { key: 'role', label: 'Role', options: roles.map((r) => ({ value: r.id, label: r.name })), accessor: (u) => u.roleId },
    { key: 'region', label: 'Region', options: regions.map((r) => ({ value: r.id, label: r.name })), accessor: (u) => u.regionId || refs.branches.get(u.branchId)?.regionId || '' },
    { key: 'department', label: 'Department', options: departments.map((d) => ({ value: d.id, label: d.name })), accessor: (u) => u.departmentId ?? '' },
    { key: 'unit', label: 'Unit', options: units.map((x) => ({ value: x.id, label: x.name })), accessor: (u) => u.unitId ?? '' },
    { key: 'branch', label: 'Branch', options: [...refs.branches.values()].map((b) => ({ value: b.id, label: b.name })), accessor: (u) => u.branchId },
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive', 'Locked']), accessor: (u) => u.status },
  ];

  const adminRole = roles.find((r) => r.name === 'Super Administrator');
  const isLastAdmin = (u: User) => !!adminRole && u.roleId === adminRole.id && getAll('users').filter((x) => x.roleId === adminRole.id && x.status === 'Active' && x.id !== u.id).length === 0;

  const setStatus = async (u: User, status: User['status'], label: string) => {
    if (u.id === me?.id && status !== 'Active') return toast.warning('Not allowed', 'You cannot deactivate or lock your own account.');
    if (status !== 'Active' && isLastAdmin(u)) return toast.warning('Not allowed', 'At least one active administrator is required.');
    if ((await confirm({ title: `${label}?`, message: `${u.name} (@${u.username}) will be set to ${status}.`, danger: status !== 'Active' })) === null) return;
    updateRecord('users', u.id, status === 'Active' ? { status, failedAttempts: 0 } : { status }, { action: label.toUpperCase().replace(/\s/g, '_'), description: `${label}: ${u.name}` });
    toast.success(label, u.name);
  };

  return (
    <CrudView
      collection="users"
      entityLabel="User"
      columns={columns}
      fields={formFields}
      filters={filters}
      exportName="users"
      nameOf={(u) => u.name}
      createLabel="Add user"
      modalSize="lg"
      defaults={() => ({ status: 'Active', loginPassword: 'pass123', departmentId: departments[0]?.id, unitId: units.find((x) => x.departmentId === departments[0]?.id && x.status === 'Active')?.id })}
      deleteGuard={(u) => (u.id === me?.id ? 'You cannot delete your own account.' : isLastAdmin(u) ? 'At least one active administrator is required.' : undefined)}
      prepare={(v, existing) => {
        const username = String(v.username ?? existing?.username);
        const employeeId = employeeIdNumber(String(v.employeeId ?? existing?.employeeId ?? '')).toUpperCase();
        if (!employeeId) throw new Error('Account ID (EID) is required.');
        if (getAll('users').some((u) => u.id !== existing?.id && u.username === username)) throw new Error(`Username "${username}" is already taken.`);
        if (getAll('users').some((u) => u.id !== existing?.id && employeeIdNumber(u.employeeId).toUpperCase() === employeeId)) {
          throw new Error(`Account ID "${displayEID(employeeId, bank.id)}" is already assigned.`);
        }
        if (existing && existing.id === me?.id && v.status !== 'Active') throw new Error('You cannot deactivate or lock your own account.');
        if (existing && isLastAdmin(existing) && (v.roleId !== existing.roleId || v.status !== 'Active')) throw new Error('At least one active administrator is required.');
        const branch = v.branchId ? getItem('branches', String(v.branchId)) : undefined;
        const regionId = String(v.regionId || branch?.regionId || '');
        const unit = validateUserUnit(v.departmentId ? String(v.departmentId) : undefined, v.unitId ? String(v.unitId) : undefined);
        const base = { ...(v as Partial<User>), employeeId, username, regionId, departmentId: unit.departmentId, unitId: unit.id };
        return existing ? base : { ...base, failedAttempts: 0 };
      }}
      rowActions={[
        {
          label: 'Switch to this user',
          icon: <ShieldCheck size={15} className="text-navy-700" />,
          hidden: (u) => u.status !== 'Active' || u.id === me?.id,
          onClick: (u) => {
            const res = switchUser(u.id);
            if (res.ok) toast.success('Session switched', `Now acting as ${u.name} (${roles.find((r) => r.id === u.roleId)?.name ?? ''})`);
            else toast.error('Switch failed', res.error);
          },
        },
        {
          label: 'Reset password to pass123',
          icon: <KeyRound size={15} />,
          onClick: async (u) => {
            if ((await confirm({ title: 'Reset password?', message: `${u.name}'s password becomes "pass123".` })) === null) return;
            updateRecord('users', u.id, { loginPassword: 'pass123', failedAttempts: 0 }, { silent: true });
            writeAudit({ module: 'System Administration', action: 'PASSWORD_RESET', entityType: 'User', entityId: u.id, description: `Password reset for ${u.name}` });
            toast.success('Password reset', u.name);
          },
        },
        { label: 'Unlock / activate', icon: <LockOpen size={15} />, hidden: (u) => u.status === 'Active', onClick: (u) => setStatus(u, 'Active', 'Activate user') },
        { label: 'Deactivate user', icon: <UserX size={15} />, danger: true, divider: true, hidden: (u) => u.status === 'Inactive', onClick: (u) => setStatus(u, 'Inactive', 'Deactivate user') },
      ]}
    />
  );
}
