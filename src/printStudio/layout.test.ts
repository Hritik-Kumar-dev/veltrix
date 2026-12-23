import { describe, expect, it } from 'vitest';
import { rotateAround } from '../autoCrop/geometry.ts';
import {
  blankStrip, coverCrop, passportGrid, pdfPlacement, pictureBox, printDpi, resizeCursor, resizeElement, resolveSize, sheetSlots,
} from './layout.ts';
import type { ResizeHandle } from './layout.ts';
import type { PrintElement } from './types.ts';

const el: PrintElement = {
  id: 'a', sourceImageId: 'i', x_mm: 40, y_mm: 60, width_mm: 35, height_mm: 45, rotation_deg: 0, lockAspect: true, zIndex: 1,
};
type Box = Pick<PrintElement, 'x_mm' | 'y_mm' | 'width_mm' | 'height_mm'>;
/** Where a point of the element (0..1 across and down) lies on the page. */
const point = (b: Box, u: number, v: number, degrees: number) => rotateAround(
  { x: b.x_mm + b.width_mm * u, y: b.y_mm + b.height_mm * v },
  { x: b.x_mm + b.width_mm / 2, y: b.y_mm + b.height_mm / 2 }, degrees,
);

describe('page layout', () => {
  it.each<[ResizeHandle, number, string]>([
    ['nw', 0, 'nwse-resize'], ['e', 0, 'ew-resize'], ['sw', 90, 'nwse-resize'], ['s', 90, 'ew-resize'], ['nw', -90, 'nesw-resize'], ['n', 30, 'nesw-resize'], ['n', -180, 'ns-resize'],
  ])('points the arrow of handle %s at %s degrees along %s', (handle, rotation, cursor) => expect(resizeCursor(handle, rotation)).toBe(cursor));

  it.each<[ResizeHandle, number, number]>([['se', 0, 0], ['nw', 1, 1], ['n', 0.5, 1], ['e', 0, 0.5]])(
    'dragging %s keeps the opposite side in place on a rotated image', (handle, u, v) => {
      const turned = { ...el, rotation_deg: 33 };
      const next = resizeElement(turned, handle, 9, -6);
      const [before, after] = [point(turned, u, v, 33), point(next, u, v, 33)];
      expect(after.x).toBeCloseTo(before.x);
      expect(after.y).toBeCloseTo(before.y);
      expect(next.width_mm / next.height_mm).toBeCloseTo(35 / 45);
    },
  );

  it('never shrinks below a grabbable size', () => {
    expect(resizeElement({ ...el, lockAspect: false }, 'e', -500, 0).width_mm).toBe(5);
  });

  it.each([0, 30, -90, 180])('puts an image turned %d° at the same place in a PDF as on screen', (degrees) => {
    const placed = pdfPlacement({ ...el, rotation_deg: degrees }, 297);
    const corner = point(el, 0, 1, degrees);
    expect(placed.x).toBeCloseTo(corner.x);
    expect(placed.y).toBeCloseTo(297 - corner.y);
    expect(placed.rotation).toBeCloseTo(-degrees);
  });

  it('fits 25 photos of 35 × 45 mm on A4, all within the margin', () => {
    const slots = sheetSlots({ pageWidth: 210, pageHeight: 297, width: 35, height: 45, gap: 3, margin: 8 });
    expect(slots).toHaveLength(25);
    expect(Math.min(...slots.map((s) => s.x))).toBeGreaterThanOrEqual(8);
    expect(Math.max(...slots.map((s) => s.x + 35))).toBeLessThanOrEqual(202);
    expect(Math.max(...slots.map((s) => s.y + 45))).toBeLessThanOrEqual(289);
  });

  it('makes no slots when the photo is larger than the page', () => {
    expect(sheetSlots({ pageWidth: 100, pageHeight: 100, width: 120, height: 40, gap: 0, margin: 0 })).toEqual([]);
  });
});

describe('printed sizes', () => {
  it('keeps the side that was asked for and follows the picture with the other', () => {
    expect(resolveSize({ width_mm: 62.5, height_mm: 1, fixed: 'width', copies: 2 }, 0.5)).toMatchObject({ width_mm: 62.5, height_mm: 125 });
    expect(resolveSize({ width_mm: 1, height_mm: 40, fixed: 'height', copies: 1 }, 2)).toMatchObject({ width_mm: 80, height_mm: 40 });
    expect(resolveSize({ width_mm: 70, height_mm: 40, fixed: 'both', copies: 1 }, 1)).toMatchObject({ width_mm: 70, height_mm: 40 });
    expect(resolveSize(undefined, 0.5)).toMatchObject({ width_mm: 40, height_mm: 80, copies: 1 });
  });

  it('never stretches a picture that changed shape after it was placed', () => {
    const el = { id: 'a', sourceImageId: 'i', x_mm: 10, y_mm: 10, width_mm: 60, height_mm: 60, rotation_deg: 0, lockAspect: true, zIndex: 1 };
    expect(pictureBox(el, 0.5)).toMatchObject({ x_mm: 25, y_mm: 10, width_mm: 30, height_mm: 60 });
    expect(pictureBox({ ...el, lockAspect: false }, 0.5)).toMatchObject({ width_mm: 60, height_mm: 60 });
  });

  it('knows how sharp a print will be', () => {
    expect(printDpi({ width: 300, height: 600 }, 25.4, 50.8)).toBe(300);
  });
});

describe('passport sheets', () => {
  const a4 = { pageWidth: 210, pageHeight: 297, gap: 1, margin: 4 };

  it('fits six in a row across an A4 page by making them a little smaller', () => {
    const { width, height, exactPerRow, slots } = passportGrid({ ...a4, width: 35, height: 45, perRow: 6 });
    expect(width).toBeCloseTo(32.83, 2);
    expect(width / height).toBeCloseTo(35 / 45, 6);
    expect(exactPerRow).toBe(5);
    expect(slots[5].x + width).toBeCloseTo(206, 6);
    expect(slots[6]).toEqual({ x: 4, y: 4 + height + 1 });
  });

  it('keeps the exact size when that many fit', () => {
    const { width, height, slots } = passportGrid({ ...a4, width: 35, height: 45, perRow: 5 });
    expect([width, height]).toEqual([35, 45]);
    expect(slots).toHaveLength(30);
  });

  it('crops to fill, less from the top than from the bottom', () => {
    const crop = coverCrop(300, 500, 0.75);
    expect(crop).toMatchObject({ x: 0, width: 300, height: 400 });
    expect(crop.y).toBeCloseTo(30, 6);
    expect(coverCrop(500, 300, 1)).toEqual({ x: 100, y: 0, width: 300, height: 300 });
  });
});

describe('the blank rest of a page', () => {
  it('starts below the lowest picture, turned ones included', () => {
    const flat = { ...el, x_mm: 20, y_mm: 10, width_mm: 100, height_mm: 50 };
    expect(blankStrip(297, [flat])).toEqual({ y: 62, height: 235 });
    expect(blankStrip(297, [{ ...flat, rotation_deg: 90 }])!.y).toBeCloseTo(87, 6);
  });

  it('is nothing on an empty page or when too little is left', () => {
    expect(blankStrip(297, [])).toBeNull();
    expect(blankStrip(297, [{ ...el, y_mm: 220 }])).toBeNull();
  });
});
