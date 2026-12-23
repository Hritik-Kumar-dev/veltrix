import { describe, expect, it } from 'vitest';
import type { Pixels } from '../enhance/color';
import { cutOut, dropSpecks, eraseArea, keyOut, plainBackdrop, refineMatte, resizeMatte, settle, trimRim, visibleBox } from './matte';

const SIZE = 120;
const RED = [200, 30, 40];
const cover = (x: number, y: number, r = 40) => Math.max(0, Math.min(1, r + 0.5 - Math.hypot(x + 0.5 - 60, y + 0.5 - 60)));

/** A red disc with a white middle on a plain backdrop, with smooth edges. */
function disc(back: number[], hole = 15): Pixels {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const a = cover(x, y);
    const inner = cover(x, y, hole);
    for (let c = 0; c < 3; c++) data[(y * SIZE + x) * 4 + c] = (RED[c] * (1 - inner) + 255 * inner) * a + back[c] * (1 - a);
    data[(y * SIZE + x) * 4 + 3] = 255;
  }
  return { width: SIZE, height: SIZE, data };
}
const at = (x: number, y: number) => y * SIZE + x;

describe('drawings on a plain background', () => {
  it('recognises a plain backdrop, and a busy one', () => {
    expect(plainBackdrop(disc([255, 255, 255]))).toEqual([255, 255, 255]);
    const busy = disc([255, 255, 255]);
    for (let i = 0; i < busy.data.length; i++) if (i % 4 !== 3) busy.data[i] = (i * 7919) % 256;
    expect(plainBackdrop(busy)).toBeNull();
  });

  it('keeps white parts inside the drawing', () => {
    const matte = keyOut(disc([255, 255, 255]), [255, 255, 255]);
    expect(matte[at(60, 60)]).toBe(1);
    expect(matte[at(5, 5)]).toBe(0);
    let worst = 0;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) worst = Math.max(worst, Math.abs(matte[at(x, y)] - cover(x, y)));
    expect(worst).toBeLessThan(0.2);
  });
});

describe('erasing one area', () => {
  it('takes the white middle out and nothing else', () => {
    const left = eraseArea(disc([255, 255, 255]), 60, 60);
    expect([left[at(60, 60)], left[at(60, 30)], left[at(5, 5)]]).toEqual([0, 1, 1]);
  });
});

describe('clean edges', () => {
  it('leaves no rim of the old background', () => {
    const pixels = disc([20, 220, 60], 0);
    cutOut(pixels, Float32Array.from({ length: SIZE * SIZE }, (_, i) => cover(i % SIZE, Math.floor(i / SIZE))), 6);
    for (let i = 0; i < SIZE * SIZE; i++) {
      if (pixels.data[i * 4 + 3] < 12) continue;
      expect(Math.abs(pixels.data[i * 4] - RED[0])).toBeLessThan(14);
      expect(Math.abs(pixels.data[i * 4 + 1] - RED[1])).toBeLessThan(14);
    }
    expect(visibleBox(pixels)).toEqual({ x: 20, y: 20, width: 80, height: 80 });
  });

  it('pulls a blurred outline back onto the real edge', () => {
    const pixels = disc([240, 240, 235], 0);
    const small = 30;
    const rough = Float32Array.from({ length: small * small }, (_, i) => cover((i % small) * 4 + 1.5, Math.floor(i / small) * 4 + 1.5));
    const error = (matte: Float32Array) =>
      matte.reduce((sum, a, i) => sum + Math.abs(a - cover(i % SIZE, Math.floor(i / SIZE))), 0) / (2 * Math.PI * 40);
    const refined = error(refineMatte(rough, small, small, pixels));
    // Average distance from the true outline, in pixels.
    expect(refined).toBeLessThan(0.55);
    expect(refined).toBeLessThan(error(resizeMatte(rough, small, small, SIZE, SIZE)) * 0.7);
  });

  it('trims a rim of background that came along', () => {
    const pixels = disc([20, 40, 30], 0);
    const wide = Float32Array.from({ length: SIZE * SIZE }, (_, i) => cover(i % SIZE, Math.floor(i / SIZE), 43));
    const matte = trimRim(wide, pixels, 3);
    expect(matte[at(60, 18)]).toBeLessThan(0.1);
    expect(matte[at(60, 22)]).toBeGreaterThan(0.9);
    expect(matte[at(60, 60)]).toBe(1);
  });

  it('decides half see-through areas but keeps soft edges soft', () => {
    const ghost = new Float32Array(SIZE * SIZE).fill(0.3);
    expect(Math.max(...settle(ghost, SIZE, SIZE, 8))).toBe(0);
    const edge = Float32Array.from({ length: SIZE * SIZE }, (_, i) => Math.max(0, Math.min(1, ((i % SIZE) - 57) / 6)));
    expect(settle(edge, SIZE, SIZE, 10)[at(59, 60)]).toBeCloseTo(1 / 3, 1);
  });

  it('drops specks and closes pinholes, but keeps a real gap', () => {
    const matte = Float32Array.from({ length: SIZE * SIZE }, (_, i) => (i % SIZE < 60 ? 1 : 0));
    matte[at(90, 90)] = 1;
    matte[at(20, 20)] = 0;
    for (let y = 40; y < 52; y++) for (let x = 20; x < 32; x++) matte[at(x, y)] = 0;
    const out = dropSpecks(matte, SIZE, SIZE, 0.001);
    expect([out[at(90, 90)], out[at(20, 20)], out[at(25, 45)]]).toEqual([0, 1, 0]);
  });
});
