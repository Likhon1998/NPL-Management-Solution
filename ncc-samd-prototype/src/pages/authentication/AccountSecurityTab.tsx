import { LockOpen, RotateCcw, UserX } from 'lucide-react';
import type { User } from '../../types';
import { DataTable, type Column } from '../../components/tables/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { useCollection } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { useConfirm } from '../../hooks/useConfirm';
import { updateRecord, writeAudit } from '../../services/repository';
import { formatDateTime } from '../../utils/format';
import { MoreVertical } from 'lucide-react';

export function AccountSecurityTab() {
  const users = useCollection('users');
  const roles = useCollection('roles');
  const toast = useToast();
  const confirm = useConfirm();

  const columns: Column<User>[] = [
    { key: 'name', header: 'User', render: (u) => <div><div className="font-medium text-slate-800">{u.name}</div><div className="text-[11px] text-slate-500">@{u.username}</div></div>, accessor: (u) => `${u.name} ${u.username}` },
    { key: 'role', header: 'Role', accessor: (u) => roles.find((r) => r.id === u.roleId)?.name },
    { key: 'status', header: 'Status', render: (u) => <StatusBadge status={u.status} /> },
    { key: 'failedAttempts', header: 'Failed attempts', align: 'right', accessor: (u) => u.failedAttempts },
    { key: 'lastLoginAt', header: 'Last login', accessor: (u) => u.lastLoginAt, render: (u) => formatDateTime(u.lastLoginAt) },
  ];

  const act = async (u: User, kind: 'unlock' | 'reset' | 'deactivate') => {
    const cfg = {
      unlock: { title: 'Unlock account?', msg: `${u.name} will be able to sign in again and failed attempts reset to 0.`, patch: { status: 'Active', failedAttempts: 0 } as Partial<User>, ok: 'Account unlocked', action: 'UNLOCK' },
      reset: { title: 'Reset password?', msg: `${u.name}'s password will be reset to the default "pass123".`, patch: { loginPassword: 'pass123', failedAttempts: 0 } as Partial<User>, ok: 'Password reset', action: 'PASSWORD_RESET' },
      deactivate: { title: 'Deactivate account?', msg: `${u.name} will no longer be able to sign in.`, patch: { status: 'Inactive' } as Partial<User>, ok: 'Account deactivated', action: 'DEACTIVATE' },
    }[kind];
    const r = await confirm({ title: cfg.title, message: cfg.msg, danger: kind === 'deactivate' });
    if (r === null) return;
    if (kind === 'reset') {
      updateRecord('users', u.id, cfg.patch, { silent: true });
      writeAudit({ module: 'User Login & Authentication', action: cfg.action, entityType: 'User', entityId: u.id, description: `Password reset for ${u.name}` });
    } else updateRecord('users', u.id, cfg.patch, { action: cfg.action, description: `${cfg.ok}: ${u.name}` });
    toast.success(cfg.ok, u.name);
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">Monitor account lock status and failed sign-in attempts. Unlock accounts locked by the failed-attempt policy, reset passwords or deactivate users. (Full user management is in System Administration.)</p>
      <DataTable
        data={users}
        columns={columns}
        exportName="account_security"
        exportModule="User Login & Authentication"
        actions={(u) => (
          <div className="flex items-center justify-end gap-1">
            {u.status === 'Locked' && (
              <button className="btn btn-secondary btn-sm" onClick={() => act(u, 'unlock')}>
                <LockOpen size={13} /> Unlock
              </button>
            )}
            <PopoverMenu
              items={[
                { label: 'Reset password to pass123', icon: <RotateCcw size={15} />, onClick: () => act(u, 'reset') },
                { label: 'Unlock & clear failed attempts', icon: <LockOpen size={15} />, hidden: u.status === 'Locked', disabled: u.failedAttempts === 0 && u.status !== 'Locked', onClick: () => act(u, 'unlock') },
                { label: 'Deactivate account', icon: <UserX size={15} />, danger: true, divider: true, hidden: u.status === 'Inactive', onClick: () => act(u, 'deactivate') },
                { label: 'Activate account', icon: <LockOpen size={15} />, hidden: u.status !== 'Inactive', onClick: () => act(u, 'unlock') },
              ]}
              trigger={({ toggle, ref }) => (
                <button ref={ref} className="btn-icon" onClick={toggle} aria-label="Account actions">
                  <MoreVertical size={16} />
                </button>
              )}
            />
          </div>
        )}
      />
    </div>
  );
}
