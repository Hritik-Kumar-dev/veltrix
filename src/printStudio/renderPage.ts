import { loadImage } from '../autoCrop/imageView';
import { toBlob } from '../core/encode';
import { newCanvas } from '../core/renderCrop';
import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import { pictureBox } from './layout';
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

export async function renderPage(doc: PrintDocument, images: ImageItem[], type: 'image/png' | 'image/jpeg'): Promise<Blob> {
  const { width_mm, height_mm } = effectivePageSize(doc);
  const pxPerMm = doc.exportSettings.dpi / 25.4;
  const [canvas, ctx] = newCanvas(width_mm * pxPerMm, height_mm * pxPerMm);
  const loaded = new Map<string, Promise<HTMLImageElement>>();

  for (const { el, image } of placedElements(doc, images)) {
    const { url } = currentAsset(image);
    if (!loaded.has(url)) loaded.set(url, loadImage(url));
    const img = await loaded.get(url)!;
    const width = el.width_mm * pxPerMm;
    const height = el.height_mm * pxPerMm;
    ctx.save();
    ctx.translate(el.x_mm * pxPerMm + width / 2, el.y_mm * pxPerMm + height / 2);
    ctx.rotate((el.rotation_deg * Math.PI) / 180);
    ctx.drawImage(img, -width / 2, -height / 2, width, height);
    ctx.restore();
  }
  return toBlob(canvas, type, 0.95);
}
