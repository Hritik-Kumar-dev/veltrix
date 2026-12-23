/** Everything on a page is measured in millimetres. Zoom and dpi only matter when drawing it. */

export type PagePreset = 'A4' | 'A3' | 'Legal' | 'B4' | 'Custom';
export type DisplayUnit = 'mm' | 'cm' | 'in';

export interface PageSize {
  name: PagePreset;
  /** Portrait width and height. */
  width_mm: number;
  height_mm: number;
}

export interface PrintElement {
  id: string;
  /** Id of the image in the queue. */
  sourceImageId: string;
  /** Top-left corner before rotation. */
  x_mm: number;
  y_mm: number;
  width_mm: number;
  height_mm: number;
  /** Clockwise, about the centre. */
  rotation_deg: number;
  lockAspect: boolean;
  /** Higher is on top. */
  zIndex: number;
  /** Fill the box and crop what sticks out, as for ID photos. */
  cover?: boolean;
  /** A thin line around it to cut along. */
  border?: boolean;
  /** Print a line to cut along, this many mm away from what is visible. None when left out. */
  cutAround?: number;
}

/** Free layouts and passport sheets are kept apart. */
export type PrintMode = 'free' | 'passport';

/** One page. Pages of one layout share `group` and print as one file. */
export interface PrintDocument {
  id: string;
  group: string;
  mode: PrintMode;
  name: string;
  page: PageSize;
  portrait: boolean;
  elements: PrintElement[];
  exportSettings: { dpi: number };
  /** Number of the saved piece of paper this page is printed on. */
  piece?: number;
  /** Pictures were placed by hand, so they stay put until packing is asked for. */
  manual?: boolean;
  /** Mark where to cut off the blank rest, and the number that rest is saved under. */
  cut?: { piece: number; saved?: boolean };
}

/** The blank rest of a printed page, cut off and kept. */
export interface PaperPiece {
  number: number;
  width_mm: number;
  height_mm: number;
  /** ISO date. */
  savedAt: string;
}

/** How pictures are kept apart and packed. */
export interface PackSettings {
  gap: number;
  /** Strip along the edge that the printer cannot reach. */
  margin: number;
  turn: boolean;
  /** Fill saved paper before taking new sheets. */
  usePieces: boolean;
}

export interface PassportSettings {
  width_mm: number;
  height_mm: number;
  perRow: number;
  gap: number;
  border: boolean;
  /** Photos of each person, unless `counts` says otherwise. */
  copies: number;
  /** By image id. */
  counts: Record<string, number>;
}

/** How large a picture is printed, and how often. */
export interface PrintSize {
  width_mm: number;
  height_mm: number;
  /** Which side was asked for. The other follows the picture's proportions, unless both are fixed. */
  fixed: 'width' | 'height' | 'both';
  copies: number;
}
