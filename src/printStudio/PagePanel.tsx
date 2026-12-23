import type { DisplayUnit, PagePreset, PaperPiece, PrintDocument } from './types';
import { NumberField } from '../components/NumberField';
import { pieceName } from './layout';
import { DISPLAY_UNITS, PAGE_PRESETS, displayToMm, effectivePageSize, formatLength, mmToDisplay } from './units';

interface Props {
  doc: PrintDocument;
  unit: DisplayUnit;
  onUnit: (unit: DisplayUnit) => void;
  onChange: (patch: Partial<Pick<PrintDocument, 'page' | 'portrait'>>) => void;
  onPiece: (piece: PaperPiece) => void;
  pieces: PaperPiece[];
}

export function PagePanel({ doc, unit, pieces, onUnit, onChange, onPiece }: Props) {
  const { page, portrait } = doc;
  const size = effectivePageSize(doc);
  /** A real piece of paper has the size it has. */
  const locked = doc.piece !== undefined;

  const choose = (name: PagePreset) =>
    onChange({ page: name === 'Custom' ? { ...page, name } : { ...PAGE_PRESETS[name] } });

  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Paper</h3>
        <span className="data panel-value">{formatLength(size.width_mm, unit)} × {formatLength(size.height_mm, unit)} {unit}</span>
      </div>
      <label className="field"><span>Size</span>
        <select
          value={doc.piece ?? page.name}
          onChange={(e) => {
            const piece = pieces.find((p) => String(p.number) === e.target.value);
            if (piece) onPiece(piece);
            else choose(e.target.value as PagePreset);
          }}
        >
          {Object.keys(PAGE_PRESETS).map((name) => <option key={name}>{name}</option>)}
          <option>Custom</option>
          {(pieces.length > 0 || locked) && (
            <optgroup label="Saved paper">
              {locked && !pieces.some((p) => p.number === doc.piece) && <option value={doc.piece}>{pieceName(doc.piece!)}, used up</option>}
              {pieces.map((p) => <option key={p.number} value={p.number}>{pieceName(p.number)}, {formatLength(p.width_mm, unit)} × {formatLength(p.height_mm, unit)} {unit}</option>)}
            </optgroup>
          )}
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
