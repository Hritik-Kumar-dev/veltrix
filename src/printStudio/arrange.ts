/** Puts pictures on pages: new ones into free spots, or all of them packed onto the least paper. */

import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import type { BitGrid } from './bitGrid';
import type { NestItem, NestOptions, NestResult, NestSheet } from './nest';
import type { NestRequest } from './nest.worker';
import { pictureOutline, takenPaper } from './outline';
import { placedElements } from './renderPage';
import type { PaperPiece, PrintDocument, PrintElement } from './types';
import { PAGE_PRESETS, effectivePageSize } from './units';

/** Most printers cannot reach closer to the edge than this. */
export const PAGE_MARGIN_MM = 5;

const runNest = (request: NestRequest): Promise<NestResult> => new Promise((resolve, reject) => {
  const worker = new Worker(new URL('./nest.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<NestResult>) => { resolve(data); worker.terminate(); };
  worker.onerror = (e) => { reject(new Error(e.message || 'Arranging stopped')); worker.terminate(); };
  worker.postMessage(request);
});

const sheetOf = (doc: PrintDocument): NestSheet => {
  const { width_mm, height_mm } = effectivePageSize(doc);
  return { width: width_mm, height: height_mm };
};

/** Another empty page of the same layout. After a saved piece comes a fresh A4. */
export const pageLike = (doc: PrintDocument): PrintDocument => ({
  id: crypto.randomUUID(), group: doc.group, mode: doc.mode, name: doc.name, elements: [],
  exportSettings: { ...doc.exportSettings },
  ...(doc.piece ? { page: { ...PAGE_PRESETS.A4 }, portrait: true } : { page: { ...doc.page }, portrait: doc.portrait }),
});

/** The same page printed on a saved piece of paper. */
export const onPiece = (doc: PrintDocument, piece: PaperPiece): PrintDocument => ({
  ...doc, piece: piece.number, portrait: true, page: { name: 'Custom', width_mm: piece.width_mm, height_mm: piece.height_mm },
});

/** Pictures of the same look and size share one outline, which the packer relies on to be quick. */
async function toItems(elements: PrintElement[], images: ImageItem[]): Promise<NestItem[]> {
  const outlines = new Map<string, Promise<BitGrid>>();
  const byId = new Map(images.map((image) => [image.id, image]));
  return Promise.all(elements.map(async (el) => {
    const asset = currentAsset(byId.get(el.sourceImageId)!);
    const boxed = !!el.cover || !!el.border;
    const key = `${asset.url} ${el.width_mm.toFixed(2)} ${el.height_mm.toFixed(2)} ${boxed}`;
    if (!outlines.has(key)) outlines.set(key, pictureOutline(asset, el.width_mm, el.height_mm, boxed));
    return { id: el.id, width: el.width_mm, height: el.height_mm, outline: await outlines.get(key)! };
  }));
}

export interface Arranged {
  pages: PrintDocument[];
  /** Pictures larger than the paper. Each still gets a page, or it would seem lost. */
  tooLarge: number;
}

/** Hands the pictures out to the sheets first, then to as many blank pages as it takes. */
function distribute(result: NestResult, elements: PrintElement[], sheets: PrintDocument[], blanks: PrintDocument[], like: PrintDocument): Arranged {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const pages = [...sheets];
  const spare = [...blanks];
  const addPage = () => pages.push({ ...(spare.shift() ?? pageLike(like)), elements: [] });
  const put = (at: number, el: PrintElement) => {
    const page = pages[at];
    const zIndex = Math.max(0, ...page.elements.map((other) => other.zIndex)) + 1;
    pages[at] = { ...page, elements: [...page.elements, { ...el, zIndex }] };
  };
  for (const p of [...result.placements].sort((a, b) => a.sheet - b.sheet)) {
    while (pages.length <= p.sheet) addPage();
    const el = byId.get(p.id)!;
    put(p.sheet, { ...el, rotation_deg: p.rotation, x_mm: p.cx - el.width_mm / 2, y_mm: p.cy - el.height_mm / 2 });
  }
  for (const id of result.tooLarge) {
    const el = byId.get(id)!;
    let at = pages.findIndex((page) => !page.elements.length);
    if (at < 0) at = addPage() - 1;
    const { width_mm, height_mm } = effectivePageSize(pages[at]);
    put(at, { ...el, x_mm: (width_mm - el.width_mm) / 2, y_mm: (height_mm - el.height_mm) / 2 });
  }
  return { pages, tooLarge: result.tooLarge.length };
}

/** Add pictures in the first free spots. Nothing already on the pages moves. */
export async function addToPages(pages: PrintDocument[], added: PrintElement[], images: ImageItem[], gap: number): Promise<Arranged> {
  const like = pages.find((page) => !page.piece) ?? pages[0];
  const result = await runNest({
    items: await toItems(added, images),
    sheets: await Promise.all(pages.map(async (page) => ({ ...sheetOf(page), used: await takenPaper(page, images) }))),
    blank: sheetOf(pageLike(like)),
    options: { gap, margin: PAGE_MARGIN_MM, turn: false, budgetMs: 250 },
  });
  return distribute(result, added, pages, [], like);
}

export type PackOptions = Pick<NestOptions, 'gap' | 'turn' | 'budgetMs'>;

/** Everything on the pages, packed from the top so that the blank rest stays in one piece. */
export async function packPages(pages: PrintDocument[], images: ImageItem[], pieces: PaperPiece[], options: PackOptions, scale = 1): Promise<Arranged> {
  const elements = pages.flatMap((page) => placedElements(page, images).map(({ el }) => (
    scale === 1 ? el : { ...el, width_mm: el.width_mm * scale, height_mm: el.height_mm * scale })));
  const own = pages.filter((page) => page.piece).map((page) => ({ ...page, elements: [] }));
  const like = pages.find((page) => !page.piece) ?? pages[0];
  const sheets = [...own, ...pieces.map((piece) => onPiece(pageLike(like), piece))];
  const result = await runNest({
    items: await toItems(elements, images), sheets: sheets.map(sheetOf), blank: sheetOf(pageLike(like)),
    options: { ...options, margin: PAGE_MARGIN_MM },
  });
  const arranged = distribute(result, elements, sheets, pages.filter((page) => !page.piece), like);
  return { ...arranged, pages: arranged.pages.filter((page) => page.elements.length) };
}

/** The largest scale at which everything goes on one page, and that page. */
export async function shrinkToPage(pages: PrintDocument[], images: ImageItem[], options: PackOptions): Promise<{ page: PrintDocument; scale: number } | null> {
  let best: { page: PrintDocument; scale: number } | null = null;
  let low = 0.1;
  let high = 1;
  for (let step = 0; step < 8; step++) {
    const scale: number = best || step > 0 ? (low + high) / 2 : 0.7;
    const { pages: made, tooLarge } = await packPages(pages.map((page) => ({ ...page, piece: undefined })), images, [], { ...options, budgetMs: 300 }, scale);
    if (made.length === 1 && !tooLarge) {
      best = { page: { ...made[0], piece: pages[0].piece }, scale };
      low = scale;
    } else high = scale;
  }
  return best;
}
