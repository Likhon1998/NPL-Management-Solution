import { Activity, Building2, Database, GitBranch, Layers, MapPinned, ShieldCheck, SlidersHorizontal, Users } from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useCollection } from '../../hooks/useData';
import { UsersTab } from './UsersTab';
import { RolesTab } from './RolesTab';
import { RegionsTab } from './RegionsTab';
import { BranchesTab } from './BranchesTab';
import { DepartmentsTab } from './DepartmentsTab';
import { UnitsTab } from './UnitsTab';
import { RecoveryConfigTab } from './RecoveryConfigTab';
import { UserActivityTab } from './UserActivityTab';
import { DataToolsTab } from './DataToolsTab';

export function AdministrationPage() {
  const users = useCollection('users');
  const roles = useCollection('roles');
  const branches = useCollection('branches');
  const regions = useCollection('regions');
  const departments = useCollection('departments');
  const units = useCollection('org_units');
  const sessions = useCollection('sessions');
  return (
    <ModulePage moduleKey="administration">
      <TabbedPanels
        tabs={[
          { key: 'users', label: 'User Management', icon: Users, count: users.length },
          { key: 'roles', label: 'Role Management', icon: ShieldCheck, count: roles.length },
          { key: 'branches', label: 'Branch Management', icon: Building2, count: branches.length },
          { key: 'regions', label: 'Region Management', icon: MapPinned, count: regions.length },
          { key: 'departments', label: 'Department Management', icon: GitBranch, count: departments.length },
          { key: 'units', label: 'Unit Management', icon: Layers, count: units.length },
          { key: 'recovery-config', label: 'Recovery Configuration', icon: SlidersHorizontal },
          { key: 'activity', label: 'User Activity', icon: Activity, count: sessions.filter((s) => s.status === 'Active').length },
          { key: 'data', label: 'Data Tools', icon: Database },
        ]}
        panels={{
          users: <UsersTab />,
          roles: <RolesTab />,
          branches: <BranchesTab />,
          regions: <RegionsTab />,
          departments: <DepartmentsTab />,
          units: <UnitsTab />,
          'recovery-config': <RecoveryConfigTab />,
          activity: <UserActivityTab />,
          data: <DataToolsTab />,
        }}
      />
    </ModulePage>
  );
}
