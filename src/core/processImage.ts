import type { ResizeCompressConfig } from '../types';
import { loadImage } from '../autoCrop/imageView';
import { createAsset } from './assets';
import type { ImageAsset } from './assets';
import type { Crop } from './crop';
import { encode } from './encode';
import { renderCrop } from './renderCrop';

/** The whole output path: crop, flatten, resize, compress. */
export async function processImage(url: string, crop: Crop, config: ResizeCompressConfig): Promise<ImageAsset> {
  const { blob } = await encode(renderCrop(await loadImage(url), crop), config);
  return createAsset(blob);
}
