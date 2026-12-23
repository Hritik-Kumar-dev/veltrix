import { describe, expect, it } from 'vitest';
import type { ImageItem } from '../types.ts';
import { DEFAULT_RESIZE_CONFIG } from '../types.ts';
import type { ImageAsset } from './assets.ts';
import { fullCrop } from './crop.ts';
import { EMPTY_QUEUE, nextPendingId, queueReducer } from './queue.ts';
import type { QueueAction, QueueState } from './queue.ts';

const asset = { width: 10, height: 10 } as ImageAsset;
const item = (id: string, status: ImageItem['status'] = 'pending'): ImageItem => ({
  id, status, name: `${id}.jpg`, original: asset, processed: null, cutout: null, enhanced: null, needsReview: false, crop: null, resizeConfig: DEFAULT_RESIZE_CONFIG,
});
const queue = (...images: ImageItem[]): QueueState => ({ ...EMPTY_QUEUE, images, activeId: images[0]?.id ?? null });
const run = (state: QueueState, ...actions: QueueAction[]) => actions.reduce(queueReducer, state);
const order = (state: QueueState) => state.images.map((image) => image.id).join('');

describe('queue', () => {
  it('goes round to images skipped earlier', () => {
    expect(nextPendingId([item('a'), item('b', 'done'), item('c')], 'c')).toBe('a');
  });

  it('has nothing next when only the open image is left', () => {
    expect(nextPendingId([item('a', 'done'), item('b')], 'b')).toBeNull();
  });

  it('puts a removed image back where it was', () => {
    const state = run(queue(item('a'), item('b'), item('c')), { type: 'select', id: 'b' }, { type: 'remove', id: 'b' });
    expect([order(state), state.activeId]).toEqual(['ac', 'c']);
    expect(order(run(state, { type: 'undoRemove' }))).toBe('abc');
  });

  it('opens the last image left after removing the end of the list', () => {
    expect(run(queue(item('a'), item('b')), { type: 'select', id: 'b' }, { type: 'remove', id: 'b' }).activeId).toBe('a');
  });

  it('moves images both ways and ignores places outside the list', () => {
    const abc = queue(item('a'), item('b'), item('c'));
    expect(order(run(abc, { type: 'move', id: 'a', to: 2 }))).toBe('bca');
    expect(order(run(abc, { type: 'move', id: 'c', to: -5 }))).toBe('cab');
  });

  it('needs saving again once the crop changes', () => {
    const crop = fullCrop(asset);
    const saved = run(queue(item('a')), { type: 'save', id: 'a', crop, result: asset, needsReview: false });
    expect(saved.images[0].status).toBe('done');
    expect(run(saved, { type: 'setCrop', id: 'a', crop }).images[0].status).toBe('pending');
  });

  it('keeps images imported while the saved ones were still loading', () => {
    expect(order(run(queue(item('new')), { type: 'restore', images: [item('old')] }))).toBe('oldnew');
  });
});
