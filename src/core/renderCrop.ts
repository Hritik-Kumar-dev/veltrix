/** Draws a crop of an image onto a new canvas, flattening perspective where needed. */

import { degToRad, solveHomography } from '../autoCrop/geometry';
import type { Quad, Size } from '../autoCrop/geometry';
import { centroid, cropResult } from './crop';
import type { Crop } from './crop';

/** Beyond this, results only get heavier: it is A4 at over 300 dpi. */
const MAX_SIDE = 4096;

export function newCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) throw new Error('The browser ran out of memory for this image');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // Results are JPEG, which has no transparency: without this, clear areas turn black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return [canvas, ctx];
}

export function renderCrop(img: HTMLImageElement, crop: Crop, maxSide = MAX_SIDE): HTMLCanvasElement {
  const source: Size = { width: img.naturalWidth, height: img.naturalHeight };
  const size = cropResult(crop, source);
  const scale = Math.min(1, Math.min(maxSide, MAX_SIDE) / Math.max(size.width, size.height));
  const width = Math.max(1, Math.round(size.width * scale));
  const height = Math.max(1, Math.round(size.height * scale));
  return crop.free
    ? flatten(img, source, size.corners, width, height, scale)
    : drawTurned(img, crop, width, height, scale);
}

function drawTurned(img: HTMLImageElement, crop: Crop, width: number, height: number, scale: number) {
  const [canvas, ctx] = newCanvas(width, height);
  const c = centroid(crop.corners);
  ctx.translate(width / 2, height / 2);
  ctx.scale(scale, scale);
  ctx.rotate(-degToRad(crop.tilt));
  ctx.drawImage(img, -c.x, -c.y);
  return canvas;
}

function flatten(
  img: HTMLImageElement, source: Size, corners: Quad, width: number, height: number, scale: number,
): HTMLCanvasElement {
  // Take only the part of the source that is needed, already at the scale of the result.
  const pad = 2 / scale;
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const left = Math.max(0, Math.floor(Math.min(...xs) - pad));
  const top = Math.max(0, Math.floor(Math.min(...ys) - pad));
  const right = Math.min(source.width, Math.ceil(Math.max(...xs) + pad));
  const bottom = Math.min(source.height, Math.ceil(Math.max(...ys) + pad));
  const [region, regionCtx] = newCanvas((right - left) * scale, (bottom - top) * scale);
  regionCtx.drawImage(img, left, top, right - left, bottom - top, 0, 0, region.width, region.height);

  const [canvas, ctx] = newCanvas(width, height);
  const kx = region.width / (right - left);
  const ky = region.height / (bottom - top);
  const h = solveHomography(
    [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }],
    corners.map((p) => ({ x: (p.x - left) * kx, y: (p.y - top) * ky })) as Quad,
  );
  if (!h) throw new Error('These corners do not form a usable shape');

  const from = regionCtx.getImageData(0, 0, region.width, region.height);
  const to = ctx.createImageData(width, height);
  sampleBilinear(from, to, h);
  ctx.putImageData(to, 0, 0);
  return canvas;
}

function sampleBilinear(from: ImageData, to: ImageData, h: readonly number[]): void {
  const { width: sw, height: sh, data: src } = from;
  const { width, height, data: out } = to;
  const row = sw * 4;
  const maxX = sw - 1.001;
  const maxY = sh - 1.001;
  for (let y = 0, o = 0; y < height; y++) {
    const cy = y + 0.5;
    let u = h[0] * 0.5 + h[1] * cy + h[2];
    let v = h[3] * 0.5 + h[4] * cy + h[5];
    let w = h[6] * 0.5 + h[7] * cy + h[8];
    for (let x = 0; x < width; x++, o += 4) {
      let sx = u / w - 0.5;
      let sy = v / w - 0.5;
      sx = sx < 0 ? 0 : sx > maxX ? maxX : sx;
      sy = sy < 0 ? 0 : sy > maxY ? maxY : sy;
      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const i = y0 * row + x0 * 4;
      const a = (1 - fx) * (1 - fy);
      const b = fx * (1 - fy);
      const c = (1 - fx) * fy;
      const d = fx * fy;
      out[o] = src[i] * a + src[i + 4] * b + src[i + row] * c + src[i + row + 4] * d;
      out[o + 1] = src[i + 1] * a + src[i + 5] * b + src[i + row + 1] * c + src[i + row + 5] * d;
      out[o + 2] = src[i + 2] * a + src[i + 6] * b + src[i + row + 2] * c + src[i + row + 6] * d;
      out[o + 3] = 255;
      u += h[0];
      v += h[3];
      w += h[6];
    }
  }
}
