// Writes the final .xlsx in one pass with ExcelJS (values, formulas, bold headings, statement screenshots).
// One pass avoids the old SheetJS -> ExcelJS round trip that made Excel ask to "repair" the file.
import type { WorkBook } from 'xlsx';
import type { TraceResult } from '../engine/types';

const BOLD = { name: 'Calibri', size: 11, bold: true };
/** Removes characters that are invalid in XML and caps text at Excel's 32,000-character cell limit. */
export const cleanText = <T>(s: T): T =>
  (typeof s === 'string'
    ? s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '').slice(0, 32000)
    : s) as T;

export async function toXlsx(book: WorkBook, res: TraceResult[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.calcProperties = { fullCalcOnLoad: true };
  book.SheetNames.forEach(sn => {
    const s = book.Sheets[sn], ws = wb.addWorksheet(sn), rg = XLSX.utils.decode_range(s['!ref'] || 'A1');
    (s['!cols'] || []).forEach((c, i) => { if (c && c.wch) ws.getColumn(i + 1).width = c.wch; });
    for (let R = rg.s.r; R <= rg.e.r; R++) for (let C = rg.s.c; C <= rg.e.c; C++) {
      const c = s[XLSX.utils.encode_cell({ r: R, c: C })];
      if (!c || (c.v == null && !c.f)) continue;
      const cell = ws.getCell(R + 1, C + 1);
      cell.value = c.f ? { formula: c.f } as never : cleanText(c.v);
      if (typeof c.v === 'string' && ((sn === 'Summary' && R === 0) || /^(\d\) |MATCHING RESULT|Sample \d)/.test(c.v))) cell.font = BOLD;
    }
  });
  const sm = wb.getWorksheet('Summary')!;
  const c0 = (book.Sheets['Summary'] ? XLSX.utils.decode_range(book.Sheets['Summary']['!ref']!).e.c : 19) + 2;
  if (res.some(r => r.ev)) {
    ['Statement date', 'Statement amount', 'Statement evidence'].forEach((t, k) => { const c = sm.getCell(1, c0 + k); c.value = t; c.font = BOLD; });
    sm.getColumn(c0 + 2).width = 60;
  }
  res.forEach((r, i) => {
    const ev = r.ev;
    if (!ev) return;
    sm.getCell(2 + i, c0).value = ev.date || '';
    sm.getCell(2 + i, c0 + 1).value = ev.amt === undefined ? '' : ev.amt;
    sm.getCell(2 + i, c0 + 2).value = cleanText(ev.status);
    const ws = wb.getWorksheet(book.SheetNames[i + 1]);
    if (!ws) return;
    let n = ws.rowCount + 2, last = 0; // evidence is the section after the last numbered one ("4)" or "5)")
    ws.getColumn(1).eachCell(c => { const m = /^(\d)\) /.exec(String(c.value ?? '')); if (m) last = Math.max(last, +m[1]); });
    ws.getCell(n, 1).value = (last + 1) + ') Bank statement evidence'; ws.getCell(n, 1).font = BOLD;
    const evs = r.evs && r.evs.length ? r.evs : [ev];
    evs.forEach((e, k) => {
      if (evs.length > 1) { n += k ? 2 : 1; ws.getCell(n, 1).value = cleanText((e.label || 'Payment ' + (k + 1) + ' of ' + evs.length) + ': GL row ' + e.glRow + ' (' + e.gl + ')'); ws.getCell(n, 1).font = BOLD; }
      if (!e.url) { ws.getCell(n + 1, 1).value = 'No screenshot: ' + cleanText(e.status); n += 1; return; }
      ws.getCell(n + 1, 1).value = cleanText('File: ' + e.st + ' | page ' + e.page + ' | statement date ' + e.date + ' | amount ' + e.amt + ' | ' + e.status);
      ws.getCell(n + 2, 1).value = cleanText(e.desc);
      const W = Math.min(e.w!, 620), H = (e.h! * W) / e.w!;
      try {
        const id = wb.addImage({ base64: e.url, extension: 'png' });
        ws.addImage(id, { tl: { col: 0, row: n + 3 }, ext: { width: W, height: H } });
      } catch (x) { ws.getCell(n + 3, 1).value = 'The screenshot could not be placed in this sheet (' + (x as Error).message + ').'; }
      n += 3 + Math.ceil(H / 20); // default row height is 20 px
    });
  });
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
