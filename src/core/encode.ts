/** Resizes and compresses a finished crop to a JPEG that respects the user's limits. */

import type { ResizeCompressConfig } from '../types';
import type { Size } from '../autoCrop/geometry';
import { newCanvas } from './renderCrop';

const DEFAULT_QUALITY = 0.92;
const MIN_QUALITY = 0.45;
const MIN_LONG_SIDE = 64;

export interface Encoded extends Size {
  blob: Blob;
}

export function targetSize({ width, height }: Size, config: ResizeCompressConfig): Size {
  const { maxWidth, maxHeight, maintainAspectRatio } = config;
  if (maintainAspectRatio) {
    const scale = Math.min(1, (maxWidth ?? Infinity) / width, (maxHeight ?? Infinity) / height);
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
  }
  return { width: Math.min(width, maxWidth ?? width), height: Math.min(height, maxHeight ?? height) };
}

export function toBlob(canvas: HTMLCanvasElement, type = 'image/jpeg', quality = DEFAULT_QUALITY): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('This image is too large to encode'))), type, quality);
  });
}

function resized(source: HTMLCanvasElement, { width, height }: Size): HTMLCanvasElement {
  if (source.width === width && source.height === height) return source;
  const [canvas, ctx] = newCanvas(width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

/** The best JPEG within `limit` bytes at this size, or null if even low quality is too big. */
async function fitQuality(canvas: HTMLCanvasElement, limit: number): Promise<Blob | null> {
  const best = await toBlob(canvas, 'image/jpeg', 0.95);
  if (best.size <= limit) return best;
  let fitting = await toBlob(canvas, 'image/jpeg', MIN_QUALITY);
  if (fitting.size > limit) return null;
  let lo = MIN_QUALITY;
  let hi = 0.95;
  while (hi - lo > 0.015) {
    const mid = (lo + hi) / 2;
    const blob = await toBlob(canvas, 'image/jpeg', mid);
    if (blob.size <= limit) {
      fitting = blob;
      lo = mid;
    } else hi = mid;
  }
  return fitting;
}

export async function encode(source: HTMLCanvasElement, config: ResizeCompressConfig): Promise<Encoded> {
  let size = targetSize(source, config);
  let canvas = resized(source, size);
  const limit = config.maxSizeBytes;
  if (!limit) return { blob: await toBlob(canvas), ...size };

  // Past a point, fewer pixels look better than harsher compression, and always reach the limit.
  for (;;) {
    const blob = await fitQuality(canvas, limit);
    if (blob) return { blob, ...size };
    if (Math.max(size.width, size.height) <= MIN_LONG_SIDE) {
      throw new Error(`Cannot get this image under ${formatBytes(limit)}`);
    }
    size = { width: Math.max(1, Math.round(size.width * 0.85)), height: Math.max(1, Math.round(size.height * 0.85)) };
    canvas = resized(source, size);
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
