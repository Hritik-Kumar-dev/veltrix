/** Plane geometry shared by the detectors, the crop overlay and the warp. No DOM. */

export interface Point {
  x: number;
  y: number;
}

/** Corners in reading order for upright content: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point];

export interface Size {
  width: number;
  height: number;
}

/** Row-major 3x3 homography. */
export type Homography = readonly number[];

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

export const degToRad = (degrees: number): number => (degrees * Math.PI) / 180;

/** Rotate `p` clockwise (screen coordinates) around `origin`. */
export function rotateAround(p: Point, origin: Point, degrees: number): Point {
  const rad = degToRad(degrees);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return { x: origin.x + dx * cos - dy * sin, y: origin.y + dx * sin + dy * cos };
}

/** Size of the axis-aligned box that contains a `size` rectangle turned by `degrees`. */
export function rotatedSize({ width, height }: Size, degrees: number): Size {
  const rad = degToRad(degrees);
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  return { width: width * cos + height * sin, height: width * sin + height * cos };
}

export function quadArea(q: Quad): number {
  let twice = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
}

/** Width and height of the flat rectangle a quad represents (the longer of each opposite pair). */
export function quadSize([tl, tr, br, bl]: Quad): Size {
  return {
    width: Math.max(distance(tl, tr), distance(bl, br)),
    height: Math.max(distance(tl, bl), distance(tr, br)),
  };
}

/** True when `p` is inside the clockwise quad, or within `slack` pixels of its edge. */
export function quadContains(q: Quad, p: Point, slack = 0): boolean {
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const len = distance(a, b) || 1;
    const side = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / len;
    if (side < -slack) return false;
  }
  return true;
}

/** Move every side of a clockwise quad towards its interior by `amount` pixels. */
export function insetQuad(q: Quad, amount: number): Quad {
  const lines = q.map((a, i) => {
    const b = q[(i + 1) % 4];
    const len = distance(a, b) || 1;
    const nx = -(b.y - a.y) / len;
    const ny = (b.x - a.x) / len;
    return { nx, ny, c: nx * a.x + ny * a.y + amount };
  });
  const corner = (i: number, fallback: Point): Point => {
    const l1 = lines[(i + 3) % 4];
    const l2 = lines[i];
    const det = l1.nx * l2.ny - l2.nx * l1.ny;
    if (Math.abs(det) < 1e-6) return fallback;
    return { x: (l1.c * l2.ny - l2.c * l1.ny) / det, y: (l1.nx * l2.c - l2.nx * l1.c) / det };
  };
  return [corner(0, q[0]), corner(1, q[1]), corner(2, q[2]), corner(3, q[3])];
}

/** Homography that maps each `from` corner onto the matching `to` corner, or null if degenerate. */
export function solveHomography(from: Quad, to: Quad): Homography | null {
  const n = 8;
  const m: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    m.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    if (Math.abs(m[col][col]) < 1e-10) return null;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let k = col; k <= n; k++) m[r][k] -= f * m[col][k];
    }
  }
  return [...m.map((row, i) => row[n] / row[i]), 1];
}
