import { PDFDocument, degrees } from 'pdf-lib';
import type { PDFImage } from 'pdf-lib';
import { loadImage } from '../autoCrop/imageView';
import type { ImageAsset } from '../core/assets';
import { toBlob } from '../core/encode';
import { clearCanvas } from '../imaging/pixels';
import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import { pdfPlacement } from './layout';
import { placedElements } from './renderPage';
import type { PrintDocument, PrintElement } from './types';
import { effectivePageSize } from './units';

const POINTS_PER_MM = 72 / 25.4;

/** Pictures go in at up to this many dots per inch: more only makes the file slow to print. */
const PDF_DPI = 300;

async function embed(pdf: PDFDocument, asset: ImageAsset, isResult: boolean, el: PrintElement): Promise<PDFImage> {
  const clear = asset.blob.type === 'image/png';
  const scale = Math.min(1, (Math.max(el.width_mm, el.height_mm) / 25.4) * PDF_DPI / Math.max(asset.width, asset.height));
  // Only our own JPEGs go in as they are: a camera original may rely on an orientation tag that PDF ignores.
  if (isResult && asset.blob.type === 'image/jpeg' && scale > 0.7) return pdf.embedJpg(await asset.blob.arrayBuffer());
  const [canvas, ctx] = clearCanvas(asset.width * scale, asset.height * scale);
  if (!clear) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(await loadImage(asset.url), 0, 0, canvas.width, canvas.height);
  const blob = await toBlob(canvas, clear ? 'image/png' : 'image/jpeg', 0.95);
  const bytes = await blob.arrayBuffer();
  return clear ? pdf.embedPng(bytes) : pdf.embedJpg(bytes);
}

/** Pages at their true size, each picture embedded once per size however often it appears. */
export async function exportToPdf(docs: PrintDocument[], images: ImageItem[]): Promise<Blob> {
  const pdf = await PDFDocument.create();
  const embedded = new Map<string, PDFImage>();
  for (const doc of docs) {
    const { width_mm, height_mm } = effectivePageSize(doc);
    const page = pdf.addPage([width_mm * POINTS_PER_MM, height_mm * POINTS_PER_MM]);
    for (const { el, image } of placedElements(doc, images)) {
      const asset = currentAsset(image);
      const key = `${asset.url} ${el.width_mm.toFixed(1)} ${el.height_mm.toFixed(1)}`;
      let pdfImage = embedded.get(key);
      if (!pdfImage) {
        pdfImage = await embed(pdf, asset, asset !== image.original, el);
        embedded.set(key, pdfImage);
      }
      const { x, y, rotation } = pdfPlacement(el, height_mm);
      page.drawImage(pdfImage, {
        x: x * POINTS_PER_MM,
        y: y * POINTS_PER_MM,
        width: el.width_mm * POINTS_PER_MM,
        height: el.height_mm * POINTS_PER_MM,
        rotate: degrees(rotation),
      });
    }
  }
  return new Blob([(await pdf.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}
