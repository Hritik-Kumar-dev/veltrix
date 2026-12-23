/** The paper that pictures really cover, in 1 mm cells. */

import { loadImage } from '../autoCrop/imageView';
import type { ImageAsset } from '../core/assets';
import { clearCanvas } from '../imaging/pixels';
import type { ImageItem } from '../types';
import { emptyGrid, getCell, gridFrom, stamp } from './bitGrid';
import type { BitGrid } from './bitGrid';
import { drawElement, placedElements } from './renderPage';
import type { PrintDocument, PrintElement } from './types';
import { pictureBox } from './layout';
import { makePose, sharedCells } from './pose';
import { currentAsset } from '../types';
import { effectivePageSize } from './units';

const PX = 3;
/** Alpha below this is invisible in print. */
const VISIBLE = 20;

function toGrid(ctx: CanvasRenderingContext2D, width: number, height: number): BitGrid {
  const { data } = ctx.getImageData(0, 0, width * PX, height * PX);
  return gridFrom(width, height, (x, y) => {
    for (let dy = 0; dy < PX; dy++) for (let dx = 0; dx < PX; dx++) {
      if (data[((y * PX + dy) * width * PX + x * PX + dx) * 4 + 3] > VISIBLE) return true;
    }
    return false;
  });
}

/** Outline of a picture printed at a size, before any turning. */
export async function pictureOutline(asset: ImageAsset, width_mm: number, height_mm: number, boxed = false): Promise<BitGrid> {
  const width = Math.ceil(width_mm - 1e-6);
  const height = Math.ceil(height_mm - 1e-6);
  if (boxed || asset.blob.type !== 'image/png') return gridFrom(width, height, () => true);
  const [, ctx] = clearCanvas(width * PX, height * PX);
  ctx.drawImage(await loadImage(asset.url), 0, 0, width_mm * PX, height_mm * PX);
  return toGrid(ctx, width, height);
}

/** Angles tried besides quarter turns. Finer steps make the search slower, not the page shorter. */
const TILTS = [30, 60];

/** The outline at each of `TILTS`, with the picture's centre in the middle of the cells. */
export async function tiltedOutlines(asset: ImageAsset, width_mm: number, height_mm: number, boxed = false): Promise<{ rotation: number; outline: BitGrid }[]> {
  // Tilting a rectangle only wastes paper.
  if (boxed || asset.blob.type !== 'image/png') return [];
  const img = await loadImage(asset.url);
  return TILTS.map((rotation) => {
    const rad = (rotation * Math.PI) / 180;
    const width = Math.ceil(width_mm * Math.cos(rad) + height_mm * Math.sin(rad));
    const height = Math.ceil(width_mm * Math.sin(rad) + height_mm * Math.cos(rad));
    const [, ctx] = clearCanvas(width * PX, height * PX);
    ctx.translate((width * PX) / 2, (height * PX) / 2);
    ctx.rotate(rad);
    ctx.drawImage(img, (-width_mm * PX) / 2, (-height_mm * PX) / 2, width_mm * PX, height_mm * PX);
    return { rotation, outline: toGrid(ctx, width, height) };
  });
}

/** Everything on a page that is not free. */
export async function takenPaper(doc: PrintDocument, images: ImageItem[]): Promise<BitGrid> {
  const page = effectivePageSize(doc);
  const width = Math.ceil(page.width_mm);
  const height = Math.ceil(page.height_mm);
  const taken = emptyGrid(width, height);
  const placed = placedElements(doc, images);
  if (!placed.length) return taken;
  const [, ctx] = clearCanvas(width * PX, height * PX);
  for (const { el, image } of placed) await drawElement(ctx, el, image, PX);
  stamp(taken, toGrid(ctx, width, height), 0, 0);
  return taken;
}

/**
 * The place nearest to where a picture was put at which it touches nothing and stays on the page, or
 * null when there is none. Where it already does, it does not move at all.
 */
export async function nearestFree(doc: PrintDocument, el: PrintElement, images: ImageItem[], margin: number): Promise<{ x_mm: number; y_mm: number } | null> {
  const image = images.find((item) => item.id === el.sourceImageId);
  if (!image) return null;
  const { width_mm, height_mm } = effectivePageSize(doc);
  const taken = await takenPaper({ ...doc, elements: doc.elements.filter((other) => other.id !== el.id) }, images);
  // Its cells just as it lies there, fractions of a millimetre included, on a patch that surely holds it.
  const { width, height } = currentAsset(image);
  const shown = pictureBox(el, width / height);
  const side = Math.ceil(Math.hypot(shown.width_mm, shown.height_mm)) + 2;
  const cx = shown.x_mm + shown.width_mm / 2;
  const cy = shown.y_mm + shown.height_mm / 2;
  const left = Math.floor(cx - side / 2);
  const top = Math.floor(cy - side / 2);
  const [, ctx] = clearCanvas(side * PX, side * PX);
  await drawElement(ctx, { ...shown, x_mm: shown.x_mm - left, y_mm: shown.y_mm - top }, image, PX);
  const patch = toGrid(ctx, side, side);
  let [x0, y0, x1, y1] = [side, side, 0, 0];
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) if (getCell(patch, x, y)) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
  }
  if (x1 <= x0) return { x_mm: el.x_mm, y_mm: el.y_mm };
  const shape = gridFrom(x1 - x0, y1 - y0, (x, y) => getCell(patch, x + x0, y + y0));
  const pose = makePose(0, shape, 0, 0, 0, 0);
  const homeX = left + x0;
  const homeY = top + y0;
  const lastX = Math.floor(width_mm - margin + 1e-6) - shape.width;
  const lastY = Math.floor(height_mm - margin + 1e-6) - shape.height;
  const first = Math.ceil(margin - 1e-6);
  let best: { dx: number; dy: number; far: number } | null = null;
  for (let y = first; y <= lastY; y++) for (let x = first; x <= lastX; x++) {
    const dx = x - homeX;
    const dy = y - homeY;
    const far = dx * dx + dy * dy;
    if ((!best || far < best.far) && !sharedCells(taken, 0, 0, pose, x, y)) best = { dx, dy, far };
  }
  return best && { x_mm: el.x_mm + best.dx, y_mm: el.y_mm + best.dy };
}
