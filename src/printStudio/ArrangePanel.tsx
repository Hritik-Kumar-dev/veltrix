import { useState } from 'react';
import { LayoutGrid, Link2, Link2Off, Loader2 } from 'lucide-react';
import { NumberField, NumberInput } from '../components/NumberField';
import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import { printDpi, resolveSize, sizeByLongest } from './layout';
import type { DisplayUnit, PrintSize } from './types';
import { displayToMm, mmToDisplay } from './units';

/** Below this, a print looks soft at arm's length. */
export const LOW_DPI = 150;

export interface ArrangeOptions {
  gap: number;
  turn: boolean;
  useLeftovers: boolean;
}

interface Props {
  images: ImageItem[];
  sizes: Record<string, PrintSize>;
  unit: DisplayUnit;
  /** Leftover sheets other than the page in view. */
  leftovers: number;
  busy: boolean;
  onSizes: (patch: Record<string, PrintSize>) => void;
  onArrange: (options: ArrangeOptions) => void;
}

const ratioOf = (image: ImageItem) => currentAsset(image).width / currentAsset(image).height;

/** Exact sizes and copies of each picture, and the button that packs them onto the least paper. */
export function ArrangePanel({ images, sizes, unit, leftovers, busy, onSizes, onArrange }: Props) {
  const [longest, setLongest] = useState(80);
  const [gap, setGap] = useState(2);
  const [turn, setTurn] = useState(true);
  const [useLeftovers, setUseLeftovers] = useState(true);
  const step = unit === 'mm' ? 1 : 0.1;
  const total = images.reduce((sum, image) => sum + resolveSize(sizes[image.id], ratioOf(image)).copies, 0);

  return (
    <>
      <div className="size-all">
        <NumberField label={`Longest side of all (${unit})`} value={mmToDisplay(longest, unit)} min={mmToDisplay(5, unit)} step={step} live onChange={(v) => setLongest(displayToMm(v, unit))} />
        <button
          type="button" className="btn" disabled={!images.length}
          onClick={() => onSizes(Object.fromEntries(images.map((image) => {
            const ratio = ratioOf(image);
            return [image.id, { ...sizeByLongest(ratio, longest), copies: resolveSize(sizes[image.id], ratio).copies }];
          })))}
        >Set all</button>
      </div>

      {images.length > 0 && (
        <ul className="size-list" aria-label="Size of each picture">
          <li className="size-row size-row--head" aria-hidden="true"><span /><span>Width</span><span /><span>Height</span><span>Copies</span></li>
          {images.map((image) => {
            const asset = currentAsset(image);
            const ratio = asset.width / asset.height;
            const size = resolveSize(sizes[image.id], ratio);
            const both = size.fixed === 'both';
            const dpi = printDpi(asset, size.width_mm, size.height_mm);
            const set = (patch: Partial<PrintSize>) => onSizes({ [image.id]: { ...size, ...patch } });
            return (
              <li key={image.id} className="size-row">
                <span className="size-thumb" title={image.name}><img src={asset.thumbUrl} alt="" loading="lazy" /></span>
                <NumberInput
                  aria-label={`Width of ${image.name} in ${unit}`} value={mmToDisplay(size.width_mm, unit)} min={mmToDisplay(5, unit)} step={step}
                  onChange={(v) => set({ width_mm: displayToMm(v, unit), fixed: both ? 'both' : 'width' })}
                />
                <button
                  type="button" className="icon-btn size-link" aria-pressed={!both}
                  title={both ? 'Stretched to exactly this width and height. Click to keep its proportions.' : 'Keeps its proportions. Click to set width and height separately.'}
                  aria-label={`Keep the proportions of ${image.name}`}
                  onClick={() => set({ fixed: both ? 'width' : 'both' })}
                >{both ? <Link2Off size={14} /> : <Link2 size={14} />}</button>
                <NumberInput
                  aria-label={`Height of ${image.name} in ${unit}`} value={mmToDisplay(size.height_mm, unit)} min={mmToDisplay(5, unit)} step={step}
                  onChange={(v) => set({ height_mm: displayToMm(v, unit), fixed: both ? 'both' : 'height' })}
                />
                <NumberInput aria-label={`Copies of ${image.name}`} value={size.copies} min={0} max={200} whole live onChange={(copies) => set({ copies })} />
                {dpi < LOW_DPI && size.copies > 0 && <span className="size-warning">Only {dpi} dpi at this size. Enhance it, or it prints soft.</span>}
              </li>
            );
          })}
        </ul>
      )}

      <div className="field-row">
        <NumberField label="Gap for cutting (mm)" value={gap} min={0} max={50} step={0.5} live onChange={setGap} />
      </div>
      <label className="check"><input type="checkbox" checked={turn} onChange={(e) => setTurn(e.target.checked)} /> Turn pictures to save paper</label>
      {leftovers > 0 && (
        <label className="check"><input type="checkbox" checked={useLeftovers} onChange={(e) => setUseLeftovers(e.target.checked)} /> Fill leftover sheets first ({leftovers})</label>
      )}
      <button type="button" className="btn btn--block" disabled={!total || busy} onClick={() => onArrange({ gap, turn, useLeftovers })}>
        {busy ? <Loader2 size={16} className="spin" /> : <LayoutGrid size={16} />}
        {busy ? 'Finding the tightest fit' : <span>Arrange {total} {total === 1 ? 'picture' : 'pictures'}</span>}
      </button>
    </>
  );
}
