import { PDFDocument, StandardFonts, degrees, grayscale } from 'pdf-lib';
import type { PDFImage } from 'pdf-lib';
import { loadImage } from '../autoCrop/imageView';
import type { ImageAsset } from '../core/assets';
import { toBlob } from '../core/encode';
import { clearCanvas } from '../imaging/pixels';
import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import { CUT_AROUND, cutLinesOf, svgPath } from './cutLines';
import { coverCrop, pdfPlacement } from './layout';
import { BORDER, CUT, cutLine, placedElements } from './renderPage';
import type { PrintDocument, PrintElement } from './types';
import { effectivePageSize } from './units';

const POINTS_PER_MM = 72 / 25.4;

/** Pictures go in at up to this many dots per inch: more only makes the file slow to print. */
const PDF_DPI = 300;

async function embed(pdf: PDFDocument, asset: ImageAsset, isResult: boolean, el: PrintElement): Promise<PDFImage> {
  const clear = asset.blob.type === 'image/png';
  const ratio = el.width_mm / el.height_mm;
  const part = el.cover ? coverCrop(asset.width, asset.height, ratio) : { x: 0, y: 0, width: asset.width, height: asset.height };
  const whole = Math.abs(asset.width / asset.height / ratio - 1) < 0.005 || !el.cover;
  const scale = Math.min(1, (Math.max(el.width_mm, el.height_mm) / 25.4) * PDF_DPI / Math.max(part.width, part.height));
  // Only our own JPEGs go in as they are: a camera original may rely on an orientation tag that PDF ignores.
  if (whole && isResult && asset.blob.type === 'image/jpeg' && scale > 0.7) return pdf.embedJpg(await asset.blob.arrayBuffer());
  const [canvas, ctx] = clearCanvas(part.width * scale, part.height * scale);
  if (!clear) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(await loadImage(asset.url), part.x, part.y, part.width, part.height, 0, 0, canvas.width, canvas.height);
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
    const placed = placedElements(doc, images);
    for (const { el, image } of placed) {
      const asset = currentAsset(image);
      const key = `${asset.url} ${el.width_mm.toFixed(1)} ${el.height_mm.toFixed(1)} ${el.cover ?? false}`;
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
      if (el.border) {
        page.drawRectangle({
          x: x * POINTS_PER_MM, y: y * POINTS_PER_MM, width: el.width_mm * POINTS_PER_MM, height: el.height_mm * POINTS_PER_MM,
          rotate: degrees(rotation), borderWidth: BORDER.width * POINTS_PER_MM, borderColor: grayscale(BORDER.grey),
        });
      }
      const lines = await cutLinesOf(asset, el);
      if (lines.length) {
        const rad = (el.rotation_deg * Math.PI) / 180;
        const [cx, cy] = [el.x_mm + el.width_mm / 2, el.y_mm + el.height_mm / 2];
        // Measured down from the top of the page, as SVG paths are.
        const onPage = lines.map((line) => line.map(([px, py]): [number, number] => [
          (cx + px * Math.cos(rad) - py * Math.sin(rad)) * POINTS_PER_MM, (cy + px * Math.sin(rad) + py * Math.cos(rad)) * POINTS_PER_MM,
        ]));
        page.drawSvgPath(svgPath(onPage), {
          x: 0, y: height_mm * POINTS_PER_MM, borderWidth: CUT_AROUND.width * POINTS_PER_MM, borderColor: grayscale(CUT_AROUND.grey),
        });
      }
    }
    const cut = cutLine(doc, placed.map(({ el }) => el));
    if (cut) {
      const color = grayscale(CUT.grey);
      const y = (height_mm - cut.y) * POINTS_PER_MM;
      page.drawLine({
        start: { x: 0, y }, end: { x: width_mm * POINTS_PER_MM, y }, color,
        thickness: CUT.width * POINTS_PER_MM, dashArray: CUT.dash.map((mm) => mm * POINTS_PER_MM),
      });
      page.drawText(cut.label, {
        x: CUT.left * POINTS_PER_MM, y: y - CUT.below * POINTS_PER_MM, size: CUT.text * POINTS_PER_MM, color,
        font: await pdf.embedFont(StandardFonts.Helvetica),
      });
    }
  }
  return new Blob([(await pdf.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}
