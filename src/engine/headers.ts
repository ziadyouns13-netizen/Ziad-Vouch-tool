// Finding the header row and reading rows of the GL and samples workbooks.
import type { WorkBook } from 'xlsx';
import type { Cell, SheetRow } from './types';
import { normHeader } from './util';

export type Aliases = Record<string, string[]>;

const NUM_ALIASES = ['num', 'number', 'no', 'no.', 'doc no', 'doc no.', 'doc number', 'document number', 'document no', 'document no.', 'transaction number', 'transaction no', 'txn number', 'txn no', 'trans no', 'ref', 'ref no', 'reference', 'invoice', 'invoice number', 'invoice no', 'bill no', 'bill number'];

/** General Ledger column names and their accepted aliases. */
export const GL_ALIASES: Aliases = {
  type: ['type', 'transaction type', 'txn type', 'trans type'],
  date: ['date', 'transaction date', 'txn date', 'trans date', 'posting date', 'post date'],
  num: NUM_ALIASES,
  name: ['name', 'customer', 'vendor', 'customer name', 'vendor name', 'payee', 'supplier'],
  account: ['account', 'acc', 'account name', 'gl account', 'account title'],
  split: ['split', 'split account', 'offset account', 'offsetting account'],
  amount: ['amount', 'transaction amount', 'debit/credit amount', 'net amount', 'amt'],
  memo: ['memo', 'description', 'details', 'narration', 'memo/description', 'memo / description', 'description/memo', 'line description'],
  balance: ['balance', 'running balance'],
};
/** Samples column names and their accepted aliases. */
export const SAMPLE_ALIASES: Aliases = {
  'sample #': ['sample #', 'sample no.', 'sample no', 'sample number', 'sample id', 'sample', 'sample#', '#'],
  num: NUM_ALIASES,
  name: GL_ALIASES.name,
  acc: ['acc', 'account', 'account name', 'gl account'],
  date: GL_ALIASES.date,
  amount: GL_ALIASES.amount,
  type: GL_ALIASES.type,
  split: GL_ALIASES.split,
};

const cleanHeader = (h: Cell) => normHeader(h).replace(/[:*]/g, '');

/** Column key for a header cell: an exact alias first, then an alias followed by more words ("Amount (USD)"). */
export function headerKey(h: Cell, A: Aliases): string | null {
  const x = cleanHeader(h);
  if (!x) return null;
  for (const k in A) if (A[k].includes(x)) return k;
  for (const k in A) if (A[k].some(a => a.length >= 4 && x.startsWith(a + ' '))) return k;
  return null;
}

export interface HeaderScan {
  /** sheet name */
  sn: string;
  /** 0-based index of the header row */
  i: number;
  /** column key -> 0-based column index */
  hm: Record<string, number>;
  /** headers that map to a key already taken */
  dups: string[];
  /** number of recognised keys */
  n: number;
  /** the sheet as an array of rows */
  a: Cell[][];
}

/** Headers that can mean "sample number" when the document number has its own column ("Ref" next to "Num"). */
const SAMPLE_REF = ['ref', 'ref no', 'ref no.', 'ref #', 'ref#', 'reference', 'no', 'no.', '#'];
/** Aliases that lose to a clearer column of the same kind ("Num" beats "Ref"; "Invoice" may be a type or amount column). */
const WEAK = ['ref', 'ref no', 'reference', 'no', 'no.', 'invoice'];

/** Looks at the first 15 rows of every sheet and returns the row with the most recognised headers. */
export function scanHeaders(wb: WorkBook, A: Aliases): HeaderScan | null {
  let best: HeaderScan | null = null;
  wb.SheetNames.forEach(sn => {
    const a = XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[sn], { header: 1, raw: true, defval: null });
    for (let i = 0; i < Math.min(a.length, 15); i++) {
      const hm: Record<string, number> = {}, rank: Record<string, number> = {}, losers: number[] = [];
      (a[i] || []).forEach((h, j) => {
        const k = headerKey(h, A);
        if (!k) return;
        // rank: 0 = exact name, 1 = weak exact name ("Ref", "No."), 2 = prefix match; a better rank replaces, a tie keeps the first column
        const x = cleanHeader(h), r = !A[k].includes(x) ? 2 : WEAK.includes(x) ? 1 : 0;
        if (!(k in hm)) { hm[k] = j; rank[k] = r; }
        else if (r < rank[k]) { losers.push(hm[k]); hm[k] = j; rank[k] = r; }
        else losers.push(j);
      });
      if ('sample #' in A && !('sample #' in hm)) { // samples: "Ref" beaten by "Num" is the sample number
        const li = losers.findIndex(j => SAMPLE_REF.includes(cleanHeader(a[i][j])));
        if (li >= 0) { hm['sample #'] = losers[li]; losers.splice(li, 1); }
      }
      const dups = losers.sort((x, y) => x - y).map(j => String(a[i][j]));
      const n = Object.keys(hm).length;
      if (!best || n > best.n) best = { sn, i, hm, dups, n, a };
    }
  });
  return best;
}

/** Reads the rows under the header. Throws if a needed column is missing. Fully empty rows are skipped. */
export function readRows(wb: WorkBook, need: string[], kind?: 'gl' | 'sm'): SheetRow[] {
  const A = kind === 'sm' || (!kind && !need.includes('account')) ? SAMPLE_ALIASES : GL_ALIASES;
  const b = scanHeaders(wb, A);
  const miss = need.filter(k => !b || !(k in b.hm));
  if (miss.length || !b) throw new Error('Missing column(s): ' + miss.join(', '));
  const hs = b;
  return hs.a.slice(hs.i + 1)
    .map((r, j) => { const o: SheetRow = { _row: hs.i + j + 2 }; for (const k in hs.hm) o[k] = r[hs.hm[k]]; return o; })
    .filter(o => Object.keys(o).some(k => k !== '_row' && o[k] != null && o[k] !== ''));
}
