// Runs the engine of a legacy single-file HTML (default: legacy/GL_Sample_Tracer.v1.html) on every test
// scenario and writes tests/golden/golden.json.
// Usage: node tests/golden/capture.mjs [path-to-html] [output.json]
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as XLSXns from 'xlsx';
import { ROOT, syntheticGL, SYNTHETIC_CASES, validationCases, realCases, BASE_CFG, snapResult, snapValidation, snapCase } from '../fixtures/scenarios.mjs';

const XLSX = XLSXns.default && XLSXns.default.utils ? XLSXns.default : XLSXns;
const htmlPath = process.argv[2] || path.join(ROOT, 'legacy', 'GL_Sample_Tracer.v1.html');
const dest = process.argv[3] || path.join(ROOT, 'tests', 'golden', 'golden.json');
const html = fs.readFileSync(htmlPath, 'utf8');
const cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < 0) throw new Error('marker not found: ' + a); return html.slice(i, j); };
const ctx = vm.createContext({ XLSX, console });
const api = vm.runInContext(cut('/*CORE*/', '/*END*/') + '\n' + cut('const m=n=>n/100;', '\nlet book=null') + '\n;({validate,trace,buildBook,lower:nl})', ctx);

const toSets = roles => Object.fromEntries(Object.entries(roles).map(([k, v]) => [k, new Set(v)]));
const out = { source: path.basename(htmlPath), synthetic: {}, validation: {}, real: {} };
const { GL, roles } = syntheticGL();
for (const [label, mt, samples] of SYNTHETIC_CASES) out.synthetic[label] = api.trace(GL, samples.map(s => ({ ...s })), { mt, ...BASE_CFG, roles: toSets(roles) }).map(snapResult);
for (const [label, wbs] of validationCases()) out.validation[label] = snapValidation(api.validate(wbs));
for (const c of realCases()) out.real[c] = snapCase(api, c);
fs.writeFileSync(dest, JSON.stringify(out, null, 1));
console.log(`${path.basename(dest)} written from ${out.source}: ${Object.values(out.synthetic).flat().length} synthetic results, ${Object.keys(out.validation).length} validation cases, real cases: ${Object.keys(out.real).join(', ') || 'none'}`);
