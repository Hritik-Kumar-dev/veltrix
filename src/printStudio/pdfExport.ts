import { PDFDocument, degrees } from 'pdf-lib';
import type { PDFImage } from 'pdf-lib';
import { loadImage } from '../autoCrop/imageView';
import type { ImageAsset } from '../core/assets';
import { toBlob } from '../core/encode';
import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import { pdfPlacement } from './layout';
import { placedElements } from './renderPage';
import type { PrintDocument } from './types';
import { effectivePageSize } from './units';

const POINTS_PER_MM = 72 / 25.4;

async function toPng({ url, width, height }: ImageAsset): Promise<ArrayBuffer> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(await loadImage(url), 0, 0, width, height);
  return (await toBlob(canvas, 'image/png')).arrayBuffer();
}

async function embed(pdf: PDFDocument, asset: ImageAsset, isResult: boolean): Promise<PDFImage> {
  // Only our own JPEGs go in as they are: a camera original may rely on an orientation tag that PDF ignores.
  if (isResult && asset.blob.type === 'image/jpeg') return pdf.embedJpg(await asset.blob.arrayBuffer());
  return pdf.embedPng(await toPng(asset));
}

/** A PDF at the page's true size, each image embedded once however often it appears. */
export async function exportToPdf(doc: PrintDocument, images: ImageItem[]): Promise<Blob> {
  const pdf = await PDFDocument.create();
  const { width_mm, height_mm } = effectivePageSize(doc);
  const page = pdf.addPage([width_mm * POINTS_PER_MM, height_mm * POINTS_PER_MM]);
  const embedded = new Map<string, PDFImage>();

  for (const { el, image } of placedElements(doc, images)) {
    const asset = currentAsset(image);
    let pdfImage = embedded.get(asset.url);
    if (!pdfImage) {
      pdfImage = await embed(pdf, asset, image.processed !== null);
      embedded.set(asset.url, pdfImage);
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
  return new Blob([(await pdf.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}
