import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LayoutDashboard, PlusCircle, ShieldAlert, ShieldCheck, Stamp } from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useCollection } from '../../hooks/useData';
import { buildSecurityRows } from '../../services/collateralEngine';
import { getParamNumber } from '../../services/derived';
import { todayISO } from '../../utils/format';
import { SecurityDashboardTab } from './SecurityDashboardTab';
import { AddSecurityTab } from './AddSecurityTab';
import { AddBbValuationTab } from './AddBbValuationTab';
import { SecurityListTab } from './SecurityListTab';
import { InsuranceExpiryTab } from './InsuranceExpiryTab';

export function CollateralPage() {
  const collaterals = useCollection('collaterals');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const valuations = useCollection('collateral_valuations');
  const [params, setParams] = useSearchParams();

  const valMonths = getParamNumber('COL_VALUATION_VALIDITY', 36);
  const rows = useMemo(
    () => buildSecurityRows(collaterals, loans, customers, valuations, todayISO(), valMonths),
    [collaterals, loans, customers, valuations, valMonths],
  );
  const urgentInsCount = rows.filter(
    (r) =>
      (r.collateral.status === 'Held' || r.collateral.status === 'Under Auction') &&
      ['Expired', 'Expiring (≤60d)', 'Expiring (61–90d)'].includes(r.insuranceStatus),
  ).length;

  const rawTab = params.get('tab');
  const fallback = rawTab === 'alerts' ? 'insurance' : rawTab === 'register' ? 'list' : rawTab === 'overview' ? 'dashboard' : 'dashboard';
  const openTab = (tab: string) => setParams({ tab });

  return (
    <ModulePage moduleKey="collateral">
      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'Security Dashboard', icon: LayoutDashboard },
          { key: 'list', label: 'Security List', icon: ShieldCheck, count: collaterals.length },
          { key: 'add', label: 'Add Security', icon: PlusCircle },
          { key: 'bb-valuation', label: 'Add BB Valuation Security', icon: Stamp, count: valuations.length },
          { key: 'insurance', label: 'Insurance Expiry Dashboard', icon: ShieldAlert, count: urgentInsCount },
        ]}
        fallback={fallback}
        panels={{
          dashboard: <SecurityDashboardTab onOpenTab={openTab} />,
          list: <SecurityListTab onOpenTab={openTab} />,
          add: <AddSecurityTab />,
          'bb-valuation': <AddBbValuationTab />,
          insurance: <InsuranceExpiryTab />,
        }}
      />
    </ModulePage>
  );
}
