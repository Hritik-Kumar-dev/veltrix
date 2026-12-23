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
}

export interface PrintDocument {
  id: string;
  name: string;
  page: PageSize;
  portrait: boolean;
  elements: PrintElement[];
  exportSettings: { dpi: number };
}
