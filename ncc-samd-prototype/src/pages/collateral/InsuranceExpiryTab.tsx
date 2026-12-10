import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Bell, CheckCircle2, Mail, MessageSquare, Send, Settings, ShieldAlert, ShieldX } from 'lucide-react';
import type { Collateral } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/modals/Modal';
import { FormModal } from '../../components/modals/FormModal';
import { Banner, Section, useAct } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { assignedRmFilter } from '../../utils/rmFilter';
import { getParamNumber } from '../../services/derived';
import { buildSecurityRows, INSURANCE_STATUSES, type SecurityRow } from '../../services/collateralEngine';
import {
  applyDefaultReminderRuleToExpiring,
  sendSimulatedInsuranceReminder,
  updateSecurityReminderSettings,
} from '../../services/collateralOps';
import { updateRecord } from '../../services/repository';
import { addDays, formatBDT, formatDate, todayISO } from '../../utils/format';
import { insuranceCompanyOptions, toOptions } from '../../utils/options';

type WindowFilter = 'all' | 'expired' | 'within60' | 'within90' | 'active' | 'uninsured';

export function InsuranceExpiryTab() {
  const collaterals = useCollection('collaterals');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const valuations = useCollection('collateral_valuations');
  const refs = useRefs();
  const act = useAct();

  const [windowFilter, setWindowFilter] = useState<WindowFilter>('all');
  const [renewTarget, setRenewTarget] = useState<Collateral | null>(null);
  const [configTarget, setConfigTarget] = useState<Collateral | null>(null);

  // Bulk / default reminder configuration panel
  const [bulkEnabled, setBulkEnabled] = useState(true);
  const [bulkDays, setBulkDays] = useState(60);
  const [bulkSms, setBulkSms] = useState(true);
  const [bulkEmail, setBulkEmail] = useState(true);
  const [bulkRecipients, setBulkRecipients] = useState('Borrower, Assigned RM, Branch Manager');

  // Per-row modal reminder settings
  const [rowEnabled, setRowEnabled] = useState(true);
  const [rowDays, setRowDays] = useState(60);
  const [rowSms, setRowSms] = useState(true);
  const [rowEmail, setRowEmail] = useState(true);
  const [rowRecipients, setRowRecipients] = useState('');

  const valMonths = getParamNumber('COL_VALUATION_VALIDITY', 36);
  const allRows = useMemo(
    () =>
      buildSecurityRows(collaterals, loans, customers, valuations, todayISO(), valMonths)
        .filter((r) => r.collateral.status === 'Held' || r.collateral.status === 'Under Auction')
        .map((r) => ({ ...r, id: r.securityId })),
    [collaterals, loans, customers, valuations, valMonths],
  );

  const counts = useMemo(() => {
    const active = allRows.filter((r) => r.insuranceStatus === 'Active').length;
    const exp60 = allRows.filter((r) => r.insuranceStatus === 'Expiring (≤60d)').length;
    const exp61to90 = allRows.filter((r) => r.insuranceStatus === 'Expiring (61–90d)').length;
    const within90 = exp60 + exp61to90;
    const expired = allRows.filter((r) => r.insuranceStatus === 'Expired').length;
    const uninsured = allRows.filter((r) => r.insuranceStatus === 'Not insured').length;
    return { active, exp60, exp61to90, within90, expired, uninsured };
  }, [allRows]);

  const visibleRows = useMemo(() => {
    return allRows
      .filter((r) => {
        if (windowFilter === 'expired') return r.insuranceStatus === 'Expired';
        if (windowFilter === 'within60') return r.insuranceStatus === 'Expiring (≤60d)';
        if (windowFilter === 'within90') return r.insuranceStatus === 'Expiring (≤60d)' || r.insuranceStatus === 'Expiring (61–90d)';
        if (windowFilter === 'active') return r.insuranceStatus === 'Active';
        if (windowFilter === 'uninsured') return r.insuranceStatus === 'Not insured';
        return true;
      })
      .sort((a, b) => (a.daysToExpiry ?? 9999) - (b.daysToExpiry ?? 9999));
  }, [allRows, windowFilter]);

  type Row = SecurityRow & { id: string };

  const openConfigModal = (c: Collateral) => {
    setConfigTarget(c);
    setRowEnabled(c.reminderEnabled ?? true);
    setRowDays(c.reminderDaysBefore ?? 60);
    setRowSms(c.reminderChannels ? c.reminderChannels.includes('SMS') : true);
    setRowEmail(c.reminderChannels ? c.reminderChannels.includes('Email') : true);
    setRowRecipients(c.reminderRecipients ?? 'Borrower, Assigned RM, Branch Manager');
  };

  const saveBulkReminders = (e: React.FormEvent) => {
    e.preventDefault();
    const channels: ('SMS' | 'Email')[] = [];
    if (bulkSms) channels.push('SMS');
    if (bulkEmail) channels.push('Email');
    act(
      () =>
        applyDefaultReminderRuleToExpiring({
          reminderEnabled: bulkEnabled,
          reminderDaysBefore: bulkDays,
          reminderChannels: channels,
          reminderRecipients: bulkRecipients,
        }),
      'Insurance reminder settings applied across insured securities',
      (n) => `${n} policy setting(s) updated`,
    );
  };

  const saveRowReminders = () => {
    if (!configTarget) return;
    const channels: ('SMS' | 'Email')[] = [];
    if (rowSms) channels.push('SMS');
    if (rowEmail) channels.push('Email');
    const res = act(
      () =>
        updateSecurityReminderSettings(configTarget.id, {
          reminderEnabled: rowEnabled,
          reminderDaysBefore: rowDays,
          reminderChannels: channels,
          reminderRecipients: rowRecipients,
        }),
      'Security reminder configuration saved',
    );
    if (res) setConfigTarget(null);
  };

  const columns: Column<Row>[] = [
    {
      key: 'security',
      header: 'Security / CIF / Customer',
      accessor: (r) => `${r.securityId} ${r.cif} ${r.customerName} ${r.accountNo} ${r.collateral.type}`,
      render: (r) => (
        <div>
          <Link to={`/collateral/securities/${r.securityId}`} className="font-semibold text-navy-800 hover:underline">
            {r.securityId} · {r.collateral.type}
          </Link>
          <div className="text-[11px] text-slate-500">
            {r.customerName} ({r.cif}) · {r.accountNo}
          </div>
        </div>
      ),
    },
    {
      key: 'policy',
      header: 'Policy & Insurer',
      accessor: (r) => `${r.collateral.insurancePolicyNo ?? ''} ${r.collateral.insuranceCompany ?? ''}`,
      render: (r) =>
        r.collateral.insurancePolicyNo ? (
          <div className="text-xs">
            <div className="font-medium text-slate-800">{r.collateral.insurancePolicyNo}</div>
            <div className="text-[11px] text-slate-500">{r.collateral.insuranceCompany}</div>
          </div>
        ) : (
          <span className="text-xs text-slate-400">Not insured</span>
        ),
    },
    {
      key: 'issueExpiry',
      header: 'Issue / Expiry Date',
      accessor: (r) => r.collateral.insuranceExpiry ?? '9999-12-31',
      render: (r) => (
        <div className="text-xs">
          <div>Exp: <b>{formatDate(r.collateral.insuranceExpiry)}</b></div>
          <div className="text-[10px] text-slate-400">Issued: {formatDate(r.collateral.insuranceIssueDate)}</div>
        </div>
      ),
    },
    {
      key: 'insuredValue',
      header: 'Insured Value',
      align: 'right',
      accessor: (r) => r.collateral.insuredValue ?? 0,
      render: (r) => (r.collateral.insuredValue ? formatBDT(r.collateral.insuredValue) : '—'),
    },
    {
      key: 'insuranceStatus',
      header: 'Status / Window',
      accessor: (r) => r.insuranceStatus,
      render: (r) => (
        <div>
          <StatusBadge status={r.insuranceStatus} />
          {r.daysToExpiry !== undefined && (
            <div className="mt-0.5 text-[10px] text-slate-500">
              {r.daysToExpiry < 0 ? `${-r.daysToExpiry}d overdue` : `${r.daysToExpiry}d remaining`}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'reminder',
      header: 'Reminder Channels & Recipients',
      accessor: (r) => r.collateral.reminderRecipients ?? '',
      render: (r) => (
        <div className="text-[11px]">
          <div className="flex items-center gap-1 font-medium text-slate-700">
            {r.collateral.reminderEnabled ? (
              <>
                {(r.collateral.reminderChannels ?? ['SMS']).map((ch) => (
                  <span key={ch} className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                    {ch === 'SMS' ? <MessageSquare size={10} /> : <Mail size={10} />}
                    {ch}
                  </span>
                ))}
                <span className="text-slate-400">({r.collateral.reminderDaysBefore ?? 60}d)</span>
              </>
            ) : (
              <span className="text-slate-400">Disabled</span>
            )}
          </div>
          <div className="line-clamp-1 max-w-[180px] text-slate-500">{r.collateral.reminderRecipients ?? 'Borrower, Assigned RM'}</div>
        </div>
      ),
    },
  ];

  const filters: FilterDef<Row>[] = [
    { key: 'insuranceStatus', label: 'Insurance Status', options: toOptions(INSURANCE_STATUSES), accessor: (r) => r.insuranceStatus },
    {
      key: 'type',
      label: 'Security Type',
      options: [...new Set(allRows.map((r) => r.collateral.type))].map((t) => ({ value: t, label: t })),
      accessor: (r) => r.collateral.type,
    },
    assignedRmFilter(refs.rms.values(), (r) => r.loan?.rmId),
  ];

  return (
    <div className="space-y-4">
      <Banner tone="info" title="Insurance Expiry Monitoring & Reminder Configuration (60-Day / 90-Day Windows)">
        Monitor active, 60-day expiring, 90-day expiring, and expired insurance policies across held securities. Configure reminder recipients and channels (SMS / Email) and trigger simulated reminders logged in Reminder History &amp; Audit Log.
      </Banner>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Active insurance (>90d)" value={counts.active} icon={CheckCircle2} accent="emerald" onClick={() => setWindowFilter('active')} />
        <StatCard label="Expiring within 60 days" value={counts.exp60} hint="Immediate renewal priority" icon={ShieldAlert} accent="amber" onClick={() => setWindowFilter('within60')} />
        <StatCard label="Expiring within 90 days" value={counts.within90} hint={`${counts.exp60} ≤60d + ${counts.exp61to90} (61–90d)`} icon={Bell} accent="sky" onClick={() => setWindowFilter('within90')} />
        <StatCard label="Expired insurance" value={counts.expired} hint="Coverage lapsed" icon={ShieldX} accent="red" onClick={() => setWindowFilter('expired')} />
        <StatCard label="Uninsured held assets" value={counts.uninsured} icon={BadgeCheck} accent="violet" onClick={() => setWindowFilter('uninsured')} />
      </div>

      {/* Configure Reminder Recipients & Channels */}
      <Section title="Configure Default Reminder Recipients & Channels" subtitle="Apply lead window, delivery channels and recipients across all insured securities">
        <form onSubmit={saveBulkReminders} className="grid grid-cols-1 gap-3 md:grid-cols-5 md:items-end">
          <div>
            <label className="label">Lead Window</label>
            <select className="input" value={bulkDays} onChange={(e) => setBulkDays(Number(e.target.value))}>
              <option value={30}>30 days before expiry</option>
              <option value={60}>60 days before expiry</option>
              <option value={90}>90 days before expiry</option>
            </select>
          </div>
          <div>
            <label className="label">Channels</label>
            <div className="flex h-9 items-center gap-3 rounded-md border border-slate-300 bg-white px-3 text-xs">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={bulkSms} onChange={(e) => setBulkSms(e.target.checked)} /> SMS
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={bulkEmail} onChange={(e) => setBulkEmail(e.target.checked)} /> Email
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={bulkEnabled} onChange={(e) => setBulkEnabled(e.target.checked)} /> Active
              </label>
            </div>
          </div>
          <div className="md:col-span-2">
            <label className="label">Recipients (roles, emails or phones)</label>
            <input
              className="input"
              value={bulkRecipients}
              onChange={(e) => setBulkRecipients(e.target.value)}
              placeholder="Borrower, Assigned RM, Branch Manager, recovery@ncc.test"
            />
          </div>
          <div>
            <button type="submit" className="btn btn-primary w-full">
              <Settings size={14} /> Apply to insured policies
            </button>
          </div>
        </form>
      </Section>

      {/* Window Quick Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ['all', `All (${allRows.length})`],
            ['expired', `Expired (${counts.expired})`],
            ['within60', `Expiring ≤60 days (${counts.exp60})`],
            ['within90', `Upcoming ≤90 days (${counts.within90})`],
            ['active', `Active >90 days (${counts.active})`],
            ['uninsured', `Not insured (${counts.uninsured})`],
          ] as [WindowFilter, string][]
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setWindowFilter(k)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
              windowFilter === k ? 'border-navy-700 bg-navy-700 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      <DataTable<Row>
        data={visibleRows}
        columns={columns}
        filters={filters}
        exportName="insurance_expiry_dashboard"
        exportModule="Customer Collateral Security"
        searchPlaceholder="Search by security ID, policy, customer, CIF or loan…"
        searchText={(r) => `${r.securityId} ${r.cif} ${r.customerName} ${r.accountNo} ${r.collateral.insurancePolicyNo ?? ''} ${r.collateral.insuranceCompany ?? ''}`}
        actions={(r) => (
          <div className="flex justify-end gap-1">
            <button
              className="btn btn-secondary btn-sm"
              title="Configure reminders"
              onClick={() => openConfigModal(r.collateral)}
            >
              <Settings size={13} />
            </button>
            <button
              className="btn btn-secondary btn-sm"
              title="Send simulated reminder"
              onClick={() =>
                act(
                  () => sendSimulatedInsuranceReminder(r.securityId),
                  `Simulated insurance reminder logged (${(r.collateral.reminderChannels ?? ['SMS']).join(' & ')})`,
                )
              }
            >
              <Send size={13} /> Remind
            </button>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => setRenewTarget(r.collateral)}
            >
              Renew
            </button>
          </div>
        )}
      />

      {/* Renew Insurance Modal */}
      <FormModal
        open={!!renewTarget}
        title="Renew Insurance Policy"
        subtitle={renewTarget ? `${renewTarget.id} · ${renewTarget.type}` : undefined}
        size="sm"
        fields={[
          { name: 'insurancePolicyNo', label: 'Policy number', type: 'text', required: true },
          { name: 'insuranceCompany', label: 'Insurance company', type: 'select', required: true, options: insuranceCompanyOptions, hint: 'Populated from Module 12 → Insurance Company Registry' },
          { name: 'insuranceIssueDate', label: 'Issue date', type: 'date', required: true },
          { name: 'insuranceExpiry', label: 'New expiry date', type: 'date', required: true, validate: (v) => (v <= todayISO() ? 'Expiry must be in the future' : undefined) },
        ]}
        defaultValues={
          renewTarget
            ? {
                insurancePolicyNo: renewTarget.insurancePolicyNo ?? `POL-REN-${renewTarget.id}`,
                insuranceCompany: renewTarget.insuranceCompany ?? 'Green Delta Insurance ',
                insuranceIssueDate: todayISO(),
                insuranceExpiry: addDays(todayISO(), 365),
              }
            : {}
        }
        submitLabel="Renew policy"
        onClose={() => setRenewTarget(null)}
        onSubmit={(v) => {
          if (!renewTarget) return;
          act(
            () =>
              updateRecord(
                'collaterals',
                renewTarget.id,
                {
                  insurancePolicyNo: String(v.insurancePolicyNo),
                  insuranceCompany: String(v.insuranceCompany),
                  insuranceIssueDate: String(v.insuranceIssueDate),
                  insuranceExpiry: String(v.insuranceExpiry),
                },
                { action: 'INSURANCE_RENEWED', description: `Insurance renewed for ${renewTarget.id} until ${String(v.insuranceExpiry)}` },
              ),
            'Insurance policy renewed',
          );
          setRenewTarget(null);
        }}
      />

      {/* Per-Security Reminder Settings Modal */}
      <Modal
        open={!!configTarget}
        onClose={() => setConfigTarget(null)}
        title={configTarget ? `Reminder Settings — ${configTarget.id}` : ''}
        subtitle={configTarget ? `${configTarget.type} · Policy ${configTarget.insurancePolicyNo ?? 'N/A'}` : ''}
        size="md"
        footer={
          <div className="flex gap-2">
            <button className="btn btn-secondary" onClick={() => setConfigTarget(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={saveRowReminders}>Save settings</button>
          </div>
        }
      >
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={rowEnabled} onChange={(e) => setRowEnabled(e.target.checked)} />
            Enable automatic insurance expiry reminders for this security
          </label>
          <div>
            <label className="label">Lead Days Before Expiry</label>
            <select className="input" value={rowDays} onChange={(e) => setRowDays(Number(e.target.value))}>
              <option value={30}>30 days</option>
              <option value={60}>60 days</option>
              <option value={90}>90 days</option>
            </select>
          </div>
          <div>
            <label className="label">Channels</label>
            <div className="flex gap-4 text-xs">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={rowSms} onChange={(e) => setRowSms(e.target.checked)} /> SMS (Simulated)
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={rowEmail} onChange={(e) => setRowEmail(e.target.checked)} /> Email (Simulated)
              </label>
            </div>
          </div>
          <div>
            <label className="label">Recipients</label>
            <input className="input" value={rowRecipients} onChange={(e) => setRowRecipients(e.target.value)} placeholder="Borrower, Assigned RM, Branch Manager" />
          </div>
        </div>
      </Modal>
    </div>
  );
}
