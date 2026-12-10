import type { Customer } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useRefs } from '../../hooks/useData';
import { useVisibleLoans } from '../../hooks/useDataScope';
import { formatBDT } from '../../utils/format';
import { branchOptions, toOptions } from '../../utils/options';
import { assignedRmAnyFilter } from '../../utils/rmFilter';

const DIVISIONS = ['Dhaka', 'Chattogram', 'Khulna', 'Rajshahi', 'Sylhet', 'Barishal', 'Rangpur', 'Mymensingh'];
const BUSINESS_TYPES = ['Textile & Garments', 'Steel & Metal', 'Agro Processing', 'Poultry & Dairy', 'Pharmaceuticals', 'Ceramics', 'Construction', 'Wholesale Trading', 'Jute', 'Leather', 'Fisheries', 'Transport', 'Real Estate', 'Printing & Packaging', 'Food Grain', 'Other'];

const BORROWER_TYPES = ['Corporate', 'SME', 'Retail', 'Cards'];

const fields: FieldDef[] = [
  { name: 'cif', label: 'CIF no.', type: 'text', required: true, placeholder: 'CIF-1000123' },
  { name: 'borrowerType', label: 'Borrower type', type: 'select', required: true, options: toOptions(BORROWER_TYPES) },
  { name: 'retailType', label: 'Retail type', type: 'select', options: toOptions(['Home', 'Car', 'Personal']), hidden: (v) => v.borrowerType !== 'Retail', required: false, validate: (v, all) => (all.borrowerType === 'Retail' && !v ? 'Select Home, Car or Personal for a retail borrower' : undefined) },
  { name: 'contactPerson', label: 'Contact person', type: 'text', hidden: (v) => v.borrowerType !== 'Corporate' && v.borrowerType !== 'SME' },
  { name: 'name', label: 'Borrower name', type: 'text', required: true },
  { name: 'businessName', label: 'Business / company name', type: 'text', required: true },
  { name: 'businessType', label: 'Business type', type: 'select', required: true, options: toOptions(BUSINESS_TYPES) },
  { name: 'riskGrade', label: 'Risk grade', type: 'select', required: true, options: toOptions(['Low', 'Medium', 'High', 'Critical']), format: 'status' },
  { name: 'nid', label: 'NID (fictional)', type: 'text', required: true, placeholder: 'NID-12345678' },
  { name: 'tin', label: 'TIN (fictional)', type: 'text', placeholder: 'TIN-123456' },
  { name: 'phone', label: 'Mobile', type: 'tel', required: true, placeholder: '01712345678' },
  { name: 'email', label: 'Email', type: 'email', placeholder: 'name@mail.test' },
  { name: 'address', label: 'Address', type: 'text', required: true, span: 2 },
  { name: 'district', label: 'District', type: 'text', required: true },
  { name: 'division', label: 'Division', type: 'select', required: true, options: toOptions(DIVISIONS) },
  { name: 'branchId', label: 'Home branch', type: 'select', required: true, options: branchOptions },
];

export function CustomersTab() {
  const refs = useRefs();
  const loans = useVisibleLoans();

  const columns: Column<Customer>[] = [
    { key: 'name', header: 'Borrower', width: '11rem', render: (c) => <div className="min-w-0"><div className="truncate font-medium text-slate-800">{c.name}</div><div className="truncate text-[11px] text-slate-500">{c.businessName}</div></div>, accessor: (c) => `${c.name} ${c.businessName}` },
    { key: 'cif', header: 'CIF', width: '5.5rem', render: (c) => <span className="truncate font-mono text-[11px]">{c.cif}</span> },
    { key: 'borrowerType', header: 'Type', width: '6.5rem', accessor: (c) => `${c.borrowerType}${c.retailType ? ` · ${c.retailType}` : ''}`, render: (c) => <span className="truncate text-[11px]">{`${c.borrowerType}${c.retailType ? ` · ${c.retailType}` : ''}`}</span> },
    { key: 'businessType', header: 'Business type', width: '8rem', render: (c) => <span className="truncate text-[11px]">{c.businessType}</span> },
    { key: 'district', header: 'District', width: '7rem', render: (c) => <span className="truncate">{c.district}</span> },
    { key: 'branch', header: 'Branch', width: '7.5rem', accessor: (c) => refs.branchName(c.branchId), render: (c) => <span className="truncate text-[11px]">{refs.branchName(c.branchId)}</span> },
    { key: 'phone', header: 'Mobile', width: '7rem', render: (c) => <span className="truncate tabular-nums">{c.phone}</span> },
    { key: 'loans', header: 'Loans', width: '4.25rem', align: 'right', accessor: (c) => loans.filter((l) => l.customerId === c.id).length },
    { key: 'exposure', header: 'Outstanding', width: '7.5rem', align: 'right', accessor: (c) => loans.filter((l) => l.customerId === c.id).reduce((s, l) => s + l.outstanding, 0), render: (c) => formatBDT(loans.filter((l) => l.customerId === c.id).reduce((s, l) => s + l.outstanding, 0)) },
    { key: 'riskGrade', header: 'Risk', width: '5.5rem', render: (c) => <StatusBadge status={c.riskGrade} /> },
  ];

  const filters: FilterDef<Customer>[] = [
    { key: 'btype', label: 'Borrower type', options: toOptions(BORROWER_TYPES), accessor: (c) => c.borrowerType },
    { key: 'risk', label: 'Risk grade', options: toOptions(['Low', 'Medium', 'High', 'Critical']), accessor: (c) => c.riskGrade },
    { key: 'division', label: 'Division', options: toOptions(DIVISIONS), accessor: (c) => c.division },
    { key: 'type', label: 'Business type', options: toOptions(BUSINESS_TYPES), accessor: (c) => c.businessType },
    assignedRmAnyFilter(refs.rms.values(), (c) => loans.filter((l) => l.customerId === c.id).map((l) => l.rmId)),
  ];

  return (
    <CrudView
      collection="customers"
      entityLabel="Customer"
      columns={columns}
      fields={fields}
      filters={filters}
      exportName="customers"
      nameOf={(c) => c.name}
      detailSubtitle={(c) => c.businessName}
      modalSize="lg"
      defaults={() => ({ riskGrade: 'Medium', borrowerType: 'SME' })}
      prepare={(v) => ({ ...(v as Partial<Customer>), retailType: v.borrowerType === 'Retail' ? (v.retailType as Customer['retailType']) : undefined, contactPerson: v.borrowerType === 'Corporate' || v.borrowerType === 'SME' ? (v.contactPerson as string) : undefined })}
      deleteGuard={(c) => {
        const n = loans.filter((l) => l.customerId === c.id).length;
        return n ? `Customer has ${n} loan account(s). Remove or reassign them first.` : undefined;
      }}
      renderDetail={(c) => {
        const mine = loans.filter((l) => l.customerId === c.id);
        return (
          <section>
            <h4 className="section-title mb-2">Loan accounts ({mine.length})</h4>
            {mine.length === 0 ? <p className="text-xs text-slate-400">No loans linked.</p> : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {mine.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <div><div className="font-medium text-navy-800">{l.accountNo}</div><div className="text-slate-500">{l.product} · {l.dpd} DPD</div></div>
                    <div className="text-right"><div className="font-medium text-slate-800">{formatBDT(l.outstanding)}</div><StatusBadge status={l.classification} /></div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      }}
    />
  );
}
