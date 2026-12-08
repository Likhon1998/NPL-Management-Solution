import { useMemo, useState } from 'react';
import {
  BookOpen,
  ClipboardCheck,
  FileCheck2,
  Landmark,
  LayoutDashboard,
  Server,
} from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useCollection } from '../../hooks/useData';
import {
  ComplianceChecklistSection,
  ComplianceDashboardPanel,
  ComplianceEvidencePanel,
} from './ComplianceViews';
import { useBank } from '../../theme/bankTheme';
import { Banner } from '../../components/rm/ui';

export function CompliancePage() {
  const bank = useBank();
  const items = useCollection('compliance_items');
  const [internalFilter, setInternalFilter] = useState<'all' | 'Internal SAM Protocols' | 'CBS Controls (Apr 2024 v2.0)'>('all');

  const bbItems = useMemo(
    () => items.filter((i) => (i.registerGroup ?? (i.authority.includes('Bangladesh Bank') ? 'Bangladesh Bank NPL Circulars' : 'Internal SAM Protocols')) === 'Bangladesh Bank NPL Circulars'),
    [items],
  );

  const internalItems = useMemo(() => {
    const base = items.filter((i) => {
      const grp = i.registerGroup ?? 'Internal SAM Protocols';
      return grp === 'Internal SAM Protocols' || grp === 'CBS Controls (Apr 2024 v2.0)';
    });
    if (internalFilter === 'all') return base;
    return base.filter((i) => (i.registerGroup ?? 'Internal SAM Protocols') === internalFilter);
  }, [items, internalFilter]);

  const dcdrItems = useMemo(
    () => items.filter((i) => (i.registerGroup ?? '') === 'DC/DR Infrastructure'),
    [items],
  );

  const evidenceCount = items.filter((i) => !!i.evidenceFileName || !!i.evidenceRef).length;

  return (
    <ModulePage moduleKey="compliance">
      <Banner tone="warning" title="Compliance Disclaimer (Not Certified):" className="mb-4" dismissKey="compliance-disclaimer">
        All checklist items referencing Bangladesh Bank NPL circulars, Internal SAM Protocols, <em>CBS Features and Controls (April 2024, Version 2.0)</em>, and Data Centre / Disaster Recovery (DC/DR) requirements are <strong>sample examples requiring formal {bank.legal} validation</strong>. This prototype does not invent regulatory rules or claim certification/compliance.
      </Banner>

      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'Compliance Dashboard', icon: LayoutDashboard },
          { key: 'checklist', label: 'Regulatory Checklist', icon: ClipboardCheck, count: items.length },
          { key: 'bb', label: 'Bangladesh Bank Reference Register', icon: Landmark, count: bbItems.length },
          { key: 'internal', label: 'Internal SAM Policy Register', icon: BookOpen, count: internalItems.length },
          { key: 'dcdr', label: 'DC/DR Infrastructure Checklist', icon: Server, count: dcdrItems.length },
          { key: 'evidence', label: 'Compliance Evidence', icon: FileCheck2, count: evidenceCount },
        ]}
        panels={{
          dashboard: <ComplianceDashboardPanel items={items} />,
          checklist: (
            <ComplianceChecklistSection
              items={items}
              defaultGroup="Bangladesh Bank NPL Circulars"
              defaultAuthority="Bangladesh Bank"
              exportName="regulatory_compliance_checklist"
            />
          ),
          bb: (
            <ComplianceChecklistSection
              items={bbItems}
              defaultGroup="Bangladesh Bank NPL Circulars"
              defaultAuthority="Bangladesh Bank"
              exportName="bb_npl_reference_register"
              subHeader={
                <div className="card border-sky-200 bg-sky-50/70 px-4 py-2.5 text-xs text-sky-950">
                  <strong>Bangladesh Bank NPL Circular Reference Register (Sample Examples):</strong> Tracks sample NPL classification, provisioning, CIB, Artha Rin, and write-off reporting obligations requiring {bank.legal} regulatory validation.
                </div>
              }
            />
          ),
          internal: (
            <ComplianceChecklistSection
              items={internalItems}
              defaultGroup="Internal SAM Protocols"
              defaultAuthority="Internal Audit"
              exportName="internal_sam_policy_register"
              subHeader={
                <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                  <div className="text-slate-700">
                    <strong>Internal SAM Policy & CBS Controls Register:</strong> Covers Internal SAM Protocols and <em>CBS Features and Controls, April 2024, Version 2.0</em> (sample examples).
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(['all', 'Internal SAM Protocols', 'CBS Controls (Apr 2024 v2.0)'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setInternalFilter(g)}
                        className={`btn px-2.5 py-1 text-[11px] ${internalFilter === g ? 'btn-primary' : 'btn-secondary'}`}
                      >
                        {g === 'all' ? 'All Policy & CBS Items' : g}
                      </button>
                    ))}
                  </div>
                </div>
              }
            />
          ),
          dcdr: (
            <ComplianceChecklistSection
              items={dcdrItems}
              defaultGroup="DC/DR Infrastructure"
              defaultAuthority="IT Infrastructure"
              exportName="dcdr_infrastructure_checklist"
              subHeader={
                <div className="card border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
                  <strong>Data Centre & Disaster Recovery (DC/DR) Infrastructure Checklist:</strong> Tracks failover readiness, RPO/RTO simulation drills, UPS/cooling telemetry, and off-site backup restore tests requiring IT validation.
                </div>
              }
            />
          ),
          evidence: <ComplianceEvidencePanel items={items} />,
        }}
      />
    </ModulePage>
  );
}
