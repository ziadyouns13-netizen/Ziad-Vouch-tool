// Final status, unmatched amount, confidence score and explanation of a traced sample.
import type { FlagLevel, SampleMode, Status, TraceResult } from './types';

export const ROUTES = ['', 'Invoice > AR > Undeposited Funds > Bank', 'Invoice > AR > Bank', 'Direct revenue > Undeposited Funds > Bank', 'Direct revenue > Bank', 'Bill > AP > Bill payment > Bank', 'Direct expense > Bank', 'Direct expense > Credit card', 'Bill > AP > other payment entry (check / card) > Bank'];

/** Adds a flag: M = multiple possible matches, R = needs review, E = error, I = information; pen = score penalty. */
export function flag(res: TraceResult, level: FlagLevel, text: string, pen?: number): void {
  res.lv.add(level);
  res.pen += pen || 0;
  res.flags.push((level === 'M' ? 'MULTIPLE: ' : level === 'R' ? 'REVIEW: ' : '') + text);
}
/** Records a matching criterion (once). */
export function criterion(res: TraceResult, text: string): void { if (!res.crit.includes(text)) res.crit.push(text); }

export function finish(res: TraceResult, mt: SampleMode): TraceResult {
  res.inv = res.inv || [];
  if (res.remaining == null) res.remaining = Math.abs(res.total || 0);
  const remaining = res.remaining;
  const legsOk = !res.legs.length || res.legs.every(l => l.ok);
  let s: Status;
  if (res.nf || (!res.ok && res.allocated === 0)) s = 'Unmatched';
  else if (!res.ok || remaining > 0 || !legsOk) s = 'Partially Matched';
  else if (res.lv.has('M')) s = 'Multiple Possible Matches';
  else if (res.lv.has('R')) s = 'Needs Review';
  else s = 'Matched';
  res.status = s;
  const untraced = res.legs.filter(l => !l.ok).reduce((t, l) => t + l.alloc, 0);
  res.unm = s === 'Matched' || s === 'Needs Review' || s === 'Multiple Possible Matches' ? 0 : remaining > 0 ? remaining : untraced || Math.abs(res.total || 0);
  const sc = s === 'Unmatched' ? 0 : Math.max(0, 100 - res.pen - (s === 'Partially Matched' ? 20 : 0));
  res.score = sc;
  res.conf = s === 'Unmatched' ? 'None' : sc >= 90 ? 'High' : sc >= 65 ? 'Medium' : 'Low';
  if (!res.route) {
    const byPath: Record<string, number> = { rev: 1, revbank: 2, revuf: 3, ap: 5, ap2: 8 };
    res.route = byPath[res.path] || (mt === 'rev' ? 4 : res.card ? 7 : 6);
  }
  if (remaining > 0 && !res.missing && res.allocated > 0) res.missing = 'Payment for the remaining balance';
  if (res.nf) res.route = 0;
  res.explain = res.flags.length ? res.flags.join('; ') : s === 'Matched' ? 'All steps traced with exact amounts' : '';
  res.rowsTxt = [...res.rows].sort((a, b) => a - b).join(', ');
  return res;
}
