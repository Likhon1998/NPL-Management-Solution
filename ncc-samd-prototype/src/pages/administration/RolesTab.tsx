import { useState } from 'react';
import { Eye, Pencil, Plus, Shield, Trash2 } from 'lucide-react';
import type { RolePersona, Role } from '../../types';
import { DataTable, type Column } from '../../components/tables/DataTable';
import { Modal } from '../../components/modals/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { Banner } from '../../components/rm/ui';
import { useAuth } from '../../hooks/useAuth';
import { useCollection } from '../../hooks/useData';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { MODULES, PERMISSION_ACTIONS } from '../../data/modules';
import { PREDEFINED_PERSONAS, resolveRolePersona } from '../../services/auth';
import { createRecord, removeRecord, updateRecord } from '../../services/repository';
import { getAll } from '../../services/storage';
import { cn } from '../../utils/cn';

type Perms = Record<string, string[]>;

function permCount(r: Role) {
  return Object.values(r.permissions).reduce((s, a) => s + a.length, 0);
}

function PermissionMatrix({ value, onChange, readOnly }: { value: Perms; onChange: (p: Perms) => void; readOnly?: boolean }) {
  const has = (m: string, a: string) => value[m]?.includes(a) ?? false;
  const toggle = (m: string, a: string) => {
    if (readOnly) return;
    const cur = value[m] ?? [];
    const next = cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a];
    onChange({ ...value, [m]: next });
  };
  const toggleRow = (m: string) => {
    if (readOnly) return;
    const all = PERMISSION_ACTIONS.every((a) => has(m, a));
    onChange({ ...value, [m]: all ? [] : [...PERMISSION_ACTIONS] });
  };
  const toggleCol = (a: string) => {
    if (readOnly) return;
    const all = MODULES.every((m) => has(m.key, a));
    const next: Perms = {};
    MODULES.forEach((m) => {
      const cur = value[m.key] ?? [];
      next[m.key] = all ? cur.filter((x) => x !== a) : cur.includes(a) ? cur : [...cur, a];
    });
    onChange(next);
  };
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-slate-50">
            <th className="px-3 py-2 text-left font-semibold text-slate-600">Module</th>
            {PERMISSION_ACTIONS.map((a) => (
              <th key={a} className="px-2 py-2 text-center font-semibold capitalize text-slate-600">
                <button type="button" className="rounded px-1 hover:bg-slate-200 disabled:cursor-default disabled:hover:bg-transparent" disabled={readOnly} onClick={() => toggleCol(a)} title={`Toggle ${a} for all modules`}>{a}</button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {MODULES.map((m) => (
            <tr key={m.key} className="hover:bg-slate-50/60">
              <td className="px-3 py-1.5">
                <button type="button" className="text-left text-slate-700 hover:text-navy-700 disabled:cursor-default" disabled={readOnly} onClick={() => toggleRow(m.key)} title="Toggle all actions for this module">
                  {m.shortTitle}
                </button>
              </td>
              {PERMISSION_ACTIONS.map((a) => (
                <td key={a} className="px-2 py-1.5 text-center">
                  <input type="checkbox" aria-label={`${m.shortTitle} ${a}`} className={cn('h-3.5 w-3.5 rounded border-slate-300 text-navy-700 focus:ring-navy-500', readOnly && 'pointer-events-none opacity-70')} checked={has(m.key, a)} onChange={() => toggle(m.key, a)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RolesTab() {
  const roles = useCollection('roles');
  const { can, role: myRole, switchRole } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const [editing, setEditing] = useState<{ mode: 'create' | 'edit'; role?: Role } | null>(null);
  const [viewing, setViewing] = useState<Role | null>(null);
  const [form, setForm] = useState({ name: '', persona: 'RM' as RolePersona, description: '', status: 'Active' as Role['status'] });
  const [perms, setPerms] = useState<Perms>({});
  const [error, setError] = useState('');

  const canCreate = can('administration', 'create');
  const canEdit = can('administration', 'edit');
  const canDelete = can('administration', 'delete');

  const open = (mode: 'create' | 'edit', role?: Role) => {
    setForm({
      name: role?.name ?? '',
      persona: role ? resolveRolePersona(role) : 'RM',
      description: role?.description ?? '',
      status: role?.status ?? 'Active',
    });
    setPerms(role ? JSON.parse(JSON.stringify(role.permissions)) : Object.fromEntries(MODULES.map((m) => [m.key, ['view']])));
    setError('');
    setEditing({ mode, role });
  };

  const save = () => {
    const name = form.name.trim();
    if (!name) return setError('Role name is required.');
    if (getAll('roles').some((r) => r.id !== editing?.role?.id && r.name.toLowerCase() === name.toLowerCase())) return setError('A role with this name already exists.');
    const payload = { name, persona: form.persona, description: form.description.trim(), status: form.status, permissions: perms };
    if (editing?.mode === 'edit' && editing.role) {
      updateRecord('roles', editing.role.id, payload);
      toast.success('Role updated', name);
    } else {
      createRecord('roles', payload);
      toast.success('Role created', name);
    }
    setEditing(null);
  };

  const remove = async (r: Role) => {
    const used = getAll('users').filter((u) => u.roleId === r.id).length;
    if (used) return toast.warning('Cannot delete', `${used} user(s) are assigned to this role.`);
    if ((await confirm({ title: 'Delete role?', message: `"${r.name}" will be permanently removed.`, confirmLabel: 'Delete', danger: true })) === null) return;
    removeRecord('roles', r.id);
    toast.success('Role deleted', r.name);
  };

  const roleSwitch = (r: Role) => {
    const res = switchRole(r.id);
    if (!res.ok) toast.error('Cannot test role', res.error);
    else toast.success(`Role: ${r.name}`, `Signed in as ${res.user?.name}`);
  };

  const columns: Column<Role>[] = [
    { key: 'name', header: 'Role', render: (r) => <div><div className="font-medium text-slate-800">{r.name}</div><div className="line-clamp-1 max-w-md text-[11px] text-slate-500">{r.description}</div></div>, accessor: (r) => `${r.name} ${r.description}` },
    { key: 'persona', header: 'Predefined Persona', accessor: (r) => resolveRolePersona(r), render: (r) => <StatusBadge status={resolveRolePersona(r)} /> },
    { key: 'users', header: 'Users', align: 'right', accessor: (r) => getAll('users').filter((u) => u.roleId === r.id).length },
    { key: 'modules', header: 'Modules with access', align: 'right', accessor: (r) => Object.values(r.permissions).filter((a) => a.length > 0).length, render: (r) => `${Object.values(r.permissions).filter((a) => a.length > 0).length} / ${MODULES.length}` },
    { key: 'perms', header: 'Permissions', align: 'right', accessor: (r) => permCount(r) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  ];

  return (
    <div className="space-y-4">
      <Banner tone="info" title="Predefined Roles & Granular RBAC Matrix (View · Create · Edit · Delete · Approve)">
        Every role maps to one of the 6 predefined personas (<b>RM</b>, <b>Supervisor</b>, <b>Head Office</b>, <b>Legal Officer</b>, <b>Auditor</b>, <b>Administrator</b>). Edit permissions below or click <b>Test Role</b> (or use the topbar switcher) to preview the live user experience for any role.
      </Banner>

      <DataTable<Role>
        data={roles}
        columns={columns}
        exportName="roles"
        exportModule="System Administration"
        searchPlaceholder="Search roles…"
        onRowClick={setViewing}
        toolbar={canCreate ? <button className="btn btn-primary btn-sm" onClick={() => open('create')}><Plus size={14} /> Add role</button> : undefined}
        actions={(r) => (
          <div className="flex justify-end gap-0.5">
            {myRole?.id !== r.id && (
              <button className="btn btn-secondary btn-sm mr-1" title="Switch active session to this role" onClick={() => roleSwitch(r)}>
                <Shield size={13} /> Test Role
              </button>
            )}
            <button className="btn-icon" title="View permissions" aria-label={`View ${r.name}`} onClick={() => setViewing(r)}><Eye size={16} /></button>
            {canEdit && <button className="btn-icon" title="Edit role & permissions" aria-label={`Edit ${r.name}`} onClick={() => open('edit', r)}><Pencil size={15} /></button>}
            {canDelete && <button className="btn-icon hover:!bg-red-50 hover:!text-red-600" title="Delete" aria-label={`Delete ${r.name}`} onClick={() => remove(r)}><Trash2 size={15} /></button>}
          </div>
        )}
      />

      <Modal
        open={!!editing}
        size="xl"
        title={editing?.mode === 'edit' ? 'Edit role & permissions' : 'Add role'}
        subtitle="Tick the actions (View, Create, Edit, Delete, Approve, Export) this role may perform in each module."
        onClose={() => setEditing(null)}
        footer={<><button className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button><button className="btn btn-primary" onClick={save}>{editing?.mode === 'edit' ? 'Save changes' : 'Create role'}</button></>}
      >
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="role-name">Role name <span className="text-red-500">*</span></label>
            <input id="role-name" className={cn('input', error && 'input-error')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
          </div>
          <div>
            <label className="label" htmlFor="role-persona">Predefined Persona</label>
            <select id="role-persona" className="input" value={form.persona} onChange={(e) => setForm({ ...form, persona: e.target.value as RolePersona })}>
              {PREDEFINED_PERSONAS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="role-status">Status</label>
            <select id="role-status" className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Role['status'] })}>
              <option>Active</option>
              <option>Inactive</option>
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="label" htmlFor="role-desc">Description</label>
            <textarea id="role-desc" className="input min-h-[60px]" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
        </div>
        <PermissionMatrix value={perms} onChange={setPerms} />
      </Modal>

      <Modal
        open={!!viewing}
        size="xl"
        title={viewing ? `${viewing.name} (${resolveRolePersona(viewing)})` : ''}
        subtitle={viewing?.description}
        onClose={() => setViewing(null)}
        footer={
          viewing && (
            <div className="flex gap-2">
              {myRole?.id !== viewing.id && (
                <button className="btn btn-secondary" onClick={() => { roleSwitch(viewing); setViewing(null); }}>
                  <Shield size={14} /> Test this role
                </button>
              )}
              {canEdit && (
                <button className="btn btn-primary" onClick={() => { const r = viewing; setViewing(null); if (r) open('edit', r); }}>
                  <Pencil size={14} /> Edit
                </button>
              )}
            </div>
          )
        }
      >
        {viewing && (
          <div className="space-y-4">
            <PermissionMatrix value={viewing.permissions} onChange={() => undefined} readOnly />
            <div>
              <h4 className="section-title mb-2">Modification history</h4>
              <AuditHistoryTimeline collection="roles" recordId={viewing.id} />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
