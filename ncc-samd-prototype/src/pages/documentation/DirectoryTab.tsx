import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Building2, FileWarning, Network, ShieldAlert, Users } from 'lucide-react';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { KpiGrid } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useDataScope, useVisibleCustomers, useVisibleLoans } from '../../hooks/useDataScope';
import { filterByLoanId } from '../../services/dataScope';
import { borrowerDirectory, type BorrowerRow } from '../../services/infoEngine';
import { CLASSIFICATIONS } from '../../utils/classification';
import { formatBDT, formatBDTCompact, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { assignedRmAnyFilter } from '../../utils/rmFilter';

type Row = BorrowerRow & { id: string };

export function DirectoryTab() {
  const nav = useNavigate();
  const refs = useRefs();
  const scope = useDataScope();
  const customers = useVisibleCustomers();
  const loans = useVisibleLoans();
  const documentsRaw = useCollection('documents');
  const documents = scope.locked
    ? documentsRaw.filter((d) => (d.loanId ? scope.loanIds!.has(d.loanId) : d.customerId ? scope.customerIds!.has(d.customerId) : false))
    : documentsRaw;
  const cases = filterByLoanId(useCollection('legal_cases'), scope);
  const guarantors = useCollection('guarantors').filter((g) => !scope.locked || scope.customerIds!.has(g.customerId));
  const rows: Row[] = useMemo(() => borrowerDirectory({ customers, loans, documents, cases, guarantors }, todayISO()).map((r) => ({ ...r, id: r.customer.id })), [customers, loans, documents, cases, guarantors]);
  const groups = [...new Set(customers.map((c) => c.groupName).filter(Boolean) as string[])];

  const columns: Column<Row>[] = [
    { key: 'name', header: 'Borrower', accessor: (r) => `${r.customer.name} ${r.customer.cif} ${r.customer.businessName}`, render: (r) => <div><div className="font-semibold text-navy-800">{r.customer.name}</div><div className="text-[11px] text-slate-500">{r.customer.cif} · {r.customer.businessName}</div></div> },
    { key: 'type', header: 'Segment', accessor: (r) => r.customer.borrowerType },
    { key: 'branch', header: 'Branch', accessor: (r) => refs.branchName(r.customer.branchId), render: (r) => <span className="text-xs">{refs.branchName(r.customer.branchId)}</span> },
    { key: 'assignedRm', header: 'RM', accessor: (r) => [...new Set(r.loans.map((l) => (l.rmId ? refs.rmName(l.rmId) : 'Unassigned')))].join(', '), render: (r) => <span className="text-[11px]">{[...new Set(r.loans.map((l) => (l.rmId ? refs.rmName(l.rmId) : 'Unassigned')))].join(', ') || '—'}</span> },
    { key: 'group', header: 'Borrower group', accessor: (r) => r.customer.groupName ?? '', render: (r) => (r.customer.groupName ? <div className="text-xs"><div className="font-medium">{r.customer.groupName}</div><div className="text-slate-500">Group exposure {formatBDTCompact(r.groupExposure)}</div></div> : <span className="text-slate-400">—</span>) },
    { key: 'loans', header: 'Live loans', align: 'right', accessor: (r) => r.liveLoans, render: (r) => `${r.liveLoans} / ${r.loans.length}` },
    { key: 'out', header: 'Outstanding', align: 'right', accessor: (r) => r.outstanding, render: (r) => formatBDT(r.outstanding) },
    { key: 'dpd', header: 'Max DPD', align: 'right', accessor: (r) => r.maxDpd },
    { key: 'class', header: 'Worst class', accessor: (r) => r.worstClass, render: (r) => <StatusBadge status={r.worstClass} /> },
    { key: 'kyc', header: 'KYC', accessor: (r) => r.customer.kycStatus ?? '', render: (r) => <StatusBadge status={r.customer.kycStatus} /> },
    { key: 'docs', header: 'Documents', align: 'right', accessor: (r) => r.docCount, render: (r) => <span>{r.docCount}{r.expiredDocs > 0 && <span className="ml-1 rounded bg-red-50 px-1 text-[10px] font-semibold text-red-700">{r.expiredDocs} expired</span>}{r.expiringDocs > 0 && <span className="ml-1 rounded bg-amber-50 px-1 text-[10px] font-semibold text-amber-700">{r.expiringDocs} due</span>}</span> },
    { key: 'cases', header: 'Open cases', align: 'right', accessor: (r) => r.openCases },
    { key: 'gua', header: 'Guarantors', align: 'right', accessor: (r) => r.guarantors },
  ];
  const filters: FilterDef<Row>[] = [
    { key: 'type', label: 'Segment', options: toOptions(['Corporate', 'SME', 'Retail', 'Credit Card']), accessor: (r) => r.customer.borrowerType },
    { key: 'class', label: 'Class', options: toOptions(CLASSIFICATIONS), accessor: (r) => r.worstClass },
    { key: 'kyc', label: 'KYC', options: toOptions(['Verified', 'Pending Review', 'Expired', 'Incomplete']), accessor: (r) => r.customer.kycStatus },
    { key: 'branch', label: 'Branch', options: customers.length ? [...new Map(customers.map((c) => [c.branchId, refs.branchName(c.branchId)])).entries()].map(([value, label]) => ({ value, label })) : [], accessor: (r) => r.customer.branchId },
    { key: 'group', label: 'Group', options: toOptions(groups), accessor: (r) => r.customer.groupName },
    { key: 'case', label: 'Legal case', options: toOptions(['Open case']), accessor: (r) => (r.openCases ? 'Open case' : undefined) },
    { key: 'docs', label: 'Documents', options: toOptions(['Expired', 'Expiring soon']), accessor: (r) => (r.expiredDocs ? 'Expired' : r.expiringDocs ? 'Expiring soon' : undefined) },
    { key: 'director', label: 'Related party', options: toOptions(['Director related']), accessor: (r) => (r.customer.isDirectorRelated ? 'Director related' : undefined) },
    assignedRmAnyFilter(refs.rms.values(), (r) => r.loans.map((l) => l.rmId)),
  ];

  return (
    <div className="space-y-4">
      <KpiGrid cols={5}>
        <StatCard label="Borrowers" value={rows.length} hint={`${rows.filter((r) => r.liveLoans > 0).length} with live loans`} icon={Users} accent="navy" />
        <StatCard label="Borrower groups" value={groups.length} hint={`${rows.filter((r) => r.customer.groupId).length} members`} icon={Network} accent="violet" />
        <StatCard label="KYC not verified" value={rows.filter((r) => r.customer.kycStatus !== 'Verified').length} icon={ShieldAlert} accent="amber" />
        <StatCard label="With expired documents" value={rows.filter((r) => r.expiredDocs > 0).length} icon={FileWarning} accent="red" />
        <StatCard label="Under litigation" value={rows.filter((r) => r.openCases > 0).length} icon={Building2} accent="emerald" />
      </KpiGrid>
      <DataTable<Row>
        data={rows}
        columns={columns}
        filters={filters}
        onRowClick={(r) => nav(`/documentation/borrowers/${r.customer.id}`)}
        exportName="borrower_directory"
        exportModule="Information Management & Documentation"
        searchPlaceholder="Search name, CIF, business, NID, TIN, phone…"
        searchText={(r) => `${r.customer.name} ${r.customer.cif} ${r.customer.businessName} ${r.customer.nid} ${r.customer.tin} ${r.customer.phone} ${r.customer.groupName ?? ''} ${r.loans.map((l) => l.accountNo).join(' ')}`}
        defaultSort={{ key: 'out', dir: 'desc' }}
        rowClassName={(r) => (r.expiredDocs > 0 ? 'bg-red-50/30' : undefined)}
        emptyTitle="No borrowers match"
      />
      <p className="flex items-center gap-1.5 text-[11px] text-slate-500"><AlertTriangle size={12} /> Click a borrower to open the profile and the 360° view.</p>
    </div>
  );
}
