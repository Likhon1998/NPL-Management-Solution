import { useMemo } from 'react';
import { KeyRound, Lock, ShieldCheck, UserCircle2, Users } from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { SessionsTab } from './SessionsTab';
import { AccountSecurityTab } from './AccountSecurityTab';
import { PolicyTab } from './PolicyTab';
import { ProfileTab } from './ProfileTab';
import { useCollection } from '../../hooks/useData';

export function AuthenticationPage() {
  const sessions = useCollection('sessions');
  const users = useCollection('users');
  const activeCount = useMemo(() => sessions.filter((s) => s.status === 'Active').length, [sessions]);
  return (
    <ModulePage moduleKey="authentication">
      <TabbedPanels
        tabs={[
          { key: 'sessions', label: 'Sessions & Login History', icon: ShieldCheck, count: activeCount },
          { key: 'accounts', label: 'Account Security', icon: Users, count: users.filter((u) => u.status === 'Locked').length || undefined },
          { key: 'policy', label: 'Password & Access Policy', icon: Lock },
          { key: 'profile', label: 'My Profile & Password', icon: UserCircle2 },
        ]}
        panels={{ sessions: <SessionsTab />, accounts: <AccountSecurityTab />, policy: <PolicyTab />, profile: <ProfileTab /> }}
      />
      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400">
        <KeyRound size={12} /> Prototype authentication: credentials are stored in LocalStorage for simulation only. No real identity provider, MFA or SSO is connected.
      </p>
    </ModulePage>
  );
}
