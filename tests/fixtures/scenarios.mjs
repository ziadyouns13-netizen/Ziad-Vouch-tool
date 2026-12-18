// Shared test scenarios. Used by tests/golden/capture.mjs (old engine) and by the Vitest suite (new engine),
// so both engines are fed exactly the same inputs.
import * as XLSXns from 'xlsx';
import fs from 'node:fs';
// plain Node gives the CommonJS module as `default`; Vite gives the named exports directly
const XLSX = XLSXns.default && XLSXns.default.utils ? XLSXns.default : XLSXns;
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// ---------- synthetic GL (from the legacy tcore.js) ----------
export function syntheticGL() {
  const D = (m, d) => new Date(Date.UTC(2025, m - 1, d, 0, 0, 0)); let row = 1; const GL = [];
  const g = (type, dt, num, name, account, split, amount) => GL.push({ _row: ++row, type, date: dt, num, name, account, split, amount, memo: '' });
  const BANK = 'Bank A -1111', CARD = 'Visa 2222', AR = 'Accounts Receivable', UF = 'Undeposited Funds', AP = 'Accounts Payable';
  const invoice = (num, name, dt, amt) => { g('Invoice', dt, num, name, AR, 'Sales', amt); g('Invoice', dt, num, name, 'Sales', AR, -amt); };
  const payUF = (name, dt, amt) => { g('Payment', dt, '', name, UF, AR, amt); g('Payment', dt, '', name, AR, UF, -amt); };
  const depMulti = (dt, total) => { g('Deposit', dt, '', '-MULTIPLE-', UF, BANK, -total); g('Deposit', dt, '', '', BANK, '-SPLIT-', total); };
  const depOne = (name, dt, total) => { g('Deposit', dt, '', name, UF, BANK, -total); g('Deposit', dt, '', '', BANK, '-SPLIT-', total); };
  const bill = (num, name, dt, amt, exp = 'Supplies') => { g('Bill', dt, num, name, exp, AP, amt); g('Bill', dt, num, name, AP, exp, -amt); };
  const billPay = (num, name, dt, amt) => { g('Bill Pmt -Check', dt, num, name, AP, BANK, amt); g('Bill Pmt -Check', dt, num, name, BANK, AP, -amt); };
  invoice('I100', 'Cust One', D(1, 5), 1000); payUF('Cust One', D(1, 20), 1000); payUF('Cust Nine', D(1, 20), 500); depMulti(D(1, 22), 1500);
  invoice('I200', 'Cust Two', D(1, 6), 400); g('Payment', D(1, 18), '', 'Cust Two', AR, BANK, -400); g('Payment', D(1, 18), '', 'Cust Two', BANK, AR, 400);
  g('Sales Receipt', D(2, 3), 'SR300', 'Cust Three', 'Sales', UF, -250); g('Sales Receipt', D(2, 3), 'SR300', 'Cust Three', UF, 'Sales', 250); depOne('Cust Three', D(2, 5), 250);
  g('Sales Receipt', D(2, 4), 'SR400', 'Cust Four', 'Sales', BANK, -80); g('Sales Receipt', D(2, 4), 'SR400', 'Cust Four', BANK, 'Sales', 80);
  bill('B500', 'Vend One', D(2, 10), 600); billPay('7001', 'Vend One', D(2, 20), 600);
  g('Check', D(2, 11), '8001', 'Vend Two', 'Supplies', BANK, 90); g('Check', D(2, 11), '8001', 'Vend Two', BANK, 'Supplies', -90);
  g('Credit Card Charge', D(2, 12), 'CC1', 'Vend Three', 'Supplies', CARD, 45); g('Credit Card Charge', D(2, 12), 'CC1', 'Vend Three', CARD, 'Supplies', -45);
  bill('B800', 'Vend Four', D(3, 1), 300); g('Check', D(3, 10), '9001', 'Vend Four', AP, BANK, 300); g('Check', D(3, 10), '9001', 'Vend Four', BANK, AP, -300);
  invoice('I600', 'Cust Five', D(3, 2), 1000); payUF('Cust Five', D(3, 10), 400); depOne('Cust Five', D(3, 12), 400); payUF('Cust Five', D(3, 25), 600); depOne('Cust Five', D(3, 27), 600);
  invoice('I700', 'Cust Six', D(3, 3), 300); invoice('I701', 'Cust Six', D(3, 4), 700); payUF('Cust Six', D(3, 15), 1000); depOne('Cust Six', D(3, 17), 1000);
  invoice('I800', 'Cust Seven', D(3, 5), 1000); payUF('Cust Seven', D(3, 16), 400); depOne('Cust Seven', D(3, 18), 400);
  bill('B900', 'Vend Five', D(3, 6), 1000); billPay('7101', 'Vend Five', D(3, 20), 300); billPay('7102', 'Vend Five', D(3, 28), 700);
  bill('B901', 'Vend Six', D(3, 7), 200); bill('B902', 'Vend Six', D(3, 8), 300); billPay('7201', 'Vend Six', D(3, 21), 500);
  invoice('I900', 'Cust Eight', D(2, 1), 100); invoice('I900', 'Cust Eight', D(3, 1), 150); payUF('Cust Eight', D(2, 10), 100); depOne('Cust Eight', D(2, 12), 100);
  invoice('I1001', 'Cust Ten', D(1, 1), 200); invoice('I1002', 'Cust Ten', D(1, 2), 200); payUF('Cust Ten', D(1, 10), 200); depOne('Cust Ten', D(1, 12), 200);
  g('Check', D(4, 1), '8101', 'Vend Seven', 'Supplies', BANK, 120); g('Check', D(4, 1), '8101', 'Vend Seven', BANK, 'Supplies', -100);
  invoice('I1100', 'Cust Eleven', D(4, 2), 100); payUF('Cust Eleven', D(4, 10), 100.03); depOne('Cust Eleven', D(4, 12), 100.03);
  g('Check', D(4, 5), '8200', 'Vend Eight', 'Supplies', BANK, 60); g('Check', D(4, 5), '8200', 'Vend Eight', BANK, 'Supplies', -60);
  invoice('I1200', 'Cust Twelve', D(4, 3), 75); payUF('Cust Twelve', D(4, 9), 75);
  invoice('I1300', 'Cust Thirteen', D(5, 1), 500); payUF('Cust Thirteen', D(5, 10), 500); depOne('Cust Thirteen', new Date(Date.UTC(2025, 8, 7)), 500);
  invoice('I1400', 'Cust Fourteen', D(6, 1), 640); payUF('Cust Fourteen', D(6, 10), 640); depOne('Cust Fourteen', D(6, 7), 640);
  invoice('I1500', 'Cust Fifteen', D(5, 2), 321); payUF('Cust Fifteen', D(5, 12), 321); payUF('Cust Sixteen', D(5, 13), 179); depMulti(new Date(Date.UTC(2025, 6, 26)), 500);
  const lc = s => s.toLowerCase();
  const roles = { ar: [lc(AR)], uf: [lc(UF)], ap: [lc(AP)], bank: [lc(BANK)], card: [lc(CARD)] };
  return { GL, roles };
}

const S = (id, num, name, extra) => Object.assign({ 'sample #': id, num, name }, extra || {});

// [label, mode, samples, expectations per result]
export const SYNTHETIC_CASES = [
  ['Route 1 invoice>AR>UF>bank', 'rev', [S(1, 'I100', 'Cust One')], [{ route: 1, status: 'Matched', ok: true }]],
  ['Route 2 invoice>AR>bank', 'rev', [S(2, 'I200', 'Cust Two')], [{ route: 2, status: 'Matched', ok: true }]],
  ['Route 3 direct revenue>UF>bank', 'rev', [S(3, 'SR300', 'Cust Three', { acc: 'Sales', amount: 250 })], [{ route: 3, status: 'Matched', ok: true }]],
  ['Route 4 direct revenue>bank', 'rev', [S(4, 'SR400', 'Cust Four', { acc: 'Sales', amount: 80 })], [{ route: 4, status: 'Matched', ok: true }]],
  ['Route 5 bill>AP>bill payment>bank', 'exp', [S(5, 'B500', 'Vend One')], [{ route: 5, status: 'Matched', ok: true }]],
  ['Route 6 direct expense>bank', 'exp', [S(6, '8001', 'Vend Two', { acc: 'Supplies', amount: 90 })], [{ route: 6, status: 'Matched', ok: true }]],
  ['Route 7 direct expense>credit card', 'exp', [S(7, 'CC1', 'Vend Three', { acc: 'Supplies', amount: 45 })], [{ route: 7, status: 'Matched', ok: true, card: true }]],
  ['Route 8 bill>AP>other payment entry>bank', 'exp', [S(8, 'B800', 'Vend Four')], [{ route: 8, status: 'Matched', ok: true }]],
  ['Multiple payments settle one invoice', 'rev', [S(9, 'I600', 'Cust Five')], [{ status: 'Matched', legs: 2, remaining: 0, allocated: 1000 }]],
  ['One payment settles 2 invoices', 'rev', [S(10, 'I700', 'Cust Six'), S(11, 'I701', 'Cust Six')], [{ status: 'Matched', legs: 1, allocated: 300 }, { status: 'Matched', allocated: 700 }]],
  ['Partially paid invoice', 'rev', [S(12, 'I800', 'Cust Seven')], [{ status: 'Partially Matched', remaining: 600, allocated: 400 }]],
  ['Multiple payments settle one bill', 'exp', [S(13, 'B900', 'Vend Five')], [{ status: 'Matched', legs: 2, remaining: 0 }]],
  ['One payment settles 2 bills', 'exp', [S(14, 'B901', 'Vend Six'), S(15, 'B902', 'Vend Six')], [{ status: 'Matched', legs: 1 }, { status: 'Matched' }]],
  ['Duplicate invoice numbers', 'rev', [S(16, 'I900', 'Cust Eight')], [{ status: 'Multiple Possible Matches' }]],
  ['Two open invoices same amount', 'rev', [S(17, 'I1001', 'Cust Ten'), S(18, 'I1002', 'Cust Ten')], [{ status: 'Multiple Possible Matches' }, { status: 'Unmatched' }]],
  ['Unbalanced transaction', 'exp', [S(19, '8101', 'Vend Seven', { acc: 'Supplies', amount: 120 })], [{ status: 'Needs Review' }]],
  ['Approximate amount => no match', 'rev', [S(20, 'I1100', 'Cust Eleven')], [{ status: 'Unmatched' }]],
  ['Payment without deposit', 'rev', [S(22, 'I1200', 'Cust Twelve')], [{ status: 'Partially Matched' }]],
  ['Not found', 'rev', [S(23, 'NOPE', 'Nobody')], [{ status: 'Unmatched' }]],
  ['i-0100 vs I100 should NOT match', 'rev', [S(24, 'i-0100', 'cust  one')], [{ status: 'Unmatched' }]],
  ['i100 / CUST-ONE matches', 'rev', [S(25, 'i100', 'CUST-ONE')], [{ status: 'Matched', route: 1 }]],
  ['Same number, wrong customer', 'rev', [S(26, 'I100', 'Cust Two')], [{ status: 'Unmatched' }]],
  ['Deposit 120 days after payment', 'rev', [S(30, 'I1300', 'Cust Thirteen')], [{ status: 'Matched', ok: true }]],
  ['Deposit dated before payment', 'rev', [S(31, 'I1400', 'Cust Fourteen')], [{ status: 'Needs Review', ok: true }]],
  ['Multi-payment deposit 75 days later', 'rev', [S(32, 'I1500', 'Cust Fifteen')], [{ status: 'Needs Review', ok: true }]],
];

// ---------- validation workbooks (from the legacy tval.js / ttie.js) ----------
const wbOf = (aoa, name) => { const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet(aoa), name || 'S'); return w; };
export function validationCases() {
  const tb = wbOf([['Leadsheet', 'Account'], ['Cash and cash equivalents', 'Bank A'], ['Accounts receivable', 'Accounts Receivable'], ['Undeposited funds', 'Undeposited Funds'], ['Accounts payable', 'Accounts Payable'], ['Credit card', 'Visa 1']]);
  const smOK = wbOf([['Sample No.', 'Number', 'Customer'], [1, 'I100', 'Cust One']]);
  const gl1 = wbOf([['Transaction Type', 'Txn Date', 'Number', 'Customer', 'GL Account', 'Offset Account', 'Transaction Amount', 'Description', 'Amount'],
    ['Invoice', new Date(Date.UTC(2025, 0, 5)), 'I100', 'Cust One', 'Accounts Receivable', 'Sales', '1,000.00', 'x', 5],
    ['Invoice', new Date(Date.UTC(2025, 0, 5)), 'I100', 'Cust One', 'Sales', 'Accounts Receivable', '(1,000.00)', 'x', 5],
    ['Payment', 'not a date', '', 'Cust One', 'Bank A', 'AR', 'abc', '', 0],
    ['', '', '', '', 'Total Sales', '', '1000', '', '']]);
  const glOK = wbOf([['Type', 'Date', 'Num', 'Name', 'Account', 'Split', 'Amount'], ['Invoice', new Date(Date.UTC(2025, 0, 5)), 'I100', 'Cust One', 'Accounts Receivable', 'Sales', 1000]]);
  const D = new Date(Date.UTC(2025, 0, 5));
  const glNames = ['Pittsfield Coop Retail -1549', 'Operating Checking', 'Chase Visa 4321', 'Accounts Receivable (A/R)', 'Undeposited Funds', 'Accounts Payable', 'Savings 7788', 'Petty Cash', 'Sales'];
  const glT = wbOf([['Type', 'Date', 'Num', 'Name', 'Account', 'Split', 'Amount'], ...glNames.map((a, i) => ['Invoice', D, 'N' + i, 'X', a, '', 10])]);
  const smT = wbOf([['Sample #', 'Num', 'Name'], [1, 'N0', 'X']]);
  const tbT = wbOf([['Leadsheet', 'Account'],
    ['Cash and cash equivalents', 'Pittsfield Coop Retail - 1549'], ['', '1000 Operating Checking'], ['', 'Banking:Savings 7788'], ['', 'Cash Petty'], ['', 'Mystery Bank'],
    ['Credit Card', 'Visa x4321'], ['Accounts receivable', 'Accounts Receivable'], ['Undeposited funds', 'Undeposited Funds'], ['Accounts payable', 'Accounts Payable']]);
  return [
    ['alt headers, text amounts, bad date', { gl: gl1, sm: smOK, tb }],
    ['missing mandatory columns', { gl: wbOf([['Type', 'Date', 'Num', 'Name'], ['Invoice', new Date(Date.UTC(2025, 0, 1)), '1', 'x']]), sm: wbOf([['Sample #', 'Account'], [1, 'Sales']]), tb }],
    ['empty worksheets', { gl: wbOf([[]]), sm: wbOf([[]]), tb: wbOf([[]]) }],
    ['TB account not in GL', { gl: glOK, sm: smOK, tb: wbOf([['Accounts receivable', 'Accounts Receivable'], ['Cash', 'Bank Not In GL']]) }],
    ['TB with no bank leadsheet', { gl: glOK, sm: smOK, tb: wbOf([['Revenue', 'Sales']]) }],
    ['samples without Sample # and empty Num', { gl: glOK, sm: wbOf([['Num', 'Name'], ['I100', 'Cust One'], ['', 'Cust One']]), tb }],
    ['TB tie rules', { gl: glT, sm: smT, tb: tbT }],
    ['no bank tied', { gl: glT, sm: smT, tb: wbOf([['Cash', 'Totally Different Bank'], ['Accounts receivable', 'Accounts Receivable']]) }],
  ];
}

// ---------- real client data (testing data/<case>/...; never commit or share) ----------
// Each case folder holds "General ledgar", "Samples", "Trail Balance" (one .xlsx each) and optionally "Bank" (PDFs).
const CASE_DIRS = { gl: 'General ledgar', sm: 'Samples', tb: 'Trail Balance' };
const firstXlsx = dir => { if (!fs.existsSync(dir)) return null; const f = fs.readdirSync(dir).filter(n => /\.xlsx?$/i.test(n) && !n.startsWith('~$')).sort()[0]; return f ? path.join(dir, f) : null; };
/** Names of the case folders that have all three workbooks, e.g. ["case 1", "case 2"]. */
export function realCases() {
  const base = path.join(ROOT, 'testing data');
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base).filter(n => fs.statSync(path.join(base, n)).isDirectory() && Object.values(CASE_DIRS).every(d => firstXlsx(path.join(base, n, d)))).sort();
}
export function realWorkbooks(caseName) {
  const p = d => firstXlsx(path.join(ROOT, 'testing data', caseName, d));
  const rd = f => XLSX.read(fs.readFileSync(f), { type: 'buffer', cellDates: true });
  return { gl: rd(p(CASE_DIRS.gl)), sm: rd(p(CASE_DIRS.sm)), tb: rd(p(CASE_DIRS.tb)) };
}
/** Expense when the samples' type column looks like bills / expenses / checks, else revenue (same rule as the page). */
export function caseMode(V) {
  let rev = 0, exp = 0;
  V.sm.forEach(r => { const t = String(r.type || ''); if (/bill|expense|check|cheque|credit card|purchase|vendor/i.test(t)) exp++; else if (/invoice|payment|sales receipt|deposit|credit memo|refund receipt/i.test(t)) rev++; });
  return exp > rev ? 'exp' : 'rev';
}

// Samples built from real GL documents, to exercise the invoice and bill routes
export function realDocSamples(V, nl) {
  const isA = k => r => V.tb.roles[k].has(nl(r.account));
  const mk = rows => rows.map((r, i) => ({ _row: i + 2, 'sample #': i + 1, num: r.num, name: r.name }));
  return {
    invoices: mk(V.gl.filter(r => r.type === 'Invoice' && isA('ar')(r) && r.num).slice(0, 40)),
    bills: mk(V.gl.filter(r => r.type === 'Bill' && isA('ap')(r) && r.num).slice(0, 40)),
  };
}

export const BASE_CFG = { it: 'Invoice', pt: 'Payment', bt: 'Bill', bpt: 'Bill Pmt -Check' };

/**
 * Snapshot of one real case. api = { validate, trace, buildBook, lower } of the engine under test.
 * Runs the case's own samples (mode detected from their type), plus up to 40 real invoices (revenue routes)
 * and 40 real bills (expense routes) of the GL used as extra samples.
 */
export function snapCase(api, caseName) {
  const V = api.validate(realWorkbooks(caseName));
  const out = { validation: snapValidation(V) };
  if (V.E.length) return out;
  const cfg = mt => ({ mt, ...BASE_CFG, roles: V.tb.roles }), mode = caseMode(V), smp = realDocSamples(V, api.lower);
  const samples = api.trace(V.gl, V.sm, cfg(mode));
  return Object.assign(out, {
    mode, samples: samples.map(snapResult),
    invoices: api.trace(V.gl, smp.invoices, cfg('rev')).map(snapResult),
    bills: api.trace(V.gl, smp.bills, cfg('exp')).map(snapResult),
    book: snapBook(api.buildBook(samples)),
  });
}

// ---------- stable, comparable snapshots of engine output ----------
const rowRef = r => (r ? r.row : null);
const iso = v => (v instanceof Date ? v.toISOString() : v);
export function snapResult(r) {
  return {
    id: String(r.id), num: r.num, nm: r.nm, status: r.status, route: r.route, conf: r.conf, score: r.score, ok: r.ok, card: !!r.card,
    path: r.path, total: r.total ?? null, allocated: r.allocated, remaining: r.remaining, unm: r.unm, explain: r.explain, missing: r.missing || '',
    rowsTxt: r.rowsTxt, crit: [...r.crit], flags: [...r.flags],
    bank: rowRef(r.bank), arp: rowRef(r.arp), up: rowRef(r.up), dep: rowRef(r.dep), comp: (r.comp || []).map(rowRef), inv: (r.inv || []).map(rowRef),
    bankAmt: r.bank ? r.bank.amt : null,
    legs: (r.legs || []).map(L => ({ p: L.p.row, ok: L.ok, alloc: L.alloc, payAlloc: L.payAlloc, basis: L.basis, missing: L.missing || '', route: L.route, bank: rowRef(L.bank), up: rowRef(L.up), dep: rowRef(L.dep) })),
  };
}
export function snapValidation(V) {
  return {
    E: V.E, W: V.W, I: V.I, glRows: V.gl.length, sm: V.sm.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, iso(v)]))),
    roles: V.tb ? Object.fromEntries(Object.entries(V.tb.roles).map(([k, v]) => [k, [...v].sort()])) : null,
    flipped: V.tb && V.tb.flipped ? [...V.tb.flipped] : [],
  };
}
export const sheetsOf = wb => Object.fromEntries(wb.SheetNames.map(sn => [sn, XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: null }).map(r => r.map(c => (c && typeof c === 'object' && 'f' in c ? c : c)))]));
export function snapBook(wb) {
  return Object.fromEntries(wb.SheetNames.map(sn => {
    const s = wb.Sheets[sn], cells = {};
    Object.keys(s).filter(k => k[0] !== '!').sort().forEach(k => { const c = s[k]; cells[k] = c.f ? '=' + c.f : c.v; });
    return [sn, { cols: (s['!cols'] || []).map(c => c.wch), cells }];
  }));
}
