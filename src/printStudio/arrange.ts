/** Puts pictures on pages: new ones into free spots, or all of them packed onto the least paper. */

import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import type { NestItem, NestOptions, NestResult, NestSheet } from './nest';
import type { NestRequest } from './nest.worker';
// Part of the page's own code: packing must not wait for the network.
import NestWorker from './nest.worker?worker&inline';
import { cutReach } from './layout';
import { fullSize, pictureOutline, takenPaper, tiltedOutlines } from './outline';
import { placedElements } from './renderPage';
import type { PaperPiece, PrintDocument, PrintElement } from './types';
import { PAGE_PRESETS, effectivePageSize } from './units';

/** Longest wait beyond the time given to the search. */
const GRACE_MS = 4000;

/** Several searches at once, each from its own start. The one that saves the most paper wins. */
function runNest(request: NestRequest): Promise<NestResult> {
  const { budgetMs } = request.options;
  const searches = budgetMs < 1000 ? 1 : Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
  const better = (a: NestResult, b: NestResult) => {
    const at = a.score.findIndex((value, i) => value !== b.score[i]);
    return at >= 0 && a.score[at] < b.score[at] ? a : b;
  };
  return new Promise((resolve, reject) => {
    let best: NestResult | null = null;
    let running = searches;
    let late = false;
    const workers: Worker[] = [];
    const finish = () => {
      clearTimeout(timer);
      for (const worker of workers) worker.terminate();
      if (best) resolve(best);
      else reject(new Error('Arranging stopped'));
    };
    const ended = () => { if (--running === 0 || (late && best)) finish(); };
    // One slow helper must not hold up a page that others have ready.
    const timer = setTimeout(() => { late = true; if (best) finish(); }, budgetMs + GRACE_MS);
    for (let seed = 0; seed < searches; seed++) {
      const worker = new NestWorker();
      workers.push(worker);
      worker.onmessage = ({ data }: MessageEvent<NestResult>) => { best = best ? better(data, best) : data; ended(); };
      worker.onerror = (e) => { console.error('A search stopped', e.message); ended(); };
      worker.postMessage({ ...request, options: { ...request.options, seed } } satisfies NestRequest);
    }
  });
}

const sheetOf = (doc: PrintDocument): NestSheet => {
  const { width_mm, height_mm } = effectivePageSize(doc);
  return { width: width_mm, height: height_mm };
};

/** Another empty page of the same layout. After a saved piece comes a fresh A4. */
export const pageLike = (doc: PrintDocument): PrintDocument => ({
  id: crypto.randomUUID(), group: doc.group, mode: doc.mode, name: doc.name, elements: [],
  exportSettings: { ...doc.exportSettings }, manual: doc.manual,
  ...(doc.piece ? { page: { ...PAGE_PRESETS.A4 }, portrait: true } : { page: { ...doc.page }, portrait: doc.portrait }),
});

/** The same page printed on a saved piece of paper. */
export const onPiece = (doc: PrintDocument, piece: PaperPiece): PrintDocument => ({
  ...doc, piece: piece.number, portrait: true, page: { name: 'Custom', width_mm: piece.width_mm, height_mm: piece.height_mm },
});

/** Pictures of the same look and size share one outline, which the packer relies on to be quick. */
async function toItems(elements: PrintElement[], images: ImageItem[], tilt: boolean): Promise<NestItem[]> {
  const outlines = new Map<string, Promise<Pick<NestItem, 'outline' | 'angled'>>>();
  const byId = new Map(images.map((image) => [image.id, image]));
  return Promise.all(elements.map(async (el) => {
    const image = byId.get(el.sourceImageId)!;
    const key = `${currentAsset(image).url} ${el.width_mm.toFixed(2)} ${el.height_mm.toFixed(2)} ${!!el.cover || !!el.border} ${el.cutAround}`;
    if (!outlines.has(key)) {
      outlines.set(key, Promise.all([pictureOutline(image, el), tilt ? tiltedOutlines(image, el) : []]).then(([outline, angled]) => ({ outline, angled })));
    }
    return { id: el.id, ...fullSize(el), ...await outlines.get(key)! };
  }));
}

export interface Arranged {
  pages: PrintDocument[];
  /** Pictures that were larger than the paper, and were made as large as it can hold. */
  shrunk: number;
}

/** Hands the pictures out to the sheets first, then to as many blank pages as it takes. */
function distribute(result: NestResult, elements: PrintElement[], sheets: PrintDocument[], blanks: PrintDocument[], like: PrintDocument): PrintDocument[] {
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
  return pages;
}

/** Nothing may stick out of the paper: a picture larger than it is made as large as fits, upright or turned. */
function fitPaper(elements: PrintElement[], paper: NestSheet, margin: number, turn: boolean): { elements: PrintElement[]; shrunk: number } {
  let shrunk = 0;
  // Outlines are whole cells: leave them room for rounding up.
  const [w, h] = [Math.floor(paper.width - margin * 2) - 0.01, Math.floor(paper.height - margin * 2) - 0.01];
  return {
    elements: elements.map((el) => {
      const round = cutReach(el) * 2;
      const upright = Math.min((w - round) / el.width_mm, (h - round) / el.height_mm);
      const scale = turn ? Math.max(upright, Math.min((h - round) / el.width_mm, (w - round) / el.height_mm)) : upright;
      if (scale >= 1) return el;
      shrunk++;
      return { ...el, width_mm: el.width_mm * scale, height_mm: el.height_mm * scale };
    }),
    shrunk,
  };
}

/** Add pictures in the first free spots. Nothing already on the pages moves. */
export async function addToPages(pages: PrintDocument[], added: PrintElement[], images: ImageItem[], gap: number, margin: number): Promise<Arranged> {
  const like = pages.find((page) => !page.piece) ?? pages[0];
  const blank = sheetOf(pageLike(like));
  const { elements, shrunk } = fitPaper(added, blank, margin, true);
  const result = await runNest({
    items: await toItems(elements, images, false),
    sheets: await Promise.all(pages.map(async (page) => ({ ...sheetOf(page), used: await takenPaper(page, images) }))),
    blank, options: { gap, margin, turn: true, budgetMs: 250 },
  });
  return { pages: distribute(result, elements, pages, [], like), shrunk };
}

export type PackOptions = Pick<NestOptions, 'gap' | 'margin' | 'turn' | 'budgetMs'>;

/** Everything on the pages, packed from the top so that the blank rest stays in one piece. */
export async function packPages(pages: PrintDocument[], images: ImageItem[], pieces: PaperPiece[], options: PackOptions, scale = 1): Promise<Arranged> {
  const like = pages.find((page) => !page.piece) ?? pages[0];
  const blank = sheetOf(pageLike(like));
  const { elements, shrunk } = fitPaper(pages.flatMap((page) => placedElements(page, images).map(({ el }) => (
    scale === 1 ? el : { ...el, width_mm: el.width_mm * scale, height_mm: el.height_mm * scale }))), blank, options.margin, options.turn);
  const own = pages.filter((page) => page.piece).map((page) => ({ ...page, elements: [] }));
  const sheets = [...own, ...pieces.map((piece) => onPiece(pageLike(like), piece))];
  const result = await runNest({ items: await toItems(elements, images, options.turn), sheets: sheets.map(sheetOf), blank, options });
  const made = distribute(result, elements, sheets, pages.filter((page) => !page.piece), like);
  return { pages: made.filter((page) => page.elements.length).map((page) => ({ ...page, manual: false })), shrunk };
}

/** The largest scale at which everything goes on one page, and that page. */
export async function shrinkToPage(pages: PrintDocument[], images: ImageItem[], options: PackOptions): Promise<{ page: PrintDocument; scale: number } | null> {
  const whole = pages.map((page) => ({ ...page, piece: undefined }));
  let best: { page: PrintDocument; scale: number } | null = null;
  let low = 0.1;
  let high = 1;
  for (let step = 0; step < 7; step++) {
    const scale: number = step === 0 ? 0.7 : (low + high) / 2;
    const { pages: made } = await packPages(whole, images, [], { ...options, budgetMs: 1000 }, scale);
    if (made.length === 1) {
      best = { page: { ...made[0], piece: pages[0].piece }, scale };
      low = scale;
    } else high = scale;
  }
  return best;
}
