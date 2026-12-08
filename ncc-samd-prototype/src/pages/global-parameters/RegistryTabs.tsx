import { Ban, CheckCircle2 } from 'lucide-react';
import type {
  InsuranceCompany,
  LawChamber,
  Newspaper,
  RescheduleTemplate,
  SecurityTypeConfig,
  ValuationVendor,
} from '../../types';
import { CrudView, type RowAction } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useCollection } from '../../hooks/useData';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { updateRecord } from '../../services/repository';
import { getAll } from '../../services/storage';
import { formatBDT } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { renderTemplate } from '../../utils/template';

function useStatusToggleAction<T extends { id: string; status: 'Active' | 'Inactive' }>(
  collection: 'law_chambers' | 'newspapers' | 'valuation_vendors' | 'security_types' | 'insurance_companies' | 'reschedule_templates',
  label: string,
  nameOf: (row: T) => string,
): RowAction<T>[] {
  const confirm = useConfirm();
  const toast = useToast();
  const toggle = async (row: T, nextStatus: 'Active' | 'Inactive') => {
    const verb = nextStatus === 'Inactive' ? 'Deactivate' : 'Activate';
    const ok = await confirm({
      title: `${verb} ${label.toLowerCase()}?`,
      message: `${nameOf(row)} will be marked ${nextStatus}. ${nextStatus === 'Inactive' ? 'It will no longer appear in active dropdown selections while historical records remain intact.' : 'It will immediately appear in dropdown selections across modules.'}`,
      confirmLabel: verb,
      danger: nextStatus === 'Inactive',
    });
    if (ok === null) return;
    updateRecord(collection, row.id, { status: nextStatus } as never, {
      action: nextStatus === 'Inactive' ? 'DEACTIVATE_CONFIG' : 'ACTIVATE_CONFIG',
      description: `${verb}d ${label}: ${nameOf(row)}`,
    });
    toast.success(`${label} ${nextStatus === 'Inactive' ? 'deactivated' : 'activated'}`, nameOf(row));
  };
  return [
    {
      label: 'Deactivate',
      icon: <Ban size={15} />,
      danger: true,
      hidden: (r) => r.status !== 'Active',
      onClick: (r) => void toggle(r, 'Inactive'),
    },
    {
      label: 'Activate',
      icon: <CheckCircle2 size={15} className="text-emerald-600" />,
      hidden: (r) => r.status === 'Active',
      onClick: (r) => void toggle(r, 'Active'),
    },
  ];
}

/* ============================================================================
 * 1. Law Chamber Registry
 * ========================================================================== */
const LAW_CHAMBER_FIELDS: FieldDef[] = [
  { name: 'code', label: 'Chamber code', type: 'text', required: true, placeholder: 'e.g. LC-008', validate: (v) => (/^[A-Z0-9-]{2,16}$/.test(String(v).trim()) ? undefined : 'Use 2–16 uppercase letters, digits or hyphens') },
  { name: 'name', label: 'Law chamber / firm name', type: 'text', required: true },
  { name: 'seniorPartner', label: 'Senior partner / lead advocate', type: 'text', required: true },
  { name: 'empanelmentRef', label: 'Bank empanelment ref.', type: 'text', required: true, placeholder: 'e.g. EMP-LAW-2026-01' },
  { name: 'district', label: 'District / jurisdiction', type: 'text', required: true },
  { name: 'phone', label: 'Phone', type: 'tel', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'retainerFee', label: 'Monthly retainer fee (optional)', type: 'number', min: 0, prefix: '৳', format: 'currency' },
  { name: 'specialization', label: 'Practice specialization', type: 'text', required: true, span: 2, placeholder: 'e.g. Artha Rin Adalat, NI Act Sec 138, Corporate Recovery' },
  { name: 'courts', label: 'Authorized courts', type: 'text', required: true, span: 2, placeholder: 'e.g. Artha Rin Adalat Dhaka, High Court Division' },
  { name: 'address', label: 'Chamber address', type: 'textarea', required: true, span: 2 },
  { name: 'status', label: 'Record status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
];

export function LawChambersTab() {
  const lawyers = useCollection('panel_lawyers');
  const chambers = useCollection('law_chambers');
  const districts = [...new Set(chambers.map((c) => c.district))].sort();
  const rowActions = useStatusToggleAction<LawChamber>('law_chambers', 'Law chamber', (c) => c.name);

  const columns: Column<LawChamber>[] = [
    { key: 'code', header: 'Code', render: (c) => <span className="font-mono text-xs font-semibold text-navy-800">{c.code}</span> },
    { key: 'name', header: 'Law Chamber', accessor: (c) => `${c.name} ${c.seniorPartner}`, render: (c) => <div><div className="font-medium text-slate-800">{c.name}</div><div className="text-[11px] text-slate-500">{c.seniorPartner} · {c.empanelmentRef}</div></div> },
    { key: 'district', header: 'District' },
    { key: 'specialization', header: 'Specialisation', render: (c) => <span className="line-clamp-1 max-w-[220px] text-xs">{c.specialization}</span> },
    { key: 'lawyers', header: 'Panel Lawyers', align: 'right', accessor: (c) => lawyers.filter((l) => l.chamber === c.name).length },
    { key: 'retainerFee', header: 'Retainer', align: 'right', accessor: (c) => c.retainerFee ?? 0, render: (c) => (c.retainerFee ? formatBDT(c.retainerFee) : '—') },
    { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
  ];

  const filters: FilterDef<LawChamber>[] = [
    { key: 'district', label: 'District', options: toOptions(districts), accessor: (c) => c.district },
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (c) => c.status },
  ];

  return (
    <CrudView
      collection="law_chambers"
      entityLabel="Law chamber"
      columns={columns}
      fields={LAW_CHAMBER_FIELDS}
      filters={filters}
      exportName="law_chamber_registry"
      nameOf={(c) => c.name}
      createLabel="Add law chamber"
      modalSize="lg"
      defaultSort={{ key: 'code', dir: 'asc' }}
      defaults={() => ({ status: 'Active', district: 'Dhaka', retainerFee: 30000 })}
      rowActions={rowActions}
      deleteGuard={(c) => {
        const used = getAll('panel_lawyers').filter((l) => l.chamber.toLowerCase() === c.name.toLowerCase()).length;
        return used ? `${used} panel lawyer(s) belong to "${c.name}". Deactivate the chamber instead.` : undefined;
      }}
      prepare={(v, existing) => {
        const code = String(v.code ?? '').trim().toUpperCase();
        const name = String(v.name ?? '').trim();
        if (getAll('law_chambers').some((c) => c.id !== existing?.id && (c.code.toUpperCase() === code || c.name.toLowerCase() === name.toLowerCase()))) {
          throw new Error('A law chamber with this code or name already exists.');
        }
        return { ...(v as Partial<LawChamber>), code, name };
      }}
    />
  );
}

/* ============================================================================
 * 2. Newspaper Registry
 * ========================================================================== */
const NEWSPAPER_FIELDS: FieldDef[] = [
  { name: 'code', label: 'Newspaper code', type: 'text', required: true, placeholder: 'e.g. NP-BN-04', validate: (v) => (/^[A-Z0-9-]{2,16}$/.test(String(v).trim()) ? undefined : 'Use 2–16 uppercase letters, digits or hyphens') },
  { name: 'name', label: 'Newspaper name', type: 'text', required: true },
  { name: 'language', label: 'Language', type: 'select', required: true, options: toOptions(['Bangla', 'English']), format: 'status' },
  { name: 'circulationScope', label: 'Circulation scope', type: 'select', required: true, options: toOptions(['National Daily', 'Regional Daily', 'Financial Daily']), format: 'status' },
  { name: 'edition', label: 'Edition / coverage', type: 'text', required: true, placeholder: 'e.g. Dhaka & Nationwide' },
  { name: 'standardAdCost', label: 'Standard auction ad cost', type: 'number', required: true, min: 0, prefix: '৳', format: 'currency' },
  { name: 'contactDesk', label: 'Advertisement desk contact', type: 'text', required: true },
  { name: 'phone', label: 'Phone', type: 'tel', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true, span: 2 },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
];

export function NewspapersTab() {
  const auctions = useCollection('auctions');
  const rowActions = useStatusToggleAction<Newspaper>('newspapers', 'Newspaper', (n) => n.name);

  const columns: Column<Newspaper>[] = [
    { key: 'code', header: 'Code', render: (n) => <span className="font-mono text-xs font-semibold text-navy-800">{n.code}</span> },
    { key: 'name', header: 'Newspaper', accessor: (n) => `${n.name} ${n.edition}`, render: (n) => <div><div className="font-medium text-slate-800">{n.name}</div><div className="text-[11px] text-slate-500">{n.edition}</div></div> },
    { key: 'language', header: 'Language', render: (n) => <StatusBadge status={n.language} /> },
    { key: 'circulationScope', header: 'Circulation', render: (n) => <StatusBadge status={n.circulationScope} /> },
    { key: 'standardAdCost', header: 'Std. Ad Cost', align: 'right', accessor: (n) => n.standardAdCost, render: (n) => formatBDT(n.standardAdCost) },
    { key: 'pubs', header: 'Auction Notices', align: 'right', accessor: (n) => auctions.reduce((s, a) => s + a.publications.filter((p) => p.newspaper === n.name).length, 0) },
    { key: 'status', header: 'Status', render: (n) => <StatusBadge status={n.status} /> },
  ];

  const filters: FilterDef<Newspaper>[] = [
    { key: 'language', label: 'Language', options: toOptions(['Bangla', 'English']), accessor: (n) => n.language },
    { key: 'circulation', label: 'Circulation', options: toOptions(['National Daily', 'Regional Daily', 'Financial Daily']), accessor: (n) => n.circulationScope },
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (n) => n.status },
  ];

  return (
    <CrudView
      collection="newspapers"
      entityLabel="Newspaper"
      columns={columns}
      fields={NEWSPAPER_FIELDS}
      filters={filters}
      exportName="newspaper_registry"
      nameOf={(n) => n.name}
      createLabel="Add newspaper"
      modalSize="lg"
      defaultSort={{ key: 'code', dir: 'asc' }}
      defaults={() => ({ language: 'Bangla', circulationScope: 'National Daily', edition: 'Dhaka & Nationwide', contactDesk: 'Legal Notice Desk', standardAdCost: 22000, status: 'Active' })}
      rowActions={rowActions}
      deleteGuard={(n) => {
        const used = getAll('auctions').reduce((s, a) => s + a.publications.filter((p) => p.newspaper.toLowerCase() === n.name.toLowerCase()).length, 0);
        return used ? `Used in ${used} auction publication(s). Deactivate instead.` : undefined;
      }}
      prepare={(v, existing) => {
        const code = String(v.code ?? '').trim().toUpperCase();
        const name = String(v.name ?? '').trim();
        if (getAll('newspapers').some((n) => n.id !== existing?.id && (n.code.toUpperCase() === code || n.name.toLowerCase() === name.toLowerCase()))) {
          throw new Error('A newspaper with this code or name already exists.');
        }
        return { ...(v as Partial<Newspaper>), code, name };
      }}
    />
  );
}

/* ============================================================================
 * 3. Valuation Vendor Registry
 * ========================================================================== */
const VENDOR_FIELDS: FieldDef[] = [
  { name: 'code', label: 'Vendor code', type: 'text', required: true, placeholder: 'e.g. VV-007', validate: (v) => (/^[A-Z0-9-]{2,16}$/.test(String(v).trim()) ? undefined : 'Use 2–16 uppercase letters, digits or hyphens') },
  { name: 'name', label: 'Valuation firm / vendor name', type: 'text', required: true },
  { name: 'bbEnlistmentNo', label: 'BB / bank enlistment ref.', type: 'text', required: true, placeholder: 'e.g. BB/ENL/VAL-140' },
  { name: 'category', label: 'Valuation asset category', type: 'select', required: true, options: toOptions(['Real Estate & Land', 'Plant & Machinery', 'Vehicle & Chattel', 'All Assets']), format: 'status' },
  { name: 'leadValuer', label: 'Lead surveyor / valuer', type: 'text', required: true },
  { name: 'district', label: 'Primary district', type: 'text', required: true },
  { name: 'phone', label: 'Phone', type: 'tel', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'validityMonths', label: 'Valuation validity (months)', type: 'number', required: true, min: 6, max: 60, step: 6 },
  { name: 'standardFee', label: 'Standard valuation fee', type: 'number', required: true, min: 0, prefix: '৳', format: 'currency' },
  { name: 'bbCompliant', label: 'Bangladesh Bank (BB) enlisted vendor', type: 'checkbox', format: 'boolean' },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
];

export function ValuationVendorsTab() {
  const collaterals = useCollection('collaterals');
  const valuations = useCollection('collateral_valuations');
  const rowActions = useStatusToggleAction<ValuationVendor>('valuation_vendors', 'Valuation vendor', (v) => v.name);

  const columns: Column<ValuationVendor>[] = [
    { key: 'code', header: 'Code', render: (v) => <span className="font-mono text-xs font-semibold text-navy-800">{v.code}</span> },
    { key: 'name', header: 'Valuation Vendor', accessor: (v) => `${v.name} ${v.bbEnlistmentNo}`, render: (v) => <div><div className="font-medium text-slate-800">{v.name}</div><div className="text-[11px] text-slate-500">{v.bbEnlistmentNo} · {v.leadValuer}</div></div> },
    { key: 'category', header: 'Category', render: (v) => <span className="text-xs">{v.category}</span> },
    { key: 'bbCompliant', header: 'BB Enlisted', accessor: (v) => (v.bbCompliant ? 'Yes' : 'No'), render: (v) => <StatusBadge status={v.bbCompliant ? 'Verified' : 'Standard'} /> },
    { key: 'validity', header: 'Cycle / Fee', align: 'right', accessor: (v) => v.standardFee, render: (v) => <span className="text-xs">{v.validityMonths}m · {formatBDT(v.standardFee)}</span> },
    { key: 'used', header: 'Securities', align: 'right', accessor: (v) => collaterals.filter((c) => c.valuer === v.name).length + valuations.filter((x) => x.valuationVendor === v.name).length },
    { key: 'status', header: 'Status', render: (v) => <StatusBadge status={v.status} /> },
  ];

  const filters: FilterDef<ValuationVendor>[] = [
    { key: 'category', label: 'Category', options: toOptions(['Real Estate & Land', 'Plant & Machinery', 'Vehicle & Chattel', 'All Assets']), accessor: (v) => v.category },
    { key: 'bb', label: 'BB Enlisted', options: [{ value: 'true', label: 'BB Enlisted' }, { value: 'false', label: 'Bank Panel Only' }], accessor: (v) => String(v.bbCompliant) },
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (v) => v.status },
  ];

  return (
    <CrudView
      collection="valuation_vendors"
      entityLabel="Valuation vendor"
      columns={columns}
      fields={VENDOR_FIELDS}
      filters={filters}
      exportName="valuation_vendor_registry"
      nameOf={(v) => v.name}
      createLabel="Add valuation vendor"
      modalSize="lg"
      defaultSort={{ key: 'code', dir: 'asc' }}
      defaults={() => ({ category: 'All Assets', bbCompliant: true, validityMonths: 36, standardFee: 25000, district: 'Dhaka', status: 'Active' })}
      rowActions={rowActions}
      deleteGuard={(v) => {
        const used = getAll('collaterals').filter((c) => c.valuer.toLowerCase() === v.name.toLowerCase()).length;
        return used ? `Referenced by ${used} collateral record(s). Deactivate instead.` : undefined;
      }}
      prepare={(v, existing) => {
        const code = String(v.code ?? '').trim().toUpperCase();
        const name = String(v.name ?? '').trim();
        if (getAll('valuation_vendors').some((x) => x.id !== existing?.id && (x.code.toUpperCase() === code || x.name.toLowerCase() === name.toLowerCase()))) {
          throw new Error('A valuation vendor with this code or name already exists.');
        }
        return { ...(v as Partial<ValuationVendor>), code, name };
      }}
    />
  );
}

/* ============================================================================
 * 4. Security Type Definition
 * ========================================================================== */
const MORTGAGE_TYPES = ['Registered Mortgage', 'Equitable Mortgage', 'Hypothecation', 'Lien', 'Pledge'];

const SECURITY_TYPE_FIELDS: FieldDef[] = [
  { name: 'code', label: 'Type code', type: 'text', required: true, placeholder: 'e.g. SEC-08', validate: (v) => (/^[A-Z0-9-]{2,16}$/.test(String(v).trim()) ? undefined : 'Use 2–16 uppercase letters, digits or hyphens') },
  { name: 'name', label: 'Security type name', type: 'text', required: true },
  { name: 'category', label: 'Asset category', type: 'select', required: true, options: toOptions(['Immovable', 'Movable', 'Financial']), format: 'status' },
  { name: 'defaultMortgageType', label: 'Default mortgage / charge type', type: 'select', required: true, options: toOptions(MORTGAGE_TYPES) },
  { name: 'defaultFsvHaircutPct', label: 'Default FSV haircut (%)', type: 'number', required: true, min: 0, max: 95, step: 1, format: 'percent', hint: 'FSV = Market Value × (100 - haircut)%' },
  { name: 'valuationValidityMonths', label: 'Valuation validity (months)', type: 'number', required: true, min: 6, max: 120, step: 1 },
  { name: 'defaultInsuranceLeadDays', label: 'Default insurance reminder lead (days)', type: 'number', required: true, min: 15, max: 180, step: 1 },
  { name: 'insuranceRequired', label: 'Insurance policy required for this security type', type: 'checkbox', format: 'boolean' },
  { name: 'description', label: 'Valuation & charge notes', type: 'textarea', span: 2 },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
];

export function SecurityTypesTab() {
  const collaterals = useCollection('collaterals');
  const rowActions = useStatusToggleAction<SecurityTypeConfig>('security_types', 'Security type', (s) => s.name);

  const columns: Column<SecurityTypeConfig>[] = [
    { key: 'code', header: 'Code', render: (s) => <span className="font-mono text-xs font-semibold text-navy-800">{s.code}</span> },
    { key: 'name', header: 'Security Type', accessor: (s) => `${s.name} ${s.defaultMortgageType}`, render: (s) => <div><div className="font-medium text-slate-800">{s.name}</div><div className="text-[11px] text-slate-500">Default charge: {s.defaultMortgageType}</div></div> },
    { key: 'category', header: 'Category', render: (s) => <StatusBadge status={s.category} /> },
    { key: 'haircut', header: 'FSV Haircut', align: 'right', accessor: (s) => s.defaultFsvHaircutPct, render: (s) => `${s.defaultFsvHaircutPct}%` },
    { key: 'validity', header: 'Val. Cycle', align: 'right', accessor: (s) => s.valuationValidityMonths, render: (s) => `${s.valuationValidityMonths} mo` },
    { key: 'ins', header: 'Insurance', accessor: (s) => (s.insuranceRequired ? 'Required' : 'Optional'), render: (s) => <StatusBadge status={s.insuranceRequired ? 'Required' : 'Optional'} /> },
    { key: 'used', header: 'Held Assets', align: 'right', accessor: (s) => collaterals.filter((c) => c.type === s.name).length },
    { key: 'status', header: 'Status', render: (s) => <StatusBadge status={s.status} /> },
  ];

  const filters: FilterDef<SecurityTypeConfig>[] = [
    { key: 'category', label: 'Category', options: toOptions(['Immovable', 'Movable', 'Financial']), accessor: (s) => s.category },
    { key: 'insuranceRequired', label: 'Insurance', options: [{ value: 'true', label: 'Required' }, { value: 'false', label: 'Optional' }], accessor: (s) => String(s.insuranceRequired) },
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (s) => s.status },
  ];

  return (
    <CrudView
      collection="security_types"
      entityLabel="Security type"
      columns={columns}
      fields={SECURITY_TYPE_FIELDS}
      filters={filters}
      exportName="security_type_definitions"
      nameOf={(s) => s.name}
      createLabel="Add security type"
      modalSize="lg"
      defaultSort={{ key: 'code', dir: 'asc' }}
      defaults={() => ({ category: 'Immovable', defaultMortgageType: 'Registered Mortgage', defaultFsvHaircutPct: 25, valuationValidityMonths: 36, insuranceRequired: true, defaultInsuranceLeadDays: 60, status: 'Active' })}
      rowActions={rowActions}
      deleteGuard={(s) => {
        const used = getAll('collaterals').filter((c) => c.type.toLowerCase() === s.name.toLowerCase()).length;
        return used ? `Used by ${used} collateral security record(s). Deactivate instead.` : undefined;
      }}
      prepare={(v, existing) => {
        const code = String(v.code ?? '').trim().toUpperCase();
        const name = String(v.name ?? '').trim();
        if (getAll('security_types').some((x) => x.id !== existing?.id && (x.code.toUpperCase() === code || x.name.toLowerCase() === name.toLowerCase()))) {
          throw new Error('A security type with this code or name already exists.');
        }
        return { ...(v as Partial<SecurityTypeConfig>), code, name, description: String(v.description ?? '') };
      }}
    />
  );
}

/* ============================================================================
 * 5. Insurance Company Registry
 * ========================================================================== */
const INSURANCE_FIELDS: FieldDef[] = [
  { name: 'code', label: 'Company code', type: 'text', required: true, placeholder: 'e.g. INS-007', validate: (v) => (/^[A-Z0-9-]{2,16}$/.test(String(v).trim()) ? undefined : 'Use 2–16 uppercase letters, digits or hyphens') },
  { name: 'name', label: 'Insurance company name', type: 'text', required: true },
  { name: 'licenseRef', label: 'IDRA license ref.', type: 'text', required: true, placeholder: 'e.g. IDRA-NONLIFE-050' },
  { name: 'claimSettlementDays', label: 'Avg. claim settlement (days)', type: 'number', required: true, min: 1, max: 180 },
  { name: 'coverageTypes', label: 'Approved coverage lines', type: 'text', required: true, span: 2, placeholder: 'e.g. Fire, Industrial All Risk, Motor, Marine' },
  { name: 'contactPerson', label: 'Corporate desk contact', type: 'text', required: true },
  { name: 'phone', label: 'Phone', type: 'tel', required: true },
  { name: 'email', label: 'Corporate desk email', type: 'email', required: true },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
];

export function InsuranceCompaniesTab() {
  const collaterals = useCollection('collaterals');
  const rowActions = useStatusToggleAction<InsuranceCompany>('insurance_companies', 'Insurance company', (i) => i.name);

  const columns: Column<InsuranceCompany>[] = [
    { key: 'code', header: 'Code', render: (i) => <span className="font-mono text-xs font-semibold text-navy-800">{i.code}</span> },
    { key: 'name', header: 'Insurance Company', accessor: (i) => `${i.name} ${i.licenseRef}`, render: (i) => <div><div className="font-medium text-slate-800">{i.name}</div><div className="text-[11px] text-slate-500">{i.licenseRef}</div></div> },
    { key: 'coverageTypes', header: 'Coverage Lines', render: (i) => <span className="line-clamp-1 max-w-[220px] text-xs">{i.coverageTypes}</span> },
    { key: 'contactPerson', header: 'Contact', render: (i) => <div className="text-xs"><div>{i.contactPerson}</div><div className="text-[11px] text-slate-500">{i.phone}</div></div> },
    { key: 'claimSettlementDays', header: 'Claim SLA', align: 'right', accessor: (i) => i.claimSettlementDays, render: (i) => `${i.claimSettlementDays}d` },
    { key: 'policies', header: 'Active Policies', align: 'right', accessor: (i) => collaterals.filter((c) => c.insuranceCompany === i.name).length },
    { key: 'status', header: 'Status', render: (i) => <StatusBadge status={i.status} /> },
  ];

  const filters: FilterDef<InsuranceCompany>[] = [
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (i) => i.status },
  ];

  return (
    <CrudView
      collection="insurance_companies"
      entityLabel="Insurance company"
      columns={columns}
      fields={INSURANCE_FIELDS}
      filters={filters}
      exportName="insurance_company_registry"
      nameOf={(i) => i.name}
      createLabel="Add insurance company"
      modalSize="lg"
      defaultSort={{ key: 'code', dir: 'asc' }}
      defaults={() => ({ claimSettlementDays: 25, status: 'Active' })}
      rowActions={rowActions}
      deleteGuard={(i) => {
        const used = getAll('collaterals').filter((c) => (c.insuranceCompany ?? '').toLowerCase() === i.name.toLowerCase()).length;
        return used ? `Referenced by ${used} insured collateral record(s). Deactivate instead.` : undefined;
      }}
      prepare={(v, existing) => {
        const code = String(v.code ?? '').trim().toUpperCase();
        const name = String(v.name ?? '').trim();
        if (getAll('insurance_companies').some((x) => x.id !== existing?.id && (x.code.toUpperCase() === code || x.name.toLowerCase() === name.toLowerCase()))) {
          throw new Error('An insurance company with this code or name already exists.');
        }
        return { ...(v as Partial<InsuranceCompany>), code, name };
      }}
    />
  );
}

/* ============================================================================
 * 6. Reschedule & Memo Templates
 * ========================================================================== */
const SAMPLE_MEMO_VARS = {
  borrowerName: 'Delta Knitwear & Spinning Ltd.',
  accountNo: '1001-802-14116',
  existingOutstanding: '৳ 1,61,61,600',
  downPaymentAmount: '৳ 24,24,240',
  downPaymentPct: 15,
  newInterestRate: 11,
  newTenureMonths: 48,
  gracePeriodMonths: 3,
  graceExpiryDate: '2027-03-02',
  graceInterestTreatment: 'Capitalised',
};

const RESCHEDULE_TEMPLATE_FIELDS: FieldDef[] = [
  { name: 'code', label: 'Template code', type: 'text', required: true, placeholder: 'e.g. RTM-RES-03', validate: (v) => (/^[A-Z0-9-]{2,16}$/.test(String(v).trim()) ? undefined : 'Use 2–16 uppercase letters, digits or hyphens') },
  { name: 'name', label: 'Template name', type: 'text', required: true },
  { name: 'proposalType', label: 'Proposal type', type: 'select', required: true, options: toOptions(['Rescheduling', 'Restructuring', 'OTS / Compromise']), format: 'status' },
  { name: 'graceInterestTreatment', label: 'Grace interest treatment', type: 'select', required: true, options: toOptions(['Capitalised', 'Deferred (Separate Ledger)', 'Payable Monthly', 'Waived / Exempt']) },
  { name: 'minDownPaymentPct', label: 'Min / default down payment (%)', type: 'number', required: true, min: 0, max: 100, step: 0.5, format: 'percent' },
  { name: 'defaultInterestRate', label: 'Default interest rate (% p.a.)', type: 'number', required: true, min: 0, max: 40, step: 0.25, format: 'percent' },
  { name: 'defaultTenureMonths', label: 'Default tenure (months)', type: 'number', required: true, min: 1, max: 180, step: 1 },
  { name: 'defaultGraceMonths', label: 'Default grace period (months)', type: 'number', required: true, min: 0, max: 36, step: 1 },
  { name: 'memoTitle', label: 'Office memo heading', type: 'text', required: true, span: 2 },
  {
    name: 'memoBodyTemplate',
    label: 'Memo narrative template',
    type: 'textarea',
    required: true,
    span: 2,
    hint: 'Variables: {{borrowerName}}, {{accountNo}}, {{existingOutstanding}}, {{downPaymentAmount}}, {{downPaymentPct}}, {{newInterestRate}}, {{newTenureMonths}}, {{gracePeriodMonths}}, {{graceExpiryDate}}, {{graceInterestTreatment}}',
  },
  { name: 'regulatoryNotes', label: 'Regulatory / BRPD reference note', type: 'textarea', required: true, span: 2 },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
];

export function RescheduleTemplatesTab() {
  const proposals = useCollection('restructurings');
  const rowActions = useStatusToggleAction<RescheduleTemplate>('reschedule_templates', 'Reschedule template', (t) => t.name);

  const columns: Column<RescheduleTemplate>[] = [
    { key: 'code', header: 'Code', render: (t) => <span className="font-mono text-xs font-semibold text-navy-800">{t.code}</span> },
    { key: 'name', header: 'Template', accessor: (t) => `${t.name} ${t.memoTitle}`, render: (t) => <div><div className="font-medium text-slate-800">{t.name}</div><div className="line-clamp-1 max-w-xs text-[11px] text-slate-500">{t.memoTitle}</div></div> },
    { key: 'proposalType', header: 'Proposal Type', render: (t) => <StatusBadge status={t.proposalType} /> },
    { key: 'terms', header: 'Default Terms', accessor: (t) => t.defaultTenureMonths, render: (t) => <span className="text-xs">DP {t.minDownPaymentPct}% · {t.defaultInterestRate}% · {t.defaultTenureMonths}m · Grace {t.defaultGraceMonths}m</span> },
    { key: 'used', header: 'Proposals', align: 'right', accessor: (t) => proposals.filter((p) => p.templateId === t.id).length },
    { key: 'status', header: 'Status', render: (t) => <StatusBadge status={t.status} /> },
  ];

  const filters: FilterDef<RescheduleTemplate>[] = [
    { key: 'proposalType', label: 'Proposal Type', options: toOptions(['Rescheduling', 'Restructuring', 'OTS / Compromise']), accessor: (t) => t.proposalType },
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (t) => t.status },
  ];

  return (
    <CrudView
      collection="reschedule_templates"
      entityLabel="Reschedule & memo template"
      columns={columns}
      fields={RESCHEDULE_TEMPLATE_FIELDS}
      filters={filters}
      exportName="reschedule_memo_templates"
      nameOf={(t) => t.name}
      createLabel="Add template"
      modalSize="xl"
      defaultSort={{ key: 'code', dir: 'asc' }}
      defaults={() => ({
        proposalType: 'Rescheduling',
        graceInterestTreatment: 'Capitalised',
        minDownPaymentPct: 10,
        defaultInterestRate: 11,
        defaultTenureMonths: 48,
        defaultGraceMonths: 3,
        memoTitle: 'OFFICE CREDIT MEMORANDUM — LOAN RESCHEDULING PROPOSAL (SIMULATED)',
        memoBodyTemplate:
          'Management is requested to consider the proposal for {{borrowerName}} (A/C {{accountNo}}, Outstanding {{existingOutstanding}}) with {{downPaymentPct}}% down payment ({{downPaymentAmount}}), {{newTenureMonths}} months @ {{newInterestRate}}% p.a. and {{gracePeriodMonths}} months grace ({{graceInterestTreatment}}).',
        regulatoryNotes: 'Subject to BRPD Circular norms (Simulated Prototype Template).',
        status: 'Active',
      })}
      rowActions={rowActions}
      deleteGuard={(t) => {
        const used = getAll('restructurings').filter((p) => p.templateId === t.id).length;
        return used ? `Linked to ${used} restructuring/OTS proposal(s). Deactivate instead.` : undefined;
      }}
      prepare={(v, existing) => {
        const code = String(v.code ?? '').trim().toUpperCase();
        const name = String(v.name ?? '').trim();
        if (getAll('reschedule_templates').some((x) => x.id !== existing?.id && (x.code.toUpperCase() === code || x.name.toLowerCase() === name.toLowerCase()))) {
          throw new Error('A template with this code or name already exists.');
        }
        return { ...(v as Partial<RescheduleTemplate>), code, name };
      }}
      renderDetail={(t) => (
        <section>
          <h4 className="section-title mb-2">Sample Office Memo Preview (Simulated)</h4>
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <div className="font-bold text-navy-900">{t.memoTitle}</div>
            <p className="leading-relaxed whitespace-pre-line">{renderTemplate(t.memoBodyTemplate, SAMPLE_MEMO_VARS)}</p>
            <div className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
              {t.regulatoryNotes}
            </div>
          </div>
        </section>
      )}
    />
  );
}
