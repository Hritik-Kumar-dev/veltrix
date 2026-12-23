/** An image as the app holds it: compressed bytes, a small thumbnail, and URLs to show both. */

import { loadImage } from '../autoCrop/imageView';
import type { Size } from '../autoCrop/geometry';
import { toBlob } from './encode';
import { newCanvas } from './renderCrop';

const THUMB_SIDE = 240;

export interface StoredAsset extends Size {
  blob: Blob;
  thumb: Blob;
}

export interface ImageAsset extends StoredAsset {
  url: string;
  thumbUrl: string;
}

export const openAsset = (stored: StoredAsset): ImageAsset => ({
  ...stored,
  url: URL.createObjectURL(stored.blob),
  thumbUrl: URL.createObjectURL(stored.thumb),
});

/** Free the memory behind an asset. Waits a moment for anything still painting it. */
export function releaseAsset(asset: ImageAsset | null): void {
  if (!asset) return;
  setTimeout(() => {
    URL.revokeObjectURL(asset.url);
    URL.revokeObjectURL(asset.thumbUrl);
  }, 5000);
}

/** Decode `blob` once to learn its size and make a thumbnail. Throws if it is not an image. */
export async function createAsset(blob: Blob): Promise<ImageAsset> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const { naturalWidth: width, naturalHeight: height } = img;
    if (!width || !height) throw new Error('This image has no pixel size');
    const scale = Math.min(1, THUMB_SIDE / Math.max(width, height));
    const [canvas, ctx] = newCanvas(width * scale, height * scale);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const thumb = await toBlob(canvas, 'image/jpeg', 0.8);
    return { blob, thumb, width, height, url, thumbUrl: URL.createObjectURL(thumb) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}
