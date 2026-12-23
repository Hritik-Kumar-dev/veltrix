/** The paper that pictures really cover, in 1 mm cells. */

import { loadImage } from '../autoCrop/imageView';
import type { ImageAsset } from '../core/assets';
import { clearCanvas } from '../imaging/pixels';
import type { ImageItem } from '../types';
import { emptyGrid, gridFrom, stamp } from './bitGrid';
import type { BitGrid } from './bitGrid';
import { drawElement, placedElements } from './renderPage';
import type { PrintDocument } from './types';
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
