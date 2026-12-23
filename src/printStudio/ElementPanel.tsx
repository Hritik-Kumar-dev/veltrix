import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react';
import type { DisplayUnit, PrintElement } from './types';
import { NumberField } from '../components/NumberField';
import { LOW_DPI } from './ArrangePanel';
import { displayToMm, mmToDisplay } from './units';

interface Props {
  element: PrintElement;
  unit: DisplayUnit;
  /** Pixels per inch at this size. */
  dpi: number;
  onUpdate: (patch: Partial<Omit<PrintElement, 'id'>>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onRestack: (direction: 1 | -1) => void;
}

export function ElementPanel({ element: el, unit, dpi, onUpdate, onDelete, onDuplicate, onRestack }: Props) {
  const aspect = el.width_mm / el.height_mm;
  const step = unit === 'mm' ? 1 : 0.1;
  const min = mmToDisplay(1, unit);
  const show = (mm: number) => mmToDisplay(mm, unit);

  const setWidth = (v: number) => {
    const width_mm = displayToMm(v, unit);
    onUpdate(el.lockAspect ? { width_mm, height_mm: width_mm / aspect } : { width_mm });
  };
  const setHeight = (v: number) => {
    const height_mm = displayToMm(v, unit);
    onUpdate(el.lockAspect ? { height_mm, width_mm: height_mm * aspect } : { height_mm });
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Selected image <span className={dpi < LOW_DPI ? 'size-warning' : 'panel-value data'}>{dpi} dpi</span></h3>
        <div className="panel-tools">
          <button type="button" className="icon-btn" title="Bring forward" aria-label="Bring forward" onClick={() => onRestack(1)}><ArrowUp size={15} /></button>
          <button type="button" className="icon-btn" title="Send backward" aria-label="Send backward" onClick={() => onRestack(-1)}><ArrowDown size={15} /></button>
          <button type="button" className="icon-btn" title="Duplicate" aria-label="Duplicate" onClick={onDuplicate}><Copy size={15} /></button>
          <button type="button" className="icon-btn icon-btn--danger" title="Remove from page" aria-label="Remove from page" onClick={onDelete}><Trash2 size={15} /></button>
        </div>
      </div>
      <div className="field-row">
        <NumberField label={`Width (${unit})`} value={show(el.width_mm)} min={min} step={step} onChange={setWidth} />
        <NumberField label={`Height (${unit})`} value={show(el.height_mm)} min={min} step={step} onChange={setHeight} />
      </div>
      <label className="check">
        <input type="checkbox" checked={el.lockAspect} onChange={(e) => onUpdate({ lockAspect: e.target.checked })} /> Keep proportions
      </label>
      <div className="field-row">
        <NumberField label={`Left (${unit})`} value={show(el.x_mm)} step={step} onChange={(v) => onUpdate({ x_mm: displayToMm(v, unit) })} />
        <NumberField label={`Top (${unit})`} value={show(el.y_mm)} step={step} onChange={(v) => onUpdate({ y_mm: displayToMm(v, unit) })} />
        <NumberField label="Turn (°)" value={el.rotation_deg} onChange={(v) => onUpdate({ rotation_deg: v })} />
      </div>
    </section>
  );
}
