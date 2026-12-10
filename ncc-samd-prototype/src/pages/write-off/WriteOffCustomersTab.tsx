import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Banknote, Eye, PhoneCall, Receipt } from 'lucide-react';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useCollection } from '../../hooks/useData';
import { buildWriteOffCustomerRows, type WriteOffCustomerRow } from '../../services/writeOffEngine';
import { formatBDT, formatDate } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';
import { resolveSubProduct, subProductFilterOptions } from '../../utils/subProduct';

const STATUSES = ['Written Off', 'Approved', 'Under Review', 'Proposed', 'Rejected'];

export function WriteOffCustomersTab({
  onOpenTab,
}: {
  onOpenTab: (tab: string) => void;
}) {
  const writeOffs = useCollection('write_offs');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const branches = useCollection('branches');
  const rms = useCollection('rms');
  const recoveries = useCollection('recoveries');
  const expenses = useCollection('write_off_expenses');
  const followUps = useCollection('write_off_followups');
  const navigate = useNavigate();

  const rows = useMemo(
    () =>
      buildWriteOffCustomerRows(
        writeOffs,
        loans,
        customers,
        branches,
        rms,
        recoveries,
        expenses,
        followUps,
      ).map((r) => ({ ...r, id: r.writeOff.id })),
    [writeOffs, loans, customers, branches, rms, recoveries, expenses, followUps],
  );

  type Row = WriteOffCustomerRow & { id: string };

  const columns: Column<Row>[] = [
    {
      key: 'account',
      header: 'Customer / Loan Account',
      accessor: (r) => `${r.loan.accountNo} ${r.customer?.name ?? ''} ${r.customer?.cif ?? ''} ${r.writeOff.id}`,
      render: (r) => (
        <div>
          <div className="font-medium text-navy-800">{r.customer?.name ?? '—'}</div>
          <div className="text-[11px] text-slate-500">
            {r.loan.accountNo} · {r.customer?.cif ?? '—'} · {r.writeOff.id}
          </div>
        </div>
      ),
    },
    {
      key: 'branch',
      header: 'Branch / Product',
      accessor: (r) => `${r.branch?.name ?? ''} ${r.loan.product}`,
      render: (r) => (
        <div>
          <div className="text-xs text-slate-700">{r.branch?.name ?? '—'}</div>
          <div className="text-[11px] text-slate-500">{r.loan.product}</div>
        </div>
      ),
    },
    {
      key: 'writtenOffAmount',
      header: 'Written-Off',
      align: 'right',
      accessor: (r) => r.writtenOffAmount,
      render: (r) => formatBDT(r.writtenOffAmount),
    },
    {
      key: 'recovered',
      header: 'Recovered',
      align: 'right',
      accessor: (r) => r.recovered,
      render: (r) => (
        <div className="text-right">
          <div className="font-medium text-emerald-700">{formatBDT(r.recovered)}</div>
          <div className="text-[11px] text-slate-400">{r.recoveryRatePct}%</div>
        </div>
      ),
    },
    {
      key: 'remaining',
      header: 'Remaining',
      align: 'right',
      accessor: (r) => r.remaining,
      render: (r) => formatBDT(r.remaining),
    },
    {
      key: 'expenses',
      header: 'Expenses',
      align: 'right',
      accessor: (r) => r.expenses,
      render: (r) => formatBDT(r.expenses),
    },
    {
      key: 'followUpCount',
      header: 'Follow-ups',
      align: 'right',
      accessor: (r) => r.followUpCount,
      render: (r) => (
        <div className="text-right text-xs">
          <div>{r.followUpCount}</div>
          {r.lastFollowUpDate && <div className="text-[10px] text-slate-400">{formatDate(r.lastFollowUpDate)}</div>}
        </div>
      ),
    },
    {
      key: 'assignedRm',
      header: 'RM',
      accessor: (r) => r.rm?.name ?? '',
      render: (r) => <span className="text-[11px]">{r.rm?.name ?? 'Unassigned'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (r) => r.writeOff.status,
      render: (r) => <StatusBadge status={r.writeOff.status} />,
    },
  ];

  const filters: FilterDef<Row>[] = [
    { key: 'status', label: 'Status', options: toOptions(STATUSES), accessor: (r) => r.writeOff.status },
    {
      key: 'branch',
      label: 'Branch',
      options: branches.map((b) => ({ value: b.id, label: b.name })),
      accessor: (r) => r.loan.branchId,
    },
    {
      key: 'product',
      label: 'Loan Product',
      options: [...new Set(rows.map((r) => r.loan.product))].map((p) => ({ value: p, label: p })),
      accessor: (r) => r.loan.product,
    },
    {
      key: 'subProduct',
      label: 'Sub-product',
      options: subProductFilterOptions(rows.map((r) => r.loan)),
      accessor: (r) => resolveSubProduct(r.loan),
    },
    assignedRmFilter(rms, (r) => r.loan.rmId),
  ];

  return (
    <DataTable<Row>
      data={rows}
      columns={columns}
      filters={filters}
      initialFilters={{ status: 'Written Off' }}
      exportName="write_off_customer_list"
      exportModule="Write-Off Management"
      searchPlaceholder="Search by customer, CIF, loan account or write-off ID…"
      defaultSort={{ key: 'writtenOffAmount', dir: 'desc' }}
      onRowClick={(r) => navigate(`/write-off/customers/${r.writeOff.id}`)}
      toolbar={
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary btn-sm" onClick={() => onOpenTab('payments')}>
            <Banknote size={14} /> Payment entry
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => onOpenTab('proposals')}>
            New proposal
          </button>
        </div>
      }
      actions={(r) => (
        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => navigate(`/write-off/customers/${r.writeOff.id}`)}
          >
            <Eye size={13} /> Profile
          </button>
          <button
            className="btn-icon"
            title="Expenses"
            onClick={() => navigate(`/write-off/customers/${r.writeOff.id}?section=expenses`)}
          >
            <Receipt size={15} />
          </button>
          <button
            className="btn-icon"
            title="Follow-ups"
            onClick={() => navigate(`/write-off/customers/${r.writeOff.id}?section=followups`)}
          >
            <PhoneCall size={15} />
          </button>
        </div>
      )}
    />
  );
}
