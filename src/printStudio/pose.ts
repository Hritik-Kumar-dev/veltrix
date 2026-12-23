/** A picture's outline at one angle, in 1 mm cells, prepared for quick overlap tests. */

import { emptyGrid, growGrid, stamp } from './bitGrid.ts';
import type { BitGrid } from './bitGrid.ts';

export interface Pose {
  /** Unique per outline and rotation. */
  key: number;
  rotation: number;
  shape: BitGrid;
  /** The outline with the gap around it: what others must stay out of. */
  grown: BitGrid;
  pad: number;
  /** The picture's centre within the cells. */
  cx: number;
  cy: number;
  /** The outline moved right by 0 to 31 cells, made when first needed. */
  shifted: (BitGrid | undefined)[];
  /** Rows in the order that finds overlaps soonest. */
  rows: Int32Array;
}

/** Rows from coarse to fine: the middle first, then the quarters, and so on. */
function rowOrder(height: number): Int32Array {
  const seen = new Set<number>();
  for (let step = height / 2; step >= 0.5; step /= 2) for (let y = step; y < height; y += step) seen.add(Math.floor(y));
  for (let y = 0; y < height; y++) seen.add(y);
  return Int32Array.from(seen);
}

export function shiftedShape(pose: Pose, shift: number): BitGrid {
  let moved = pose.shifted[shift];
  if (!moved) {
    moved = emptyGrid(pose.shape.width + shift, pose.shape.height);
    stamp(moved, pose.shape, shift, 0);
    pose.shifted[shift] = moved;
  }
  return moved;
}

export const makePose = (key: number, shape: BitGrid, rotation: number, cx: number, cy: number, gap: number): Pose => ({
  key, rotation: rotation > 180 ? rotation - 360 : rotation, shape,
  grown: growGrid(shape, gap), pad: Math.ceil(gap), cx, cy, shifted: [], rows: rowOrder(shape.height),
});

function bits(word: number): number {
  let n = word - ((word >>> 1) & 0x55555555);
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return Math.imul((n + (n >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/** Cells of `b`, with its top-left cell at bx, by, that lie on set cells of grid `a` placed at ax, ay. */
export function sharedCells(a: BitGrid, ax: number, ay: number, b: Pose, bx: number, by: number): number {
  const top = Math.max(ay, by);
  const bottom = Math.min(ay + a.height, by + b.shape.height);
  const dx = bx - ax;
  if (top >= bottom || dx >= a.width || dx + b.shape.width <= 0) return 0;
  const { words, stride } = shiftedShape(b, dx & 31);
  const first = dx >> 5;
  const from = Math.max(0, -first);
  const to = Math.min(stride, a.stride - first);
  let n = 0;
  for (let y = top; y < bottom; y++) {
    const rowA = (y - ay) * a.stride + first;
    const rowB = (y - by) * stride;
    for (let i = from; i < to; i++) {
      const both = a.words[rowA + i] & words[rowB + i];
      if (both) n += bits(both);
    }
  }
  return n;
}
