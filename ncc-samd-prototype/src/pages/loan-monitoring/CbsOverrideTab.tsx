import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FilePenLine, RefreshCw, ShieldAlert } from 'lucide-react';
import type { Collateral, Customer, KycStatus } from '../../types';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Banner, useAct } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useVisibleLoans } from '../../hooks/useDataScope';
import { overrideCollateralFromCbs, overrideCustomerFromCbs, recentCbsOverrides } from '../../services/cbsOverrideOps';
import { formatBDT, formatDate, formatDateTime } from '../../utils/format';
import { cn } from '../../utils/cn';
import { assignedRmOptions, matchesAssignedRm } from '../../utils/rmFilter';

const KYC: KycStatus[] = ['Verified', 'Pending Review', 'Expired', 'Incomplete'];
const LIEN: Collateral['lienStatus'][] = ['Registered', 'Pending', 'Released'];
const COL_STATUS: Collateral['status'][] = ['Held', 'Under Auction', 'Sold', 'Released'];
const MORTGAGE = ['Registered Mortgage', 'Equitable Mortgage', 'Hypothecation', 'Lien', 'Pledge'];

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-xs">
      <span className="mb-1 block font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}

const inputCls = 'input w-full text-sm';

/** Override / Update Loan Collateral & Customer Information (CBS correction). */
export function CbsOverrideTab() {
  const loans = useVisibleLoans();
  const customers = useCollection('customers');
  const collaterals = useCollection('collaterals');
  const audits = useCollection('audit_logs');
  const refs = useRefs();
  const act = useAct();

  const [loanId, setLoanId] = useState('');
  const [rmFilter, setRmFilter] = useState('');
  const [colId, setColId] = useState('');
  const [custReason, setCustReason] = useState('');
  const [colReason, setColReason] = useState('');

  const loan = loans.find((l) => l.id === loanId);
  const customer = loan ? customers.find((c) => c.id === loan.customerId) : undefined;
  const loanCols = useMemo(() => collaterals.filter((c) => c.loanId === loanId), [collaterals, loanId]);
  const selectedCol = loanCols.find((c) => c.id === colId) ?? loanCols[0];

  const [custForm, setCustForm] = useState<Partial<Customer>>({});
  const [colForm, setColForm] = useState<Partial<Collateral>>({});

  const loanOptions = useMemo(
    () =>
      loans
        .filter((l) => matchesAssignedRm(l.rmId, rmFilter))
        .map((l) => {
          const c = customers.find((x) => x.id === l.customerId);
          return {
            value: l.id,
            label: `${l.accountNo} · ${c?.name ?? '—'} · ${refs.rmName(l.rmId)} · ${l.classification}`,
          };
        }),
    [loans, customers, rmFilter, refs],
  );

  const history = useMemo(() => recentCbsOverrides(15), [audits]);

  const loadCustomer = (c: Customer) => {
    setCustForm({
      name: c.name,
      contactPerson: c.contactPerson ?? '',
      phone: c.phone,
      email: c.email,
      address: c.address,
      district: c.district,
      nid: c.nid,
      tin: c.tin,
      businessName: c.businessName,
      businessType: c.businessType,
      occupation: c.occupation ?? '',
      kycStatus: c.kycStatus,
    });
  };

  const loadCollateral = (c: Collateral) => {
    setColForm({
      type: c.type,
      description: c.description,
      ownerName: c.ownerName,
      location: c.location,
      mortgageType: c.mortgageType,
      marketValue: c.marketValue,
      forcedSaleValue: c.forcedSaleValue,
      valuationDate: c.valuationDate,
      valuer: c.valuer,
      lienStatus: c.lienStatus,
      status: c.status,
      insurancePolicyNo: c.insurancePolicyNo ?? '',
      insuranceCompany: c.insuranceCompany ?? '',
      insuranceExpiry: c.insuranceExpiry ?? '',
      insuredValue: c.insuredValue,
    });
  };

  const onPickLoan = (id: string) => {
    setLoanId(id);
    setColId('');
    setCustReason('');
    setColReason('');
    const l = loans.find((x) => x.id === id);
    const c = l ? customers.find((x) => x.id === l.customerId) : undefined;
    if (c) loadCustomer(c);
    const cols = collaterals.filter((x) => x.loanId === id);
    if (cols[0]) {
      setColId(cols[0].id);
      loadCollateral(cols[0]);
    } else {
      setColForm({});
    }
  };

  const onPickCol = (id: string) => {
    setColId(id);
    const c = loanCols.find((x) => x.id === id);
    if (c) loadCollateral(c);
  };

  const saveCustomer = () => {
    if (!customer) return;
    act(
      () =>
        overrideCustomerFromCbs({
          customerId: customer.id,
          reason: custReason,
          name: custForm.name,
          contactPerson: custForm.contactPerson,
          phone: custForm.phone,
          email: custForm.email,
          address: custForm.address,
          district: custForm.district,
          nid: custForm.nid,
          tin: custForm.tin,
          businessName: custForm.businessName,
          businessType: custForm.businessType,
          occupation: custForm.occupation,
          kycStatus: custForm.kycStatus,
        }),
      'CBS customer override saved',
      (r) => `${r.name} (${r.cif}) corrected locally against incomplete/wrong CBS data.`,
    );
    setCustReason('');
  };

  const saveCollateral = () => {
    if (!selectedCol) return;
    act(
      () =>
        overrideCollateralFromCbs({
          collateralId: selectedCol.id,
          reason: colReason,
          type: colForm.type,
          description: colForm.description,
          ownerName: colForm.ownerName,
          location: colForm.location,
          mortgageType: colForm.mortgageType,
          marketValue: Number(colForm.marketValue),
          forcedSaleValue: Number(colForm.forcedSaleValue),
          valuationDate: colForm.valuationDate,
          valuer: colForm.valuer,
          lienStatus: colForm.lienStatus,
          status: colForm.status,
          insurancePolicyNo: colForm.insurancePolicyNo,
          insuranceCompany: colForm.insuranceCompany,
          insuranceExpiry: colForm.insuranceExpiry,
          insuredValue: colForm.insuredValue ? Number(colForm.insuredValue) : undefined,
        }),
      'CBS collateral override saved',
      (r) => `${r.id} corrected · MV ${formatBDT(r.marketValue)}.`,
    );
    setColReason('');
  };

  return (
    <div className="space-y-4">
      <Banner tone="warning" title="Override / Update Loan Collateral & Customer Information">
        Use this when <b>incorrect or incomplete data</b> was received from CBS. Corrections apply in this SAM prototype only (LocalStorage) and are fully audited — they do <b>not</b> push back to CBS or change loan balances.
      </Banner>

      <div className="card p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <FilePenLine size={18} className="text-amber-700" />
          <h3 className="section-title">Select loan account</h3>
        </div>
        <div className="grid gap-2 sm:grid-cols-[14rem_1fr]">
          <SearchableSelect
            aria-label="RM"
            value={rmFilter}
            onChange={setRmFilter}
            options={assignedRmOptions(refs.rms.values())}
            placeholder="RM: All"
            allowEmpty
          />
          <SearchableSelect
            aria-label="Loan account for CBS override"
            value={loanId}
            onChange={onPickLoan}
            options={loanOptions}
            placeholder="Search account / borrower…"
            allowEmpty
          />
        </div>
        {loan && customer && (
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            <span>
              Branch: <b className="text-slate-800">{refs.branchName(loan.branchId)}</b>
            </span>
            <span>
              CIF: <b className="text-slate-800">{customer.cif}</b>
            </span>
            <span>
              Classification: <StatusBadge status={loan.classification} />
            </span>
            <Link className="text-navy-700 hover:underline" to={`/loan-monitoring/loans/${loan.id}`}>
              Open loan details
            </Link>
          </div>
        )}
      </div>

      {!loanId ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">
          Select a loan to load CBS-linked customer and collateral records for correction.
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {/* Customer */}
          <section className="card overflow-hidden">
            <div className="border-b border-amber-200 bg-amber-50 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-bold text-navy-950">
                <ShieldAlert size={16} className="text-amber-700" />
                Customer information override
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">
                Correct borrower master data received incomplete or wrong from CBS.
                {customer && (
                  <>
                    {' '}
                    <Link className="text-navy-700 hover:underline" to={`/documentation/borrowers/${customer.id}`}>
                      View profile
                    </Link>
                  </>
                )}
              </p>
            </div>
            {customer ? (
              <div className="space-y-3 p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Borrower / legal name">
                    <input className={inputCls} value={custForm.name ?? ''} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} />
                  </Field>
                  <Field label="Contact person">
                    <input className={inputCls} value={custForm.contactPerson ?? ''} onChange={(e) => setCustForm({ ...custForm, contactPerson: e.target.value })} />
                  </Field>
                  <Field label="Phone">
                    <input className={inputCls} value={custForm.phone ?? ''} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} />
                  </Field>
                  <Field label="Email">
                    <input className={inputCls} value={custForm.email ?? ''} onChange={(e) => setCustForm({ ...custForm, email: e.target.value })} />
                  </Field>
                  <Field label="NID">
                    <input className={inputCls} value={custForm.nid ?? ''} onChange={(e) => setCustForm({ ...custForm, nid: e.target.value })} />
                  </Field>
                  <Field label="TIN">
                    <input className={inputCls} value={custForm.tin ?? ''} onChange={(e) => setCustForm({ ...custForm, tin: e.target.value })} />
                  </Field>
                  <Field label="Business name">
                    <input className={inputCls} value={custForm.businessName ?? ''} onChange={(e) => setCustForm({ ...custForm, businessName: e.target.value })} />
                  </Field>
                  <Field label="Business type">
                    <input className={inputCls} value={custForm.businessType ?? ''} onChange={(e) => setCustForm({ ...custForm, businessType: e.target.value })} />
                  </Field>
                  <Field label="District">
                    <input className={inputCls} value={custForm.district ?? ''} onChange={(e) => setCustForm({ ...custForm, district: e.target.value })} />
                  </Field>
                  <Field label="KYC status">
                    <select className={inputCls} value={custForm.kycStatus ?? 'Pending Review'} onChange={(e) => setCustForm({ ...custForm, kycStatus: e.target.value as KycStatus })}>
                      {KYC.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div className="sm:col-span-2">
                    <Field label="Address">
                      <textarea className={cn(inputCls, 'min-h-[64px]')} value={custForm.address ?? ''} onChange={(e) => setCustForm({ ...custForm, address: e.target.value })} />
                    </Field>
                  </div>
                  <div className="sm:col-span-2">
                    <Field label="Correction reason (required)">
                      <textarea
                        className={cn(inputCls, 'min-h-[72px] border-amber-300 bg-amber-50/40')}
                        placeholder="e.g. CBS feed had outdated phone and incomplete address; verified against branch KYC pack…"
                        value={custReason}
                        onChange={(e) => setCustReason(e.target.value)}
                      />
                    </Field>
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadCustomer(customer)}>
                    <RefreshCw size={14} /> Reset form
                  </button>
                  <button type="button" className="btn btn-primary btn-sm" onClick={saveCustomer}>
                    Save customer override
                  </button>
                </div>
              </div>
            ) : (
              <p className="p-4 text-sm text-slate-500">No customer linked to this loan.</p>
            )}
          </section>

          {/* Collateral */}
          <section className="card overflow-hidden">
            <div className="border-b border-amber-200 bg-amber-50 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-bold text-navy-950">
                <ShieldAlert size={16} className="text-amber-700" />
                Collateral / security override
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">Correct security details when CBS or linked feed data was wrong or incomplete.</p>
            </div>
            {loanCols.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">No collateral registered on this loan. Register security under Customer Collateral Security first.</p>
            ) : (
              <div className="space-y-3 p-4">
                <Field label="Security record">
                  <SearchableSelect
                    value={selectedCol?.id ?? ''}
                    onChange={onPickCol}
                    options={loanCols.map((c) => ({ value: c.id, label: `${c.id} · ${c.type} · ${c.description}` }))}
                    allowEmpty={false}
                    aria-label="Collateral to override"
                  />
                </Field>
                {selectedCol && (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Security type">
                        <input className={inputCls} value={colForm.type ?? ''} onChange={(e) => setColForm({ ...colForm, type: e.target.value })} />
                      </Field>
                      <Field label="Mortgage type">
                        <select className={inputCls} value={colForm.mortgageType ?? ''} onChange={(e) => setColForm({ ...colForm, mortgageType: e.target.value })}>
                          {MORTGAGE.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <div className="sm:col-span-2">
                        <Field label="Description">
                          <input className={inputCls} value={colForm.description ?? ''} onChange={(e) => setColForm({ ...colForm, description: e.target.value })} />
                        </Field>
                      </div>
                      <Field label="Owner name">
                        <input className={inputCls} value={colForm.ownerName ?? ''} onChange={(e) => setColForm({ ...colForm, ownerName: e.target.value })} />
                      </Field>
                      <Field label="Location">
                        <input className={inputCls} value={colForm.location ?? ''} onChange={(e) => setColForm({ ...colForm, location: e.target.value })} />
                      </Field>
                      <Field label="Market value (৳)">
                        <input type="number" className={inputCls} value={colForm.marketValue ?? ''} onChange={(e) => setColForm({ ...colForm, marketValue: Number(e.target.value) })} />
                      </Field>
                      <Field label="Forced sale value (৳)">
                        <input type="number" className={inputCls} value={colForm.forcedSaleValue ?? ''} onChange={(e) => setColForm({ ...colForm, forcedSaleValue: Number(e.target.value) })} />
                      </Field>
                      <Field label="Valuation date">
                        <input type="date" className={inputCls} value={colForm.valuationDate ?? ''} onChange={(e) => setColForm({ ...colForm, valuationDate: e.target.value })} />
                      </Field>
                      <Field label="Valuer">
                        <input className={inputCls} value={colForm.valuer ?? ''} onChange={(e) => setColForm({ ...colForm, valuer: e.target.value })} />
                      </Field>
                      <Field label="Lien status">
                        <select className={inputCls} value={colForm.lienStatus ?? 'Registered'} onChange={(e) => setColForm({ ...colForm, lienStatus: e.target.value as Collateral['lienStatus'] })}>
                          {LIEN.map((x) => (
                            <option key={x} value={x}>
                              {x}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Security status">
                        <select className={inputCls} value={colForm.status ?? 'Held'} onChange={(e) => setColForm({ ...colForm, status: e.target.value as Collateral['status'] })}>
                          {COL_STATUS.map((x) => (
                            <option key={x} value={x}>
                              {x}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Insurance policy no.">
                        <input className={inputCls} value={colForm.insurancePolicyNo ?? ''} onChange={(e) => setColForm({ ...colForm, insurancePolicyNo: e.target.value })} />
                      </Field>
                      <Field label="Insurance company">
                        <input className={inputCls} value={colForm.insuranceCompany ?? ''} onChange={(e) => setColForm({ ...colForm, insuranceCompany: e.target.value })} />
                      </Field>
                      <Field label="Insurance expiry">
                        <input type="date" className={inputCls} value={colForm.insuranceExpiry ?? ''} onChange={(e) => setColForm({ ...colForm, insuranceExpiry: e.target.value })} />
                      </Field>
                      <Field label="Insured value (৳)">
                        <input type="number" className={inputCls} value={colForm.insuredValue ?? ''} onChange={(e) => setColForm({ ...colForm, insuredValue: Number(e.target.value) })} />
                      </Field>
                      <div className="sm:col-span-2">
                        <Field label="Correction reason (required)">
                          <textarea
                            className={cn(inputCls, 'min-h-[72px] border-amber-300 bg-amber-50/40')}
                            placeholder="e.g. CBS mortgage description incomplete; updated from registered deed & latest BB valuation…"
                            value={colReason}
                            onChange={(e) => setColReason(e.target.value)}
                          />
                        </Field>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link className="text-xs text-navy-700 hover:underline" to={`/collateral/securities/${selectedCol.id}`}>
                        Open security profile
                      </Link>
                      <div className="flex gap-2">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadCollateral(selectedCol)}>
                          <RefreshCw size={14} /> Reset form
                        </button>
                        <button type="button" className="btn btn-primary btn-sm" onClick={saveCollateral}>
                          Save collateral override
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      <section className="card overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <h3 className="text-sm font-bold text-navy-900">Recent CBS override audit</h3>
        </div>
        {history.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">No CBS overrides recorded yet.</p>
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
                  <div className="text-[10px]">{formatDate(a.timestamp)}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
