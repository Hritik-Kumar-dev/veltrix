/**
 * Face detection with MediaPipe's BlazeFace.
 *
 * The runtime and the model are served from this app's own origin, so nothing is fetched from a
 * third party and detection keeps working offline once cached.
 *
 * BlazeFace sees a 128 px square. A passport photo stapled to an A4 form is a dozen pixels wide at
 * that size, so the image is also searched in overlapping tiles, and turned on its side or upside
 * down when nothing is found upright.
 */

import type { FaceDetector } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import modelAssetPath from './models/blaze_face_short_range.tflite?url';
import { distance } from './geometry';
import type { Point } from './geometry';
import { renderView } from './imageView';
import type { View } from './imageView';

const DETECT_SIDE = 384;
const MIN_CONFIDENCE = 0.5;
/** Tiles see more texture out of context, so they have to be surer. */
const MIN_TILE_CONFIDENCE = 0.65;
const MAX_FACES = 12;

export interface Face {
  /** Centre of the face box in source pixels. */
  center: Point;
  /** Side of the face box in source pixels, roughly eyebrows to chin. */
  size: number;
  /** Clockwise tilt of the head in degrees, from the line between the eyes. */
  tilt: number;
  confidence: number;
}

let detector: Promise<FaceDetector> | null = null;

async function createDetector(): Promise<FaceDetector> {
  const { FaceDetector } = await import('@mediapipe/tasks-vision');
  return FaceDetector.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    { baseOptions: { modelAssetPath, delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: MIN_CONFIDENCE },
  );
}

function getDetector(): Promise<FaceDetector> {
  detector ??= createDetector().catch((err) => {
    detector = null; // let the next attempt retry
    throw err;
  });
  return detector;
}

function detectInView(model: FaceDetector, view: View, minConfidence: number, isTile: boolean): Face[] {
  const { width, height } = view.canvas;
  const faces: Face[] = [];
  for (const { boundingBox: box, categories, keypoints } of model.detect(view.canvas).detections) {
    const confidence = categories[0]?.score ?? 0;
    if (!box || confidence < minConfidence || keypoints.length < 2) continue;
    const edge = 2;
    const cut = box.originX < edge || box.originY < edge ||
      box.originX + box.width > width - edge || box.originY + box.height > height - edge;
    if (isTile && cut) continue; // a neighbouring tile sees all of it

    const eyes = keypoints.slice(0, 2).map((k) => view.toSource({ x: k.x * width, y: k.y * height }));
    const a = view.toSource({ x: box.originX, y: box.originY });
    const b = view.toSource({ x: box.originX + box.width, y: box.originY + box.height });
    faces.push({
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      size: distance(a, b) / Math.SQRT2,
      tilt: (Math.atan2(eyes[1].y - eyes[0].y, eyes[1].x - eyes[0].x) * 180) / Math.PI,
      confidence,
    });
  }
  return faces;
}

function dropDuplicates(faces: Face[]): Face[] {
  const kept: Face[] = [];
  for (const face of [...faces].sort((a, b) => b.confidence - a.confidence)) {
    const known = kept.some((k) => distance(k.center, face.center) < 0.6 * Math.max(k.size, face.size));
    if (!known) kept.push(face);
  }
  return kept.slice(0, MAX_FACES);
}

function searchAt(model: FaceDetector, img: HTMLImageElement, tilt: number): Face[] {
  const { naturalWidth: w, naturalHeight: h } = img;
  const faces: Face[] = [];
  const long = Math.max(w, h);
  for (const side of [long * 1.05, long * 0.5, long * 0.3]) {
    const isTile = side < long;
    const step = side * 0.6;
    const count = (extent: number) => (side >= extent ? 1 : Math.ceil((extent - side) / step) + 1);
    const cols = count(w);
    const rows = count(h);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const at = (i: number, n: number, extent: number) =>
          n === 1 ? extent / 2 : side / 2 + (i * (extent - side)) / (n - 1);
        const view = renderView(img, {
          center: { x: at(c, cols, w), y: at(r, rows, h) },
          tilt, width: side, height: side, scale: DETECT_SIDE / side,
        });
        faces.push(...detectInView(model, view, isTile ? MIN_TILE_CONFIDENCE : MIN_CONFIDENCE, isTile));
      }
    }
  }
  return dropDuplicates(faces);
}

/**
 * Look again at each face, centred and level, for a steadier box and eye line. The model will
 * sometimes accept a face that is upside down, so both ways up are tried and the surer one wins.
 */
function settle(model: FaceDetector, img: HTMLImageElement, face: Face): Face {
  const side = face.size * 2.6;
  const again = [0, 180].flatMap((turn) => {
    const view = renderView(img, {
      center: face.center, tilt: face.tilt + turn, width: side, height: side, scale: DETECT_SIDE / side,
    });
    return detectInView(model, view, MIN_CONFIDENCE, false)
      .filter((f) => distance(f.center, face.center) < face.size * 0.5);
  });
  return again.sort((a, b) => b.confidence - a.confidence)[0] ?? face;
}

/** Faces in `img`, largest first. Throws if the model cannot be loaded. */
export async function detectFaces(img: HTMLImageElement): Promise<Face[]> {
  const model = await getDetector();
  let faces: Face[] = [];
  for (const tilt of [0, 90, -90, 180]) {
    faces = searchAt(model, img, tilt);
    if (faces.length) break;
  }
  return dropDuplicates(faces.map((f) => settle(model, img, f))).sort((a, b) => b.size - a.size);
}
