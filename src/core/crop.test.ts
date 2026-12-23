import { describe, expect, it } from 'vitest';
import { distance, quadSize, rotateAround } from '../autoCrop/geometry.ts';
import type { Point, Quad } from '../autoCrop/geometry.ts';
import { cropFromQuad, cropResult, dragHandle, fullCrop, normaliseDegrees, quarterTurn, toRectangle, withRatio, withTilt } from './crop.ts';

const image = { width: 1200, height: 900 };
const inBounds = (q: Quad) =>
  q.every((p) => p.x >= -0.1 && p.y >= -0.1 && p.x <= image.width + 0.1 && p.y <= image.height + 0.1);

/** A flat w × h print seen by a camera, turned and leaning away. Focal length in pixels. */
function photographed(w: number, h: number, turn: number, leanX: number, leanY: number, focal = 1100): Quad {
  const [ax, ay] = [(leanX * Math.PI) / 180, (leanY * Math.PI) / 180];
  const flat: Point[] = [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }];
  return flat.map((p) => {
    const { x, y } = rotateAround(p, { x: 0, y: 0 }, turn);
    const y1 = y * Math.cos(ax);
    const z1 = y * Math.sin(ax);
    const x2 = x * Math.cos(ay) + z1 * Math.sin(ay);
    const depth = focal - x * Math.sin(ay) + z1 * Math.cos(ay);
    return { x: (x2 * focal) / depth + image.width / 2, y: (y1 * focal) / depth + image.height / 2 };
  }) as Quad;
}

describe('crop', () => {
  it('starts as the whole image', () => {
    expect(cropResult(fullCrop(image), image)).toMatchObject(image);
  });

  it('returns to the start after four quarter turns', () => {
    const start = cropFromQuad(photographed(350, 450, 7, 12, -8));
    let crop = start;
    for (let i = 0; i < 4; i++) crop = quarterTurn(crop, 1, image);
    crop.corners.forEach((p, i) => expect(distance(p, start.corners[i])).toBeLessThan(1e-6));
    expect(normaliseDegrees(crop.tilt - start.tilt)).toBeCloseTo(0);
  });

  it('swaps width and height on a quarter turn', () => {
    const turned = cropResult(quarterTurn(fullCrop(image), 1, image), image);
    expect([turned.width, turned.height]).toEqual([image.height, image.width]);
  });

  it('keeps a fixed ratio through a quarter turn', () => {
    const { width, height } = cropResult(quarterTurn(withRatio(fullCrop(image), 35 / 45, image), 1, image), image);
    expect(width / height).toBeCloseTo(35 / 45, 1);
  });

  it.each([-170, -90, -30, -3, 0, 12, 45, 120])('stays inside the image when tilted %d°', (tilt) => {
    expect(inBounds(withTilt(fullCrop(image), tilt, image).corners)).toBe(true);
  });

  it('keeps the frame straight and inside however a corner is dragged', () => {
    const crop = withTilt(withRatio(fullCrop(image), 1, image), 10, image);
    for (const delta of [{ x: 400, y: 30 }, { x: -900, y: -900 }, { x: 5000, y: 5000 }]) {
      const { corners: [tl, tr, br, bl] } = dragHandle(crop, 'se', delta, image);
      expect(inBounds([tl, tr, br, bl])).toBe(true);
      expect(distance(tl, tr)).toBeCloseTo(distance(bl, br), 3);
      expect(distance(tl, tr) / distance(tl, bl)).toBeCloseTo(1, 3);
    }
  });

  it('turns four free corners into a rectangle of the wanted ratio', () => {
    const { width, height } = quadSize(toRectangle(cropFromQuad(photographed(300, 400, 5, 15, 10)), 0.75, image).corners);
    expect(width / height).toBeCloseTo(0.75, 3);
  });

  it.each([[0, 25, 0], [0, 0, -25], [12, 20, 18], [-95, -24, 16], [175, 15, -22]])(
    'recovers the true proportions of a photo turned %d° and leaning %d° / %d°', (turn, leanX, leanY) => {
      const { width, height } = cropResult(cropFromQuad(photographed(350, 450, turn, leanX, leanY)), image);
      expect(Math.abs(width / height / (350 / 450) - 1)).toBeLessThan(0.02);
    },
  );

  it('trims a perspective crop to exact ID proportions', () => {
    const crop = cropFromQuad(photographed(400, 450, 4, 10, 10), 35 / 45);
    const { width, height, corners } = cropResult(crop, image);
    expect(width / height).toBeCloseTo(35 / 45, 1);
    expect(inBounds(corners)).toBe(true);
  });
});
