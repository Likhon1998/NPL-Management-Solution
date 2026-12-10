import { useMemo, useState } from 'react';
import { Ban, CheckCircle2, UserMinus, UserPlus, Users } from 'lucide-react';
import type { OrgUnit, User } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { Banner } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { updateRecord } from '../../services/repository';
import { getAll } from '../../services/storage';
import { assignUsersToUnit, unassignUserFromUnit, unassignedUsers } from '../../services/unitOps';
import { branchOptions, departmentOptions, regionOptions, toOptions, userOptions } from '../../utils/options';
import { displayEID } from '../../utils/format';
import { useBank } from '../../theme/bankTheme';

const fields: FieldDef[] = [
  { name: 'code', label: 'Unit code', type: 'text', required: true, placeholder: 'e.g. UNT-SME-01', validate: (v) => (/^[A-Z0-9-]{2,20}$/.test(String(v).trim().toUpperCase()) ? undefined : 'Use 2–20 uppercase letters, digits or hyphens') },
  { name: 'name', label: 'Unit name', type: 'text', required: true },
  { name: 'departmentId', label: 'Department', type: 'select', required: true, options: () => departmentOptions() },
  { name: 'regionId', label: 'Region (optional)', type: 'select', options: () => regionOptions() },
  { name: 'branchId', label: 'Branch (optional)', type: 'select', options: () => branchOptions() },
  { name: 'headUserId', label: 'Unit head', type: 'select', options: () => userOptions() },
  { name: 'description', label: 'Mandate / responsibilities', type: 'textarea', required: true, span: 2 },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
];

export function UnitsTab() {
  const bank = useBank();
  const users = useCollection('users');
  const departments = useCollection('departments');
  const units = useCollection('org_units');
  const roles = useCollection('roles');
  const refs = useRefs();
  const confirm = useConfirm();
  const toast = useToast();

  const [unitId, setUnitId] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [assignUserId, setAssignUserId] = useState('');

  const selected = units.find((u) => u.id === unitId);
  const members = useMemo(() => users.filter((u) => u.unitId === unitId), [users, unitId]);
  const unassigned = useMemo(() => unassignedUsers(), [users]);
  const candidates = useMemo(
    () => users.filter((u) => u.unitId !== unitId && u.status !== 'Inactive'),
    [users, unitId],
  );

  const deptName = (id?: string) => departments.find((d) => d.id === id)?.name ?? '—';
  const roleName = (u: User) => roles.find((r) => r.id === u.roleId)?.name ?? '—';

  const toggleStatus = async (unit: OrgUnit, nextStatus: 'Active' | 'Inactive') => {
    const verb = nextStatus === 'Inactive' ? 'Deactivate' : 'Activate';
    const ok = await confirm({
      title: `${verb} unit?`,
      message: `${unit.name} (${unit.code}) will be set to ${nextStatus}.`,
      confirmLabel: verb,
      danger: nextStatus === 'Inactive',
    });
    if (ok === null) return;
    updateRecord('org_units', unit.id, { status: nextStatus }, { action: `${verb.toUpperCase()}_UNIT`, description: `${verb}d organizational unit ${unit.name}` });
    toast.success(`Unit ${nextStatus === 'Inactive' ? 'deactivated' : 'activated'}`, unit.name);
  };

  const assignSelected = () => {
    if (!unitId) return toast.warning('Select a unit', 'Choose the unit that will receive the users.');
    const ids = picked.length ? picked : assignUserId ? [assignUserId] : [];
    try {
      const res = assignUsersToUnit(ids, unitId, 'Assigned from Unit Management');
      toast.success('Users assigned', `${res.assigned} user(s) placed in ${selected?.name ?? 'the unit'}${res.skipped.length ? ` · ${res.skipped.length} skipped` : ''}`);
      setPicked([]);
      setAssignUserId('');
    } catch (err) {
      toast.error('Assignment failed', err instanceof Error ? err.message : String(err));
    }
  };

  const removeMember = async (u: User) => {
    const ok = await confirm({
      title: 'Remove from unit?',
      message: `${u.name} will be unassigned from ${selected?.name ?? 'this unit'} and shown as unassigned.`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (ok === null) return;
    try {
      unassignUserFromUnit(u.id, 'Removed from Unit Management');
      toast.success('User unassigned', u.name);
    } catch (err) {
      toast.error('Could not unassign', err instanceof Error ? err.message : String(err));
    }
  };

  const columns: Column<OrgUnit>[] = [
    { key: 'code', header: 'Code', render: (u) => <span className="font-mono text-xs font-semibold text-navy-800">{u.code}</span> },
    { key: 'name', header: 'Unit', accessor: (u) => `${u.name} ${u.code}`, render: (u) => <div><div className="font-medium text-slate-800">{u.name}</div><div className="text-[11px] text-slate-500">{u.description}</div></div> },
    { key: 'department', header: 'Department', accessor: (u) => deptName(u.departmentId), render: (u) => <span className="text-xs">{deptName(u.departmentId)}</span> },
    {
      key: 'scope',
      header: 'Location',
      accessor: (u) => (u.branchId ? refs.branchName(u.branchId) : u.regionId ? refs.regionName(u.regionId) : 'Head Office'),
      render: (u) => (u.branchId ? refs.branchName(u.branchId) : u.regionId ? refs.regionName(u.regionId) : 'Head Office'),
    },
    { key: 'head', header: 'Unit head', accessor: (u) => refs.userName(u.headUserId), render: (u) => refs.userName(u.headUserId) },
    { key: 'users', header: 'Users', align: 'right', accessor: (u) => users.filter((x) => x.unitId === u.id).length },
    { key: 'status', header: 'Status', render: (u) => <StatusBadge status={u.status} /> },
  ];

  const filters: FilterDef<OrgUnit>[] = [
    { key: 'department', label: 'Department', options: departments.map((d) => ({ value: d.id, label: d.name })), accessor: (u) => u.departmentId },
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (u) => u.status },
  ];

  return (
    <div className="space-y-4">
      <Banner tone="info" title="Unit Management for Users">
        Organize staff into <b>units under departments</b> and assign users to those units. Assignment also aligns the user&apos;s department with the unit.
        {unassigned.length > 0 && (
          <>
            {' '}
            <b>{unassigned.length}</b> user(s) currently have no unit.
          </>
        )}
      </Banner>

      <section className="card overflow-hidden border border-navy-100">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Users size={16} className="text-navy-800" />
            <h3 className="text-sm font-bold text-navy-900">Assign users to a unit</h3>
          </div>
          <div className="text-[11px] text-slate-500">{units.filter((u) => u.status === 'Active').length} active units · {users.length} users</div>
        </div>
        <div className="grid gap-3 p-4 lg:grid-cols-2">
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-slate-600">Target unit</span>
            <SearchableSelect
              aria-label="Target unit for user assignment"
              value={unitId}
              onChange={(id) => {
                setUnitId(id);
                setPicked([]);
                setAssignUserId('');
              }}
              options={units.map((u) => ({
                value: u.id,
                label: `${u.name} · ${u.code} · ${deptName(u.departmentId)} · ${users.filter((x) => x.unitId === u.id).length} user(s)${u.status !== 'Active' ? ' · Inactive' : ''}`,
              }))}
              placeholder="Search unit…"
              allowEmpty
            />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-slate-600">Add one user</span>
            <SearchableSelect
              aria-label="User to assign to unit"
              value={assignUserId}
              onChange={setAssignUserId}
              options={candidates.map((u) => ({
                value: u.id,
                label: `${u.name} · ${displayEID(u.employeeId, bank.id)} · ${u.unitId ? units.find((x) => x.id === u.unitId)?.name ?? 'Other unit' : 'Unassigned'}`,
              }))}
              placeholder="Search user…"
              allowEmpty
            />
          </label>
        </div>

        {selected && (
          <div className="border-t border-slate-100 px-4 py-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-navy-950">{selected.name}</div>
                <div className="text-[11px] text-slate-500">
                  {deptName(selected.departmentId)} · Head {refs.userName(selected.headUserId)} · {members.length} member(s)
                </div>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={assignSelected} disabled={selected.status !== 'Active'}>
                <UserPlus size={14} /> Assign selected
              </button>
            </div>

            <div className="mb-3 max-h-36 overflow-auto rounded-lg border border-slate-200">
              {candidates.length === 0 ? (
                <p className="px-3 py-3 text-xs text-slate-500">No other users available to assign.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {candidates.slice(0, 40).map((u) => (
                    <li key={u.id} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 rounded border-slate-300"
                        checked={picked.includes(u.id)}
                        onChange={(e) => setPicked((prev) => (e.target.checked ? [...prev, u.id] : prev.filter((id) => id !== u.id)))}
                        aria-label={`Select ${u.name}`}
                      />
                      <span className="font-medium text-slate-800">{u.name}</span>
                      <span className="text-slate-500">{roleName(u)}</span>
                      <span className="ml-auto text-slate-500">{u.unitId ? units.find((x) => x.id === u.unitId)?.name ?? '—' : 'Unassigned'}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200">
              <div className="bg-slate-50 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Current members</div>
              {members.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-slate-500">No users assigned to this unit yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {members.map((u) => (
                    <li key={u.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                      <span className="font-medium text-navy-900">{u.name}</span>
                      <span className="font-mono text-[11px] text-slate-500">{displayEID(u.employeeId, bank.id)}</span>
                      <span className="text-slate-500">{roleName(u)}</span>
                      <StatusBadge status={u.status} />
                      <button type="button" className="btn btn-secondary btn-sm ml-auto" onClick={() => void removeMember(u)}>
                        <UserMinus size={13} /> Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </section>

      <CrudView
        collection="org_units"
        entityLabel="Unit"
        columns={columns}
        fields={fields}
        filters={filters}
        exportName="org_units"
        nameOf={(u) => u.name}
        createLabel="Add unit"
        modalSize="lg"
        defaultSort={{ key: 'code', dir: 'asc' }}
        defaults={() => ({ status: 'Active', departmentId: departments[0]?.id })}
        searchPlaceholder="Search units…"
        deleteGuard={(u) => {
          const assigned = getAll('users').filter((x) => x.unitId === u.id).length;
          return assigned ? `${assigned} user(s) are assigned to "${u.name}". Reassign them before deleting.` : undefined;
        }}
        prepare={(v, existing) => {
          const code = String(v.code ?? '').trim().toUpperCase();
          const name = String(v.name ?? '').trim();
          if (getAll('org_units').some((u) => u.id !== existing?.id && (u.code.toUpperCase() === code || u.name.toLowerCase() === name.toLowerCase()))) {
            throw new Error('A unit with this code or name already exists.');
          }
          const departmentId = String(v.departmentId ?? '');
          if (!getAll('departments').some((d) => d.id === departmentId)) throw new Error('Select a valid department for this unit.');
          return {
            ...(v as Partial<OrgUnit>),
            code,
            name,
            departmentId,
            regionId: v.regionId ? String(v.regionId) : undefined,
            branchId: v.branchId ? String(v.branchId) : undefined,
            headUserId: v.headUserId ? String(v.headUserId) : undefined,
          };
        }}
        onUpdated={(row, before) => {
          if (row.departmentId === before.departmentId) return;
          getAll('users')
            .filter((u) => u.unitId === row.id && u.departmentId !== row.departmentId)
            .forEach((u) => updateRecord('users', u.id, { departmentId: row.departmentId }, { action: 'UNIT_DEPARTMENT_SYNC', description: `${u.name} department aligned to unit ${row.name}` }));
        }}
        rowActions={[
          { label: 'Manage members', icon: <Users size={15} />, onClick: (u) => setUnitId(u.id) },
          { label: 'Deactivate', icon: <Ban size={15} />, danger: true, hidden: (u) => u.status !== 'Active', onClick: (u) => void toggleStatus(u, 'Inactive') },
          { label: 'Activate', icon: <CheckCircle2 size={15} className="text-emerald-600" />, hidden: (u) => u.status === 'Active', onClick: (u) => void toggleStatus(u, 'Active') },
        ]}
        renderDetail={(u) => (
          <div className="space-y-2 text-xs">
            <div>
              <b>Department:</b> {deptName(u.departmentId)}
            </div>
            <div>
              <b>Members:</b> {users.filter((x) => x.unitId === u.id).map((x) => x.name).join(', ') || 'None'}
            </div>
          </div>
        )}
      />
    </div>
  );
}
