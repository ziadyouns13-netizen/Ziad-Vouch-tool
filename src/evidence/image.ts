// Page images: OCR of scanned pages (with skew correction) and highlighted screenshots of statement lines.
import type { OcrFn, PdfPage, Statement, StatementLine, TextItem } from './statement';

export type MakeCanvas = (w: number, h: number) => HTMLCanvasElement;
export const makeCanvas: MakeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctx2d = (c: HTMLCanvasElement) => c.getContext('2d')!;

/** Estimates the skew of a scanned page (radians, -3° to +3°) from the dark pixels of a 600-px wide copy. */
export function estimateSkew(cv: HTMLCanvasElement, mk: MakeCanvas): number {
  const W = 600, H = Math.round(cv.height * (W / cv.width)), s = mk(W, H), c = ctx2d(s);
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.drawImage(cv, 0, 0, W, H);
  const d = c.getImageData(0, 0, W, H).data, xs: number[] = [], ys: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 < 140) { xs.push(x); ys.push(y); } }
  let best = 0, bestScore = -1;
  for (let a = -3; a <= 3.001; a += 0.1) {
    const t = Math.tan((a * Math.PI) / 180), h = new Int32Array(H * 2 + W * 2);
    for (let k = 0; k < xs.length; k++) h[Math.round(ys[k] - xs[k] * t) + W]++;
    let q = 0;
    for (let k = 0; k < h.length; k++) q += h[k] * h[k];
    if (q > bestScore) { bestScore = q; best = a; }
  }
  return (best * Math.PI) / 180;
}

/** Rotates a page image by -angle (no-op for tiny angles). */
export function straighten(cv: HTMLCanvasElement, a: number, mk: MakeCanvas): HTMLCanvasElement {
  if (Math.abs(a) < 0.0026) return cv;
  const o = mk(cv.width, cv.height), c = ctx2d(o);
  c.fillStyle = '#fff'; c.fillRect(0, 0, o.width, o.height);
  c.translate(o.width / 2, o.height / 2); c.rotate(-a); c.drawImage(cv, -cv.width / 2, -cv.height / 2); c.setTransform(1, 0, 0, 1, 0, 0);
  return o;
}

export interface OcrWord { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }
/** Builds the OCR function used by parseStatement: render at 3x, straighten, recognise, convert boxes back to PDF points. */
export const makeOcr = (recognise: (c: HTMLCanvasElement) => Promise<OcrWord[]>, mk: MakeCanvas): OcrFn => async (pg: PdfPage, p: number, st: Statement): Promise<TextItem[]> => {
  const S = 3, vp = pg.getViewport({ scale: S }), cv = mk(Math.ceil(vp.width), Math.ceil(vp.height)), cx = ctx2d(cv);
  cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
  await pg.render({ canvasContext: cx, viewport: vp }).promise;
  const a = estimateSkew(cv, mk);
  (st.skew = st.skew || {})[p] = a;
  const words = await recognise(straighten(cv, a, mk));
  return words.filter(w => w.text && w.text.trim()).map(w => {
    const h = (w.bbox.y1 - w.bbox.y0) / S;
    return { s: w.text.trim(), x: w.bbox.x0 / S, y: w.bbox.y1 / S - 0.2 * h, w: (w.bbox.x1 - w.bbox.x0) / S, h };
  });
};

export interface Shot { url: string; w: number; h: number }
/** Screenshot of a statement line with 2 lines above and below, the line highlighted with a yellow bar. */
export async function screenshot(st: Statement, row: StatementLine, mk: MakeCanvas): Promise<Shot> {
  const pg = await st.pdf.getPage(row.page), S = 2.6, vp = pg.getViewport({ scale: S });
  const c0 = mk(Math.ceil(vp.width), Math.ceil(vp.height)), x0 = ctx2d(c0);
  x0.fillStyle = '#fff'; x0.fillRect(0, 0, c0.width, c0.height);
  await pg.render({ canvasContext: x0, viewport: vp }).promise;
  const cv = straighten(c0, (st.skew && st.skew[row.page]) || 0, mk), cx = ctx2d(cv);
  const rs = st.rows.filter(r => r.page === row.page), i = rs.indexOf(row), around = rs.slice(Math.max(0, i - 2), i + 3);
  const ay = row.ay == null ? row.ly : row.ay, yt = Math.min(row.top, ay - 0.8 * row.fh), yb = Math.max(row.top + row.h, ay + 0.26 * row.fh);
  cx.globalCompositeOperation = 'multiply'; cx.fillStyle = '#ffee00';
  cx.fillRect(row.x0 * S - 4, yt * S - 2, (Math.max(row.x1, row.ax1) - row.x0) * S + 8, (yb - yt) * S + 4);
  cx.globalCompositeOperation = 'source-over';
  const X0 = Math.max(0, Math.min(...around.map(r => r.x0)) * S - 10), X1 = Math.min(cv.width, Math.max(...around.map(r => r.x1)) * S + 10);
  const Y0 = Math.max(0, around[0].top * S - 8), Y1 = Math.min(cv.height, around[around.length - 1].bottom * S + 10);
  const o = mk(Math.ceil(X1 - X0), Math.ceil(Y1 - Y0));
  ctx2d(o).drawImage(cv, X0, Y0, X1 - X0, Y1 - Y0, 0, 0, X1 - X0, Y1 - Y0);
  return { url: o.toDataURL('image/png'), w: o.width, h: o.height };
}
