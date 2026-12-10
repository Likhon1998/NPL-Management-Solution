import { Link } from 'react-router-dom';
import type { Loan, LoanClassification } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { CLASS_RANK } from '../../services/infoEngine';
import { isLiveLoan } from '../../services/derived';
import { formatBDT } from '../../utils/format';
import { resolveSubProduct } from '../../utils/subProduct';
import { RmDetailsCell } from '../../components/loan/RmDetails';

const sum = (loans: Loan[], pick: (loan: Loan) => number) => loans.reduce((total, loan) => total + (Number(pick(loan)) || 0), 0);

export function CustomerLoanSummary({
  loans,
  recoveredByLoan,
}: {
  loans: Loan[];
  recoveredByLoan: Map<string, number>;
}) {
  const recovered = loans.reduce((total, loan) => total + (recoveredByLoan.get(loan.id) ?? 0), 0);
  const live = loans.filter(isLiveLoan).length;
  const maxDpd = loans.reduce((max, loan) => Math.max(max, loan.dpd), 0);
  const worst = loans.reduce<LoanClassification>(
    (current, loan) => (CLASS_RANK[loan.classification] > CLASS_RANK[current] ? loan.classification : current),
    'Standard',
  );
  const statuses = [...new Set(loans.map((loan) => loan.status))];

  const totals = [
    ['Associated loans', String(loans.length), `${live} live · ${loans.length - live} closed, settled or written off`],
    ['Total sanctioned', formatBDT(sum(loans, (l) => l.sanctionAmount)), 'Sum of sanction amounts'],
    ['Total disbursed', formatBDT(sum(loans, (l) => l.disbursementAmount)), 'Sum of disbursed amounts'],
    ['Total principal', formatBDT(sum(loans, (l) => l.principalOutstanding)), 'Sum of principal outstanding'],
    ['Total interest', formatBDT(sum(loans, (l) => l.interest)), 'Sum of interest'],
    ['Total penal interest', formatBDT(sum(loans, (l) => l.penalInterest)), 'Sum of penal interest'],
    ['Total charges', formatBDT(sum(loans, (l) => l.charges)), 'Sum of charges'],
    ['Total outstanding', formatBDT(sum(loans, (l) => l.outstanding)), 'Principal + interest + penal + charges'],
    ['Total overdue', formatBDT(sum(loans, (l) => l.overdue)), 'Sum of overdue amounts'],
    ['Total unapplied interest', formatBDT(sum(loans, (l) => l.unappliedInterest)), 'Sum of unapplied interest'],
    ['Total claim', formatBDT(sum(loans, (l) => l.totalClaim)), 'Outstanding + unapplied interest'],
    ['Total recovered', formatBDT(recovered), 'Sum of recoveries on these loans'],
    ['Interest suspense', formatBDT(sum(loans, (l) => l.interestSuspense)), 'Memo balance, not part of the claim'],
    ['Max DPD', `${maxDpd} days`, `Worst classification ${worst}`],
  ] as const;

  return (
    <section className="card mb-4 p-4" data-customer-loan-summary="">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="section-title">Customer details summary across all loans</h3>
          <p className="mt-1 text-xs text-slate-500">
            Consolidated summary of all associated loans, with aggregated totals for this customer.
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {statuses.map((status) => (
            <span key={status} className="rounded bg-slate-100 px-1.5 py-px text-[11px] font-medium text-slate-700">
              {status} {loans.filter((loan) => loan.status === status).length}
            </span>
          ))}
        </div>
      </div>

      {loans.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">This customer has no associated loans.</p>
      ) : (
        <>
          <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {totals.map(([label, value, hint]) => (
              <div key={label} className="rounded-md border border-slate-100 px-2.5 py-1.5">
                <dt className="text-[11px] text-slate-500">{label}</dt>
                <dd className="text-[13px] font-semibold text-navy-900" data-summary-total={label}>{value}</dd>
                <div className="text-[10px] text-slate-400">{hint}</div>
              </div>
            ))}
          </dl>

          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-max border-collapse text-xs">
              <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-2 py-1.5">Account</th>
                  <th className="px-2 py-1.5">Product</th>
                  <th className="px-2 py-1.5">RM</th>
                  <th className="px-2 py-1.5">Status</th>
                  <th className="px-2 py-1.5 text-right">Sanction</th>
                  <th className="px-2 py-1.5 text-right">Disbursed</th>
                  <th className="px-2 py-1.5 text-right">Principal</th>
                  <th className="px-2 py-1.5 text-right">Outstanding</th>
                  <th className="px-2 py-1.5 text-right">Overdue</th>
                  <th className="px-2 py-1.5 text-right">Total claim</th>
                  <th className="px-2 py-1.5 text-right">Recovered</th>
                  <th className="px-2 py-1.5 text-right">DPD</th>
                  <th className="px-2 py-1.5">Class</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loans.map((loan) => (
                  <tr key={loan.id}>
                    <td className="px-2 py-1.5"><Link className="font-medium text-navy-700 hover:underline" to={`/loan-monitoring/loans/${loan.id}`}>{loan.accountNo}</Link></td>
                    <td className="px-2 py-1.5">{loan.product} · {resolveSubProduct(loan)}</td>
                    <td className="px-2 py-1.5"><RmDetailsCell rmId={loan.rmId} /></td>
                    <td className="px-2 py-1.5"><StatusBadge status={loan.status} /></td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(loan.sanctionAmount)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(loan.disbursementAmount)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(loan.principalOutstanding)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(loan.outstanding)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(loan.overdue)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(loan.totalClaim)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(recoveredByLoan.get(loan.id) ?? 0)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{loan.dpd}</td>
                    <td className="px-2 py-1.5"><StatusBadge status={loan.classification} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-navy-200 bg-navy-50/60 font-semibold text-navy-900" data-summary-totals-row="">
                  <td className="px-2 py-1.5" colSpan={4}>Total · {loans.length} loan(s)</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(sum(loans, (l) => l.sanctionAmount))}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(sum(loans, (l) => l.disbursementAmount))}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(sum(loans, (l) => l.principalOutstanding))}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(sum(loans, (l) => l.outstanding))}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(sum(loans, (l) => l.overdue))}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(sum(loans, (l) => l.totalClaim))}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatBDT(recovered)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{maxDpd}</td>
                  <td className="px-2 py-1.5">{worst}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
