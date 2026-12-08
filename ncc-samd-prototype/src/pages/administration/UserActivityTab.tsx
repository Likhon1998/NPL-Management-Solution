import { useMemo, useState } from 'react';
import { Activity, LogOut, ShieldCheck, UserCheck, Users } from 'lucide-react';
import type { AuditLog, Session } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { SubTabs, useCan } from '../../components/rm/ui';
import { useAuth } from '../../hooks/useAuth';
import { useCollection } from '../../hooks/useData';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { terminateSession } from '../../services/auth';
import { formatDateTime, formatEID } from '../../utils/format';
import { toOptions } from '../../utils/options';

type View = 'sessions' | 'summary' | 'stream';

export function UserActivityTab() {
  const sessions = useCollection('sessions');
  const users = useCollection('users');
  const roles = useCollection('roles');
  const auditLogs = useCollection('audit_logs');
  const { sessionId: mySessionId } = useAuth();
  const can = useCan();
  const confirm = useConfirm();
  const toast = useToast();
  const [view, setView] = useState<View>('sessions');
  const canEdit = can('administration', 'edit');

  const activeSessions = sessions.filter((s) => s.status === 'Active');
  const roleMap = useMemo(() => new Map(roles.map((r) => [r.id, r.name])), [roles]);

  const userSummaryRows = useMemo(() => {
    const byUser = new Map<string, AuditLog[]>();
    auditLogs.forEach((a) => {
      byUser.set(a.userId, [...(byUser.get(a.userId) ?? []), a]);
    });
    return users.map((u) => {
      const logs = byUser.get(u.id) ?? [];
      const sorted = [...logs].sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
      const userSessions = sessions.filter((s) => s.userId === u.id);
      return {
        id: u.id,
        employeeId: u.employeeId ?? '—',
        name: u.name,
        username: u.username,
        role: roleMap.get(u.roleId) ?? '—',
        status: u.status,
        lastLoginAt: u.lastLoginAt,
        sessionCount: userSessions.length,
        activeSessions: userSessions.filter((s) => s.status === 'Active').length,
        actionCount: logs.length,
        lastActionAt: sorted[0]?.timestamp,
        lastActionLabel: sorted[0] ? `${sorted[0].action} · ${sorted[0].module}` : '—',
      };
    });
  }, [users, auditLogs, sessions, roleMap]);

  const sessionCols: Column<Session>[] = [
    { key: 'userName', header: 'User', render: (s) => <div><div className="font-medium text-slate-800">{s.userName}</div><div className="text-[11px] text-slate-500">{s.role}</div></div>, accessor: (s) => `${s.userName} ${s.role}` },
    { key: 'loginAt', header: 'Login Time', accessor: (s) => s.loginAt, render: (s) => formatDateTime(s.loginAt) },
    { key: 'lastActivityAt', header: 'Last Activity', accessor: (s) => s.lastActivityAt, render: (s) => formatDateTime(s.lastActivityAt) },
    { key: 'ip', header: 'IP Address', render: (s) => <span className="font-mono text-xs">{s.ip}</span> },
    { key: 'device', header: 'Device / Mode' },
    { key: 'status', header: 'Status', render: (s) => <StatusBadge status={s.status} /> },
  ];

  const summaryCols: Column<(typeof userSummaryRows)[number]>[] = [
    { key: 'employeeId', header: 'Account ID', render: (r) => <span className="font-mono text-xs font-semibold text-navy-800">{formatEID(r.employeeId === '—' ? '' : r.employeeId)}</span> },
    { key: 'name', header: 'User', accessor: (r) => `${r.name} ${r.username}`, render: (r) => <div><div className="font-medium text-slate-800">{r.name}</div><div className="text-[11px] text-slate-500">@{r.username} · {r.role}</div></div> },
    { key: 'lastLoginAt', header: 'Last Login', accessor: (r) => r.lastLoginAt, render: (r) => formatDateTime(r.lastLoginAt) },
    { key: 'sessions', header: 'Sessions (Active)', align: 'right', accessor: (r) => r.sessionCount, render: (r) => `${r.sessionCount} (${r.activeSessions} live)` },
    { key: 'actionCount', header: 'Logged Actions', align: 'right', accessor: (r) => r.actionCount },
    { key: 'lastAction', header: 'Most Recent Activity', accessor: (r) => r.lastActionAt ?? '', render: (r) => <div className="text-xs"><div className="text-slate-700">{r.lastActionLabel}</div><div className="text-[10px] text-slate-400">{r.lastActionAt ? formatDateTime(r.lastActionAt) : '—'}</div></div> },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  ];

  const streamCols: Column<AuditLog>[] = [
    { key: 'timestamp', header: 'Timestamp', accessor: (a) => a.timestamp, render: (a) => formatDateTime(a.timestamp) },
    { key: 'userName', header: 'User / Role', accessor: (a) => `${a.userName} ${a.role}`, render: (a) => <div><div className="font-medium text-slate-800">{a.userName}</div><div className="text-[11px] text-slate-500">{a.role}</div></div> },
    { key: 'module', header: 'Module' },
    { key: 'action', header: 'Action', render: (a) => <StatusBadge status={a.action} /> },
    { key: 'description', header: 'Activity Details', render: (a) => <span className="line-clamp-2 max-w-md text-xs text-slate-700">{a.description}</span> },
  ];

  const userFilters: FilterDef<AuditLog>[] = [
    { key: 'actor', label: 'User', options: [...new Set(auditLogs.map((a) => a.userName))].sort().map((n) => ({ value: n, label: n })), accessor: (a) => a.userName },
    { key: 'module', label: 'Module', options: [...new Set(auditLogs.map((a) => a.module))].sort().map((m) => ({ value: m, label: m })), accessor: (a) => a.module },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active Sessions" value={activeSessions.length} hint={`${sessions.length} total sessions`} icon={ShieldCheck} accent="emerald" />
        <StatCard label="Active Users" value={users.filter((u) => u.status === 'Active').length} hint={`${users.length} total users`} icon={Users} accent="navy" />
        <StatCard label="Total Activity Events" value={auditLogs.length} hint="Tracked across all modules" icon={Activity} accent="sky" />
        <StatCard label="Users With Activity" value={new Set(auditLogs.map((a) => a.userId)).size} icon={UserCheck} accent="violet" />
      </div>

      <SubTabs<View>
        tabs={[
          { key: 'sessions', label: 'Login Sessions', count: sessions.length },
          { key: 'summary', label: 'Per-User Activity Metrics', count: userSummaryRows.length },
          { key: 'stream', label: 'Detailed Action Stream', count: auditLogs.length },
        ]}
        active={view}
        onChange={setView}
      />

      {view === 'sessions' && (
        <DataTable<Session>
          data={sessions}
          columns={sessionCols}
          filters={[{ key: 'status', label: 'Status', options: toOptions(['Active', 'Ended', 'Terminated']), accessor: (s) => s.status }]}
          exportName="user_sessions"
          exportModule="System Administration"
          defaultSort={{ key: 'loginAt', dir: 'desc' }}
          searchPlaceholder="Search sessions by user, role or IP…"
          actions={(s) =>
            s.status === 'Active' && s.id !== mySessionId && canEdit ? (
              <button
                className="btn btn-secondary btn-sm text-red-600 hover:!bg-red-50"
                onClick={async () => {
                  if ((await confirm({ title: 'Terminate active session?', message: `${s.userName} will be signed out immediately.`, danger: true, confirmLabel: 'Terminate' })) === null) return;
                  terminateSession(s.id);
                  toast.success('Session terminated', s.userName);
                }}
              >
                <LogOut size={13} /> Terminate
              </button>
            ) : null
          }
        />
      )}

      {view === 'summary' && (
        <DataTable<(typeof userSummaryRows)[number]>
          data={userSummaryRows}
          columns={summaryCols}
          filters={[{ key: 'status', label: 'User Status', options: toOptions(['Active', 'Inactive', 'Locked']), accessor: (r) => r.status }]}
          exportName="user_activity_summary"
          exportModule="System Administration"
          defaultSort={{ key: 'actionCount', dir: 'desc' }}
          searchPlaceholder="Search users, employee ID or role…"
        />
      )}

      {view === 'stream' && (
        <DataTable<AuditLog>
          data={auditLogs}
          columns={streamCols}
          filters={userFilters}
          dateFilter={{ label: 'Activity date', accessor: (a) => a.timestamp }}
          exportName="user_activity_stream"
          exportModule="System Administration"
          defaultSort={{ key: 'timestamp', dir: 'desc' }}
          searchPlaceholder="Search activity stream by user, module, action or description…"
        />
      )}
    </div>
  );
}
