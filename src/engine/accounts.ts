// Accounts: trial balance roles, tying TB names to GL accounts, resolving Split names, and GL sign convention.
import type { WorkBook } from 'xlsx';
import { emptyRoles, type Cell, type GlRow, type Role, type Roles, type SheetRow } from './types';
import { CARD_RX, bucket, dayNumber, last4, lower, normName, normNum, normType, stripAcctNo, toCents } from './util';

const ROLE_LABEL: Record<Role, string> = { bank: 'bank', card: 'credit card', ar: 'AR', uf: 'Undeposited Funds', ap: 'AP' };
/** "3 AR, 0 Undeposited Funds, ..." in the given order (default: the order of the roles object). */
export const roleSummary = (roles: Roles, order: Role[] = Object.keys(roles) as Role[]): string =>
  order.map(k => roles[k].size + ' ' + ROLE_LABEL[k]).join(', ');

export interface TrialBalance {
  roles: Roles;
  /** number of account names read */
  n: number;
  /** default names added because no leadsheet was recognised for AR / UF / AP */
  defs: Set<string>;
  sum: string;
  note: string;
  tie?: TieResult;
  /** GL accounts whose sign is reversed for matching (natural-sign GL) */
  flipped?: string[];
}

/** Role of an account from its leadsheet wording (column A) and its own name. */
/** Contra accounts and provisions are never AR, whatever leadsheet they sit under. */
const NOT_AR_NAME = /allowance|doubtful|bad debt|provision|impairment/;
/** Receivable leadsheets that are not trade receivables ("Other receivable, net", "Due from shareholders"...). */
const OTHER_RECEIVABLE = /\bother\b|related|employee|staff|shareholder|director|loan|tax|vat|interest/;
const TRADE_AR_NAME = /accounts receivable|a\/r\b|trade (receivable|debtor)|\bdebtors?\b/;
/** Liabilities often grouped under an "Accounts payable" leadsheet that are not trade payables. */
const NOT_AP_NAME = /accru|liabilit|deposit|payroll|interest|tax|revenue|loan|deferred|wages|salar/;
const TRADE_AP_NAME = /accounts payable|a\/p\b|trade (payable|creditor)|\bcreditors?\b/;

export function roleOf(leadsheet: string, name: string): Role | null {
  const L = leadsheet.toLowerCase();
  let k: Role | null =
    /undeposited/.test(L) || /undeposited/.test(name) ? 'uf'
      : /payable|creditor/.test(L) && /account|trade|creditor/.test(L) ? 'ap'
        : /receivable|debtor/.test(L) ? 'ar'
          : /card/.test(L) ? 'card'
            : /cash|bank/.test(L) ? 'bank'
              : null;
  if (k === 'ap' && CARD_RX.test(name)) k = 'card'; // credit cards are often grouped under "Accounts payable"
  if (k === 'ap' && NOT_AP_NAME.test(name) && !TRADE_AP_NAME.test(name)) k = null;
  if (k === 'ar' && (NOT_AR_NAME.test(name) || (OTHER_RECEIVABLE.test(L) && !TRADE_AR_NAME.test(name)))) k = null;
  return k;
}

/** Reads the trial balance: column A = leadsheet (carried down), column B and further = GL account names. */
export function readTrialBalance(wb: WorkBook): TrialBalance {
  const roles = emptyRoles();
  let n = 0;
  wb.SheetNames.forEach(sn => {
    let ls = '';
    XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[sn], { header: 1, raw: true, defval: null }).forEach(r => {
      if (r[0] != null && String(r[0]).trim()) ls = String(r[0]).trim();
      if (!ls) return;
      r.slice(1).forEach(v => {
        if (typeof v !== 'string' || !v.trim()) return;
        n++;
        const x = lower(v), k = roleOf(ls, x);
        if (k) roles[k].add(x);
      });
    });
  });
  const dflt: Partial<Record<Role, string>> = { ar: 'accounts receivable', uf: 'undeposited funds', ap: 'accounts payable' };
  const miss: string[] = [], defs = new Set<string>();
  for (const k of Object.keys(dflt) as Role[]) if (!roles[k].size) { roles[k].add(dflt[k]!); defs.add(dflt[k]!); miss.push(k.toUpperCase()); }
  return { roles, n, defs, sum: roleSummary(roles, ['bank', 'card', 'ar', 'uf', 'ap']), note: miss.length ? 'No ' + miss.join('/') + ' leadsheet recognised: default account name used' : '' };
}

export interface TieLog { tb: string; role: Role; gl: string[]; method: string }
export interface TieResult { roles: Roles; log: TieLog[]; bad: string[]; tot: number }

/** Ties each TB account name to GL account names, from the strictest rule to the loosest. */
export function tieAccounts(roles: Roles, glNames: string[]): TieResult {
  const idx = glNames.map(n => ({ n, a: normName(n), b: normName(stripAcctNo(n)), l: normName(String(n).split(':').pop()), d: last4(n) }));
  type G = (typeof idx)[number];
  const out = emptyRoles(), log: TieLog[] = [], bad: string[] = [];
  let tot = 0;
  for (const k of Object.keys(roles) as Role[]) roles[k].forEach(t => {
    tot++;
    const a = normName(t), b = normName(stripAcctNo(t)), l = normName(String(t).split(':').pop()), d = last4(t);
    // [method, test, must be unique]
    const steps: [string, (g: G) => boolean, boolean][] = [
      ['exact', g => g.a === a, false],
      ['same name without the account number', g => !!b && (g.b === b || g.a === b || g.b === a), false],
      ['sub-account name', g => !!l && (g.l === l || g.a === l || g.l === a), false],
      ['same last 4 digits', g => !!d && g.d === d && (k === 'bank' || k === 'card'), true],
      ['name contained in the other', g => a.length >= 6 && g.a.length >= 6 && (g.a.includes(a) || a.includes(g.a)), true],
    ];
    for (const [method, test, uniq] of steps) {
      const c = idx.filter(test);
      if (c.length && (!uniq || c.length === 1)) { c.forEach(g => out[k].add(lower(g.n))); log.push({ tb: t, role: k, gl: c.map(g => g.n), method }); return; }
    }
    bad.push(t);
  });
  return { roles: out, log, bad, tot };
}

/**
 * Account key used to match a full path with the account name:
 * "1121 Cash:Bank Checking:Primary Checking (1234)" and "1121 Primary Checking (1234)" both give "1121|primary checking 1234".
 */
export const acctKey = (s: Cell): string => {
  const p = String(s == null ? '' : s).split(':'), m = /^\s*(\d[\d.\-]*)\s/.exec(p[0]);
  return (m ? m[1] : '') + '|' + normName(stripAcctNo(p[p.length - 1]));
};
export type Resolver = (s: Cell) => string | null;
/** Resolves a name (account or Split) to one of the given GL account names (lower case), or null. */
export function makeResolver(names: string[]): Resolver {
  const exact = new Set<string>(), byKey = new Map<string, string | null>();
  names.forEach(n => {
    const a = lower(n);
    if (!a) return;
    exact.add(a);
    const k = acctKey(n);
    byKey.set(k, byKey.has(k) && byKey.get(k) !== a ? null : a); // ambiguous key -> null
  });
  return s => { const a = lower(s); if (!a) return null; if (exact.has(a)) return a; return byKey.get(acctKey(s)) || null; };
}

/** Converts GL sheet rows into GlRow objects (rows without a valid date or amount are dropped). */
export function prepRows(glRows: SheetRow[]): { R: GlRow[]; resolve: Resolver } {
  const R = glRows.map(r => ({
    row: r._row, type: String(r.type == null ? '' : r.type).trim(), day: dayNumber(r.date),
    num: r.num == null ? '' : String(r.num).trim(), name: String(r.name == null ? '' : r.name).trim(), memo: r.memo || '',
    acct: String(r.account == null ? '' : r.account).trim(), split: String(r.split == null ? '' : r.split).trim(), amt: toCents(r.amount),
    bal: r.balance == null || r.balance === '' ? null : toCents(r.balance),
  })).filter((r): r is typeof r & { day: number; amt: number } => r.day != null && r.amt != null) as GlRow[];
  const resolve = makeResolver([...new Set(R.map(r => r.acct))]);
  R.forEach(r => { r.n_ = normNum(r.num); r.m_ = normName(r.name); r.a_ = lower(r.acct); r.s_ = resolve(r.split); r.t_ = normType(r.type); });
  return { R, resolve };
}

export interface Polarity { pol: Map<string, number>; flipped: string[]; pairs: number }
/**
 * Sign convention. Debit/credit exports show the two sides of a transaction with opposite signs.
 * Natural-sign exports (QuickBooks Online) show income, liability and equity rows positive when credited,
 * so a deposit shows +815.03 in the bank AND +815.03 in revenue. Paired rows (A split B, B split A, same
 * day / type / name / amount) reveal each account's polarity, starting from bank, AR and UF (assets, debit-positive).
 */
export function glPolarity(R: GlRow[], roles: Roles): Polarity {
  const key = (r: GlRow) => r.day + '|' + r.t_ + '|' + r.m_ + '|' + Math.abs(r.amt);
  const idx = new Map<string, GlRow[]>();
  R.forEach(r => bucket(idx, key(r)).push(r));
  const votes = new Map<string, { s: number; o: number }>();
  R.forEach(r => {
    if (!r.s_ || r.s_ === r.a_ || !r.amt) return;
    const q = (idx.get(key(r)) || []).find(x => x.a_ === r.s_ && x.s_ === r.a_);
    if (!q) return;
    const k = r.a_ < q.a_ ? r.a_ + '\n' + q.a_ : q.a_ + '\n' + r.a_, v = votes.get(k) || { s: 0, o: 0 };
    if (Math.sign(r.amt) === Math.sign(q.amt)) v.s++; else v.o++;
    votes.set(k, v);
  });
  // edge: [other account, relation (-1 = opposite polarity, 1 = same), weight]
  const adj = new Map<string, [string, number, number][]>();
  votes.forEach((v, k) => {
    const [a, b] = k.split('\n'), rel = v.s > v.o ? -1 : 1, w = v.s + v.o;
    ([[a, b], [b, a]] as const).forEach(([x, y]) => bucket(adj, x).push([y, rel, w]));
  });
  adj.forEach(l => l.sort((p, q) => q[2] - p[2]));
  const pol = new Map<string, number>(), queue: string[] = [];
  (['bank', 'ar', 'uf'] as Role[]).forEach(k => roles[k].forEach(a => { if (!pol.has(a)) { pol.set(a, 1); queue.push(a); } }));
  while (queue.length) {
    const a = queue.shift()!;
    (adj.get(a) || []).forEach(([b, rel]) => { if (!pol.has(b)) { pol.set(b, pol.get(a)! * rel); queue.push(b); } });
  }
  const flipped = [...pol].filter(([, p]) => p < 0).map(([a]) => a);
  return { pol, flipped, pairs: [...votes.values()].reduce((t, v) => t + v.s + v.o, 0) };
}

/**
 * Parent accounts of tied bank accounts ("1100 Cash" above "1121 Primary Checking") can also hold cash postings.
 * QuickBooks Online writes the path as "1121 Cash and Cash Equivalents:Bank Checking Accounts:Primary Checking (1234)",
 * so each parent segment is matched by its name without the account number.
 */
export function parentBankAccounts(gl: SheetRow[], glNames: string[], roles: Roles): Set<string> {
  const resolve = makeResolver(glNames), byName = new Map<string, string | null>(), par = new Set<string>();
  glNames.forEach(n => { const k = normName(stripAcctNo(n)); if (k) byName.set(k, byName.has(k) ? null : lower(n)); });
  gl.forEach(r => {
    const s = r.split == null ? '' : String(r.split);
    if (!s.includes(':')) return;
    const a = resolve(s);
    if (!a || !roles.bank.has(a)) return;
    const p = s.split(':');
    for (let i = 0; i < p.length - 1; i++) {
      const q = resolve(p[i]) || byName.get(normName(stripAcctNo(p[i])));
      if (q && !Object.values(roles).some(x => x.has(q))) par.add(q);
    }
  });
  return par;
}
