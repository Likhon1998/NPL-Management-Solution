import { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  MapPin,
  Route as RouteIcon,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { RecoveryManager } from '../../types';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { StatCard } from '../../components/common/StatCard';
import { Banner } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { useDataScope, useVisibleLoans, useVisibleRms, useVisibleCustomers } from '../../hooks/useDataScope';
import { filterByRmId } from '../../services/dataScope';
import { getParamNumber } from '../../services/derived';
import {
  GeofencingValidationPanel,
  HistoricalVisitTrackingPanel,
  LiveRmDashboardPanel,
  RmAccountsDrawer,
  RmActivityStatusPanel,
  VisitAdherenceReportPanel,
  type GpsLookups,
} from './GpsViews';

export function GpsTrackingPage() {
  const scope = useDataScope();
  const rms = useVisibleRms();
  const branches = useCollection('branches');
  const regions = useCollection('regions');
  const loans = useVisibleLoans();
  const customers = useVisibleCustomers();
  const visits = filterByRmId(useCollection('visits'), scope);
  const gpsLogs = filterByRmId(useCollection('gps_logs'), scope);
  const [drawerRm, setDrawerRm] = useState<RecoveryManager | null>(null);

  const lookups: GpsLookups = useMemo(
    () => ({
      branchById: new Map(branches.map((b) => [b.id, b])),
      regionById: new Map(regions.map((r) => [r.id, r])),
      rmById: new Map(rms.map((r) => [r.id, r])),
      loanById: new Map(loans.map((l) => [l.id, l])),
      custById: new Map(customers.map((c) => [c.id, c])),
    }),
    [branches, regions, rms, loans, customers],
  );

  const radius = getParamNumber('VISIT_GEOFENCE_M', 200);
  const activeRms = rms.filter((r) => (r.fieldStatus ?? 'Active') === 'Active').length;
  const oooRms = rms.filter((r) => r.fieldStatus === 'Out of Office').length;
  const completedVisits = visits.filter((v) => v.status === 'Completed').length;
  const mismatches = gpsLogs.filter((g) => !g.verified || g.distanceFromTargetM > radius).length;

  return (
    <ModulePage moduleKey="gps-tracking">
      <Banner tone="warning" title="SIMULATED GPS & FIELD TRACKING:" className="mb-3" dismissKey="gps-simulated">
        No browser or device GPS permission is requested. All RM locations, route breadcrumbs, check-in timestamps, and geofence validations use fictional coordinates.
      </Banner>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active Field RMs" value={activeRms} hint={`${oooRms} Out of Office · ${rms.length} total`} icon={Users} accent="emerald" />
        <StatCard label="Visits Completed" value={completedVisits} hint={`of ${visits.length} scheduled visits`} icon={CheckCircle2} accent="navy" />
        <StatCard label="Simulated GPS Logs" value={gpsLogs.length} icon={MapPin} accent="sky" />
        <StatCard label="Geofence Mismatches" value={mismatches} hint={`Threshold ${radius}m`} icon={ShieldAlert} accent={mismatches ? 'red' : 'emerald'} />
      </div>

      <TabbedPanels
        tabs={[
          { key: 'live', label: 'Live RM Dashboard', icon: MapPin, count: rms.length },
          { key: 'status', label: 'RM Activity Status', icon: Activity },
          { key: 'history', label: 'Historical Visit Tracking', icon: RouteIcon, count: gpsLogs.length },
          { key: 'geofence', label: 'Geo-Fencing Validation', icon: ShieldCheck, count: mismatches },
          { key: 'adherence', label: 'Visit Adherence Report', icon: BarChart3 },
        ]}
        panels={{
          live: (
            <LiveRmDashboardPanel
              rms={rms}
              branches={branches}
              regions={regions}
              loans={loans}
              visits={visits}
              gpsLogs={gpsLogs}
              lookups={lookups}
              onOpenDrawer={setDrawerRm}
            />
          ),
          status: (
            <RmActivityStatusPanel
              rms={rms}
              loans={loans}
              visits={visits}
              gpsLogs={gpsLogs}
              lookups={lookups}
              onSelectRm={setDrawerRm}
            />
          ),
          history: <HistoricalVisitTrackingPanel rms={rms} gpsLogs={gpsLogs} lookups={lookups} />,
          geofence: <GeofencingValidationPanel gpsLogs={gpsLogs} rms={rms} loans={loans} lookups={lookups} />,
          adherence: <VisitAdherenceReportPanel branches={branches} regions={regions} visits={visits} gpsLogs={gpsLogs} lookups={lookups} />,
        }}
      />

      <RmAccountsDrawer
        rm={drawerRm}
        loans={loans}
        visits={visits}
        gpsLogs={gpsLogs}
        lookups={lookups}
        onClose={() => setDrawerRm(null)}
      />
    </ModulePage>
  );
}
