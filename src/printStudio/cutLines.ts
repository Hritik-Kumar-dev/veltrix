/** The line to cut along around a picture, the same for the screen, the packer and the printed file. */

import { loadImage } from '../autoCrop/imageView';
import type { ImageAsset } from '../core/assets';
import { clearCanvas } from '../imaging/pixels';
import { cutContour } from './contour';
import type { Point } from './contour';
import { LEAST_SPACE } from './layout';
import type { PrintElement } from './types';

export const CUT_AROUND = { width: 0.25, grey: 0.45 };

/** Finer than this only takes longer: the line is smoothed anyway. */
const PX_PER_MM = 5;
const MAX_SIDE = 640;
const KEEP = 150;

const known = new Map<string, Promise<Point[][]>>();

async function find(asset: ImageAsset, width_mm: number, height_mm: number, space: number, boxed: boolean): Promise<Point[][]> {
  const box = (): Point[][] => {
    const [x, y] = [width_mm / 2 + space, height_mm / 2 + space];
    return [[[-x, -y], [x, -y], [x, y], [-x, y]]];
  };
  if (boxed || asset.blob.type !== 'image/png') return box();
  const pxPerMm = Math.min(PX_PER_MM, MAX_SIDE / Math.max(width_mm, height_mm));
  const [canvas, ctx] = clearCanvas(width_mm * pxPerMm, height_mm * pxPerMm);
  const { width, height } = canvas;
  ctx.drawImage(await loadImage(asset.url), 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  const cover = Float32Array.from({ length: width * height }, (_, i) => data[i * 4 + 3] / 255);
  if (cover.every((c) => c >= 0.5)) return box();
  const lines = cutContour(cover, width, height, pxPerMm, Math.max(space, LEAST_SPACE));
  // The canvas has whole pixels: put the line back on the true size.
  const [sx, sy] = [(width_mm * pxPerMm) / width, (height_mm * pxPerMm) / height];
  return lines.map((line) => line.map(([x, y]): Point => [x * sx, y * sy]));
}

type Shown = Pick<PrintElement, 'width_mm' | 'height_mm' | 'cutAround' | 'cover'>;

export const cutKey = (asset: ImageAsset, el: Shown): string | null => (el.cutAround === undefined ? null
  : `${asset.url} ${el.width_mm.toFixed(2)} ${el.height_mm.toFixed(2)} ${el.cutAround} ${!!el.cover}`);

/** Closed lines in mm from the picture's centre, before turning it. None when it has no outline. */
export function cutLinesOf(asset: ImageAsset, el: Shown): Promise<Point[][]> {
  const key = cutKey(asset, el);
  if (key === null) return Promise.resolve([]);
  let lines = known.get(key);
  if (!lines) {
    lines = find(asset, el.width_mm, el.height_mm, el.cutAround!, !!el.cover);
    lines.catch(() => known.delete(key));
    known.set(key, lines);
    if (known.size > KEEP) known.delete(known.keys().next().value!);
  }
  return lines;
}

/** As an SVG path. */
export const svgPath = (lines: Point[][]): string =>
  lines.map((line) => `M${line.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join('L')}Z`).join('');
