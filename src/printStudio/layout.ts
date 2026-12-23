/** Placing, resizing and rotating things on a page. Pure, in millimetres. */

import type { PrintElement } from './types';

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type Box = Pick<PrintElement, 'x_mm' | 'y_mm' | 'width_mm' | 'height_mm'>;

const MIN_SIZE = 5;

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
