import { describe, expect, it } from 'vitest';
import { countCells, emptyGrid, fillRect, getCell, gridFrom, growGrid, packGrid, stamp, turnGrid, unpackGrid } from './bitGrid';
import type { BitGrid } from './bitGrid';
import { nest } from './nest';
import type { NestItem, NestOptions, NestResult } from './nest';

const A4 = { width: 210, height: 297 };
const options: NestOptions = { gap: 2, margin: 5, turn: true, budgetMs: 300 };
const box = (w: number, h: number) => gridFrom(Math.ceil(w), Math.ceil(h), () => true);
const disc = (d: number) => gridFrom(d, d, (x, y) => Math.hypot(x + 0.5 - d / 2, y + 0.5 - d / 2) <= d / 2);
const wedge = (w: number, h: number) => gridFrom(w, h, (x, y) => x / w <= (y + 1) / h);
const copies = (n: number, width: number, height: number, outline: BitGrid, name = 'p'): NestItem[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${name}${i}`, width, height, outline }));

/** Rebuild the pages from the result alone and check that nothing touches, leaves the page or goes missing. */
function check(items: NestItem[], result: NestResult, { gap, margin }: NestOptions, page = A4, used?: BitGrid) {
  const sheets = new Map<number, BitGrid>();
  expect(result.placements.map((p) => p.id).sort()).toEqual(items.map((i) => i.id).filter((id) => !result.tooLarge.includes(id)).sort());
  for (const p of result.placements) {
    const item = items.find((i) => i.id === p.id)!;
    const quarter = ((p.rotation + 360) % 360) / 90;
    const [w, h] = quarter % 2 ? [item.height, item.width] : [item.width, item.height];
    expect(p.cx - w / 2).toBeGreaterThanOrEqual(margin - 1e-6);
    expect(p.cy - h / 2).toBeGreaterThanOrEqual(margin - 1e-6);
    expect(p.cx + w / 2).toBeLessThanOrEqual(page.width - margin + 1e-6);
    expect(p.cy + h / 2).toBeLessThanOrEqual(page.height - margin + 1e-6);
    const taken = sheets.get(p.sheet) ?? emptyGrid(Math.ceil(page.width), Math.ceil(page.height));
    if (!sheets.has(p.sheet) && used && p.sheet === 0) stamp(taken, used, 0, 0);
    sheets.set(p.sheet, taken);
    const x = Math.floor(p.cx - w / 2 + 1e-6);
    const y = Math.floor(p.cy - h / 2 + 1e-6);
    const before = countCells(taken);
    const near = emptyGrid(taken.width, taken.height);
    stamp(near, growGrid(turnGrid(item.outline, quarter), Math.max(0, gap - 1)), x - Math.ceil(Math.max(0, gap - 1)), y - Math.ceil(Math.max(0, gap - 1)));
    let clash = 0;
    for (let i = 0; i < near.words.length; i++) if (near.words[i] & taken.words[i]) clash++;
    expect(clash).toBe(0);
    stamp(taken, turnGrid(item.outline, quarter), x, y);
    expect(countCells(taken)).toBe(before + countCells(item.outline));
  }
  return sheets.size;
}

describe('bit grid', () => {
  it('turns, grows and stores shapes', () => {
    const g = wedge(40, 25);
    expect(turnGrid(turnGrid(g, 1), 3).words).toEqual(g.words);
    expect(getCell(turnGrid(gridFrom(3, 2, (x, y) => x === 0 && y === 0), 1), 1, 0)).toBe(true);
    expect(growGrid(box(4, 4), 0).words).toEqual(box(4, 4).words);
    expect(countCells(growGrid(box(1, 1), 1))).toBe(9);
    expect(unpackGrid(packGrid(g))).toEqual(g);
  });

  it('drops what falls outside the page', () => {
    const page = emptyGrid(40, 10);
    stamp(page, box(10, 4), -5, -2);
    stamp(page, box(10, 4), 35, 8);
    expect(countCells(page)).toBe(20);
  });
});

describe('nest', () => {
  it('fills a page with ID photos as well as a perfect grid', () => {
    const items = copies(25, 35, 45, box(35, 45));
    const result = nest(items, [], A4, options);
    expect(check(items, result, options)).toBe(1);
  });

  it('turns pictures when that saves paper, and not when told to keep them upright', () => {
    const items = copies(2, 190, 60, box(190, 60));
    const tall = copies(1, 250, 60, box(250, 60));
    expect(nest(items, [], A4, options).placements).toHaveLength(2);
    expect(nest(tall, [], A4, options).placements[0].rotation % 180).not.toBe(0);
    expect(nest(tall, [], A4, { ...options, turn: false }).tooLarge).toEqual(['p0']);
  });

  it('uses the outline, so cut-outs sit inside each other’s empty corners', () => {
    const outlines = copies(4, 180, 130, wedge(180, 130));
    const boxes = copies(4, 180, 130, box(180, 130));
    expect(check(outlines, nest(outlines, [], A4, options), options)).toBe(1);
    expect(check(boxes, nest(boxes, [], A4, options), options)).toBe(2);
  });

  it('keeps round cake toppers apart and on the page, at odd sizes', () => {
    const items = [...copies(9, 60, 60, disc(60)), ...copies(6, 33.4, 47.7, box(33.4, 47.7), 'q')];
    const result = nest(items, [], A4, options);
    check(items, result, options);
    expect(result.tries).toBeGreaterThan(4);
  });

  it('fills the free part of a used sheet before starting a new one', () => {
    const used = emptyGrid(210, 297);
    fillRect(used, 0, 0, 210, 180);
    const items = copies(5, 60, 90, box(60, 90));
    const result = nest(items, [{ ...A4, used }], A4, options);
    check(items, result, options, A4, used);
    expect(result.placements.filter((p) => p.sheet === 0)).toHaveLength(3);
    expect(result.placements.filter((p) => p.sheet === 0).every((p) => p.cy - 45 >= 182)).toBe(true);
  });

  it('tilts pictures without letting them touch or leave the page', () => {
    // A thin bar, at 0, 30 and 60 degrees.
    const bar = (deg: number) => {
      const rad = (deg * Math.PI) / 180;
      const [c, s] = [Math.cos(rad), Math.sin(rad)];
      const [w, h] = [Math.ceil(120 * c + 20 * s), Math.ceil(120 * s + 20 * c)];
      return gridFrom(w, h, (x, y) => [0, 0.5, 1].some((a) => [0, 0.5, 1].some((b) => {
        const [u, v] = [x + a - w / 2, y + b - h / 2];
        return Math.abs(u * c + v * s) <= 60 && Math.abs(v * c - u * s) <= 10;
      })));
    };
    const angled = [30, 60].map((rotation) => ({ rotation, outline: bar(rotation) }));
    const items = copies(9, 120, 20, bar(0)).map((item) => ({ ...item, angled }));
    const { placements } = nest(items, [], { width: 130, height: 297 }, options);
    expect(placements).toHaveLength(9);
    const corners = (p: (typeof placements)[number]) => [[-60, -10], [60, -10], [60, 10], [-60, 10]].map(([u, v]) => {
      const rad = (p.rotation * Math.PI) / 180;
      return [p.cx + u * Math.cos(rad) - v * Math.sin(rad), p.cy + u * Math.sin(rad) + v * Math.cos(rad)];
    });
    for (const p of placements) for (const [x, y] of corners(p)) {
      expect(x).toBeGreaterThanOrEqual(5 - 1e-6);
      expect(x).toBeLessThanOrEqual(125 + 1e-6);
      expect(y).toBeGreaterThanOrEqual(5 - 1e-6);
      expect(y).toBeLessThanOrEqual(292 + 1e-6);
    }
    // Two rectangles are apart when some side of one has the other wholly beyond it.
    const apart = (a: number[][], b: number[][]) => [a, b].some((shape) => shape.some((from, i) => {
      const to = shape[(i + 1) % 4];
      const beyond = ([x, y]: number[]) => (to[1] - from[1]) * (x - from[0]) - (to[0] - from[0]) * (y - from[1]);
      return (shape === a ? b : a).every((point) => beyond(point) > 0);
    }));
    for (const [i, p] of placements.entries()) for (const q of placements.slice(i + 1)) {
      if (p.sheet === q.sheet) expect(apart(corners(p), corners(q))).toBe(true);
    }
  });

  it('says which pictures no page can hold', () => {
    const items = [...copies(1, 400, 400, box(400, 400), 'big'), ...copies(1, 50, 50, box(50, 50))];
    const result = nest(items, [], A4, options);
    expect(result.tooLarge).toEqual(['big0']);
    expect(result.placements).toHaveLength(1);
  });

  it('packs a mixed order of fifty pictures in reasonable time', () => {
    const items = [...copies(10, 80, 80, disc(80), 'a'), ...copies(20, 50, 70, wedge(50, 70), 'b'), ...copies(20, 30, 40, box(30, 40), 'c')];
    const began = performance.now();
    const result = nest(items, [], A4, options);
    expect(performance.now() - began).toBeLessThan(3000);
    check(items, result, options);
  });
});
