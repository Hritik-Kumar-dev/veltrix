import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import type { ImageStore } from '../hooks/useImageStore';
import { DownloadError } from '../imaging/modelFile';
import type { CutMethod } from '../imaging/imaging.worker';
import { croppedAsset } from '../types';
import { EmptyCutout, removeBackground } from './cutout';

export interface RemovalProgress {
  stage: 'download' | 'work';
  share: number;
  /** Pictures finished, and how many there are. */
  done: number;
  total: number;
  /** The picture being worked on. */
  id: string;
}

/** Removes backgrounds one picture after the other and saves each as it is done. */
export function useBackgroundRemoval(store: ImageStore) {
  const [progress, setProgress] = useState<RemovalProgress | null>(null);
  const stopped = useRef(false);
  const latest = useRef(store);
  useEffect(() => { latest.current = store; });
  // Leaving the tab ends a batch after the picture at hand, which is still saved.
  useEffect(() => {
    stopped.current = false;
    return () => { stopped.current = true; };
  }, []);

  const run = useCallback(async (ids: string[], method: CutMethod, backdrop: string | null) => {
    stopped.current = false;
    let failed = 0;
    let empty = 0;
    for (const [done, id] of ids.entries()) {
      if (stopped.current && done > 0) break;
      const image = latest.current.images.find((item) => item.id === id);
      if (!image) continue;
      const step = { done, total: ids.length, id };
      setProgress({ ...step, stage: 'work', share: 0 });
      const source = croppedAsset(image);
      try {
        const cutout = await removeBackground(source, method, backdrop, (stage, share) => setProgress({ ...step, stage, share }));
        const now = latest.current.images.find((item) => item.id === id);
        // Cropped or removed in the meantime: this cut-out belongs to a picture that is gone.
        if (now && croppedAsset(now) === source) latest.current.setCutout(id, cutout);
      } catch (err) {
        console.error(`Could not remove the background of ${image.name}`, err);
        if (err instanceof DownloadError) {
          toast.error('The cut-out model could not be downloaded. Check the internet connection and try again; it goes on where it stopped.', { duration: 7000 });
          break;
        }
        if (err instanceof EmptyCutout) empty++;
        else failed++;
      }
    }
    setProgress(null);
    if (empty) toast.error(`No subject was found in ${empty === 1 ? '1 picture' : `${empty} pictures`}`);
    if (failed) toast.error(`${failed === 1 ? '1 picture' : `${failed} pictures`} could not be processed. Close other tabs to free memory, then try again.`, { duration: 6000 });
  }, []);

  const stop = useCallback(() => { stopped.current = true; }, []);
  return { progress, run, stop };
}
