import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Banner } from '../../components/rm/ui';
import { TimelineView } from '../../components/docs/TimelineView';
import { useCollection } from '../../hooks/useData';
import { useTimelineData } from '../../hooks/useModuleData';
import { buildTimeline } from '../../services/infoEngine';

/** Recovery Activity Timeline: every recovery action across a borrower, a loan or the whole portfolio. */
export function TimelineTab() {
  const data = useTimelineData();
  const customers = useCollection('customers');
  const loans = useCollection('loans');
  const [params] = useSearchParams();
  const [customerId, setCustomerId] = useState(params.get('customer') ?? '');
  const [loanId, setLoanId] = useState(params.get('loan') ?? '');
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const pickable = useMemo(() => customers.filter((c) => !term || `${c.name} ${c.cif} ${c.businessName}`.toLowerCase().includes(term)).slice(0, 120), [customers, term]);
  const myLoans = loans.filter((l) => l.customerId === customerId);
  const events = useMemo(() => buildTimeline(data, { customerId: customerId || undefined, loanId: loanId || undefined }), [data, customerId, loanId]);

  return (
    <div className="space-y-4">
      <div className="card p-3">
        <div className="grid gap-3 md:grid-cols-3">
          <div>
            <label className="label">Find borrower</label>
            <input className="input" placeholder="Search name, CIF, business…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search borrowers" />
          </div>
          <div>
            <label className="label">Borrower</label>
            <select className="input" value={customerId} aria-label="Borrower" onChange={(e) => { setCustomerId(e.target.value); setLoanId(''); }}>
              <option value="">All borrowers (portfolio-wide)</option>
              {customerId && !pickable.some((c) => c.id === customerId) && <option value={customerId}>{customers.find((c) => c.id === customerId)?.name}</option>}
              {pickable.map((c) => <option key={c.id} value={c.id}>{c.name} – {c.cif}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Loan account</label>
            <select className="input" value={loanId} aria-label="Loan account" disabled={!customerId} onChange={(e) => setLoanId(e.target.value)}>
              <option value="">{customerId ? 'All loans of the borrower' : 'Select a borrower first'}</option>
              {myLoans.map((l) => <option key={l.id} value={l.id}>{l.accountNo} – {l.product}</option>)}
            </select>
          </div>
        </div>
      </div>
      {!customerId && <Banner tone="info">Showing the latest activity across the whole portfolio. Pick a borrower to see their complete recovery history.</Banner>}
      <TimelineView events={events} exportName={customerId ? `timeline_${customerId}${loanId ? `_${loanId}` : ''}` : 'recovery_timeline_portfolio'} showBorrower={!customerId} />
    </div>
  );
}
