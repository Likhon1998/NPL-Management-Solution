import { useMemo, useState } from 'react';
import type { Collateral } from '../../types';
import { useCollection } from '../../hooks/useData';
import { getParamNumber } from '../../services/derived';
import { createSecurity, updateSecurity, type SecurityInput } from '../../services/collateralOps';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { useAct } from '../../components/rm/ui';
import { addDays, addMonths, todayISO } from '../../utils/format';

const MORTGAGE_TYPES = ['Registered Mortgage', 'Equitable Mortgage', 'Hypothecation', 'Lien', 'Pledge'];
const LIEN_STATUSES: Collateral['lienStatus'][] = ['Registered', 'Pending', 'Released'];
const COLL_STATUSES: Collateral['status'][] = ['Held', 'Under Auction', 'Sold', 'Released'];
const DEFAULT_TYPES = ['Land & Building', 'Industrial Plot', 'Machinery', 'Vehicle', 'Stock & Inventory', 'Apartment', 'FDR / Lien'];

export function SecurityForm({
  existing,
  onSaved,
  onCancel,
}: {
  existing?: Collateral;
  onSaved?: (c: Collateral) => void;
  onCancel?: () => void;
}) {
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const lookups = useCollection('lookups');
  const securityTypes = useCollection('security_types');
  const valuationVendors = useCollection('valuation_vendors');
  const insuranceCompanies = useCollection('insurance_companies');
  const act = useAct();
  const valMonths = getParamNumber('COL_VALUATION_VALIDITY', 36);

  const activeSecurityTypes = useMemo(() => securityTypes.filter((s) => s.status === 'Active'), [securityTypes]);
  const typeOptions = useMemo(() => {
    const base = activeSecurityTypes.length
      ? activeSecurityTypes.map((s) => s.name)
      : (() => {
          const fromLookup = lookups.filter((l) => l.type === 'Collateral Type' && l.status === 'Active').map((l) => l.label);
          return fromLookup.length ? fromLookup : DEFAULT_TYPES;
        })();
    return existing?.type && !base.includes(existing.type) ? [...base, existing.type] : base;
  }, [activeSecurityTypes, lookups, existing?.type]);

  const vendorOptions = useMemo(() => {
    const base = valuationVendors.filter((v) => v.status === 'Active').map((v) => v.name);
    const list = base.length ? base : ['Prime Valuers & Surveyors (BB Enlisted)'];
    return existing?.valuer && !list.includes(existing.valuer) ? [...list, existing.valuer] : list;
  }, [valuationVendors, existing?.valuer]);

  const insurerOptions = useMemo(() => {
    const base = insuranceCompanies.filter((i) => i.status === 'Active').map((i) => i.name);
    return existing?.insuranceCompany && !base.includes(existing.insuranceCompany) ? [...base, existing.insuranceCompany] : base;
  }, [insuranceCompanies, existing?.insuranceCompany]);

  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const today = todayISO();
  const [loanId, setLoanId] = useState(existing?.loanId ?? loans[0]?.id ?? '');
  const [type, setType] = useState(existing?.type ?? typeOptions[0] ?? 'Land & Building');
  const [mortgageType, setMortgageType] = useState(existing?.mortgageType ?? 'Registered Mortgage');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [ownerName, setOwnerName] = useState(existing?.ownerName ?? '');
  const [location, setLocation] = useState(existing?.location ?? '');
  const [firstMarketValue, setFirstMarketValue] = useState(String(existing?.firstMarketValue ?? existing?.marketValue ?? ''));
  const [firstValuationDate, setFirstValuationDate] = useState(existing?.firstValuationDate ?? existing?.valuationDate ?? today);
  const [marketValue, setMarketValue] = useState(String(existing?.marketValue ?? ''));
  const [forcedSaleValue, setForcedSaleValue] = useState(String(existing?.forcedSaleValue ?? ''));
  const [valuationDate, setValuationDate] = useState(existing?.valuationDate ?? today);
  const [valuer, setValuer] = useState(existing?.valuer ?? vendorOptions[0] ?? 'Prime Valuers & Surveyors (BB Enlisted)');
  const [nextValuationDate, setNextValuationDate] = useState(existing?.nextValuationDate ?? addMonths(existing?.valuationDate ?? today, valMonths));
  const [lienStatus, setLienStatus] = useState<Collateral['lienStatus']>(existing?.lienStatus ?? 'Registered');
  const [status, setStatus] = useState<Collateral['status']>(existing?.status ?? 'Held');

  const [insurancePolicyNo, setInsurancePolicyNo] = useState(existing?.insurancePolicyNo ?? '');
  const [insuranceCompany, setInsuranceCompany] = useState(existing?.insuranceCompany ?? '');
  const [insuranceIssueDate, setInsuranceIssueDate] = useState(existing?.insuranceIssueDate ?? '');
  const [insuranceExpiry, setInsuranceExpiry] = useState(existing?.insuranceExpiry ?? '');
  const [insuredValue, setInsuredValue] = useState(String(existing?.insuredValue ?? ''));

  const [reminderEnabled, setReminderEnabled] = useState(existing?.reminderEnabled ?? true);
  const [reminderDaysBefore, setReminderDaysBefore] = useState(existing?.reminderDaysBefore ?? 60);
  const [smsChannel, setSmsChannel] = useState(existing?.reminderChannels ? existing.reminderChannels.includes('SMS') : true);
  const [emailChannel, setEmailChannel] = useState(existing?.reminderChannels ? existing.reminderChannels.includes('Email') : true);
  const [reminderRecipients, setReminderRecipients] = useState(existing?.reminderRecipients ?? 'Borrower, Assigned RM, Branch Manager');

  const selectedLoan = loans.find((l) => l.id === loanId);
  const selectedCust = selectedLoan ? custMap.get(selectedLoan.customerId) : undefined;
  const selectedTypeConfig = activeSecurityTypes.find((s) => s.name === type);

  const handleTypeChange = (nextType: string) => {
    setType(nextType);
    if (!existing) {
      const cfg = activeSecurityTypes.find((s) => s.name === nextType);
      if (cfg) {
        setMortgageType(cfg.defaultMortgageType);
        setReminderDaysBefore(cfg.defaultInsuranceLeadDays);
        if (valuationDate) setNextValuationDate(addMonths(valuationDate, cfg.valuationValidityMonths || valMonths));
        const mvNum = Number(marketValue);
        if (Number.isFinite(mvNum) && mvNum > 0) {
          setForcedSaleValue(String(Math.round(mvNum * (1 - cfg.defaultFsvHaircutPct / 100))));
        }
      }
    }
  };

  const handleLoanChange = (id: string) => {
    setLoanId(id);
    if (!existing) {
      const l = loans.find((x) => x.id === id);
      const c = l ? custMap.get(l.customerId) : undefined;
      if (c) {
        if (!ownerName) setOwnerName(c.contactPerson ?? c.name);
        if (!location) setLocation(c.address);
      }
    }
  };

  const handlePresentMvChange = (val: string) => {
    setMarketValue(val);
    if (!existing) {
      if (!firstMarketValue || firstMarketValue === marketValue) setFirstMarketValue(val);
      const num = Number(val);
      const haircut = selectedTypeConfig?.defaultFsvHaircutPct ?? 25;
      if (Number.isFinite(num) && num > 0 && !forcedSaleValue) {
        setForcedSaleValue(String(Math.round(num * (1 - haircut / 100))));
      }
    }
  };

  const handleValuationDateChange = (d: string) => {
    setValuationDate(d);
    if (!existing && !firstValuationDate) setFirstValuationDate(d);
    const months = selectedTypeConfig?.valuationValidityMonths ?? valMonths;
    if (d) setNextValuationDate(addMonths(d, months));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const channels: ('SMS' | 'Email')[] = [];
    if (smsChannel) channels.push('SMS');
    if (emailChannel) channels.push('Email');

    const payload: SecurityInput = {
      loanId,
      type,
      mortgageType,
      description,
      ownerName,
      location,
      firstMarketValue: Number(firstMarketValue) || Number(marketValue),
      firstValuationDate: firstValuationDate || valuationDate,
      marketValue: Number(marketValue),
      forcedSaleValue: Number(forcedSaleValue),
      valuationDate,
      valuer,
      nextValuationDate,
      lienStatus,
      status,
      insurancePolicyNo: insurancePolicyNo || undefined,
      insuranceCompany: insuranceCompany || undefined,
      insuranceIssueDate: insuranceIssueDate || undefined,
      insuranceExpiry: insuranceExpiry || undefined,
      insuredValue: insuredValue ? Number(insuredValue) : undefined,
      reminderEnabled,
      reminderDaysBefore,
      reminderChannels: channels.length ? channels : ['SMS'],
      reminderRecipients,
    };

    const res = act(
      () => (existing ? updateSecurity(existing.id, payload) : createSecurity(payload)),
      existing ? 'Security updated' : 'Collateral security registered',
      (c) => `${c.id} · ${c.type}`,
    );
    if (res) onSaved?.(res);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card space-y-3 p-4">
          <h3 className="section-title">Loan, Customer &amp; Security Details</h3>
          <div>
            <label className="label">Loan Account *</label>
            <SearchableSelect
              value={loanId}
              onChange={handleLoanChange}
              disabled={!!existing}
              placeholder="Select loan account…"
              searchThreshold={0}
              options={loans.map((l) => {
                const c = custMap.get(l.customerId);
                return { value: l.id, label: `${l.accountNo} — ${c?.name ?? ''} (${c?.cif ?? '—'})` };
              })}
            />
          </div>
          {selectedCust && (
            <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 flex flex-wrap gap-x-6 gap-y-1">
              <span>CIF: <strong>{selectedCust.cif}</strong></span>
              <span>Customer: <strong>{selectedCust.name}</strong></span>
              <span>Segment: <strong>{selectedCust.borrowerType}</strong></span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Security Type *</label>
              <SearchableSelect
                value={type}
                onChange={handleTypeChange}
                allowEmpty={false}
                options={typeOptions.map((t) => ({ value: t, label: t }))}
                placeholder="Security type"
              />
            </div>
            <div>
              <label className="label">Mortgage / Charge Type *</label>
              <SearchableSelect
                value={mortgageType}
                onChange={setMortgageType}
                allowEmpty={false}
                options={MORTGAGE_TYPES.map((m) => ({ value: m, label: m }))}
                placeholder="Mortgage type"
              />
            </div>
          </div>

          <div>
            <label className="label">Security Description *</label>
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Commercial plot with 5-storey building at Motijheel" required />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Owner / Mortgagor Name *</label>
              <input className="input" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required />
            </div>
            <div>
              <label className="label">Property / Asset Location *</label>
              <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} required />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Lien Status</label>
              <select className="input" value={lienStatus} onChange={(e) => setLienStatus(e.target.value as Collateral['lienStatus'])}>
                {LIEN_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Security Status</label>
              <select className="input" value={status} onChange={(e) => setStatus(e.target.value as Collateral['status'])}>
                {COLL_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card space-y-3 p-4">
            <h3 className="section-title">Valuation History &amp; Schedule</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">First Market Value (৳)</label>
                <input type="number" className="input" min={1} value={firstMarketValue} onChange={(e) => setFirstMarketValue(e.target.value)} placeholder="Same as present if initial" />
              </div>
              <div>
                <label className="label">First Valuation Date</label>
                <input type="date" className="input" max={today} value={firstValuationDate} onChange={(e) => setFirstValuationDate(e.target.value)} />
              </div>
              <div>
                <label className="label">Present Market Value (৳) *</label>
                <input type="number" className="input" min={1} value={marketValue} onChange={(e) => handlePresentMvChange(e.target.value)} required />
              </div>
              <div>
                <label className="label">Forced Sale Value (৳) *</label>
                <input type="number" className="input" min={1} value={forcedSaleValue} onChange={(e) => setForcedSaleValue(e.target.value)} required />
              </div>
              <div>
                <label className="label">Valuation Date *</label>
                <input type="date" className="input" max={today} value={valuationDate} onChange={(e) => handleValuationDateChange(e.target.value)} required />
              </div>
              <div>
                <label className="label">Next Valuation Date</label>
                <input type="date" className="input" value={nextValuationDate} onChange={(e) => setNextValuationDate(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="label">Valuation Vendor *</label>
              <SearchableSelect
                value={valuer}
                onChange={setValuer}
                placeholder="Select valuation vendor…"
                options={vendorOptions.map((v) => ({ value: v, label: v }))}
              />
            </div>
          </div>

          <div className="card space-y-3 p-4">
            <h3 className="section-title">Insurance Policy &amp; Expiry Reminder Settings</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Insurance Policy Number</label>
                <input className="input" value={insurancePolicyNo} onChange={(e) => setInsurancePolicyNo(e.target.value)} placeholder="e.g. POL-2026-01" />
              </div>
              <div>
                <label className="label">Insurance Company</label>
                <SearchableSelect
                  value={insuranceCompany}
                  onChange={setInsuranceCompany}
                  placeholder="Not insured / none"
                  options={insurerOptions.map((ins) => ({ value: ins, label: ins }))}
                />
              </div>
              <div>
                <label className="label">Policy Issue Date</label>
                <input
                  type="date"
                  className="input"
                  value={insuranceIssueDate}
                  onChange={(e) => {
                    setInsuranceIssueDate(e.target.value);
                    if (e.target.value && !insuranceExpiry) setInsuranceExpiry(addDays(e.target.value, 365));
                  }}
                />
              </div>
              <div>
                <label className="label">Expiry Date</label>
                <input type="date" className="input" value={insuranceExpiry} onChange={(e) => setInsuranceExpiry(e.target.value)} />
              </div>
              <div>
                <label className="label">Insured Value (৳)</label>
                <input type="number" className="input" min={0} value={insuredValue} onChange={(e) => setInsuredValue(e.target.value)} />
              </div>
              <div>
                <label className="label">Reminder Lead Window (days)</label>
                <select className="input" value={reminderDaysBefore} onChange={(e) => setReminderDaysBefore(Number(e.target.value))}>
                  <option value={30}>30 days before expiry</option>
                  <option value={60}>60 days before expiry</option>
                  <option value={90}>90 days before expiry</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
              <div className="flex items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5 font-medium">
                  <input type="checkbox" checked={reminderEnabled} onChange={(e) => setReminderEnabled(e.target.checked)} />
                  Reminders enabled
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={smsChannel} onChange={(e) => setSmsChannel(e.target.checked)} />
                  SMS
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={emailChannel} onChange={(e) => setEmailChannel(e.target.checked)} />
                  Email
                </label>
              </div>
              <div>
                <input
                  className="input text-xs"
                  value={reminderRecipients}
                  onChange={(e) => setReminderRecipients(e.target.value)}
                  placeholder="Recipients (e.g. Borrower, RM, Branch Manager)"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2">
        {onCancel && (
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-primary">
          {existing ? 'Save Security Changes' : 'Register Collateral Security'}
        </button>
      </div>
    </form>
  );
}
