// Messages between the page and the engine worker.
import type { Validation } from '../engine/validate';
import type { TraceConfig, TraceResult } from '../engine/types';

export type WorkerAsk =
  | { op: 'validate'; gl: ArrayBuffer; sm: ArrayBuffer; tb: ArrayBuffer }
  | { op: 'trace'; cfg: TraceConfig };
export type WorkerRequest = WorkerAsk & { id: number };

export type WorkerReply =
  | { id: number; ok: true; V: Validation; glRows: number }
  | { id: number; ok: true; res: TraceResult[] }
  | { id: number; ok: false; error: string };
