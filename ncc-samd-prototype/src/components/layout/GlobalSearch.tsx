import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, FileText, Landmark, Scale, Search, TrendingUp, UserCog, Users } from 'lucide-react';
import { useCollection } from '../../hooks/useData';
import { useDataScope } from '../../hooks/useDataScope';
import { filterByLoanId, filterCustomers, filterLoans, filterRms } from '../../services/dataScope';
import { MODULES } from '../../data/modules';
import { getBank } from '../../theme/bankTheme';
import { displayEID } from '../../utils/format';

interface Hit {
  key: string;
  type: string;
  title: string;
  subtitle: string;
  to: string;
  icon: typeof Search;
}

export function GlobalSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const scope = useDataScope();
  const loansRaw = useCollection('loans');
  const customersRaw = useCollection('customers');
  const legalRaw = useCollection('legal_cases');
  const rmsRaw = useCollection('rms');
  const documentsRaw = useCollection('documents');
  const collateralsRaw = useCollection('collaterals');
  const writeOffsRaw = useCollection('write_offs');
  const users = useCollection('users');
  const loans = useMemo(() => filterLoans(loansRaw, scope), [loansRaw, scope]);
  const customers = useMemo(() => filterCustomers(customersRaw, scope), [customersRaw, scope]);
  const legal = useMemo(() => filterByLoanId(legalRaw, scope), [legalRaw, scope]);
  const rms = useMemo(() => filterRms(rmsRaw, scope), [rmsRaw, scope]);
  const collaterals = useMemo(() => filterByLoanId(collateralsRaw, scope), [collateralsRaw, scope]);
  const writeOffs = useMemo(() => filterByLoanId(writeOffsRaw, scope), [writeOffsRaw, scope]);
  const documents = useMemo(
    () =>
      scope.locked
        ? documentsRaw.filter((d) => (d.loanId ? scope.loanIds!.has(d.loanId) : d.customerId ? scope.customerIds!.has(d.customerId) : false))
        : documentsRaw,
    [documentsRaw, scope],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, []);

  const hits = useMemo<Hit[]>(() => {
    const term = q.trim().toLowerCase();
    if (term.length < 2) return [];
    const custMap = new Map(customers.map((c) => [c.id, c]));
    const out: Hit[] = [];
    const take = <T,>(items: T[], match: (x: T) => boolean, map: (x: T) => Hit, max = 4) => {
      out.push(...items.filter(match).slice(0, max).map(map));
    };
    take(MODULES, (m) => m.title.toLowerCase().includes(term), (m) => ({ key: `m-${m.key}`, type: 'Module', title: m.title, subtitle: m.description, to: m.path, icon: m.icon }), 3);
    take(loans, (l) => l.accountNo.toLowerCase().includes(term) || (custMap.get(l.customerId)?.name ?? '').toLowerCase().includes(term) || l.id.toLowerCase().includes(term), (l) => ({ key: l.id, type: 'Loan', title: l.accountNo, subtitle: `${custMap.get(l.customerId)?.name} · ${l.classification} · ${l.dpd} DPD`, to: `/loan-monitoring/loans/${l.id}`, icon: Landmark }));
    take(customers, (c) => c.name.toLowerCase().includes(term) || c.businessName.toLowerCase().includes(term), (c) => ({ key: c.id, type: 'Customer', title: c.name, subtitle: c.businessName, to: `/documentation/borrowers/${c.id}`, icon: Users }));
    take(legal, (c) => c.caseNo.toLowerCase().includes(term), (c) => ({ key: c.id, type: 'Legal case', title: c.caseNo, subtitle: `${c.court} · ${c.stage}`, to: `/legal/cases/${c.id}`, icon: Scale }));
    take(rms, (r) => r.name.toLowerCase().includes(term) || r.employeeId.toLowerCase().includes(term) || displayEID(r.employeeId, getBank()).toLowerCase().includes(term), (r) => ({ key: r.id, type: 'Recovery Manager', title: r.name, subtitle: `${displayEID(r.employeeId, getBank())} · ${r.zone}`, to: `/rm-performance?tab=directory&profile=${r.id}`, icon: TrendingUp }));
    take(collaterals, (c) => c.description.toLowerCase().includes(term) || c.ownerName.toLowerCase().includes(term) || c.id.toLowerCase().includes(term), (c) => ({ key: c.id, type: 'Security', title: `${c.id} · ${c.description}`, subtitle: `${c.type} · ${c.ownerName}`, to: `/collateral/securities/${c.id}`, icon: Building2 }), 3);
    take(writeOffs, (w) => {
      const l = loans.find((x) => x.id === w.loanId);
      const cu = l ? custMap.get(l.customerId) : undefined;
      return w.id.toLowerCase().includes(term) || (l?.accountNo ?? '').toLowerCase().includes(term) || (cu?.name ?? '').toLowerCase().includes(term);
    }, (w) => {
      const l = loans.find((x) => x.id === w.loanId);
      const cu = l ? custMap.get(l.customerId) : undefined;
      return { key: w.id, type: 'Write-Off', title: `${cu?.name ?? w.id} (${w.id})`, subtitle: `${l?.accountNo ?? w.loanId} · ${w.status}`, to: `/write-off/customers/${w.id}`, icon: FileText };
    }, 3);
    take(documents, (d) => d.title.toLowerCase().includes(term) || d.tags.toLowerCase().includes(term), (d) => ({ key: d.id, type: 'Document', title: d.title, subtitle: `${d.category} · v${d.version}`, to: d.customerId ? `/documentation/borrowers/${d.customerId}?tab=documents` : '/documentation?tab=repository', icon: FileText }), 3);
    if (!scope.locked) {
      take(users, (u) => u.name.toLowerCase().includes(term) || u.username.toLowerCase().includes(term), (u) => ({ key: u.id, type: 'User', title: u.name, subtitle: `${u.username} · ${u.designation}`, to: `/administration?tab=users&open=${u.id}`, icon: UserCog }), 3);
    }
    return out;
  }, [q, loans, customers, legal, rms, documents, collaterals, writeOffs, users, scope.locked]);

  const go = (h: Hit) => {
    navigate(h.to);
    setOpen(false);
    setQ('');
  };

  return (
    <div ref={wrapRef} className="relative w-full min-w-0 max-w-md">
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        ref={inputRef}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, hits.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && hits[active]) go(hits[active]);
          else if (e.key === 'Escape') setOpen(false);
        }}
        className="h-9 w-full rounded-[5px] border border-slate-300 bg-white pl-9 pr-3 text-[13px] placeholder:text-slate-400 focus:border-navy-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-navy-100 2xl:pr-16"
        placeholder="Search loans, customers…"
        title="Search (Ctrl+K)"
        aria-label="Global search"
      />
      <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 whitespace-nowrap rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-400 2xl:block">Ctrl K</kbd>
      {open && q.trim().length >= 2 && (
        <div className="ncc-dropdown anim-pop absolute left-0 top-full z-50 mt-1 max-h-[420px] w-[min(26rem,calc(100vw-2rem))] overflow-y-auto shadow-xl">
          {hits.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm text-white/85">No results for “{q}”</div>
          ) : (
            hits.map((h, i) => {
              const Icon = h.icon;
              return (
                <button key={h.key} onMouseEnter={() => setActive(i)} onClick={() => go(h)} className={`ncc-dropdown-item gap-3 py-2 ${i === active ? 'is-active' : ''}`}>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-white/15 text-current">
                    <Icon size={15} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">{h.title}</span>
                    <span className="block truncate text-[11px] opacity-75">{h.subtitle}</span>
                  </span>
                  <span className="shrink-0 rounded border border-current/30 px-1.5 py-0.5 text-[10px] font-medium opacity-80">{h.type}</span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

