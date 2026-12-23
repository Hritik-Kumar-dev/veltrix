/** The paper that pictures really cover, in 1 mm cells. */

import { clearCanvas } from '../imaging/pixels';
import type { ImageItem } from '../types';
import { emptyGrid, getCell, gridFrom, stamp } from './bitGrid';
import type { BitGrid } from './bitGrid';
import { drawElement, placedElements } from './renderPage';
import type { PrintDocument, PrintElement } from './types';
import { cutReach, pictureBox } from './layout';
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

/** What decides the paper a picture takes, wherever it lies. */
export type Printed = Pick<PrintElement, 'width_mm' | 'height_mm' | 'cover' | 'border' | 'cutAround'>;

/** Its size with the cutting outline around it. */
export const fullSize = (el: Printed) => ({ width: el.width_mm + cutReach(el) * 2, height: el.height_mm + cutReach(el) * 2 });

const isBox = (image: ImageItem, el: Printed) => !!el.cover || !!el.border || currentAsset(image).blob.type !== 'image/png';

/** The cells a picture takes, turned by some degrees, with its centre at cx, cy. */
async function cellsOf(image: ImageItem, el: Printed, degrees: number, width: number, height: number, cx: number, cy: number): Promise<BitGrid> {
  const [, ctx] = clearCanvas(width * PX, height * PX);
  await drawElement(ctx, {
    ...el, id: '', sourceImageId: image.id, lockAspect: true, zIndex: 0, rotation_deg: degrees, x_mm: cx - el.width_mm / 2, y_mm: cy - el.height_mm / 2,
  }, image, PX, true);
  return toGrid(ctx, width, height);
}

/** Outline of a picture printed at a size, before any turning. */
export async function pictureOutline(image: ImageItem, el: Printed): Promise<BitGrid> {
  const full = fullSize(el);
  const width = Math.ceil(full.width - 1e-6);
  const height = Math.ceil(full.height - 1e-6);
  if (isBox(image, el)) return gridFrom(width, height, () => true);
  return cellsOf(image, el, 0, width, height, full.width / 2, full.height / 2);
}

/** Angles tried besides quarter turns. Finer steps make the search slower, not the page shorter. */
const TILTS = [30, 60];

/** The outline at each of `TILTS`, with the picture's centre in the middle of the cells. */
export async function tiltedOutlines(image: ImageItem, el: Printed): Promise<{ rotation: number; outline: BitGrid }[]> {
  // Tilting a rectangle only wastes paper.
  if (isBox(image, el)) return [];
  const full = fullSize(el);
  return Promise.all(TILTS.map(async (rotation) => {
    const rad = (rotation * Math.PI) / 180;
    const width = Math.ceil(full.width * Math.cos(rad) + full.height * Math.sin(rad));
    const height = Math.ceil(full.width * Math.sin(rad) + full.height * Math.cos(rad));
    return { rotation, outline: await cellsOf(image, el, rotation, width, height, width / 2, height / 2) };
  }));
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
  for (const { el, image } of placed) await drawElement(ctx, el, image, PX, true);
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
  const side = Math.ceil(Math.hypot(shown.width_mm, shown.height_mm) + cutReach(shown) * 2) + 2;
  const cx = shown.x_mm + shown.width_mm / 2;
  const cy = shown.y_mm + shown.height_mm / 2;
  const left = Math.floor(cx - side / 2);
  const top = Math.floor(cy - side / 2);
  const [, ctx] = clearCanvas(side * PX, side * PX);
  await drawElement(ctx, { ...shown, x_mm: shown.x_mm - left, y_mm: shown.y_mm - top }, image, PX, true);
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
