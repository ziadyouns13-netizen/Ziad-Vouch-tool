// Page wiring: file inputs, validation report, Run trace, results table and download.
import type { SampleMode, Status, TraceConfig, TraceResult } from '../engine/types';
import { sampleMode, validate, type Validation } from '../engine/validate';
import { trace } from '../engine/trace';
import { traceFiles, validateFiles } from '../worker/client';
import { ocrOptions, setupPdf } from './libs';
import { ROUTES } from '../engine/status';
import { fmtDay } from '../engine/util';
import { parseStatement, type OcrFn, type Statement } from '../evidence/statement';
import { makeCanvas, makeOcr, type OcrWord } from '../evidence/image';
import { attachEvidence } from '../evidence/attach';
import { buildBook } from '../output/workbook';
import { toXlsx } from '../output/excel';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);
const button = (id: string) => $<HTMLButtonElement>(id);
const esc = (s: unknown) => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const money = (n: number) => n / 100;
const errMsg = (e: unknown) => (e && (e as Error).message) || String(e);

// ---- OCR engine (Tesseract), created on first scanned page and closed after each run ----
interface OcrWorker { setParameters(p: object): Promise<void>; recognize(c: HTMLCanvasElement, o: object, out: object): Promise<{ data: { words: OcrWord[] } }>; terminate(): Promise<void> }
let ocrWorker: OcrWorker | null = null, ocrFn: OcrFn | null = null;
const getOcr = (): OcrFn => ocrFn || (ocrFn = makeOcr(async c => {
  if (!ocrWorker) { ocrWorker = await Tesseract.createWorker('eng', 1, ocrOptions()) as OcrWorker; await ocrWorker.setParameters({ tessedit_pageseg_mode: '6' }); }
  return (await ocrWorker.recognize(c, {}, { blocks: true })).data.words;
}, makeCanvas));
setupPdf();

function saveBytes(b: Uint8Array, fn: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([b as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = fn; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// ---- state ----
let V: Validation | null = null, bytes: Uint8Array | null = null, pdfs: File[] = [], running = false;

function stale(): void {
  if (bytes) { bytes = null; button('dl').disabled = true; $('msg').textContent = 'The statements changed after the trace was run. Click "Run trace" again so the screenshots are added to the Excel.'; }
}
function invalidate(): void {
  bytes = null; V = null; $('vrep').innerHTML = ''; button('dl').disabled = true; $('out').innerHTML = ''; $('rtp').innerHTML = ''; $('msg').textContent = '';
}
function syncRemoveButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('.xb[data-for]').forEach(b => { b.style.visibility = input(b.dataset.for!).files!.length ? 'visible' : 'hidden'; });
}
function renderPdfs(): void {
  $('pfl').innerHTML = pdfs.map((f, i) => '<span class="chip">' + esc(f.name) + '<button type="button" class="xb" data-i="' + i + '" title="Remove this file" aria-label="Remove ' + esc(f.name) + '">×</button></span>').join('');
  $('pfl').querySelectorAll<HTMLButtonElement>('.xb').forEach(b => { b.onclick = () => { pdfs.splice(+b.dataset.i!, 1); renderPdfs(); stale(); }; });
}

// ---- validation ----
function renderValidation(v: Validation): void {
  const L: string[] = [];
  v.E.forEach(x => L.push('<div class="vi er">✖ ' + esc(x) + '</div>'));
  v.W.forEach(x => L.push('<div class="vi wn">▲ ' + esc(x) + '</div>'));
  v.I.forEach(x => L.push('<div class="vi ok">✔ ' + esc(x) + '</div>'));
  $('vrep').innerHTML = '<div class="vh">Validation report: ' + (v.E.length ? v.E.length + ' error(s) must be fixed before tracing' : 'ready to trace') + (v.W.length ? ' · ' + v.W.length + ' warning(s)' : '') + '</div>' + L.join('');
}
async function doValidate(): Promise<Validation | null> {
  const g = input('gf').files![0], s = input('sf').files![0], t = input('tf').files![0];
  if (!g || !s || !t) { $('vrep').innerHTML = '<div class="vi wn">Choose the General Ledger, Samples and Trial balance files to validate them.</div>'; return null; }
  $('vrep').innerHTML = '<div class="vi">Validating the three workbooks...</div>';
  try { V = await validateFiles(g, s, t); }
  catch (e) { V = null; $('vrep').innerHTML = '<div class="vi er">✖ ' + esc(errMsg(e)) + '</div>'; return null; }
  renderValidation(V);
  // set Revenue / Expense from the samples' Transaction Type (the user can still change it)
  const mode = V.E.length ? null : sampleMode(V.sm);
  if (mode && input('mt').value !== mode) {
    input('mt').value = mode;
    $('vrep').insertAdjacentHTML('beforeend', '<div class="vi">"Samples are" was set to ' + (mode === 'exp' ? 'Expense' : 'Revenue') + ' from the Transaction Type column of the samples file.</div>');
  }
  return V;
}

// ---- results ----
const STATUS_CLASS: Record<Status, string> = { Matched: 'ok', 'Partially Matched': 'wn', 'Multiple Possible Matches': 'wn', 'Needs Review': 'wn', Unmatched: 'er' };
function renderResults(res: TraceResult[]): Record<string, number> {
  const cnt: Record<string, number> = {}, used: Record<number, number> = {};
  res.forEach(r => { cnt[r.status] = (cnt[r.status] || 0) + 1; if (r.route) used[r.route] = (used[r.route] || 0) + 1; });
  $('rtp').innerHTML = ROUTES.slice(1).map((n, i) => '<div class="rt' + (used[i + 1] ? ' on' : '') + '"><b>Route ' + (i + 1) + (used[i + 1] ? ' ✓ used by ' + used[i + 1] + ' sample(s)' : '') + '</b><small>' + esc(n) + '</small></div>').join('');
  const row = (r: TraceResult) => '<tr><td>' + esc(r.id) + '</td><td>' + esc(r.num) + '</td><td>' + esc(r.nm) + '</td><td>'
    + (r.route ? 'Route ' + r.route + '<br><span class="mut">' + esc(ROUTES[r.route]) + '</span>' : '<span class="mut">none</span>') + '</td>'
    + '<td><span class="badge ' + STATUS_CLASS[r.status] + '">' + esc(r.status) + '</span></td><td>' + esc(r.conf) + '</td>'
    + '<td>' + money(Math.abs(r.total || 0)).toFixed(2) + '<br><span class="mut">allocated ' + money(r.allocated).toFixed(2) + ' · remaining ' + money(r.remaining || 0).toFixed(2) + '</span></td>'
    + '<td>' + (r.bank ? esc(fmtDay(r.bank.day)) + ' / ' + money(r.bank.amt).toFixed(2) + '<br><span class="mut">' + esc(r.bank.acct) + ' · GL row ' + r.bank.row + '</span>' : '') + '</td>'
    + '<td>' + (r.ev ? esc(r.ev.status) + (r.ev.url ? '<br><img src="' + r.ev.url + '" style="max-width:260px;border-radius:6px;margin-top:6px">' : '') : '') + '</td>'
    + '<td>' + esc(r.explain) + (r.missing ? '<br><b>Missing step:</b> ' + esc(r.missing) : '') + (r.unm ? '<br><b>Unmatched amount:</b> ' + money(r.unm).toFixed(2) : '') + '</td></tr>';
  $('out').innerHTML = '<div class="sumrow">' + Object.keys(cnt).map(k => '<span class="badge ' + STATUS_CLASS[k as Status] + '">' + esc(k) + ': ' + cnt[k] + '</span>').join('') + '</div>'
    + '<table><tr><th>Sample</th><th>Document</th><th>Customer / vendor</th><th>Route used</th><th>Status</th><th>Confidence</th><th>Total and allocation</th><th>Bank / card entry</th><th>Statement evidence</th><th>Explanation</th></tr>'
    + res.map(row).join('') + '</table>';
  return cnt;
}

async function runTrace(): Promise<void> {
  if (running) return;
  running = true; button('run').disabled = button('vbtn').disabled = true;
  $('msg').textContent = 'Working...'; button('dl').disabled = true; $('out').innerHTML = ''; $('rtp').innerHTML = '';
  try {
    if (!V) await doValidate();
    if (!V) throw new Error('Choose the General Ledger, Samples and Trial balance files first.');
    if (V.E.length) throw new Error('Fix the validation errors listed above before tracing.');
    const cfg: TraceConfig = {
      mt: input('mt').value as SampleMode, roles: V.tb!.roles,
      bt: input('bt').value.trim(), bpt: input('bpt').value.trim(), it: input('it').value.trim(), pt: input('pt').value.trim(),
    };
    $('msg').textContent = 'Tracing the samples...';
    const res = await traceFiles(cfg);
    const badPdf: string[] = [];
    if (pdfs.length) {
      const sts: Statement[] = [];
      $('msg').textContent = 'Reading statements...';
      for (const f of pdfs) {
        try { sts.push(await parseStatement(await pdfjsLib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise, f.name, getOcr(), x => { $('msg').textContent = x; })); }
        catch (e) { badPdf.push(f.name + ' (' + errMsg(e) + ')'); }
      }
      if (ocrWorker) { try { await ocrWorker.terminate(); } catch { /* ignore */ } ocrWorker = null; ocrFn = null; }
      if (sts.length) { $('msg').textContent = 'Matching bank lines and taking screenshots...'; await attachEvidence(res, sts, makeCanvas); }
    }
    const book = buildBook(res);
    $('msg').textContent = 'Building the Excel file' + (res.some(r => r.ev && r.ev.url) ? ' with the screenshots' : '') + '...';
    bytes = await toXlsx(book, res);
    const cnt = renderResults(res);
    const nEv = res.filter(r => r.ev && r.ev.url).length, nEl = res.filter(r => r.ok && r.bank).length, hosted = typeof window.claude !== 'undefined';
    $('msg').innerHTML = esc((cnt['Matched'] || 0) + ' of ' + res.length + ' samples fully matched. See the status of each sample below.')
      + '<br><b>' + (!pdfs.length ? 'No bank statements were uploaded (box 4), so the Excel has NO screenshots. Add the statement PDFs and click Run trace again.'
        : 'Bank screenshots added to ' + nEv + ' of ' + nEl + ' traced sample tab(s).' + (nEv < nEl ? ' For the others, read the "Statement evidence" column to see why.' : '')) + '</b>'
      + (badPdf.length ? '<br><span class="er">Could not read PDF: ' + esc(badPdf.join(', ')) + '.' + (hosted ? ' Scanned PDFs need the OCR engine: use the downloaded HTML file or the app instead of this hosted page.' : '') + '</span>' : '');
    button('dl').disabled = false;
  } catch (e) { $('msg').innerHTML = '<span class="er">' + esc(errMsg(e)) + '</span>'; }
  finally { running = false; button('run').disabled = button('vbtn').disabled = false; }
}

async function download(): Promise<void> {
  if (!bytes) return;
  const fn = 'Sample_Trace_Output.xlsx';
  let d: { save(o: { filename: string; data: Uint8Array }): Promise<void> } | null = null;
  try { d = window.claude && window.claude.use ? await window.claude.use('downloads') : null; } catch { /* not hosted */ }
  if (d) {
    try { await d.save({ filename: fn, data: bytes }); }
    catch (e) { const er = e as { code?: string; message?: string }; if (!er || er.code !== 'declined') $('msg').textContent = 'Download could not start: ' + ((er && (er.message || er.code)) || 'unknown') + '.'; }
  } else saveBytes(bytes, fn);
}

// ---- wiring ----
document.querySelectorAll<HTMLButtonElement>('.xb[data-for]').forEach(b => {
  const i = input(b.dataset.for!);
  i.addEventListener('change', () => { syncRemoveButtons(); invalidate(); if (input('gf').files![0] && input('sf').files![0] && input('tf').files![0]) void doValidate(); });
  b.onclick = () => { i.value = ''; syncRemoveButtons(); invalidate(); };
});
input('pf').addEventListener('change', () => {
  [...input('pf').files!].forEach(f => { if (!pdfs.some(x => x.name === f.name && x.size === f.size)) pdfs.push(f); });
  input('pf').value = ''; renderPdfs(); stale();
});
button('vbtn').onclick = () => { void doValidate(); };
button('run').onclick = () => { void runTrace(); };
button('dl').onclick = () => { void download(); };
syncRemoveButtons();

// Test hook (used by the browser checks; harmless for users).
(window as unknown as { __zyt: object }).__zyt = { get V() { return V; }, get running() { return running; }, get bytes() { return bytes; }, trace, validate, buildBook, ocrOptions };
