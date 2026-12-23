/**
 * Many ID prints carry a white margin, a thin printed frame, or both. Given the outline of the
 * print, this moves each side inwards to where the picture itself begins.
 */

import { quadSize, solveHomography } from './geometry.ts';
import type { Point, Quad } from './geometry.ts';
import type { Raster } from './quadSearch.ts';

const PATCH_WIDTH = 420;
/** A margin never takes more than this share of the print. */
const MAX_DEPTH = 0.15;
const MAX_FRAME_LINE = 0.035;
/** Shallowest margin worth removing, in patch pixels. */
const MIN_MARGIN = 7;
/** Share of a margin's inner edge that has to be visible as a step. */
const MIN_VISIBLE = 0.45;
/** Most the brightness of a margin may vary when its edge is partly hidden. */
const EVEN = 13;
/** Smallest colour step that counts as an edge. */
const STEP = 14;

interface Patch {
  width: number;
  height: number;
  rgb: Float32Array;
}

function flatten(raster: Raster, quad: Quad): { patch: Patch; toRaster: (p: Point) => Point } | null {
  const size = quadSize(quad);
  const width = PATCH_WIDTH;
  const height = Math.round((PATCH_WIDTH * size.height) / size.width);
  const h = solveHomography(
    [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }], quad,
  );
  if (!h) return null;
  const toRaster = ({ x, y }: Point): Point => {
    const w = h[6] * x + h[7] * y + h[8];
    return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w };
  };
  const rgb = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = toRaster({ x: x + 0.5, y: y + 0.5 });
      const x0 = Math.max(0, Math.min(raster.width - 2, Math.floor(p.x - 0.5)));
      const y0 = Math.max(0, Math.min(raster.height - 2, Math.floor(p.y - 0.5)));
      const fx = Math.max(0, Math.min(1, p.x - 0.5 - x0));
      const fy = Math.max(0, Math.min(1, p.y - 0.5 - y0));
      const i = (y0 * raster.width + x0) * 4;
      const below = raster.width * 4;
      for (let c = 0; c < 3; c++) {
        const d = raster.data;
        rgb[(y * width + x) * 3 + c] =
          (d[i + c] * (1 - fx) + d[i + 4 + c] * fx) * (1 - fy) +
          (d[i + below + c] * (1 - fx) + d[i + below + 4 + c] * fx) * fy;
      }
    }
  }
  return { patch: { width, height, rgb }, toRaster };
}

type SideName = 'top' | 'right' | 'bottom' | 'left';

/** Depth of the margin at the two ends of a side, in patch pixels. */
function marginDepth(patch: Patch, side: SideName): [number, number] {
  const upright = side === 'left' || side === 'right';
  const length = upright ? patch.height : patch.width;
  const across = upright ? patch.width : patch.height;
  const maxDepth = Math.round(across * MAX_DEPTH);
  const frameLimit = Math.max(4, across * MAX_FRAME_LINE);

  const index = (along: number, depth: number): number => {
    const d = side === 'right' || side === 'bottom' ? across - 1 - depth : depth;
    return (upright ? along * patch.width + d : d * patch.width + along) * 3;
  };

  const rows: number[] = [];
  for (let k = 0; k < 90; k++) rows.push(Math.round(length * (0.03 + (0.94 * k) / 89)));

  // Per sampled row: where the colour steps are, and what each pixel looks like.
  const depths = maxDepth + 4;
  const edge = new Uint8Array(rows.length * depths);
  const paper = new Uint8Array(rows.length * depths);
  const ink = new Uint8Array(rows.length * depths);
  rows.forEach((row, k) => {
    for (let d = 0; d < depths; d++) {
      const i = index(row, d);
      const [red, green, blue] = [patch.rgb[i], patch.rgb[i + 1], patch.rgb[i + 2]];
      const max = Math.max(red, green, blue);
      const min = Math.min(red, green, blue);
      paper[k * depths + d] = min > 135 && max - min < 48 ? 1 : 0;
      ink[k * depths + d] = max < 115 ? 1 : 0;
      if (d < 2 || d >= depths - 2) continue;
      const a = index(row, d - 2);
      const b = index(row, d + 2);
      let step = 0;
      for (let c = 0; c < 3; c++) step = Math.max(step, Math.abs(patch.rgb[a + c] - patch.rgb[b + c]));
      edge[k * depths + d] = step > STEP ? 1 : 0;
    }
  });

  let found: [number, number] = [0, 0];
  for (let mid = 2; mid <= maxDepth; mid++) {
    let bestShare = 0;
    let bestHits = 0;
    let bestLean = 0;
    for (let lean = -6; lean <= 6; lean++) {
      let hits = 0;
      let hidden = 0;
      for (let k = 0; k < rows.length; k++) {
        const d = Math.round(mid + lean * (k / (rows.length - 1) - 0.5));
        if (d < 2 || d > maxDepth) continue;
        if (edge[k * depths + d]) hits++;
        // White clothes run into a white margin without a step between them.
        else if (paper[k * depths + d]) hidden++;
      }
      const share = hits + hidden * 0.8;
      if (share > bestShare || (share === bestShare && Math.abs(lean) < Math.abs(bestLean))) {
        bestShare = share;
        bestHits = hits;
        bestLean = lean;
      }
    }
    if (bestShare < rows.length * 0.8 || bestHits < rows.length * MIN_VISIBLE) continue;

    // Everything outside this line has to be bare paper, apart from a narrow frame line.
    let paperPixels = 0;
    let inkPixels = 0;
    let total = 0;
    let sum = 0;
    let squares = 0;
    for (let k = 0; k < rows.length; k++) {
      const end = Math.round(mid + bestLean * (k / (rows.length - 1) - 0.5)) - 1;
      for (let d = 0; d < end; d++) {
        total++;
        const i = index(rows[k], d);
        const light = (patch.rgb[i] + patch.rgb[i + 1] + patch.rgb[i + 2]) / 3;
        if (paper[k * depths + d]) {
          sum += light;
          squares += light * light;
          paperPixels++;
        }
        inkPixels += ink[k * depths + d];
      }
    }
    if (total === 0) continue;
    const inkWidth = inkPixels / rows.length;
    // A pixel or two of blur at the rim is not a margin.
    if (mid < MIN_MARGIN && inkWidth < 1.5) continue;
    const plain = (paperPixels + inkPixels) / total;
    if (plain < 0.72 || inkWidth > frameLimit) continue;
    // Where the edge is only partly visible, the margin itself has to be beyond doubt: mostly paper, evenly lit.
    if (bestHits < rows.length * 0.8) {
      const mean = sum / Math.max(1, paperPixels);
      const spread = Math.sqrt(Math.max(0, squares / Math.max(1, paperPixels) - mean * mean));
      if (paperPixels / total < 0.75 || spread > EVEN) continue;
    }
    // The deeper the strip, the surer it has to be that this is margin and not background.
    const needed = mid > across * 0.1 ? 0.7 : mid > frameLimit ? 0.3 : 0;
    if (paperPixels / total < needed) continue;
    found = [mid - bestLean / 2 + 1.5, mid + bestLean / 2 + 1.5];
  }
  return found;
}

/** `quad` with any plain margin and printed frame line removed. */
export function peelMargin(raster: Raster, quad: Quad): Quad {
  const flat = flatten(raster, quad);
  if (!flat) return quad;
  const { patch, toRaster } = flat;
  const { width: w, height: h } = patch;
  const top = marginDepth(patch, 'top');
  const right = marginDepth(patch, 'right');
  const bottom = marginDepth(patch, 'bottom');
  const left = marginDepth(patch, 'left');
  // Depths are small against the side lengths, so reading each at the corner is exact enough.
  return [
    toRaster({ x: left[0], y: top[0] }),
    toRaster({ x: w - right[0], y: top[1] }),
    toRaster({ x: w - right[1], y: h - bottom[1] }),
    toRaster({ x: left[1], y: h - bottom[0] }),
  ];
}
