/**
 * Finds passport-size photos and returns the exact outline of each, corner by corner.
 *
 * For every face: straighten the area around it, search for the photo's printed border, then
 * place each side to sub-pixel accuracy at full resolution. When there is no border because the
 * image is a plain portrait, frame the head to passport proportions instead.
 */

import { quadSize, rotateAround } from './geometry';
import type { Point, Quad, Size } from './geometry';
import { detectFaces } from './detectFaces';
import type { Face } from './detectFaces';
import { imageOutline, loadImage, mapQuad, readRaster, renderView } from './imageView';
import type { View } from './imageView';
import { trimBorder } from './quadSearch';
import type { QuadSearchOptions } from './quadSearch';
import { findQuadAsync, refineQuadAsync } from './workerClient';
import { framePortrait } from './framePortrait';

/** Common ID photo formats, width / height: 35x45, 25x35, 2x2 inch, 30x40, 40x60 mm. */
const PHOTO_ASPECTS = [35 / 45, 25 / 35, 1, 3 / 4, 2 / 3];

/** Area of a typical ID photo, measured in face boxes. */
const TYPICAL_AREA = 5.5;

const SEARCH_SIDE = 720;
const REFINE_SIDE = 1500;
const MIN_SCORE = 0.62;
const MIN_WEAKEST_SIDE = 0.38;

export interface PhotoMatch {
  /** Corners in source pixels, ordered so that the face comes out upright. */
  quad: Quad;
  /** 'border': the photo's own edges were found. 'portrait': framed around the head. */
  source: 'border' | 'portrait';
  /** 0..1 */
  confidence: number;
}

/** Points the photo certainly contains: from above the hair to below the chin. */
function headOutline(center: Point, s: number): Point[] {
  return [
    { x: center.x - s * 0.5, y: center.y - s * 0.62 },
    { x: center.x + s * 0.5, y: center.y - s * 0.62 },
    { x: center.x + s * 0.5, y: center.y + s * 0.55 },
    { x: center.x - s * 0.5, y: center.y + s * 0.55 },
  ];
}

/** The straightened area around a face, and what to look for in it. */
export function searchSetup(img: HTMLImageElement, face: Face): { view: View; options: QuadSearchOptions } {
  const { size, tilt } = face;
  const height = size * 7;
  const width = size * 6.4;
  const scale = Math.min(SEARCH_SIDE / height, 2);
  // Look further below the face than above it: that is where the shoulders are.
  const drop = rotateAround({ x: 0, y: size * 0.9 }, { x: 0, y: 0 }, tilt);
  const center = { x: face.center.x + drop.x, y: face.center.y + drop.y };
  const view = renderView(img, { center, tilt, width, height, scale });

  const faceSize = size * scale;
  const faceArea = faceSize * faceSize;
  return {
    view,
    options: {
      maxLean: 14,
      contains: headOutline(view.fromSource(face.center), faceSize),
      minArea: faceArea * 1.5,
      maxArea: faceArea * 18,
      aspects: PHOTO_ASPECTS,
      prefer: { area: faceArea * TYPICAL_AREA },
      imageEdges: imageOutline(img, view),
    },
  };
}

async function findBorder(img: HTMLImageElement, face: Face): Promise<PhotoMatch | null> {
  const { view, options } = searchSetup(img, face);
  const match = await findQuadAsync(readRaster(view.canvas), options);
  if (!match || match.score < MIN_SCORE || match.weakest < MIN_WEAKEST_SIDE) return null;

  const coarse = mapQuad(match.quad, view.toSource);
  const refined = await refine(img, coarse, face.tilt, 3 / view.scale, true);
  return {
    quad: trimBorder(refined, Math.max(1, quadSize(refined).width * 0.006)),
    source: 'border',
    confidence: match.score * face.confidence,
  };
}

/** Re-measure a quad on a close-up. `slack` is its possible error in source pixels. */
export async function refine(
  img: HTMLImageElement, quad: Quad, tilt: number, slack: number, peel: boolean,
): Promise<Quad> {
  const size = quadSize(quad);
  const pad = slack * 6 + Math.max(size.width, size.height) * 0.06;
  const width = size.width + pad * 2;
  const height = size.height + pad * 2;
  const scale = Math.min(1, REFINE_SIDE / Math.max(width, height));
  const center = {
    x: quad.reduce((s, p) => s + p.x, 0) / 4,
    y: quad.reduce((s, p) => s + p.y, 0) / 4,
  };
  const view = renderView(img, { center, tilt, width, height, scale });
  const refined = await refineQuadAsync(
    readRaster(view.canvas), mapQuad(quad, view.fromSource), Math.max(2.5, slack * scale * 1.3), peel,
  );
  return mapQuad(refined, view.toSource);
}

export async function detectPhotos(src: string): Promise<PhotoMatch[]> {
  const img = await loadImage(src);
  const bounds: Size = { width: img.naturalWidth, height: img.naturalHeight };
  const matches: PhotoMatch[] = [];
  for (const face of await detectFaces(img)) {
    matches.push(
      (await findBorder(img, face)) ??
      { quad: framePortrait(face, bounds), source: 'portrait', confidence: face.confidence * 0.7 },
    );
  }
  // A real border elsewhere in the picture means the unframed faces are bystanders.
  const framed = matches.filter((m) => m.source === 'border');
  return framed.length ? framed : matches;
}

