// Lists every result that differs between two snapshots (default: golden.json vs current.json).
// Usage: node tests/golden/diff.mjs [old.json] [new.json] [--full]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../fixtures/scenarios.mjs';

const args = process.argv.slice(2).filter(a => !a.startsWith('--')), full = process.argv.includes('--full');
const dir = path.join(ROOT, 'tests', 'golden');
const A = JSON.parse(fs.readFileSync(args[0] || path.join(dir, 'golden.json'), 'utf8'));
const B = JSON.parse(fs.readFileSync(args[1] || path.join(dir, 'current.json'), 'utf8'));
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const line = r => r ? `${r.status} / ${r.conf} / route ${r.route}` : '(none)';
let n = 0;
const results = (label, a = [], b = []) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (same(a[i], b[i])) continue;
    n++;
    const r = b[i] || a[i];
    console.log(`\n# ${label} [${i}] sample ${r.id} ${r.num || ''} ${r.name || ''}`);
    console.log(`  before: ${line(a[i])}\n  after:  ${line(b[i])}`);
    if (!a[i] || !b[i] || a[i].explain !== b[i].explain) console.log(`  explain before: ${a[i]?.explain}\n  explain after:  ${b[i]?.explain}`);
    if (full) for (const k of new Set([...Object.keys(a[i] || {}), ...Object.keys(b[i] || {})]))
      if (k !== 'explain' && !same(a[i]?.[k], b[i]?.[k])) console.log(`  ${k}: ${JSON.stringify(a[i]?.[k])} -> ${JSON.stringify(b[i]?.[k])}`);
  }
};
for (const k of Object.keys(B.synthetic)) results('synthetic ' + k, A.synthetic[k], B.synthetic[k]);
for (const k of Object.keys(B.validation)) if (!same(A.validation[k], B.validation[k])) { n++; console.log(`\n# validation ${k}\n  before: ${JSON.stringify(A.validation[k])}\n  after:  ${JSON.stringify(B.validation[k])}`); }
for (const c of Object.keys(B.real || {})) {
  const a = (A.real || {})[c] || {}, b = B.real[c];
  if (!same(a.validation, b.validation)) {
    n++; console.log(`\n# ${c} validation`);
    for (const k of new Set([...Object.keys(a.validation || {}), ...Object.keys(b.validation || {})]))
      if (!same(a.validation?.[k], b.validation?.[k])) console.log(`  ${k}:\n    before: ${JSON.stringify(a.validation?.[k])}\n    after:  ${JSON.stringify(b.validation?.[k])}`);
  }
  if (a.mode !== b.mode) { n++; console.log(`\n# ${c} mode ${a.mode} -> ${b.mode}`); }
  for (const p of ['samples', 'invoices', 'bills']) results(`${c} ${p}`, a[p], b[p]);
  if (!same(a.book, b.book)) { n++; console.log(`\n# ${c} workpaper layout changed (run with --full on the samples above for details)`); }
}
const tally = s => Object.entries((s || []).reduce((m, r) => (m[r.status] = (m[r.status] || 0) + 1, m), {})).map(([k, v]) => `${k} ${v}`).join(', ');
console.log('\n=== status totals (before -> after)');
for (const c of Object.keys(B.real || {})) for (const p of ['samples', 'invoices', 'bills'])
  console.log(`${c} ${p}: ${tally((A.real || {})[c]?.[p])}  ->  ${tally(B.real[c][p])}`);
console.log(`\n${n} difference(s)`);
