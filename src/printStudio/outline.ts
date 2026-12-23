/** The paper that pictures really cover, in 1 mm cells. */

import { loadImage } from '../autoCrop/imageView';
import type { ImageAsset } from '../core/assets';
import { clearCanvas } from '../imaging/pixels';
import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import { emptyGrid, gridFrom, stamp, unpackGrid } from './bitGrid';
import type { BitGrid } from './bitGrid';
import { placedElements } from './renderPage';
import type { PrintDocument, PrintElement } from './types';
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
export async function pictureOutline(asset: ImageAsset, width_mm: number, height_mm: number): Promise<BitGrid> {
  const width = Math.ceil(width_mm - 1e-6);
  const height = Math.ceil(height_mm - 1e-6);
  if (asset.blob.type !== 'image/png') return gridFrom(width, height, () => true);
  const [, ctx] = clearCanvas(width * PX, height * PX);
  ctx.drawImage(await loadImage(asset.url), 0, 0, width_mm * PX, height_mm * PX);
  return toGrid(ctx, width, height);
}

/** Everything on a page that is not free: printed before, or placed now. */
export async function takenPaper(doc: PrintDocument, images: ImageItem[], elements: PrintElement[] = doc.elements): Promise<BitGrid> {
  const page = effectivePageSize(doc);
  const width = Math.ceil(page.width_mm);
  const height = Math.ceil(page.height_mm);
  const taken = emptyGrid(width, height);
  if (doc.used) stamp(taken, unpackGrid(doc.used), 0, 0);
  const placed = placedElements({ ...doc, elements }, images);
  if (!placed.length) return taken;
  const [, ctx] = clearCanvas(width * PX, height * PX);
  ctx.scale(PX, PX);
  for (const { el, image } of placed) {
    ctx.save();
    ctx.translate(el.x_mm + el.width_mm / 2, el.y_mm + el.height_mm / 2);
    ctx.rotate((el.rotation_deg * Math.PI) / 180);
    ctx.drawImage(await loadImage(currentAsset(image).url), -el.width_mm / 2, -el.height_mm / 2, el.width_mm, el.height_mm);
    ctx.restore();
  }
  stamp(taken, toGrid(ctx, width, height), 0, 0);
  return taken;
}
