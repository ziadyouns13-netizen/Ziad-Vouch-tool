// Shared types of the tracing engine. Amounts are always integer cents; dates are day numbers (days since 1970-01-01, UTC).

export type Role = 'ar' | 'uf' | 'ap' | 'bank' | 'card';
export type Roles = Record<Role, Set<string>>;
export const ROLE_KEYS: Role[] = ['ar', 'uf', 'ap', 'bank', 'card'];
export const emptyRoles = (): Roles => ({ ar: new Set(), uf: new Set(), ap: new Set(), bank: new Set(), card: new Set() });

export type Cell = string | number | boolean | Date | null | undefined;

/** A row read from the GL or the samples sheet: the recognised columns plus the 1-based Excel row number. */
export interface SheetRow {
  _row: number;
  [column: string]: Cell;
}

/** A GL row prepared for matching. */
export interface GlRow {
  row: number;
  type: string;
  day: number;
  num: string;
  name: string;
  memo: Cell;
  acct: string;
  split: string;
  /** cents, debit-positive after sign normalisation */
  amt: number;
  /** normalised document number */
  n_: string;
  /** normalised customer / vendor name */
  m_: string;
  /** account name, lower case */
  a_: string;
  /** Split resolved to a GL account (lower case), or null */
  s_: string | null;
  /** normalised type */
  t_: string;
  /** set when the sign was reversed (natural-sign GL) */
  flip?: 1;
  /** running balance printed in the GL (cents, natural sign as exported), when the GL has a Balance column */
  bal?: number | null;
}

/** How a card charge was paid off: the card payments (and credits) that cleared it, oldest balance first. */
export interface CardSettlement {
  /** card account (lower case) */
  card: string;
  pays: { card: GlRow; bank: GlRow | null; amt: number }[];
  /** part of the charge not yet paid when the GL ends (cents) */
  unpaid: number;
  /** opening balance owed on the card (cents, positive = owed) */
  opening: number;
  openingSource: 'balance' | 'inferred';
  /** last GL date of the card account */
  lastDay: number;
}

export type SampleMode = 'rev' | 'exp';

export interface TraceConfig {
  mt: SampleMode;
  roles: Roles;
  /** Bill type */
  bt: string;
  /** Bill payment type */
  bpt: string;
  /** Invoice type */
  it: string;
  /** Payment type */
  pt: string;
}

/** I = information, M = multiple possible matches, R = needs review, E = error / missing step */
export type FlagLevel = 'I' | 'M' | 'R' | 'E';
export type LegFlag = [FlagLevel, string, number];

export type Status = 'Matched' | 'Partially Matched' | 'Multiple Possible Matches' | 'Needs Review' | 'Unmatched';
export type Confidence = 'High' | 'Medium' | 'Low' | 'None';
export type PathKind = 'rev' | 'revbank' | 'revuf' | 'ap' | 'ap2' | 'dir';

/** A document (invoice or bill) built from one or more GL rows. */
export interface Doc {
  n_: string;
  num: string;
  row: number;
  day: number;
  tot: number;
  rows: number[];
  rem: number;
  al: Allocation[];
}

/** A payment candidate for allocation (amount positive, in cents). */
export interface Pay {
  p: GlRow;
  amt: number;
  rem: number;
}

export interface Allocation {
  pay: GlRow;
  doc: Doc;
  amt: number;
  basis: string;
  cands: number;
  set?: string[] | null;
  amb?: boolean;
  approx: boolean;
}

export interface AllocationResult {
  docs: Doc[];
  allocs: Allocation[];
  unal: Pay[];
  pays: Pay[];
}

export interface DepositMatch {
  dep: GlRow;
  comp: GlRow[];
  multi: boolean;
  approx: boolean;
  alt: number;
  /** exact-amount deposit booked under another name ('other') or no name ('blank') */
  nameDiff: 'blank' | 'other' | null;
  /** linked by an identical memo (e.g. QuickBooks Payments "Payment ID 0470") */
  memo: boolean;
}

/** One payment leg: from the AR/AP payment to the bank or card. */
export interface Leg {
  p: GlRow;
  fl: LegFlag[];
  ok: boolean;
  rows: number[];
  route: number;
  missing?: string;
  bank?: GlRow;
  card?: boolean;
  up?: GlRow;
  dep?: GlRow;
  comp?: GlRow[];
}

export interface ResultLeg extends Leg {
  alloc: number;
  payAlloc: number;
  basis: string;
}

/** Statement evidence attached after tracing (see evidence/). */
export interface Evidence {
  status: string;
  /** GL bank/card row this evidence is for */
  glRow?: number;
  /** "2025-02-04  8,725.05" of the GL bank row */
  gl?: string;
  /** what this line evidences ("Card charge", "Card payment from the bank"); default "Payment k of n" */
  label?: string;
  st?: string;
  page?: number;
  date?: string;
  amt?: number;
  desc?: string;
  url?: string;
  w?: number;
  h?: number;
}

export interface TraceResult {
  id: string;
  num: string;
  nm: string;
  n_: string;
  m_: string;
  lines: SheetRow[];
  flags: string[];
  lv: Set<FlagLevel>;
  ok: boolean;
  path: PathKind;
  crit: string[];
  rows: Set<number>;
  pen: number;
  allocated: number;
  remaining: number | null;
  legs: ResultLeg[];
  inv: GlRow[];
  total?: number;
  doc?: Doc;
  allocs?: Allocation[];
  arp?: GlRow;
  up?: GlRow;
  dep?: GlRow;
  comp?: GlRow[];
  bank?: GlRow;
  srow?: GlRow;
  card?: boolean;
  nf?: 1;
  missing?: string;
  route?: number;
  delegate?: 'ap';
  // set by finish()
  status: Status;
  unm: number;
  score: number;
  conf: Confidence;
  explain: string;
  rowsTxt: string;
  /** card charges of this sample and how the card balance was paid from the bank */
  settle?: (CardSettlement & { charge: GlRow })[];
  /** evidence summary (first bank row; status covers all of them) */
  ev?: Evidence;
  /** evidence for every bank/card row of the sample (one per payment), in payment order */
  evs?: Evidence[];
}

/** trace() returns the results plus the accounts whose sign was reversed. */
export type TraceOutput = TraceResult[] & { flipped: string[] };
