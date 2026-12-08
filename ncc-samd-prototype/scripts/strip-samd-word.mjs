import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(import.meta.dirname, '..');

function walk(dir, out = []) {
  const st = fs.statSync(dir);
  if (st.isFile()) {
    if (/\.(ts|tsx|js|jsx|html|css|md)$/.test(dir)) out.push(dir);
    return out;
  }
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    walk(path.join(dir, name), out);
  }
  return out;
}

const files = [...walk(path.join(ROOT, 'src')), path.join(ROOT, 'index.html')];
for (const s of ['scripts/verify-workflows.ts', 'scripts/verify-m12to14.ts', 'scripts/verify-m8to11.ts', 'scripts/verify-rm.ts']) {
  const p = path.join(ROOT, s);
  if (fs.existsSync(p)) files.push(p);
}

const reps = [
  // longer / specific first
  [/Special Asset Management Division \(SAMD\)/g, 'Special Asset Management Division'],
  [/SAMD Loan Recovery Management/g, 'Loan Recovery Management'],
  [/SAMD system/g, 'Special Asset Management system'],
  [/NCC Bank SAMD Prototype/g, 'NCC Bank Loan Recovery Prototype'],
  [/NCC Bank SAMD prototype/g, 'NCC Bank Loan Recovery prototype'],
  [/NCC Bank SAMD/g, 'NCC Bank'],
  [/SAMD Recovery Desk/g, 'Recovery Desk'],
  [/SAMD Recovery Policy/g, 'Recovery Policy'],
  [/SAMD Master Recovery Policy/g, 'Master Recovery Policy'],
  [/SAMD One-Time Settlement/g, 'One-Time Settlement'],
  [/SAMD Field Recovery Team/g, 'Field Recovery Team'],
  [/SAMD Operations Desk/g, 'Operations Desk'],
  [/SAMD Field Conduct Code/g, 'Field Conduct Code'],
  [/SAMD SOP/g, 'Recovery SOP'],
  [/SAMD Policy Manual/g, 'Recovery Policy Manual'],
  [/SAMD workflow/g, 'recovery workflow'],
  [/SAMD shadow ledger/g, 'recovery shadow ledger'],
  [/SAMD monitoring officer/g, 'monitoring officer'],
  [/SAMD Head Office/g, 'Recovery Head Office'],
  [/SAMD-HO/g, 'REC-HO'],
  [/SAMD Assistant/g, 'Recovery Assistant'],
  [/SAMD Performance/g, 'Recovery Performance'],
  [/SAMD personas/g, 'personas'],
  [/SAMD Officer/g, 'Recovery Officer'],
  [/SAMD Supervisor/g, 'Recovery Supervisor'],
  [/SAMD Head/g, 'Recovery Head'],
  [/to the SAMD Head/g, 'to the Recovery Head'],
  [/with the SAMD Head/g, 'with the Recovery Head'],
  [/needs the SAMD Head/g, 'needs the Recovery Head'],
  [/reached SAMD Head/g, 'reached Recovery Head'],
  [/Escalate to SAMD Supervisor/g, 'Escalate to Recovery Supervisor'],
  [/Head of SAMD/g, 'Head of Special Asset Management'],
  [/Deputy Head, SAMD/g, 'Deputy Head, Special Asset Management'],
  [/EVP & Head of SAMD/g, 'EVP & Head of Special Asset Management'],
  [/SVP & Deputy Head, SAMD/g, 'SVP & Deputy Head, Special Asset Management'],
  [/Head-office SAMD officer/g, 'Head-office recovery officer'],
  [/Internal SAMD Recovery/g, 'Internal Recovery'],
  [/Audit Observation Response – SAMD/g, 'Audit Observation Response'],
  [/under SAMD recovery guidelines/g, 'under recovery guidelines'],
  [/legal\.samd@/g, 'legal.recovery@'],
  [/writeoff\.samd@/g, 'writeoff.recovery@'],
  [/collateral\.samd@/g, 'collateral.recovery@'],
  [/samd\.recovery@/g, 'recovery@'],
  [/samd\.desk@/g, 'recovery.desk@'],
  [/samd\.ho@/g, 'recovery.ho@'],
  [/samd-recovery@/g, 'recovery@'],
  [/samd@ncc\.test/g, 'recovery@ncc.test'],
  [/samd\.head/g, 'recovery.head'],
  [/NCCSAMD/g, 'NCCREC'],
  [/NCC\/SAMD\/MEMO/g, 'NCC/REC/MEMO'],
  [/ncc_samd_backup_/g, 'ncc_recovery_backup_'],
  [/samdPerformance/g, 'recoveryPerformance'],
  [/\/\* SAMD performance/g, '/* Recovery performance'],
  [/badge="SAMD"/g, 'badge="Recovery"'],
  [/>SAMD</g, '>Recovery<'],
  [/title="SAMD"/g, 'title="Recovery"'],
  [/SAMD Notice/g, 'Recovery Notice'],
  [/SAMD Recovery/g, 'Recovery'],
  [/ \$\{BANKS\[getBank\(\)\]\.legal\} SAMD/g, ' ${BANKS[getBank()].legal}'],
  [/legal\} SAMD Recovery/g, 'legal} Recovery'],
  [/legal\} SAMD Notice/g, 'legal} Recovery Notice'],
  [/legal\} SAMD regarding/g, 'legal} regarding'],
  [/legal\} SAMD`/g, 'legal}`'],
  [/bnBank\(\)\} SAMD/g, 'bnBank()}'],
  [/Hi, I am the Recovery Assistant/g, 'Hi, I am the Recovery Assistant'],
  // storage / prefs keys in code
  [/STORAGE_PREFIX = `ncc_samd_v\$\{DB_VERSION\}_`/g, 'STORAGE_PREFIX = `ncc_lrs_v${DB_VERSION}_`'],
  [/const STORAGE_KEY = 'samd\.bank'/g, "const STORAGE_KEY = 'lrs.bank'"],
  [/const PREFIX = 'samd\.notice\.'/g, "const PREFIX = 'lrs.notice.'"],
  [/'samd\.bank'/g, "'lrs.bank'"],
  // leftover standalone
  [/ SAMD /g, ' '],
  [/ SAMD,/g, ','],
  [/ SAMD\./g, '.'],
  [/\(SAMD\)/g, ''],
  [/– SAMD /g, '– '],
  [/· SAMD/g, ''],
  [/"SAMD"/g, '"Recovery"'],
  [/'SAMD'/g, "'Recovery'"],
  [/`SAMD`/g, '`Recovery`'],
];

let n = 0;
for (const file of files) {
  if (!fs.existsSync(file)) continue;
  let t = fs.readFileSync(file, 'utf8');
  const o = t;
  for (const [a, b] of reps) t = t.replace(a, b);
  if (t !== o) {
    fs.writeFileSync(file, t);
    n++;
    console.log('updated', path.relative(ROOT, file));
  }
}
console.log('files changed', n);
