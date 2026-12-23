/// <reference lib="webworker" />
/** Runs the image models off the main thread. Pictures are handled here, on this device, and nowhere else. */

import * as ort from 'onnxruntime-web/wasm';
import threadUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { cutOut, edgeRadius, keyOut, plainBackdrop, refineMatte } from '../background/matte.ts';
import type { Matte } from '../background/matte.ts';
import { bleed, copyAlpha } from './alpha.ts';
import { correct, measureLevels } from '../enhance/color.ts';
import type { ColorSettings, Pixels } from '../enhance/color.ts';
import { CUTOUT_MODEL, DownloadError, UPSCALE_MODELS, fetchModel, loadModelFile } from './modelFile.ts';
import { isDrawing, upscale } from './upscale.ts';

/** auto: by colour on a plain background, by model on anything else. */
export type CutMethod = 'auto' | 'photo' | 'drawing';

export type ImagingRequest =
  /** `small` is the picture squeezed to MODEL_SIDE square, for the model. */
  | { id: number; kind: 'matte'; pixels: Pixels; small: Pixels; method: CutMethod }
  | { id: number; kind: 'cutOut'; pixels: Pixels; matte: Matte }
  | { id: number; kind: 'enhance'; pixels: Pixels; color: ColorSettings; enlarge: boolean };

export interface MatteResult { matte: Matte; method: 'photo' | 'drawing' }

export type ImagingResponse =
  | { id: number; stage: 'download' | 'work'; share: number }
  | { id: number; result: Pixels | MatteResult }
  | { id: number; error: string; download: boolean };

const MODEL_SIDE = 1024;

// Helper threads load the `mjs` file. Left out, they would load this worker, which takes over their messages.
ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: threadUrl };
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, Math.floor(navigator.hardwareConcurrency / 2))) : 1;
ort.env.logLevel = 'error';

// The arena keeps every buffer it ever needed. Without it, memory falls back between pictures.
const options: ort.InferenceSession.SessionOptions = {
  executionProviders: ['wasm'], graphOptimizationLevel: 'all', enableCpuMemArena: false, enableMemPattern: false,
};

/** One model in memory at a time. */
let loaded: { name: string; session: ort.InferenceSession } | null = null;

async function session(name: string, file: () => Promise<Uint8Array>): Promise<ort.InferenceSession> {
  if (loaded?.name === name) return loaded.session;
  await loaded?.session.release();
  loaded = null;
  const model = await file();
  const made = await ort.InferenceSession.create(model, options);
  loaded = { name, session: made };
  return made;
}

async function modelMatte(small: Pixels, report: (stage: 'download' | 'work', share: number) => void): Promise<Matte> {
  const net = await session(CUTOUT_MODEL.name, () => loadModelFile(CUTOUT_MODEL, (share) => report('download', share)));
  report('work', 0);
  const n = MODEL_SIDE * MODEL_SIDE;
  const input = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) input[c * n + i] = small.data[i * 4 + c] / 255 - 0.5;
  const output = await net.run({ [net.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, MODEL_SIDE, MODEL_SIDE]) });
  const raw = output[net.outputNames[0]].data as Float32Array;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < n; i++) { low = Math.min(low, raw[i]); high = Math.max(high, raw[i]); }
  return Float32Array.from(raw.subarray(0, n), (v) => (v - low) / (high - low + 1e-6));
}

async function run(request: ImagingRequest): Promise<Pixels | MatteResult> {
  const report = (stage: 'download' | 'work', share: number) =>
    self.postMessage({ id: request.id, stage, share } satisfies ImagingResponse);
  const { pixels } = request;
  switch (request.kind) {
    case 'matte': {
      const backdrop = request.method === 'photo' ? null : plainBackdrop(pixels);
      if (backdrop) return { matte: keyOut(pixels, backdrop), method: 'drawing' };
      return { matte: refineMatte(await modelMatte(request.small, report), MODEL_SIDE, MODEL_SIDE, pixels), method: 'photo' };
    }
    case 'cutOut':
      cutOut(pixels, request.matte, edgeRadius(pixels) * 3);
      return pixels;
    case 'enhance': {
      const { color, enlarge } = request;
      const levels = measureLevels(pixels);
      let picture = pixels;
      if (enlarge) {
        bleed(pixels);
        const kind = isDrawing(pixels) ? 'drawing' : 'photo';
        const net = await session(kind, () => fetchModel(UPSCALE_MODELS[kind]));
        picture = await upscale(pixels, async (input, width, height) => {
          const output = await net.run({ input: new ort.Tensor('float32', input, [1, 3, height, width]) });
          return output.output.data as Float32Array;
        }, (share) => report('work', share));
        copyAlpha(pixels, picture);
      }
      correct(picture, color, levels, Math.max(1, Math.max(picture.width, picture.height) / 1200));
      return picture;
    }
  }
}

self.onmessage = async ({ data }: MessageEvent<ImagingRequest>) => {
  let response: ImagingResponse;
  const move: Transferable[] = [];
  try {
    const result = await run(data);
    move.push('matte' in result ? result.matte.buffer : result.data.buffer);
    response = { id: data.id, result };
  } catch (err) {
    response = { id: data.id, error: err instanceof Error ? err.message : String(err), download: err instanceof DownloadError };
  }
  self.postMessage(response, move);
};
