# Ziad Younes Tool — developer guide

**For users:** open `GL_Sample_Tracer.html` in Chrome or Edge. It is a single self-contained file, and nothing is uploaded anywhere.
The rest of this folder is only for changing the tool.

## Folder
| Path | What it is |
|---|---|
| `GL_Sample_Tracer.html` | **The tool** (built output, do not edit by hand). |
| `index.html` | Page markup and design (edit the layout here). |
| `src/engine/` | Tracing engine, no browser needed: `util` (amounts/dates/names), `headers` (column detection), `accounts` (trial balance, TB↔GL tie, Split resolver, sign convention), `validate`, `allocate`, `deposits`, `trace` (8 routes), `status`, `types`. |
| `src/evidence/` | Bank statement PDFs: `statement` (parser + line finder), `image` (OCR, skew, screenshots), `attach`. |
| `src/output/` | Excel: `workbook` (layout of the Summary and sample tabs), `excel` (final .xlsx with pictures). |
| `src/ui/app.ts` | Page wiring (buttons, report, results table, download). |
| `tests/` | `engine.test.ts` (Vitest), `fixtures/scenarios.mjs` (shared test inputs), `golden/` (reference output). |
| `legacy/` | Frozen earlier versions: `GL_Sample_Tracer.v1.html` (last single-file JS version), `v0-before-review`, and the old test scripts. |
| `tools/node/` | Portable Node.js 22 (developer machine only). |
| `testing data/` | Real client files used by the tests. **Confidential: never share or commit.** |

## Commands (PowerShell, in this folder)
Put the portable Node on the path for the session:
```powershell
$env:Path = "$PWD\tools\node;" + $env:Path
```
Run all tests (type check is separate):
```powershell
npx vitest run
```
Type check:
```powershell
npx tsc --noEmit
```
Build and update `GL_Sample_Tracer.html`:
```powershell
npm run build
```
Live preview while editing (http://localhost:5173):
```powershell
npm run dev
```

## The golden test (how behaviour is protected)
`tests/golden/golden.json` holds the exact output of the legacy engine (`legacy/GL_Sample_Tracer.v1.html`):
28 synthetic route scenarios, 8 validation cases, and the real case 1 data (3 samples, 40 invoices, 17 bills, every workpaper cell).
The TypeScript engine must reproduce it exactly.

- **Refactoring** (no behaviour change intended): the golden test must stay green.
- **Intended behaviour change** (a fix or new rule): the golden test will fail on the affected cases. Check that each difference is the intended one, then refresh the reference from the new engine with `npm run golden:update`, and keep the code change and the new `golden.json` together. (`npm run golden:legacy` re-captures it from `legacy/GL_Sample_Tracer.v1.html`.)
- `npm run golden:diff` lists, sample by sample, what the current code would change in the reference (before → after status and explanation, plus totals). Use it to review a change before `golden:update`.
- Real cases: every folder `testing data/<case>/` with `General ledgar`, `Samples` and `Trail Balance` subfolders (one .xlsx each) is picked up automatically. To add a client case, just add a folder, then run `npm run golden:update`.
- `tests/audit-rules.test.ts` holds small hand-built examples for each audit rule (deposits, prepayments, statement window...).
- `golden.json` contains client data from `testing data/`: keep it private.

The built file is fully offline (about 12 MB): `vite.config.ts` (plugin `offline-libs`) inlines SheetJS 0.18.5, PDF.js 3.11.174 (+ worker), ExcelJS 4.4.0, Tesseract.js 5.1.1 (+ SIMD LSTM core and English `best_int` data) and the Inter / Space Grotesk fonts from `node_modules`; `index.html` keeps the cdnjs tags only as markers, which the plugin replaces (dev and build; the build fails if any outside script or link is left). `src/ui/libs.ts` turns the inlined worker files into blob: URLs (built so they also work from file://). Reading the workbooks, validation and tracing run in a Web Worker (`src/worker/`); statements, screenshots and the Excel are made on the page.
