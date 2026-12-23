import type { ImageItem, RenameConfig } from './types';

type Named = Pick<ImageItem, 'name' | 'processed'>;

function splitName(name: string): { stem: string; ext: string } {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? { stem: name.slice(0, dot), ext: name.slice(dot) } : { stem: name, ext: '' };
}

/** Characters no common file system or ZIP tool trips over. */
export function safeFileName(raw: string, fallback: string): string {
  const cleaned = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return cleaned || fallback;
}

/** The name an image is exported under, e.g. "class-7_001.jpg". */
export function generateFinalName(image: Named, index: number, config: RenameConfig): string {
  const { stem, ext } = splitName(image.name);
  const parts = [String(config.startNumber + index).padStart(config.padding, '0')];
  if (config.keepOriginalName) parts.unshift(stem);
  if (config.prefix.trim()) parts.unshift(config.prefix.trim());
  // Saved results are always JPEG, whatever the original was.
  return safeFileName(parts.join('_'), 'image') + (image.processed ? '.jpg' : ext.toLowerCase());
}
