/** Placing, resizing and rotating things on a page. Pure, in millimetres. */

import type { PassportSettings, PrintElement, PrintSize } from './types';

/** Most printers cannot reach closer to the edge than this. Can be changed for those that can. */
export const PAGE_MARGIN_MM = 5;

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type Box = Pick<PrintElement, 'x_mm' | 'y_mm' | 'width_mm' | 'height_mm'>;

const MIN_SIZE = 5;

const HANDLE_ANGLE: Record<ResizeHandle, number> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 };
/** The mouse pointer for a handle: its arrow points the way the handle moves, however the picture is turned. */
export const resizeCursor = (handle: ResizeHandle, rotation: number): string => {
  const eighths = Math.round((HANDLE_ANGLE[handle] + rotation) / 45);
  return ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'][((eighths % 4) + 4) % 4];
};

/** A cutting outline keeps at least this far from the picture, so that it never runs over it. */
export const LEAST_SPACE = 0.2;
/** How far a picture's cutting outline reaches beyond its own box, the line's thickness included. */
export const cutReach = (el: Pick<PrintElement, 'cutAround'>): number => (el.cutAround === undefined ? 0 : Math.max(el.cutAround, LEAST_SPACE) + 0.3);

const rotate = (x: number, y: number, degrees: number): [number, number] => {
  const rad = (degrees * Math.PI) / 180;
  return [x * Math.cos(rad) - y * Math.sin(rad), x * Math.sin(rad) + y * Math.cos(rad)];
};

/**
 * Resize by dragging a handle `dx`, `dy` across the page. Works along the element's own axes when it
 * is rotated, and the side or corner opposite the handle stays where it is.
 */
export function resizeElement(el: PrintElement, handle: ResizeHandle, dx: number, dy: number): Box {
  const [lx, ly] = rotate(dx, dy, -el.rotation_deg);
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
  const aspect = el.width_mm / el.height_mm;
  let width = Math.max(MIN_SIZE, el.width_mm + lx * sx);
  let height = Math.max(MIN_SIZE, el.height_mm + ly * sy);
  if (el.lockAspect) {
    if (sx === 0) width = height * aspect;
    else if (sy === 0) height = width / aspect;
    else {
      // Follow whichever direction was dragged further.
      const scale = Math.max(width / el.width_mm, height / el.height_mm);
      width = el.width_mm * scale;
      height = el.height_mm * scale;
    }
  }
  const [cx, cy] = rotate(((width - el.width_mm) / 2) * sx, ((height - el.height_mm) / 2) * sy, el.rotation_deg);
  return {
    x_mm: el.x_mm + el.width_mm / 2 + cx - width / 2,
    y_mm: el.y_mm + el.height_mm / 2 + cy - height / 2,
    width_mm: width,
    height_mm: height,
  };
}

/** Angle in degrees from an element's centre to a point on the page. */
export function angleTo(el: PrintElement, x: number, y: number): number {
  return (Math.atan2(y - el.y_mm - el.height_mm / 2, x - el.x_mm - el.width_mm / 2) * 180) / Math.PI;
}

/** The largest size of the given proportions that fits a box. */
export function fitInside(ratio: number, maxWidth: number, maxHeight: number): { width: number; height: number } {
  const width = Math.min(maxWidth, maxHeight * ratio);
  return { width, height: width / ratio };
}

/** Where the picture itself sits in its element: a picture that changed shape since is never stretched. */
export function pictureBox<T extends PrintElement>(el: T, ratio: number): T {
  if (el.cover || !el.lockAspect || Math.abs(el.width_mm / el.height_mm / ratio - 1) < 0.01) return el;
  const { width, height } = fitInside(ratio, el.width_mm, el.height_mm);
  return {
    ...el, width_mm: width, height_mm: height,
    x_mm: el.x_mm + (el.width_mm - width) / 2, y_mm: el.y_mm + (el.height_mm - height) / 2,
  };
}

/** The size to print at: the side asked for, with the other in proportion. */
export function resolveSize(size: PrintSize | undefined, ratio: number): PrintSize {
  if (!size) return { ...sizeByLongest(ratio, DEFAULT_LONGEST), copies: 1 };
  if (size.fixed === 'width') return { ...size, height_mm: size.width_mm / ratio };
  if (size.fixed === 'height') return { ...size, width_mm: size.height_mm * ratio };
  return size;
}

const DEFAULT_LONGEST = 80;

export const sizeByLongest = (ratio: number, longest: number): Omit<PrintSize, 'copies'> => (ratio >= 1
  ? { width_mm: longest, height_mm: longest / ratio, fixed: 'width' }
  : { width_mm: longest * ratio, height_mm: longest, fixed: 'height' });

/** Below this, a print looks soft at arm's length. */
export const LOW_DPI = 150;

/** Pixels per inch at a printed size. */
export const printDpi = (pixels: { width: number; height: number }, width_mm: number, height_mm: number): number =>
  Math.round(Math.min(pixels.width / width_mm, pixels.height / height_mm) * 25.4);

export interface SheetSpec {
  pageWidth: number;
  pageHeight: number;
  width: number;
  height: number;
  gap: number;
  margin: number;
}

/** Top-left corners of a grid of equal photos, row by row, centred across the page. */
export function sheetSlots({ pageWidth, pageHeight, width, height, gap, margin }: SheetSpec): { x: number; y: number }[] {
  const across = Math.floor((pageWidth - margin * 2 + gap) / (width + gap));
  const down = Math.floor((pageHeight - margin * 2 + gap) / (height + gap));
  if (across < 1 || down < 1) return [];
  const left = (pageWidth - (across * (width + gap) - gap)) / 2;
  return Array.from({ length: across * down }, (_, i) => ({
    x: left + (i % across) * (width + gap),
    y: margin + Math.floor(i / across) * (height + gap),
  }));
}

export interface PassportSpec extends SheetSpec {
  perRow: number;
}

export interface PassportGrid {
  /** Size the photos really get: smaller than asked when that many do not fit in a row. */
  width: number;
  height: number;
  /** How many fit in a row at the size asked for. */
  exactPerRow: number;
  slots: { x: number; y: number }[];
}

/** Rows of equal photos from the top of the page, so that the rest of it stays in one piece. */
export function passportGrid({ pageWidth, pageHeight, width, height, perRow, gap, margin }: PassportSpec): PassportGrid {
  const room = pageWidth - margin * 2;
  const scale = Math.min(1, (room - (perRow - 1) * gap) / perRow / width);
  const w = width * scale;
  const h = height * scale;
  const down = scale > 0 ? Math.max(0, Math.floor((pageHeight - margin * 2 + gap + 1e-6) / (h + gap))) : 0;
  return {
    width: w, height: h, exactPerRow: Math.max(0, Math.floor((room + gap) / (width + gap))),
    slots: Array.from({ length: perRow * down }, (_, i) => ({
      x: margin + (i % perRow) * (w + gap), y: margin + Math.floor(i / perRow) * (h + gap),
    })),
  };
}

/** Closest to the edge the first passport photo goes. */
export const SHEET_MARGIN_MM = 4;

export const gridFor = (settings: PassportSettings, page: { width_mm: number; height_mm: number }): PassportGrid => passportGrid({
  pageWidth: page.width_mm, pageHeight: page.height_mm, width: settings.width_mm, height: settings.height_mm,
  perRow: settings.perRow, gap: settings.gap, margin: SHEET_MARGIN_MM,
});

/** How many a page of an exact size takes: never more in a row than really fit. */
export const pagesNeeded = (first: number, following: number, total: number): number =>
  (total <= first ? 1 : following ? 1 + Math.ceil((total - first) / following) : Infinity);

/** The largest photos of which `total` fit on one page, or null when they would be smaller than a stamp. */
export function fitOnePage(settings: PassportSettings, page: { width_mm: number; height_mm: number }, total: number): { perRow: number; grid: PassportGrid } | null {
  for (let perRow = settings.perRow; perRow <= 20; perRow++) {
    const grid = gridFor({ ...settings, perRow }, page);
    if (grid.width < 15) return null;
    if (grid.slots.length >= total) return { perRow, grid };
  }
  return null;
}

export const countOf = (settings: PassportSettings, id: string): number => settings.counts[id] ?? settings.copies;

/** The part of a picture that fills a box of the given proportions. Cuts less from the top, where heads are. */
export function coverCrop(width: number, height: number, ratio: number): { x: number; y: number; width: number; height: number } {
  if (width / height > ratio) {
    const w = height * ratio;
    return { x: (width - w) / 2, y: 0, width: w, height };
  }
  const h = width / ratio;
  return { x: 0, y: (height - h) * COVER_TOP, width, height: h };
}

export const COVER_TOP = 0.3;

/** Lowest point that anything on the page reaches. */
export const contentBottom = (elements: (Box & { rotation_deg?: number; cutAround?: number })[]): number => Math.max(0, ...elements.map((el) => {
  const rad = ((el.rotation_deg ?? 0) * Math.PI) / 180;
  const half = (Math.abs(el.width_mm * Math.sin(rad)) + Math.abs(el.height_mm * Math.cos(rad))) / 2
    + cutReach(el) * (Math.abs(Math.sin(rad)) + Math.abs(Math.cos(rad)));
  return el.y_mm + el.height_mm / 2 + half;
}));

/** From the pictures to the cutting line. */
const CUT_GAP = 2;
/** A narrower strip is not worth keeping, and most printers cannot feed it. */
export const MIN_STRIP = 40;

/** Where to cut off the blank rest of a page, or null when too little is left. */
export function blankStrip(pageHeight: number, elements: PrintElement[]): { y: number; height: number } | null {
  if (!elements.length) return null;
  const y = contentBottom(elements) + CUT_GAP;
  return pageHeight - y >= MIN_STRIP ? { y, height: pageHeight - y } : null;
}

export const pieceName = (number: number): string => `P-${String(number).padStart(3, '0')}`;

/**
 * Where pdf-lib must draw a rotated image, in the units given. PDF measures up from the bottom and
 * turns images about their bottom-left corner, while the page turns them about their centre.
 */
export function pdfPlacement(el: PrintElement, pageHeight: number): { x: number; y: number; rotation: number } {
  const [ox, oy] = rotate(-el.width_mm / 2, -el.height_mm / 2, -el.rotation_deg);
  return {
    x: el.x_mm + el.width_mm / 2 + ox,
    y: pageHeight - el.y_mm - el.height_mm / 2 + oy,
    rotation: -el.rotation_deg,
  };
}
