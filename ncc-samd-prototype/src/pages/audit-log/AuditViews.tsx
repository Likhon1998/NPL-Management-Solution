import { useMemo, useState } from 'react';
import {
  Activity,
  FileSearch,
  History,
  Lock,
  Settings,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import type { AuditLog, FieldHistory, Session, User } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BarChartCard, DonutChartCard } from '../../components/charts/Charts';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { DetailDrawer } from '../../components/modals/DetailDrawer';
import { COLLECTION_META } from '../../data/collections';
import { recordReadAudit } from '../../services/repository';
import { useToast } from '../../hooks/useToast';
import { formatDateTime, formatEID } from '../../utils/format';
import { toOptions } from '../../utils/options';

const uniq = (arr: string[]) => [...new Set(arr.filter(Boolean))].sort();

const SYSTEM_ACTIONS = new Set([
  'JOB_RUN',
  'CBS_IMPORT',
  'COMM_DISPATCH',
  'COMM_TEST_DISPATCH',
  'COMM_SIMULATE',
  'LOGIN',
  'LOGOUT',
  'LOGIN_FAILED',
  'ACCOUNT_LOCKED',
  'ROLE_SWITCH',
  'PTP_EXPIRED',
  'MARKED_OVERDUE',
]);

const CONFIG_MODULES = new Set([
  'Global Parameter Definition',
  'System Administration',
  'Communication Configuration',
  'Recovery Configuration',
]);

function JsonBlock({ title, value, other }: { title: string; value: unknown; other?: unknown }) {
  const obj = value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
  const otherObj = other && typeof other === 'object' ? (other as Record<string, unknown>) : undefined;
  return (
    <div className="min-w-0">
      <h5 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</h5>
      {obj === undefined ? (
        <div className="rounded-lg border border-dashed border-slate-200 p-3 text-xs text-slate-400">Not recorded</div>
      ) : (
        <pre className="max-h-72 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">
          {Object.entries(obj).map(([k, v]) => {
            const changed = otherObj && JSON.stringify(otherObj[k]) !== JSON.stringify(v);
            return (
              <div key={k} className={changed ? 'bg-amber-400/20 text-amber-200' : ''}>
                <span className="text-sky-300">{k}</span>: {JSON.stringify(v)}
              </div>
            );
          })}
        </pre>
      )}
    </div>
  );
}

export function AuditDetailDrawer({
  entry,
  userById,
  onClose,
}: {
  entry: AuditLog | null;
  userById: Map<string, User>;
  onClose: () => void;
}) {
  if (!entry) return null;
  const emp = userById.get(entry.userId);
  return (
    <DetailDrawer
      open={!!entry}
      onClose={onClose}
      title={`${entry.action} · ${entry.entityType} (${entry.entityId})`}
      subtitle={`Audit ID ${entry.id} · ${formatDateTime(entry.timestamp)}`}
      width="lg"
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
          <div>
            <div className="text-[11px] text-slate-400">Account ID</div>
            <div className="mt-0.5 font-mono font-medium text-slate-800">{emp?.employeeId ? formatEID(emp.employeeId) : entry.userId}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Employee Name</div>
            <div className="mt-0.5 font-medium text-slate-800">{entry.userName} ({entry.role})</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Timestamp</div>
            <div className="mt-0.5 text-slate-700">{formatDateTime(entry.timestamp)}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Module</div>
            <div className="mt-0.5 font-medium text-navy-800">{entry.module}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Action</div>
            <div className="mt-0.5"><StatusBadge status={entry.action} /></div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Record ID</div>
            <div className="mt-0.5 font-mono text-slate-800">{entry.entityId}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Field Changed</div>
            <div className="mt-0.5 font-mono text-navy-700">{entry.fieldChanged ?? '—'}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Old Value</div>
            <div className="mt-0.5 break-words text-red-700">{entry.oldValue || '—'}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">New Value</div>
            <div className="mt-0.5 break-words text-emerald-700">{entry.newValue || '—'}</div>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Event Description</div>
          <p className="mt-1 text-slate-700">{entry.description}</p>
          <div className="mt-1 text-[11px] text-slate-400">Simulated Source IP: {entry.ip}</div>
        </div>

        <div>
          <h4 className="section-title mb-2">Before / After Snapshot</h4>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <JsonBlock title="Before" value={entry.before} other={entry.after} />
            <JsonBlock title="After" value={entry.after} other={entry.before} />
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
          <Lock size={13} /> Append-only view: edit and delete controls are disabled in this prototype simulation.
        </div>
      </div>
    </DetailDrawer>
  );
}

export function AuditDashboardPanel({
  logs,
  onInspect,
}: {
  logs: AuditLog[];
  onInspect: (l: AuditLog) => void;
}) {
  const byAction = useMemo(() => {
    const map = new Map<string, number>();
    logs.forEach((l) => map.set(l.action, (map.get(l.action) ?? 0) + 1));
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([action, count]) => ({ action, Count: count }));
  }, [logs]);

  const byModule = useMemo(() => {
    const map = new Map<string, number>();
    logs.forEach((l) => map.set(l.module, (map.get(l.module) ?? 0) + 1));
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, value]) => ({ name, value }));
  }, [logs]);

  const securityLogs = useMemo(
    () =>
      logs
        .filter((l) => ['LOGIN_FAILED', 'ACCOUNT_LOCKED', 'DELETE', 'CONFIG_CHANGE', 'REJECT'].includes(l.action))
        .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
        .slice(0, 10),
    [logs],
  );

  const cols: Column<AuditLog>[] = [
    { key: 'timestamp', header: 'Timestamp', accessor: (l) => l.timestamp, render: (l) => formatDateTime(l.timestamp) },
    { key: 'userName', header: 'Employee', render: (l) => `${l.userName} (${l.userId})` },
    { key: 'module', header: 'Module' },
    { key: 'action', header: 'Action', render: (l) => <StatusBadge status={l.action} /> },
    { key: 'entityId', header: 'Record ID', render: (l) => <span className="font-mono text-xs">{l.entityId}</span> },
    { key: 'description', header: 'Summary', render: (l) => <span className="line-clamp-1 max-w-xs text-xs text-slate-600">{l.description}</span> },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <BarChartCard
            title="Top Tracked Audit Actions"
            subtitle="Create, Read, Update, Delete, Auth, Approvals, Scheduler & Config events"
            data={byAction}
            xKey="action"
            height={220}
            series={[{ key: 'Count', label: 'Events', color: '#0f2942' }]}
          />
        </div>
        <DonutChartCard title="Events by Module (Top 6)" data={byModule} height={220} />
      </div>

      <DataTable
        data={securityLogs}
        columns={cols}
        pageSize={6}
        hideToolbar
        onRowClick={onInspect}
        header={
          <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5 text-xs font-semibold text-navy-800">
            <ShieldAlert size={14} className="text-red-600" /> Highlighted Security, Deletion & Configuration Events
          </div>
        }
      />
    </div>
  );
}

export function AuditTable({
  logs,
  userById,
  exportName,
  onInspect,
  extraHeader,
}: {
  logs: AuditLog[];
  userById: Map<string, User>;
  exportName: string;
  onInspect: (l: AuditLog) => void;
  extraHeader?: React.ReactNode;
}) {
  const columns: Column<AuditLog>[] = [
    { key: 'userId', header: 'Account ID', accessor: (l) => formatEID(userById.get(l.userId)?.employeeId) !== '—' ? formatEID(userById.get(l.userId)?.employeeId) : l.userId, render: (l) => <span className="font-mono text-xs text-slate-700">{userById.get(l.userId)?.employeeId ? formatEID(userById.get(l.userId)?.employeeId) : l.userId}</span> },
    {
      key: 'userName',
      header: 'Employee Name',
      accessor: (l) => l.userName,
      render: (l) => (
        <div>
          <div className="font-medium text-slate-800">{l.userName}</div>
          <div className="text-[11px] text-slate-400">{l.role}</div>
        </div>
      ),
    },
    { key: 'timestamp', header: 'Timestamp', accessor: (l) => l.timestamp, render: (l) => formatDateTime(l.timestamp) },
    { key: 'module', header: 'Module' },
    { key: 'action', header: 'Action', accessor: (l) => l.action, render: (l) => <StatusBadge status={l.action} /> },
    { key: 'entityId', header: 'Record ID', accessor: (l) => l.entityId, render: (l) => <span className="font-mono text-xs text-navy-800">{l.entityId}</span> },
    { key: 'fieldChanged', header: 'Field Changed', accessor: (l) => l.fieldChanged ?? '', render: (l) => <span className="font-mono text-xs text-slate-700">{l.fieldChanged || '—'}</span> },
    { key: 'oldValue', header: 'Old Value', accessor: (l) => l.oldValue ?? '', render: (l) => <span className="line-clamp-1 max-w-[140px] text-xs text-red-600">{l.oldValue || '—'}</span> },
    { key: 'newValue', header: 'New Value', accessor: (l) => l.newValue ?? '', render: (l) => <span className="line-clamp-1 max-w-[140px] text-xs text-emerald-700">{l.newValue || '—'}</span> },
    { key: 'description', header: 'Description', accessor: (l) => l.description, render: (l) => <span className="line-clamp-1 max-w-xs text-xs text-slate-600">{l.description}</span> },
    { key: 'entityType', header: 'Entity', accessor: (l) => l.entityType, exportable: true },
  ];

  const filters: FilterDef<AuditLog>[] = [
    { key: 'user', label: 'Employee', options: toOptions(uniq(logs.map((l) => l.userName))), accessor: (l) => l.userName },
    { key: 'module', label: 'Module', options: toOptions(uniq(logs.map((l) => l.module))), accessor: (l) => l.module },
    { key: 'action', label: 'Action', options: toOptions(uniq(logs.map((l) => l.action))), accessor: (l) => l.action },
    { key: 'recordId', label: 'Record ID', options: toOptions(uniq(logs.map((l) => l.entityId))), accessor: (l) => l.entityId },
  ];

  return (
    <DataTable
      data={logs}
      columns={columns}
      filters={filters}
      dateFilter={{ label: 'Date', accessor: (l) => l.timestamp }}
      exportName={exportName}
      exportModule="Centralized Audit Log"
      pageSize={15}
      defaultSort={{ key: 'timestamp', dir: 'desc' }}
      searchPlaceholder="Search user ID, employee, module, action, record ID, field…"
      searchText={(l) => [l.id, l.userId, l.userName, l.role, l.module, l.action, l.entityType, l.entityId, l.fieldChanged, l.oldValue, l.newValue, l.description].filter(Boolean).join(' ')}
      onRowClick={onInspect}
      header={extraHeader}
    />
  );
}

export function UserActivityPanel({
  logs,
  users,
  sessions,
}: {
  logs: AuditLog[];
  users: User[];
  sessions: Session[];
}) {
  const [selectedUserId, setSelectedUserId] = useState('');

  const summary = useMemo(() => {
    return users.map((u) => {
      const mine = logs.filter((l) => l.userId === u.id);
      const last = mine.map((l) => l.timestamp).sort().pop();
      return {
        id: u.id,
        employeeId: u.employeeId,
        name: u.name,
        designation: u.designation,
        status: u.status,
        total: mine.length,
        logins: mine.filter((l) => l.action === 'LOGIN').length,
        failed: mine.filter((l) => l.action === 'LOGIN_FAILED' || l.action === 'ACCOUNT_LOCKED').length,
        approvals: mine.filter((l) => l.action.includes('APPROVE') || l.action === 'REJECT').length,
        lastActive: last,
      };
    });
  }, [logs, users]);

  const cols: Column<(typeof summary)[number]>[] = [
    { key: 'employeeId', header: 'Account ID', accessor: (r) => formatEID(r.employeeId), render: (r) => <span className="font-mono text-xs">{formatEID(r.employeeId)}</span> },
    { key: 'name', header: 'Employee Name', accessor: (r) => r.name, render: (r) => <div><div className="font-medium text-navy-800">{r.name}</div><div className="text-[11px] text-slate-400">{r.designation}</div></div> },
    { key: 'status', header: 'Account', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'total', header: 'Total Events', align: 'right' },
    { key: 'logins', header: 'Logins', align: 'right' },
    { key: 'failed', header: 'Failed Logins', align: 'right', render: (r) => <span className={r.failed ? 'font-bold text-red-600' : 'text-slate-400'}>{r.failed}</span> },
    { key: 'approvals', header: 'Approvals/Rejections', align: 'right' },
    { key: 'lastActive', header: 'Last Audit Event', accessor: (r) => r.lastActive ?? '', render: (r) => (r.lastActive ? formatDateTime(r.lastActive) : '—') },
  ];

  const sessRows = useMemo(
    () => (selectedUserId ? sessions.filter((s) => s.userId === selectedUserId) : sessions),
    [sessions, selectedUserId],
  );

  const sessCols: Column<Session>[] = [
    { key: 'loginAt', header: 'Login Time', accessor: (s) => s.loginAt, render: (s) => formatDateTime(s.loginAt) },
    { key: 'userName', header: 'Employee' },
    { key: 'role', header: 'Role' },
    { key: 'ip', header: 'IP (Simulated)', render: (s) => <span className="font-mono text-xs">{s.ip}</span> },
    { key: 'device', header: 'Client' },
    { key: 'status', header: 'Session Status', render: (s) => <StatusBadge status={s.status} /> },
  ];

  return (
    <div className="space-y-4">
      <DataTable
        data={summary}
        columns={cols}
        exportName="user_activity_summary"
        exportModule="Centralized Audit Log"
        pageSize={10}
        onRowClick={(r) => setSelectedUserId((cur) => (cur === r.id ? '' : r.id))}
        header={
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-navy-800">
              <UserCheck size={14} /> Per-User Audit Activity (click a user to filter sessions below)
            </span>
            {selectedUserId && (
              <button className="text-xs font-medium text-sky-700 hover:underline" onClick={() => setSelectedUserId('')}>
                Clear user filter
              </button>
            )}
          </div>
        }
      />

      <DataTable
        data={sessRows}
        columns={sessCols}
        exportName="user_sessions_log"
        exportModule="Centralized Audit Log"
        defaultSort={{ key: 'loginAt', dir: 'desc' }}
        pageSize={8}
        header={
          <div className="flex items-center gap-1.5 border-b border-slate-100 px-4 py-2.5 text-xs font-semibold text-navy-800">
            <Activity size={14} /> Login / Logout Session History
          </div>
        }
      />
    </div>
  );
}

export function SystemEventLogPanel({
  logs,
  userById,
  onInspect,
}: {
  logs: AuditLog[];
  userById: Map<string, User>;
  onInspect: (l: AuditLog) => void;
}) {
  const sysLogs = useMemo(
    () => logs.filter((l) => SYSTEM_ACTIONS.has(l.action) || l.userId === 'SYSTEM'),
    [logs],
  );
  return (
    <AuditTable
      logs={sysLogs}
      userById={userById}
      exportName="system_event_log"
      onInspect={onInspect}
      extraHeader={
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5 text-xs font-semibold text-navy-800">
          <History size={14} /> System Events: Scheduler Executions, CBS/Data Imports, Comm Dispatches & Authentication Events
        </div>
      }
    />
  );
}

export function ConfigurationChangeLogPanel({
  logs,
  fieldHistory,
  userById,
  onInspect,
}: {
  logs: AuditLog[];
  fieldHistory: FieldHistory[];
  userById: Map<string, User>;
  onInspect: (l: AuditLog) => void;
}) {
  const toast = useToast();
  const cfgLogs = useMemo(
    () => logs.filter((l) => CONFIG_MODULES.has(l.module) || l.action === 'CONFIG_CHANGE'),
    [logs],
  );

  const cfgHistory = useMemo(
    () => fieldHistory.filter((h) => ['parameters', 'roles', 'comm_rules', 'templates', 'gateways', 'recovery_configs'].includes(h.collection)),
    [fieldHistory],
  );

  const histCols: Column<FieldHistory>[] = [
    { key: 'changedAt', header: 'Timestamp', accessor: (h) => h.changedAt, render: (h) => formatDateTime(h.changedAt) },
    {
      key: 'collection',
      header: 'Config Entity',
      accessor: (h) => COLLECTION_META[h.collection as keyof typeof COLLECTION_META]?.label ?? h.collection,
      render: (h) => (
        <div>
          <div>{COLLECTION_META[h.collection as keyof typeof COLLECTION_META]?.label ?? h.collection}</div>
          <div className="font-mono text-[11px] text-slate-400">{h.recordId}</div>
        </div>
      ),
    },
    { key: 'field', header: 'Field Changed', render: (h) => <span className="font-mono text-xs font-semibold text-navy-800">{h.field}</span> },
    { key: 'oldValue', header: 'Old Value', render: (h) => <span className="text-xs text-red-600">{h.oldValue || '—'}</span> },
    { key: 'newValue', header: 'New Value', render: (h) => <span className="text-xs text-emerald-700">{h.newValue || '—'}</span> },
    { key: 'changedByName', header: 'Changed By' },
  ];

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
        <span className="flex items-center gap-1.5 font-semibold text-navy-800">
          <Settings size={14} /> Parameter, Role/RBAC, Recovery Matrix & Communication Config Changes
        </span>
        <button
          className="btn btn-secondary text-xs"
          onClick={() => {
            recordReadAudit('Centralized Audit Log', 'Configuration Change Log', 'CFG-AUDIT-REVIEW', 'Auditor reviewed configuration change register', 'configLogView');
            toast.info('Read audit recorded', 'Logged append-only READ entry for configuration audit inspection.');
          }}
        >
          <FileSearch size={13} /> Log Read Inspection Event
        </button>
      </div>

      <AuditTable logs={cfgLogs} userById={userById} exportName="config_change_audit_log" onInspect={onInspect} />

      <DataTable
        data={cfgHistory}
        columns={histCols}
        exportName="config_field_history"
        exportModule="Centralized Audit Log"
        defaultSort={{ key: 'changedAt', dir: 'desc' }}
        pageSize={10}
        header={
          <div className="border-b border-slate-100 px-4 py-2.5 text-xs font-semibold text-navy-800">
            Granular Field-Level Configuration History
          </div>
        }
      />
    </div>
  );
}
