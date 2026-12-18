// Small pure helpers: text normalisation, amounts (integer cents) and dates (day numbers).
import type { Cell } from './types';

/** Header key: trimmed, lower case, single spaces. */
export const normHeader = (h: Cell): string => String(h == null ? '' : h).trim().toLowerCase().replace(/\s+/g, ' ');
/** Trimmed lower case (account names, roles). */
export const lower = (s: Cell): string => String(s == null ? '' : s).trim().toLowerCase();

/** Parses an amount cell: numbers, "1,234.56", "(12.00)", "12.00-", "12.00 CR". Returns null if unreadable. */
export function parseAmount(v: Cell): number | null {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (v == null) return null;
  let s = String(v).trim();
  if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s) || /\bCR\b/i.test(s);
  s = s.replace(/[^0-9.]/g, '');
  if (!s || s === '.') return null;
  const x = parseFloat(s);
  return isNaN(x) ? null : neg ? -x : x;
}
/** Amount in integer cents, or null. */
export const toCents = (v: Cell): number | null => { const x = parseAmount(v); return x == null ? null : Math.round(x * 100); };
/** Amount in integer cents, 0 when unreadable. */
export const centsOr0 = (v: Cell): number => toCents(v) || 0;

/** Day number of a date cell (Date, Excel serial or text). Rounded to the nearest day to absorb time-zone offsets. */
export function dayNumber(x: Cell): number | null {
  if (x == null || x === '') return null;
  let t: number;
  if (x instanceof Date) t = x.getTime();
  else if (typeof x === 'number') t = (x - 25569) * 864e5;
  else { t = new Date(x as string).getTime(); if (isNaN(t)) return null; }
  return Math.floor((t + 432e5) / 864e5);
}
/** Day number to YYYY-MM-DD. */
export const fmtDay = (n: number): string => new Date(n * 864e5).toISOString().slice(0, 10);

/** Document number: upper case, letters and digits only, leading zeros removed. */
export const normNum = (s: Cell): string => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+(?=.)/, '');
/** Customer / vendor name: lower case, "&" = "and", punctuation removed. */
export const normName = (s: Cell): string => String(s == null ? '' : s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
/** Account name without a leading account number ("1121 Primary Checking" -> "Primary Checking"). */
export const stripAcctNo = (s: Cell): string => String(s == null ? '' : s).replace(/^\s*\d[\d.\-]*\s*[-:.]?\s*/, '');
/** Last 4 digits at the end of a name ("Checking -1549" -> "1549"). */
export const last4 = (s: Cell): string => { const m = String(s).match(/(\d{4})\D*$/); return m ? m[1] : ''; };
/** Transaction type: lower case, single spaces. */
export const normType = (t: Cell): string => lower(t).replace(/\s+/g, ' ');
export const CARD_RX = /credit card|\bvisa\b|\bamex\b|american express|mastercard|master card/i;

/**
 * Finds up to 2 subsets of `pool` (at most `maxN` items) whose amounts add up to `target` (within `tol`).
 * Depth-first, in pool order; items larger than what is left are skipped.
 */
/** Hard cap on the combination search, so a large pool can never freeze the page. */
export const SUBSET_BUDGET = 200000;
/** Result of subsets(): `capped` means the search stopped at the budget, so other combinations may exist. */
export type Subsets<T> = T[][] & { capped?: boolean };
export function subsets<T extends { amt: number }>(pool: T[], target: number, maxN: number, tol = 0, budget = SUBSET_BUDGET): Subsets<T> {
  const sols: Subsets<T> = [];
  let steps = 0;
  const go = (i: number, left: number, pick: T[]): void => {
    if (sols.length >= 2) return;
    if (++steps > budget) { sols.capped = true; return; }
    if (pick.length && Math.abs(left) <= tol) { sols.push(pick.slice()); return; }
    if (pick.length >= maxN) return;
    for (let j = i; j < pool.length; j++) {
      if (pool[j].amt > left + tol) continue;
      pick.push(pool[j]); go(j + 1, left - pool[j].amt, pick); pick.pop();
    }
  };
  go(0, target, []);
  return sols;
}

/** Map helper: get the list under a key, creating it when missing. */
export function bucket<K, V>(m: Map<K, V[]>, k: K): V[] { let l = m.get(k); if (!l) { l = []; m.set(k, l); } return l; }
