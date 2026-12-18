// File validation: reads the three workbooks and reports errors (block tracing), warnings and information.
import type { WorkBook } from 'xlsx';
import type { Cell, Role, SheetRow } from './types';
import { GL_ALIASES, SAMPLE_ALIASES, readRows, scanHeaders } from './headers';
import { glPolarity, parentBankAccounts, prepRows, readTrialBalance, roleSummary, tieAccounts, type TrialBalance } from './accounts';
import { dayNumber, lower, normName, normNum, parseAmount } from './util';

export interface Workbooks { gl: WorkBook; sm: WorkBook; tb: WorkBook }
export interface Validation {
  E: string[];
  W: string[];
  I: string[];
  gl: SheetRow[];
  sm: SheetRow[];
  tb: TrialBalance | null;
}

const isEmptySheet = (a: Cell[][]) => a.every(r => !r || r.every(v => v == null));
const blank = (v: Cell) => v == null || String(v).trim() === '';
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Revenue or expense, from the samples' Transaction Type column (most rows decide); null when there is no type
 * or it does not tell (e.g. only journal entries).
 */
export function sampleMode(sm: SheetRow[]): 'rev' | 'exp' | null {
  let rev = 0, exp = 0;
  sm.forEach(r => {
    const t = String(r.type == null ? '' : r.type);
    if (/bill|expense|check|cheque|credit card|purchase|vendor/i.test(t)) exp++;
    else if (/invoice|payment|sales receipt|deposit|credit memo|refund receipt/i.test(t)) rev++;
  });
  return exp > rev ? 'exp' : rev > exp ? 'rev' : null;
}

export function validate(wbs: Workbooks): Validation {
  const E: string[] = [], W: string[] = [], I: string[] = [];
  let gl: SheetRow[] = [], sm: SheetRow[] = [], tb: TrialBalance | null = null;
  const seen = new Set<string>(), glNames: string[] = [];

  // ---- General Ledger ----
  try {
    const b = scanHeaders(wbs.gl, GL_ALIASES);
    if (!b || isEmptySheet(b.a)) E.push('General Ledger: the worksheet is empty.');
    else {
      const miss = ['type', 'date', 'account', 'amount'].filter(k => !(k in b.hm));
      if (miss.length) E.push('General Ledger: missing mandatory column(s): ' + miss.join(', ') + '. Headers found: ' + (b.a[b.i] || []).filter(Boolean).join(', '));
      ['num', 'name', 'split'].filter(k => !(k in b.hm)).forEach(k => W.push('General Ledger: recommended column "' + k + '" not found, so matching will be weaker.'));
      if (b.dups.length) W.push('General Ledger: duplicate headers (the first one is used): ' + b.dups.join(', '));
      if (!miss.length) {
        gl = readRows(wbs.gl, ['type', 'date', 'account', 'amount'], 'gl');
        const badDate: number[] = [], badAmt: number[] = [];
        let textAmts = 0;
        gl.forEach(r => {
          const hasType = r.type != null && String(r.type).trim() !== '';
          if (!hasType && (r.date == null || r.date === '')) return; // totals / headings
          if (dayNumber(r.date) == null) badDate.push(r._row);
          if (typeof r.amount === 'string') { if (parseAmount(r.amount) == null) badAmt.push(r._row); else textAmts++; }
          else if (r.amount == null) badAmt.push(r._row);
        });
        if (badDate.length) W.push('General Ledger: ' + badDate.length + ' row(s) with an invalid date are excluded from tracing (e.g. rows ' + badDate.slice(0, 5).join(', ') + ').');
        if (badAmt.length) W.push('General Ledger: ' + badAmt.length + ' row(s) with a missing or unreadable amount are excluded (e.g. rows ' + badAmt.slice(0, 5).join(', ') + ').');
        if (textAmts) W.push('General Ledger: ' + textAmts + ' amount(s) were stored as text and have been converted to numbers.');
        // "Total for ..." subtotal lines (QuickBooks) are not accounts
        gl.forEach(r => {
          if (!r.account || /^total for\b/i.test(String(r.account).trim())) return;
          if (!seen.has(lower(r.account))) { seen.add(lower(r.account)); glNames.push(String(r.account).trim()); }
        });
        I.push('General Ledger: ' + gl.length + ' rows read from sheet "' + b.sn + '".');
      }
    }
  } catch (e) { E.push('General Ledger: ' + msg(e)); }

  // ---- Samples ----
  try {
    const b = scanHeaders(wbs.sm, SAMPLE_ALIASES);
    if (!b || isEmptySheet(b.a)) E.push('Samples: the worksheet is empty.');
    else {
      const miss = ['num', 'name'].filter(k => !(k in b.hm));
      if (miss.length) E.push('Samples: missing mandatory column(s): ' + miss.join(', ') + '. Headers found: ' + (b.a[b.i] || []).filter(Boolean).join(', '));
      if (!('sample #' in b.hm)) W.push('Samples: no "Sample #" column: each row is treated as its own sample.');
      ['acc', 'date', 'amount'].filter(k => !(k in b.hm)).forEach(k => W.push('Samples: column "' + k + '" not found (only needed for samples booked directly, without an invoice or bill).'));
      if (b.dups.length) W.push('Samples: duplicate headers (the first one is used): ' + b.dups.join(', '));
      if (!miss.length) {
        sm = readRows(wbs.sm, ['num', 'name'], 'sm');
        if (!('sample #' in b.hm)) sm.forEach((r, i) => { r['sample #'] = i + 1; });
        // Date and Transaction Type columns swapped (dates under "Transaction Type", type names under "Date")
        const isDate = (v: Cell) => v != null && v !== '' && dayNumber(v) != null;
        const filled = sm.filter(r => !blank(r.date) || !blank(r.type));
        if (filled.length && filled.filter(r => isDate(r.type) && !isDate(r.date)).length > filled.length / 2) {
          sm.forEach(r => { if (isDate(r.type) && !isDate(r.date)) { const t = r.type; r.type = r.date; r.date = t; } });
          W.push('Samples: the "Date" and "Transaction Type" columns hold each other\'s values (dates under Transaction Type). They were swapped back for tracing; please correct the samples file.');
        }
        // a direct sample (no invoice/bill) can have no Num, as long as Acc and Amount are given
        const bad = sm.filter(r => blank(r.name) || (blank(r.num) && (blank(r.acc) || blank(r.amount))));
        if (bad.length) W.push('Samples: ' + bad.length + ' row(s) have an empty Name, or an empty Num without Acc and Amount, and cannot be matched (rows ' + bad.slice(0, 5).map(r => r._row).join(', ') + ').');
        const docsPerSample: Record<string, Set<string>> = {};
        sm.forEach(r => { const k = String(r['sample #']); (docsPerSample[k] = docsPerSample[k] || new Set()).add(normNum(r.num) + '|' + normName(r.name)); });
        const mixed = Object.keys(docsPerSample).filter(k => docsPerSample[k].size > 1);
        if (mixed.length) W.push('Samples: sample # ' + mixed.slice(0, 5).join(', ') + ' contains lines for different documents; each document is traced and reported separately.');
        if (!sm.length) E.push('Samples: no sample rows found.'); else I.push('Samples: ' + sm.length + ' line(s) read.');
      }
    }
  } catch (e) { E.push('Samples: ' + msg(e)); }

  // ---- Trial balance ----
  try {
    tb = readTrialBalance(wbs.tb);
    if (!tb.n) E.push('Trial balance: no account names found. Put the leadsheet in column A and the GL account names in column B (and further columns).');
    else {
      if (!tb.roles.bank.size) E.push('Trial balance: no bank/cash accounts found. Put the bank account names next to the cash leadsheet.');
      if (tb.note) W.push('Trial balance: ' + tb.note + '.');
      if (glNames.length) {
        const T = tieAccounts(tb.roles, glNames), defs = tb.defs;
        T.bad = T.bad.filter(x => !defs.has(lower(x))); // default names we added ourselves are not reported
        T.tot -= [...defs].filter(x => !T.log.some(l => lower(l.tb) === x)).length;
        tb.roles = T.roles; tb.tie = T;
        const ok = T.tot - T.bad.length;
        const parents = parentBankAccounts(gl, glNames, T.roles);
        if (parents.size) {
          parents.forEach(q => T.roles.bank.add(q));
          I.push('Parent account(s) of the bank accounts are also treated as bank, because postings can be made to them: ' + [...parents].join('; ') + '.');
        }
        I.push('Trial balance tied to the GL: ' + ok + ' of ' + T.tot + ' account name(s) matched (' + roleSummary(T.roles) + ').');
        const loose = T.log.filter(x => x.method !== 'exact');
        if (loose.length) I.push('Matched by a looser rule (please glance at these): ' + loose.slice(0, 6).map(x => '"' + x.tb + '" → "' + x.gl.join(' / ') + '" (' + x.method + ')').join('; ') + (loose.length > 6 ? '; and ' + (loose.length - 6) + ' more' : '') + '.');
        if (T.bad.length) W.push('Trial balance: ' + T.bad.length + ' account name(s) could not be tied to any GL account and are ignored: ' + T.bad.slice(0, 8).join('; ') + (T.bad.length > 8 ? '...' : '') + '. Check their spelling against the GL.');
        if (!T.roles.bank.size) E.push('Trial balance: none of the bank/cash accounts could be tied to an account in the GL. Check that the account names in the trial balance (column B) match the GL.');
        else {
          const P = glPolarity(prepRows(gl).R, T.roles);
          tb.flipped = P.flipped;
          if (P.flipped.length) I.push('General Ledger amounts use natural signs (income, liability and equity rows are positive when credited). For matching, ' + P.flipped.length + ' account(s) are converted to debit-positive / credit-negative, e.g. ' + P.flipped.slice(0, 4).join('; ') + (P.flipped.length > 4 ? '...' : '') + '.');
        }
      }
      if (!glNames.length) I.push('Trial balance accounts read: ' + tb.sum + '.');
    }
  } catch (e) { E.push('Trial balance: ' + msg(e)); }

  return { E, W, I, gl, sm, tb };
}

export type { Role };
