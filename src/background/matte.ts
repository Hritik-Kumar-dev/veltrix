/**
 * Turns a rough cut-out from the model into a clean one at the picture's own size: the edge follows
 * the real pixels, and the old background no longer shines through hair and soft edges.
 */

import { blur } from '../enhance/color.ts';
import type { Pixels } from '../enhance/color.ts';

/** How much of each pixel belongs to the subject, 0 to 1. */
export type Matte = Float32Array;

export function resizeMatte(matte: Matte, w: number, h: number, width: number, height: number): Matte {
  if (w === width && h === height) return matte;
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const sy = Math.max(0, Math.min(h - 1, ((y + 0.5) * h) / height - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(h - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width; x++) {
      const sx = Math.max(0, Math.min(w - 1, ((x + 0.5) * w) / width - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(w - 1, x0 + 1);
      const fx = sx - x0;
      const a = matte[y0 * w + x0] * (1 - fx) + matte[y0 * w + x1] * fx;
      const b = matte[y1 * w + x0] * (1 - fx) + matte[y1 * w + x1] * fx;
      out[y * width + x] = a * (1 - fy) + b * fy;
    }
  }
  return out;
}

/**
 * Guided filter: moves the soft edge of an enlarged matte onto the edges in the picture itself. Only
 * the band around the outline changes; what is clearly inside or outside stays as it is.
 */
export function followEdges(matte: Matte, { width, height, data }: Pixels, radius: number): Matte {
  if (radius < 1) return matte;
  const n = matte.length;
  const channel = (c: number) => {
    const plane = new Float32Array(n);
    for (let i = 0; i < n; i++) plane[i] = data[i * 4 + c] / 255;
    return plane;
  };
  const soften = (plane: Float32Array) => blur(plane, width, height, radius);
  const meanP = soften(matte);
  const best = new Float32Array(n);
  const weight = new Float32Array(n);
  const work = new Float32Array(n);
  // One channel at a time, weighted by how well it explains the matte: a third of the memory of the full form.
  for (let c = 0; c < 3; c++) {
    const guide = channel(c);
    const meanI = soften(guide);
    for (let i = 0; i < n; i++) work[i] = guide[i] * matte[i];
    const a = soften(work);
    for (let i = 0; i < n; i++) work[i] = guide[i] * guide[i];
    const variance = soften(work);
    const b = new Float32Array(n);
    const trust = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const cov = a[i] - meanI[i] * meanP[i];
      const spread = Math.max(0, variance[i] - meanI[i] * meanI[i]);
      a[i] = cov / (spread + 1e-4);
      b[i] = meanP[i] - a[i] * meanI[i];
      trust[i] = (cov * cov) / (spread + 1e-4);
    }
    const sa = soften(a);
    const sb = soften(b);
    for (let i = 0; i < n; i++) {
      const t = trust[i] + 1e-7;
      best[i] += (sa[i] * guide[i] + sb[i]) * t;
      weight[i] += t;
    }
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const near = meanP[i] > 0.004 && meanP[i] < 0.996;
    out[i] = near ? Math.max(0, Math.min(1, best[i] / weight[i])) : matte[i];
  }
  return out;
}

/** Drop the faint haze a model leaves behind and close pinholes, keeping soft edges soft. */
export function firm(matte: Matte, low = 0.06, high = 0.94): Matte {
  return matte.map((a) => Math.max(0, Math.min(1, (a - low) / (high - low))));
}

/**
 * Decide areas the model left half see-through. A true soft edge has solid subject on one side and
 * background on the other close by; a wide grey area has not, and prints as a ghost.
 */
export function settle(matte: Matte, width: number, height: number, reach: number): Matte {
  const solid = blur(matte.map((a) => (a > 0.9 ? 1 : 0)), width, height, reach);
  const clear = blur(matte.map((a) => (a < 0.1 ? 1 : 0)), width, height, reach);
  return matte.map((a, i) => {
    if (a <= 0 || a >= 1) return a;
    const edge = Math.min(1, Math.min(solid[i], clear[i]) / 0.08);
    const decided = Math.max(0, Math.min(1, (a - 0.5) * 8 + 0.5));
    return a * edge + decided * (1 - edge);
  });
}

/**
 * Along the outline, let colour decide: a pixel that looks like the background next to it rather than
 * like the subject is a rim the model took along. Thin parts such as whiskers have no inside to
 * compare with and are left as they are.
 */
export function trimRim(matte: Matte, { width, height, data }: Pixels, radius: number): Matte {
  const n = matte.length;
  const around = blur(matte, width, height, radius);
  const inside = new Float32Array(n);
  const outside = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    inside[i] = around[i] > 0.985 ? 1 : 0;
    outside[i] = around[i] < 0.015 ? 1 : 0;
  }
  const reach = radius * 3;
  const insideSum = blur(inside, width, height, reach);
  const outsideSum = blur(outside, width, height, reach);
  const along = new Float32Array(n);
  const apart = new Float32Array(n);
  const plane = new Float32Array(n);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) plane[i] = data[i * 4 + c] * inside[i];
    const front = blur(plane, width, height, reach);
    for (let i = 0; i < n; i++) plane[i] = data[i * 4 + c] * outside[i];
    const back = blur(plane, width, height, reach);
    for (let i = 0; i < n; i++) {
      if (insideSum[i] < 0.02 || outsideSum[i] < 0.02) continue;
      const behind = back[i] / outsideSum[i];
      const step = front[i] / insideSum[i] - behind;
      along[i] += (data[i * 4 + c] - behind) * step;
      apart[i] += step * step;
    }
  }
  const out = matte.slice();
  for (let i = 0; i < n; i++) {
    // Sides that look alike cannot be told apart by colour.
    if (apart[i] < 2500 || matte[i] <= 0) continue;
    const share = along[i] / apart[i];
    const looks = Math.max(0, Math.min(1, (share - 0.12) / 0.5));
    const sure = Math.min(1, (apart[i] - 2500) / 5000);
    out[i] = Math.min(matte[i], matte[i] * (1 - sure) + looks * sure);
  }
  return out;
}

/** Remove islands of subject and holes in it that are smaller than `share` of the picture. */
export function dropSpecks(matte: Matte, width: number, height: number, share: number): Matte {
  const least = Math.max(4, width * height * share);
  const out = matte.slice();
  const seen = new Uint8Array(matte.length);
  const stack = new Int32Array(matte.length);
  for (let start = 0; start < matte.length; start++) {
    if (seen[start]) continue;
    const solid = matte[start] >= 0.5;
    let top = 0;
    let size = 0;
    stack[top++] = start;
    seen[start] = 1;
    // `stack` holds the whole region once done: entries are only read forward.
    while (size < top) {
      const i = stack[size++];
      const x = i % width;
      const visit = (j: number) => {
        if (!seen[j] && (matte[j] >= 0.5) === solid) {
          seen[j] = 1;
          stack[top++] = j;
        }
      };
      if (x > 0) visit(i - 1);
      if (x < width - 1) visit(i + 1);
      if (i >= width) visit(i - width);
      if (i < matte.length - width) visit(i + width);
    }
    // Only specks of subject. A small hole may be a real gap, such as a handle, so holes need to be tiny.
    if (size < (solid ? least : Math.max(3, least / 40))) for (let k = 0; k < size; k++) out[stack[k]] = solid ? 0 : 1;
  }
  return out;
}

/**
 * Work out the subject's own colour where it mixes with the background, and write it into `pixels`
 * together with the matte. Without this a cut-out keeps a rim of its old background.
 */
export function cutOut(pixels: Pixels, matte: Matte, radius: number): void {
  const { width, height, data } = pixels;
  const n = matte.length;
  const inside = new Float32Array(n);
  const outside = new Float32Array(n);
  const plane = new Float32Array(n);
  // Only pixels that are surely one or the other say what each side looks like.
  for (let i = 0; i < n; i++) {
    inside[i] = matte[i] > 0.97 ? 1 : matte[i] > 0.85 ? 0.02 : 1e-5 * matte[i];
    outside[i] = matte[i] < 0.03 ? 1 : 1e-5 * (1 - matte[i]);
  }
  const insideSum = blur(inside, width, height, radius);
  const outsideSum = blur(outside, width, height, radius);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) plane[i] = data[i * 4 + c] * inside[i];
    const front = blur(plane, width, height, radius);
    for (let i = 0; i < n; i++) plane[i] = data[i * 4 + c] * outside[i];
    const back = blur(plane, width, height, radius);
    for (let i = 0; i < n; i++) {
      const a = matte[i];
      if (a > 0.985) continue;
      const near = insideSum[i] > 1e-7 ? front[i] / insideSum[i] : data[i * 4 + c];
      if (a < 0.02) {
        // Unseen, but resizing mixes it into the edge: give it the subject's colour.
        data[i * 4 + c] = near;
        continue;
      }
      const behind = outsideSum[i] > 1e-7 ? back[i] / outsideSum[i] : data[i * 4 + c];
      // Solve pixel = a·subject + (1 - a)·background, trusting the neighbourhood more the thinner the edge.
      const solved = Math.max(0, Math.min(255, (data[i * 4 + c] - (1 - a) * behind) / a));
      data[i * 4 + c] = solved * a + near * (1 - a);
    }
  }
  for (let i = 0; i < n; i++) data[i * 4 + 3] = Math.round(matte[i] * 255);
}

/** The box around everything visible, or null when nothing is. */
export function visibleBox({ width, height, data }: Pixels): { x: number; y: number; width: number; height: number } | null {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 12) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** The one colour a drawing or studio shot stands on, or null when its border is not a single colour. */
export function plainBackdrop({ width, height, data }: Pixels): [number, number, number] | null {
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) border.push(y * width, y * width + width - 1);
  const middle = [0, 1, 2].map((c) => {
    const values = border.map((i) => data[i * 4 + c]).sort((a, b) => a - b);
    return values[values.length >> 1];
  }) as [number, number, number];
  const same = border.filter((i) => Math.max(...[0, 1, 2].map((c) => Math.abs(data[i * 4 + c] - middle[c]))) <= 10).length;
  return same / border.length >= 0.8 ? middle : null;
}

const NEAR = 16;

/**
 * Everything of one colour that can be reached from the seeds, with a soft rim: exact on drawings.
 * Returns what is left, 1 where nothing was taken.
 */
function floodOut({ width, height, data }: Pixels, colour: [number, number, number], seeds: Iterable<number>, near: number): Matte {
  const n = width * height;
  const away = (i: number) => Math.max(
    Math.abs(data[i * 4] - colour[0]), Math.abs(data[i * 4 + 1] - colour[1]), Math.abs(data[i * 4 + 2] - colour[2]),
  );
  const matte = new Float32Array(n).fill(1);
  const queue = new Int32Array(n);
  let top = 0;
  const add = (i: number) => {
    if (matte[i] && away(i) <= near) {
      matte[i] = 0;
      queue[top++] = i;
    }
  };
  for (const i of seeds) add(i);
  for (let at = 0; at < top; at++) {
    const i = queue[at];
    const x = i % width;
    if (x > 0) add(i - 1);
    if (x < width - 1) add(i + 1);
    if (i >= width) add(i - width);
    if (i < n - width) add(i + width);
  }
  // Rim pixels are part backdrop: how much shows in how far they are on the way to the colour behind them.
  const out = matte.slice();
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (!matte[i] || (matte[i - 1] && matte[i + 1] && matte[i - width] && matte[i + width])) continue;
      let full = near;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const yy = y + dy;
        const xx = x + dx;
        if (yy >= 0 && yy < height && xx >= 0 && xx < width) full = Math.max(full, away(yy * width + xx));
      }
      out[i] = Math.min(1, away(i) / full);
    }
  }
  return out;
}

/** The background of a drawing: the backdrop's colour as far as it can be reached from the border. */
export function keyOut(pixels: Pixels, backdrop: [number, number, number]): Matte {
  const { width, height } = pixels;
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y++) border.push(y * width, y * width + width - 1);
  return floodOut(pixels, backdrop, border, NEAR);
}

/** Take out the area of one colour around a point, such as the gap between an arm and the body. */
export function eraseArea(pixels: Pixels, x: number, y: number): Matte {
  const i = Math.round(y) * pixels.width + Math.round(x);
  const colour = [0, 1, 2].map((c) => pixels.data[i * 4 + c]) as [number, number, number];
  return floodOut(pixels, colour, [i], NEAR * 1.5);
}

/** The whole clean-up of a model's answer, at the picture's own size. */
export function refineMatte(rough: Matte, w: number, h: number, pixels: Pixels): Matte {
  const { width, height } = pixels;
  const radius = edgeRadius(pixels);
  const sized = resizeMatte(rough, w, h, width, height);
  const followed = firm(followEdges(sized, pixels, radius));
  const settled = settle(followed, width, height, radius * 5);
  return dropSpecks(trimRim(settled, pixels, radius), width, height, 0.0006);
}

/** Width of the soft edge in pixels, for a matte made at about 1024 pixels. */
export const edgeRadius = ({ width, height }: Pixels): number => Math.max(2, Math.round((Math.max(width, height) / 1024) * 3));
