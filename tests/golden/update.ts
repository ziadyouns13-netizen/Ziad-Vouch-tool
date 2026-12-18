// Regenerates tests/golden/golden.json from the TypeScript engine.
// Use ONLY after an intended behaviour change, once every difference reported by `npx vitest run` has been checked.
// Run: npm run golden:update
import fs from 'node:fs';
import path from 'node:path';
import * as XLSXmod from 'xlsx';
// @ts-expect-error plain JS fixtures
import { ROOT, syntheticGL, SYNTHETIC_CASES, validationCases, realCases, BASE_CFG, snapResult, snapValidation, snapCase } from '../fixtures/scenarios.mjs';

(globalThis as Record<string, unknown>).XLSX = (XLSXmod as unknown as { default?: unknown }).default || XLSXmod;
const { trace } = await import('../../src/engine/trace');
const { validate } = await import('../../src/engine/validate');
const { buildBook } = await import('../../src/output/workbook');
const { lower } = await import('../../src/engine/util');
const api = { validate, trace, buildBook, lower };

const toSets = (roles: Record<string, string[]>) => Object.fromEntries(Object.entries(roles).map(([k, v]) => [k, new Set(v)]));
const out: { source: string; synthetic: Record<string, unknown>; validation: Record<string, unknown>; real: Record<string, unknown> } = { source: 'typescript engine (src/)', synthetic: {}, validation: {}, real: {} };
const { GL, roles } = syntheticGL();
for (const [label, mt, samples] of SYNTHETIC_CASES as [string, 'rev' | 'exp', object[]][])
  out.synthetic[label] = trace(GL, samples.map(s => ({ ...s })) as never, { mt, ...BASE_CFG, roles: toSets(roles) } as never).map(snapResult);
for (const [label, wbs] of validationCases() as [string, never][]) out.validation[label] = snapValidation(validate(wbs));
for (const c of realCases() as string[]) out.real[c] = snapCase(api, c);
// optional argument: write somewhere else (used by `npm run golden:diff`)
const dest = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'tests', 'golden', 'golden.json');
fs.writeFileSync(dest, JSON.stringify(out, null, 1));
console.log(path.basename(dest) + ' written from the TypeScript engine; real cases: ' + (Object.keys(out.real).join(', ') || 'none'));
