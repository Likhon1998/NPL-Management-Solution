import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Building2, Pencil, Plus, Printer, Send, ShieldAlert, TrendingUp, Undo2 } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/modals/Modal';
import { KV, MiniTable, Section, useAct } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { getParamNumber } from '../../services/derived';
import { buildSecurityRows } from '../../services/collateralEngine';
import { sendSimulatedInsuranceReminder } from '../../services/collateralOps';
import { formatBDT, formatDate, formatDateTime, todayISO } from '../../utils/format';
import { SecurityForm } from './SecurityForm';

export function SecurityProfilePage() {
  const { collateralId = '' } = useParams();
  const navigate = useNavigate();
  const act = useAct();

  const collaterals = useCollection('collaterals');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const valuations = useCollection('collateral_valuations');
  const audits = useCollection('audit_logs');
  const [editOpen, setEditOpen] = useState(false);

  const valMonths = getParamNumber('COL_VALUATION_VALIDITY', 36);
  const row = useMemo(
    () =>
      buildSecurityRows(collaterals, loans, customers, valuations, todayISO(), valMonths).find(
        (r) => r.securityId === collateralId,
      ),
    [collaterals, loans, customers, valuations, valMonths, collateralId],
  );

  const securityAudits = useMemo(
    () =>
      audits
        .filter((a) => a.entityId === collateralId || a.description.includes(collateralId))
        .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
        .slice(0, 12),
    [audits, collateralId],
  );

  if (!row) {
    return (
      <div className="card mx-auto mt-10 max-w-lg p-10 text-center">
        <div className="text-lg font-semibold text-navy-800">Security Not Found</div>
        <p className="mt-1 text-sm text-slate-500">This collateral security record may have been removed.</p>
        <Link to="/collateral?tab=list" className="btn btn-primary mt-4">
          Back to Security List
        </Link>
      </div>
    );
  }

  const c = row.collateral;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
        <Link to="/" className="hover:text-navy-700 hover:underline">Dashboard</Link>
        <span>/</span>
        <Link to="/collateral" className="hover:text-navy-700 hover:underline">Customer Collateral Security</Link>
        <span>/</span>
        <Link to="/collateral?tab=list" className="hover:text-navy-700 hover:underline">Security List</Link>
        <span>/</span>
        <span className="font-medium text-slate-700">{c.id}</span>
      </div>
      <PageHeader
        title={c.id}
        titleExtra={<StatusBadge status={c.status} />}
        description={
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-slate-700">{c.type}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span>{c.description}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span>{row.customerName}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span>CIF {row.cif}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span>A/C {row.accountNo}</span>
          </div>
        }
        actions={
          <div className="no-print flex flex-wrap gap-2">
            <button className="btn btn-secondary btn-sm" onClick={() => navigate('/collateral?tab=list')}>
              <ArrowLeft size={14} /> Security list
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => window.print()}>
              <Printer size={14} /> Print
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => setEditOpen(true)}>
              <Pencil size={14} /> Edit security
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => navigate(`/collateral?tab=bb-valuation&col=${c.id}`)}>
              <Plus size={14} /> Add BB valuation
            </button>
            {c.insuranceExpiry && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => act(() => sendSimulatedInsuranceReminder(c.id), 'Simulated insurance reminder logged')}
              >
                <Send size={14} /> Send simulated reminder
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="First Market Value" value={formatBDT(row.firstMarketValue)} hint={`Valued ${formatDate(row.firstValuationDate)}`} icon={Building2} accent="navy" />
        <StatCard label="Present Market Value" value={formatBDT(row.presentMarketValue)} hint={`Change: ${row.valueChangePct >= 0 ? '+' : ''}${row.valueChangePct}% · FSV ${formatBDT(row.forcedSaleValue)}`} icon={TrendingUp} accent="emerald" />
        <StatCard label="Valuations Recorded" value={row.valuationCount} hint={`Next due: ${formatDate(row.nextValuationDate)}`} icon={Building2} accent="sky" />
        <StatCard label="Insurance Status" value={row.insuranceStatus} hint={c.insuranceExpiry ? `Expires ${formatDate(c.insuranceExpiry)}` : 'No active policy'} icon={ShieldAlert} accent={row.insuranceStatus === 'Expired' ? 'red' : row.insuranceStatus === 'Active' ? 'emerald' : 'amber'} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Security & Borrower Overview">
          <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            <KV label="Security ID" value={c.id} />
            <KV label="CIF" value={row.cif} />
            <KV label="Customer" value={row.customer ? <Link to={`/documentation/borrowers/${row.customer.id}`} className="font-medium text-navy-700 hover:underline">{row.customerName}</Link> : row.customerName} />
            <KV label="Loan Account" value={row.loan ? <Link to={`/loan-monitoring/loans/${row.loan.id}`} className="font-semibold text-navy-700 hover:underline">{row.accountNo}</Link> : row.accountNo} />
            <KV label="Security Type" value={c.type} />
            <KV label="Mortgage / Charge Type" value={c.mortgageType} />
            <KV label="Description" value={c.description} />
            <KV label="Owner Name" value={c.ownerName} />
            <KV label="Location" value={c.location} />
            <KV label="Lien / Status" value={<span className="flex gap-1.5"><StatusBadge status={c.lienStatus} /><StatusBadge status={c.status} /></span>} />
          </div>
        </Section>

        <Section title="Valuation & Insurance Details">
          <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            <KV label="First Market Value" value={formatBDT(row.firstMarketValue)} />
            <KV label="First Valuation Date" value={formatDate(row.firstValuationDate)} />
            <KV label="Present Market Value" value={formatBDT(row.presentMarketValue)} />
            <KV label="Present Forced Sale Value" value={formatBDT(row.forcedSaleValue)} />
            <KV label="Valuation Date" value={formatDate(row.valuationDate)} />
            <KV label="Valuation Vendor" value={row.valuationVendor} />
            <KV label="Number of Valuations" value={row.valuationCount} />
            <KV label="Next Valuation Date" value={formatDate(row.nextValuationDate)} />
            <KV label="Insurance Policy No." value={c.insurancePolicyNo ?? '—'} />
            <KV label="Insurance Company" value={c.insuranceCompany ?? '—'} />
            <KV label="Policy Issue Date" value={formatDate(c.insuranceIssueDate)} />
            <KV label="Expiry Date" value={formatDate(c.insuranceExpiry)} />
            <KV label="Reminder Channels" value={c.reminderEnabled ? `${(c.reminderChannels ?? ['SMS']).join(', ')} (${c.reminderDaysBefore ?? 60}d lead)` : 'Disabled'} />
            <KV label="Reminder Recipients" value={c.reminderRecipients ?? 'Borrower, Assigned RM'} />
          </div>
        </Section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section
          title={`BB Valuation History (${row.valuations.length})`}
          action={
            <button className="text-xs font-medium text-navy-600 hover:underline" onClick={() => navigate(`/collateral?tab=bb-valuation&col=${c.id}`)}>
              + Add BB valuation
            </button>
          }
        >
          <MiniTable
            rows={row.valuations}
            empty="No detailed valuation entries yet."
            cols={[
              { header: '#', cell: (v) => `Val #${v.valuationNo}` },
              { header: 'Type', cell: (v) => v.valuationKind },
              { header: 'Date', cell: (v) => formatDate(v.valuationDate) },
              { header: 'Vendor', cell: (v) => v.valuationVendor },
              { header: 'Market Value', right: true, cell: (v) => formatBDT(v.marketValue) },
              { header: 'FSV', right: true, cell: (v) => formatBDT(v.forcedSaleValue) },
            ]}
          />
        </Section>

        <Section title={`Security Audit History (${securityAudits.length})`}>
          <MiniTable
            rows={securityAudits}
            empty="No audit records for this security."
            cols={[
              { header: 'When', cell: (a) => formatDateTime(a.timestamp) },
              { header: 'Actor', cell: (a) => a.userName },
              { header: 'Action', cell: (a) => <span className="font-mono text-[11px]">{a.action}</span> },
              { header: 'Description', cell: (a) => <span className="text-xs text-slate-600">{a.description}</span> },
            ]}
          />
        </Section>
      </div>

      <Modal open={editOpen} onClose={() => setEditOpen(false)} title={`Edit Security — ${c.id}`} size="xl">
        <SecurityForm existing={c} onSaved={() => setEditOpen(false)} onCancel={() => setEditOpen(false)} />
      </Modal>
    </div>
  );
}
