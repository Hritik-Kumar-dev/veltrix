import { rotateAround } from './geometry';
import type { Point, Quad, Size } from './geometry';

/**
 * Passport framing around a face box that runs from the eyebrows to the chin.
 * With hair the head fills about 70% of the frame, as the ICAO photo guidelines ask.
 */
const ASPECT = 35 / 45;
const FRAME_HEIGHT = 2.05;
/** Share of the frame above the middle of the face box. */
const FACE_LINE = 0.52;

interface FaceBox {
  center: Point;
  size: number;
  tilt: number;
}

/** A 35x45 frame around the head, level with the eyes and never reaching outside the image. */
export function framePortrait(face: FaceBox, bounds: Size): Quad {
  const { center, size, tilt } = face;
  const inside = (p: Point) =>
    p.x >= -0.5 && p.y >= -0.5 && p.x <= bounds.width + 0.5 && p.y <= bounds.height + 0.5;

  const frame = (height: number): Quad => {
    const width = height * ASPECT;
    const top = center.y - height * FACE_LINE;
    const corners: Point[] = [
      { x: center.x - width / 2, y: top },
      { x: center.x + width / 2, y: top },
      { x: center.x + width / 2, y: top + height },
      { x: center.x - width / 2, y: top + height },
    ];
    return corners.map((p) => rotateAround(p, center, tilt)) as Quad;
  };

  // Shift the frame back inside where possible, and only then make it smaller.
  for (let height = size * FRAME_HEIGHT; height > size * 0.8; height *= 0.97) {
    const quad = frame(height);
    const xs = quad.map((p) => p.x);
    const ys = quad.map((p) => p.y);
    const push = (values: number[], extent: number) =>
      Math.max(0, -Math.min(...values)) - Math.max(0, Math.max(...values) - extent);
    const dx = push(xs, bounds.width);
    const dy = push(ys, bounds.height);
    const moved = quad.map((p) => ({ x: p.x + dx, y: p.y + dy })) as Quad;
    const drift = Math.hypot(dx, dy);
    if (drift <= size * 0.25 && moved.every(inside)) return moved;
  }
  return frame(size * 0.8).map((p) => ({
    x: Math.min(bounds.width, Math.max(0, p.x)),
    y: Math.min(bounds.height, Math.max(0, p.y)),
  })) as Quad;
}
