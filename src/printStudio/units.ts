import type { DisplayUnit, PageSize, PagePreset, PrintDocument, PrintMode } from './types';

export const PAGE_PRESETS: Record<Exclude<PagePreset, 'Custom'>, PageSize> = {
  A4: { name: 'A4', width_mm: 210, height_mm: 297 },
  A3: { name: 'A3', width_mm: 297, height_mm: 420 },
  Legal: { name: 'Legal', width_mm: 215.9, height_mm: 355.6 },
  B4: { name: 'B4', width_mm: 250, height_mm: 353 },
};

export const DISPLAY_UNITS: DisplayUnit[] = ['mm', 'cm', 'in'];
const MM_PER: Record<DisplayUnit, number> = { mm: 1, cm: 10, in: 25.4 };

export const mmToDisplay = (mm: number, unit: DisplayUnit): number => mm / MM_PER[unit];
export const displayToMm = (value: number, unit: DisplayUnit): number => value * MM_PER[unit];
export const formatLength = (mm: number, unit: DisplayUnit): string =>
  String(Number(mmToDisplay(mm, unit).toFixed(unit === 'mm' ? 1 : 2)));

/** CSS pixels per millimetre at 100%. */
export const PX_PER_MM = 96 / 25.4;

export function effectivePageSize({ page, portrait }: PrintDocument): { width_mm: number; height_mm: number } {
  return portrait
    ? { width_mm: page.width_mm, height_mm: page.height_mm }
    : { width_mm: page.height_mm, height_mm: page.width_mm };
}

export function createDocument(name: string, mode: PrintMode = 'free'): PrintDocument {
  const id = crypto.randomUUID();
  return {
    id,
    group: id,
    mode,
    name,
    page: { ...PAGE_PRESETS.A4 },
    portrait: true,
    elements: [],
    exportSettings: { dpi: 300 },
  };
}
