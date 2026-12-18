// Checks golden.json (old engine) against the hand-written expectations of the synthetic scenarios.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, SYNTHETIC_CASES } from '../fixtures/scenarios.mjs';
const g = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'golden', 'golden.json'), 'utf8'));
let pass = 0, fail = 0;
for (const [label, , , exps] of SYNTHETIC_CASES) exps.forEach((exp, i) => {
  const r = g.synthetic[label][i], v = k => k === 'legs' ? r.legs.length : (k === 'remaining' || k === 'allocated') ? r[k] / 100 : r[k];
  const bad = Object.keys(exp).filter(k => v(k) !== exp[k]);
  if (bad.length) { fail++; console.log('FAIL', label, bad.map(k => `${k}: got ${v(k)} expected ${exp[k]}`).join('; ')); } else pass++;
});
console.log(`PASS ${pass} FAIL ${fail}`);
