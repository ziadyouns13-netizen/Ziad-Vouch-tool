// Page side of the engine worker: one worker, one request at a time, answers matched by id.
import EngineWorker from './engine.worker?worker&inline';
import type { Validation } from '../engine/validate';
import type { TraceConfig, TraceResult } from '../engine/types';
import type { WorkerAsk, WorkerReply, WorkerRequest } from './protocol';

let w: Worker | null = null, seq = 0;
const waiting = new Map<number, { ok: (m: WorkerReply) => void; no: (e: Error) => void }>();

function worker(): Worker {
  if (w) return w;
  w = new EngineWorker();
  w.onmessage = (e: MessageEvent<WorkerReply>) => { const p = waiting.get(e.data.id); if (p) { waiting.delete(e.data.id); p.ok(e.data); } };
  w.onerror = e => { // a crash (for example out of memory) fails every open request and starts a fresh worker next time
    e.preventDefault();
    const err = new Error('The tracing engine stopped: ' + (e.message || 'unknown error') + '. Try again; if it repeats, the file may be too large for this browser.');
    waiting.forEach(p => p.no(err)); waiting.clear(); w?.terminate(); w = null;
  };
  return w;
}

function ask(q: WorkerAsk, transfer: Transferable[] = []): Promise<WorkerReply> {
  const id = ++seq;
  return new Promise((ok, no) => {
    waiting.set(id, { ok, no });
    worker().postMessage({ ...q, id } as WorkerRequest, transfer);
  }).then(m => { const r = m as WorkerReply; if (!r.ok) throw new Error(r.error); return r; });
}

/** Reads and validates the three workbooks in the worker. The GL rows stay in the worker for tracing. */
export async function validateFiles(gl: File, sm: File, tb: File): Promise<Validation> {
  const [a, b, c] = await Promise.all([gl.arrayBuffer(), sm.arrayBuffer(), tb.arrayBuffer()]);
  const r = await ask({ op: 'validate', gl: a, sm: b, tb: c }, [a, b, c]);
  return (r as { V: Validation }).V;
}

/** Traces the samples of the last validated files. */
export async function traceFiles(cfg: TraceConfig): Promise<TraceResult[]> {
  return (await ask({ op: 'trace', cfg }) as { res: TraceResult[] }).res;
}
