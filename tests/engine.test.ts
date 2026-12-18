// The TypeScript engine must reproduce the legacy engine's output (tests/golden/golden.json) exactly,
// and meet the hand-written expectations of the synthetic scenarios.
import { describe, expect, it, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSXmod from 'xlsx';
// @ts-expect-error plain JS fixtures
import { ROOT, syntheticGL, SYNTHETIC_CASES, validationCases, realCases, BASE_CFG, snapResult, snapValidation, snapCase } from './fixtures/scenarios.mjs';

(globalThis as Record<string, unknown>).XLSX = (XLSXmod as unknown as { default?: unknown }).default || XLSXmod;
const { trace } = await import('../src/engine/trace');
const { validate } = await import('../src/engine/validate');
const { buildBook } = await import('../src/output/workbook');
const { lower } = await import('../src/engine/util');

const golden = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'golden', 'golden.json'), 'utf8'));
const toSets = (roles: Record<string, string[]>) => Object.fromEntries(Object.entries(roles).map(([k, v]) => [k, new Set(v)]));
type Case = [string, 'rev' | 'exp', Record<string, unknown>[], Record<string, unknown>[]];

describe('synthetic scenarios (all 8 routes, allocation, ambiguity)', () => {
  const { GL, roles } = syntheticGL();
  for (const [label, mt, samples, exps] of SYNTHETIC_CASES as Case[]) {
    it(label, () => {
      const res = trace(GL, samples.map(s => ({ ...s })) as never, { mt, ...BASE_CFG, roles: toSets(roles) } as never);
      const snap = res.map(snapResult);
      expect(snap).toEqual(golden.synthetic[label]);
      exps.forEach((exp, i) => {
        const r = snap[i];
        for (const k of Object.keys(exp)) {
          const v = k === 'legs' ? r.legs.length : k === 'remaining' || k === 'allocated' ? r[k] / 100 : r[k];
          expect(v, `${label} [${i}] ${k}`).toBe(exp[k]);
        }
      });
    });
  }
});

describe('validation report', () => {
  for (const [label, wbs] of validationCases() as [string, never][]) {
    it(label, () => { expect(snapValidation(validate(wbs))).toEqual(golden.validation[label]); });
  }
});

// Real client cases (testing data/<case>/). Each part is compared separately so a failure says which part changed.
for (const c of realCases() as string[]) {
  describe.skipIf(!golden.real || !golden.real[c])(`real data: ${c}`, () => {
    let snap: Record<string, unknown>;
    beforeAll(() => { snap = snapCase({ validate, trace, buildBook, lower }, c); });
    for (const part of ['validation', 'mode', 'samples', 'invoices', 'bills', 'book'])
      it(part, () => { expect(snap[part]).toEqual(golden.real[c][part]); });
  });
}
