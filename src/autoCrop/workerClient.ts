/** Promise wrapper around the detection worker. One worker is created on demand and reused. */

import type { DetectRequest, DetectResponse } from './detect.worker';
import type { QuadMatch, QuadSearchOptions, Raster } from './quadSearch';
import type { Quad } from './geometry';

const TIMEOUT_MS = 10_000;

interface Pending {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function fail(reason: string): void {
  worker?.terminate();
  worker = null;
  for (const { reject, timer } of pending.values()) {
    clearTimeout(timer);
    reject(new Error(reason));
  }
  pending.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./detect.worker.ts', import.meta.url), { type: 'module' });
  worker.onerror = (e) => fail(e.message || 'Detection worker crashed');
  worker.onmessage = ({ data }: MessageEvent<DetectResponse>) => {
    const job = pending.get(data.id);
    if (!job) return;
    pending.delete(data.id);
    clearTimeout(job.timer);
    if ('error' in data) job.reject(new Error(data.error));
    else job.resolve(data.result);
  };
  return worker;
}

type RequestBody = DetectRequest extends infer R ? (R extends unknown ? Omit<R, 'id'> : never) : never;

function send<T>(body: RequestBody): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => fail('Detection timed out'), TIMEOUT_MS);
    pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
    getWorker().postMessage({ ...body, id }, [body.raster.data.buffer]);
  });
}

export const findQuadAsync = (raster: Raster, options: QuadSearchOptions) =>
  send<QuadMatch | null>({ kind: 'find', raster, options });

export const refineQuadAsync = (raster: Raster, quad: Quad, reach: number, peel: boolean) =>
  send<Quad>({ kind: 'refine', raster, quad, reach, peel });
