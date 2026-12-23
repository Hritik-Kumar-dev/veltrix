import { enhancePixels } from '../imaging/client';
import type { Progress } from '../imaging/client';
import { pixelsToAsset, readPixels, sizeWithin } from '../imaging/pixels';
import { plainAsset } from '../types';
import type { EnhanceSettings, Enhanced, ImageItem } from '../types';
import { AUTO_COLOR } from './color';

/** Enlarging starts from at most this: four times it is A4 at over 300 dpi. */
const ENLARGE_FROM = 1024;
const MAX_SIDE = 4096;

export const AUTO_ENHANCE: EnhanceSettings = { ...AUTO_COLOR, enlarge: false };

/** Always starts from the picture before enhancing, so doing it twice does not pile up. */
export async function enhanceImage(image: ImageItem, settings: EnhanceSettings, onProgress?: Progress): Promise<Enhanced> {
  const source = plainAsset(image);
  const { width, height } = sizeWithin(source, settings.enlarge ? ENLARGE_FROM : MAX_SIDE);
  const pixels = await enhancePixels(await readPixels(source, width, height), settings, settings.enlarge, onProgress);
  return { settings, result: await pixelsToAsset(pixels) };
}
