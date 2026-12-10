import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Plus } from 'lucide-react';
import type { CollateralValuation } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Banner, Section, useAct } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { getParamNumber } from '../../services/derived';
import { addBbValuationRecord } from '../../services/collateralOps';
import { addMonths, formatBDT, formatDate, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';

const VALUATION_KINDS: CollateralValuation['valuationKind'][] = [
  'BB Periodic Valuation',
  'Re-valuation (Recovery / Auction)',
  'Forced Sale Assessment',
  'Initial',
];

const BB_VENDORS = [
  'Prime Valuers & Surveyors (BB Enlisted)',
  'Delta Valuation Services (BB Enlisted)',
  'Apex Surveyors Ltd. (BB Enlisted)',
  'Bengal Inspection & Valuation Co. (BB Enlisted)',
];

export function AddBbValuationTab() {
  const [params] = useSearchParams();
  const collaterals = useCollection('collaterals');
  const valuations = useCollection('collateral_valuations');
  const valuationVendors = useCollection('valuation_vendors');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const refs = useRefs();
  const act = useAct();

  const vendorOptions = useMemo(() => {
    const active = valuationVendors
      .filter((v) => v.status === 'Active')
      .sort((a, b) => Number(b.bbCompliant) - Number(a.bbCompliant));
    return active.length
      ? active.map((v) => ({ value: v.name, label: `${v.name}${v.bbCompliant ? ' (BB Enlisted)' : ''}` }))
      : BB_VENDORS.map((v) => ({ value: v, label: v }));
  }, [valuationVendors]);

  const valMonths = getParamNumber('COL_VALUATION_VALIDITY', 36);
  const loanMap = useMemo(() => new Map(loans.map((l) => [l.id, l])), [loans]);
  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const activeCollaterals = useMemo(
    () => collaterals.filter((c) => c.status !== 'Released'),
    [collaterals],
  );

  const [collateralId, setCollateralId] = useState(params.get('col') || activeCollaterals[0]?.id || '');
  const [valuationKind, setValuationKind] = useState<CollateralValuation['valuationKind']>('BB Periodic Valuation');
  const [valuationDate, setValuationDate] = useState(todayISO());
  const [nextValuationDate, setNextValuationDate] = useState(addMonths(todayISO(), valMonths));
  const [valuationVendor, setValuationVendor] = useState(vendorOptions[0]?.value ?? BB_VENDORS[0]);
  const [bbEnlistmentRef, setBbEnlistmentRef] = useState(`BB/VAL/2026/${Math.floor(1000 + Math.random() * 9000)}`);
  const [marketValue, setMarketValue] = useState('');
  const [forcedSaleValue, setForcedSaleValue] = useState('');
  const [bbCompliant, setBbCompliant] = useState(true);
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    const q = params.get('col');
    if (q && activeCollaterals.some((c) => c.id === q)) setCollateralId(q);
  }, [params, activeCollaterals]);

  const selectedCol = collaterals.find((c) => c.id === collateralId);
  const selectedLoan = selectedCol ? loanMap.get(selectedCol.loanId) : undefined;
  const selectedCust = selectedLoan ? custMap.get(selectedLoan.customerId) : undefined;

  useEffect(() => {
    if (selectedCol) {
      setMarketValue(String(selectedCol.marketValue));
      setForcedSaleValue(String(selectedCol.forcedSaleValue));
    }
  }, [collateralId, selectedCol]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = act(
      () =>
        addBbValuationRecord({
          collateralId,
          valuationKind,
          valuationDate,
          nextValuationDate,
          valuationVendor,
          bbEnlistmentRef,
          marketValue: Number(marketValue),
          forcedSaleValue: Number(forcedSaleValue),
          bbCompliant,
          remarks,
        }),
      'BB valuation recorded',
      (v) => `Valuation #${v.valuationNo} saved for ${v.collateralId}`,
    );
    if (res) {
      setRemarks('');
      setBbEnlistmentRef(`BB/VAL/2026/${Math.floor(1000 + Math.random() * 9000)}`);
    }
  };

  const columns: Column<CollateralValuation>[] = [
    { key: 'valuationDate', header: 'Valuation Date', accessor: (v) => v.valuationDate, render: (v) => formatDate(v.valuationDate) },
    {
      key: 'collateral',
      header: 'Security / CIF / Loan',
      accessor: (v) => `${v.collateralId} ${refs.loanAccount(v.loanId)} ${refs.loanCustomer(v.loanId)}`,
      render: (v) => (
        <div>
          <Link to={`/collateral/securities/${v.collateralId}`} className="font-medium text-navy-800 hover:underline">
            {v.collateralId} · Val #{v.valuationNo}
          </Link>
          <div className="text-[11px] text-slate-500">
            {refs.loanAccount(v.loanId)} · {refs.loanCustomer(v.loanId)}
          </div>
        </div>
      ),
    },
    { key: 'valuationKind', header: 'Valuation Type', accessor: (v) => v.valuationKind },
    { key: 'valuationVendor', header: 'BB Enlisted Vendor', accessor: (v) => v.valuationVendor },
    { key: 'marketValue', header: 'Market Value', align: 'right', accessor: (v) => v.marketValue, render: (v) => formatBDT(v.marketValue) },
    { key: 'forcedSaleValue', header: 'Forced Sale', align: 'right', accessor: (v) => v.forcedSaleValue, render: (v) => formatBDT(v.forcedSaleValue) },
    { key: 'nextValuationDate', header: 'Next Due', accessor: (v) => v.nextValuationDate, render: (v) => formatDate(v.nextValuationDate) },
    { key: 'bbCompliant', header: 'BB Compliant', render: (v) => <StatusBadge status={v.bbCompliant ? 'Verified' : 'Warning'} /> },
  ];

  const filters: FilterDef<CollateralValuation>[] = [
    { key: 'kind', label: 'Valuation Type', options: toOptions(VALUATION_KINDS), accessor: (v) => v.valuationKind },
    assignedRmFilter(refs.rms.values(), (v) => refs.loans.get(v.loanId)?.rmId),
  ];

  return (
    <div className="space-y-4">
      <Banner tone="info" title="Add Bangladesh Bank (BB) Security Valuation">
        Recording a BB valuation increments the security&apos;s number of valuations, updates present market value, forced sale value, valuation date, vendor, and next valuation date, while preserving the original first market value &amp; first valuation date.
      </Banner>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Section title="Record BB Valuation" subtitle="Update present valuation on an existing security">
          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="label">Security ID / Customer / Loan *</label>
              <select className="input" value={collateralId} onChange={(e) => setCollateralId(e.target.value)} required>
                <option value="">Select security…</option>
                {activeCollaterals.map((c) => {
                  const l = loanMap.get(c.loanId);
                  const cust = l ? custMap.get(l.customerId) : undefined;
                  return (
                    <option key={c.id} value={c.id}>
                      {c.id} — {c.type} · {cust?.name ?? c.ownerName} ({l?.accountNo ?? c.loanId})
                    </option>
                  );
                })}
              </select>
            </div>

            {selectedCol && (
              <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">CIF / Customer</span>
                  <span className="font-medium">{selectedCust?.cif ?? '—'} · {selectedCust?.name ?? selectedCol.ownerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">First Market Value ({formatDate(selectedCol.firstValuationDate ?? selectedCol.valuationDate)})</span>
                  <span className="font-medium">{formatBDT(selectedCol.firstMarketValue ?? selectedCol.marketValue)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Current Present MV (#{selectedCol.valuationCount ?? 1} valuations)</span>
                  <span className="font-semibold text-navy-900">{formatBDT(selectedCol.marketValue)}</span>
                </div>
              </div>
            )}

            <div>
              <label className="label">Valuation Type *</label>
              <select className="input" value={valuationKind} onChange={(e) => setValuationKind(e.target.value as CollateralValuation['valuationKind'])}>
                {VALUATION_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Valuation Date *</label>
                <input
                  type="date"
                  className="input"
                  max={todayISO()}
                  value={valuationDate}
                  onChange={(e) => {
                    setValuationDate(e.target.value);
                    if (e.target.value) setNextValuationDate(addMonths(e.target.value, valMonths));
                  }}
                  required
                />
              </div>
              <div>
                <label className="label">Next Valuation Date</label>
                <input type="date" className="input" value={nextValuationDate} onChange={(e) => setNextValuationDate(e.target.value)} />
              </div>
            </div>

            <div>
              <label className="label">Valuation Vendor *</label>
              <select className="input" value={valuationVendor} onChange={(e) => setValuationVendor(e.target.value)} required>
                {vendorOptions.map((v) => (
                  <option key={v.value} value={v.value}>
                    {v.label}
                  </option>
                ))}
              </select>
              <span className="text-[10px] text-slate-400">Populated from Module 12 → Valuation Vendor Registry</span>
            </div>

            <div>
              <label className="label">BB Enlistment / Report Ref</label>
              <input className="input" value={bbEnlistmentRef} onChange={(e) => setBbEnlistmentRef(e.target.value)} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">New Present Market Value (৳) *</label>
                <input
                  type="number"
                  className="input"
                  min={1}
                  value={marketValue}
                  onChange={(e) => {
                    setMarketValue(e.target.value);
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n > 0) setForcedSaleValue(String(Math.round(n * 0.75)));
                  }}
                  required
                />
              </div>
              <div>
                <label className="label">New Forced Sale Value (৳) *</label>
                <input type="number" className="input" min={1} value={forcedSaleValue} onChange={(e) => setForcedSaleValue(e.target.value)} required />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input type="checkbox" checked={bbCompliant} onChange={(e) => setBbCompliant(e.target.checked)} />
              <CheckCircle2 size={14} className="text-emerald-600" /> Verified compliant with Bangladesh Bank valuation guidelines
            </label>

            <div>
              <label className="label">Remarks</label>
              <textarea rows={2} className="input text-xs" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Site inspection summary, boundary check, market trend…" />
            </div>

            <button type="submit" className="btn btn-primary w-full" disabled={!collateralId || !marketValue || !forcedSaleValue}>
              <Plus size={15} /> Save BB Valuation Record
            </button>
          </form>
        </Section>

        <div className="lg:col-span-2">
          <DataTable<CollateralValuation>
            data={valuations}
            columns={columns}
            filters={filters}
            exportName="bb_collateral_valuations"
            exportModule="Customer Collateral Security"
            defaultSort={{ key: 'valuationDate', dir: 'desc' }}
            searchPlaceholder="Search by Security ID, vendor, loan or customer…"
          />
        </div>
      </div>
    </div>
  );
}
