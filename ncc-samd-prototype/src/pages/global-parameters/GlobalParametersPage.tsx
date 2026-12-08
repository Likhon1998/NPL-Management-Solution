import { Building2, CalendarDays, FileText, Landmark, ListTree, Newspaper, Scale, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import type { Holiday, Lookup, Parameter } from '../../types';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { StatusBadge } from '../../components/common/StatusBadge';
import { StatCard } from '../../components/common/StatCard';
import { Banner } from '../../components/rm/ui';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { useCollection } from '../../hooks/useData';
import { getAll } from '../../services/storage';
import { formatDate, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import {
  InsuranceCompaniesTab,
  LawChambersTab,
  NewspapersTab,
  RescheduleTemplatesTab,
  SecurityTypesTab,
  ValuationVendorsTab,
} from './RegistryTabs';

const PROTECTED_PREFIXES = ['CLS_', 'PROV_', 'SEC_', 'PTP_', 'VISIT_', 'RESTR_', 'SETTLE_', 'WO_', 'COMM_', 'COL_', 'LEG_'];
const DATA_TYPES: Parameter['dataType'][] = ['number', 'text', 'boolean', 'percent'];
const LOOKUP_TYPES = ['Loan Product', 'Collateral Type', 'Court', 'Payment Mode', 'Document Category', 'Zone'];

const paramFields: FieldDef[] = [
  { name: 'code', label: 'Parameter code', type: 'text', required: true, placeholder: 'e.g. WO_MIN_DPD', disabled: (_v, isEdit) => isEdit, hint: 'Upper-case letters, digits and underscores. Cannot change after creation.', validate: (v) => (/^[A-Z][A-Z0-9_]{2,40}$/.test(String(v)) ? undefined : 'Use UPPER_SNAKE_CASE (3–41 characters)') },
  { name: 'category', label: 'Category', type: 'text', required: true },
  { name: 'name', label: 'Parameter name', type: 'text', required: true, span: 2 },
  { name: 'dataType', label: 'Data type', type: 'select', required: true, options: toOptions(DATA_TYPES) },
  {
    name: 'value',
    label: 'Value',
    type: 'text',
    required: true,
    validate: (v, all) => {
      const s = String(v).trim();
      if ((all.dataType === 'number' || all.dataType === 'percent') && (s === '' || Number.isNaN(Number(s)))) return 'Enter a numeric value';
      if (all.dataType === 'percent' && (Number(s) < 0 || Number(s) > 100)) return 'Percent must be between 0 and 100';
      if (all.dataType === 'boolean' && s !== 'true' && s !== 'false') return 'Use true or false';
      return undefined;
    },
  },
  { name: 'effectiveFrom', label: 'Effective from', type: 'date', required: true },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
  { name: 'description', label: 'Description', type: 'textarea', span: 2 },
];

function ParametersTab() {
  const params = useCollection('parameters');
  const categories = [...new Set(params.map((p) => p.category))].sort();
  const columns: Column<Parameter>[] = [
    { key: 'code', header: 'Code', render: (p) => <span className="font-mono text-xs font-semibold text-navy-800">{p.code}</span> },
    { key: 'name', header: 'Parameter', render: (p) => <div><div className="text-slate-800">{p.name}</div><div className="line-clamp-1 max-w-sm text-[11px] text-slate-500">{p.description}</div></div>, accessor: (p) => `${p.name} ${p.description}` },
    { key: 'category', header: 'Category' },
    { key: 'value', header: 'Value', render: (p) => <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">{p.value}{p.dataType === 'percent' ? '%' : ''}</span>, accessor: (p) => p.value },
    { key: 'effectiveFrom', header: 'Effective', accessor: (p) => p.effectiveFrom, render: (p) => formatDate(p.effectiveFrom) },
    { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
  ];
  const filters: FilterDef<Parameter>[] = [
    { key: 'category', label: 'Category', options: toOptions(categories), accessor: (p) => p.category },
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (p) => p.status },
  ];
  return (
    <CrudView
      collection="parameters"
      entityLabel="Parameter"
      columns={columns}
      fields={paramFields}
      filters={filters}
      exportName="global_parameters"
      nameOf={(p) => p.code}
      createLabel="Add parameter"
      modalSize="lg"
      defaultSort={{ key: 'category', dir: 'asc' }}
      defaults={() => ({ dataType: 'number', status: 'Active', effectiveFrom: todayISO() })}
      deleteGuard={(p) => (PROTECTED_PREFIXES.some((x) => p.code.startsWith(x)) ? 'System parameter used by business rules – set it to Inactive instead of deleting.' : undefined)}
      prepare={(v, existing) => {
        const code = String(v.code ?? existing?.code);
        if (!existing && getAll('parameters').some((p) => p.code === code)) throw new Error(`Parameter code ${code} already exists.`);
        return { ...(v as Partial<Parameter>), code, description: String(v.description ?? ''), value: String(v.value).trim() };
      }}
    />
  );
}

function LookupsTab() {
  const columns: Column<Lookup>[] = [
    { key: 'type', header: 'Lookup type' },
    { key: 'code', header: 'Code', render: (l) => <span className="font-mono text-xs">{l.code}</span> },
    { key: 'label', header: 'Label' },
    { key: 'status', header: 'Status', render: (l) => <StatusBadge status={l.status} /> },
  ];
  const fields: FieldDef[] = [
    { name: 'type', label: 'Lookup type', type: 'select', required: true, options: toOptions(LOOKUP_TYPES) },
    { name: 'code', label: 'Code', type: 'text', required: true },
    { name: 'label', label: 'Display label', type: 'text', required: true, span: 2 },
    { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
  ];
  return (
    <CrudView
      collection="lookups"
      entityLabel="Lookup"
      columns={columns}
      fields={fields}
      filters={[{ key: 'type', label: 'Type', options: toOptions(LOOKUP_TYPES), accessor: (l) => l.type }, { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (l) => l.status }]}
      exportName="lookups"
      nameOf={(l) => `${l.type}: ${l.label}`}
      createLabel="Add lookup value"
      defaultSort={{ key: 'type', dir: 'asc' }}
      defaults={() => ({ status: 'Active' })}
      prepare={(v, existing) => {
        if (getAll('lookups').some((l) => l.id !== existing?.id && l.type === v.type && l.code === v.code)) throw new Error('This code already exists for the selected lookup type.');
        return v as Partial<Lookup>;
      }}
    />
  );
}

function HolidaysTab() {
  const today = todayISO();
  const columns: Column<Holiday>[] = [
    { key: 'date', header: 'Date', accessor: (h) => h.date, render: (h) => <span className={h.date >= today ? 'font-medium text-navy-800' : 'text-slate-500'}>{formatDate(h.date)}</span> },
    { key: 'day', header: 'Day', accessor: (h) => new Date(`${h.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long' }) },
    { key: 'name', header: 'Holiday' },
    { key: 'type', header: 'Type', render: (h) => <StatusBadge status={h.type} /> },
    { key: 'upcoming', header: 'When', accessor: (h) => (h.date >= today ? 'Upcoming' : 'Past'), render: (h) => (h.date >= today ? <span className="text-emerald-600">Upcoming</span> : <span className="text-slate-400">Past</span>) },
  ];
  const fields: FieldDef[] = [
    { name: 'date', label: 'Date', type: 'date', required: true, format: 'date' },
    { name: 'type', label: 'Type', type: 'select', required: true, options: toOptions(['Public', 'Bank', 'Optional']), format: 'status' },
    { name: 'name', label: 'Holiday name', type: 'text', required: true, span: 2 },
  ];
  return (
    <CrudView
      collection="holidays"
      entityLabel="Holiday"
      columns={columns}
      fields={fields}
      filters={[{ key: 'type', label: 'Type', options: toOptions(['Public', 'Bank', 'Optional']), accessor: (h) => h.type }, { key: 'when', label: 'Period', options: [{ value: 'Upcoming', label: 'Upcoming' }, { value: 'Past', label: 'Past' }], accessor: (h) => (h.date >= today ? 'Upcoming' : 'Past') }]}
      exportName="holiday_calendar"
      nameOf={(h) => `${h.name} (${formatDate(h.date)})`}
      createLabel="Add holiday"
      defaultSort={{ key: 'date', dir: 'asc' }}
      defaults={() => ({ type: 'Public', date: today })}
      prepare={(v, existing) => {
        if (getAll('holidays').some((h) => h.id !== existing?.id && h.date === v.date)) throw new Error('A holiday is already defined on this date.');
        return v as Partial<Holiday>;
      }}
    />
  );
}

export function GlobalParametersPage() {
  const lawChambers = useCollection('law_chambers');
  const newspapers = useCollection('newspapers');
  const valuationVendors = useCollection('valuation_vendors');
  const securityTypes = useCollection('security_types');
  const insuranceCompanies = useCollection('insurance_companies');
  const rescheduleTemplates = useCollection('reschedule_templates');
  const params = useCollection('parameters');
  const lookups = useCollection('lookups');
  const holidays = useCollection('holidays');

  return (
    <ModulePage moduleKey="global-parameters">
      <Banner tone="info" className="mb-4" title="Global Master Registries & System Parameter Control">
        Active records configured in Law Chambers, Newspapers, Valuation Vendors, Security Types, Insurance Companies, and Reschedule &amp; Memo Templates automatically populate dropdown selections in Legal Management (Module 5), Customer Collateral Security (Module 10), and Rescheduling &amp; Restructuring (Module 11).
      </Banner>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Law Chambers" value={lawChambers.filter((c) => c.status === 'Active').length} hint={`${lawChambers.length} total`} icon={Scale} accent="navy" />
        <StatCard label="Newspapers" value={newspapers.filter((n) => n.status === 'Active').length} hint={`${newspapers.length} total`} icon={Newspaper} accent="sky" />
        <StatCard label="Valuation Vendors" value={valuationVendors.filter((v) => v.status === 'Active').length} hint={`${valuationVendors.filter((v) => v.bbCompliant).length} BB enlisted`} icon={Landmark} accent="emerald" />
        <StatCard label="Security Types" value={securityTypes.filter((s) => s.status === 'Active').length} hint={`${securityTypes.length} defined`} icon={Building2} accent="violet" />
        <StatCard label="Insurance Cos." value={insuranceCompanies.filter((i) => i.status === 'Active').length} hint={`${insuranceCompanies.length} registered`} icon={ShieldCheck} accent="amber" />
        <StatCard label="Memo Templates" value={rescheduleTemplates.filter((t) => t.status === 'Active').length} hint={`${rescheduleTemplates.length} templates`} icon={FileText} accent="navy" />
      </div>
      <TabbedPanels
        tabs={[
          { key: 'law-chambers', label: 'Law Chamber Registry', icon: Scale, count: lawChambers.length },
          { key: 'newspapers', label: 'Newspaper Registry', icon: Newspaper, count: newspapers.length },
          { key: 'valuation-vendors', label: 'Valuation Vendor Registry', icon: Landmark, count: valuationVendors.length },
          { key: 'security-types', label: 'Security Type Definition', icon: Building2, count: securityTypes.length },
          { key: 'insurance-companies', label: 'Insurance Company Registry', icon: ShieldCheck, count: insuranceCompanies.length },
          { key: 'reschedule-templates', label: 'Reschedule & Memo Templates', icon: FileText, count: rescheduleTemplates.length },
          { key: 'parameters', label: 'System Parameters', icon: SlidersHorizontal, count: params.length },
          { key: 'lookups', label: 'Lookup Tables', icon: ListTree, count: lookups.length },
          { key: 'holidays', label: 'Holiday Calendar', icon: CalendarDays, count: holidays.length },
        ]}
        panels={{
          'law-chambers': <LawChambersTab />,
          newspapers: <NewspapersTab />,
          'valuation-vendors': <ValuationVendorsTab />,
          'security-types': <SecurityTypesTab />,
          'insurance-companies': <InsuranceCompaniesTab />,
          'reschedule-templates': <RescheduleTemplatesTab />,
          parameters: <ParametersTab />,
          lookups: <LookupsTab />,
          holidays: <HolidaysTab />,
        }}
      />
    </ModulePage>
  );
}
