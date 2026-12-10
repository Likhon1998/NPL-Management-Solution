import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, CheckCircle2, PhoneCall, Plus, Undo2 } from 'lucide-react';
import type { WriteOffFollowUp, WriteOffFollowUpMethod, WriteOffFollowUpStatus } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Section, useAct, useConfirm } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { addWriteOffFollowUp, updateWriteOffFollowUpStatus } from '../../services/writeOffOps';
import { addDays, formatDate, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';

const METHODS: WriteOffFollowUpMethod[] = ['Phone Call', 'Field Visit', 'Notice / Letter', 'Guarantor Contact', 'Legal Follow-up', 'Skip Tracing'];
const STATUSES: WriteOffFollowUpStatus[] = ['Scheduled', 'Completed', 'No Response', 'Promise Obtained'];

export function WriteOffFollowUpsTab() {
  const [params] = useSearchParams();
  const writeOffs = useCollection('write_offs');
  const followUps = useCollection('write_off_followups');
  const refs = useRefs();
  const act = useAct();
  const confirm = useConfirm();
  const stepBack = useStepBack();

  const [writeOffId, setWriteOffId] = useState(params.get('wo') || writeOffs[0]?.id || '');
  const [followUpDate, setFollowUpDate] = useState(todayISO());
  const [method, setMethod] = useState<WriteOffFollowUpMethod>('Phone Call');
  const [contactPerson, setContactPerson] = useState('');
  const [status, setStatus] = useState<WriteOffFollowUpStatus>('Completed');
  const [outcome, setOutcome] = useState('');
  const [nextFollowUpDate, setNextFollowUpDate] = useState(addDays(todayISO(), 7));
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    const q = params.get('wo');
    if (q && writeOffs.some((w) => w.id === q)) setWriteOffId(q);
    else if (!writeOffId && writeOffs.length > 0) setWriteOffId(writeOffs[0].id);
  }, [params, writeOffs, writeOffId]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const res = act(
      () =>
        addWriteOffFollowUp({
          writeOffId,
          followUpDate,
          method,
          contactPerson,
          outcome,
          nextFollowUpDate,
          status,
          remarks,
        }),
      'Follow-up entry logged',
    );
    if (res) {
      setContactPerson('');
      setOutcome('');
      setRemarks('');
    }
  };

  const markCompleted = async (f: WriteOffFollowUp) => {
    const note = await confirm({
      title: 'Update follow-up outcome',
      message: `${refs.loanAccount(f.loanId)} (${f.method})`,
      confirmLabel: 'Mark completed',
      remarks: { label: 'Outcome notes', required: true },
    });
    if (note === null) return;
    act(() => updateWriteOffFollowUpStatus(f.id, 'Completed', note), 'Follow-up completed');
  };

  const columns: Column<WriteOffFollowUp>[] = [
    { key: 'followUpDate', header: 'Date', accessor: (f) => f.followUpDate, render: (f) => formatDate(f.followUpDate) },
    {
      key: 'loan',
      header: 'Write-Off Account',
      accessor: (f) => `${refs.loanAccount(f.loanId)} ${refs.loanCustomer(f.loanId)} ${f.writeOffId}`,
      render: (f) => (
        <div>
          <div className="font-medium text-navy-800">{refs.loanAccount(f.loanId)}</div>
          <div className="text-[11px] text-slate-500">
            {refs.loanCustomer(f.loanId)} · {f.writeOffId}
          </div>
        </div>
      ),
    },
    { key: 'method', header: 'Method', accessor: (f) => f.method },
    { key: 'contactPerson', header: 'Contact Person', accessor: (f) => f.contactPerson },
    { key: 'outcome', header: 'Outcome', accessor: (f) => f.outcome, render: (f) => <span className="text-xs text-slate-700">{f.outcome}</span> },
    { key: 'nextFollowUpDate', header: 'Next Due', accessor: (f) => f.nextFollowUpDate ?? '', render: (f) => formatDate(f.nextFollowUpDate) },
    { key: 'status', header: 'Status', accessor: (f) => f.status, render: (f) => <StatusBadge status={f.status} /> },
  ];

  const filters: FilterDef<WriteOffFollowUp>[] = [
    { key: 'status', label: 'Status', options: toOptions(STATUSES), accessor: (f) => f.status },
    { key: 'method', label: 'Method', options: toOptions(METHODS), accessor: (f) => f.method },
    assignedRmFilter(refs.rms.values(), (f) => refs.loans.get(f.loanId)?.rmId),
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Total follow-ups" value={followUps.length} icon={PhoneCall} accent="navy" />
        <StatCard label="Scheduled upcoming" value={followUps.filter((f) => f.status === 'Scheduled').length} icon={CalendarClock} accent="amber" />
        <StatCard label="Promises obtained" value={followUps.filter((f) => f.status === 'Promise Obtained').length} icon={CheckCircle2} accent="emerald" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Section title="Log Write-Off Follow-Up" subtitle="Track borrower, guarantor or skip-tracing activities">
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
                <label className="label">Follow-up Date *</label>
                <input type="date" className="input" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} required />
              </div>
              <div>
                <label className="label">Method *</label>
                <select className="input" value={method} onChange={(e) => setMethod(e.target.value as WriteOffFollowUpMethod)}>
                  {METHODS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Contact Person *</label>
                <input className="input" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} placeholder="Borrower / Guarantor" required />
              </div>
              <div>
                <label className="label">Status *</label>
                <select className="input" value={status} onChange={(e) => setStatus(e.target.value as WriteOffFollowUpStatus)}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="label">Outcome / Summary *</label>
              <input className="input" value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="e.g. Guarantor agreed to partial settlement" required />
            </div>
            <div>
              <label className="label">Next Follow-Up Date</label>
              <input type="date" className="input" value={nextFollowUpDate} onChange={(e) => setNextFollowUpDate(e.target.value)} />
            </div>
            <div>
              <label className="label">Remarks</label>
              <textarea rows={2} className="input text-xs" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </div>
            <button type="submit" className="btn btn-primary w-full" disabled={!writeOffId || !contactPerson || !outcome}>
              <Plus size={15} /> Save Follow-Up
            </button>
          </form>
        </Section>

        <div className="lg:col-span-2">
          <DataTable<WriteOffFollowUp>
            data={followUps}
            columns={columns}
            filters={filters}
            exportName="write_off_followups"
            exportModule="Write-Off Management"
            defaultSort={{ key: 'followUpDate', dir: 'desc' }}
            actions={(f) => (
              <div className="flex items-center justify-end gap-1">
                {f.status === 'Scheduled' && (
                  <button className="btn btn-secondary btn-sm" onClick={() => markCompleted(f)}>
                    Complete
                  </button>
                )}
                {describeStepBack('followUp', f.id) && (
                  <button className="btn btn-ghost btn-sm" title="Step back one stage" onClick={() => void stepBack('followUp', f.id, f.method)}>
                    <Undo2 size={13} /> Step back
                  </button>
                )}
              </div>
            )}
          />
        </div>
      </div>
    </div>
  );
}
