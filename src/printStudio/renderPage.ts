import { loadImage } from '../autoCrop/imageView';
import { toBlob } from '../core/encode';
import { newCanvas } from '../core/renderCrop';
import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import { CUT_AROUND, cutLinesOf } from './cutLines';
import { blankStrip, coverCrop, pictureBox, pieceName } from './layout';
import type { PrintDocument, PrintElement } from './types';
import { effectivePageSize } from './units';

/** Elements from bottom to top, with the image each one shows. Skips images since removed. */
export function placedElements(doc: PrintDocument, images: ImageItem[]): { el: PrintElement; image: ImageItem }[] {
  const byId = new Map(images.map((image) => [image.id, image]));
  return [...doc.elements]
    .sort((a, b) => a.zIndex - b.zIndex)
    .flatMap((el) => {
      const image = byId.get(el.sourceImageId);
      if (!image) return [];
      const { width, height } = currentAsset(image);
      return [{ el: pictureBox(el, width / height), image }];
    });
}

/** The cutting line of a page, or null when it has none. */
export function cutLine(doc: PrintDocument, elements: PrintElement[]): { y: number; height: number; label: string } | null {
  const strip = doc.cut && blankStrip(effectivePageSize(doc).height_mm, elements);
  return strip ? { ...strip, label: pieceName(doc.cut!.piece) } : null;
}

export const BORDER = { width: 0.2, grey: 0.6 };
/** Dash and gap, line width, and the number's size and place under the line, in mm. */
export const CUT = { dash: [1, 1.6], width: 0.3, grey: 0.35, text: 3.2, left: 6, below: 4.4 };

/** `filled` covers all paper inside the cutting outline, to see what is taken instead of what is printed. */
export async function drawElement(ctx: CanvasRenderingContext2D, el: PrintElement, image: ImageItem, pxPerMm: number, filled = false): Promise<void> {
  const asset = currentAsset(image);
  const img = await loadImage(asset.url);
  const lines = await cutLinesOf(asset, el);
  const width = el.width_mm * pxPerMm;
  const height = el.height_mm * pxPerMm;
  ctx.save();
  ctx.translate(el.x_mm * pxPerMm + width / 2, el.y_mm * pxPerMm + height / 2);
  ctx.rotate((el.rotation_deg * Math.PI) / 180);
  const part = el.cover ? coverCrop(img.naturalWidth, img.naturalHeight, width / height)
    : { x: 0, y: 0, width: img.naturalWidth, height: img.naturalHeight };
  ctx.drawImage(img, part.x, part.y, part.width, part.height, -width / 2, -height / 2, width, height);
  if (el.border) {
    ctx.strokeStyle = `rgb(${Array(3).fill(BORDER.grey * 255).join(' ')})`;
    ctx.lineWidth = BORDER.width * pxPerMm;
    ctx.strokeRect(-width / 2, -height / 2, width, height);
  }
  if (lines.length) {
    ctx.strokeStyle = `rgb(${Array(3).fill(CUT_AROUND.grey * 255).join(' ')})`;
    ctx.lineWidth = CUT_AROUND.width * pxPerMm;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const line of lines) {
      line.forEach(([x, y], i) => (i ? ctx.lineTo(x * pxPerMm, y * pxPerMm) : ctx.moveTo(x * pxPerMm, y * pxPerMm)));
      ctx.closePath();
    }
    if (filled) ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

export async function renderPage(doc: PrintDocument, images: ImageItem[], type: 'image/png' | 'image/jpeg'): Promise<Blob> {
  const { width_mm, height_mm } = effectivePageSize(doc);
  const pxPerMm = doc.exportSettings.dpi / 25.4;
  const [canvas, ctx] = newCanvas(width_mm * pxPerMm, height_mm * pxPerMm);
  const placed = placedElements(doc, images);
  for (const { el, image } of placed) await drawElement(ctx, el, image, pxPerMm);
  const cut = cutLine(doc, placed.map(({ el }) => el));
  if (cut) {
    const grey = `rgb(${Array(3).fill(CUT.grey * 255).join(' ')})`;
    ctx.strokeStyle = grey;
    ctx.fillStyle = grey;
    ctx.lineWidth = CUT.width * pxPerMm;
    ctx.setLineDash(CUT.dash.map((mm) => mm * pxPerMm));
    ctx.beginPath();
    ctx.moveTo(0, cut.y * pxPerMm);
    ctx.lineTo(canvas.width, cut.y * pxPerMm);
    ctx.stroke();
    ctx.font = `${CUT.text * pxPerMm}px sans-serif`;
    ctx.fillText(cut.label, CUT.left * pxPerMm, (cut.y + CUT.below) * pxPerMm);
  }
  return toBlob(canvas, type, 0.95);
}
