/** Finds a line around a cut-out picture that is easy to follow with scissors. Pure. */

import { dropSpecks } from '../background/matte.ts';

export type Point = [x: number, y: number];

/** Notches narrower than twice this are cut straight across: scissors cannot get in there. In mm. */
const NOTCH = 1.5;
/** Loose bits smaller than this get no line of their own. In mm². */
const LEAST_AREA = 4;
/** How far the finished line may be from the exact one. In mm. */
const TOLERANCE = 0.06;

/** For every cell the squared distance to the nearest set one (Felzenszwalb and Huttenlocher). */
function squaredDistances(isSet: Uint8Array, width: number, height: number): Float64Array {
  const out = Float64Array.from(isSet, (set) => (set ? 0 : 1e9));
  const longest = Math.max(width, height);
  const line = new Float64Array(longest);
  const at = new Int32Array(longest);
  const from = new Float64Array(longest + 1);
  const pass = (start: number, step: number, n: number) => {
    for (let i = 0; i < n; i++) line[i] = out[start + i * step];
    let k = 0;
    at[0] = 0;
    from[0] = -Infinity;
    from[1] = Infinity;
    for (let q = 1; q < n; q++) {
      const meets = () => (line[q] + q * q - line[at[k]] - at[k] * at[k]) / (2 * (q - at[k]));
      let s = meets();
      while (s <= from[k]) {
        k--;
        s = meets();
      }
      at[++k] = q;
      from[k] = s;
      from[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (from[k + 1] < q) k++;
      out[start + q * step] = (q - at[k]) ** 2 + line[at[k]];
    }
  };
  for (let x = 0; x < width; x++) pass(x, width, height);
  for (let y = 0; y < height; y++) pass(y * width, 1, width);
  return out;
}

/** Average with the neighbours, which takes the pixel steps out of the line. */
function soften(field: Float64Array, width: number, height: number): Float64Array {
  const across = field.slice();
  for (let y = 0; y < height; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x;
    across[i] = (field[i - 1] + 2 * field[i] + field[i + 1]) / 4;
  }
  const out = across.slice();
  for (let i = width; i < out.length - width; i++) out[i] = (across[i - width] + 2 * across[i] + across[i + width]) / 4;
  return out;
}

/** For each mix of corners inside (1 top left, 2 top right, 4 bottom right, 8 bottom left): lines from side to side, inside on their right. */
const [T, R, B, L] = [0, 1, 2, 3];
const LINES: [number, number][][] = [
  [], [[T, L]], [[R, T]], [[R, L]], [[B, R]], [[T, L], [B, R]], [[B, T]], [[B, L]],
  [[L, B]], [[T, B]], [[R, T], [L, B]], [[R, B]], [[L, R]], [[T, R]], [[L, T]], [],
];

/** Closed lines along which the field is zero. Going round, more than zero lies on the right. */
function zeroLines(field: Float64Array, width: number, height: number): Point[][] {
  const next = new Map<number, number>();
  // Every side of a cell has a number: that of its first corner, doubled, plus one for upright sides.
  for (let y = 0; y < height - 1; y++) for (let x = 0; x < width - 1; x++) {
    const i = y * width + x;
    const mix = (field[i] > 0 ? 1 : 0) | (field[i + 1] > 0 ? 2 : 0) | (field[i + width + 1] > 0 ? 4 : 0) | (field[i + width] > 0 ? 8 : 0);
    const sides = [2 * i, 2 * (i + 1) + 1, 2 * (i + width), 2 * i + 1];
    for (const [a, b] of LINES[mix]) next.set(sides[a], sides[b]);
  }
  const point = (side: number): Point => {
    const i = side >> 1;
    const upright = side & 1;
    const [a, b] = [field[i], field[i + (upright ? width : 1)]];
    const part = a / (a - b);
    return [(i % width) + (upright ? 0 : part), Math.floor(i / width) + (upright ? part : 0)];
  };
  const lines: Point[][] = [];
  for (const start of next.keys()) {
    const line: Point[] = [];
    for (let side: number | undefined = start; side !== undefined;) {
      const to = next.get(side);
      if (to === undefined) break;
      line.push(point(side));
      next.delete(side);
      side = to;
    }
    if (line.length > 2) lines.push(line);
  }
  return lines;
}

/** Leave out points that lie on the way anyway (Douglas and Peucker). */
function simplify(line: Point[], tolerance: number): Point[] {
  const keep = new Uint8Array(line.length);
  const closed = [...line, line[0]];
  const half = line.length >> 1;
  keep[0] = keep[half] = 1;
  const todo: [number, number][] = [[0, half], [half, line.length]];
  for (let span = todo.pop(); span; span = todo.pop()) {
    const [from, to] = span;
    const [[ax, ay], [bx, by]] = [closed[from], closed[to]];
    const length = Math.hypot(bx - ax, by - ay);
    let far = tolerance;
    let split = -1;
    for (let i = from + 1; i < to; i++) {
      const [x, y] = closed[i];
      const off = length < 1e-9 ? Math.hypot(x - ax, y - ay) : Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / length;
      if (off > far) [far, split] = [off, i];
    }
    if (split > 0) {
      keep[split] = 1;
      todo.push([from, split], [split, to]);
    }
  }
  return line.filter((_, i) => keep[i]);
}

/** Twice the area inside, below zero for the edge of a hole. */
const signedArea = (line: Point[]) => line.reduce((sum, [x, y], i) => {
  const [nx, ny] = line[(i + 1) % line.length];
  return sum + x * ny - nx * y;
}, 0);

/**
 * Lines around everything visible, `space` mm away from it, in mm from the picture's centre.
 * `cover` holds how solid each pixel is, 0 to 1. Holes get no line: they cannot be reached from outside.
 */
export function cutContour(cover: Float32Array, width: number, height: number, pxPerMm: number, space: number): Point[][] {
  const solid = dropSpecks(cover, width, height, (LEAST_AREA * pxPerMm * pxPerMm) / (width * height));
  const pad = Math.ceil((space + NOTCH) * pxPerMm) + 3;
  const w = width + pad * 2;
  const h = height + pad * 2;
  const shape = new Uint8Array(w * h);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (solid[y * width + x] >= 0.5) shape[(y + pad) * w + x + pad] = 1;
  // Grow by a little more than asked, then shrink back: that closes the narrow notches.
  const reach = ((space + NOTCH) * pxPerMm + 0.5) ** 2;
  const outside = Uint8Array.from(squaredDistances(shape, w, h), (d) => (d > reach ? 1 : 0));
  const field = soften(squaredDistances(outside, w, h).map((d) => Math.sqrt(d) - 0.5 - NOTCH * pxPerMm), w, h);
  return zeroLines(field, w, h).filter((line) => signedArea(line) > 0).map((line) => (
    simplify(line, TOLERANCE * pxPerMm).map(([x, y]): Point => [(x + 0.5 - w / 2) / pxPerMm, (y + 0.5 - h / 2) / pxPerMm])));
}
