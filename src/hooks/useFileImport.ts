import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { importFiles, isPdf } from '../core/importFiles';
import type { ImageItem } from '../types';

const looksUsable = (file: File) => file.type.startsWith('image/') || isPdf(file);

/** Importing from the file picker, from files dropped anywhere on the window, and from the clipboard. */
export function useFileImport(onItems: (items: ImageItem[]) => void) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [dropping, setDropping] = useState(false);

  const importAll = useCallback(async (files: File[]) => {
    if (!files.length) return;
    setProgress({ done: 0, total: files.length });
    const { added, failed } = await importFiles(files, onItems, (done, total) => setProgress({ done, total }));
    setProgress(null);
    if (failed.length) {
      const names = failed.length > 3 ? `${failed.length} files` : failed.join(', ');
      toast.error(`Could not open ${names}. Use JPG, PNG, WebP or PDF.`, { duration: 6000 });
    } else if (added > 1) {
      toast.success(`${added} images added`);
    }
  }, [onItems]);

  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDropping(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDropping(false);
    };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDropping(false);
      void importAll([...(e.dataTransfer?.files ?? [])]);
    };
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter(looksUsable);
      if (!files.length) return;
      e.preventDefault();
      void importAll(files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
    };
  }, [importAll]);

  return { importAll, progress, dropping };
}
