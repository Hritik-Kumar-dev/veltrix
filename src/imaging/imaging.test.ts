import { describe, expect, it } from 'vitest';
import type { Pixels } from '../enhance/color';
import { bleed, copyAlpha } from './alpha';
import { FACTOR, isDrawing, upscale } from './upscale';

const make = (width: number, height: number, at: (x: number, y: number) => number[]): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(at(x, y), (y * width + x) * 4);
  return { width, height, data };
};

/** Stands in for the model: repeats every pixel. */
const repeat = async (input: Float32Array, width: number, height: number) => {
  const out = new Float32Array(3 * width * height * FACTOR * FACTOR);
  const w = width * FACTOR;
  for (let c = 0; c < 3; c++) for (let y = 0; y < height * FACTOR; y++) for (let x = 0; x < w; x++) {
    out[c * w * height * FACTOR + y * w + x] = input[c * width * height + Math.floor(y / FACTOR) * width + Math.floor(x / FACTOR)];
  }
  return out;
};

describe('enlarging', () => {
  it('joins its tiles without shifting or losing a pixel', async () => {
    const source = make(330, 170, (x, y) => [x % 256, y, (x * y) % 256, 255]);
    const big = await upscale(source, repeat, () => undefined);
    expect([big.width, big.height]).toEqual([1320, 680]);
    let wrong = 0;
    for (let y = 0; y < big.height; y += 3) for (let x = 0; x < big.width; x += 3) {
      const from = (Math.floor(y / 4) * 330 + Math.floor(x / 4)) * 4;
      for (let c = 0; c < 3; c++) if (Math.abs(big.data[(y * big.width + x) * 4 + c] - source.data[from + c]) > 1) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it('keeps cut-outs clear, without a dark line around them', () => {
    const cut = make(40, 40, (x) => (x < 20 ? [240, 200, 60, 255] : [0, 0, 0, 0]));
    bleed(cut);
    expect(cut.data[(10 * 40 + 21) * 4]).toBeGreaterThan(200);
    const big = make(160, 160, () => [240, 200, 60, 255]);
    copyAlpha(cut, big);
    expect([big.data[(80 * 160 + 40) * 4 + 3], big.data[(80 * 160 + 120) * 4 + 3]]).toEqual([255, 0]);
  });

  it('tells drawings from photos', () => {
    expect(isDrawing(make(200, 200, (x) => (x < 100 ? [240, 60, 60, 255] : [60, 90, 220, 255])))).toBe(true);
    expect(isDrawing(make(200, 200, (x, y) => [100 + ((x * 31 + y * 17) % 23), 90 + ((x * 7) % 19), 80, 255]))).toBe(false);
  });
});
