/** Runs the detectors on a queue item and turns what they find into crops. */

import type { AutoCropMode, ImageItem } from '../types';
import { cropFromQuad, toRectangle } from './crop';
import type { Crop } from './crop';

export interface CropSuggestion {
  crop: Crop;
  /** The photo's own edges, or the outline of a document, were found with confidence. */
  sure: boolean;
}

const SURE = 0.62;
const PASSPORT_RATIO = 35 / 45;

/** Possible crops for an image, best first. Empty when there is nothing to go by. */
export async function suggestCrops(
  image: ImageItem, mode: AutoCropMode, ratio: number | null,
): Promise<CropSuggestion[]> {
  if (mode === 'document') {
    const { detectDocument } = await import('../autoCrop/detectDocument');
    const corners = await detectDocument(image.original.url);
    return corners ? [{ crop: cropFromQuad(corners, ratio), sure: true }] : [];
  }
  const { detectPhotos } = await import('../autoCrop/detectPhoto');
  const matches = await detectPhotos(image.original.url);
  return matches.map(({ quad, source, confidence }) => ({
    // Without a printed border there is no perspective to undo, just a passport frame to adjust.
    crop: source === 'border'
      ? cropFromQuad(quad, ratio)
      : toRectangle(cropFromQuad(quad), ratio ?? PASSPORT_RATIO, image.original),
    sure: source === 'border' && confidence >= SURE,
  }));
}
