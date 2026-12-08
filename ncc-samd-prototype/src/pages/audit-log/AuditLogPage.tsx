import { useMemo, useState } from 'react';
import {
  Activity,
  FileSearch,
  LayoutDashboard,
  ListTree,
  Settings,
  ShieldAlert,
  Terminal,
  Users,
} from 'lucide-react';
import type { AuditLog } from '../../types';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { StatCard } from '../../components/common/StatCard';
import { Banner } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { recordReadAudit } from '../../services/repository';
import { todayISO } from '../../utils/format';
import {
  AuditDashboardPanel,
  AuditDetailDrawer,
  AuditTable,
  ConfigurationChangeLogPanel,
  SystemEventLogPanel,
  UserActivityPanel,
} from './AuditViews';

export function AuditLogPage() {
  const logs = useCollection('audit_logs');
  const fieldHistory = useCollection('field_history');
  const users = useCollection('users');
  const sessions = useCollection('sessions');
  const toast = useToast();
  const [inspecting, setInspecting] = useState<AuditLog | null>(null);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const stats = useMemo(() => {
    const today = todayISO();
    return {
      total: logs.length,
      today: logs.filter((l) => l.timestamp.slice(0, 10) === today).length,
      failedLogins: logs.filter((l) => l.action === 'LOGIN_FAILED' || l.action === 'ACCOUNT_LOCKED').length,
      configChanges: logs.filter((l) => l.action === 'CONFIG_CHANGE' || l.module.includes('Parameter') || l.module.includes('Administration') || l.module.includes('Configuration')).length,
    };
  }, [logs]);

  return (
    <ModulePage
      moduleKey="audit-log"
      actions={
        <button
          className="btn btn-secondary text-xs"
          onClick={() => {
            recordReadAudit('Centralized Audit Log', 'Audit Register', 'AUD-REVIEW', 'Audit log register inspected by user');
            toast.info('Read event logged', 'Append-only READ audit entry recorded.');
          }}
        >
          <FileSearch size={14} /> Log Audit Inspection (READ)
        </button>
      }
    >
      <Banner tone="info" title="Append-Only Prototype Simulation:" className="mb-3" dismissKey="audit-append-only">
        Edit and delete actions are intentionally omitted across all audit views. Entries are stored in browser LocalStorage in this browser — not a tamper-proof production audit store.
      </Banner>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total Audit Records" value={stats.total} hint={`${fieldHistory.length} field-level diffs`} icon={ListTree} accent="navy" />
        <StatCard label="Events Today" value={stats.today} icon={Activity} accent="sky" />
        <StatCard label="Failed Logins / Lockouts" value={stats.failedLogins} icon={ShieldAlert} accent={stats.failedLogins ? 'red' : 'emerald'} />
        <StatCard label="Config & Security Changes" value={stats.configChanges} icon={Settings} accent="amber" />
      </div>

      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'Audit Dashboard', icon: LayoutDashboard },
          { key: 'viewer', label: 'Audit Log Viewer', icon: ListTree, count: logs.length },
          { key: 'users', label: 'User Activity', icon: Users, count: users.length },
          { key: 'system', label: 'System Event Log', icon: Terminal },
          { key: 'config', label: 'Configuration Change Log', icon: Settings },
        ]}
        panels={{
          dashboard: <AuditDashboardPanel logs={logs} onInspect={setInspecting} />,
          viewer: <AuditTable logs={logs} userById={userById} exportName="centralized_audit_log" onInspect={setInspecting} />,
          users: <UserActivityPanel logs={logs} users={users} sessions={sessions} />,
          system: <SystemEventLogPanel logs={logs} userById={userById} onInspect={setInspecting} />,
          config: <ConfigurationChangeLogPanel logs={logs} fieldHistory={fieldHistory} userById={userById} onInspect={setInspecting} />,
        }}
      />

      <AuditDetailDrawer entry={inspecting} userById={userById} onClose={() => setInspecting(null)} />
    </ModulePage>
  );
}
