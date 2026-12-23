/** Turns picked, dropped or pasted files into queue items. The one import path for the whole app. */

import type { ImageItem } from '../types';
import { DEFAULT_RESIZE_CONFIG } from '../types';
import { createAsset, openAsset } from './assets';
import type { ImageAsset } from './assets';

export const ACCEPTED_FILES = 'image/*,application/pdf,.pdf';

export const isPdf = (file: File): boolean => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

export function newItem(name: string, original: ImageAsset): ImageItem {
  return {
    id: crypto.randomUUID(),
    name,
    original,
    processed: null,
    cutout: null,
    enhanced: null,
    status: 'pending',
    needsReview: false,
    crop: null,
    resizeConfig: { ...DEFAULT_RESIZE_CONFIG },
  };
}

export interface ImportResult {
  added: number;
  failed: string[];
}

/**
 * Import files in order, handing each over as soon as it is ready, so a large batch fills the queue
 * while it loads and one broken file does not lose the rest.
 */
export async function importFiles(
  files: File[], onItems: (items: ImageItem[]) => void, onProgress?: (done: number, total: number) => void,
): Promise<ImportResult> {
  const result: ImportResult = { added: 0, failed: [] };
  for (const [i, file] of files.entries()) {
    try {
      if (isPdf(file)) {
        const { pdfPages } = await import('../pdfUtils');
        for await (const page of pdfPages(file)) {
          onItems([newItem(page.name, await createAsset(page.blob))]);
          result.added++;
        }
      } else {
        onItems([newItem(file.name, await createAsset(file))]);
        result.added++;
      }
    } catch (err) {
      console.warn(`Could not import ${file.name}`, err);
      result.failed.push(file.name);
    }
    onProgress?.(i + 1, files.length);
  }
  return result;
}

/** An independent copy of an item, with its own URLs so that removing one never affects the other. */
export function duplicateItem(image: ImageItem): ImageItem {
  const dot = image.name.lastIndexOf('.');
  const name = dot > 0 ? `${image.name.slice(0, dot)} (copy)${image.name.slice(dot)}` : `${image.name} (copy)`;
  return {
    ...image,
    id: crypto.randomUUID(),
    name,
    original: openAsset(image.original),
    processed: image.processed && openAsset(image.processed),
    cutout: image.cutout && { ...image.cutout, result: openAsset(image.cutout.result) },
    enhanced: image.enhanced && { ...image.enhanced, result: openAsset(image.enhanced.result) },
  };
}
