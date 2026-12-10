import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Briefcase, Gavel, Plus, Receipt, Trash2 } from 'lucide-react';
import type { WriteOffExpense, WriteOffExpenseCategory } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Section, useAct, useConfirm } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { addWriteOffExpense, deleteWriteOffExpense } from '../../services/writeOffOps';
import { formatBDT, formatBDTCompact, formatDate, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';

const CATEGORIES: WriteOffExpenseCategory[] = ['Legal costs', 'Recovery costs', 'Operational costs'];

export function WriteOffExpensesTab() {
  const [params] = useSearchParams();
  const writeOffs = useCollection('write_offs');
  const expenses = useCollection('write_off_expenses');
  const refs = useRefs();
  const act = useAct();
  const confirm = useConfirm();

  const [writeOffId, setWriteOffId] = useState(params.get('wo') || writeOffs[0]?.id || '');
  const [category, setCategory] = useState<WriteOffExpenseCategory>('Legal costs');
  const [date, setDate] = useState(todayISO());
  const [amount, setAmount] = useState('');
  const [payee, setPayee] = useState('');
  const [voucherNo, setVoucherNo] = useState('');
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    const q = params.get('wo');
    if (q && writeOffs.some((w) => w.id === q)) setWriteOffId(q);
    else if (!writeOffId && writeOffs.length > 0) setWriteOffId(writeOffs[0].id);
  }, [params, writeOffs, writeOffId]);

  const totals = useMemo(() => {
    const sumCat = (cat: WriteOffExpenseCategory) =>
      expenses.filter((e) => e.category === cat).reduce((s, e) => s + e.amount, 0);
    return {
      total: expenses.reduce((s, e) => s + e.amount, 0),
      legal: sumCat('Legal costs'),
      recovery: sumCat('Recovery costs'),
      operational: sumCat('Operational costs'),
    };
  }, [expenses]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const res = act(
      () =>
        addWriteOffExpense({
          writeOffId,
          category,
          date,
          amount: Number(amount),
          payee,
          voucherNo,
          remarks,
        }),
      'Write-off expense recorded',
    );
    if (res) {
      setAmount('');
      setPayee('');
      setVoucherNo('');
      setRemarks('');
    }
  };

  const handleDelete = async (exp: WriteOffExpense) => {
    const ok = await confirm({
      title: 'Delete expense entry?',
      message: `Remove ${exp.category} of ${formatBDT(exp.amount)} (${exp.voucherNo ?? exp.id})?`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (ok === null) return;
    act(() => deleteWriteOffExpense(exp.id), 'Expense removed');
  };

  const columns: Column<WriteOffExpense>[] = [
    { key: 'date', header: 'Date', accessor: (e) => e.date, render: (e) => formatDate(e.date) },
    {
      key: 'loan',
      header: 'Write-Off Account',
      accessor: (e) => `${refs.loanAccount(e.loanId)} ${refs.loanCustomer(e.loanId)} ${e.writeOffId}`,
      render: (e) => (
        <div>
          <div className="font-medium text-navy-800">{refs.loanAccount(e.loanId)}</div>
          <div className="text-[11px] text-slate-500">
            {refs.loanCustomer(e.loanId)} · {e.writeOffId}
          </div>
        </div>
      ),
    },
    { key: 'category', header: 'Expense Category', accessor: (e) => e.category, render: (e) => <StatusBadge status={e.category} /> },
    { key: 'amount', header: 'Amount', align: 'right', accessor: (e) => e.amount, render: (e) => <span className="font-semibold">{formatBDT(e.amount)}</span> },
    { key: 'payee', header: 'Payee / Voucher', accessor: (e) => `${e.payee ?? ''} ${e.voucherNo ?? ''}`, render: (e) => <div className="text-xs"><div>{e.payee || '—'}</div><div className="text-[10px] text-slate-400">{e.voucherNo}</div></div> },
    { key: 'remarks', header: 'Remarks', accessor: (e) => e.remarks, render: (e) => <span className="text-xs text-slate-600">{e.remarks || '—'}</span> },
  ];

  const filters: FilterDef<WriteOffExpense>[] = [
    { key: 'category', label: 'Category', options: toOptions(CATEGORIES), accessor: (e) => e.category },
    assignedRmFilter(refs.rms.values(), (e) => refs.loans.get(e.loanId)?.rmId),
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total write-off expenses" value={formatBDTCompact(totals.total)} hint={`${expenses.length} recorded voucher(s)`} icon={Receipt} accent="navy" />
        <StatCard label="Legal costs" value={formatBDTCompact(totals.legal)} icon={Gavel} accent="red" />
        <StatCard label="Recovery costs" value={formatBDTCompact(totals.recovery)} icon={Briefcase} accent="amber" />
        <StatCard label="Operational costs" value={formatBDTCompact(totals.operational)} icon={Receipt} accent="sky" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Section title="Record Write-Off Expense" subtitle="Track legal, recovery, or operational costs">
          <form onSubmit={handleAdd} className="space-y-3">
            <div>
              <label className="label">Write-Off Account *</label>
              <SearchableSelect
                value={writeOffId}
                onChange={setWriteOffId}
                placeholder="Select account…"
                searchThreshold={0}
                options={writeOffs.map((w) => ({
                  value: w.id,
                  label: `${refs.loanAccount(w.loanId)} — ${refs.loanCustomer(w.loanId)} (${w.status})`,
                }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Expense Category *</label>
                <select className="input" value={category} onChange={(e) => setCategory(e.target.value as WriteOffExpenseCategory)}>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">Date *</label>
                <input type="date" className="input" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} required />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Amount (৳) *</label>
                <input type="number" className="input" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} required />
              </div>
              <div>
                <label className="label">Voucher No.</label>
                <input className="input" value={voucherNo} onChange={(e) => setVoucherNo(e.target.value)} placeholder="Auto if blank" />
              </div>
            </div>
            <div>
              <label className="label">Payee / Vendor</label>
              <input className="input" value={payee} onChange={(e) => setPayee(e.target.value)} placeholder="e.g. Panel Lawyer Chamber" />
            </div>
            <div>
              <label className="label">Remarks</label>
              <textarea rows={3} className="input text-xs" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Details of legal / recovery / operational expense…" />
            </div>
            <button type="submit" className="btn btn-primary w-full" disabled={!writeOffId || !amount}>
              <Plus size={15} /> Add Expense
            </button>
          </form>
        </Section>

        <div className="lg:col-span-2">
          <DataTable<WriteOffExpense>
            data={expenses}
            columns={columns}
            filters={filters}
            dateFilter={{ label: 'Date', accessor: (e) => e.date }}
            exportName="write_off_expenses"
            exportModule="Write-Off Management"
            defaultSort={{ key: 'date', dir: 'desc' }}
            actions={(e) => (
              <button className="btn-icon text-red-600" title="Delete expense" onClick={() => handleDelete(e)}>
                <Trash2 size={14} />
              </button>
            )}
          />
        </div>
      </div>
    </div>
  );
}
