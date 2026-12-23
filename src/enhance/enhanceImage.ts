import { enhancePixels } from '../imaging/client';
import type { Progress } from '../imaging/client';
import { clearCanvas, pixelsToAsset, pixelsToCanvas, readPixels, sizeWithin } from '../imaging/pixels';
import { plainAsset } from '../types';
import type { EnhanceSettings, Enhanced, ImageItem, Quality } from '../types';
import { NO_COLOR, isNeutral } from './color';

const MAX_SIDE = 4096;
/** `side` is what to reach. `from` limits what the model works on, which sets how long it takes. */
export const QUALITY: Record<Exclude<Quality, 'original'>, { label: string; side: number; from: number }> = {
  hd: { label: 'HD', side: 1920, from: 720 },
  uhd: { label: 'UHD', side: 3840, from: 1024 },
};

export const PLAIN: EnhanceSettings = { ...NO_COLOR, quality: 'original' };

/** Saved before there was a choice of quality. */
type OldSettings = EnhanceSettings & { enlarge?: boolean };
export const settingsOf = (image: ImageItem): EnhanceSettings => {
  const saved = image.enhanced?.settings as OldSettings | undefined;
  return saved ? { ...PLAIN, ...saved, quality: saved.quality ?? (saved.enlarge ? 'uhd' : 'original') } : PLAIN;
};

const longest = ({ width, height }: { width: number; height: number }) => Math.max(width, height);

/** Whether a picture has that many pixels of its own already. */
export const hasQuality = (image: ImageItem, quality: Quality): boolean =>
  quality === 'original' || longest(plainAsset(image)) >= QUALITY[quality].side;

/**
 * Always starts from the picture before enhancing, so doing it twice does not pile up. Null when the
 * settings change nothing.
 */
export async function enhanceImage(image: ImageItem, settings: EnhanceSettings, onProgress?: Progress): Promise<Enhanced | null> {
  const source = plainAsset(image);
  const goal = settings.quality === 'original' || hasQuality(image, settings.quality) ? null : QUALITY[settings.quality];
  if (!goal && isNeutral(settings)) return null;
  const { width, height } = sizeWithin(source, goal ? goal.from : MAX_SIDE);
  let pixels = await enhancePixels(await readPixels(source, width, height), settings, goal !== null, onProgress);
  if (goal && longest(pixels) > goal.side) {
    const size = sizeWithin(pixels, goal.side);
    const [canvas, ctx] = clearCanvas(size.width, size.height);
    ctx.drawImage(pixelsToCanvas(pixels), 0, 0, canvas.width, canvas.height);
    pixels = { ...size, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data as Uint8ClampedArray };
  }
  return { settings, result: await pixelsToAsset(pixels) };
}
