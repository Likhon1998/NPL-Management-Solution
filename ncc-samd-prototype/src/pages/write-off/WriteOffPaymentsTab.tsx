import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Banknote, RotateCcw } from 'lucide-react';
import type { Recovery } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { Section, useAct, useConfirm } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { calculateWriteOffRecovery } from '../../services/business';
import { recordWriteOffPayment, reverseWriteOffPayment } from '../../services/writeOffOps';
import { formatBDT, formatDate, monthKey, todayISO } from '../../utils/format';
import { overdueMonthMap, overdueMonthRowClass } from '../../utils/overdueMonths';
import { OverdueMonthMark } from '../../components/common/OverdueMonthStrip';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';

const METHODS: Recovery['mode'][] = ['Cash', 'Cheque', 'Bank Transfer', 'Auto-debit', 'Mobile Banking'];

export function WriteOffPaymentsTab() {
  const [params] = useSearchParams();
  const writeOffs = useCollection('write_offs');
  const recoveries = useCollection('recoveries');
  const loans = useCollection('loans');
  const history = useCollection('dpd_history');
  const refs = useRefs();
  const overdueByLoan = useMemo(() => {
    const maps = new Map<string, ReturnType<typeof overdueMonthMap>>();
    loans.forEach((loan) => maps.set(loan.id, overdueMonthMap(loan, history.filter((snapshot) => snapshot.loanId === loan.id))));
    return maps;
  }, [history, loans]);
  const monthState = (row: Recovery) => overdueByLoan.get(row.loanId)?.get(monthKey(row.date));
  const act = useAct();
  const confirm = useConfirm();

  const writtenAccounts = useMemo(
    () => writeOffs.filter((w) => w.status === 'Written Off'),
    [writeOffs],
  );

  const [writeOffId, setWriteOffId] = useState(params.get('wo') || writtenAccounts[0]?.id || '');
  const [date, setDate] = useState(todayISO());
  const [mode, setMode] = useState<Recovery['mode']>('Bank Transfer');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState(`PWO-${Math.floor(100000 + Math.random() * 900000)}`);
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    const q = params.get('wo');
    if (q && writtenAccounts.some((w) => w.id === q)) setWriteOffId(q);
    else if (!writeOffId && writtenAccounts.length > 0) setWriteOffId(writtenAccounts[0].id);
  }, [params, writtenAccounts, writeOffId]);

  const selectedWo = writtenAccounts.find((w) => w.id === writeOffId);
  const selectedStats = selectedWo ? calculateWriteOffRecovery(selectedWo, recoveries) : undefined;

  const woLoanIds = useMemo(() => new Set(writtenAccounts.map((w) => w.loanId)), [writtenAccounts]);
  const woByLoan = useMemo(() => new Map(writtenAccounts.map((w) => [w.loanId, w])), [writtenAccounts]);

  const postWoRecoveries = useMemo(
    () =>
      recoveries.filter(
        (r) =>
          r.source === 'Post Write-off' ||
          (woLoanIds.has(r.loanId) && r.date >= (woByLoan.get(r.loanId)?.approvalDate ?? '9999-12-31')),
      ),
    [recoveries, woLoanIds, woByLoan],
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = act(
      () =>
        recordWriteOffPayment({
          writeOffId,
          date,
          mode,
          amount: Number(amount),
          reference,
          remarks,
        }),
      'Post-write-off payment recorded',
      (r) => `${formatBDT(r.amount)} applied to ${refs.loanAccount(r.loanId)}`,
    );
    if (res) {
      setAmount('');
      setRemarks('');
      setReference(`PWO-${Math.floor(100000 + Math.random() * 900000)}`);
    }
  };

  const handleReverse = async (rec: Recovery) => {
    const ok = await confirm({
      title: 'Reverse post-write-off payment?',
      message: `Reverse ${formatBDT(rec.amount)} (${rec.reference}) on ${refs.loanAccount(rec.loanId)}?`,
      confirmLabel: 'Reverse payment',
      danger: true,
    });
    if (ok === null) return;
    act(() => reverseWriteOffPayment(rec.id), 'Payment reversed');
  };

  const columns: Column<Recovery>[] = [
    { key: 'date', header: 'Date', accessor: (r) => r.date, render: (r) => <OverdueMonthMark state={monthState(r)} dateLabel={formatDate(r.date)} /> },
    {
      key: 'loan',
      header: 'Loan / Borrower',
      accessor: (r) => `${refs.loanAccount(r.loanId)} ${refs.loanCustomer(r.loanId)}`,
      render: (r) => {
        const w = woByLoan.get(r.loanId);
        return (
          <div>
            {w ? (
              <Link to={`/write-off/customers/${w.id}`} className="font-medium text-navy-800 hover:underline">
                {refs.loanAccount(r.loanId)}
              </Link>
            ) : (
              <span className="font-medium text-navy-800">{refs.loanAccount(r.loanId)}</span>
            )}
            <div className="text-[11px] text-slate-500">{refs.loanCustomer(r.loanId)}</div>
          </div>
        );
      },
    },
    { key: 'mode', header: 'Transaction Method', accessor: (r) => r.mode },
    {
      key: 'amount',
      header: 'Amount Recovered',
      align: 'right',
      accessor: (r) => r.amount,
      render: (r) => <span className="font-semibold text-emerald-700">{formatBDT(r.amount)}</span>,
    },
    { key: 'reference', header: 'Reference', accessor: (r) => r.reference },
    { key: 'remarks', header: 'Remarks', accessor: (r) => r.remarks, render: (r) => <span className="text-xs text-slate-600">{r.remarks || '—'}</span> },
  ];

  const filters: FilterDef<Recovery>[] = [
    { key: 'mode', label: 'Method', options: toOptions(METHODS), accessor: (r) => r.mode },
    assignedRmFilter(refs.rms.values(), (r) => refs.loans.get(r.loanId)?.rmId),
  ];

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Section title="Write-Off Payment Entry" subtitle="Record a post-write-off recovery transaction">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="label">Loan account (Written Off) *</label>
            <SearchableSelect
              value={writeOffId}
              onChange={setWriteOffId}
              placeholder="Select written-off loan account…"
              searchThreshold={0}
              options={writtenAccounts.map((w) => ({
                value: w.id,
                label: `${refs.loanAccount(w.loanId)} — ${refs.loanCustomer(w.loanId)} (${w.id})`,
              }))}
            />
          </div>

          {selectedWo && selectedStats && (
            <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Written-Off Amount</span>
                <span className="font-semibold">{formatBDT(selectedStats.writtenOffAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Recovered So Far</span>
                <span className="font-semibold text-emerald-700">{formatBDT(selectedStats.recovered)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Remaining Recoverable</span>
                <span className="font-semibold text-navy-900">{formatBDT(selectedStats.remaining)}</span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Date *</label>
              <input type="date" className="input" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div>
              <label className="label">Transaction method *</label>
              <select className="input" value={mode} onChange={(e) => setMode(e.target.value as Recovery['mode'])}>
                {METHODS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Amount recovered (৳) *</label>
              <input
                type="number"
                className="input"
                min={1}
                step={100}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 50000"
                required
              />
            </div>
            <div>
              <label className="label">Reference / Voucher No.</label>
              <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
          </div>

          <div>
            <label className="label">Remarks</label>
            <textarea
              rows={3}
              className="input text-xs"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Payment source, compromise tranche, guarantor deposit details…"
            />
          </div>

          <button type="submit" className="btn btn-primary w-full" disabled={!writeOffId || !amount}>
            <Banknote size={15} /> Record Write-Off Payment
          </button>
        </form>
      </Section>

      <div className="lg:col-span-2">
        <DataTable<Recovery>
          data={postWoRecoveries}
          columns={columns}
          filters={filters}
          monthFilter={{ label: 'Month', accessor: (r) => r.date }}
          rowClassName={(r) => overdueMonthRowClass(monthState(r))}
          dateFilter={{ label: 'Date', accessor: (r) => r.date }}
          exportName="write_off_payments"
          exportModule="Write-Off Management"
          defaultSort={{ key: 'date', dir: 'desc' }}
          searchPlaceholder="Search by loan, customer, reference…"
          actions={(r) => (
            <button className="btn-icon text-red-600" title="Reverse payment" onClick={() => handleReverse(r)}>
              <RotateCcw size={14} />
            </button>
          )}
        />
      </div>
    </div>
  );
}
