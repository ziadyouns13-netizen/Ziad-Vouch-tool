// Workpaper layout: a Summary sheet and one tab per sample (built with SheetJS as arrays of rows).
import type { WorkBook } from 'xlsx';
import type { Cell, GlRow, TraceResult } from '../engine/types';
import { ROUTES } from '../engine/status';
import { centsOr0, fmtDay, normHeader } from '../engine/util';

type Formula = { t: 'n'; f: string };
type Out = Cell | Formula;
const money = (n: number) => n / 100;
export const routeName = (r: TraceResult): string => (r.route ? 'Route ' + r.route + ': ' + ROUTES[r.route] : 'No route completed');
const H6 = ['Account', 'Type', 'Date', 'Name', 'Amount', 'GL row / tick'];
const SUMMARY_HEAD = ['Sample #', 'Document #', 'Customer/Vendor', 'Route used', 'Status', 'Confidence', 'Doc date', 'Doc total', 'Allocated', 'Remaining', 'Payment date', 'Payment amount', 'Bank account', 'Bank date', 'Bank amount (GL)', 'Payments in deposit', 'Explanation', 'Missing tracing step', 'Unmatched amount', 'GL rows referenced'];
const SUMMARY_WIDTHS = [8, 12, 32, 40, 24, 14, 12, 14, 14, 14, 12, 14, 30, 12, 14, 10, 80, 30, 14, 30];
const SAMPLE_WIDTHS = [40, 14, 16, 34, 34, 16, 38, 22, 26, 12, 12, 14, 24];
const glLine = (x: GlRow, tick: string): Out[] => [x.acct, x.type, fmtDay(x.day), x.name, money(x.amt), 'GL row ' + x.row + tick];

/** Unique Excel sheet name (max 31 characters, no []:*?/\). */
function sheetName(wb: WorkBook, base: string): string {
  let sn = base.replace(/[\[\]:*?\/\\]/g, '-').slice(0, 31), k = 2;
  while (wb.SheetNames.includes(sn)) sn = sn.slice(0, 28) + '-' + k++;
  return sn;
}

function sampleSheet(r: TraceResult, signNote: string): Out[][] {
  const tot = Math.abs(r.total || 0), remaining = r.remaining || 0;
  const A: Out[][] = [
    [`Sample ${r.id} - Document ${r.num} - ${r.nm}  [${routeName(r)}]`],
    ['Sample lines: ' + r.lines.map(l => `${l.acc || ''} ${l.amount == null ? '' : l.amount}`).join('; ')],
    signNote ? [signNote] : [],
    ['MATCHING RESULT'], ['Status', r.status], ['Match confidence', r.conf + ' (score ' + r.score + '/100)'],
    ['Matching criteria used', r.crit.join('; ') || 'None completed'], ['Explanation', r.explain || 'None'], ['Missing tracing step', r.missing || 'None'],
    ['Document total', money(tot)], ['Allocated to payments', money(r.allocated)], ['Remaining outstanding', money(remaining)], ['Unmatched amount', money(r.unm)],
    ['GL rows referenced', r.rowsTxt], [], ['1) Document in GL'], ['Account', 'Date', 'Num', 'Name', 'Memo', 'Amount', 'GL row / tick'],
  ];
  const first = A.length + 1;
  r.inv.forEach(x => {
    const ties = r.lines.some(l => normHeader(l.acc) === normHeader(x.acct) && Math.abs(centsOr0(l.amount)) === Math.abs(x.amt));
    A.push([x.acct, fmtDay(x.day), x.num, x.name, x.memo, money(x.amt), 'GL row ' + x.row + (ties ? ' | Ties Sample' : '')]);
  });
  if (r.inv.length) A.push(['Check: sums to zero', '', '', '', '', { t: 'n', f: `SUM(F${first}:F${A.length})` }]);

  const bank = r.bank!, bankTick = r.card ? ' | Agree to card statement' : ' | Agree to bank statement';
  if (r.ok && r.path === 'revbank') {
    const p = r.arp!;
    A.push([], ['2) Customer payment clearing Accounts Receivable'], H6);
    const g = A.length + 1; A.push(glLine(p, ''));
    A.push([], ['3) Deposit to bank'], H6);
    const b = A.length + 1; A.push(glLine(bank, ' | Agree to bank statement'));
    A.push(['Check: bank + AR payment (should be 0)', '', '', '', { t: 'n', f: `E${b}+E${g}` }]);
  } else if (r.ok && (r.path === 'ap' || r.path === 'ap2')) {
    const p = r.arp!;
    A.push([], ['2) Payment clearing Accounts Payable'], H6);
    const g = A.length + 1; A.push(glLine(p, ' | Ties Sample bill (payment no. ' + p.num + ')'));
    A.push([], ['3) Payment out of ' + (r.card ? 'credit card' : 'bank')], H6);
    const b = A.length + 1; A.push(glLine(bank, bankTick));
    A.push(['Check: bank + AP payment (should be 0)', '', '', '', { t: 'n', f: `E${b}+E${g}` }]);
  } else if (r.ok && r.path === 'dir') {
    A.push([], [r.card ? '2) Credit card side of the same transaction (booked directly to the card)' : '2) Bank side of the same transaction (booked directly to the bank)'], H6);
    A.push(glLine(bank, bankTick));
    if (r.card && !(r.settle && r.settle.length)) A.push([], ['Note: the charge is vouched to the card account. Settlement of the card balance from the bank is not traced here.']);
  } else if (r.ok && (r.path === 'rev' || r.path === 'revuf') && r.up && r.comp) {
    const up = r.up, dep = r.dep!;
    A.push([], ['2) Payments in Undeposited Funds, deposited together'],
      [r.arp ? 'AR payment: GL row ' + r.arp.row + ', ' + fmtDay(r.arp.day) + ', ' + money(r.arp.amt) : 'Booked directly to Undeposited Funds (no AR step): GL row ' + up.row], H6);
    const g = A.length + 1;
    [up, ...r.comp].sort((a, b) => a.day - b.day || a.row - b.row).forEach(x => A.push(glLine(x, x === up ? ' | Ties Sample payment' : '')));
    A.push(['Total collected in deposit', '', '', '', { t: 'n', f: `SUM(E${g}:E${A.length})` }]);
    const totalRow = A.length;
    A.push([], ['3) Deposit to bank'], H6);
    const b = A.length + 1;
    A.push([bank.acct, 'Deposit', fmtDay(bank.day), '', money(bank.amt), 'GL row ' + bank.row + ' | Agree to bank statement']);
    A.push([dep.acct, 'Deposit', fmtDay(dep.day), dep.name, money(dep.amt), 'GL row ' + dep.row]);
    A.push(['Check: bank - payments collected (should be 0)', '', '', '', { t: 'n', f: `E${b}-E${totalRow}` }]);
    A.push(['Check: bank + UF deposit (should be 0)', '', '', '', { t: 'n', f: `E${b}+E${b + 1}` }]);
  }
  if (r.legs && r.legs.length) {
    A.push([], ['4) Payment allocation and tracing history (every payment against this document)'],
      ['Payment GL row', 'Payment date', 'Payment amount', 'Allocated to this document', 'Allocation basis', 'Document balance after', 'Undeposited Funds GL row', 'Deposit GL row / date', 'Bank account', 'Bank GL row', 'Bank date', 'Bank amount', 'Traced to bank?']);
    let bal = Math.abs(r.total || 0);
    const g0 = A.length + 1;
    r.legs.forEach(L => {
      bal -= L.alloc;
      A.push([L.p.row, fmtDay(L.p.day), money(Math.abs(L.p.amt)), money(L.alloc), L.basis + (L.payAlloc > L.alloc ? ' (payment also allocated to other documents)' : ''), money(bal),
        L.up ? L.up.row : '', L.dep ? L.dep.row + ' / ' + fmtDay(L.dep.day) : '', L.bank ? L.bank.acct : '', L.bank ? L.bank.row : '', L.bank ? fmtDay(L.bank.day) : '', L.bank ? money(L.bank.amt) : '',
        L.ok ? 'Yes' : 'No: ' + L.missing]);
    });
    const sr = A.length + 1;
    A.push(['Total allocated', '', '', { t: 'n', f: `SUM(D${g0}:D${sr - 1})` }]);
    A.push(['Document total', '', '', money(Math.abs(r.total || 0))]);
    A.push(['Remaining outstanding', '', '', { t: 'n', f: `D${sr + 1}-D${sr}` }]);
  }
  if (r.settle && r.settle.length) {
    const sec = (r.legs && r.legs.length ? 5 : 3);
    A.push([], [sec + ') Card balance paid from the bank (a card payment clears the oldest balance first)'],
      ['Card charge GL row', 'Charge date', 'Charge amount', 'Card payment GL row', 'Payment date', 'Payment amount', 'Part of this charge paid', 'Bank account', 'Bank GL row', 'Bank amount', 'Paid from the bank?']);
    r.settle.forEach(S => {
      const c = S.charge;
      S.pays.forEach(p => A.push([c.row, fmtDay(c.day), money(Math.abs(c.amt)), p.card.row, fmtDay(p.card.day), money(Math.abs(p.card.amt)), money(p.amt),
        p.bank ? p.bank.acct : '', p.bank ? p.bank.row : '', p.bank ? money(p.bank.amt) : '', p.bank ? 'Yes | Agree to bank statement' : 'No: card credit (' + p.card.type + ' ' + p.card.name + ')']));
      if (S.unpaid > 0) A.push([c.row, fmtDay(c.day), money(Math.abs(c.amt)), '', '', '', money(S.unpaid), '', '', '', 'Not yet paid when the GL ends (' + fmtDay(S.lastDay) + ')']);
      A.push(['Opening balance owed on the card: ' + money(S.opening) + (S.openingSource === 'inferred' ? ' (inferred: the GL has no Balance column)' : ' (from the GL Balance column)')]);
    });
  }
  return A;
}

/** Builds the workpaper. `results.flipped` lists accounts whose sign was reversed (natural-sign GL). */
export function buildBook(results: TraceResult[] & { flipped?: string[] }): WorkBook {
  const wb = XLSX.utils.book_new();
  const fl = results.flipped || [];
  const signNote = fl.length ? 'Note: amounts are shown debit-positive / credit-negative. The GL export uses natural signs, so the sign of ' + fl.length + ' account(s) (income, liability, equity) was reversed: ' + fl.slice(0, 6).join('; ') + (fl.length > 6 ? '...' : '') : '';
  const S: Out[][] = [SUMMARY_HEAD];
  results.forEach(r => {
    const tot = Math.abs(r.total || 0);
    S.push([r.id, r.num, r.nm, routeName(r), r.status, r.conf + ' (' + r.score + ')', r.inv && r.inv[0] ? fmtDay(r.inv[0].day) : '', money(tot), money(r.allocated), money(r.remaining || 0),
      r.arp ? fmtDay(r.arp.day) : '', r.arp ? money(Math.abs(r.arp.amt)) : '', r.bank ? r.bank.acct : '', r.bank ? fmtDay(r.bank.day) : '', r.bank ? money(r.bank.amt) : '',
      r.comp ? r.comp.length + 1 : '', r.explain, r.missing || '', money(r.unm), r.rowsTxt]);
    const w = XLSX.utils.aoa_to_sheet(sampleSheet(r, signNote));
    w['!cols'] = SAMPLE_WIDTHS.map(x => ({ wch: x }));
    XLSX.utils.book_append_sheet(wb, w, sheetName(wb, 'Sample ' + r.id));
  });
  const w = XLSX.utils.aoa_to_sheet(S);
  w['!cols'] = SUMMARY_WIDTHS.map(x => ({ wch: x }));
  XLSX.utils.book_append_sheet(wb, w, 'Summary');
  wb.SheetNames.unshift(wb.SheetNames.pop()!); // Summary first
  return wb;
}
