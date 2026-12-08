import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(import.meta.dirname, '..');

function walk(dir, out = []) {
  const st = fs.statSync(dir);
  if (st.isFile()) {
    if (/\.(ts|tsx|js|jsx|html|css)$/.test(dir)) out.push(dir);
    return out;
  }
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'scripts') continue;
    walk(path.join(dir, name), out);
  }
  return out;
}

const files = walk(path.join(ROOT, 'src'));

const REPLACEMENTS = [
  // auth / switcher (keep function behavior; rename visible + symbols used in UI logs)
  [/DEMO_ROLE_SWITCH/g, 'ROLE_SWITCH'],
  [/switchDemoUser/g, 'switchUserById'],
  [/switchDemoRole/g, 'switchRoleByPersona'],
  [/\(Demo Role Switch\)/g, '(Role Switch)'],
  [/\[DEMO RBAC\]/g, '[RBAC]'],
  [/cannot be used in demo switcher/g, 'cannot be used in the role switcher'],
  [/No active demo user found/g, 'No active user found'],
  [/reset demo passwords/g, 'reset passwords'],
  [/demo default/g, 'default'],

  // storage keys stay versioned but rename demo in comments/labels; keep prefix for data continuity
  // Changing STORAGE_PREFIX would wipe users' data - leave ncc_demo_v prefix as technical key
  [/Every collection is persisted under a versioned key: ncc_demo_v1_<collection>/g, 'Every collection is persisted under a versioned LocalStorage key.'],
  [/function demoKeys/g, 'function sampleKeys'],
  [/demoKeys\(\)/g, 'sampleKeys()'],
  [/wipeDemoKeys/g, 'wipeSampleKeys'],
  [/Remove every demo key/g, 'Remove every sample-data key'],
  [/wipe every demo key/g, 'wipe every sample-data key'],
  [/NCC Bank SAMD Demo Prototype/g, 'NCC Bank SAMD Prototype'],
  [/NCC Bank SAMD demo prototype/g, 'NCC Bank SAMD prototype'],
  [/Central domain types for the NCC Bank SAMD demo prototype/g, 'Central domain types for the NCC Bank SAMD prototype'],

  // UI phrases
  [/Demo Calculation Assumptions/g, 'Calculation Assumptions'],
  [/demo values/gi, 'sample values'],
  [/Demo Example Notice/g, 'Example Notice'],
  [/Demo Example – Requires Bank Validation/g, 'Example – Requires Bank Validation'],
  [/Demo Example \(Requires Bank Validation\)/g, 'Example (Requires Bank Validation)'],
  [/Demo Example/g, 'Example'],
  [/demoValidationNote/g, 'validationNote'],
  [/const demoTag/g, 'const exampleTag'],
  [/demoTag\(\)/g, 'exampleTag()'],
  [/DEMO MODE:/g, 'SIMULATION MODE:'],
  [/DEMO ONLY/g, 'SIMULATED'],
  [/DEMO SIMULATION:/g, 'SIMULATION:'],
  [/DEMO RECORD:/g, 'RECORD:'],
  [/Manual Demo Simulation/g, 'Manual Simulation'],
  [/Override blackout for demo test/g, 'Override blackout for test'],
  [/DEMO simulated/g, 'simulated'],
  [/\(DEMO simulated\)/g, '(simulated)'],
  [/\(DEMO ONLY\)/g, '(simulated)'],
  [/Simulate Borrower Communication \(DEMO ONLY\)/g, 'Simulate Borrower Communication'],
  [/Simulate Borrower Communication \(SIMULATED\)/g, 'Simulate Borrower Communication'],

  // gateways / seeds
  [/DemoSMS Gateway/g, 'BanglaTel SMS Gateway'],
  [/DemoMail SMTP Relay/g, 'Mail SMTP Relay'],
  [/DemoVoice BOT Engine/g, 'Voice BOT Engine'],
  [/NCCBANK \(DEMO PROTOTYPE\)/gi, 'NCCBANK'],
  [/NCC Bank \(DEMO PROTOTYPE\)/g, 'NCC Bank'],
  [/NCC Bank SAMD \(DEMO PROTOTYPE\)/g, 'NCC Bank SAMD'],
  [/DEMO PROTOTYPE/g, 'PROTOTYPE'],

  // IDs that contain DEMO (visible in tables)
  [/NID-DEMO-/g, 'NID-'],
  [/TIN-DEMO-/g, 'TIN-'],
  [/BIN-DEMO-/g, 'BIN-'],
  [/BAR-DEMO-/g, 'BAR-'],
  [/BC-DEMO-/g, 'BC-'],
  [/EVD-DEMO-/g, 'EVD-'],
  [/BRC-DEMO-/g, 'BRC-'],
  [/POL-DEMO-/g, 'POL-'],
  [/DMS-NCC-DEMO/g, 'DMS-NCC'],

  [/ \(demo\)/gi, ''],
  [/ \(demo rates\)/gi, ' (sample rates)'],
  [/\(demo rates\)/gi, '(sample rates)'],
  [/demo rates/gi, 'sample rates'],
  [/demo scale/gi, 'sample scale'],
  [/demo purposes/gi, 'sample purposes'],
  [/demo-level/gi, 'basic'],
  [/demo credentials/gi, 'sample credentials'],
  [/invalid demo credentials/gi, 'invalid credentials'],
  [/Demo CBS\/CMS/g, 'CBS/CMS'],
  [/Connected to Demo CBS/g, 'Connected to CBS'],
  [/under SAMD recovery guidelines \(demo\)/gi, 'under SAMD recovery guidelines'],
  [/One-time Exit scheme \(demo\)/gi, 'One-time Exit scheme'],
  [/Full access to every module and configuration \(demo\)/gi, 'Full access to every module and configuration'],
  [/ \(Demo\)$/g, ''],
  [/replace\(\/ \\\(Demo\\\)\$\//g, 'replace(/ \\(Sample\\)$/'], // keep regex working if present
  [/demo@mail\.test/g, 'sample@mail.test'],
  [/signoff_letter_demo\.pdf/g, 'signoff_letter.pdf'],
  [/placeholder: 'NID-DEMO-/g, "placeholder: 'NID-"],
  [/placeholder: 'TIN-DEMO-/g, "placeholder: 'TIN-"],
  [/placeholder: 'e\.g\. EVD-DEMO-/g, "placeholder: 'e.g. EVD-"],
  [/Evidence metadata logged for bank compliance review \(demo\)/gi, 'Evidence metadata logged for bank compliance review'],
  [/Submitted evidence metadata \(demo\)/gi, 'Submitted evidence metadata'],
  [/bank compliance review \(demo\)/gi, 'bank compliance review'],

  // comments that still say demo
  [/Canonical demo RBAC/g, 'Canonical RBAC'],
  [/Demo recording/g, 'Call recording'],
  [/Demo incentive rates/g, 'Incentive rates'],
  [/configurable PROTOTYPE ASSUMPTION/g, 'configurable prototype assumption'],
  [/that you can change\. They exist only to demonstrate/g, 'that you can change. They exist only to show'],
  [/Calculated with demo rates/gi, 'Calculated with sample rates'],
  [/Calculated with sample rates \(prototype assumption\)/g, 'Calculated with sample rates (prototype assumption)'],
  [/in the demo raises/g, 'in the app raises'],
  [/Page shell: demo strip/g, 'Page shell: header'],
];

let n = 0;
for (const file of files) {
  let text = fs.readFileSync(file, 'utf8');
  const orig = text;
  for (const [re, to] of REPLACEMENTS) text = text.replace(re, to);
  // final sweep: remove leftover standalone Demo/DEMO words in string-ish contexts carefully
  text = text.replace(/ Demo /g, ' ');
  text = text.replace(/ DEMO /g, ' ');
  text = text.replace(/"Demo"/g, '"Sample"');
  text = text.replace(/'Demo'/g, "'Sample'");
  text = text.replace(/`Demo`/g, '`Sample`');
  if (text !== orig) {
    fs.writeFileSync(file, text);
    n++;
    console.log('updated', path.relative(ROOT, file));
  }
}
console.log('files changed', n);
