/** Pure state changes of the image queue. */

import type { ImageAsset } from './assets';
import type { Crop } from './crop';
import type { Cutout, Enhanced, ImageItem, PendingDelete, ResizeCompressConfig } from '../types';

export interface QueueState {
  images: ImageItem[];
  activeId: string | null;
  pendingDelete: PendingDelete | null;
}

export type QueueAction =
  | { type: 'restore'; images: ImageItem[] }
  | { type: 'add'; images: ImageItem[] }
  | { type: 'insertAfter'; id: string; images: ImageItem[] }
  | { type: 'select'; id: string }
  | { type: 'selectNext' }
  | { type: 'setCrop'; id: string; crop: Crop }
  | { type: 'setResize'; id: string; config: ResizeCompressConfig }
  | { type: 'save'; id: string; crop: Crop; result: ImageAsset; needsReview: boolean }
  | { type: 'setCutout'; id: string; cutout: Cutout | null }
  | { type: 'setEnhanced'; id: string; enhanced: Enhanced | null }
  | { type: 'flag'; id: string; needsReview: boolean }
  | { type: 'reset'; id: string }
  | { type: 'remove'; id: string }
  | { type: 'undoRemove' }
  | { type: 'forgetRemoved' }
  | { type: 'move'; id: string; to: number }
  | { type: 'clear' };

export const EMPTY_QUEUE: QueueState = { images: [], activeId: null, pendingDelete: null };

/** The next image still to do after `id`, going round to the start; null when all are done. */
export function nextPendingId(images: ImageItem[], id: string | null): string | null {
  const from = images.findIndex((image) => image.id === id);
  const round = [...images.slice(from + 1), ...images.slice(0, Math.max(0, from))];
  return round.find((image) => image.status !== 'done')?.id ?? null;
}

const update = (state: QueueState, id: string, patch: Partial<ImageItem>): QueueState => ({
  ...state,
  images: state.images.map((image) => (image.id === id ? { ...image, ...patch } : image)),
});

export function queueReducer(state: QueueState, action: QueueAction): QueueState {
  const { images, activeId } = state;
  switch (action.type) {
    case 'restore': {
      // Anything imported while storage was loading goes after what was there before.
      const known = new Set(images.map((image) => image.id));
      const all = [...action.images.filter((image) => !known.has(image.id)), ...images];
      return { ...state, images: all, activeId: activeId ?? nextPendingId(all, null) ?? all[0]?.id ?? null };
    }
    case 'add':
      return { ...state, images: [...images, ...action.images], activeId: activeId ?? action.images[0]?.id ?? null };
    case 'insertAfter': {
      const at = images.findIndex((image) => image.id === action.id) + 1;
      return { ...state, images: [...images.slice(0, at), ...action.images, ...images.slice(at)] };
    }
    case 'select':
      return { ...state, activeId: action.id };
    case 'selectNext':
      return { ...state, activeId: nextPendingId(images, activeId) ?? activeId };
    case 'setCrop':
      // The saved result no longer matches: it needs saving again.
      return update(state, action.id, { crop: action.crop, status: 'pending' });
    case 'setResize':
      return update(state, action.id, { resizeConfig: action.config, status: 'pending' });
    case 'save':
      return update(state, action.id, {
        crop: action.crop, processed: action.result, cutout: null, enhanced: null, status: 'done', needsReview: action.needsReview,
      });
    case 'setCutout':
      return update(state, action.id, { cutout: action.cutout, enhanced: null });
    case 'setEnhanced':
      return update(state, action.id, { enhanced: action.enhanced });
    case 'flag':
      return update(state, action.id, { needsReview: action.needsReview });
    case 'reset':
      return update(state, action.id, { crop: null, processed: null, cutout: null, enhanced: null, status: 'pending', needsReview: false });
    case 'remove': {
      const index = images.findIndex((image) => image.id === action.id);
      if (index < 0) return state;
      const rest = images.filter((_, i) => i !== index);
      return {
        images: rest,
        // Stay in place: the image that moved up, or the last one.
        activeId: activeId === action.id ? (rest[index] ?? rest[index - 1])?.id ?? null : activeId,
        pendingDelete: { image: images[index], index },
      };
    }
    case 'undoRemove': {
      if (!state.pendingDelete) return state;
      const { image, index } = state.pendingDelete;
      const restored = [...images];
      restored.splice(Math.min(index, restored.length), 0, image);
      return { images: restored, activeId: image.id, pendingDelete: null };
    }
    case 'forgetRemoved':
      return state.pendingDelete ? { ...state, pendingDelete: null } : state;
    case 'move': {
      const from = images.findIndex((image) => image.id === action.id);
      const to = Math.max(0, Math.min(images.length - 1, action.to));
      if (from < 0 || from === to) return state;
      const next = [...images];
      next.splice(to, 0, ...next.splice(from, 1));
      return { ...state, images: next };
    }
    case 'clear':
      return EMPTY_QUEUE;
  }
}
