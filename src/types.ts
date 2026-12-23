import type { ImageAsset } from './core/assets';
import type { Crop } from './core/crop';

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

export interface ImageItem {
  id: string;
  /** File name as imported. Never changed. */
  name: string;
  /** The imported image. Never changed. */
  original: ImageAsset;
  /** The saved result, or null until the first save. */
  processed: ImageAsset | null;
  status: ImageStatus;
  /** Auto-crop was not sure about this one; the user should look at it. */
  needsReview: boolean;
  crop: Crop | null;
  resizeConfig: ResizeCompressConfig;
}

/** What to show or export for an image: the saved result, or the original before that. */
export const currentAsset = (image: ImageItem): ImageAsset => image.processed ?? image.original;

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
