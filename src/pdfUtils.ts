/** Renders PDF pages to images, entirely in the browser. Loaded only when a PDF is imported. */

import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { newCanvas } from './core/renderCrop';
import { toBlob } from './core/encode';

GlobalWorkerOptions.workerSrc = workerUrl;

/** PDF units are 1/72 inch, so this renders at 200 dpi: enough for print, light enough to edit. */
const SCALE = 200 / 72;
const MAX_SIDE = 5000;

export async function* pdfPages(file: File): AsyncGenerator<{ name: string; blob: Blob }> {
  const task = getDocument({ data: await file.arrayBuffer() });
  try {
    const pdf = await task.promise;
    const base = file.name.replace(/\.pdf$/i, '');
    const digits = String(pdf.numPages).length;
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const natural = page.getViewport({ scale: 1 });
      const scale = Math.min(SCALE, MAX_SIDE / Math.max(natural.width, natural.height));
      const viewport = page.getViewport({ scale });
      const [canvas, canvasContext] = newCanvas(viewport.width, viewport.height);
      await page.render({ canvasContext, viewport }).promise;
      page.cleanup();
      yield {
        name: pdf.numPages === 1 ? `${base}.jpg` : `${base}_p${String(n).padStart(digits, '0')}.jpg`,
        blob: await toBlob(canvas),
      };
    }
  } finally {
    void task.destroy();
  }
}
