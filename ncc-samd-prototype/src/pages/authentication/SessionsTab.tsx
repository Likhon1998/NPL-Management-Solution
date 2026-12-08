import { Ban } from 'lucide-react';
import type { Session } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { terminateSession } from '../../services/auth';
import { formatDateTime } from '../../utils/format';
import { toOptions } from '../../utils/options';

const fields: FieldDef[] = [
  { name: 'userName', label: 'User', type: 'text' },
  { name: 'role', label: 'Role', type: 'text' },
  { name: 'loginAt', label: 'Login time', type: 'datetime', format: 'datetime' },
  { name: 'lastActivityAt', label: 'Last activity', type: 'datetime', format: 'datetime' },
  { name: 'logoutAt', label: 'Logout time', type: 'datetime', format: 'datetime' },
  { name: 'ip', label: 'IP address (fictional)', type: 'text' },
  { name: 'device', label: 'Device / browser', type: 'text' },
  { name: 'status', label: 'Status', type: 'text', format: 'status' },
];

export function SessionsTab() {
  const { sessionId } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();

  const columns: Column<Session>[] = [
    { key: 'userName', header: 'User', render: (s) => <div><div className="font-medium text-slate-800">{s.userName}{s.id === sessionId && <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">THIS SESSION</span>}</div><div className="text-[11px] text-slate-500">{s.role}</div></div>, accessor: (s) => s.userName },
    { key: 'loginAt', header: 'Login', accessor: (s) => s.loginAt, render: (s) => formatDateTime(s.loginAt) },
    { key: 'lastActivityAt', header: 'Last activity', accessor: (s) => s.lastActivityAt, render: (s) => formatDateTime(s.lastActivityAt) },
    { key: 'logoutAt', header: 'Logout', accessor: (s) => s.logoutAt, render: (s) => formatDateTime(s.logoutAt) },
    { key: 'ip', header: 'IP' },
    { key: 'device', header: 'Device' },
    { key: 'status', header: 'Status', render: (s) => <StatusBadge status={s.status} /> },
  ];
  const filters: FilterDef<Session>[] = [{ key: 'status', label: 'Status', options: toOptions(['Active', 'Ended', 'Terminated']), accessor: (s) => s.status }];

  return (
    <CrudView
      collection="sessions"
      entityLabel="Session"
      columns={columns}
      fields={fields}
      filters={filters}
      exportName="login_history"
      nameOf={(s) => `${s.userName} (${s.id})`}
      allowCreate={false}
      allowEdit={false}
      dateFilter={{ label: 'Login date', accessor: (s) => s.loginAt }}
      defaultSort={{ key: 'loginAt', dir: 'desc' }}
      hideHistoryTab
      deleteGuard={(s) => (s.status === 'Active' ? 'Active sessions must be terminated before deletion.' : undefined)}
      rowActions={[
        {
          label: 'Terminate session',
          icon: <Ban size={15} />,
          danger: true,
          hidden: (s) => s.status !== 'Active',
          onClick: async (s) => {
            const ok = await confirm({ title: 'Terminate session?', message: `${s.userName} will be signed out immediately${s.id === sessionId ? ' (this is your current session)' : ''}.`, confirmLabel: 'Terminate', danger: true });
            if (ok === null) return;
            terminateSession(s.id);
            toast.success('Session terminated', s.userName);
          },
        },
      ]}
    />
  );
}
