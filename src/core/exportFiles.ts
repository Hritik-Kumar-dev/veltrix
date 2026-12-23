import type { ImageItem, RenameConfig } from '../types';
import { currentAsset } from '../types';
import { generateFinalName, safeFileName } from '../renameUtils';

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Bundle images into one ZIP, named and numbered by their place in the whole queue. */
export async function exportZip(images: ImageItem[], names: Map<string, string>, zipName: string): Promise<void> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  // JPEGs do not shrink any further: store them as they are.
  for (const image of images) zip.file(names.get(image.id) ?? image.name, currentAsset(image).blob);
  saveBlob(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `${zipBaseName(zipName)}.zip`);
}

export const zipBaseName = (raw: string): string => safeFileName(raw.replace(/\.zip$/i, ''), 'veltrix_export');

/** One download per image. Spaced out, because browsers drop downloads fired all at once. */
export async function exportSeparately(images: ImageItem[], names: Map<string, string>): Promise<void> {
  for (const image of images) {
    saveBlob(currentAsset(image).blob, names.get(image.id) ?? image.name);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** Final name of every image, by id. */
export const finalNames = (images: ImageItem[], config: RenameConfig): Map<string, string> =>
  new Map(images.map((image, i) => [image.id, generateFinalName(image, i, config)]));
