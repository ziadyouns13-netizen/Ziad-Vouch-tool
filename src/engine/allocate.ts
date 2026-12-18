// Allocation of payments to open documents for one customer or vendor.
// Integer cents only; a payment amount can never be allocated twice.
import type { Allocation, AllocationResult, Doc, Pay } from './types';
import { subsets } from './util';

export const BASIS = {
  exact: 'exact',
  oneForMany: 'one payment settles several documents',
  manyForOne: 'several payments add up to the document',
  fifo: 'partial payment, allocated oldest-first (inferred)',
  prepay: 'prepayment: paid before the document date',
} as const;

/** A prepayment is matched only to a document dated at most this many days after it. */
export const PREPAY_DAYS = 90;

/**
 * Pass 1 (per payment, oldest first): one payment equals one open document, or the sum of several open documents.
 * Pass 2 (per document): several untouched payments add up exactly to the document.
 * Pass 3: payments still left are spread over open documents oldest-first (inferred); a payment larger than
 *         everything open is left unallocated (it may belong to a prior-period document).
 * Documents and payments must be sorted by date, then GL row.
 */
export function allocate(docs: Doc[], pays: Pay[]): AllocationResult {
  docs.forEach(d => { d.rem = d.tot; d.al = []; });
  pays.forEach(y => { y.rem = y.amt; });
  const allocs: Allocation[] = [];
  const give = (y: Pay, d: Doc, a: number, basis: string, cands: number, set?: string[] | null, amb?: boolean) => {
    a = Math.min(a, y.rem, d.rem);
    if (a <= 0) return;
    y.rem -= a; d.rem -= a;
    const al: Allocation = { pay: y.p, doc: d, amt: a, basis, cands, set, amb, approx: false };
    d.al.push(al); allocs.push(al);
  };
  const openFor = (y: Pay) => docs.filter(d => d.rem > 0 && d.day <= y.p.day);

  // pass 1
  pays.forEach(y => {
    if (y.rem <= 0) return;
    const open = openFor(y), same = open.filter(d => d.rem === y.rem);
    if (same.length) { give(y, same[0], Math.min(same[0].rem, y.rem), BASIS.exact, same.length); return; }
    let set: Doc[] | null = null, amb = false, s = 0;
    for (let i = 0; i < Math.min(open.length, 6); i++) { // consecutive oldest documents first
      s += open[i].rem;
      if (s === y.rem && i > 0) { set = open.slice(0, i + 1); break; }
    }
    if (!set && open.length > 1) {
      const sl = subsets(open.slice(0, 12).map(d => ({ d, amt: d.rem })), y.rem, 5);
      if (sl.length) { set = sl[0].map(x => x.d); amb = sl.length > 1 || !!sl.capped; }
    }
    if (set) { const names = set.map(d => d.num); set.forEach(d => give(y, d, d.rem, BASIS.oneForMany, 1, names, amb)); }
  });

  // pass 2
  docs.forEach(d => {
    if (d.rem <= 0) return;
    const pool = pays.filter(y => y.rem === y.amt && y.p.day >= d.day).map(y => ({ y, amt: y.rem }));
    if (pool.length < 2) return;
    const sl = subsets(pool.slice(0, 14), d.rem, 4);
    if (sl.length && sl[0].length > 1) sl[0].forEach(x => give(x.y, d, x.y.rem, BASIS.manyForOne, 1, null, sl.length > 1 || !!sl.capped));
  });

  // pass 3
  const unal: Pay[] = [];
  pays.forEach(y => {
    if (y.rem <= 0) return;
    const open = openFor(y), tot = open.reduce((t, d) => t + d.rem, 0);
    if (!open.length || y.rem > tot) { unal.push(y); return; }
    let left = y.rem;
    for (const d of open) { if (left <= 0) break; const a = Math.min(left, d.rem); give(y, d, a, BASIS.fifo, open.length); left -= a; }
  });

  // pass 4: prepayments. A payment still untouched may settle a LATER document, but only one whose open balance
  // equals the payment exactly and that is dated within PREPAY_DAYS; the nearest such document is used.
  const prepaid = new Set<Pay>();
  unal.forEach(y => {
    if (y.rem !== y.amt) return;
    const later = docs.filter(d => d.rem === y.rem && d.day > y.p.day && d.day - y.p.day <= PREPAY_DAYS);
    if (!later.length) return;
    give(y, later[0], y.rem, BASIS.prepay, later.length);
    prepaid.add(y);
  });
  return { docs, allocs, unal: unal.filter(y => !prepaid.has(y)), pays };
}
