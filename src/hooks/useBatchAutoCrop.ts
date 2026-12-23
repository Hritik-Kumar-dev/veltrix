import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { suggestCrops } from '../core/autoCrop';
import { processImage } from '../core/processImage';
import type { ImageStore } from './useImageStore';

export interface BatchProgress {
  done: number;
  total: number;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Auto-crops and saves every image still to do, flagging the ones worth a second look. */
export function useBatchAutoCrop(store: ImageStore) {
  const [progress, setProgress] = useState<BatchProgress | null>(null);
  const stopped = useRef(false);
  const latest = useRef(store);
  useEffect(() => { latest.current = store; });
  useEffect(() => () => { stopped.current = true; }, []);

  const run = useCallback(async () => {
    const todo = latest.current.images.filter((image) => image.status !== 'done').map((image) => image.id);
    if (!todo.length) return;
    stopped.current = false;
    setProgress({ done: 0, total: todo.length });
    let cropped = 0;
    let unsure = 0;
    let missed = 0;

    for (const [i, id] of todo.entries()) {
      if (stopped.current) break;
      const { images, editorGlobals, saveResult, flagImage } = latest.current;
      const image = images.find((item) => item.id === id);
      if (image && image.status !== 'done') {
        const { lockedAspectRatio, lockedResizeConfig, autoCropMode } = editorGlobals;
        const ratio = typeof lockedAspectRatio === 'number' ? lockedAspectRatio : null;
        try {
          const found = await suggestCrops(image, autoCropMode, ratio);
          if (found.length) {
            const sure = found[0].sure && found.length === 1;
            const { crop } = found[0];
            const result = await processImage(image.original.url, crop, lockedResizeConfig ?? image.resizeConfig);
            saveResult(id, crop, result, !sure);
            cropped++;
            if (!sure) unsure++;
          } else {
            flagImage(id, true);
            missed++;
          }
        } catch (err) {
          console.error(`Auto-crop failed for ${image.name}`, err);
          flagImage(id, true);
          missed++;
        }
      }
      setProgress({ done: i + 1, total: todo.length });
      // Let the page paint and respond between images.
      await new Promise((resolve) => setTimeout(resolve));
    }

    setProgress(null);
    const parts = [`${count(cropped, 'photo')} cropped`];
    if (unsure) parts.push(`${unsure} to check`);
    if (missed) parts.push(`${missed} not found`);
    toast(parts.join(', '), { duration: 6000 });
  }, []);

  const stop = useCallback(() => { stopped.current = true; }, []);
  return { progress, run, stop };
}
