/** Removes a picture's background and builds the finished cut-out. */

import { createAsset } from '../core/assets';
import type { ImageAsset } from '../core/assets';
import { toBlob } from '../core/encode';
import { applyMatte, findMatte } from '../imaging/client';
import type { Progress } from '../imaging/client';
import type { CutMethod } from '../imaging/imaging.worker';
import { blobToMatte, clearCanvas, matteToBlob, pixelsToCanvas, readPixels, sizeWithin } from '../imaging/pixels';
import type { Cutout } from '../types';
import type { Matte } from './matte';
import { visibleBox } from './matte';

/** 20 cm at 300 dpi. Keeps the memory a cut-out needs within what a shop computer has to spare. */
export const CUT_SIDE = 2400;
const MODEL_SIDE = 1024;

export const cutSize = (asset: ImageAsset) => sizeWithin(asset, CUT_SIDE);

export async function removeBackground(asset: ImageAsset, method: CutMethod, backdrop: string | null, onProgress?: Progress): Promise<Cutout> {
  const { width, height } = cutSize(asset);
  const pixels = await readPixels(asset, width, height);
  let clear = 0;
  for (let i = 3; i < pixels.data.length; i += 4) if (pixels.data[i] < 10) clear++;
  if (clear > width * height * 0.01) {
    // Already cut out by whoever made it: nothing could do better than its own outline.
    const own = Float32Array.from({ length: width * height }, (_, i) => pixels.data[i * 4 + 3] / 255);
    return buildCutout(asset, own, 'drawing', backdrop);
  }
  const small = await readPixels(asset, MODEL_SIDE, MODEL_SIDE);
  const found = await findMatte(pixels, small, method, onProgress);
  return buildCutout(asset, found.matte, found.method, backdrop);
}

export async function buildCutout(asset: ImageAsset, matte: Matte, method: Cutout['method'], backdrop: string | null): Promise<Cutout> {
  const { width, height } = cutSize(asset);
  const cut = await applyMatte(await readPixels(asset, width, height), matte);
  const box = visibleBox(cut);
  if (!box) throw new EmptyCutout();
  const canvas = pixelsToCanvas(cut);
  let result: Blob;
  if (backdrop) {
    // The frame stays as it was, as an ID photo needs.
    const [page, ctx] = clearCanvas(width, height);
    ctx.fillStyle = backdrop;
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(canvas, 0, 0);
    result = await toBlob(page, 'image/jpeg', 0.95);
  } else {
    // Nothing but the subject, so that its size on paper is its true size.
    const [page, ctx] = clearCanvas(box.width, box.height);
    ctx.drawImage(canvas, -box.x, -box.y);
    result = await toBlob(page, 'image/png');
  }
  const cutout = { matte: await matteToBlob(matte, width, height), method, backdrop, result: await createAsset(result) };
  recent = { cutout, canvas };
  return cutout;
}

/** The last cut-out built, so that showing it does not mean working it out twice. */
let recent: { cutout: Cutout; canvas: HTMLCanvasElement } | null = null;

/** The subject in its full frame with clean edges, for touching up. */
export async function openCutout(asset: ImageAsset, cutout: Cutout): Promise<{ matte: Matte; canvas: HTMLCanvasElement }> {
  const { matte, width, height } = await blobToMatte(cutout.matte);
  if (recent?.cutout === cutout) return { matte, canvas: recent.canvas };
  return { matte, canvas: pixelsToCanvas(await applyMatte(await readPixels(asset, width, height), matte)) };
}

export class EmptyCutout extends Error {
  constructor() {
    super('Nothing would be left of this picture');
  }
}
