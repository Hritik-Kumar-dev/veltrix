import { Grid2x2Plus } from 'lucide-react';
import { NumberField, NumberInput } from '../components/NumberField';
import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import { LOW_DPI, countOf, gridFor, printDpi } from './layout';
import type { PassportSettings } from './types';

const SIZES = [
  { label: 'Passport, India: 35 × 45 mm', width: 35, height: 45 },
  { label: 'Square 2 × 2 inch: 51 × 51 mm', width: 51, height: 51 },
  { label: 'PAN card: 25 × 35 mm', width: 25, height: 35 },
  { label: 'Stamp size: 20 × 25 mm', width: 20, height: 25 },
];

interface Props {
  images: ImageItem[];
  settings: PassportSettings;
  page: { width_mm: number; height_mm: number };
  onChange: (patch: Partial<PassportSettings>) => void;
  onMake: () => void;
}

const short = (mm: number) => Number(mm.toFixed(1));

export function PassportPanel({ images, settings, page, onChange, onMake }: Props) {
  const { width_mm, height_mm, perRow } = settings;
  const known = SIZES.findIndex((s) => s.width === width_mm && s.height === height_mm);
  const grid = gridFor(settings, page);
  const smaller = grid.width < width_mm - 0.05;
  const total = images.reduce((sum, image) => sum + countOf(settings, image.id), 0);
  const rows = Math.ceil(total / perRow);

  return (
    <section className="panel">
      <div className="panel-head"><h3>Passport photos</h3></div>
      <label className="field"><span>Photo size</span>
        <select
          value={known}
          onChange={(e) => {
            const size = SIZES[Number(e.target.value)];
            // A size of its own starts just off the preset, so that the fields for it open.
            onChange(size ? { width_mm: size.width, height_mm: size.height } : { width_mm: 30, height_mm: 40 });
          }}
        >
          {SIZES.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}
          <option value={-1}>Own size</option>
        </select>
      </label>
      {known < 0 && (
        <div className="field-row">
          <NumberField label="Width (mm)" value={width_mm} min={10} max={200} onChange={(v) => onChange({ width_mm: v })} />
          <NumberField label="Height (mm)" value={height_mm} min={10} max={280} onChange={(v) => onChange({ height_mm: v })} />
        </div>
      )}
      <div className="field-row">
        <NumberField label="Photos in a row" value={perRow} min={1} max={20} whole live onChange={(v) => onChange({ perRow: Math.min(20, Math.max(1, v)) })} />
        <NumberField label="Gap (mm)" value={settings.gap} min={0} max={20} step={0.5} live onChange={(v) => onChange({ gap: Math.min(20, Math.max(0, v)) })} />
      </div>
      {smaller && (
        <p className="size-warning">
          {perRow} in a row print at {short(grid.width)} × {short(grid.height)} mm.
          {grid.exactPerRow > 0 && <> <button type="button" className="link-btn" onClick={() => onChange({ perRow: grid.exactPerRow })}>Exact size, {grid.exactPerRow} in a row</button></>}
        </p>
      )}
      <NumberField label="Photos of each person" value={settings.copies} min={1} max={500} whole live onChange={(copies) => onChange({ copies: Math.max(1, copies), counts: {} })} />
      {images.length > 0 ? (
        <ul className="people" aria-label="Photos of each person">
          {images.map((image) => {
            const asset = currentAsset(image);
            const dpi = printDpi(asset, grid.width, grid.height);
            return (
              <li key={image.id}>
                <img src={asset.thumbUrl} alt="" />
                <span className="people-name" title={image.name}>{image.name}{dpi < LOW_DPI && <span className="size-warning">Only {dpi} dpi</span>}</span>
                <NumberInput
                  aria-label={`Photos of ${image.name}`} value={countOf(settings, image.id)} min={0} max={500} whole live
                  onChange={(n) => onChange({ counts: { ...settings.counts, [image.id]: Math.max(0, n) } })}
                />
              </li>
            );
          })}
        </ul>
      ) : <p className="hint">Pick the photos on the left.</p>}
      <label className="check"><input type="checkbox" checked={settings.border} onChange={(e) => onChange({ border: e.target.checked })} /> Thin line around each photo</label>
      <button type="button" className="btn btn--primary btn--block" disabled={!total} onClick={onMake}>
        <Grid2x2Plus size={16} /> {total ? `Make sheet: ${total} ${total === 1 ? 'photo' : 'photos'}, ${rows} ${rows === 1 ? 'row' : 'rows'}` : 'Make sheet'}
      </button>
    </section>
  );
}
