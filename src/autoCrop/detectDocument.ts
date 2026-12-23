/** Finds the outline of a sheet of paper photographed or scanned at an angle. */

import { quadSize } from './geometry';
import type { Quad } from './geometry';
import { imageOutline, loadImage, mapQuad, readRaster, renderView } from './imageView';
import { trimBorder } from './quadSearch';
import { findQuadAsync } from './workerClient';
import { refine } from './detectPhoto';

const SEARCH_SIDE = 800;
const MIN_SCORE = 0.6;
const MIN_WEAKEST_SIDE = 0.35;
const PAPER_ASPECTS = [210 / 297, 297 / 210, 8.5 / 11, 11 / 8.5, 85.6 / 54];

export async function detectDocument(src: string): Promise<Quad | null> {
  const img = await loadImage(src);
  const { naturalWidth: width, naturalHeight: height } = img;
  const scale = Math.min(1, SEARCH_SIDE / Math.max(width, height));
  const view = renderView(img, { center: { x: width / 2, y: height / 2 }, tilt: 0, width, height, scale });
  const area = view.canvas.width * view.canvas.height;
  const match = await findQuadAsync(readRaster(view.canvas), {
    maxLean: 30,
    maxConvergence: 20,
    minArea: area * 0.1,
    maxArea: area,
    aspects: PAPER_ASPECTS,
    prefer: 'outermost',
    imageEdges: imageOutline(img, view),
  });
  if (!match || match.score < MIN_SCORE || match.weakest < MIN_WEAKEST_SIDE) return null;
  const refined = await refine(img, mapQuad(match.quad, view.toSource), 0, 3 / scale, false);
  return trimBorder(refined, Math.max(1, quadSize(refined).width * 0.003));
}
