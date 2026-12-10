import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, HardDrive, Link2, RotateCcw, ShieldAlert, Upload } from 'lucide-react';
import { StatCard } from '../../components/common/StatCard';
import { useConfirm } from '../../hooks/useConfirm';
import { useDataVersion } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { COLLECTION_META, COLLECTION_NAMES } from '../../data/collections';
import { checkDatabaseIntegrity, exportAllData, getAll, getLastWriteError, getStartupReport, importAllData, resetSampleData, storageKey } from '../../services/storage';
import { recomputeAllLoans } from '../../services/loanService';
import { ASSUMPTIONS } from '../../services/business';
import { createAuditLog } from '../../services/repository';
import { downloadJson } from '../../utils/export';
import { formatNumber } from '../../utils/format';

const SPEC_COUNTS: [string, string, number][] = [
  ['customers', 'Borrowers', 100],
  ['loans', 'Loan accounts', 150],
  ['branches', 'Branches', 10],
  ['regions', 'Regions', 3],
  ['rms', 'Recovery Managers', 12],
  ['panel_lawyers', 'Panel lawyers', 5],
];

export function DataToolsTab() {
  const version = useDataVersion();
  const fileRef = useRef<HTMLInputElement>(null);
  const confirm = useConfirm();
  const toast = useToast();
  const [showAssumptions, setShowAssumptions] = useState(false);

  const rows = useMemo(
    () =>
      COLLECTION_NAMES.map((c) => ({
        name: c,
        label: COLLECTION_META[c].label,
        module: COLLECTION_META[c].module,
        count: getAll(c).length,
        bytes: (localStorage.getItem(storageKey(c)) ?? '').length * 2,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version],
  );
  const integrity = useMemo(() => checkDatabaseIntegrity(), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const startup = getStartupReport();
  const writeError = getLastWriteError();
  const totalRecords = rows.reduce((s, r) => s + r.count, 0);
  const totalKb = rows.reduce((s, r) => s + r.bytes, 0) / 1024;

  const roleCounts = useMemo(() => {
    const roles = new Map(getAll('roles').map((r) => [r.id, r.name]));
    const m: Record<string, number> = {};
    getAll('users').forEach((u) => {
      const n = roles.get(u.roleId) ?? 'Unknown';
      m[n] = (m[n] ?? 0) + 1;
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const doExport = () => {
    downloadJson(exportAllData(), `ncc_recovery_backup_${new Date().toISOString().slice(0, 10)}.json`);
    createAuditLog({ module: 'System Administration', action: 'EXPORT', entityType: 'Database', entityId: 'ALL', description: 'Full database exported' });
    toast.success('Backup downloaded', `${totalRecords} records exported.`);
  };

  const onFile = async (file: File) => {
    try {
      let payload: unknown;
      try {
        payload = JSON.parse(await file.text());
      } catch {
        throw new Error('The file is not valid JSON.');
      }
      if ((await confirm({ title: 'Import and replace data?', message: `All current sample data will be replaced with the contents of "${file.name}". The file is validated first and nothing changes if it is invalid. Export a backup first if needed.`, confirmLabel: 'Import & replace', danger: true })) === null) return;
      const { imported, integrity: rep, reseeded } = importAllData(payload);
      createAuditLog({ module: 'System Administration', action: 'IMPORT', entityType: 'Database', entityId: 'ALL', description: `database imported (${imported} collections) from ${file.name}; ${rep.totalFailures} relationship issue(s) found` });
      if (rep.totalFailures) toast.warning('Import complete – with warnings', `${imported} collections restored; ${rep.totalFailures} relationship issue(s) detected (see integrity report).`);
      else toast.success('Import complete', `${imported} collections restored${reseeded.length ? `, ${reseeded.length} re-seeded` : ''}; all relationships valid.`);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'The file could not be read.';
      createAuditLog({ module: 'System Administration', action: 'IMPORT_FAILED', entityType: 'Database', entityId: 'ALL', fieldChanged: 'record', oldValue: '', newValue: message, description: `Database import from ${file.name} failed: ${message}` });
      toast.error('Import failed – nothing was changed', message);
    }
  };

  const doReset = async () => {
    if ((await confirm({ title: 'Reset sample data?', message: 'All changes will be discarded and fresh fictional seed data will be loaded. You may be signed out if your user no longer exists.', confirmLabel: 'Reset sample data', danger: true })) === null) return;
    resetSampleData();
    createAuditLog({ module: 'System Administration', action: 'RESET', entityType: 'Database', entityId: 'ALL', description: 'Sample data reset to seed state' });
    toast.success('Sample data reset', 'Fresh seed data loaded.');
  };

  const doRecalc = () => {
    const r = recomputeAllLoans({ source: 'Manual (Data Tools)', actorSystem: false });
    toast.success('Loans recalculated', `${r.checked} loans checked · ${r.changed} updated · ${r.reclassified} reclassified.`);
  };

  const startupTone = startup && startup.action !== 'ok' && startup.action !== 'fresh-seed' ? 'amber' : 'emerald';

  return (
    <div className="space-y-4">
      {writeError && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" /> {writeError}
        </div>
      )}
      {startup && (
        <div className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${startupTone === 'amber' ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {startupTone === 'amber' ? <AlertTriangle size={16} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0" />}
          <div>
            <div className="font-semibold">
              Last data-health event: {{ ok: 'database healthy', 'fresh-seed': 'sample database seeded', 'schema-migrated': 'migrated to the current schema', repaired: 'corrupted collections repaired', reset: 'database reset after corruption' }[startup.action]}
              <span className="ml-2 font-normal opacity-70">{new Date(startup.at).toLocaleString()}</span>
            </div>
            {startup.details.map((d) => <div key={d}>{d}</div>)}
            {startup.seeded.length > 0 && <div>Seeded {startup.seeded.length} collection(s) (existing data is never re-seeded).</div>}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Collections" value={rows.length} icon={HardDrive} accent="navy" />
        <StatCard label="Total records" value={formatNumber(totalRecords)} icon={HardDrive} accent="sky" />
        <StatCard label="LocalStorage used" value={`${totalKb.toFixed(0)} KB`} hint="Browser limit is typically ~5 MB" icon={HardDrive} accent={totalKb > 3500 ? 'red' : 'emerald'} />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card p-4">
          <h3 className="section-title mb-1">Export backup</h3>
          <p className="mb-3 text-xs text-slate-500">Download every collection as a single JSON file.</p>
          <button className="btn btn-primary" onClick={doExport}><Download size={15} /> Export all data</button>
        </div>
        <div className="card p-4">
          <h3 className="section-title mb-1">Import backup</h3>
          <p className="mb-3 text-xs text-slate-500">Restore from a JSON backup made by this version. The file is validated and applied atomically.</p>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
          <button className="btn btn-secondary" onClick={() => fileRef.current?.click()}><Upload size={15} /> Import from file…</button>
        </div>
        <div className="card border-red-200 p-4">
          <h3 className="section-title mb-1 text-red-700">Reset sample data</h3>
          <p className="mb-3 text-xs text-slate-500">Discard all changes and reload the original fictional seed data.</p>
          <button className="btn btn-danger" onClick={doReset}><RotateCcw size={15} /> Reset to seed data</button>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <Link2 size={16} className="text-navy-700" />
            <h3 className="section-title">Relationship integrity</h3>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${integrity.ok ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
              {integrity.ok ? `All ${integrity.checks.length} checks passed` : `${integrity.totalFailures} issue(s)`}
            </span>
          </div>
          <button className="btn btn-secondary" onClick={doRecalc} title="Re-derive DPD, overdue, classification, recovery status and collateral summary of every loan"><RotateCcw size={14} /> Recalculate all loans</button>
        </div>
        <div className="grid grid-cols-2 gap-2 border-b border-slate-100 p-4 text-xs sm:grid-cols-3 lg:grid-cols-6">
          {SPEC_COUNTS.map(([key, label, target]) => (
            <div key={key} className="rounded-lg bg-slate-50 p-2.5 text-center">
              <div className="text-lg font-semibold text-navy-900">{integrity.counts[key] ?? 0}</div>
              <div className="text-slate-500">{label}</div>
              <div className="text-[10px] text-slate-400">seed: {target}</div>
            </div>
          ))}
        </div>
        <div className="border-b border-slate-100 px-4 py-2 text-[11px] text-slate-500">
          Users by role: {Object.entries(roleCounts).map(([k, v]) => `${k} ${v}`).join(' · ')}
        </div>
        <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto text-xs">
          {integrity.checks.map((c) => (
            <li key={c.id} className="flex items-start gap-2 px-4 py-2">
              {c.failures.length ? <AlertTriangle size={14} className="mt-0.5 shrink-0 text-red-500" /> : <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-500" />}
              <div className="min-w-0 flex-1">
                <div className="text-slate-700">{c.label} <span className="text-slate-400">({c.checked} checked)</span></div>
                {c.failures.slice(0, 3).map((f) => <div key={f} className="truncate text-red-600">{f}</div>)}
                {c.failures.length > 3 && <div className="text-red-500">… and {c.failures.length - 3} more</div>}
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="card overflow-hidden">
        <button className="flex w-full items-center justify-between px-4 py-3 text-left" onClick={() => setShowAssumptions((s) => !s)} aria-expanded={showAssumptions}>
          <h3 className="section-title">Business-rule assumptions ({ASSUMPTIONS.length})</h3>
          <span className="text-xs text-navy-700">{showAssumptions ? 'Hide' : 'Show'}</span>
        </button>
        {showAssumptions && (
          <div className="overflow-x-auto border-t border-slate-100">
            <table className="w-full text-xs">
              <thead><tr><th className="th">Area</th><th className="th">Rule used by every module</th><th className="th">Source</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {ASSUMPTIONS.map((a) => (
                  <tr key={a.area + a.rule}>
                    <td className="td whitespace-nowrap font-medium text-slate-700">{a.area}</td>
                    <td className="td text-slate-600">{a.rule}</td>
                    <td className="td whitespace-nowrap"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${a.defined ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>{a.defined ? 'BRD' : 'Assumption'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-4 py-3"><h3 className="section-title">Storage inventory</h3></div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className="th">Collection key</th><th className="th">Entity</th><th className="th">Module</th><th className="th text-right">Records</th><th className="th text-right">Size</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.name}>
                  <td className="td font-mono text-xs text-slate-600">{storageKey(r.name)}</td>
                  <td className="td">{r.label}</td>
                  <td className="td text-slate-500">{r.module}</td>
                  <td className="td text-right tabular-nums">{formatNumber(r.count)}</td>
                  <td className="td text-right tabular-nums">{(r.bytes / 1024).toFixed(1)} KB</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
