import type { DisplayUnit, PagePreset, PrintDocument } from './types';
import { NumberField } from '../components/NumberField';
import { DISPLAY_UNITS, PAGE_PRESETS, displayToMm, effectivePageSize, formatLength, mmToDisplay } from './units';

interface Props {
  doc: PrintDocument;
  unit: DisplayUnit;
  onUnit: (unit: DisplayUnit) => void;
  onChange: (patch: Partial<Pick<PrintDocument, 'page' | 'portrait'>>) => void;
}

export function PagePanel({ doc, unit, onUnit, onChange }: Props) {
  const { page, portrait } = doc;
  const size = effectivePageSize(doc);
  /** A sheet that went through the printer has the size it has. */
  const locked = doc.used !== undefined;

  const choose = (name: PagePreset) =>
    onChange({ page: name === 'Custom' ? { ...page, name } : { ...PAGE_PRESETS[name] } });

  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Page</h3>
        <span className="data panel-value">{formatLength(size.width_mm, unit)} × {formatLength(size.height_mm, unit)} {unit}</span>
      </div>
      <label className="field"><span>Size</span>
        <select value={page.name} disabled={locked} onChange={(e) => choose(e.target.value as PagePreset)}>
          {Object.keys(PAGE_PRESETS).map((name) => <option key={name}>{name}</option>)}
          <option>Custom</option>
        </select>
      </label>
      {page.name === 'Custom' && !locked && (
        <div className="field-row">
          <NumberField label="Width" value={mmToDisplay(page.width_mm, unit)} min={0.1} onChange={(v) => onChange({ page: { ...page, width_mm: displayToMm(v, unit) } })} />
          <NumberField label="Height" value={mmToDisplay(page.height_mm, unit)} min={0.1} onChange={(v) => onChange({ page: { ...page, height_mm: displayToMm(v, unit) } })} />
        </div>
      )}
      <div className="segmented" role="group" aria-label="Orientation">
        <button type="button" aria-pressed={portrait} disabled={locked} onClick={() => onChange({ portrait: true })}>Portrait</button>
        <button type="button" aria-pressed={!portrait} disabled={locked} onClick={() => onChange({ portrait: false })}>Landscape</button>
      </div>
      <div className="segmented" role="group" aria-label="Units">
        {DISPLAY_UNITS.map((u) => <button key={u} type="button" aria-pressed={unit === u} onClick={() => onUnit(u)}>{u}</button>)}
      </div>
    </section>
  );
}
