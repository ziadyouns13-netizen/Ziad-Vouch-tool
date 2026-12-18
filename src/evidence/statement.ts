// Reading bank / credit card statement PDFs (text layer, or OCR words for scanned pages) into transaction lines,
// and finding the statement line of a GL bank row.
import type { GlRow } from '../engine/types';

/** A word or text item on a page, in PDF points (top-left origin). */
export interface TextItem { s: string; x: number; y: number; w: number; h: number }
export type OcrFn = (page: PdfPage, pageNo: number, st: Statement) => Promise<TextItem[]>;

// Minimal PDF.js 3.11 shapes used here.
export interface PdfViewport { width: number; height: number; convertToViewportPoint(x: number, y: number): number[] }
export interface PdfPage {
  getViewport(o: { scale: number }): PdfViewport;
  getTextContent(): Promise<{ items: { str: string; transform: number[]; width: number; height: number }[] }>;
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: PdfViewport }): { promise: Promise<void> };
}
export interface PdfDoc { numPages: number; getPage(n: number): Promise<PdfPage> }

export interface StatementLine {
  page: number;
  /** section heading the line is under ("DEPOSITS AND ADDITIONS"...) */
  sec: string;
  /** [month, day] */
  md: [number, number];
  yr: number | null;
  /** cents (absolute) */
  amt: number | null;
  dir: 'credit' | 'debit' | null;
  top: number; bottom: number; h: number; fh: number; ly: number;
  x0: number; x1: number; dx0: number; dx1: number; ax0: number; ax1: number; ay?: number;
  desc: string;
}
export interface Statement {
  name: string;
  pdf: PdfDoc;
  rows: StatementLine[];
  /** account number digits found (last 4 when available) */
  digits: string[];
  /** statement period [fromYear, fromMonth, toYear, toMonth] */
  per: [number, number, number, number] | null;
  ocr: boolean;
  /** page -> skew angle (radians) for scanned pages */
  skew?: Record<number, number>;
}

// month/day, optionally /yyyy or /yy (Amex: "01/09/25"), optionally "*" (Amex marks the posting date)
const LINE_DATE = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\*?(?=\s|$)/;
const DATE_TOKEN = /^\d{1,2}\/\d{1,2}(\/(\d{4}|\d{2}))?\*?$/;
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const amtChars = (s: string) => s.replace(/[^\d.,$()\-]/g, '');
const isAmount = (s: string) => /^\$?-?\(?\d[\d,]*\.\d{2}\)?$/.test(amtChars(s));
const amountCents = (s: string) => Math.abs(Math.round(parseFloat(amtChars(s).replace(/[$,()]/g, '')) * 100));
const isHeading = (t: string) => {
  t = t.replace(/\(continued\)/i, '').trim();
  return (/^[A-Z][A-Z &,\/\-]{6,}$/.test(t) && !/^DATE\b/.test(t)) || /^(Account Activity|Account Summary|Daily Balances|Checks Cleared)\b/i.test(t)
    // Wells Fargo section titles (whole line only)
    || /^(credits|debits|electronic deposits\/bank credits|electronic debits\/bank debits|other credits|other debits|checks paid|daily ledger balance summary)$/i.test(t);
};

interface Line { y: number; it: TextItem[]; t: string }

export async function parseStatement(pdf: PdfDoc, name: string, ocrFn: OcrFn | null, progress?: (m: string) => void): Promise<Statement> {
  const st: Statement = { name, pdf, rows: [], digits: [], per: null, ocr: false };
  let sec = '', full = '';
  let cols: { d: number; c: number } | null = null; // x centre of the Debits / Credits columns
  for (let p = 1; p <= pdf.numPages; p++) {
    const pg = await pdf.getPage(p), vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
    let items: TextItem[] = tc.items.filter(i => i.str && i.str.trim()).map(i => {
      const q = vp.convertToViewportPoint(i.transform[4], i.transform[5]);
      return { s: i.str.trim(), x: q[0], y: q[1], w: i.width, h: Math.abs(i.height) || 9 };
    });
    let tol = 3;
    if (items.length < 5 && ocrFn) { // scanned page
      if (progress) progress('Reading scanned page ' + p + ' of ' + pdf.numPages + ' (OCR)...');
      items = await ocrFn(pg, p, st); st.ocr = true; tol = 6;
    }
    // group items into lines
    items.sort((a, b) => a.y - b.y || a.x - b.x);
    const L: Line[] = [];
    items.forEach(t => { const l = L[L.length - 1]; if (l && Math.abs(l.y - t.y) <= tol) l.it.push(t); else L.push({ y: t.y, it: [t], t: '' }); });
    L.forEach(l => { l.it.sort((a, b) => a.x - b.x); l.t = l.it.map(i => i.s).join(' '); full += l.t + '\n'; });
    L.forEach(l => {
      const d = l.it.find(i => /^Debits?$/i.test(i.s)), c = l.it.find(i => /^Credits?$/i.test(i.s));
      if (d && c) cols = { d: d.x + d.w / 2, c: c.x + c.w / 2 };
    });
    const pe = /Statement\s+Ending\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(L.map(l => l.t).join('\n'));
    let cur: StatementLine | null = null, lastMo = 0;
    const cc = cols as { d: number; c: number } | null;
    const lim = cc ? 0.55 * Math.abs(cc.c - cc.d) : 0; // Credits may be left or right of Debits
    const colTokens = (l: Line) => cc ? l.it.filter(i => isAmount(i.s) && Math.min(Math.abs(i.x + i.w / 2 - cc.c), Math.abs(i.x + i.w / 2 - cc.d)) < lim) : [];
    const setAmt = (r: StatementLine, ta: TextItem) => {
      r.amt = amountCents(ta.s); r.ax0 = ta.x; r.ax1 = ta.x + ta.w; r.ay = ta.y;
      const tx = ta.x + ta.w / 2;
      r.dir = Math.abs(tx - cc!.c) < Math.abs(tx - cc!.d) ? 'credit' : 'debit';
    };
    L.forEach(l => {
      const dm = LINE_DATE.exec(l.t);
      if (!dm) {
        if (isHeading(l.t)) { sec = l.t.replace(/\(continued\)/i, '').trim(); cur = null; return; }
        // continuation line of the current transaction (wrapped description, or amount on the next line)
        if (cur && !/^Total\b/i.test(l.t) && l.y - cur.ly < 2.6 * cur.fh) {
          if (cc && cur.amt == null) { const t = colTokens(l); if (t.length) setAmt(cur, t[0]); }
          cur.bottom = l.y + 0.28 * cur.fh; cur.ly = l.y;
        } else cur = null;
        return;
      }
      cur = null;
      if (/BALANCE|SUMMARY/i.test(sec)) return;
      let mo = +dm[1], yr = dm[3] ? +dm[3] : null;
      if (yr != null && yr < 100) yr += 2000;
      const dd = +dm[2];
      if (mo < 1 || mo > 12) mo = lastMo || (pe ? +pe[1] : 0);
      if (!mo || dd < 1 || dd > 31) return;
      if (yr && pe && Math.abs(yr - +pe[3]) > 1) yr = +pe[3];
      lastMo = mo;
      const am = l.it.filter(i => isAmount(i.s)), f = l.it[0], tk = colTokens(l), ta = cc ? tk[0] : am[0];
      if (!ta && !cc) return;
      const sep = DATE_TOKEN.test(f.s), xe = cc ? Math.min(cc.d, cc.c) - lim : am[0].x - 1;
      let ds = l.it.filter(i => i.x < xe && (i.x > f.x || (i === f && !sep)) && !DATE_TOKEN.test(i.s) && !isAmount(i.s));
      // Wells Fargo style: "03/17  1,920.00  Franconnect LLC Payment" - the description follows the amount
      if (!ds.length && !cc) ds = l.it.filter(i => i.x > am[0].x && !DATE_TOKEN.test(i.s) && !isAmount(i.s) && !/^[<>]$/.test(i.s));
      if (!ds.length) return;
      const desc = ds.map(i => i.s).join(' ');
      if (/(Beginning|Ending) Balance/i.test(desc)) return;
      const hs = l.it.map(i => i.h).sort((a, b) => a - b), h = hs[hs.length >> 1], last = l.it[l.it.length - 1];
      const r: StatementLine = {
        page: p, sec, md: [mo, dd], yr, amt: null, dir: null, top: l.y - 0.8 * h, bottom: l.y + 0.26 * h, h: 1.06 * h, fh: h, ly: l.y,
        x0: f.x, x1: last.x + last.w, dx0: ds[0].x, dx1: ds[ds.length - 1].x + ds[ds.length - 1].w, ax0: 0, ax1: 0, desc,
      };
      if (cc) { if (ta) setAmt(r, ta); }
      else { r.amt = amountCents(ta.s); r.ax0 = ta.x; r.ax1 = ta.x + ta.w; r.ay = ta.y; }
      st.rows.push(r); cur = r;
    });
  }
  st.rows = st.rows.filter(r => r.amt != null);
  // a year far from the most common one is an OCR misread
  const ys: Record<string, number> = {};
  st.rows.forEach(r => { if (r.yr) ys[r.yr] = (ys[r.yr] || 0) + 1; });
  const my = +Object.keys(ys).sort((a, b) => ys[b] - ys[a])[0];
  if (my) st.rows.forEach(r => { if (r.yr && Math.abs(r.yr - my) > 1) r.yr = my; });
  const pm = /([A-Z][a-z]{2})[a-z]*\s+(\d{1,2}),\s*(\d{4})\s*(?:through|to|-|–)\s*([A-Z][a-z]{2})[a-z]*\s+(\d{1,2}),\s*(\d{4})/.exec(full);
  if (pm) st.per = [+pm[3], MONTHS[pm[1].toLowerCase()], +pm[6], MONTHS[pm[4].toLowerCase()]];
  const an = /Account\s*Number:?\s*([\dXx*\-]{6,})/i.exec(full);
  st.digits = an ? [an[1].replace(/\D/g, '')] : full.match(/\d{8,}/g) || [];
  (full.match(/[Xx*]{4,}\s*\d{4}/g) || []).forEach(s => st.digits.push(s.replace(/\D/g, '')));
  // card issuers: "Account Ending 1-23456" / "Card Ending 1-23456" -> last 4 digits
  (full.match(/(?:Account|Card) Ending\s+[\d\-]*\d{4}/gi) || []).forEach(s => st.digits.push(s.replace(/\D/g, '').slice(-4)));
  const k4 = st.digits.filter(d => d.length === 4);
  if (k4.length) st.digits = [...new Set(k4)];
  return st;
}

/** Day number of a statement line, using its own year, the statement period, or the year closest to the GL date. */
export function lineDay(st: Statement, r: StatementLine, glDay: number): number {
  const utcDay = (y: number) => Math.floor(Date.UTC(y, r.md[0] - 1, r.md[1]) / 864e5);
  if (r.yr) return utcDay(r.yr);
  if (st.per) return utcDay(r.md[0] >= st.per[1] ? st.per[0] : st.per[2]);
  const gy = new Date(glDay * 864e5).getUTCFullYear();
  let best: number | null = null;
  [gy - 1, gy, gy + 1].forEach(y => { const d = utcDay(y); if (best === null || Math.abs(d - glDay) < Math.abs(best - glDay)) best = d; });
  return best!;
}

export const acctLast4 = (acct: string): string | null => { const m = String(acct).match(/(\d{4})(?!.*\d)/); return m && m[1]; };

export interface LineMatch { st: Statement; row: StatementLine; d: number; diff: number; verified: boolean; total: number; n: number }
export interface LineSearch {
  hit: LineMatch | null;
  /** no line inside the window: the nearest line with the amount is this many days away */
  far: number | null;
  /** the only line(s) inside the window are already the evidence of these other GL bank rows */
  takenBy: number[];
  /** window used, in days */
  win: number;
}

/** Days a statement line may differ from the GL date: checks can clear weeks later, other items within days. */
export const windowDays = (bank: GlRow) => /check|cheque/i.test(String(bank.type)) ? 60 : 10;

/**
 * Statement line of a GL bank/card row, never a line already used as evidence for ANOTHER GL bank row
 * (`taken`: statement line -> GL row), and only within windowDays of the GL date.
 */
export function searchLine(sts: Statement[], bank: GlRow, taken: Map<StatementLine, number>): LineSearch {
  const win = windowDays(bank), all = findLine(sts, bank, x => x.diff <= win && (taken.get(x.row) ?? bank.row) === bank.row);
  if (all) return { hit: all, far: null, takenBy: [], win };
  const any = findLine(sts, bank);
  if (!any) return { hit: null, far: null, takenBy: [], win };
  if (any.diff > win) return { hit: null, far: any.diff, takenBy: [], win };
  const inWin = findLine(sts, bank, x => x.diff <= win);
  return { hit: null, far: null, takenBy: inWin ? [taken.get(inWin.row)!].filter(x => x != null) : [], win };
}

/** Finds the statement line of a GL bank/card row: same account (last 4 digits), amount and direction, nearest date. */
export function findLine(sts: Statement[], bank: GlRow, keep: (x: { row: StatementLine; diff: number }) => boolean = () => true): LineMatch | null {
  const l4 = acctLast4(bank.acct), card = /card|credit|visa|amex|master/i.test(bank.acct), amt = Math.abs(bank.amt), isDeposit = bank.amt > 0;
  let pool = l4 ? sts.filter(s => s.digits.some(d => d.endsWith(l4))) : [];
  const verified = pool.length > 0;
  if (!verified) pool = sts;
  let c: { st: Statement; row: StatementLine; d: number; diff: number }[] = [];
  pool.forEach(s => s.rows.forEach(r => { if (r.amt === amt) c.push({ st: s, row: r, d: lineDay(s, r, bank.day), diff: 0 }); }));
  if (!c.length) return null;
  if (!card) {
    const ok = c.filter(x => x.row.dir ? (x.row.dir === 'credit') === isDeposit
      : isDeposit ? /deposit|addition|credit|receipt/i.test(x.row.sec) : /withdraw|debit|payment|check|purchase|charge/i.test(x.row.sec));
    if (ok.length) c = ok;
  }
  c.forEach(x => { x.diff = Math.abs(x.d - bank.day); });
  c = c.filter(keep);
  if (!c.length) return null;
  c.sort((a, b) => a.diff - b.diff);
  return { ...c[0], verified, total: c.length, n: c.filter(x => x.diff === c[0].diff).length };
}
