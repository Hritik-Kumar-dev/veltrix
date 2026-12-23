/** Straightened, scaled windows onto a source image, and the way back to its own pixels. */

import { degToRad } from './geometry';
import type { Point, Quad } from './geometry';
import type { Raster } from './quadSearch';

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This image could not be decoded'));
    img.src = src;
  });
}

export interface ViewSpec {
  /** Point of the source image shown at the centre of the view. */
  center: Point;
  /** Clockwise tilt of the content; the view turns it back upright. */
  tilt: number;
  /** Size of the window in source pixels. */
  width: number;
  height: number;
  /** View pixels per source pixel. */
  scale: number;
}

export interface View {
  canvas: HTMLCanvasElement;
  /** View pixels per source pixel. */
  scale: number;
  toSource: (p: Point) => Point;
  fromSource: (p: Point) => Point;
}

export function renderView(img: HTMLImageElement, spec: ViewSpec): View {
  const { center, tilt, scale } = spec;
  const width = Math.max(8, Math.round(spec.width * scale));
  const height = Math.max(8, Math.round(spec.height * scale));
  const rad = degToRad(tilt);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(width / 2, height / 2);
  ctx.scale(scale, scale);
  ctx.rotate(-rad);
  ctx.drawImage(img, -center.x, -center.y);

  return {
    canvas,
    scale,
    toSource: (p) => {
      const x = (p.x - width / 2) / scale;
      const y = (p.y - height / 2) / scale;
      return { x: center.x + x * cos - y * sin, y: center.y + x * sin + y * cos };
    },
    fromSource: (p) => {
      const x = p.x - center.x;
      const y = p.y - center.y;
      return { x: width / 2 + (x * cos + y * sin) * scale, y: height / 2 + (-x * sin + y * cos) * scale };
    },
  };
}

export function readRaster(canvas: HTMLCanvasElement): Raster {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height);
  return { width, height, data };
}

export const mapQuad = (quad: Quad, map: (p: Point) => Point): Quad => quad.map(map) as Quad;

/** The source image's own outline, as seen in a view. */
export function imageOutline(img: HTMLImageElement, view: View): Quad {
  const { naturalWidth: w, naturalHeight: h } = img;
  const corners: Quad = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  const seen = mapQuad(corners, view.fromSource);
  // Start from whichever corner is now top-left: the content may be lying on its side.
  let first = 0;
  for (let i = 1; i < 4; i++) if (seen[i].x + seen[i].y < seen[first].x + seen[first].y) first = i;
  return [0, 1, 2, 3].map((i) => seen[(first + i) % 4]) as Quad;
}
