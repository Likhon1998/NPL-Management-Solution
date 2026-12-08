import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(import.meta.dirname, '..');

function walk(dir, out = []) {
  const st = fs.statSync(dir);
  if (st.isFile()) {
    if (/\.(ts|tsx|js|jsx|html)$/.test(dir)) out.push(dir);
    return out;
  }
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'scripts') continue;
    walk(path.join(dir, name), out);
  }
  return out;
}

const reps = [
  [/PWO-DEMO-/g, 'PWO-'],
  [/\(demo value\)\./gi, '(sample value).'],
  [/\(demo\)\./gi, '.'],
  [/, demo\)\./gi, ').'],
  [/const DEMO_NOTE/g, 'const SAMPLE_NOTE'],
  [/DEMO_NOTE/g, 'SAMPLE_NOTE'],
  [/BB-DEMO-/g, 'BB-'],
  [/_Demo\./g, '_Sample.'],
  [/\(demo example\)\./gi, '.'],
  [/handleExportDemoData/g, 'handleExportData'],
  [/handleResetDemoData/g, 'handleResetData'],
  [/demoToolsItems/g, 'toolsItems'],
  [/DEMO: 'amber'/g, "SIMULATED: 'amber', DEMO: 'amber'"],
  [/const demoSwitch/g, 'const roleSwitch'],
  [/demoSwitch\(/g, 'roleSwitch('],
  [/current demo role/gi, 'current role'],
  [/by a demo Voice BOT/gi, 'by a Voice BOT'],
  [/Attach a demo recording/gi, 'Attach a recording'],
  [/optional demo file/gi, 'optional file'],
  [/to demonstrate recordings/gi, 'as a recording sample'],
  [/the demo does not upload/gi, 'this app does not upload'],
  [/to demonstrate failures/gi, 'to show failures'],
  [/your demo credential/gi, 'your login credential'],
  [/for a demo user/gi, 'for a user'],
  [/demo example/gi, 'sample example'],
  [/demonstrate how/gi, 'show how'],
  [/demonstrate /gi, 'show '],
  [/Demonstration/g, 'Simulation'],
  [/demonstration/g, 'simulation'],
];

let n = 0;
for (const file of walk(path.join(ROOT, 'src'))) {
  let t = fs.readFileSync(file, 'utf8');
  const o = t;
  for (const [a, b] of reps) t = t.replace(a, b);
  if (t !== o) {
    fs.writeFileSync(file, t);
    n++;
    console.log('updated', path.relative(ROOT, file));
  }
}
console.log('files', n);
