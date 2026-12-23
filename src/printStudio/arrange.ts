/** Lays pictures out over leftover sheets and new pages. */

import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import type { NestItem, NestResult } from './nest';
import type { NestRequest } from './nest.worker';
import { pictureOutline, takenPaper } from './outline';
import type { PrintDocument, PrintElement } from './types';
import { createDocument, effectivePageSize } from './units';

/** Most printers cannot reach closer to the edge than this. */
export const PAGE_MARGIN_MM = 5;
const BUDGET_MS = 2500;

export interface PrintJob {
  image: ImageItem;
  width_mm: number;
  height_mm: number;
  lockAspect: boolean;
  copies: number;
}

export interface ArrangeRequest {
  jobs: PrintJob[];
  documents: PrintDocument[];
  /** The page being worked on. Its pictures are replaced; paper it has used up stays used. */
  docId: string;
  images: ImageItem[];
  gap: number;
  turn: boolean;
  /** Fill the free parts of other printed sheets before taking new paper. */
  useLeftovers: boolean;
}

export interface Arrangement {
  documents: PrintDocument[];
  activeId: string;
  /** Pages with pictures from this run. */
  pages: number;
  placed: number;
  /** Of those pages, how many are leftover sheets. */
  leftovers: number;
  tooLarge: ImageItem[];
}

const runNest = (request: NestRequest): Promise<NestResult> => new Promise((resolve, reject) => {
  const worker = new Worker(new URL('./nest.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<NestResult>) => { resolve(data); worker.terminate(); };
  worker.onerror = (e) => { reject(new Error(e.message || 'Arranging stopped')); worker.terminate(); };
  worker.postMessage(request);
});

export async function arrange({ jobs, documents, docId, images, gap, turn, useLeftovers }: ArrangeRequest): Promise<Arrangement> {
  const current = documents.find((doc) => doc.id === docId)!;
  // Arranging again starts over: pages made by the last run for this layout go, printed paper stays.
  const old = new Set(current.elements.flatMap((el) => el.batch ?? []));
  const cleared = documents
    .map((doc) => ({ ...doc, elements: doc.id === docId ? [] : doc.elements.filter((el) => !el.batch || !old.has(el.batch)) }))
    .filter((doc, i) => doc.id === docId || doc.used || doc.elements.length || !documents[i].elements.length);

  const page = cleared.find((doc) => doc.id === docId)!;
  const sheets = [page, ...cleared.filter((doc) => useLeftovers && doc.id !== docId)].filter((doc) => doc.used);

  const items: NestItem[] = [];
  const jobOf = new Map<string, PrintJob>();
  for (const [n, job] of jobs.entries()) {
    const outline = await pictureOutline(currentAsset(job.image), job.width_mm, job.height_mm);
    for (let copy = 0; copy < job.copies; copy++) {
      const id = `${n}/${copy}`;
      items.push({ id, width: job.width_mm, height: job.height_mm, outline });
      jobOf.set(id, job);
    }
  }
  const size = (doc: PrintDocument) => {
    const { width_mm, height_mm } = effectivePageSize(doc);
    return { width: width_mm, height: height_mm };
  };
  const result = await runNest({
    items,
    sheets: await Promise.all(sheets.map(async (doc) => ({ ...size(doc), used: await takenPaper(doc, images) }))),
    blank: size(page),
    options: { gap, margin: PAGE_MARGIN_MM, turn, budgetMs: BUDGET_MS },
  });

  const batch = crypto.randomUUID();
  const bySheet = new Map<number, PrintElement[]>();
  for (const p of result.placements) {
    const { image, width_mm, height_mm, lockAspect } = jobOf.get(p.id)!;
    const list = bySheet.get(p.sheet) ?? [];
    bySheet.set(p.sheet, list);
    list.push({
      id: crypto.randomUUID(), sourceImageId: image.id, batch, lockAspect, rotation_deg: p.rotation,
      width_mm, height_mm, x_mm: p.cx - width_mm / 2, y_mm: p.cy - height_mm / 2, zIndex: list.length + 1,
    });
  }

  const next = [...cleared];
  let activeId = docId;
  let first = true;
  for (const sheet of [...bySheet.keys()].sort((a, b) => a - b)) {
    const elements = bySheet.get(sheet)!;
    let target = sheets[sheet];
    // The first new page is the layout at hand, as long as it is clean paper.
    if (!target && !page.used && sheet === sheets.length) target = page;
    if (target) {
      const at = next.findIndex((doc) => doc.id === target.id);
      const top = Math.max(0, ...target.elements.map((el) => el.zIndex));
      next[at] = { ...target, elements: [...target.elements, ...elements.map((el) => ({ ...el, zIndex: el.zIndex + top }))] };
    } else {
      target = {
        ...createDocument(nextName(next)), page: { ...page.page }, portrait: page.portrait,
        exportSettings: { ...page.exportSettings }, elements,
      };
      next.push(target);
    }
    if (first) activeId = target.id;
    first = false;
  }
  return {
    documents: next, activeId, pages: bySheet.size, placed: result.placements.length,
    leftovers: [...bySheet.keys()].filter((sheet) => sheet < sheets.length).length,
    tooLarge: [...new Set(result.tooLarge.map((id) => jobOf.get(id)!.image))],
  };
}

/** "Layout 3" and up, skipping names in use. */
export function nextName(documents: PrintDocument[]): string {
  for (let n = documents.length + 1; ; n++) {
    if (!documents.some((doc) => doc.name === `Layout ${n}`)) return `Layout ${n}`;
  }
}

/** The pages arranged together with this one, itself included, in order. */
export function pagesWith(doc: PrintDocument, documents: PrintDocument[]): PrintDocument[] {
  const batches = new Set(doc.elements.flatMap((el) => el.batch ?? []));
  return documents.filter((other) => other.id === doc.id || other.elements.some((el) => el.batch && batches.has(el.batch)));
}
