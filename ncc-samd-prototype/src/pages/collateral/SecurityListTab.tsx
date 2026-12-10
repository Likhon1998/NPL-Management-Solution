import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, Gavel, Hammer, LockOpen, Pencil, Plus, RefreshCw, Undo2 } from 'lucide-react';
import type { Collateral } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/modals/Modal';
import { useCollection, useRefs } from '../../hooks/useData';
import { assignedRmFilter } from '../../utils/rmFilter';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { getParamNumber, isLiveLoan } from '../../services/derived';
import { buildSecurityRows, INSURANCE_STATUSES, type SecurityRow } from '../../services/collateralEngine';
import { updateRecord } from '../../services/repository';
import { formatBDT, formatDate, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { SecurityForm } from './SecurityForm';

export function SecurityListTab({ onOpenTab }: { onOpenTab: (tab: string) => void }) {
  const collaterals = useCollection('collaterals');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const valuations = useCollection('collateral_valuations');
  const refs = useRefs();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();
  const stepBack = useStepBack();

  const [editing, setEditing] = useState<Collateral | null>(null);
  const valMonths = getParamNumber('COL_VALUATION_VALIDITY', 36);

  const rows = useMemo(
    () =>
      buildSecurityRows(collaterals, loans, customers, valuations, todayISO(), valMonths).map((r) => ({
        ...r,
        id: r.securityId,
      })),
    [collaterals, loans, customers, valuations, valMonths],
  );

  type Row = SecurityRow & { id: string };

  const typeOptions = useMemo(
    () => [...new Set(rows.map((r) => r.collateral.type))].sort().map((t) => ({ value: t, label: t })),
    [rows],
  );

  const changeStatus = async (
    c: Collateral,
    patch: Partial<Collateral>,
    opts: { title: string; message: string; confirmLabel: string; action: string; danger?: boolean; ok: string },
  ) => {
    const res = await confirm({
      title: opts.title,
      message: opts.message,
      confirmLabel: opts.confirmLabel,
      danger: opts.danger,
    });
    if (res === null) return;
    updateRecord('collaterals', c.id, patch, {
      action: opts.action,
      description: `${opts.action.replace(/_/g, ' ')}: ${c.type} (${c.id})`,
    });
    toast.success(opts.ok, c.id);
  };

  const columns: Column<Row>[] = [
    {
      key: 'securityId',
      header: 'Security ID & Type',
      accessor: (r) => `${r.securityId} ${r.collateral.type} ${r.collateral.description}`,
      render: (r) => (
        <div>
          <Link to={`/collateral/securities/${r.securityId}`} className="font-semibold text-navy-800 hover:underline" onClick={(e) => e.stopPropagation()}>
            {r.securityId}
          </Link>
          <span className="ml-1.5 text-xs font-medium text-slate-700">· {r.collateral.type}</span>
          <div className="line-clamp-1 max-w-[210px] text-[11px] text-slate-500">{r.collateral.description}</div>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'CIF / Customer / Loan',
      accessor: (r) => `${r.cif} ${r.customerName} ${r.accountNo}`,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-800">
            {r.customerName} <span className="text-[11px] text-slate-500">({r.cif})</span>
          </div>
          <div className="text-[11px] text-navy-700">{r.accountNo}</div>
        </div>
      ),
    },
    {
      key: 'firstMarketValue',
      header: 'First MV / Date',
      align: 'right',
      accessor: (r) => r.firstMarketValue,
      render: (r) => (
        <div className="text-right">
          <div>{formatBDT(r.firstMarketValue)}</div>
          <div className="text-[10px] text-slate-400">{formatDate(r.firstValuationDate)}</div>
        </div>
      ),
    },
    {
      key: 'presentMarketValue',
      header: 'Present MV / Date',
      align: 'right',
      accessor: (r) => r.presentMarketValue,
      render: (r) => (
        <div className="text-right">
          <div className="font-semibold text-navy-900">{formatBDT(r.presentMarketValue)}</div>
          <div className="text-[10px] text-slate-400">{formatDate(r.valuationDate)}</div>
        </div>
      ),
    },
    {
      key: 'valuationVendor',
      header: 'Vendor / Count / Next',
      accessor: (r) => `${r.valuationVendor} ${r.valuationCount}`,
      render: (r) => (
        <div className="text-xs">
          <div className="line-clamp-1 max-w-[155px] text-slate-700" title={r.valuationVendor}>{r.valuationVendor}</div>
          <div className="text-[10px] text-slate-500">
            #{r.valuationCount} · Next {formatDate(r.nextValuationDate)}
          </div>
        </div>
      ),
    },
    {
      key: 'insuranceStatus',
      header: 'Insurance & Expiry',
      accessor: (r) => r.insuranceStatus,
      render: (r) => (
        <div>
          <StatusBadge status={r.insuranceStatus} />
          <div className="mt-0.5 text-[10px] text-slate-500">
            {r.collateral.insuranceExpiry ? `${r.collateral.insurancePolicyNo ?? ''} · ${formatDate(r.collateral.insuranceExpiry)}` : 'No policy'}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (r) => r.collateral.status,
      render: (r) => <StatusBadge status={r.collateral.status} />,
    },
  ];

  const filters: FilterDef<Row>[] = [
    { key: 'type', label: 'Security Type', options: typeOptions, accessor: (r) => r.collateral.type },
    { key: 'insurance', label: 'Insurance Status', options: toOptions(INSURANCE_STATUSES), accessor: (r) => r.insuranceStatus },
    { key: 'status', label: 'Status', options: toOptions(['Held', 'Under Auction', 'Sold', 'Released']), accessor: (r) => r.collateral.status },
    assignedRmFilter(refs.rms.values(), (r) => r.loan?.rmId),
  ];

  return (
    <div className="space-y-4">
      <DataTable<Row>
        data={rows}
        columns={columns}
        filters={filters}
        exportName="security_list"
        exportModule="Customer Collateral Security"
        searchPlaceholder="Search by customer, loan account, CIF, security ID or policy…"
        searchText={(r) => `${r.securityId} ${r.cif} ${r.customerName} ${r.accountNo} ${r.collateral.type} ${r.collateral.description} ${r.collateral.insurancePolicyNo ?? ''}`}
        defaultSort={{ key: 'valuationDate', dir: 'desc' }}
        onRowClick={(r) => navigate(`/collateral/securities/${r.securityId}`)}
        toolbar={
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary btn-sm" onClick={() => onOpenTab('add')}>
              <Plus size={14} /> Add Security
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => onOpenTab('bb-valuation')}>
              <RefreshCw size={14} /> Add BB Valuation
            </button>
          </div>
        }
        actions={(r) => (
          <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <button className="btn-icon" title="Security Profile" onClick={() => navigate(`/collateral/securities/${r.securityId}`)}>
              <Eye size={15} />
            </button>
            <button className="btn-icon" title="Edit Security" onClick={() => setEditing(r.collateral)}>
              <Pencil size={15} />
            </button>
            {r.collateral.status === 'Held' && (
              <>
                <button
                  className="btn-icon"
                  title="Release lien"
                  onClick={() => {
                    const warn = r.loan && isLiveLoan(r.loan) && r.loan.outstanding > 0 ? ` Loan ${r.accountNo} still has ${formatBDT(r.loan.outstanding)} outstanding.` : '';
                    void changeStatus(r.collateral, { status: 'Released', lienStatus: 'Released' }, { title: 'Release security?', message: `Mark lien Released and return security.${warn}`, confirmLabel: 'Release', action: 'RELEASED', ok: 'Security released', danger: !!warn });
                  }}
                >
                  <LockOpen size={15} />
                </button>
                <button
                  className="btn-icon"
                  title="Send to auction"
                  onClick={() =>
                    void changeStatus(r.collateral, { status: 'Under Auction' }, { title: 'Initiate auction?', message: 'Flag security Under Auction (simulated).', confirmLabel: 'Initiate auction', action: 'AUCTION_INITIATED', ok: 'Flagged Under Auction', danger: true })
                  }
                >
                  <Gavel size={15} />
                </button>
              </>
            )}
            {describeStepBack('collateral', r.collateral.id) && (
              <button className="btn-icon" title="Step back one stage" onClick={() => void stepBack('collateral', r.collateral.id, r.collateral.type)}>
                <Undo2 size={15} />
              </button>
            )}
            {r.collateral.status === 'Under Auction' && (
              <button
                className="btn-icon"
                title="Mark sold"
                onClick={() =>
                  void changeStatus(r.collateral, { status: 'Sold' }, { title: 'Mark sold?', message: 'Record sale status on security.', confirmLabel: 'Mark sold', action: 'SOLD', ok: 'Marked as sold' })
                }
              >
                <Hammer size={15} />
              </button>
            )}
          </div>
        )}
      />

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing ? `Edit Security — ${editing.id}` : ''}
        subtitle={editing ? `${editing.type} · ${editing.description}` : ''}
        size="xl"
      >
        {editing && (
          <SecurityForm
            existing={editing}
            onSaved={() => setEditing(null)}
            onCancel={() => setEditing(null)}
          />
        )}
      </Modal>
    </div>
  );
}
