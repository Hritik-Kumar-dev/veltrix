import { useState } from 'react';
import { ImageDown, Link2, Link2Off, Loader2 } from 'lucide-react';
import { NumberField } from '../components/NumberField';
import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import { LOW_DPI, printDpi, resolveSize, sizeByLongest } from './layout';
import type { DisplayUnit, PrintSize } from './types';
import { displayToMm, mmToDisplay } from './units';

type Side = 'longest' | 'width' | 'height';
const SIDES: { value: Side; label: string }[] = [
  { value: 'longest', label: 'Longest side' }, { value: 'width', label: 'Width' }, { value: 'height', label: 'Height' },
];

interface Props {
  images: ImageItem[];
  sizes: Record<string, PrintSize>;
  unit: DisplayUnit;
  busy: boolean;
  onSizes: (patch: Record<string, PrintSize>) => void;
  onPlace: () => void;
}

/** Size and number of the pictures ticked in the tray, before they go on the page. */
export function PickPanel({ images, sizes, unit, busy, onSizes, onPlace }: Props) {
  const [side, setSide] = useState<Side>('longest');
  const all = images.map((image) => {
    const asset = currentAsset(image);
    const ratio = asset.width / asset.height;
    return { image, asset, ratio, size: resolveSize(sizes[image.id], ratio) };
  });
  const [first] = all;
  const single = all.length === 1;
  const both = first.size.fixed === 'both';
  const step = unit === 'mm' ? 1 : 0.1;
  const min = mmToDisplay(5, unit);
  const total = all.reduce((sum, { size }) => sum + size.copies, 0);
  const soft = all.filter(({ asset, size }) => printDpi(asset, size.width_mm, size.height_mm) < LOW_DPI).length;

  const setAll = (change: (entry: (typeof all)[number]) => Partial<PrintSize>) =>
    onSizes(Object.fromEntries(all.map((entry) => [entry.image.id, { ...entry.size, ...change(entry) }])));
  const shownSide = side === 'width' ? first.size.width_mm : side === 'height' ? first.size.height_mm : Math.max(first.size.width_mm, first.size.height_mm);
  const setSideTo = (shown: number) => {
    const mm = displayToMm(shown, unit);
    setAll(({ ratio }) => (side === 'longest' ? sizeByLongest(ratio, mm)
      : side === 'width' ? { width_mm: mm, height_mm: mm / ratio, fixed: 'width' } : { height_mm: mm, width_mm: mm * ratio, fixed: 'height' }));
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <h3>{single ? 'Size' : `Size of ${all.length} pictures`}</h3>
        {single && <span className="data panel-value">{printDpi(first.asset, first.size.width_mm, first.size.height_mm)} dpi</span>}
      </div>
      {single ? (
        <div className="size-pair">
          <NumberField
            label={`Width (${unit})`} value={mmToDisplay(first.size.width_mm, unit)} min={min} step={step}
            onChange={(v) => setAll(() => ({ width_mm: displayToMm(v, unit), fixed: both ? 'both' : 'width' }))}
          />
          <button
            type="button" className="icon-btn" aria-pressed={!both} aria-label="Keep proportions"
            title={both ? 'Stretched to exactly this size. Click to keep the proportions.' : 'Keeps the proportions. Click to set both sides freely.'}
            onClick={() => setAll(({ size }) => ({ ...size, fixed: both ? 'width' : 'both' }))}
          >{both ? <Link2Off size={15} /> : <Link2 size={15} />}</button>
          <NumberField
            label={`Height (${unit})`} value={mmToDisplay(first.size.height_mm, unit)} min={min} step={step}
            onChange={(v) => setAll(() => ({ height_mm: displayToMm(v, unit), fixed: both ? 'both' : 'height' }))}
          />
        </div>
      ) : (
        <>
          <div className="segmented" role="group" aria-label="Side to set">
            {SIDES.map((s) => <button key={s.value} type="button" aria-pressed={side === s.value} onClick={() => setSide(s.value)}>{s.label}</button>)}
          </div>
          <NumberField label={`${SIDES.find((s) => s.value === side)!.label} of each (${unit})`} value={mmToDisplay(shownSide, unit)} min={min} step={step} onChange={setSideTo} />
        </>
      )}
      <NumberField label={single ? 'Copies' : 'Copies of each'} value={first.size.copies} min={1} max={500} whole live onChange={(copies) => setAll(() => ({ copies }))} />
      {soft > 0 && <p className="size-warning">{single ? 'Prints soft at this size.' : `${soft} of them print soft at this size.`} Choose HD or UHD below.</p>}
      <button type="button" className="btn btn--primary btn--block" disabled={busy} onClick={onPlace}>
        {busy ? <Loader2 size={16} className="spin" /> : <ImageDown size={16} />} Put {total === 1 ? 'it' : total} on the page
      </button>
    </section>
  );
}
