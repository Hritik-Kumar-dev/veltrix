import type { ImageItem, RenameConfig } from './types';

type Named = Pick<ImageItem, 'name' | 'processed'> & Partial<Pick<ImageItem, 'cutout' | 'enhanced'>>;

/** Ending that matches what is exported: cut-outs are PNG, other results JPEG, untouched files keep theirs. */
function extension({ processed, cutout, enhanced }: Named, original: string): string {
  const result = enhanced?.result ?? cutout?.result;
  if (result) return result.blob.type === 'image/png' ? '.png' : '.jpg';
  return processed ? '.jpg' : original.toLowerCase();
}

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
  return safeFileName(parts.join('_'), 'image') + extension(image, ext);
}
