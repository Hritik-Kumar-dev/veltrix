import type { ImageAsset } from './core/assets';
import type { Crop } from './core/crop';
import type { ColorSettings } from './enhance/color';

export type ImageStatus = 'pending' | 'done';

export interface ResizeCompressConfig {
  /** Largest width in pixels. null = no limit. */
  maxWidth: number | null;
  /** Largest height in pixels. null = no limit. */
  maxHeight: number | null;
  maintainAspectRatio: boolean;
  /** Largest file size in bytes. null = no limit. */
  maxSizeBytes: number | null;
}

export const DEFAULT_RESIZE_CONFIG: ResizeCompressConfig = {
  maxWidth: null,
  maxHeight: null,
  maintainAspectRatio: true,
  maxSizeBytes: null,
};

/** The picture without its background. */
export interface Cutout {
  /** How much of each pixel is kept, as a grey PNG, so that it can still be touched up later. */
  matte: Blob;
  /** Found by its colour (drawing) or by the model (photo). */
  method: 'photo' | 'drawing';
  /** Colour behind the subject, or null for none. */
  backdrop: string | null;
  result: ImageAsset;
}

/** Pixels on the longer side: as they are, up to 1920, or up to 3840. Missing detail is redrawn by a model. */
export type Quality = 'original' | 'hd' | 'uhd';

export interface EnhanceSettings extends ColorSettings {
  quality: Quality;
}

export interface Enhanced {
  settings: EnhanceSettings;
  result: ImageAsset;
}

export interface ImageItem {
  id: string;
  /** File name as imported. Never changed. */
  name: string;
  /** The imported image. Never changed. */
  original: ImageAsset;
  /** The saved result, or null until the first save. */
  processed: ImageAsset | null;
  /** Each step works on the one before it, so redoing one clears those after it. */
  cutout: Cutout | null;
  enhanced: Enhanced | null;
  status: ImageStatus;
  /** Auto-crop was not sure about this one; the user should look at it. */
  needsReview: boolean;
  crop: Crop | null;
  resizeConfig: ResizeCompressConfig;
}

type Steps = Pick<ImageItem, 'original' | 'processed' | 'cutout' | 'enhanced'>;

/** What the background is removed from. */
export const croppedAsset = (image: Steps): ImageAsset => image.processed ?? image.original;
/** What colour correction and enlarging start from. */
export const plainAsset = (image: Steps): ImageAsset => image.cutout?.result ?? croppedAsset(image);
/** What to show, print and export: the furthest step done. */
export const currentAsset = (image: Steps): ImageAsset => image.enhanced?.result ?? plainAsset(image);
/** Every image file an item holds. */
export const assetsOf = (image: Steps): ImageAsset[] =>
  [image.original, image.processed, image.cutout?.result, image.enhanced?.result].filter((asset) => !!asset);

export interface RenameConfig {
  prefix: string;
  keepOriginalName: boolean;
  startNumber: number;
  /** Digits in the number: 3 gives 001. */
  padding: number;
}

export const DEFAULT_RENAME_CONFIG: RenameConfig = {
  prefix: '',
  keepOriginalName: false,
  startNumber: 1,
  padding: 3,
};

/** photo: ID photos, found by face and border. document: the outline of a sheet or card. */
export type AutoCropMode = 'photo' | 'document';

/** Settings that apply to every image. */
export interface EditorGlobals {
  /** Keep this ratio for every image. 'free' = keep it unlocked. null = decide per image. */
  lockedAspectRatio: number | 'free' | null;
  /** Use these output limits for every image. null = decide per image. */
  lockedResizeConfig: ResizeCompressConfig | null;
  zipFilename: string;
  autoCropMode: AutoCropMode;
  /** Run auto-crop as soon as an untouched image is opened. */
  autoApplyAutoCrop: boolean;
}

export const DEFAULT_EDITOR_GLOBALS: EditorGlobals = {
  lockedAspectRatio: null,
  lockedResizeConfig: null,
  zipFilename: 'veltrix_export',
  autoCropMode: 'photo',
  autoApplyAutoCrop: true,
};

/** The last removed image, kept for a moment so the removal can be undone. */
export interface PendingDelete {
  image: ImageItem;
  index: number;
}
