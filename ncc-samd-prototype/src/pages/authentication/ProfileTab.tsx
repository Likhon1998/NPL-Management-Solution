import { useId, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useCollection, useRefs } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { DynamicForm } from '../../components/forms/DynamicForm';
import type { FieldDef } from '../../components/forms/types';
import { DetailGrid } from '../../components/modals/DetailDrawer';
import { StatusBadge } from '../../components/common/StatusBadge';
import { changePassword } from '../../services/auth';
import { displayEID, formatDateTime } from '../../utils/format';
import { getParamNumber } from '../../services/derived';
import { useBank } from '../../theme/bankTheme';

export function ProfileTab() {
  const { user, role } = useAuth();
  const bank = useBank();
  const refs = useRefs();
  const toast = useToast();
  const sessions = useCollection('sessions');
  const departments = useCollection('departments');
  const units = useCollection('org_units');
  const formId = useId().replace(/:/g, '');
  const [nonce, setNonce] = useState(0);
  const mine = sessions.filter((s) => s.userId === user?.id).sort((a, b) => b.loginAt.localeCompare(a.loginAt)).slice(0, 6);
  const minLen = getParamNumber('SEC_MIN_PWD_LEN', 6);

  const fields: FieldDef[] = [
    { name: 'current', label: 'Current password', type: 'password', required: true, span: 2 },
    { name: 'next', label: 'New password', type: 'password', required: true, hint: `At least ${minLen} characters`, validate: (v) => (String(v).length < minLen ? `Must be at least ${minLen} characters` : undefined) },
    { name: 'confirm', label: 'Confirm new password', type: 'password', required: true, validate: (v, all) => (v !== all.next ? 'Passwords do not match' : undefined) },
  ];

  if (!user) return null;
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <div className="card p-5">
        <h3 className="section-title mb-3">Profile</h3>
        <DetailGrid
          items={[
            { label: 'Name', value: user.name },
            { label: 'Account ID', value: displayEID(user.employeeId, bank.id) },
            { label: 'Username', value: user.username },
            { label: 'Role', value: role?.name },
            { label: 'Designation', value: user.designation },
            { label: 'Department', value: departments.find((d) => d.id === user.departmentId)?.name ?? '—' },
            { label: 'Unit', value: units.find((u) => u.id === user.unitId)?.name ?? 'Unassigned' },
            { label: 'Branch', value: refs.branchName(user.branchId) },
            { label: 'Email', value: user.email },
            { label: 'Mobile', value: user.phone },
            { label: 'Status', value: <StatusBadge status={user.status} /> },
            { label: 'Last login', value: formatDateTime(user.lastLoginAt) },
          ]}
        />
        <h4 className="section-title mb-2 mt-5">Recent sign-ins</h4>
        <ul className="divide-y divide-slate-100 text-xs">
          {mine.map((s) => (
            <li key={s.id} className="flex items-center justify-between py-1.5">
              <span className="text-slate-700">{formatDateTime(s.loginAt)} · {s.device}</span>
              <StatusBadge status={s.status} />
            </li>
          ))}
        </ul>
      </div>
      <div className="card p-5">
        <h3 className="section-title mb-1">Change password</h3>
        <p className="mb-4 text-xs text-slate-500">Updates your login credential stored in LocalStorage.</p>
        <DynamicForm
          key={`${user.id}-${nonce}`}
          formId={formId}
          fields={fields}
          defaultValues={{}}
          isEdit={false}
          onSubmit={(v) => {
            const res = changePassword(user.id, String(v.current), String(v.next));
            if (res.ok) {
              toast.success('Password changed', 'Use the new password next time you sign in.');
              setNonce((n) => n + 1);
            } else toast.error('Could not change password', res.error);
          }}
        />
        <div className="mt-5 flex justify-end border-t border-slate-100 pt-4">
          <button type="submit" form={formId} className="btn btn-primary">
            <KeyRound size={15} /> Update password
          </button>
        </div>
      </div>
    </div>
  );
}
