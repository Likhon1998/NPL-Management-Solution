import { useMemo, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { ChevronDown, ChevronUp, ExternalLink, Search, UserRound } from 'lucide-react';
import type { Customer, Loan, LoanClassification } from '../../types';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { StatusBadge } from '../../components/common/StatusBadge';
import { EmptyState } from '../../components/common/States';
import { useRefs } from '../../hooks/useData';
import { useVisibleCustomers, useVisibleLoans } from '../../hooks/useDataScope';
import { CLASSIFICATIONS } from '../../utils/classification';
import { formatBDT, formatBDTCompact } from '../../utils/format';
import { isLiveLoan } from '../../services/derived';
import { loanDetailsPath } from '../../components/monitoring/links';
import { assignedRmOptions, matchesAnyAssignedRm } from '../../utils/rmFilter';
import { CustomersTab } from './CustomersTab';

type Scope = 'all' | 'name' | 'cif' | 'account' | 'phone' | 'id';
const SCOPES: { key: Scope; label: string }[] = [
  { key: 'all', label: 'All fields' },
  { key: 'name', label: 'Borrower name' },
  { key: 'cif', label: 'CIF' },
  { key: 'account', label: 'Account no.' },
  { key: 'phone', label: 'Mobile' },
  { key: 'id', label: 'NID / TIN' },
];

interface Result {
  c: Customer;
  loans: Loan[];
  outstanding: number;
  claim: number;
  overdue: number;
  worst: LoanClassification;
}

/** Borrower search (by name, CIF, account no. …) with a borrower drawer; the borrower master (add / edit / delete) sits below. */
export function BorrowerSearchTab() {
  const customers = useVisibleCustomers();
  const allLoans = useVisibleLoans();
  const refs = useRefs();
  const [params] = useSearchParams();
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [btype, setBtype] = useState('');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [manage, setManage] = useState(!!params.get('open'));

  const enriched = useMemo<Result[]>(() => {
    const byCust = new Map<string, Loan[]>();
    allLoans.forEach((l) => byCust.set(l.customerId, [...(byCust.get(l.customerId) ?? []), l]));
    return customers.map((c) => {
      const loans = byCust.get(c.id) ?? [];
      const live = loans.filter(isLiveLoan);
      const worst = live.reduce<LoanClassification>((w, l) => (CLASSIFICATIONS.indexOf(l.classification) > CLASSIFICATIONS.indexOf(w) ? l.classification : w), 'Standard');
      return { c, loans, outstanding: live.reduce((s, l) => s + l.outstanding, 0), claim: live.reduce((s, l) => s + l.totalClaim, 0), overdue: live.reduce((s, l) => s + l.overdue, 0), worst };
    });
  }, [customers, allLoans]);

  const term = q.trim().toLowerCase();
  const results = useMemo(() => {
    const hit = (r: Result) => {
      const name = `${r.c.name} ${r.c.businessName} ${r.c.contactPerson ?? ''}`.toLowerCase();
      const cif = r.c.cif.toLowerCase();
      const acc = r.loans.map((l) => l.accountNo.toLowerCase()).join(' ');
      const phone = r.c.phone.toLowerCase();
      const ids = `${r.c.nid} ${r.c.tin}`.toLowerCase();
      switch (scope) {
        case 'name': return name.includes(term);
        case 'cif': return cif.includes(term);
        case 'account': return acc.includes(term);
        case 'phone': return phone.includes(term);
        case 'id': return ids.includes(term);
        default: return `${name} ${cif} ${acc} ${phone} ${ids}`.includes(term);
      }
    };
    return enriched
      .filter((r) => (!term || hit(r)) && (!btype || r.c.borrowerType === btype) && (!onlyOverdue || r.overdue > 0))
      .sort((a, b) => b.outstanding - a.outstanding);
  }, [enriched, term, scope, btype, onlyOverdue]);

  const shown = results.slice(0, 25);
  const open = openId ? enriched.find((r) => r.c.id === openId) : undefined;

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[260px] flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input aria-label="Borrower search" className="input pl-9" placeholder="Search borrower by name, CIF, account number, mobile or NID…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select aria-label="Search in" className="input w-auto" value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
            {SCOPES.map((s) => <option key={s.key} value={s.key}>Search in: {s.label}</option>)}
          </select>
          <select aria-label="Borrower type" className="input w-auto" value={btype} onChange={(e) => setBtype(e.target.value)}>
            <option value="">Type: All</option>
            {['Corporate', 'SME', 'Retail', 'Cards'].map((t) => <option key={t}>{t}</option>)}
          </select>
          <label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={onlyOverdue} onChange={(e) => setOnlyOverdue(e.target.checked)} /> Overdue only</label>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          {term || btype || onlyOverdue ? `${results.length} borrower(s) match` : `Showing the largest exposures – ${customers.length} borrowers in total. Type to search.`}
        </p>
      </div>

      {shown.length === 0 ? (
        <div className="card"><EmptyState title="No borrower found" message="Try a different spelling, a partial CIF or account number, or change the search scope." /></div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-max border-collapse">
            <thead>
              <tr>
                <th className="th">Borrower</th><th className="th">CIF</th><th className="th">Type</th><th className="th">Branch</th>
                <th className="th">Loan accounts</th><th className="th text-right">Outstanding</th><th className="th text-right">Total claim</th><th className="th text-right">Overdue</th><th className="th">Worst class</th><th className="th text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.c.id} className="cursor-pointer hover:bg-navy-50/50" onClick={() => setOpenId(r.c.id)}>
                  <td className="td"><div className="font-medium text-slate-800">{r.c.name}</div><div className="text-[11px] text-slate-500">{r.c.businessName}</div></td>
                  <td className="td">{r.c.cif}</td>
                  <td className="td">{r.c.borrowerType}{r.c.retailType ? ` · ${r.c.retailType}` : ''}</td>
                  <td className="td">{refs.branchName(r.c.branchId)}</td>
                  <td className="td" onClick={(e) => e.stopPropagation()}>
                    <div className="flex max-w-[260px] flex-wrap gap-1">
                      {r.loans.slice(0, 3).map((l) => <Link key={l.id} to={loanDetailsPath(l.id)} className="rounded bg-navy-50 px-1.5 py-px text-[11px] font-medium text-navy-700 hover:underline">{l.accountNo}</Link>)}
                      {r.loans.length > 3 && <span className="text-[11px] text-slate-400">+{r.loans.length - 3}</span>}
                      {r.loans.length === 0 && <span className="text-[11px] text-slate-400">—</span>}
                    </div>
                  </td>
                  <td className="td text-right tabular-nums">{formatBDT(r.outstanding)}</td>
                  <td className="td text-right tabular-nums">{formatBDT(r.claim)}</td>
                  <td className={`td text-right tabular-nums ${r.overdue > 0 ? 'font-medium text-red-600' : ''}`}>{formatBDT(r.overdue)}</td>
                  <td className="td"><StatusBadge status={r.worst} /></td>
                  <td className="td text-right"><button className="btn btn-secondary btn-sm" onClick={(e) => { e.stopPropagation(); setOpenId(r.c.id); }}><UserRound size={13} /> Profile</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {results.length > shown.length && <div className="border-t border-slate-200 bg-slate-50/60 px-3 py-2 text-xs text-slate-500">Showing the first {shown.length} of {results.length} matches – refine the search to narrow down.</div>}
        </div>
      )}

      <DetailDrawer open={!!open} title={open?.c.name ?? ''} subtitle={open ? `${open.c.cif} · ${open.c.borrowerType}` : undefined} headerExtra={open ? <StatusBadge status={open.worst} /> : undefined} onClose={() => setOpenId(null)} width="lg">
        {open && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-2 text-center">
              {[['Outstanding', formatBDTCompact(open.outstanding)], ['Total claim', formatBDTCompact(open.claim)], ['Overdue', formatBDTCompact(open.overdue)]].map(([l, v]) => (
                <div key={l} className="rounded-lg bg-slate-50 p-2"><div className="text-sm font-semibold text-navy-900">{v}</div><div className="text-[11px] text-slate-500">{l}</div></div>
              ))}
            </div>
            <DetailGrid
              items={[
                { label: 'Business', value: open.c.businessName },
                { label: 'Business type', value: open.c.businessType },
                { label: 'Contact person', value: open.c.contactPerson || '—' },
                { label: 'Mobile', value: open.c.phone },
                { label: 'Email', value: open.c.email || '—' },
                { label: 'NID', value: open.c.nid },
                { label: 'TIN', value: open.c.tin || '—' },
                { label: 'Risk grade', value: <StatusBadge status={open.c.riskGrade} /> },
                { label: 'Home branch', value: refs.branchName(open.c.branchId) },
                { label: 'District / division', value: `${open.c.district} / ${open.c.division}` },
                { label: 'Address', value: open.c.address, wide: true },
              ]}
            />
            <section>
              <h4 className="section-title mb-2">Loan accounts ({open.loans.length})</h4>
              {open.loans.length === 0 ? <p className="text-xs text-slate-400">No loans linked.</p> : (
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {open.loans.map((l) => (
                    <li key={l.id}>
                      <Link to={loanDetailsPath(l.id)} className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50">
                        <div><div className="flex items-center gap-1 font-medium text-navy-800">{l.accountNo}<ExternalLink size={11} /></div><div className="text-slate-500">{l.product} · {l.dpd} DPD · {l.status}</div></div>
                        <div className="text-right"><div className="font-medium text-slate-800">{formatBDT(l.totalClaim)}</div><div className="text-[10px] text-slate-400">total claim</div><StatusBadge status={l.classification} /></div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </DetailDrawer>

      <div>
        <button className="btn btn-secondary btn-sm" onClick={() => setManage((v) => !v)}>
          {manage ? <ChevronUp size={14} /> : <ChevronDown size={14} />} {manage ? 'Hide' : 'Manage'} borrower master records (add / edit / delete)
        </button>
        {manage && <div className="mt-3"><CustomersTab /></div>}
      </div>
    </div>
  );
}

