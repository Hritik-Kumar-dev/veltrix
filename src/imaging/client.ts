/** Main-thread side of the imaging worker: one job at a time, and all its memory given back when idle. */

import type { ColorSettings, Pixels } from '../enhance/color';
import type { Matte } from '../background/matte';
import { DownloadError } from './modelFile';
import type { CutMethod, ImagingRequest, ImagingResponse, MatteResult } from './imaging.worker';

export type Progress = (stage: 'download' | 'work', share: number) => void;
type Body = ImagingRequest extends infer R ? (R extends unknown ? Omit<R, 'id'> : never) : never;

/** A loaded model holds up to a gigabyte. Long enough to go on to the next picture, short enough to not be in the way. */
const IDLE_MS = 20_000;

let worker: Worker | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<unknown> = Promise.resolve();
let nextId = 1;

function stop(): void {
  worker?.terminate();
  worker = null;
}

function send<T>(body: Body, move: Transferable[], onProgress?: Progress): Promise<T> {
  const job = queue.then(() => new Promise<T>((resolve, reject) => {
    clearTimeout(idle);
    worker ??= new Worker(new URL('./imaging.worker.ts', import.meta.url), { type: 'module' });
    const id = nextId++;
    const finish = () => { idle = setTimeout(stop, IDLE_MS); };
    worker.onerror = (e) => {
      // Usually out of memory: only a new worker gives it back.
      stop();
      reject(new Error(e.message || 'Image processing stopped'));
    };
    worker.onmessage = ({ data }: MessageEvent<ImagingResponse>) => {
      if (data.id !== id) return;
      if ('stage' in data) onProgress?.(data.stage, data.share);
      else if ('error' in data) {
        stop();
        reject(data.download ? new DownloadError(data.error) : new Error(data.error));
      } else {
        finish();
        resolve(data.result as T);
      }
    };
    worker.postMessage({ ...body, id }, move);
  }));
  queue = job.catch(() => undefined);
  return job;
}

export const findMatte = (pixels: Pixels, small: Pixels, method: CutMethod, onProgress?: Progress) =>
  send<MatteResult>({ kind: 'matte', pixels, small, method }, [pixels.data.buffer, small.data.buffer], onProgress);

export const applyMatte = (pixels: Pixels, matte: Matte) =>
  send<Pixels>({ kind: 'cutOut', pixels, matte }, [pixels.data.buffer]);

export const enhancePixels = (pixels: Pixels, color: ColorSettings, enlarge: boolean, onProgress?: Progress) =>
  send<Pixels>({ kind: 'enhance', pixels, color, enlarge }, [pixels.data.buffer], onProgress);
