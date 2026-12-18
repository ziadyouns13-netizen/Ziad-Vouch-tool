// Focused tests for the audit-quality rules added after the TypeScript move (Dec 2026).
// Each test builds a tiny GL so the rule it checks is the only thing that matters.
import { describe, expect, it, beforeAll } from 'vitest';
import * as XLSXmod from 'xlsx';

(globalThis as Record<string, unknown>).XLSX = (XLSXmod as unknown as { default?: unknown }).default || XLSXmod;
let trace: typeof import('../src/engine/trace').trace;
let roleOf: typeof import('../src/engine/accounts').roleOf;
let allocate: typeof import('../src/engine/allocate').allocate;
let scanHeaders: typeof import('../src/engine/headers').scanHeaders;
let SAMPLE_ALIASES: typeof import('../src/engine/headers').SAMPLE_ALIASES;
let searchLine: typeof import('../src/evidence/statement').searchLine;
beforeAll(async () => {
  ({ trace } = await import('../src/engine/trace'));
  ({ roleOf } = await import('../src/engine/accounts'));
  ({ allocate } = await import('../src/engine/allocate'));
  ({ scanHeaders, SAMPLE_ALIASES } = await import('../src/engine/headers'));
  ({ searchLine } = await import('../src/evidence/statement'));
});

// ---------- tiny GL builder ----------
const BANK = 'Bank A -1111', AR = 'Accounts Receivable', UF = 'Undeposited Funds', AP = 'Accounts Payable';
const D = (m: number, d: number) => new Date(Date.UTC(2025, m - 1, d));
function gl() {
  const rows: Record<string, unknown>[] = [];
  let row = 1;
  const g = (type: string, dt: Date, num: string, name: string, account: string, split: string, amount: number, memo = '') =>
    rows.push({ _row: ++row, type, date: dt, num, name, account, split, amount, memo });
  return {
    rows, g,
    invoice: (num: string, name: string, dt: Date, amt: number) => { g('Invoice', dt, num, name, AR, 'Sales', amt); g('Invoice', dt, num, name, 'Sales', AR, -amt); },
    payUF: (name: string, dt: Date, amt: number, memo = '') => { g('Payment', dt, '', name, UF, AR, amt, memo); g('Payment', dt, '', name, AR, UF, -amt, memo); },
    depLine: (name: string, dt: Date, amt: number, memo = '') => g('Deposit', dt, '', name, UF, BANK, -amt, memo),
    bankDep: (dt: Date, amt: number) => g('Deposit', dt, '', '', BANK, '', amt),
    bill: (num: string, name: string, dt: Date, amt: number) => { g('Bill', dt, num, name, 'Supplies', AP, amt); g('Bill', dt, num, name, AP, 'Supplies', -amt); },
    billPay: (num: string, name: string, dt: Date, amt: number) => { g('Bill Pmt -Check', dt, num, name, AP, BANK, amt); g('Bill Pmt -Check', dt, num, name, BANK, AP, -amt); },
  };
}
const roles = () => ({ ar: new Set([AR.toLowerCase()]), uf: new Set([UF.toLowerCase()]), ap: new Set([AP.toLowerCase()]), bank: new Set([BANK.toLowerCase()]), card: new Set<string>() });
const cfg = (mt: 'rev' | 'exp') => ({ mt, it: 'Invoice', pt: 'Payment', bt: 'Bill', bpt: 'Bill Pmt -Check', roles: roles() }) as never;
const run = (rows: unknown[], samples: Record<string, unknown>[], mt: 'rev' | 'exp' = 'rev') => trace(rows as never, samples as never, cfg(mt));

describe('account roles from the trial balance', () => {
  it('allowance and provisions are never AR', () => {
    expect(roleOf('Accounts receivable', 'allowance for doubtful accounts')).toBeNull();
    expect(roleOf('Accounts receivable, net', 'allowance for bad debts')).toBeNull();
  });
  it('"other receivables" leadsheets are not trade AR, unless the account is A/R itself', () => {
    expect(roleOf('Other receivable, net', '1380 other receivables')).toBeNull();
    expect(roleOf('Due from related parties', 'due from related parties')).toBeNull();
    expect(roleOf('Accounts receivable', 'accounts receivable (a/r)')).toBe('ar');
    expect(roleOf('Accounts receivable', 'unbilled ar')).toBe('ar');
  });
  it('accruals and other liabilities under an "Accounts payable" leadsheet are not AP', () => {
    for (const n of ['accrued expenses - liability', 'payroll liabilities', 'security deposit liability', 'accrued interest'])
      expect(roleOf('Accounts payable', n)).toBeNull();
    expect(roleOf('Accounts payable', 'accounts payable (a/p)')).toBe('ap');
    expect(roleOf('Accounts payable', 'chase credit card (5114)')).toBe('card');
  });
});

describe('samples header: "Ref" next to "Num"', () => {
  it('Num is the document number and Ref becomes the Sample #', () => {
    const X = (globalThis as unknown as { XLSX: typeof XLSXmod }).XLSX;
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Ref', 'Account Name', 'Date', 'Transaction Type', 'Num', 'Name', 'Amount'], [1, 'Office', '2/25/25', 'Bill', 'INV101764', 'FranConnect LLC', 1920]]), '1');
    const h = scanHeaders(wb, SAMPLE_ALIASES)!;
    expect(h.hm.num).toBe(4);
    expect(h.hm['sample #']).toBe(0);
    expect(h.dups).toEqual([]);
  });
});

describe('validation of real-world exports', () => {
  const X = () => (globalThis as unknown as { XLSX: typeof XLSXmod }).XLSX;
  const book = (aoa: unknown[][]) => { const wb = X().utils.book_new(); X().utils.book_append_sheet(wb, X().utils.aoa_to_sheet(aoa), 'S'); return wb; };
  const glBook = () => book([
    ['Account', 'Transaction date', 'Transaction type', 'Num', 'Name', 'Split', 'Amount', 'Balance'],
    ['Bank ckg X1111', '01/02/2025', 'Check', '', 'Payment to card', 'Card x22222', -100, 900],
    ['Total for Bank ckg X1111', '', '', '', '', '', -100, ''],
    ['Card x22222', '01/02/2025', 'Check', '', 'Payment to card', 'Bank ckg X1111', -100, 0],
    ['Total for Card x22222', '', '', '', '', '', -100, ''],
  ]);
  const tbBook = () => book([['Cash and cash equivalents', 'Bank Checking/Savings (1111)'], ['Credit Card', 'Credit Card (22222)']]);
  let validate: typeof import('../src/engine/validate').validate;
  beforeAll(async () => { ({ validate } = await import('../src/engine/validate')); });
  it('"Total for ..." lines are not accounts, so accounts tie by their last digits', () => {
    const V = validate({ gl: glBook(), sm: book([['#', 'Name', 'Num'], [1, 'A', 'X']]), tb: tbBook() });
    expect(V.E).toEqual([]);
    expect([...V.tb!.roles.bank]).toEqual(['bank ckg x1111']);
    expect([...V.tb!.roles.card]).toEqual(['card x22222']);
  });
  it('swapped Date / Transaction Type columns in the samples are put back, with a warning', () => {
    const V = validate({ gl: glBook(), tb: tbBook(), sm: book([['#', 'Account', 'Date', 'Transaction Type', 'Num', 'Name', 'Amount'], [1, 'Accounting', 'Credit Card Charge', '1/9/25', '', 'Vendor K', 1400]]) });
    expect(V.sm[0].type).toBe('Credit Card Charge');
    expect(V.W.join(' ')).toMatch(/swapped back/);
    expect(V.W.join(' ')).not.toMatch(/no "Sample #" column/);
  });
});

describe('deposits from Undeposited Funds', () => {
  it('a deposit is assigned once: a second payment of the same amount does not reuse it', () => {
    const b = gl();
    b.invoice('A1', 'Cust A', D(1, 1), 500); b.payUF('Cust A', D(1, 10), 500);
    b.invoice('B1', 'Cust B', D(1, 2), 500); b.payUF('Cust B', D(1, 10), 500);
    b.depLine('', D(1, 12), 500); b.bankDep(D(1, 12), 500);
    const [a, c] = run(b.rows, [{ 'sample #': 1, num: 'A1', name: 'Cust A' }, { 'sample #': 2, num: 'B1', name: 'Cust B' }]);
    expect(a.legs[0].dep?.row).toBeDefined();
    expect(c.legs[0].dep).toBeUndefined();
    expect(c.explain).toMatch(/No Undeposited Funds deposit/);
  });
  it('the same customer\'s equal deposit beats an equal deposit under another name', () => {
    const b = gl();
    b.invoice('A1', 'Cust A', D(1, 1), 700); b.payUF('Cust A', D(1, 10), 700);
    b.depLine('Someone Else', D(1, 11), 700); b.bankDep(D(1, 11), 700);
    b.depLine('Cust A', D(3, 1), 700); b.bankDep(D(3, 1), 700);
    const [r] = run(b.rows, [{ 'sample #': 1, num: 'A1', name: 'Cust A' }]);
    expect(r.legs[0].dep?.name).toBe('Cust A');
  });
  it('an equal deposit under another name is used, but flagged for review', () => {
    const b = gl();
    b.invoice('A1', 'Cust A', D(1, 1), 700); b.payUF('Cust A', D(1, 10), 700);
    b.depLine('Someone Else', D(1, 11), 700); b.bankDep(D(1, 11), 700);
    const [r] = run(b.rows, [{ 'sample #': 1, num: 'A1', name: 'Cust A' }]);
    expect(r.legs[0].dep?.name).toBe('Someone Else');
    expect(r.status).toBe('Needs Review');
    expect(r.explain).toMatch(/booked under "Someone Else"/);
  });
  it('an identical memo links the payment to its deposit line (QuickBooks Payments)', () => {
    const b = gl();
    b.invoice('A1', 'Cust A', D(1, 1), 300); b.payUF('Cust A', D(1, 10), 300, 'Paid via QuickBooks Payments: Payment ID 0470');
    b.depLine('', D(1, 11), 300, 'Paid via QuickBooks Payments: Payment ID 9999');
    b.depLine('', D(1, 11), 300, 'Paid via QuickBooks Payments: Payment ID 0470');
    b.bankDep(D(1, 11), 600);
    const [r] = run(b.rows, [{ 'sample #': 1, num: 'A1', name: 'Cust A' }]);
    expect(r.legs[0].dep?.memo).toMatch(/0470/);
    expect(r.explain).toMatch(/same memo/);
  });
  it('a batch bank deposit equal to all deposit lines of the day is the bank side', () => {
    const b = gl();
    b.invoice('A1', 'Cust A', D(1, 1), 300); b.payUF('Cust A', D(1, 10), 300);
    b.invoice('B1', 'Cust B', D(1, 1), 200); b.payUF('Cust B', D(1, 10), 200);
    b.depLine('', D(1, 11), 300); b.depLine('', D(1, 11), 200); b.bankDep(D(1, 11), 500);
    const [r] = run(b.rows, [{ 'sample #': 1, num: 'A1', name: 'Cust A' }]);
    expect(r.status).toBe('Matched');
    expect(r.legs[0].bank?.amt).toBe(50000);
    expect(r.explain).toMatch(/total of the 2 Undeposited Funds deposit lines/);
  });
  it('no batch total, no bank row: nothing is invented', () => {
    const b = gl();
    b.invoice('A1', 'Cust A', D(1, 1), 300); b.payUF('Cust A', D(1, 10), 300);
    b.depLine('', D(1, 11), 300); b.depLine('', D(1, 11), 200); b.bankDep(D(1, 11), 450);
    const [r] = run(b.rows, [{ 'sample #': 1, num: 'A1', name: 'Cust A' }]);
    expect(r.legs[0].bank).toBeUndefined();
    expect(r.explain).toMatch(/bank row was not found/);
  });
});

describe('prepayments (payment before the document date)', () => {
  const doc = (day: number, amt: number) => ({ n_: 'x', num: 'X', row: day, day, tot: amt, rows: [day], rem: 0, al: [] });
  const pay = (day: number, amt: number) => ({ p: { row: 1000 + day, day } as never, amt, rem: 0 });
  it('an exact payment before a later document is allocated as a prepayment', () => {
    const r = allocate([doc(20, 500)], [pay(5, 500)]);
    expect(r.allocs).toHaveLength(1);
    expect(r.allocs[0].basis).toMatch(/prepayment/);
    expect(r.unal).toHaveLength(0);
  });
  it('not when the amounts differ, or the document is more than 90 days later', () => {
    expect(allocate([doc(20, 500)], [pay(5, 499)]).allocs).toHaveLength(0);
    expect(allocate([doc(200, 500)], [pay(5, 500)]).allocs).toHaveLength(0);
  });
  it('the bill is reported as Needs Review, with the reason', () => {
    const b = gl();
    b.billPay('C1', 'Vend A', D(1, 5), 800); b.bill('B1', 'Vend A', D(1, 20), 800);
    const [r] = run(b.rows, [{ 'sample #': 1, num: 'B1', name: 'Vend A' }], 'exp');
    expect(r.status).toBe('Needs Review');
    expect(r.explain).toMatch(/15 day\(s\) BEFORE this document; it was treated as a prepayment/);
  });
});

describe('samples and documents', () => {
  it('a Sample # listing two documents gives two results', () => {
    const b = gl();
    b.invoice('A1', 'Cust A', D(1, 1), 300); b.g('Payment', D(1, 5), '', 'Cust A', AR, BANK, -300); b.g('Payment', D(1, 5), '', 'Cust A', BANK, AR, 300);
    b.invoice('A2', 'Cust A', D(1, 2), 100);
    const out = run(b.rows, [{ 'sample #': 7, num: 'A1', name: 'Cust A' }, { 'sample #': 7, num: 'A2', name: 'Cust A' }]);
    expect(out.map(r => r.id)).toEqual(['7 (1 of 2)', '7 (2 of 2)']);
    expect(out[0].status).toBe('Matched');
    expect(out[1].status).not.toBe('Matched');
    expect(out[0].explain).toMatch(/lists 2 different documents \(A1, A2\)/);
  });
  it('two lines of the same document stay one result', () => {
    const b = gl();
    b.invoice('A1', 'Cust A', D(1, 1), 300);
    expect(run(b.rows, [{ 'sample #': 7, num: 'A1', name: 'Cust A' }, { 'sample #': 7, num: 'A1', name: 'Cust A' }])).toHaveLength(1);
  });
  it('a voided (zero) document says so instead of "not found"', () => {
    const b = gl();
    b.invoice('V1', 'Cust A', D(1, 1), 0);
    const [r] = run(b.rows, [{ 'sample #': 1, num: 'V1', name: 'Cust A' }]);
    expect(r.explain).toMatch(/zero amount: it appears voided/);
  });
  it('the bank row of a bill payment is narrowed to the same vendor', () => {
    const b = gl();
    b.bill('B1', 'Vend A', D(1, 1), 900); b.bill('B2', 'Vend B', D(1, 1), 900);
    b.g('Expense', D(1, 5), '', 'Vend B', BANK, AP, -900); b.g('Expense', D(1, 5), '', 'Vend B', AP, BANK, 900);
    b.g('Expense', D(1, 5), '', 'Vend A', BANK, AP, -900); b.g('Expense', D(1, 5), '', 'Vend A', AP, BANK, 900);
    const [r] = run(b.rows, [{ 'sample #': 1, num: 'B1', name: 'Vend A' }], 'exp');
    expect(r.legs[0].bank?.name).toBe('Vend A');
    expect(r.explain).not.toMatch(/possible bank entries/);
  });
});

describe('credit card settlement (card balance paid from the bank)', () => {
  const CARD = 'Card x22222', BANK2 = 'Bank ckg X1111';
  const cardRoles = () => ({ ar: new Set<string>(), uf: new Set<string>(), ap: new Set<string>(), bank: new Set([BANK2.toLowerCase()]), card: new Set([CARD.toLowerCase()]) });
  const runCard = (rows: unknown[], samples: Record<string, unknown>[]) =>
    trace(rows as never, samples as never, { mt: 'exp', it: 'Invoice', pt: 'Payment', bt: 'Bill', bpt: 'Bill Pmt -Check', roles: cardRoles() } as never);
  /** debit/credit GL: a charge is a credit (negative) in the card; a payment is a debit (positive) */
  function cardGL(opts: { balance?: boolean } = {}) {
    const b = gl();
    let bal = 300; // opening balance owed, as a debit/credit export prints it: negative = owed
    const card = (type: string, dt: Date, name: string, split: string, amt: number) => {
      bal += amt;
      b.rows.push({ _row: b.rows.length + 2, type, date: dt, num: '', name, account: CARD, split, amount: amt, memo: '', ...(opts.balance ? { balance: -bal } : {}) });
    };
    const charge = (dt: Date, name: string, amt: number) => { card('Expense', dt, name, 'Accounting', -amt); b.g('Expense', dt, '', name, 'Accounting', CARD, amt); };
    const pay = (dt: Date, amt: number) => { card('Check', dt, 'Payment to card', BANK2, amt); b.g('Check', dt, '', 'Payment to card', BANK2, CARD, -amt); };
    bal = -300; // owed 300 at the start
    return { b, charge, pay, card };
  }
  it('a charge is paid off by the bank payment that covers it, oldest balance first (opening from the Balance column)', () => {
    const { b, charge, pay } = cardGL({ balance: true });
    pay(D(1, 2), 300);                 // pays the opening balance only
    charge(D(1, 9), 'Vendor K', 1400); charge(D(1, 20), 'Other', 100);
    pay(D(2, 4), 1500);                // pays both charges
    const [r] = runCard(b.rows, [{ 'sample #': 1, acc: 'Accounting', name: 'Vendor K', amount: 1400, date: D(1, 9) }]);
    expect(r.status).toBe('Matched');
    expect(r.settle![0].pays.map(p => p.card.day)).toEqual([Math.floor(D(2, 4).getTime() / 864e5)]);
    expect(r.settle![0].pays[0].bank?.acct).toBe(BANK2);
    expect(r.settle![0].openingSource).toBe('balance');
    expect(r.explain).toMatch(/paid off by the bank payment of 1,500.00 on 2025-02-04.*opening balance of 300.00/);
  });
  it('without a Balance column the opening balance is inferred from payments running ahead of charges', () => {
    const { b, charge, pay } = cardGL();
    pay(D(1, 2), 300); charge(D(1, 9), 'Vendor K', 1400); pay(D(2, 4), 1400);
    const [r] = runCard(b.rows, [{ 'sample #': 1, acc: 'Accounting', name: 'Vendor K', amount: 1400, date: D(1, 9) }]);
    expect(r.settle![0].opening).toBe(30000);
    expect(r.settle![0].openingSource).toBe('inferred');
    expect(r.explain).toMatch(/inferred: the GL has no Balance column/);
  });
  it('a charge paid by two payments lists both', () => {
    const { b, charge, pay } = cardGL();
    pay(D(1, 2), 300); charge(D(1, 9), 'Vendor K', 1400); pay(D(2, 4), 1000); pay(D(3, 4), 400);
    const [r] = runCard(b.rows, [{ 'sample #': 1, acc: 'Accounting', name: 'Vendor K', amount: 1400, date: D(1, 9) }]);
    expect(r.settle![0].pays.map(p => p.amt)).toEqual([100000, 40000]);
  });
  it('a charge cleared by a refund (not a bank payment) is flagged for review', () => {
    const { b, charge, pay, card } = cardGL();
    pay(D(1, 2), 300); charge(D(1, 9), 'Vendor K', 1400);
    card('Credit Card Credit', D(1, 15), 'Vendor K', 'Accounting', 1400);
    const [r] = runCard(b.rows, [{ 'sample #': 1, acc: 'Accounting', name: 'Vendor K', amount: 1400, date: D(1, 9) }]);
    expect(r.status).toBe('Needs Review');
    expect(r.explain).toMatch(/cleared by a card credit that is not a bank payment/);
  });
  it('a charge not yet paid when the GL ends is noted, not an error', () => {
    const { b, charge, pay } = cardGL();
    pay(D(1, 2), 300); charge(D(1, 9), 'Vendor K', 1400);
    const [r] = runCard(b.rows, [{ 'sample #': 1, acc: 'Accounting', name: 'Vendor K', amount: 1400, date: D(1, 9) }]);
    expect(r.status).toBe('Matched');
    expect(r.explain).toMatch(/1,400.00 of this card charge was not yet paid/);
  });
  it('the sample account may be the GL account with a longer name ("Professional Fees - Accounting")', () => {
    const { b, charge, pay } = cardGL();
    pay(D(1, 2), 300); charge(D(1, 9), 'Vendor K', 1400); pay(D(2, 4), 1400);
    const [r] = runCard(b.rows, [{ 'sample #': 1, acc: 'Professional Fees - Accounting', name: 'Vendor K', amount: 1400, date: D(1, 9) }]);
    expect(r.status).toBe('Matched');
    expect(r.explain).toMatch(/matched to the GL account "Accounting"/);
  });
});

describe('statement evidence', () => {
  const st = (lines: [number, number, number][]) => ({ name: 's.pdf', digits: ['1111'], per: [2025, 1, 2025, 3], ocr: false,
    rows: lines.map(([m, d, amt]) => ({ page: 1, sec: 'Deposits and additions', md: [m, d], yr: 2025, amt, dir: 'credit', desc: '' })) }) as never;
  const bank = (row: number, day: number, amt: number, type = 'Deposit') => ({ row, day, amt, acct: BANK.toLowerCase(), type }) as never;
  const day = (m: number, d: number) => Math.floor(Date.UTC(2025, m - 1, d) / 864e5);
  it('a line more than 10 days from the GL date is not evidence', () => {
    const s = searchLine([st([[2, 20, 50000]])], bank(5, day(1, 10), 50000), new Map());
    expect(s.hit).toBeNull();
    expect(s.far).toBe(41);
  });
  it('checks may clear up to 60 days later', () => {
    expect(searchLine([st([[2, 20, 50000]])], bank(5, day(1, 10), -50000, 'Check'), new Map()).far).toBeNull();
  });
  it('a line used for one GL row is not reused for another, but is shared by the same GL row', () => {
    const S = [st([[1, 10, 50000]])], taken = new Map();
    const first = searchLine(S, bank(5, day(1, 10), 50000), taken);
    taken.set(first.hit!.row, 5);
    expect(searchLine(S, bank(5, day(1, 10), 50000), taken).hit).not.toBeNull();
    const other = searchLine(S, bank(9, day(1, 10), 50000), taken);
    expect(other.hit).toBeNull();
    expect(other.takenBy).toEqual([5]);
  });
});
