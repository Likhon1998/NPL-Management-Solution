import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeAlert, Layers, RefreshCw } from 'lucide-react';
import type { BorrowerType, RetailType } from '../../types';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { Banner, useAct } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useVisibleCustomers, useVisibleLoans } from '../../hooks/useDataScope';
import {
  BUSINESS_SEGMENTS,
  RETAIL_TYPES,
  formatSegment,
  recentBusinessSegmentUpdates,
  segmentLooksIncomplete,
  updateBusinessSegmentManually,
} from '../../services/businessSegmentOps';
import { formatDateTime } from '../../utils/format';
import { cn } from '../../utils/cn';
import { assignedRmOptions, matchesAnyAssignedRm, matchesAssignedRm } from '../../utils/rmFilter';

const BUSINESS_TYPES = [
  'Textile & Garments',
  'Steel & Metal',
  'Agro Processing',
  'Poultry & Dairy',
  'Pharmaceuticals',
  'Ceramics',
  'Construction',
  'Wholesale Trading',
  'Jute',
  'Leather',
  'Fisheries',
  'Transport',
  'Real Estate',
  'Printing & Packaging',
  'Food Grain',
  'Other',
];

type Mode = 'customer' | 'loan';

/**
 * Manual Business Segment Update — client requirement:
 * correct missing/incorrect CBS business segment on loan or customer.
 */
export function BusinessSegmentUpdateTab() {
  const customers = useVisibleCustomers();
  const loans = useVisibleLoans();
  const audits = useCollection('audit_logs');
  const refs = useRefs();
  const act = useAct();

  const [mode, setMode] = useState<Mode>('customer');
  const [customerId, setCustomerId] = useState('');
  const [loanId, setLoanId] = useState('');
  const [segment, setSegment] = useState<BorrowerType>('SME');
  const [retailType, setRetailType] = useState<RetailType | ''>('');
  const [businessType, setBusinessType] = useState('');
  const [reason, setReason] = useState('');
  const [cascade, setCascade] = useState(true);
  const [rmFilter, setRmFilter] = useState('');

  const customer = useMemo(() => {
    if (mode === 'customer') return customers.find((c) => c.id === customerId);
    const loan = loans.find((l) => l.id === loanId);
    return loan ? customers.find((c) => c.id === loan.customerId) : undefined;
  }, [mode, customerId, loanId, customers, loans]);

  const loan = mode === 'loan' ? loans.find((l) => l.id === loanId) : undefined;

  const customerOptions = useMemo(
    () =>
      customers
        .filter((c) => matchesAnyAssignedRm(loans.filter((l) => l.customerId === c.id).map((l) => l.rmId), rmFilter))
        .map((c) => ({
          value: c.id,
          label: `${c.name} · ${c.cif} · ${formatSegment(c.borrowerType, c.retailType)}${segmentLooksIncomplete(c) ? ' ⚠ incomplete' : ''}`,
        })),
    [customers, loans, rmFilter],
  );

  const loanOptions = useMemo(
    () =>
      loans
        .filter((l) => matchesAssignedRm(l.rmId, rmFilter))
        .map((l) => {
          const c = customers.find((x) => x.id === l.customerId);
          return {
            value: l.id,
            label: `${l.accountNo} · ${c?.name ?? '—'} · ${refs.rmName(l.rmId)} · ${formatSegment(c?.borrowerType, l.retailType ?? c?.retailType)}`,
          };
        }),
    [loans, customers, rmFilter, refs],
  );

  const history = useMemo(() => recentBusinessSegmentUpdates(15), [audits]);

  const incomplete = customer ? segmentLooksIncomplete(customer) : false;
  const currentLabel = customer ? formatSegment(customer.borrowerType, customer.retailType) : '—';
  const nextLabel = formatSegment(segment, segment === 'Retail' ? retailType || undefined : undefined);

  const loadFromCustomer = () => {
    if (!customer) return;
    setSegment(customer.borrowerType);
    setRetailType(customer.retailType ?? '');
    setBusinessType(customer.businessType || '');
    setReason('');
  };

  const onPickCustomer = (id: string) => {
    setCustomerId(id);
    setLoanId('');
    const c = customers.find((x) => x.id === id);
    if (c) {
      setSegment(c.borrowerType);
      setRetailType(c.retailType ?? '');
      setBusinessType(c.businessType || '');
    }
    setReason('');
  };

  const onPickLoan = (id: string) => {
    setLoanId(id);
    setCustomerId('');
    const l = loans.find((x) => x.id === id);
    const c = l ? customers.find((x) => x.id === l.customerId) : undefined;
    if (c) {
      setSegment(c.borrowerType);
      setRetailType(l?.retailType ?? c.retailType ?? '');
      setBusinessType(c.businessType || '');
    }
    setReason('');
  };

  const save = () => {
    act(
      () =>
        updateBusinessSegmentManually({
          customerId: mode === 'customer' ? customerId : undefined,
          loanId: mode === 'loan' ? loanId : undefined,
          segment,
          retailType: segment === 'Retail' ? (retailType as RetailType) : undefined,
          businessType: businessType || undefined,
          reason,
          cascadeToLoans: cascade,
        }),
      'Business segment updated',
      (r) => `${r.fromLabel} → ${r.toLabel}${r.loansUpdated ? ` · ${r.loansUpdated} loan(s) synced` : ''}`,
    );
    setReason('');
  };

  return (
    <div className="space-y-4">
      <Banner tone="warning" title="Manual Business Segment Update">
        Use this when the <b>business segment</b> on a loan or customer is <b>missing or incorrectly received from CBS</b>.
        Corrections are audited in SAM only and do not push back to CBS or change loan balances.
      </Banner>

      <div className="card overflow-hidden border-2 border-amber-300 shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-900 text-amber-300">
              <Layers size={18} />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800">CBS correction · Business segment</div>
              <h3 className="text-sm font-extrabold text-navy-950">Update Corporate / SME / Retail / Cards</h3>
            </div>
          </div>
          <div className="inline-flex rounded-lg border border-amber-200 bg-white p-0.5" role="tablist">
            {(
              [
                { key: 'customer' as const, label: 'By customer' },
                { key: 'loan' as const, label: 'By loan' },
              ] as const
            ).map((m) => (
              <button
                key={m.key}
                type="button"
                role="tab"
                aria-selected={mode === m.key}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-semibold transition',
                  mode === m.key ? 'bg-navy-800 text-white' : 'text-slate-600 hover:bg-slate-50',
                )}
                onClick={() => {
                  setMode(m.key);
                  setCustomerId('');
                  setLoanId('');
                  setReason('');
                }}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4 p-4">
          <label className="block max-w-xs text-xs">
            <span className="mb-1 block font-medium text-slate-600">RM</span>
            <SearchableSelect
              aria-label="RM"
              value={rmFilter}
              onChange={setRmFilter}
              options={assignedRmOptions(refs.rms.values())}
              placeholder="RM: All"
              allowEmpty
            />
          </label>
          {mode === 'customer' ? (
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-slate-600">Customer / borrower</span>
              <SearchableSelect
                aria-label="Customer for segment update"
                value={customerId}
                onChange={onPickCustomer}
                options={customerOptions}
                placeholder="Search CIF / borrower name…"
                allowEmpty
              />
            </label>
          ) : (
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-slate-600">Loan account</span>
              <SearchableSelect
                aria-label="Loan for segment update"
                value={loanId}
                onChange={onPickLoan}
                options={loanOptions}
                placeholder="Search account / borrower…"
                allowEmpty
              />
            </label>
          )}

          {!customer ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
              Select a {mode === 'customer' ? 'customer' : 'loan'} to review and correct the CBS business segment.
            </div>
          ) : (
            <>
              <div
                className={cn(
                  'grid gap-3 rounded-xl border p-3 sm:grid-cols-2',
                  incomplete ? 'border-red-300 bg-red-50 ring-2 ring-red-200' : 'border-amber-200 bg-amber-50/60',
                )}
              >
                <div>
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    {incomplete && <BadgeAlert size={12} className="text-red-600" />}
                    Current CBS / SAM segment
                  </div>
                  <div className="mt-1 text-lg font-extrabold text-navy-950">{currentLabel}</div>
                  <div className="mt-1 text-[11px] text-slate-600">
                    {customer.name} · CIF {customer.cif}
                    {loan && (
                      <>
                        {' '}
                        · A/C {loan.accountNo} · Branch {refs.branchName(loan.branchId)}
                      </>
                    )}
                  </div>
                  {incomplete && (
                    <div className="mt-1 text-[11px] font-semibold text-red-700">Incomplete or inconsistent segment — correction required.</div>
                  )}
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">New segment (preview)</div>
                  <div className="mt-1 text-lg font-extrabold text-emerald-800">{nextLabel}</div>
                  <div className="mt-1 text-[11px] text-slate-600">Industry: {businessType || customer.businessType || '—'}</div>
                  <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                    <Link className="text-navy-700 hover:underline" to={`/documentation/borrowers/${customer.id}`}>
                      Open borrower profile
                    </Link>
                    {loan && (
                      <Link className="text-navy-700 hover:underline" to={`/loan-monitoring/loans/${loan.id}`}>
                        Open loan details
                      </Link>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs">
                  <span className="mb-1 block font-medium text-slate-600">Business segment *</span>
                  <select className="input w-full" value={segment} onChange={(e) => setSegment(e.target.value as BorrowerType)}>
                    {BUSINESS_SEGMENTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs">
                  <span className="mb-1 block font-medium text-slate-600">Retail subtype {segment === 'Retail' ? '*' : '(N/A)'}</span>
                  <select
                    className="input w-full"
                    disabled={segment !== 'Retail'}
                    value={segment === 'Retail' ? retailType : ''}
                    onChange={(e) => setRetailType(e.target.value as RetailType | '')}
                  >
                    <option value="">Select…</option>
                    {RETAIL_TYPES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs sm:col-span-2">
                  <span className="mb-1 block font-medium text-slate-600">Business type / industry (optional correction)</span>
                  <select className="input w-full" value={businessType} onChange={(e) => setBusinessType(e.target.value)}>
                    <option value="">Keep current ({customer.businessType || '—'})</option>
                    {BUSINESS_TYPES.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-start gap-2 text-xs text-slate-700 sm:col-span-2">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300" checked={cascade} onChange={(e) => setCascade(e.target.checked)} />
                  <span>
                    Cascade segment flags to {mode === 'loan' && !cascade ? 'this loan only' : 'all loans of this customer'} (syncs retail subtype on loan records).
                  </span>
                </label>
                <label className="block text-xs sm:col-span-2">
                  <span className="mb-1 block font-medium text-slate-600">Correction reason *</span>
                  <textarea
                    className="input min-h-[80px] w-full border-amber-300 bg-amber-50/40"
                    placeholder="e.g. CBS marked this SME as Retail; branch confirmation and trade license show SME trading concern…"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className="btn btn-secondary btn-sm" onClick={loadFromCustomer}>
                  <RefreshCw size={14} /> Reset to current
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={save}>
                  Save segment update
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <h3 className="text-sm font-bold text-navy-900">Recent manual segment corrections</h3>
        </div>
        {history.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">No manual business segment updates yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {history.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5 text-xs">
                <div>
                  <div className="font-semibold text-navy-900">{a.action.replace(/_/g, ' ')}</div>
                  <div className="mt-0.5 text-slate-600">{a.description}</div>
                </div>
                <div className="shrink-0 text-right text-slate-500">
                  <div>{a.userName}</div>
                  <div>{formatDateTime(a.timestamp)}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
