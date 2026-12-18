// Web Worker: reads the three workbooks, validates them and traces the samples away from the page,
// so a large General Ledger does not freeze the screen. The page only sends file bytes and settings.
import * as XLSXmod from 'xlsx';
import type { WorkBook } from 'xlsx';
import { validate, type Validation } from '../engine/validate';
import { trace } from '../engine/trace';
import type { TraceConfig } from '../engine/types';
import type { WorkerReply, WorkerRequest } from './protocol';

(self as unknown as { XLSX: unknown }).XLSX = XLSXmod; // the engine uses the XLSX global, like on the page

let V: Validation | null = null;
const read = (b: ArrayBuffer): WorkBook => XLSXmod.read(b, { type: 'array', cellDates: true });
const reply = (m: WorkerReply) => (self as unknown as Worker).postMessage(m);

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const q = e.data;
  try {
    if (q.op === 'validate') {
      V = validate({ gl: read(q.gl), sm: read(q.sm), tb: read(q.tb) });
      reply({ id: q.id, ok: true, V: { ...V, gl: [] }, glRows: V.gl.length }); // the GL stays here; the page does not need it
    } else {
      if (!V) throw new Error('Validate the files before tracing.');
      reply({ id: q.id, ok: true, res: trace(V.gl, V.sm, q.cfg as TraceConfig) });
    }
  } catch (err) {
    reply({ id: q.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
