/** Enlarges a picture four times in overlapping tiles, so memory use does not grow with its size. */

import type { Pixels } from '../enhance/color.ts';

export const FACTOR = 4;
const TILE = 160;
/** Extra pixels around each tile that are thrown away: without them, tile borders show as a grid. */
const PAD = 10;

export type RunTile = (input: Float32Array, width: number, height: number) => Promise<Float32Array>;

export async function upscale(source: Pixels, run: RunTile, onProgress: (share: number) => void): Promise<Pixels> {
  const { width, height, data } = source;
  const outWidth = width * FACTOR;
  const out = new Uint8ClampedArray(outWidth * height * FACTOR * 4);
  const across = Math.ceil(width / TILE);
  const down = Math.ceil(height / TILE);
  const side = TILE + PAD * 2;

  for (let n = 0; n < across * down; n++) {
    const left = (n % across) * TILE;
    const top = Math.floor(n / across) * TILE;
    // Every tile has the same size, repeating the border: a new size would make the runtime plan anew.
    const input = new Float32Array(3 * side * side);
    for (let y = 0; y < side; y++) {
      const sy = Math.max(0, Math.min(height - 1, top + y - PAD));
      for (let x = 0; x < side; x++) {
        const from = (sy * width + Math.max(0, Math.min(width - 1, left + x - PAD))) * 4;
        for (let c = 0; c < 3; c++) input[c * side * side + y * side + x] = data[from + c] / 255;
      }
    }
    const result = await run(input, side, side);
    const big = side * FACTOR;
    const right = Math.min(TILE, width - left) * FACTOR;
    const bottom = Math.min(TILE, height - top) * FACTOR;
    for (let y = 0; y < bottom; y++) {
      for (let x = 0; x < right; x++) {
        const from = (y + PAD * FACTOR) * big + x + PAD * FACTOR;
        const to = ((top * FACTOR + y) * outWidth + left * FACTOR + x) * 4;
        for (let c = 0; c < 3; c++) out[to + c] = result[c * big * big + from] * 255;
        out[to + 3] = 255;
      }
    }
    onProgress((n + 1) / (across * down));
  }
  return { width: outWidth, height: height * FACTOR, data: out };
}

/**
 * Whether a picture is drawn: large areas of exactly one colour, which no photo has. Decides which
 * model enlarges it.
 */
export function isDrawing({ width, height, data }: Pixels): boolean {
  let flat = 0;
  let seen = 0;
  const step = Math.max(1, Math.round(Math.min(width, height) / 160));
  for (let y = 0; y < height - 2; y += step) {
    for (let x = 0; x < width - 2; x += step) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 128) continue;
      const darkOrWhite = Math.max(data[i], data[i + 1], data[i + 2]) < 6 || Math.min(data[i], data[i + 1], data[i + 2]) > 249;
      // Burnt-out white and black say nothing: photos have them too.
      if (darkOrWhite) continue;
      seen++;
      const near = [i + 8, i + width * 8];
      if (near.every((j) => Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]) <= 3)) flat++;
    }
  }
  return seen > 50 && flat / seen > 0.55;
}
