// Tracing every sample through the GL (8 routes). Each sample uses the first route that fits:
// Revenue: 1) Invoice > AR > UF > Bank  2) Invoice > AR > Bank  3) Direct > UF > Bank  4) Direct > Bank
// Expense: 5) Bill > AP > Bill payment > Bank  6) Direct > Bank  7) Direct > Credit card  8) Bill > AP > other payment > Bank
import type { AllocationResult, Cell, Doc, GlRow, Leg, LegFlag, PathKind, Role, SheetRow, TraceConfig, TraceOutput, TraceResult } from './types';
import { allocate, BASIS } from './allocate';
import { glPolarity, prepRows } from './accounts';
import { DepositMatcher, lagFlag, nameFlag } from './deposits';
import { cardSettler } from './cards';
import { criterion as cr, finish, flag as fl } from './status';
import { dayNumber, fmtDay, lower, normHeader, normName, normNum, normType, toCents } from './util';

const byDayRow = (a: { day: number; row: number }, b: { day: number; row: number }) => a.day - b.day || a.row - b.row;
const money = (cents: number) => (Math.abs(cents) / 100).toFixed(2);
const sameAbs = (a: number, b: number) => Math.abs(a) === Math.abs(b);

export function trace(glRows: SheetRow[], smpRows: SheetRow[], cfg: TraceConfig): TraceOutput {
  const has = (k: Role) => (a: string) => cfg.roles[k].has(lower(a));
  const isAR = has('ar'), isUF = has('uf'), isAP = has('ap'), isBank = has('bank'), isCard = has('card');

  const { R, resolve } = prepRows(glRows);
  const P = glPolarity(R, cfg.roles);
  R.forEach(r => { if (P.pol.get(r.a_) === -1) { r.amt = -r.amt; r.flip = 1; } }); // debit-positive from here on

  // Type names are case-insensitive; QuickBooks Online names ("Bill Payment (Check)", "Credit Card Expense") are accepted too.
  const typeIs = (x: string) => (t: string) => normType(t) === normType(x);
  const isPay = typeIs(cfg.pt), isInv = typeIs(cfg.it), isBill = typeIs(cfg.bt), isDep = typeIs('Deposit');
  const isBillPmt = (t: string) => normType(t) === normType(cfg.bpt) || /^bill\s*(pmt|payment)\b/i.test(String(t));
  const isCardExpense = (t: string) => /^credit card (charge|expense)$/i.test(String(t).trim());
  const sameAcct = (r: GlRow, name: Cell) => {
    if (name == null || String(name).trim() === '') return false;
    const a = resolve(name);
    return a ? r.a_ === a : normHeader(r.acct) === normHeader(name);
  };

  const AR = R.filter(r => isAR(r.acct)), AP = R.filter(r => isAP(r.acct)), UF = R.filter(r => isUF(r.acct));
  const ufPayments = UF.filter(r => isPay(r.type) && r.amt > 0);
  const ufDeposits = UF.filter(r => isDep(r.type) && r.amt < 0).sort(byDayRow);
  const deposits = new DepositMatcher(ufDeposits, ufPayments);
  const bankRowsOf = (dep: GlRow, total: number) => R.filter(r => isDep(r.type) && (dep.s_ ? r.a_ === dep.s_ : isBank(r.acct)) && r.day === dep.day && r.amt === total);
  /**
   * Bank row(s) of an Undeposited Funds deposit line: a bank deposit of the same amount on the same day; otherwise
   * (QuickBooks Payments batches) a bank deposit equal to ALL deposit lines of Undeposited Funds that day into that bank.
   */
  const bankOfDeposit = (dep: GlRow): { rows: GlRow[]; batch: GlRow[] } => {
    const rows = bankRowsOf(dep, -dep.amt);
    if (rows.length) return { rows, batch: [] };
    const batch = ufDeposits.filter(d => d.day === dep.day && d.s_ === dep.s_ && d.a_ === dep.a_);
    if (batch.length < 2) return { rows: [], batch: [] };
    return { rows: bankRowsOf(dep, -batch.reduce((t, d) => t + d.amt, 0)), batch };
  };
  const batchFlag = (bank: GlRow, batch: GlRow[]): LegFlag => ['I', 'The bank deposit of ' + money(bank.amt) + ' (GL row ' + bank.row + ') equals the total of the ' + batch.length + ' Undeposited Funds deposit lines of ' + fmtDay(bank.day) + ' (a batch deposit, as QuickBooks Payments records it); this payment is one of them', 0];

  const newResult = (id: string, lines: SheetRow[], path: PathKind): TraceResult => {
    const l = lines[0];
    return {
      id, num: String(l.num == null ? '' : l.num).trim(), nm: String(l.name == null ? '' : l.name).trim(), n_: normNum(l.num), m_: normName(l.name),
      lines, flags: [], lv: new Set(), ok: false, path, crit: [], rows: new Set(), pen: 0, allocated: 0, remaining: null, legs: [], inv: [],
      status: 'Unmatched', unm: 0, score: 0, conf: 'None', explain: '', rowsTxt: '',
    };
  };

  // ---- allocation per customer (AR) and vendor (AP), cached ----
  const groupDocs = (rows: GlRow[], sign: number): Doc[] => {
    const g: Record<string, Doc> = {};
    rows.forEach(r => {
      const k = r.n_ + '@' + r.day;
      (g[k] = g[k] || { n_: r.n_, num: r.num, row: r.row, day: r.day, tot: 0, rows: [], rem: 0, al: [] });
      g[k].tot += r.amt * sign; g[k].rows.push(r.row);
    });
    return Object.values(g);
  };
  const arCache: Record<string, AllocationResult> = {}, apCache: Record<string, AllocationResult> = {};
  const arAlloc = (m_: string) => arCache[m_] || (arCache[m_] = (() => {
    const docs = groupDocs(AR.filter(r => r.m_ === m_ && isInv(r.type)), 1).filter(d => d.tot > 0).sort(byDayRow);
    const pays = AR.filter(r => r.m_ === m_ && isPay(r.type) && r.amt < 0).sort(byDayRow).map(p => ({ p, amt: -p.amt, rem: 0 }));
    return allocate(docs, pays);
  })());
  /** +1 when bills are positive in AP, -1 when negative */
  const billSign = AP.filter(r => isBill(r.type)).reduce((t, r) => t + r.amt, 0) > 0 ? 1 : -1;
  /** alt = false: Bill documents; alt = true: any AP document that is not a bill payment (route 8) */
  const apAlloc = (m_: string, alt: boolean) => {
    const key = m_ + (alt ? '#' : '');
    return apCache[key] || (apCache[key] = (() => {
      const docs = groupDocs(AP.filter(r => r.m_ === m_ && (alt ? !isBillPmt(r.type) : isBill(r.type)) && r.amt * billSign > 0), billSign).sort(byDayRow);
      const pays = AP.filter(r => r.m_ === m_ && r.amt * billSign < 0).sort(byDayRow).map(p => ({ p, amt: -p.amt * billSign, rem: 0 }));
      return allocate(docs, pays);
    })());
  };

  // ---- payment legs: from the AR/AP payment to the bank, cached per payment row ----
  const usedUF = new Set<number>(), legCache: Record<number, Leg> = {};
  const legAR = (p: GlRow): Leg => {
    if (legCache[p.row]) return legCache[p.row];
    const L: Leg = { p, fl: [], ok: false, rows: [p.row], route: 1 };
    legCache[p.row] = L;
    const ups = ufPayments.filter(r => r.m_ === p.m_ && r.day === p.day && sameAbs(r.amt, p.amt) && !usedUF.has(r.row));
    if (!ups.length) { // route 2: paid straight into a bank account
      const bks = R.filter(x => isPay(x.type) && x.m_ === p.m_ && x.day === p.day && sameAbs(x.amt, p.amt) && isBank(x.acct));
      if (bks.length) {
        L.bank = bks[0]; L.ok = true; L.route = 2; L.rows.push(bks[0].row);
        if (bks.length > 1) L.fl.push(['M', 'Several identical bank rows for this customer payment on ' + fmtDay(p.day), 20]);
        return L;
      }
      L.missing = 'Payment in Undeposited Funds or in a bank account';
      L.fl.push(['E', 'Payment of ' + money(p.amt) + ' on ' + fmtDay(p.day) + ' (GL row ' + p.row + ') not found in Undeposited Funds or directly in a bank account', 0]);
      return L;
    }
    const up = ups[0];
    usedUF.add(up.row); L.up = up; L.rows.push(up.row);
    if (ups.length > 1) L.fl.push(['M', ups.length + ' identical Undeposited Funds payments for this customer, day and amount', 15]);
    const f = deposits.find(up);
    if (!f) { L.missing = 'Deposit from Undeposited Funds'; L.fl.push(['E', 'No Undeposited Funds deposit equals this payment or a combination of payments that includes it (all deposit dates were searched)', 0]); return L; }
    L.dep = f.dep; L.comp = f.comp; L.rows.push(f.dep.row);
    const lag = lagFlag(f.dep.day - up.day, f.comp);
    if (lag) L.fl.push(lag);
    const nameF = nameFlag(f, up);
    if (nameF) L.fl.push(nameF);
    if (f.multi) L.fl.push(['M', 'More than one combination of payments fits the deposit total', 25]);
    const { rows: bks, batch } = bankOfDeposit(f.dep);
    if (!bks.length) { L.missing = 'Bank row of the deposit'; L.fl.push(['E', 'Deposit found in Undeposited Funds but its bank row was not found', 0]); return L; }
    if (bks.length > 1) L.fl.push(['M', bks.length + ' identical bank deposit rows on ' + fmtDay(f.dep.day), 20]);
    if (batch.length) L.fl.push(batchFlag(bks[0], batch));
    L.bank = bks[0]; L.ok = true; L.rows.push(bks[0].row);
    return L;
  };
  const legAP = (p: GlRow): Leg => {
    if (legCache[p.row]) return legCache[p.row];
    const L: Leg = { p, fl: [], ok: false, rows: [p.row], route: isBillPmt(p.type) ? 5 : 8 };
    legCache[p.row] = L;
    const cashSide = (x: GlRow) => x.type === p.type && (isBank(x.acct) || isCard(x.acct)) && x.day === p.day && x.amt === -p.amt;
    // same day and amount; then narrowed to the same reference, then to the same vendor, when that leaves any row
    let bk = R.filter(cashSide);
    const narrow = (keep: (x: GlRow) => boolean) => { const k = bk.filter(keep); if (k.length) bk = k; };
    if (p.n_) narrow(x => x.n_ === p.n_);
    if (bk.length > 1 && p.m_) narrow(x => x.m_ === p.m_);
    if (!bk.length) {
      const nonCash = /credit|journal|memo/i.test(p.type);
      L.missing = 'Bank or card entry of the payment';
      L.fl.push([nonCash ? 'R' : 'E', nonCash ? 'Payment row is a ' + p.type + ' (non-cash): no bank transaction exists' : 'No bank/card entry found for the payment of ' + money(p.amt) + ' on ' + fmtDay(p.day) + ' (GL row ' + p.row + ')', 0]);
      return L;
    }
    if (bk.length > 1) L.fl.push(['M', bk.length + ' possible bank entries for this payment', 20]);
    L.bank = bk[0]; L.ok = true; L.card = isCard(bk[0].acct); L.rows.push(bk[0].row);
    return L;
  };

  // ---- flags and legs of an invoice or bill ----
  const docFlags = (res: TraceResult, d: Doc, party: AllocationResult, legFn: (p: GlRow) => Leg, kind: 'ar' | 'ap'): boolean => {
    const who = kind === 'ar' ? 'customer' : 'vendor';
    res.doc = d; res.total = d.tot; d.rows.forEach(r => res.rows.add(r)); cr(res, 'Document no. and name (normalised)');
    const al = d.al;
    res.allocs = al; res.allocated = al.reduce((t, a) => t + a.amt, 0); res.remaining = d.tot - res.allocated;
    if (!al.length) {
      res.missing = kind === 'ar' ? 'AR payment' : 'Bill payment';
      fl(res, 'E', 'No ' + (kind === 'ar' ? 'AR payment' : 'bill payment') + ' found that settles this ' + (kind === 'ar' ? 'invoice' : 'bill') + ' (unpaid, or paid with an amount that cannot be allocated)', 0);
      return false;
    }
    if (al.every(a => a.pay.day >= d.day)) cr(res, 'Payment on or after the document date');
    cr(res, 'Amount agrees (exact)');
    const seen = new Set<string>();
    al.forEach(a => {
      const k = a.basis + a.pay.row;
      if (seen.has(k)) return;
      seen.add(k);
      if (a.basis === 'exact') {
        cr(res, 'Single payment equals the open balance');
        if (a.cands > 1) fl(res, 'M', a.cands + ' open documents of this ' + who + ' had the same balance when the payment of ' + fmtDay(a.pay.day) + ' (GL row ' + a.pay.row + ') arrived; the oldest was used', 25);
        else {
          const alts = party.pays.filter(y => y.p.row !== a.pay.row && y.amt === Math.abs(a.pay.amt) && y.p.day >= d.day);
          if (alts.length) fl(res, 'M', alts.length + ' other payment(s) of the same amount exist after the document date (GL rows ' + alts.slice(0, 5).map(y => y.p.row).join(', ') + '); the payment of ' + fmtDay(a.pay.day) + ' (GL row ' + a.pay.row + ') was chosen as the oldest, which cannot be proven without a payment reference', 25);
        }
      } else if (a.basis.startsWith('one payment')) {
        cr(res, 'One payment equals the sum of several open documents');
        fl(res, a.amb ? 'M' : 'I', 'Payment of ' + fmtDay(a.pay.day) + ' (GL row ' + a.pay.row + ') settles documents ' + (a.set || []).join(', ') + (a.amb ? '; more than one combination fits' : ''), a.amb ? 25 : 5);
      } else if (a.basis.startsWith('several')) {
        cr(res, 'Several payments add up exactly to the document');
        fl(res, a.amb ? 'M' : 'I', 'Document is settled by several payments that add up exactly' + (a.amb ? '; more than one combination fits' : ''), a.amb ? 25 : 8);
      } else if (a.basis === BASIS.prepay) {
        cr(res, 'Prepayment equal to the document (paid before its date)');
        fl(res, 'R', 'Payment of ' + fmtDay(a.pay.day) + ' (GL row ' + a.pay.row + ') is dated ' + (d.day - a.pay.day) + ' day(s) BEFORE this document; it was treated as a prepayment because the amounts agree exactly' + (a.cands > 1 ? ' (' + a.cands + ' later documents had the same amount; the nearest was used)' : '') + ': confirm with the customer/vendor record', a.cands > 1 ? 30 : 20);
      } else {
        cr(res, 'FIFO allocation (inferred)');
        fl(res, 'R', 'Payment of ' + fmtDay(a.pay.day) + ' (GL row ' + a.pay.row + ') was allocated oldest-first without a payment reference: allocation is inferred', 35);
      }
    });
    const last = Math.max(...al.map(a => a.pay.day)), un = party.unal.filter(y => y.p.day >= d.day && y.p.day <= last);
    if (un.length) fl(res, 'R', un.length + ' payment(s) of this ' + who + ' (' + un.map(y => y.p.row).join(', ') + ') exceed the open balance and were not allocated (may include prior-period documents)', 15);
    const pays = [...new Map(al.map(a => [a.pay.row, a.pay])).values()].sort(byDayRow);
    res.legs = pays.map(p => {
      const L = legFn(p), mine = al.filter(a => a.pay.row === p.row);
      const payAlloc = party.allocs.filter(a => a.pay.row === p.row).reduce((t, a) => t + a.amt, 0);
      return { ...L, alloc: mine.reduce((t, a) => t + a.amt, 0), payAlloc, basis: mine[0].basis };
    });
    res.legs.forEach(L => { L.rows.forEach(r => res.rows.add(r)); L.fl.forEach(f => fl(res, f[0], f[1], f[2])); });
    const cardRows = res.legs.filter(L => L.card && L.bank).map(L => L.bank!);
    if (cardRows.length) settleCard(res, cardRows);
    return true;
  };

  /** GL account whose name is the last part of `name` (split on " - ", ":" or "/"), when exactly one fits. */
  const glAccts = [...new Set(R.map(r => r.a_))];
  const lastPart = (s: string) => normName(s.split(/\s[-–]\s|:|\//).pop());
  const looseAcct = (name: Cell): string | null => {
    const want = lastPart(String(name == null ? '' : name));
    if (!want || want.length < 3) return null;
    const hits = glAccts.filter(a => lastPart(a) === want);
    return hits.length === 1 ? hits[0] : null;
  };

  // ---- credit card settlement: the bank payment that paid off the card charge ----
  const settler = cardSettler(R, isCard, isBank);
  const settleCard = (res: TraceResult, charges: GlRow[]) => {
    const money2 = (c: number) => (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    res.settle = [];
    charges.forEach(ch => {
      const S = settler(ch);
      if (!S) return;
      res.settle!.push({ ...S, charge: ch });
      S.pays.forEach(p => { res.rows.add(p.card.row); if (p.bank) res.rows.add(p.bank.row); });
      const fromBank = S.pays.filter(p => p.bank), credits = S.pays.filter(p => !p.bank);
      if (fromBank.length) {
        cr(res, 'Card balance paid from the bank (oldest balance first)');
        fl(res, 'I', 'Card charge of ' + money2(ch.amt) + ' (GL row ' + ch.row + ') was paid off by ' + fromBank.map(p => 'the bank payment of ' + money2(p.card.amt) + ' on ' + fmtDay(p.card.day) + ' (GL rows ' + p.card.row + '/' + p.bank!.row + ')' + (p.amt !== -ch.amt ? ' [' + money2(p.amt) + ' of it]' : '')).join(' and ')
          + ': a card payment clears the oldest balance first' + (S.opening ? ', starting with the opening balance of ' + money2(S.opening) + (S.openingSource === 'inferred' ? ' (inferred: the GL has no Balance column)' : '') : ''), 0);
      }
      if (credits.length) fl(res, 'R', money2(credits.reduce((t, p) => t + p.amt, 0)) + ' of this card charge was cleared by a card credit that is not a bank payment (' + credits.map(p => p.card.type + ' "' + p.card.name + '" GL row ' + p.card.row).join('; ') + '), for example a refund: confirm', 15);
      if (S.unpaid > 0) fl(res, 'I', money2(S.unpaid) + ' of this card charge was not yet paid on the card when the GL ends (' + fmtDay(S.lastDay) + '): it is part of the card balance carried forward', 0);
    });
  };

  /** The document exists in the GL only with zero amounts (a voided invoice or bill): say so instead of "not found". */
  const voided = (res: TraceResult): boolean => {
    if (!res.inv.length || res.inv.some(r => r.amt !== 0)) return false;
    res.nf = 1; res.rows = new Set(res.inv.map(r => r.row));
    fl(res, 'E', 'Document ' + res.num + ' is in the GL (rows ' + res.inv.map(r => r.row).join(', ') + ') with a zero amount: it appears voided, so there is nothing to trace');
    return true;
  };

  // ---- routes 1 and 2: invoice ----
  const traceInvoice = (res: TraceResult): TraceResult => {
    const party = arAlloc(res.m_), docs = party.docs.filter(d => d.n_ === res.n_);
    res.inv = R.filter(r => isInv(r.type) && r.n_ === res.n_ && r.m_ === res.m_);
    if (!docs.length && voided(res)) return res;
    if (!docs.length) {
      res.nf = 1; fl(res, 'E', 'Document not found in GL (check Num / Name / type)');
      const other = R.find(r => isInv(r.type) && r.n_ === res.n_ && isAR(r.acct) && r.m_ !== res.m_);
      if (other) fl(res, 'E', 'A document with this number exists under a different name: "' + other.name + '"');
      return res;
    }
    const d = docs[0];
    if (docs.length > 1) fl(res, 'M', 'Duplicate document number: ' + docs.length + ' documents share ' + res.num + ' for this customer (GL rows ' + docs.map(x => x.row).join(', ') + '); the first was used', 25);
    res.inv = res.inv.filter(r => r.day === d.day); res.total = d.tot;
    if (!docFlags(res, d, party, legAR, 'ar')) return res;
    const L = res.legs[0];
    res.arp = L.p;
    if (L.up) res.up = L.up;
    if (L.dep) { res.dep = L.dep; res.comp = L.comp; }
    if (L.bank) { res.bank = L.bank; res.ok = true; }
    res.path = L.up ? 'rev' : 'revbank'; res.route = L.route;
    return res;
  };

  // ---- routes 5 and 8: bill ----
  const traceBill = (res: TraceResult, alt: boolean): TraceResult => {
    const party = apAlloc(res.m_, alt), docs = party.docs.filter(d => d.n_ === res.n_);
    res.path = alt ? 'ap2' : 'ap';
    res.inv = R.filter(r => (alt ? !isBillPmt(r.type) : isBill(r.type)) && r.n_ === res.n_ && r.m_ === res.m_);
    if (!docs.length && voided(res)) return res;
    if (!docs.length) {
      res.nf = 1; fl(res, 'E', 'Bill not found in GL (check Num / Name / bill type / AP account)');
      const other = R.find(r => isBill(r.type) && r.n_ === res.n_ && isAP(r.acct) && r.m_ !== res.m_);
      if (other) fl(res, 'E', 'A bill with this number exists under a different name: "' + other.name + '"');
      return res;
    }
    const d = docs[0];
    if (docs.length > 1) fl(res, 'M', 'Duplicate document number: ' + docs.length + ' bills share ' + res.num + ' for this vendor (GL rows ' + docs.map(x => x.row).join(', ') + '); the first was used', 25);
    res.inv = res.inv.filter(r => r.day === d.day); res.total = d.tot * billSign;
    if (!docFlags(res, d, party, legAP, 'ap')) return res;
    const L = res.legs[0];
    res.arp = L.p;
    if (L.bank) { res.bank = L.bank; res.ok = true; res.card = L.card; }
    res.route = L.route;
    if (L.route === 8) res.path = 'ap2';
    return res;
  };

  // ---- routes 3, 4, 6, 7: booked directly ----
  const traceDirect = (res: TraceResult): TraceResult => {
    const l = res.lines[0];
    if (!l.acc || l.amount == null || l.amount === '') { res.nf = 1; fl(res, 'E', 'This sample is not an invoice or bill in the GL, so the Acc and Amount columns are needed in the samples file to trace it as a direct entry'); return res; }
    const sa = toCents(l.amount) || 0;
    let cand = R.filter(r => r.n_ === res.n_ && r.m_ === res.m_ && sameAcct(r, l.acc) && sameAbs(r.amt, sa));
    if (!cand.length) { // the samples' account name may be longer than the GL's ("Professional Fees - Accounting" vs "Accounting")
      const la = looseAcct(l.acc);
      if (la) {
        cand = R.filter(r => r.n_ === res.n_ && r.m_ === res.m_ && r.a_ === la && sameAbs(r.amt, sa));
        if (cand.length) fl(res, 'I', 'The sample account "' + String(l.acc).trim() + '" was matched to the GL account "' + cand[0].acct + '" (the last part of its name; no other GL account fits)', 0);
      }
    }
    const dd = dayNumber(l.date);
    if (dd != null && cand.length > 1) { const sameDay = cand.filter(r => r.day === dd); if (sameDay.length) cand = sameDay; }
    if (!cand.length) { res.nf = 1; fl(res, 'E', 'Sample row not found in GL (check Num, Name, Acc, Amount)'); return res; }
    if (cand.length > 1) fl(res, 'M', 'The sample matches ' + cand.length + ' GL rows (GL rows ' + cand.map(r => r.row).join(', ') + '); the first was used', 25);
    const s = cand[0];
    cr(res, 'Number, name, account and amount of the sample row'); res.rows.add(s.row);
    const dates = new Set(R.filter(r => r.type === s.type && r.n_ === s.n_ && s.n_ !== '' && r.m_ === s.m_ && r.acct === s.acct).map(r => r.day));
    if (dates.size > 1 && dd == null) fl(res, 'M', 'Transaction number ' + s.num + ' is used on ' + dates.size + ' different dates', 20);
    res.inv = R.filter(r => r.type === s.type && r.day === s.day && r.m_ === s.m_ && r.n_ === s.n_); res.total = s.amt; res.srow = s;
    cr(res, 'Offsetting rows of the same transaction (type, date, name, number)');
    const bal = res.inv.reduce((t, r) => t + r.amt, 0);
    if (bal !== 0) fl(res, 'R', 'Rows of this transaction (same type, date, name and number) do not sum to zero: difference ' + (bal / 100).toFixed(2) + '; several transactions may share these references', 40);
    const others = res.inv.filter(r => r !== s && r.acct !== s.acct);
    const cashLike = others.filter(r => isBank(r.acct) || isCard(r.acct) || isUF(r.acct) || isAR(r.acct) || isAP(r.acct));
    const o = cashLike.length ? cashLike : others;
    const exact = o.filter(r => r.amt === -s.amt && (!l.split || sameAcct(r, l.split)));
    const exact2 = exact.length ? exact : o.filter(r => r.amt === -s.amt);
    let b: GlRow | undefined;
    if (exact2.length) {
      b = exact2[0];
      if (exact2.length > 1 && new Set(exact2.map(r => r.acct)).size > 1) fl(res, 'M', 'Several possible offsetting entries (' + exact2.map(r => r.acct + ' row ' + r.row).join('; ') + '); the first was used', 25);
    } else if (cashLike.length === 1) { b = cashLike[0]; fl(res, 'I', 'The offsetting bank/card row (' + (b.amt / 100).toFixed(2) + ') differs from the sample line because the transaction has several lines', 5); }
    else if (cashLike.length > 1) { b = cashLike[0]; fl(res, 'M', cashLike.length + ' possible offsetting entries and none equals the sample amount; the first was used', 30); }
    else if (o.length) { b = o[0]; fl(res, 'R', 'No bank, card, AR or AP row found among the offsetting entries; the first offsetting row was used', 40); }
    if (!b) { res.missing = 'Offsetting entry'; fl(res, 'E', 'Offsetting bank/card row not found'); return res; }
    res.bank = b; res.rows.add(b.row);
    if (isAR(b.acct) || isAP(b.acct)) {
      if (isAP(b.acct)) { res.delegate = 'ap'; return res; }
      res.missing = 'Payment of the invoice'; fl(res, 'E', 'Offsetting row is ' + b.acct + ' (not paid directly): use the invoice route'); return res;
    }
    if (isUF(b.acct)) { // route 3
      const f = deposits.find(b);
      if (!f) { res.missing = 'Deposit from Undeposited Funds'; fl(res, 'E', 'Booked to Undeposited Funds but no deposit matches'); return res; }
      res.up = b; res.comp = f.comp; res.dep = f.dep; res.rows.add(f.dep.row);
      const lag = lagFlag(f.dep.day - b.day, f.comp);
      if (lag) fl(res, lag[0], lag[1], lag[2]);
      const nameF = nameFlag(f, b);
      if (nameF) fl(res, nameF[0], nameF[1], nameF[2]);
      cr(res, 'Deposit total equals the payments in Undeposited Funds');
      if (f.multi) fl(res, 'M', 'More than one combination of payments fits the deposit total', 25);
      const { rows: bks, batch } = bankOfDeposit(f.dep);
      if (!bks.length) { res.missing = 'Bank row of the deposit'; fl(res, 'E', 'Deposit found but bank row not found'); return res; }
      if (bks.length > 1) fl(res, 'M', bks.length + ' identical bank deposit rows', 20);
      if (batch.length) { const b2 = batchFlag(bks[0], batch); fl(res, b2[0], b2[1], b2[2]); }
      res.bank = bks[0]; res.rows.add(bks[0].row); res.path = 'revuf'; res.route = 3; res.ok = true; res.allocated = Math.abs(s.amt); res.remaining = 0;
      return res;
    }
    res.card = isCardExpense(s.type) || isCard(b.acct);
    res.route = cfg.mt === 'rev' ? 4 : res.card ? 7 : 6;
    res.ok = true; res.allocated = Math.abs(s.amt); res.remaining = 0;
    if (isCard(b.acct)) settleCard(res, [b]);
    return res;
  };

  // ---- one result per Sample # ----
  const groups: Record<string, SheetRow[]> = {};
  smpRows.forEach((s, i) => {
    const k = s['sample #'] == null || s['sample #'] === '' ? 'r' + (s._row || i + 1) : String(s['sample #']);
    (groups[k] = groups[k] || []).push(s);
  });
  // A Sample # that lists several different documents is split: each document is traced and reported on its own,
  // as "5 (1 of 2)", "5 (2 of 2)". Lines of the same document (same number and name) stay together.
  const units: [string, SheetRow[], string][] = [];
  Object.entries(groups).forEach(([id, lines]) => {
    const parts = new Map<string, SheetRow[]>();
    lines.forEach(l => { const k = normNum(l.num) + '|' + normName(l.name); parts.set(k, [...(parts.get(k) || []), l]); });
    if (parts.size < 2) { units.push([id, lines, '']); return; }
    const docs = [...parts.values()], list = docs.map(p => String(p[0].num == null || p[0].num === '' ? '(no number)' : p[0].num).trim()).join(', ');
    docs.forEach((p, i) => units.push([id + ' (' + (i + 1) + ' of ' + docs.length + ')', p, 'Sample ' + id + ' lists ' + docs.length + ' different documents (' + list + '); each is traced and reported separately']));
  });
  const out = units.map(([id, lines, note]) => {
    const r = traceUnit(id, lines);
    if (note) fl(r, 'I', note, 0);
    return finish(r, cfg.mt);
  });
  return Object.assign(out, { flipped: P.flipped });

  function traceUnit(id: string, lines: SheetRow[]): TraceResult {
    const mk = (p: PathKind) => newResult(id, lines, p), m_ = normName(lines[0].name), n_ = normNum(lines[0].num);
    let r: TraceResult | null = null;
    if (cfg.mt === 'exp') {
      if (apAlloc(m_, false).docs.some(d => d.n_ === n_)) r = traceBill(mk('ap'), false);
      else if (apAlloc(m_, true).docs.some(d => d.n_ === n_)) r = traceBill(mk('ap2'), true);
      else if (n_ && R.some(x => isBill(x.type) && x.n_ === n_ && isAP(x.acct))) r = traceBill(mk('ap'), false); // gives the "different name" hint
      if (!r || !r.ok) {
        const d = traceDirect(mk('dir'));
        if (d.delegate === 'ap') { const r2 = traceBill(mk('ap2'), true); if (r2.ok || !r) r = r2; }
        else if (d.ok || !r) r = d;
      }
    } else {
      if (arAlloc(m_).docs.some(d => d.n_ === n_)) r = traceInvoice(mk('rev'));
      else if (n_ && R.some(x => isInv(x.type) && x.n_ === n_ && isAR(x.acct))) r = traceInvoice(mk('rev')); // gives the "different name" hint
      if (!r || !r.ok) { const d = traceDirect(mk('dir')); if (d.ok || !r) r = d; }
    }
    return r!;
  }
}
