import { describe, expect, it } from 'vitest';
import { cutContour } from './contour.ts';
import type { Point } from './contour.ts';

const PX = 5;
/** Pixels of a picture of the given size in mm, solid where `inside` says so. x and y are in mm from the middle. */
const draw = (w: number, h: number, inside: (x: number, y: number) => boolean) => Float32Array.from({ length: w * PX * h * PX }, (_, i) => (
  inside(((i % (w * PX)) + 0.5) / PX - w / 2, (Math.floor(i / (w * PX)) + 0.5) / PX - h / 2) ? 1 : 0));
const contour = (w: number, h: number, space: number, inside: (x: number, y: number) => boolean) => cutContour(draw(w, h, inside), w * PX, h * PX, PX, space);
const holds = (line: Point[], x: number, y: number) => line.reduce((odd, [ax, ay], i) => {
  const [bx, by] = line[(i + 1) % line.length];
  return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
}, false);

describe('cutting outline', () => {
  it.each([0.2, 2, 5])('runs %s mm around a disc that touches its frame', (space) => {
    const lines = contour(40, 40, space, (x, y) => Math.hypot(x, y) < 20);
    expect(lines).toHaveLength(1);
    for (const [x, y] of lines[0]) expect(Math.abs(Math.hypot(x, y) - 20 - space)).toBeLessThan(0.2);
  });

  it('keeps off the picture everywhere, and goes straight across narrow notches', () => {
    // A comb: teeth of 4 mm with gaps of 2 mm between them, and one of 12 mm.
    const comb = (x: number, y: number) => y > 5 || (x < 3 ? ((x + 30) % 6) < 4 : x > 15);
    const [line, ...others] = contour(60, 30, 1, comb);
    expect(others).toHaveLength(0);
    for (let x = -29.5; x < 30; x += 0.5) for (let y = -14.5; y < 15; y += 0.5) if (comb(x, y)) expect(holds(line, x, y)).toBe(true);
    expect(holds(line, -25, 0)).toBe(true);
    expect(holds(line, 9, -10)).toBe(false);
  });

  it('gives separate parts a line each, and none to holes and specks', () => {
    const lines = contour(60, 30, 0.5, (x, y) => {
      const ring = Math.hypot(x + 18, y);
      return (ring < 11 && ring > 5) || (Math.abs(x - 18) < 8 && Math.abs(y) < 8) || Math.hypot(x, y) < 0.7;
    });
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line.length).toBeLessThan(120);
  });
});
