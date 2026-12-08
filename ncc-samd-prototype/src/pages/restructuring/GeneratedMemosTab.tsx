import { useEffect, useMemo, useState } from 'react';
import { FileText, Printer, RefreshCw } from 'lucide-react';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Banner, useAct } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { buildProposalMemoData } from '../../services/restructuringEngine';
import { generateProposalMemo } from '../../services/restructuringOps';
import { formatBDT, formatDate, formatDateTime } from '../../utils/format';
import { renderTemplate } from '../../utils/template';
import { useBank } from '../../theme/bankTheme';

export function GeneratedMemosTab({ selectedId }: { selectedId?: string }) {
  const bank = useBank();
  const proposals = useCollection('restructurings');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const branches = useCollection('branches');
  const rms = useCollection('rms');
  const templates = useCollection('reschedule_templates');
  const act = useAct();

  const sorted = useMemo(
    () => [...proposals].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    [proposals],
  );
  const [activeId, setActiveId] = useState(selectedId || sorted[0]?.id || '');
  const [query, setQuery] = useState('');
  const [overrideTemplateId, setOverrideTemplateId] = useState('');

  useEffect(() => {
    if (selectedId && sorted.some((p) => p.id === selectedId)) {
      setActiveId(selectedId);
      setOverrideTemplateId('');
    }
  }, [selectedId, sorted]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((p) => {
      const loan = loans.find((l) => l.id === p.loanId);
      const cust = loan ? customers.find((c) => c.id === loan.customerId) : undefined;
      return `${p.id} ${p.memoRef ?? ''} ${p.type} ${loan?.accountNo ?? ''} ${cust?.name ?? ''}`.toLowerCase().includes(q);
    });
  }, [sorted, query, loans, customers]);

  const current = sorted.find((p) => p.id === activeId) ?? sorted[0];
  const memo = useMemo(
    () => (current ? buildProposalMemoData(current, loans, customers, branches, rms) : undefined),
    [current, loans, customers, branches, rms],
  );
  const activeTemplates = useMemo(
    () => templates.filter((t) => t.status === 'Active'),
    [templates],
  );
  const effectiveTemplate = useMemo(() => {
    if (!current) return undefined;
    if (overrideTemplateId) return templates.find((t) => t.id === overrideTemplateId);
    if (current.templateId) return templates.find((t) => t.id === current.templateId);
    return activeTemplates.find((t) => t.proposalType === current.type) ?? activeTemplates[0];
  }, [current, overrideTemplateId, templates, activeTemplates]);

  const renderedNarrative = useMemo(() => {
    if (!memo || !effectiveTemplate) return '';
    return renderTemplate(effectiveTemplate.memoBodyTemplate, {
      borrowerName: memo.customer?.name ?? 'Borrower',
      accountNo: memo.loan?.accountNo ?? memo.proposal.loanId,
      existingOutstanding: formatBDT(memo.existingOutstanding),
      downPaymentAmount: formatBDT(memo.downPaymentAmount),
      downPaymentPct: memo.proposal.downPaymentPct,
      newInterestRate: memo.proposal.newInterestRate,
      newTenureMonths: memo.proposal.newTenureMonths,
      gracePeriodMonths: memo.gracePeriodMonths,
      graceExpiryDate: formatDate(memo.graceExpiryDate),
      graceInterestTreatment: memo.graceInterestTreatment,
    });
  }, [memo, effectiveTemplate]);

  return (
    <div className="space-y-4">
      <Banner tone="warning" title="Generated Credit & Approval Memos (Simulated)">
        Memos render all 17 rescheduling, restructuring and OTS parameters alongside approval history. Original loan ledger balances remain strictly unchanged.
      </Banner>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Selector sidebar */}
        <div className="card p-3 lg:col-span-4 print:hidden">
          <div className="mb-2 flex items-center justify-between">
            <div className="section-title">Proposal Memos ({filtered.length})</div>
          </div>
          <input
            className="input mb-2"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by ID, memo ref, customer or loan…"
          />
          <div className="max-h-[540px] space-y-1.5 overflow-y-auto pr-1">
            {filtered.map((p) => {
              const loan = loans.find((l) => l.id === p.loanId);
              const cust = loan ? customers.find((c) => c.id === loan.customerId) : undefined;
              const isSelected = p.id === current?.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveId(p.id)}
                  className={`w-full rounded-lg border p-2.5 text-left transition ${
                    isSelected ? 'border-navy-600 bg-navy-50' : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-navy-900">{p.id} · {p.type}</span>
                    <StatusBadge status={p.status} />
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-700">{cust?.name ?? 'Borrower'}</div>
                  <div className="text-[11px] text-slate-500">
                    {loan?.accountNo ?? p.loanId} · {p.memoRef ?? 'Draft Ref'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Printable Memo Canvas */}
        <div className="lg:col-span-8">
          {!memo ? (
            <div className="card p-10 text-center text-sm text-slate-400">Select a proposal to preview its memo.</div>
          ) : (
            <div className="card space-y-4 p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-red-700">
                    {bank.legal} · Special Asset Management Division
                  </div>
                  <h3 className="mt-0.5 text-lg font-bold text-navy-900">
                    {effectiveTemplate ? effectiveTemplate.memoTitle : `OFFICE CREDIT MEMORANDUM — ${memo.proposal.type.toUpperCase()}`}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>Memo Ref: <b className="text-navy-800">{memo.memoRef}</b></span>
                    <span>·</span>
                    <span>Proposal ID: <b>{memo.proposal.id}</b></span>
                    <span>·</span>
                    <span>Generated: {formatDateTime(memo.generatedAt)}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  <select
                    aria-label="Memo template"
                    className="input w-auto max-w-[230px] py-1 text-xs"
                    value={effectiveTemplate?.id ?? ''}
                    onChange={(e) => setOverrideTemplateId(e.target.value)}
                  >
                    <option value="">Default memo layout</option>
                    {activeTemplates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.proposalType})
                      </option>
                    ))}
                  </select>
                  <StatusBadge status={memo.proposal.status} />
                  <StatusBadge status="Simulated" />
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => act(() => generateProposalMemo(memo.proposal.id), 'Memo reference & timestamp refreshed')}
                  >
                    <RefreshCw size={13} /> Refresh Memo
                  </button>
                  <button className="btn btn-primary btn-sm" onClick={() => window.print()}>
                    <Printer size={13} /> Print / PDF
                  </button>
                </div>
              </div>

              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                SIMULATED PROPOSAL MEMO — Original Loan Account Balance ({formatBDT(memo.loan?.outstanding ?? memo.existingOutstanding)}) is preserved unchanged in the core ledger.
              </div>

              {effectiveTemplate && renderedNarrative && (
                <div className="rounded-lg border border-navy-100 bg-navy-50/40 p-3 text-xs leading-relaxed text-slate-700">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-navy-800">
                    <span>Executive Summary ({effectiveTemplate.name})</span>
                    <span className="text-[10px] font-normal text-slate-500">Template: {effectiveTemplate.code}</span>
                  </div>
                  <p>{renderedNarrative}</p>
                  <p className="mt-2 border-t border-navy-100 pt-1.5 text-[11px] text-slate-500">
                    <b>Regulatory Reference:</b> {effectiveTemplate.regulatoryNotes}
                  </p>
                </div>
              )}

              {/* Section 1: Borrower & Facility Particulars */}
              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-navy-800">
                  <FileText size={13} /> 1. Borrower &amp; Facility Particulars
                </h4>
                <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs sm:grid-cols-3">
                  <div><span className="text-slate-500">Borrower:</span> <b className="text-slate-800">{memo.customer?.name ?? '—'}</b></div>
                  <div><span className="text-slate-500">CIF:</span> <b className="text-slate-800">{memo.customer?.cif ?? '—'}</b></div>
                  <div><span className="text-slate-500">Loan Account:</span> <b className="text-navy-800">{memo.loan?.accountNo ?? memo.proposal.loanId}</b></div>
                  <div><span className="text-slate-500">Branch:</span> <b className="text-slate-800">{memo.branch?.name ?? '—'}</b></div>
                  <div><span className="text-slate-500">Assigned RM:</span> <b className="text-slate-800">{memo.rm?.name ?? '—'}</b></div>
                  <div><span className="text-slate-500">Classification / DPD:</span> <b className="text-slate-800">{memo.loan ? `${memo.loan.classification} (${memo.loan.dpd}d)` : '—'}</b></div>
                </div>
              </div>

              {/* Section 2: Complete Proposal Schedule */}
              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-navy-800">
                  2. Proposed Terms &amp; Regulatory Schedule
                </h4>
                <table className="w-full border-collapse text-xs">
                  <tbody className="divide-y divide-slate-200 border border-slate-200">
                    {[
                      ['Proposal Type', `${memo.proposal.type} (Simulated)`],
                      ['Existing Outstanding', formatBDT(memo.existingOutstanding)],
                      ['Proposed Terms', memo.proposal.proposedTerms ?? memo.proposal.reason],
                      ['Grace Period', `${memo.gracePeriodMonths} months`],
                      ['Grace Period Expiry Date', formatDate(memo.graceExpiryDate)],
                      ['Grace Period Interest Treatment', memo.graceInterestTreatment],
                      ['New Disbursement Amount', memo.newDisbursementAmount > 0 ? formatBDT(memo.newDisbursementAmount) : 'Not applicable (BDT 0)'],
                      ['Number of Rescheduling Times', `Cycle #${memo.rescheduleCount}`],
                      ['Down-Payment Amount & %', `${formatBDT(memo.downPaymentAmount)} (${memo.proposal.downPaymentPct}%)`],
                      ['Adjustment Date', formatDate(memo.proposal.adjustmentDate ?? memo.proposal.requestDate)],
                      ['Proposed Interest Rate', `${memo.proposal.newInterestRate}% p.a.`],
                      ['Installment Amount (EMI)', `${formatBDT(memo.proposal.newEmi)} / month`],
                      ['Proposed Tenure', `${memo.proposal.newTenureMonths} months`],
                      ...(memo.proposal.type === 'OTS / Compromise'
                        ? [
                            ['OTS Compromise Offer', formatBDT(memo.proposal.otsOfferAmount ?? 0)],
                            ['Simulated OTS Waiver', formatBDT(memo.proposal.otsWaiverAmount ?? 0)],
                          ]
                        : []),
                      ['Remarks / Justification', memo.proposal.remarks ?? memo.proposal.reason],
                    ].map(([k, v]) => (
                      <tr key={k}>
                        <td className="w-56 bg-slate-50 px-3 py-2 font-medium text-slate-600">{k}</td>
                        <td className="px-3 py-2 text-slate-900">{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Section 3: Approval & Simulation Sign-off */}
              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-navy-800">
                  3. Supervisor Approval &amp; Audit Sign-off
                </h4>
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 p-3 text-xs sm:grid-cols-2">
                  <div>
                    <div className="text-slate-500">Current Workflow Status</div>
                    <div className="mt-0.5 font-semibold text-navy-900">{memo.proposal.status} (Simulated)</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Approving Authority</div>
                    <div className="mt-0.5 font-semibold text-navy-900">{memo.proposal.approver ?? 'Awaiting Supervisor Sign-off'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Decision / Simulated Execution Timestamp</div>
                    <div className="mt-0.5 text-slate-800">
                      {memo.proposal.simulatedExecutedAt
                        ? `Executed (Simulated): ${formatDateTime(memo.proposal.simulatedExecutedAt)}`
                        : memo.proposal.approvedAt
                          ? `Decided: ${formatDateTime(memo.proposal.approvedAt)}`
                          : 'Pending review'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Supervisor Remarks</div>
                    <div className="mt-0.5 text-slate-800">{memo.proposal.approvalRemarks ?? '—'}</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
