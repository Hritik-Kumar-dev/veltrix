import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { DEFAULT_EDITOR_GLOBALS, DEFAULT_RENAME_CONFIG, assetsOf } from '../types';
import type { Cutout, EditorGlobals, Enhanced, ImageItem, RenameConfig, ResizeCompressConfig } from '../types';
import { EMPTY_QUEUE, queueReducer } from '../core/queue';
import type { QueueAction } from '../core/queue';
import { releaseAsset } from '../core/assets';
import type { ImageAsset } from '../core/assets';
import type { Crop } from '../core/crop';
import {
  forgetLegacyQueue, loadLegacyQueue, loadQueue, loadSettings, persistChanges, saveSettings,
} from '../core/storage';

const RENAME_KEY = 'narayan_rename_config';
const GLOBALS_KEY = 'narayan_editor_globals';
const SAVE_DELAY_MS = 400;

/** How long a removal can be undone. */
export const UNDO_DELAY_MS = 6000;

/** Saves the queue shortly after each change, one write at a time, and before the page closes. */
function usePersistence(images: ImageItem[], ready: boolean, savedRef: React.RefObject<ImageItem[]>) {
  const latest = useRef(images);
  const writing = useRef<Promise<void>>(Promise.resolve());
  const warned = useRef(false);

  const flush = useCallback(() => {
    writing.current = writing.current.then(async () => {
      const target = latest.current;
      if (savedRef.current === target) return;
      try {
        await persistChanges(savedRef.current, target);
        savedRef.current = target;
      } catch (err) {
        console.error('Could not save the queue', err);
        if (!warned.current) {
          toast.error('This browser is out of storage. Export your work before closing the tab.', { duration: 8000 });
        }
        warned.current = true;
      }
    });
  }, [savedRef]);

  useEffect(() => {
    latest.current = images;
    if (!ready) return;
    const timer = setTimeout(flush, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [images, ready, flush]);

  useEffect(() => {
    if (!ready) return;
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [ready, flush]);
}

export function useImageStore() {
  const [queue, dispatch] = useReducer(queueReducer, EMPTY_QUEUE);
  const [ready, setReady] = useState(false);
  const [renameConfig, setRenameConfig] = useState(() => loadSettings(RENAME_KEY, DEFAULT_RENAME_CONFIG));
  const [editorGlobals, setGlobals] = useState(() => loadSettings(GLOBALS_KEY, DEFAULT_EDITOR_GLOBALS));
  const savedRef = useRef<ImageItem[]>([]);
  const { images, activeId, pendingDelete } = queue;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let restored: ImageItem[] = [];
      try {
        restored = await loadQueue();
        const legacy = await loadLegacyQueue();
        if (legacy.length) {
          const all = [...restored, ...legacy.filter((old) => !restored.some((image) => image.id === old.id))];
          await persistChanges(restored, all);
          forgetLegacyQueue();
          restored = all;
        }
      } catch (err) {
        console.error('Could not open the saved queue', err);
        toast.error('Your saved images could not be opened. New work will not be kept after closing the tab.');
      }
      if (cancelled) return;
      savedRef.current = restored;
      dispatch({ type: 'restore', images: restored });
      setReady(true);
    })();
    return () => { cancelled = true; };
  }, []);

  usePersistence(images, ready, savedRef);
  useEffect(() => saveSettings(RENAME_KEY, renameConfig), [renameConfig]);
  useEffect(() => saveSettings(GLOBALS_KEY, editorGlobals), [editorGlobals]);

  // A removal becomes final when its time runs out or another one replaces it.
  useEffect(() => {
    if (!pendingDelete) return;
    const timer = setTimeout(() => dispatch({ type: 'forgetRemoved' }), UNDO_DELAY_MS);
    return () => clearTimeout(timer);
  }, [pendingDelete]);

  // Free images that nothing refers to any more.
  const held = useRef<ImageItem[]>([]);
  useEffect(() => {
    const now = pendingDelete ? [...images, pendingDelete.image] : images;
    const inUse = new Set(now.flatMap(assetsOf));
    const before = new Set(held.current.flatMap(assetsOf));
    for (const asset of before) if (!inUse.has(asset)) releaseAsset(asset);
    held.current = now;
  }, [images, pendingDelete]);

  const actions = useMemo(() => {
    const act = (action: QueueAction) => dispatch(action);
    return {
      addImages: (added: ImageItem[]) => act({ type: 'add', images: added }),
      insertAfter: (id: string, added: ImageItem[]) => act({ type: 'insertAfter', id, images: added }),
      selectImage: (id: string) => act({ type: 'select', id }),
      selectNext: () => act({ type: 'selectNext' }),
      setCrop: (id: string, crop: Crop) => act({ type: 'setCrop', id, crop }),
      setResizeConfig: (id: string, config: ResizeCompressConfig) => act({ type: 'setResize', id, config }),
      saveResult: (id: string, crop: Crop, result: ImageAsset, needsReview = false) =>
        act({ type: 'save', id, crop, result, needsReview }),
      setCutout: (id: string, cutout: Cutout | null) => act({ type: 'setCutout', id, cutout }),
      setEnhanced: (id: string, enhanced: Enhanced | null) => act({ type: 'setEnhanced', id, enhanced }),
      flagImage: (id: string, needsReview: boolean) => act({ type: 'flag', id, needsReview }),
      resetImage: (id: string) => act({ type: 'reset', id }),
      removeImage: (id: string) => act({ type: 'remove', id }),
      undoRemove: () => act({ type: 'undoRemove' }),
      moveImage: (id: string, to: number) => act({ type: 'move', id, to }),
      clearAll: () => act({ type: 'clear' }),
      setRenameConfig,
      resetRenameConfig: () => setRenameConfig(DEFAULT_RENAME_CONFIG),
      setEditorGlobals: (patch: Partial<EditorGlobals>) => setGlobals((now) => ({ ...now, ...patch })),
    };
  }, []);

  return {
    images, activeId, pendingDelete, ready,
    renameConfig: renameConfig as RenameConfig,
    editorGlobals: editorGlobals as EditorGlobals,
    activeImage: images.find((image) => image.id === activeId) ?? null,
    ...actions,
  };
}

export type ImageStore = ReturnType<typeof useImageStore>;
