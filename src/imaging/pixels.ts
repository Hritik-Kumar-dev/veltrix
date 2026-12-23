/** Moves pictures between image files and raw pixels. */

import { loadImage } from '../autoCrop/imageView';
import type { Matte } from '../background/matte';
import { createAsset } from '../core/assets';
import type { ImageAsset } from '../core/assets';
import { toBlob } from '../core/encode';
import type { Pixels } from '../enhance/color';

/** A canvas that starts out see-through. */
export function clearCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('The browser ran out of memory for this image');
  ctx.imageSmoothingQuality = 'high';
  return [canvas, ctx];
}

/** Size of a picture when its longer side is at most `maxSide`. */
export function sizeWithin({ width, height }: { width: number; height: number }, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function readPixels(asset: ImageAsset, width: number, height: number, backdrop?: string): Promise<Pixels> {
  const [canvas, ctx] = clearCanvas(width, height);
  if (backdrop) {
    ctx.fillStyle = backdrop;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(await loadImage(asset.url), 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, data: data as Uint8ClampedArray };
}

export function pixelsToCanvas({ width, height, data }: Pixels): HTMLCanvasElement {
  const [canvas, ctx] = clearCanvas(width, height);
  ctx.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  return canvas;
}

const hasClearParts = ({ data }: Pixels): boolean => {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  return false;
};

/** PNG when any of it is see-through, otherwise a JPEG, which is many times smaller. */
export async function pixelsToAsset(pixels: Pixels): Promise<ImageAsset> {
  const canvas = pixelsToCanvas(pixels);
  return createAsset(hasClearParts(pixels) ? await toBlob(canvas, 'image/png') : await toBlob(canvas, 'image/jpeg', 0.95));
}

/** Stored as a grey picture: a PNG of one is small, and unlike an alpha channel nothing can alter its values. */
export async function matteToBlob(matte: Matte, width: number, height: number): Promise<Blob> {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < matte.length; i++) {
    data.fill(Math.round(matte[i] * 255), i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255;
  }
  return toBlob(pixelsToCanvas({ width, height, data }), 'image/png');
}

export async function blobToMatte(blob: Blob): Promise<{ matte: Matte; width: number; height: number }> {
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
  const { width, height } = bitmap;
  const [, ctx] = clearCanvas(width, height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, width, height);
  return { matte: Float32Array.from({ length: width * height }, (_, i) => data[i * 4] / 255), width, height };
}
