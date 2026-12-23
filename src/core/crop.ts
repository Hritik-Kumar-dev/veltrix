/**
 * The crop model: four corners in source-image pixels plus the tilt of the content.
 *
 * Everything the editor does (dragging, turning, straightening, auto-crop) produces one of these,
 * so a crop means the same thing on any screen size and can be stored and reopened as is.
 */

import { distance, quadArea, quadSize, rotateAround, solveHomography } from '../autoCrop/geometry.ts';
import type { Point, Quad, Size } from '../autoCrop/geometry.ts';

export interface Crop {
  /** Top-left, top-right, bottom-right, bottom-left of the result, in source pixels. */
  corners: Quad;
  /** Clockwise tilt of the content in the source, in degrees. The view turns it back upright. */
  tilt: number;
  /** false: corners always form a rectangle. true: each corner moves alone (perspective). */
  free: boolean;
  /** Fixed width / height of the result, or null for any. */
  ratio: number | null;
}

export type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

const ORIGIN: Point = { x: 0, y: 0 };
const MIN_SIDE = 12;

export function normaliseDegrees(degrees: number): number {
  const turned = ((((degrees + 180) % 360) + 360) % 360) - 180;
  return turned === -180 ? 180 : turned;
}

export function centroid(q: Quad): Point {
  return { x: q.reduce((s, p) => s + p.x, 0) / 4, y: q.reduce((s, p) => s + p.y, 0) / 4 };
}

export function fullCrop({ width, height }: Size): Crop {
  return {
    corners: [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }],
    tilt: 0,
    free: false,
    ratio: null,
  };
}

/** A perspective crop from detected corners. The tilt is the average direction of its top and bottom sides. */
export function cropFromQuad(corners: Quad, ratio: number | null = null): Crop {
  const [tl, tr, br, bl] = corners;
  const dx = tr.x - tl.x + (br.x - bl.x);
  const dy = tr.y - tl.y + (br.y - bl.y);
  return { corners, tilt: (Math.atan2(dy, dx) * 180) / Math.PI, free: true, ratio };
}

const inside = (p: Point, { width, height }: Size): boolean =>
  p.x >= -0.01 && p.y >= -0.01 && p.x <= width + 0.01 && p.y <= height + 0.01;

const allInside = (q: Quad, bounds: Size): boolean => q.every((p) => inside(p, bounds));

const mapCorners = (q: Quad, map: (p: Point) => Point): Quad => q.map(map) as Quad;

/** Corners as they lie when the content is upright. */
const toLocal = ({ corners, tilt }: Crop): Quad => mapCorners(corners, (p) => rotateAround(p, ORIGIN, -tilt));
const fromLocal = (corners: Quad, tilt: number): Quad => mapCorners(corners, (p) => rotateAround(p, ORIGIN, tilt));

/** Shrink around the centre until nothing sticks out of the image. */
function shrinkInside(q: Quad, bounds: Size): Quad {
  if (allInside(q, bounds)) return q;
  const c = centroid(q);
  const center = { x: clamp(c.x, 0, bounds.width), y: clamp(c.y, 0, bounds.height) };
  const at = (k: number) =>
    mapCorners(q, (p) => ({ x: center.x + (p.x - c.x) * k, y: center.y + (p.y - c.y) * k }));
  return at(largestStep((k) => allInside(at(k), bounds)));
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The largest k in 0..1 for which `ok(k)` holds, assuming it holds up to some point. */
function largestStep(ok: (k: number) => boolean): number {
  if (ok(1)) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Turn the result by a quarter: +1 clockwise, -1 counter-clockwise. A fixed ratio stays as it was. */
export function quarterTurn(crop: Crop, direction: 1 | -1, bounds: Size): Crop {
  const [tl, tr, br, bl] = crop.corners;
  const turned: Crop = {
    ...crop,
    corners: direction === 1 ? [bl, tl, tr, br] : [tr, br, bl, tl],
    tilt: normaliseDegrees(crop.tilt - 90 * direction),
  };
  return crop.ratio && !crop.free ? toRectangle(turned, crop.ratio, bounds) : turned;
}

/** Turn the frame over the image to a new tilt, keeping its centre. */
export function withTilt(crop: Crop, tilt: number, bounds: Size): Crop {
  const c = centroid(crop.corners);
  const turned = mapCorners(crop.corners, (p) => rotateAround(p, c, tilt - crop.tilt));
  return { ...crop, tilt: normaliseDegrees(tilt), corners: shrinkInside(turned, bounds) };
}

function rectAround(center: Point, width: number, height: number, tilt: number): Quad {
  const c = rotateAround(center, ORIGIN, -tilt);
  const [l, r, t, b] = [c.x - width / 2, c.x + width / 2, c.y - height / 2, c.y + height / 2];
  return fromLocal([{ x: l, y: t }, { x: r, y: t }, { x: r, y: b }, { x: l, y: b }], tilt);
}

/** Reshape to a rectangle about the same centre and of the same area, as far as the image allows. */
export function toRectangle(crop: Crop, ratio: number | null, bounds: Size): Crop {
  let { width, height } = quadSize(crop.corners);
  if (ratio) {
    const area = quadArea(crop.corners);
    width = Math.sqrt(area * ratio);
    height = width / ratio;
  }
  const corners = rectAround(centroid(crop.corners), width, height, crop.tilt);
  return { corners: shrinkInside(corners, bounds), tilt: crop.tilt, free: false, ratio };
}

/** Fix or release the proportions. Perspective corners stay put; the result is trimmed to fit. */
export const withRatio = (crop: Crop, ratio: number | null, bounds: Size): Crop =>
  crop.free || !ratio ? { ...crop, ratio } : toRectangle(crop, ratio, bounds);

function isConvex(q: Quad): boolean {
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 0) return false;
    if (distance(a, b) < MIN_SIDE) return false;
  }
  return true;
}

const CORNERS_OF: Record<CropHandle, number[]> = {
  nw: [0], ne: [1], se: [2], sw: [3],
  n: [0, 1], e: [1, 2], s: [2, 3], w: [3, 0],
  move: [0, 1, 2, 3],
};

/** Drag one handle by `delta`, given in source pixels along the upright view's axes. */
export function dragHandle(crop: Crop, handle: CropHandle, delta: Point, bounds: Size): Crop {
  const { ratio } = crop;
  const start = toLocal(crop);
  const place = handle === 'move' || crop.free
    ? (d: Point) => start.map((p, i) => (CORNERS_OF[handle].includes(i) ? { x: p.x + d.x, y: p.y + d.y } : p)) as Quad
    : (d: Point) => resizeRect(start, handle, d, ratio);

  const ok = (d: Point) => {
    const local = place(d);
    return isConvex(local) && allInside(fromLocal(local, crop.tilt), bounds);
  };
  // One axis at a time, so that a frame pushed against the image edge still slides along it.
  let reached: Point = ORIGIN;
  const steps: Point[] = ratio && !crop.free && handle !== 'move'
    ? [delta]
    : [{ x: delta.x, y: 0 }, { x: 0, y: delta.y }];
  for (const step of steps) {
    const from = reached;
    const at = (k: number): Point => ({ x: from.x + step.x * k, y: from.y + step.y * k });
    reached = at(largestStep((k) => ok(at(k))));
  }
  return { ...crop, corners: fromLocal(place(reached), crop.tilt) };
}

function resizeRect(start: Quad, handle: CropHandle, d: Point, ratio: number | null): Quad {
  let [left, top, right, bottom] = [start[0].x, start[0].y, start[2].x, start[2].y];
  if (handle.includes('w')) left += d.x;
  if (handle.includes('e')) right += d.x;
  if (handle.includes('n')) top += d.y;
  if (handle.includes('s')) bottom += d.y;

  if (ratio) {
    let width = right - left;
    let height = bottom - top;
    if (handle === 'n' || handle === 's') width = height * ratio;
    else if (handle === 'e' || handle === 'w') height = width / ratio;
    else if (width / height > ratio) height = width / ratio;
    else width = height * ratio;
    // The side or corner opposite the handle stays put; an edge drag grows evenly about its middle.
    if (handle === 'n' || handle === 's') {
      const mid = (left + right) / 2;
      [left, right] = [mid - width / 2, mid + width / 2];
    } else if (handle.includes('w')) left = right - width;
    else right = left + width;
    if (handle === 'e' || handle === 'w') {
      const mid = (top + bottom) / 2;
      [top, bottom] = [mid - height / 2, mid + height / 2];
    } else if (handle.includes('n')) top = bottom - height;
    else bottom = top + height;
  }
  return [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
}

export interface Result extends Size {
  /** The part of the source that ends up in the result. */
  corners: Quad;
}

/** What a crop produces: its pixel size, and its corners after trimming to a fixed ratio. */
export function cropResult(crop: Crop, image: Size): Result {
  const size = flatSize(crop, image);
  if (!crop.free || !crop.ratio) return { corners: crop.corners, ...size };

  const width = Math.min(size.width, size.height * crop.ratio);
  const height = width / crop.ratio;
  const x = (size.width - width) / 2;
  const y = (size.height - height) / 2;
  const flat: Quad = [
    { x: 0, y: 0 }, { x: size.width, y: 0 }, { x: size.width, y: size.height }, { x: 0, y: size.height },
  ];
  const h = solveHomography(flat, crop.corners);
  if (!h) return { corners: crop.corners, ...size };
  const inner: Quad = [
    { x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height },
  ];
  const corners = mapCorners(inner, (p) => {
    const w = h[6] * p.x + h[7] * p.y + h[8];
    return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
  });
  return { corners, width, height };
}

/**
 * Pixel size of the flattened corners.
 *
 * A photo shot at an angle looks squashed along the tilt. Its true proportions follow from where
 * its sides vanish (Zhang & He, "Whiteboard scanning and image enhancement"), so a tilted 35x45
 * print comes out as 35x45 and not a little too short.
 */
function flatSize(crop: Crop, image: Size): Size {
  const seen = quadSize(crop.corners);
  if (!crop.free) return seen;
  const ratio = trueRatio(crop.corners, image);
  const looks = seen.width / seen.height;
  if (!ratio || Math.abs(Math.log(ratio / looks)) > 0.35) return seen;
  return ratio > looks
    ? { width: seen.height * ratio, height: seen.height }
    : { width: seen.width, height: seen.width / ratio };
}

type Vec3 = [number, number, number];
const cross = (a: Vec3, b: Vec3): Vec3 =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function trueRatio([tl, tr, br, bl]: Quad, image: Size): number | null {
  const diagonal = Math.hypot(image.width, image.height);
  const ray = (p: Point): Vec3 => [(p.x - image.width / 2) / diagonal, (p.y - image.height / 2) / diagonal, 1];
  const [m1, m2, m3, m4] = [ray(tl), ray(tr), ray(bl), ray(br)];
  const across14 = cross(m1, m4);
  const k2 = dot(across14, m3) / dot(cross(m2, m4), m3);
  const k3 = dot(across14, m2) / dot(cross(m3, m4), m2);
  if (!Number.isFinite(k2) || !Number.isFinite(k3)) return null;
  const n2 = m2.map((v, i) => k2 * v - m1[i]) as Vec3;
  const n3 = m3.map((v, i) => k3 * v - m1[i]) as Vec3;

  // Focal length in units of the image diagonal: solved for when the tilt is strong enough to
  // tell, otherwise that of a typical phone camera.
  const PHONE_FOCAL = 0.75;
  const solved = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
  const focal2 = solved > 0.3 && solved < 2.5 ? solved : PHONE_FOCAL ** 2;
  const length = (n: Vec3) => (n[0] ** 2 + n[1] ** 2) / focal2 + n[2] ** 2;
  const ratio = Math.sqrt(length(n2) / length(n3));
  return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
}
