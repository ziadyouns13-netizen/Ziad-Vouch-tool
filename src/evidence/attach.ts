// Attaches statement evidence (status text + screenshot) to every traced sample, one per bank/card row.
import type { Evidence, GlRow, TraceResult } from '../engine/types';
import { fmtDay } from '../engine/util';
import { acctLast4, searchLine, type Statement, type StatementLine } from './statement';
import { screenshot, type MakeCanvas } from './image';

const money = (c: number) => (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * The bank/card rows of a result, one per payment, in payment order (direct entries: the single bank row),
 * followed by the bank payments that paid off card charges. `label` is set only when there is a card settlement.
 */
export function bankRowsOf(r: TraceResult): { row: GlRow; label?: string }[] {
  const rows = new Map<number, { row: GlRow; label?: string }>();
  const card = !!(r.settle && r.settle.length);
  (r.legs || []).forEach(L => { if (L.bank) rows.set(L.bank.row, { row: L.bank, label: card ? (L.card ? 'Card charge' : 'Payment') : undefined }); });
  if (!rows.size && r.bank) rows.set(r.bank.row, { row: r.bank, label: card ? 'Card charge' : undefined });
  (r.settle || []).forEach(S => S.pays.forEach(p => { if (p.bank && !rows.has(p.bank.row)) rows.set(p.bank.row, { row: p.bank, label: 'Card payment from the bank' }); }));
  return [...rows.values()];
}

export async function attachEvidence(res: TraceResult[], sts: Statement[], mk: MakeCanvas): Promise<void> {
  // a statement line is the evidence of ONE GL bank row; samples sharing that GL row (a batch deposit) share it
  const taken = new Map<StatementLine, number>(), cache = new Map<number, Evidence>();
  const evidenceOf = async (bank: GlRow): Promise<Evidence> => {
    const known = cache.get(bank.row);
    if (known) return known;
    const gl = fmtDay(bank.day) + '  ' + money(bank.amt);
    const s = searchLine(sts, bank, taken), f = s.hit;
    let ev: Evidence;
    if (!f) {
      const l4 = acctLast4(bank.acct), has = l4 && sts.some(x => x.digits.some(d => d.endsWith(l4)));
      const provided = [...new Set(sts.flatMap(x => x.digits.filter(d => d.length <= 4 || d.length > 8).map(d => '...' + d.slice(-4))))].slice(0, 4).join(', ');
      ev = {
        glRow: bank.row, gl,
        status: l4 && !has
          ? 'No statement was uploaded for this bank account (' + bank.acct + '). The statements provided are for account ' + (provided || '(not readable)') + '. Upload the statement of ' + bank.acct + ' for ' + fmtDay(bank.day).slice(0, 7) + '.'
          : s.far != null
            ? 'Not found within ' + s.win + ' days of the GL date: the nearest statement line with this amount is ' + s.far + ' days away, which is not accepted as evidence'
            : s.takenBy.length
              ? 'The only statement line with this amount and date is already the evidence of another GL row (' + s.takenBy.join(', ') + '): check for a duplicate posting'
              : 'Not found in the statements uploaded for this account: check that the statement covers ' + fmtDay(bank.day).slice(0, 7),
      };
    } else {
      taken.set(f.row, bank.row);
      const shot = await screenshot(f.st, f.row, mk);
      const gap = f.d - bank.day;
      const t = f.diff === 0
        ? f.verified ? 'Cleared: amount and date agree' : 'Amount and date agree; account not verified (check the statement account number)'
        : 'Amount agrees; the statement date is ' + f.diff + ' day(s) ' + (gap > 0 ? 'after' : 'before') + ' the GL date' + (f.verified ? '' : '; account not verified');
      ev = {
        glRow: bank.row, gl,
        status: t + (f.n > 1 ? '; ' + (f.n - 1) + ' other line(s) with the same amount and date' : '') + (f.total > 1 && f.n < 2 ? '; ' + f.total + ' statement lines have this amount, the closest date was used' : ''),
        st: f.st.name, page: f.row.page, date: fmtDay(f.d), amt: f.row.amt! / 100, desc: f.row.desc, url: shot.url, w: shot.w, h: shot.h,
      };
    }
    cache.set(bank.row, ev);
    return ev;
  };

  for (const r of res) {
    const banks = bankRowsOf(r);
    if (!banks.length) continue;
    const evs: Evidence[] = [];
    for (const b of banks) { const e = await evidenceOf(b.row); evs.push(b.label ? { ...e, label: b.label } : e); }
    r.evs = evs;
    const found = evs.filter(e => e.url).length;
    r.ev = evs.length === 1 ? evs[0]
      : evs[0].label
        ? { ...evs[0], status: found + ' of ' + evs.length + ' lines found on the statements. ' + evs.map(e => e.label + ' (GL row ' + e.glRow + '): ' + e.status.replace(/\.?$/, '.')).join(' ') }
        : { ...evs[0], status: found + ' of ' + evs.length + ' payments found on the statements. Payment 1 (GL row ' + evs[0].glRow + '): ' + evs[0].status };
  }
}
