// Finding the Undeposited Funds deposit that contains a payment.
import type { DepositMatch, GlRow, LegFlag } from './types';
import { subsets } from './util';

/** Extra score (worse) for an exact-amount deposit booked under another name or no name. */
const NAME_DIFF_PENALTY = 5;

/**
 * Matches UF payments to UF deposits. A deposit, once matched, keeps its composition: the payments found in it
 * are assigned to it, so the same deposit is never credited to payments it does not contain, and a payment is
 * never placed in two deposits. Results therefore depend on the order in which payments are traced
 * (sample order), exactly like a person ticking a deposit slip.
 */
export class DepositMatcher {
  private depOfPay = new Map<number, number>();
  private matchOfDep = new Map<number, { members: GlRow[]; multi: boolean }>();
  /**
   * @param deposits UF deposit rows (negative cents), sorted by date
   * @param payments all UF payment rows (positive cents)
   */
  constructor(private deposits: GlRow[], private payments: GlRow[]) {}

  /**
   * The deposit containing payment `up`. A deposit equal to the payment (same customer first, then any name, flagged),
   * or equal to the payment plus up to 5 other unassigned UF payments (from the 25 closest in date). No day limit.
   * The candidate with the smallest date spread + gap wins; another within 3 points makes the match "multiple".
   */
  find(up: GlRow): DepositMatch | null {
    const known = this.depOfPay.get(up.row);
    if (known != null) { // this payment was already placed in a deposit while tracing another sample
      const dep = this.deposits.find(d => d.row === known)!, m = this.matchOfDep.get(known)!;
      return { dep, comp: m.members.filter(x => x !== up), multi: m.multi, approx: false, alt: 0, nameDiff: null, memo: false };
    }
    // tier 0: equal deposit carrying the payment's memo; tier 1: equal deposit of the same customer; tier 2: everything else
    const cands: { dep: GlRow; comp: GlRow[]; sc: number; tier: number; multi: boolean; nameDiff: 'blank' | 'other' | null; memo: boolean }[] = [];
    const memoKey = memoOf(up);
    this.deposits.forEach(d => {
      if (this.matchOfDep.has(d.row)) return; // already matched to other payments
      const total = -d.amt;
      if (total < up.amt) return;
      if (total === up.amt) {
        const memo = !!memoKey && memoOf(d) === memoKey;
        const nameDiff = d.m_ === up.m_ ? null : d.m_ ? 'other' : 'blank';
        cands.push({ dep: d, comp: [], sc: Math.abs(d.day - up.day) + (nameDiff && !memo ? NAME_DIFF_PENALTY : 0), tier: memo ? 0 : nameDiff ? 2 : 1, multi: false, nameDiff, memo });
        return;
      }
      const lim = Math.max(d.day, up.day) + 3;
      const pool = this.payments.filter(r => r !== up && r.day <= lim && !this.depOfPay.has(r.row))
        .sort((a, b) => Math.abs(a.day - d.day) - Math.abs(b.day - d.day) || a.row - b.row).slice(0, 25);
      const sols = subsets(pool, total - up.amt, 5);
      sols.forEach(s => {
        const days = s.map(x => x.day).concat(up.day), spread = Math.max(...days) - Math.min(...days);
        cands.push({ dep: d, comp: s, sc: spread + Math.abs(d.day - up.day) + (d.day < up.day ? 5 : 0), tier: 2, multi: sols.length > 1 || !!sols.capped, nameDiff: null, memo: false });
      });
    });
    if (!cands.length) return null;
    cands.sort((a, b) => a.tier - b.tier || a.sc - b.sc);
    const best = cands[0], alt = cands.filter(x => x !== best && x.tier === best.tier && x.sc <= best.sc + 3);
    const multi = best.multi || alt.length > 0;
    // remember the composition of the chosen deposit
    const members = [up, ...best.comp];
    members.forEach(p => this.depOfPay.set(p.row, best.dep.row));
    this.matchOfDep.set(best.dep.row, { members, multi });
    return { dep: best.dep, comp: best.comp, multi, approx: false, alt: alt.length, nameDiff: best.memo ? null : best.nameDiff, memo: best.memo };
  }
}

/** Normalised memo used to link a payment to its deposit line; too-short or generic memos are ignored. */
function memoOf(r: GlRow): string {
  const m = String(r.memo == null ? '' : r.memo).toLowerCase().replace(/\s+/g, ' ').trim();
  return m.length >= 8 && /\d/.test(m) ? m : '';
}

/** Flag about the gap between the payment date and the deposit date (gap = deposit day - payment day). */
export function lagFlag(gap: number, comp: GlRow[]): LegFlag | null {
  if (gap < 0) return ['R', 'The deposit is dated ' + -gap + ' day(s) BEFORE the payment it contains: check the dates', 10];
  if (gap > 21 && comp.length) return ['R', 'The deposit was found only by an amount combination, ' + gap + ' days after the payment was received: confirm that these payments belong to this deposit', 20];
  if (gap > 0) return ['I', 'The payment was deposited ' + gap + ' day(s) after it was received', 0];
  return null;
}

/** Flag when the deposit equal to the payment is booked under another customer's name, or no name. */
export function nameFlag(m: DepositMatch, up: GlRow): LegFlag | null {
  if (m.memo) return ['I', 'The deposit line (GL row ' + m.dep.row + ') carries the same memo as the payment: "' + String(up.memo).trim().slice(0, 80) + '"', 0];
  if (m.nameDiff === 'other') return ['R', 'The deposit equal to this payment (GL row ' + m.dep.row + ') is booked under "' + m.dep.name + '", not "' + up.name + '": confirm it is the same payment', 15];
  if (m.nameDiff === 'blank') return ['I', 'The deposit equal to this payment (GL row ' + m.dep.row + ') has no customer name', 5];
  return null;
}
