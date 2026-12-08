/**
 * Strip the word "demo" from user-visible strings across src + index.html.
 * Keeps working credentials by renaming demo123 -> pass123.
 * Renames demoPassword field -> loginPassword in code/data.
 */
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(import.meta.dirname, '..');
const TARGETS = ['src', 'index.html'];

function walk(dir, out = []) {
  const st = fs.statSync(dir);
  if (st.isFile()) {
    if (/\.(ts|tsx|js|jsx|html|css|md|json)$/.test(dir)) out.push(dir);
    return out;
  }
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    walk(path.join(dir, name), out);
  }
  return out;
}

const files = [];
for (const t of TARGETS) {
  const p = path.join(ROOT, t);
  if (fs.existsSync(p)) walk(p, files);
}

/** Ordered replacements — longer / more specific first */
const REPLACEMENTS = [
  // password / field
  [/demoPassword/g, 'loginPassword'],
  [/demo123/g, 'pass123'],

  // titles / badges / labels
  [/SAMD Loan Recovery Management \(Demo\)/g, 'SAMD Loan Recovery Management'],
  [/ · Demo prototype/g, ''],
  [/Demo prototype/g, 'Prototype'],
  [/Presentation & Demo Data Controls/g, 'Presentation & Data Controls'],
  [/Demo role and user switcher/g, 'Role and user switcher'],
  [/Switch active demo role or user/g, 'Switch active role or user'],
  [/Demo controls/g, 'System controls'],
  [/Demo Tools/g, 'Tools'],
  [/Demo:/g, 'Role:'],
  [/Demo Role:/g, 'Role:'],
  [/Demo user switched/g, 'User switched'],
  [/Cannot switch demo user/g, 'Cannot switch user'],
  [/Demo User/g, 'User'],
  [/Demo session switched/g, 'Session switched'],
  [/Switch to user \(Demo RBAC\)/g, 'Switch to this user'],
  [/Test Role in Demo Mode/g, 'Test this role'],
  [/Access Restricted for Current Demo Role/g, 'Access Restricted for Current Role'],
  [/Use the Demo Role Switcher/g, 'Use the Role Switcher'],
  [/Switch to Administrator \(Demo\)/g, 'Switch to Administrator'],
  [/Predefined Demo Roles/g, 'Predefined Roles'],
  [/Switch active session to this role for demo/g, 'Switch active session to this role'],
  [/Quick Demo Login by Role \(RBAC\)/g, 'Quick Login by Role (RBAC)'],
  [/Demo accounts/g, 'Sample accounts'],
  [/Demo login failed/g, 'Login failed'],
  [/fictional Bangladeshi demo data/g, 'fictional Bangladeshi sample data'],
  [/Your demo data stays saved/g, 'Your data stays saved'],
  [/Reset demo data\?/g, 'Reset sample data?'],
  [/Reset demo data/g, 'Reset sample data'],
  [/Demo data reset/g, 'Sample data reset'],
  [/Full demo database exported/g, 'Full database exported'],
  [/Demo database reset/g, 'Database reset'],
  [/Demo sample data reload/g, 'Sample data reload'],
  [/ncc_samd_demo_backup_/g, 'ncc_samd_backup_'],
  [/Demo password/g, 'Login password'],
  [/plain text demo credential/g, 'plain text credential'],
  [/Reset password to pass123/g, 'Reset password to pass123'], // already renamed pass
  [/Demo Compliance Disclaimer/g, 'Compliance Disclaimer'],
  [/demo examples requiring/g, 'sample examples requiring'],
  [/Bangladesh Bank \(Demo\)/g, 'Bangladesh Bank'],
  [/Demo Examples/g, 'Sample Examples'],
  [/\(demo examples\)/g, '(sample examples)'],
  [/Infrastructure Checklist \(Demo\)/g, 'Infrastructure Checklist'],
  [/for demonstration —/g, 'in this browser —'],
  [/Send Manual Reminder \(Demo\)/g, 'Send Manual Reminder'],
  [/DEMO — Simulated Reminder Monitoring:/g, 'Simulated Reminder Monitoring:'],
  [/DEMO — Simulated Scheduler Only:/g, 'Simulated Scheduler Only:'],
  [/manual demo triggers/g, 'manual triggers'],
  [/fictional demonstration coordinates/g, 'fictional coordinates'],
  [/configurable demo rates/g, 'configurable rates'],
  [/DEMO \/ SIMULATION MODE:/g, 'SIMULATION MODE:'],
  [/StatusBadge status="DEMO"/g, 'StatusBadge status="SIMULATED"'],
  [/status=\{?"DEMO"\}?/g, (m) => m.replace('DEMO', 'SIMULATED')],
  [/ · DEMO/g, ' · SIMULATED'],
  [/ ·DEMO/g, ' · SIMULATED'],
  [/Test \(DEMO\)/g, 'Test'],
  [/Preview & Test SMS \(DEMO\)/g, 'Preview & Test SMS'],
  [/Preview & Test Email \(DEMO\)/g, 'Preview & Test Email'],
  [/Preview & Simulate BOT Call \(DEMO\)/g, 'Preview & Simulate BOT Call'],
  [/SMS Rule Configuration · DEMO/g, 'SMS Rule Configuration'],
  [/Email Rule Configuration · DEMO/g, 'Email Rule Configuration'],
  [/AI BOT Call Rule Configuration · DEMO/g, 'AI BOT Call Rule Configuration'],
  [/BanglaTel SMS \(Demo\)/g, 'BanglaTel SMS'],
  [/Create demo /g, 'Create '],
  [/Create Demo Campaign/g, 'Create Campaign'],
  [/Demo Voice BOT Wave/g, 'Voice BOT Wave'],
  [/Demo SMS Reminder Wave/g, 'SMS Reminder Wave'],
  [/Create demo /gi, 'Create '],
  [/\(Simulated DEMO\)/g, '(Simulated)'],
  [/\[SIMULATED DEMO\]/g, '[SIMULATED]'],
  [/\(SIMULATED DEMO\)/g, '(SIMULATED)'],
  [/\[DEMO — SIMULATED\]/g, '[SIMULATED]'],
  [/DEMO — SIMULATED/g, 'SIMULATED'],
  [/\[DEMO TEST\]/g, '[TEST]'],
  [/\[DEMO\]/g, ''],
  [/Panel Lawyer Chamber \(Demo\)/g, 'Panel Lawyer Chamber'],
  [/Rule Test \(Demo\)/g, 'Rule Test'],
  [/Manual Dispatch \(Demo\)/g, 'Manual Dispatch'],
  [/demoLabel:/g, 'simLabel:'],
  [/'demoLabel'/g, "'simLabel'"],
  [/"demoLabel"/g, '"simLabel"'],
  [/\.demoLabel/g, '.simLabel'],
  [/DEMO_COMM_TEST_DISPATCH/g, 'COMM_TEST_DISPATCH'],
  [/DEMO_COMM_SIMULATE/g, 'COMM_SIMULATE'],
  [/demo@example\.test/g, 'sample@example.test'],
  [/borrower@demo\.test/g, 'borrower@sample.test'],
  [/-demo\.test/g, '.test'],
  [/findDemoUserForRoleOrPersona/g, 'findUserForRoleOrPersona'],
  [/resetDemoData/g, 'resetSampleData'],
  [/DemoRolePersona/g, 'RolePersona'],
  [/handle="demoSwitch"/g, 'handleRoleSwitch'], // unlikely
];

// Second pass patterns for remaining generic Demo words in strings
const GENERIC = [
  // "Demo " at start of phrase inside quotes/JSX
  [/(['"`])Demo /g, '$1'],
  [/(['"`])DEMO /g, '$1'],
  [/ Demo(['"`])/g, '$1'],
  [/ DEMO(['"`])/g, '$1'],
  [/\(Demo\)/g, ''],
  [/\(DEMO\)/g, ''],
  [/\[Demo\]/g, ''],
  [/ — Demo/g, ''],
  [/ · Demo/g, ''],
  [/\/ Demo/g, '/'],
  [/ Demo Mode/g, ''],
  [/demo data/gi, 'sample data'],
  [/Demo Data/g, 'Sample Data'],
  [/DEMO DATA/g, 'SAMPLE DATA'],
  [/demonstration/gi, 'simulation'],
];

let changedFiles = 0;
let totalHits = 0;

for (const file of files) {
  let text = fs.readFileSync(file, 'utf8');
  const original = text;
  for (const [re, to] of REPLACEMENTS) {
    const before = text;
    text = typeof to === 'function' ? text.replace(re, to) : text.replace(re, to);
    if (text !== before) {
      const m = before.match(re);
      totalHits += m ? m.length : 1;
    }
  }
  for (const [re, to] of GENERIC) {
    const before = text;
    text = text.replace(re, to);
    if (text !== before) {
      const m = before.match(re);
      totalHits += m ? m.length : 1;
    }
  }
  if (text !== original) {
    fs.writeFileSync(file, text);
    changedFiles++;
    console.log('updated', path.relative(ROOT, file));
  }
}

console.log(`\nDone. Files changed: ${changedFiles}`);
