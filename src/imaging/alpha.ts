import { blur } from '../enhance/color.ts';
import type { Pixels } from '../enhance/color.ts';
import { resizeMatte } from '../background/matte.ts';

const isOpaque = ({ data }: Pixels): boolean => {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return false;
  return true;
};

/**
 * Files forget the colour of fully clear pixels. Spread the subject's colour into them, or an enlarged
 * cut-out gets a dark line all around.
 */
export function bleed(pixels: Pixels, radius = 5): void {
  if (isOpaque(pixels)) return;
  const { width, height, data } = pixels;
  const n = width * height;
  const weight = Float32Array.from({ length: n }, (_, i) => data[i * 4 + 3] / 255);
  const sum = blur(weight, width, height, radius);
  const plane = new Float32Array(n);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) plane[i] = data[i * 4 + c] * weight[i];
    const near = blur(plane, width, height, radius);
    for (let i = 0; i < n; i++) {
      if (weight[i] < 0.5) data[i * 4 + c] = sum[i] > 1e-3 ? near[i] / sum[i] : 255;
    }
  }
}

/** Give an enlarged picture the see-through parts of the one it was made from. */
export function copyAlpha(from: Pixels, to: Pixels): void {
  if (isOpaque(from)) return;
  const alpha = Float32Array.from({ length: from.width * from.height }, (_, i) => from.data[i * 4 + 3]);
  const large = resizeMatte(alpha, from.width, from.height, to.width, to.height);
  // Enlarging widens the soft edge as well: narrow it again.
  for (let i = 0; i < large.length; i++) to.data[i * 4 + 3] = (large[i] - 127.5) * 2.2 + 127.5;
}
