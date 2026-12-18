// Credit card settlement: which payment from the bank paid off a card charge.
//
// A card is paid as a balance, not charge by charge: each payment (or credit) reduces the oldest amount owed first,
// starting with the opening balance. So a charge is settled by the payment(s) whose running total covers it.
// This is the same rule the card issuer applies, but the GL does not record it, so it is stated as the basis.
import type { CardSettlement, GlRow } from './types';

interface Seg { row: GlRow | null; from: number; to: number }

export type CardSettler = (charge: GlRow) => CardSettlement | null;

/**
 * @param R all GL rows (debit-positive after sign normalisation; a card charge is negative in the card account)
 * @param isCard card account test
 * @param isBank bank account test
 */
export function cardSettler(R: GlRow[], isCard: (a: string) => boolean, isBank: (a: string) => boolean): CardSettler {
  const cache = new Map<string, { owed: Seg[]; paid: Seg[]; opening: number; openingSource: 'balance' | 'inferred'; lastDay: number }>();
  const byDay = (a: GlRow, b: GlRow) => a.day - b.day || a.row - b.row;

  const ledger = (acct: string) => {
    const hit = cache.get(acct);
    if (hit) return hit;
    const rows = R.filter(r => r.a_ === acct).sort(byDay);
    // opening balance owed: from the GL Balance column (balance after the first row minus that row), else inferred
    let opening = 0, openingSource: 'balance' | 'inferred' = 'inferred';
    const first = rows.find(r => r.bal != null);
    if (first) {
      const natAmt = first.flip ? -first.amt : first.amt;              // amount as exported
      const openNat = first.bal! - natAmt;                             // balance before the first row, as exported
      opening = -(first.flip ? -openNat : openNat);                    // engine sign: owed is a credit (negative), so negate
      openingSource = 'balance';
    } else {
      let cum = 0, worst = 0;                                          // credits running ahead of charges imply an opening balance
      rows.forEach(r => { cum += r.amt; worst = Math.max(worst, cum); });
      opening = worst;
    }
    const owed: Seg[] = [], paid: Seg[] = [];
    let o = 0, p = 0;
    if (opening > 0) { owed.push({ row: null, from: 0, to: opening }); o = opening; }
    else if (opening < 0) { paid.push({ row: null, from: 0, to: -opening }); p = -opening; } // opening credit balance
    rows.forEach(r => {
      if (r.amt < 0) { owed.push({ row: r, from: o, to: o - r.amt }); o -= r.amt; }
      else if (r.amt > 0) { paid.push({ row: r, from: p, to: p + r.amt }); p += r.amt; }
    });
    const v = { owed, paid, opening, openingSource, lastDay: rows.length ? rows[rows.length - 1].day : 0 };
    cache.set(acct, v);
    return v;
  };

  /** Bank row of a card payment: same transaction (type, day, amount) on a bank account. */
  const bankOf = (p: GlRow): GlRow | null => {
    const c = R.filter(x => isBank(x.acct) && x.day === p.day && x.t_ === p.t_ && x.amt === -p.amt);
    return c.find(x => x.s_ === p.a_ || x.a_ === p.s_) || c[0] || null;
  };

  return (charge: GlRow) => {
    if (!isCard(charge.acct) || charge.amt >= 0) return null;
    const L = ledger(charge.a_), seg = L.owed.find(s => s.row === charge);
    if (!seg) return null;
    const pays: CardSettlement['pays'] = [];
    let covered = 0;
    L.paid.forEach(s => {
      const amt = Math.min(seg.to, s.to) - Math.max(seg.from, s.from);
      if (amt <= 0 || !s.row) return; // the opening credit balance is not a payment
      pays.push({ card: s.row, bank: bankOf(s.row), amt });
      covered += amt;
    });
    // part covered by an opening credit balance counts as paid, not unpaid
    const openCredit = L.paid[0] && !L.paid[0].row ? Math.max(0, Math.min(seg.to, L.paid[0].to) - seg.from) : 0;
    return { card: charge.a_, pays, unpaid: seg.to - seg.from - covered - openCredit, opening: L.opening, openingSource: L.openingSource, lastDay: L.lastDay };
  };
}
