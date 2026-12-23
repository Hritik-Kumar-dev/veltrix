/**
 * Keeps the queue between visits, in IndexedDB on this device.
 *
 * Image bytes and image settings live in separate stores, so moving a crop handle never rewrites
 * megabytes of photo.
 */

import type { Cutout, Enhanced, ImageItem } from '../types';
import { DEFAULT_RESIZE_CONFIG } from '../types';
import { createAsset, openAsset } from './assets';
import type { ImageAsset, StoredAsset } from './assets';

const DB_NAME = 'veltrix';
const ITEMS = 'items';
const ASSETS = 'assets';
const META = 'meta';
const ORDER = 'order';
/** Where versions before 2 kept everything, as base64 inside a 5 MB quota. */
const LEGACY_KEY = 'narayan_image_store';

type StoredItem = Omit<ImageItem, 'original' | 'processed' | 'cutout' | 'enhanced'> & {
  hasResult: boolean;
  /** Missing in items saved before these steps existed. */
  cutout?: Omit<Cutout, 'result'> | null;
  enhanced?: Omit<Enhanced, 'result'> | null;
};

const KINDS = ['original', 'processed', 'cutout', 'enhanced'] as const;
type AssetKind = (typeof KINDS)[number];

const assetKey = (id: string, kind: AssetKind) => `${id}/${kind}`;

let database: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(ITEMS, { keyPath: 'id' });
      request.result.createObjectStore(ASSETS);
      request.result.createObjectStore(META);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((err) => {
    database = null;
    throw err;
  });
  return database;
}

const read = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Storage was interrupted'));
    tx.onerror = () => reject(tx.error);
  });

const stored = ({ blob, thumb, width, height }: ImageAsset): StoredAsset => ({ blob, thumb, width, height });

const assetOf = (image: ImageItem, kind: AssetKind): ImageAsset | null =>
  (kind === 'cutout' || kind === 'enhanced' ? image[kind]?.result : image[kind]) ?? null;

/** Write what changed between two versions of the queue. Unchanged images are the same object. */
export async function persistChanges(before: ImageItem[], after: ImageItem[]): Promise<void> {
  if (before === after) return;
  const db = await open();
  const tx = db.transaction([ITEMS, ASSETS, META], 'readwrite');
  const done = finished(tx);
  const items = tx.objectStore(ITEMS);
  const assets = tx.objectStore(ASSETS);
  const known = new Map(before.map((image) => [image.id, image]));

  for (const image of after) {
    const old = known.get(image.id);
    known.delete(image.id);
    if (old === image) continue;
    const { id, name, status, needsReview, crop, resizeConfig, processed, cutout, enhanced } = image;
    items.put({
      id, name, status, needsReview, crop, resizeConfig,
      hasResult: processed !== null,
      cutout: cutout && { matte: cutout.matte, method: cutout.method, backdrop: cutout.backdrop },
      enhanced: enhanced && { settings: enhanced.settings },
    } satisfies StoredItem);
    for (const kind of KINDS) {
      const asset = assetOf(image, kind);
      if (old && assetOf(old, kind) === asset) continue;
      if (asset) assets.put(stored(asset), assetKey(image.id, kind));
      else assets.delete(assetKey(image.id, kind));
    }
  }
  for (const id of known.keys()) {
    items.delete(id);
    for (const kind of KINDS) assets.delete(assetKey(id, kind));
  }
  tx.objectStore(META).put(after.map((image) => image.id), ORDER);
  await done;
}

export async function loadQueue(): Promise<ImageItem[]> {
  const db = await open();
  const tx = db.transaction([ITEMS, ASSETS, META], 'readonly');
  const [records, order] = await Promise.all([
    read(tx.objectStore(ITEMS).getAll() as IDBRequest<StoredItem[]>),
    read(tx.objectStore(META).get(ORDER) as IDBRequest<string[] | undefined>),
  ]);
  const place = new Map((order ?? []).map((id, i) => [id, i]));
  records.sort((a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity));

  const assets = tx.objectStore(ASSETS);
  const loaded = await Promise.all(records.map(async ({ hasResult, cutout, enhanced, ...settings }) => {
    const get = (kind: AssetKind) => read(assets.get(assetKey(settings.id, kind)) as IDBRequest<StoredAsset | undefined>);
    const [original, processed, cut, better] = await Promise.all([
      get('original'), hasResult ? get('processed') : undefined, cutout ? get('cutout') : undefined, enhanced ? get('enhanced') : undefined,
    ]);
    if (!original) return null;
    const image: ImageItem = {
      ...settings,
      original: openAsset(original),
      processed: processed ? openAsset(processed) : null,
      cutout: cutout && cut ? { ...cutout, result: openAsset(cut) } : null,
      enhanced: enhanced && better ? { ...enhanced, result: openAsset(better) } : null,
      status: processed ? settings.status : 'pending',
    };
    return image;
  }));
  return loaded.filter((image) => image !== null);
}

interface LegacyItem {
  id: string;
  name: string;
  originalDataUrl: string;
  processedDataUrl: string | null;
  status: string;
  resizeConfig?: ImageItem['resizeConfig'];
}

const assetFromDataUrl = async (dataUrl: string) => createAsset(await (await fetch(dataUrl)).blob());

/** Images saved by an earlier version. Their crops were in screen pixels and cannot be carried over. */
export async function loadLegacyQueue(): Promise<ImageItem[]> {
  const raw = localStorage.getItem(LEGACY_KEY);
  if (!raw) return [];
  const images: ImageItem[] = [];
  for (const old of JSON.parse(raw) as LegacyItem[]) {
    try {
      const processed = old.processedDataUrl ? await assetFromDataUrl(old.processedDataUrl) : null;
      images.push({
        id: old.id,
        name: old.name,
        original: await assetFromDataUrl(old.originalDataUrl),
        processed,
        cutout: null,
        enhanced: null,
        status: processed && old.status === 'done' ? 'done' : 'pending',
        needsReview: false,
        crop: null,
        resizeConfig: { ...DEFAULT_RESIZE_CONFIG, ...old.resizeConfig },
      });
    } catch (err) {
      console.warn(`Could not carry over ${old.name}`, err);
    }
  }
  return images;
}

/** Call once the old images are safely in the new storage. */
export const forgetLegacyQueue = (): void => localStorage.removeItem(LEGACY_KEY);

// ── Small settings stay in localStorage ───────────────────────────────────────

export function loadSettings<T extends object>(key: string, defaults: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...defaults, ...(JSON.parse(raw) as Partial<T>) } : defaults;
  } catch {
    return defaults;
  }
}

export function saveSettings(key: string, value: object): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn(`Could not save ${key}`, err);
  }
}
