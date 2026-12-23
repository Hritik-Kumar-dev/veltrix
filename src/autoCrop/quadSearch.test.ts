import { describe, expect, it } from 'vitest';
import { distance, quadContains, solveHomography } from './geometry.ts';
import type { Quad } from './geometry.ts';
import { peelMargin } from './peelMargin.ts';
import { findQuad, refineQuad } from './quadSearch.ts';
import type { Raster } from './quadSearch.ts';

type Rgb = [number, number, number];

/** Draws quads over a plain ground, anti-aliased, with a little fixed noise. */
function draw(width: number, height: number, ground: Rgb, shapes: [Quad, Rgb][]): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 7;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        let colour = ground;
        for (const [quad, fill] of shapes) if (quadContains(quad, { x: x + ox, y: y + oy })) colour = fill;
        colour.forEach((v, c) => { sum[c] += v / 4; });
      }
      seed = (seed * 16807) % 2147483647;
      const noise = (seed / 2147483647 - 0.5) * 6;
      data.set([...sum.map((v) => v + noise), 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

const worst = (a: Quad, b: Quad) => Math.max(...a.map((p, i) => distance(p, b[i])));
const print: Quad = [{ x: 132, y: 74 }, { x: 268, y: 88 }, { x: 260, y: 262 }, { x: 118, y: 250 }];
const face = [{ x: 190, y: 160 }];
const options = { maxLean: 14, contains: face, minArea: 4000, maxArea: 90000, aspects: [35 / 45], prefer: { area: 23000 } };

describe('finding a photo', () => {
  it('finds a leaning print and refines it to under a pixel', () => {
    const raster = draw(400, 340, [225, 224, 220], [[print, [70, 110, 160]]]);
    const match = findQuad(raster, options);
    expect(match).not.toBeNull();
    expect(worst(match!.quad, print)).toBeLessThan(5);
    expect(worst(refineQuad(raster, match!.quad, 5), print)).toBeLessThan(1);
  });

  it('follows the photo, not the edge of its shadow, where the photo is pale', () => {
    // Dark on the left, nearly the colour of the shadow on the right.
    const [tl, tr, br, bl] = print;
    const mid = { x: (bl.x + br.x) / 2, y: (bl.y + br.y) / 2 };
    const top = { x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2 };
    const shadow = print.map((p) => ({ x: p.x + 2, y: p.y + 5 })) as Quad;
    const raster = draw(400, 340, [236, 234, 226], [
      [shadow, [186, 184, 178]], [print, [150, 170, 190]], [[tl, top, mid, bl], [40, 70, 60]],
    ]);
    const off = print.map((p, i) => ({ x: p.x, y: p.y + [0, 0, 3, 1][i] })) as Quad;
    expect(worst(refineQuad(raster, off, 8), print)).toBeLessThan(1.2);
  });

  it('corrects an estimate that is off in opposite directions at the two ends', () => {
    const raster = draw(400, 340, [225, 224, 220], [[print, [70, 110, 160]]]);
    const skewed = print.map((p, i) => ({ x: p.x, y: p.y + [0, 0, 5, -5][i] })) as Quad;
    expect(worst(refineQuad(raster, skewed, 6), print)).toBeLessThan(1);
  });

  it('finds nothing on an empty page', () => {
    const match = findQuad(draw(400, 340, [225, 224, 220], []), options);
    expect(match?.score ?? 0).toBeLessThan(0.5);
  });

  it('peels a white margin down to the picture', () => {
    const h = solveHomography([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], print)!;
    const at = (u: number, v: number) => {
      const w = h[6] * u + h[7] * v + h[8];
      return { x: (h[0] * u + h[1] * v + h[2]) / w, y: (h[3] * u + h[4] * v + h[5]) / w };
    };
    const picture: Quad = [at(0.06, 0.05), at(0.94, 0.05), at(0.94, 0.95), at(0.06, 0.95)];
    const raster = draw(400, 340, [90, 80, 70], [[print, [246, 246, 244]], [picture, [70, 110, 160]]]);
    expect(worst(peelMargin(raster, print), picture)).toBeLessThan(2);
  });
});
