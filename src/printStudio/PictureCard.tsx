import { useEffect, useRef } from 'react';
import { ArrowDown, ArrowUp, Copy, Link2, Link2Off, RotateCw, Trash2, X } from 'lucide-react';
import { NumberField } from '../components/NumberField';
import type { ImageItem } from '../types';
import { CutOutlineField } from './CutOutlineField';
import { LOW_DPI } from './layout';
import { PictureTools } from './PictureTools';
import type { PictureActions } from './PictureTools';
import type { DisplayUnit, PrintElement } from './types';
import { displayToMm, mmToDisplay } from './units';

interface Props {
  element: PrintElement;
  image: ImageItem;
  unit: DisplayUnit;
  /** Pixels per inch at this size. */
  dpi: number;
  actions: PictureActions;
  onChange: (patch: Partial<Omit<PrintElement, 'id'>>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onRestack: (direction: 1 | -1) => void;
  onClose: () => void;
}

const GAP = 14;
const EDGE = 8;

/** Everything about the picture chosen on the page, right next to it. */
export function PictureCard({ element: el, image, unit, dpi, actions, onChange, onDelete, onDuplicate, onRestack, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const aspect = el.width_mm / el.height_mm;
  const step = unit === 'mm' ? 1 : 0.1;
  const show = (mm: number) => mmToDisplay(mm, unit);

  // Beside the picture: right, else left, else wherever there is most room. Follows scrolling and zooming.
  useEffect(() => {
    const card = ref.current!;
    const work = card.parentElement!;
    const put = () => {
      const target = work.querySelector('[data-selected]');
      if (!target) return;
      const box = target.getBoundingClientRect();
      const area = work.getBoundingClientRect();
      const view = work.querySelector('.print-area')!.getBoundingClientRect();
      card.toggleAttribute('data-away', box.bottom < view.top || box.top > view.bottom);
      const [w, h] = [card.offsetWidth, card.offsetHeight];
      const right = area.right - box.right;
      const left = box.left - area.left;
      let x = box.right + GAP;
      if (right < w + GAP + EDGE) x = left >= w + GAP + EDGE ? box.left - GAP - w : right >= left ? area.right - w - EDGE : area.left + EDGE;
      const y = Math.min(area.bottom - h - EDGE, Math.max(area.top + 52, box.top));
      card.style.left = `${x - area.left}px`;
      card.style.top = `${Math.max(EDGE, y - area.top)}px`;
    };
    put();
    const observer = new ResizeObserver(put);
    observer.observe(card);
    observer.observe(work);
    work.addEventListener('scroll', put, true);
    return () => { observer.disconnect(); work.removeEventListener('scroll', put, true); };
  });

  return (
    <div ref={ref} className="picture-card" role="group" aria-label={`Settings of ${image.name}`} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="card-head">
        <span className="card-name" title={image.name}>{image.name}</span>
        <button type="button" className="icon-btn" title="Turn by 90°" aria-label="Turn by 90°" onClick={() => onChange({ rotation_deg: el.rotation_deg >= 90 ? el.rotation_deg - 270 : el.rotation_deg + 90 })}><RotateCw size={15} /></button>
        <button type="button" className="icon-btn" title="Duplicate" aria-label="Duplicate" onClick={onDuplicate}><Copy size={15} /></button>
        <button type="button" className="icon-btn icon-btn--danger" title="Remove from page" aria-label="Remove from page" onClick={onDelete}><Trash2 size={15} /></button>
        <button type="button" className="icon-btn" title="Close" aria-label="Close" onClick={onClose}><X size={15} /></button>
      </div>
      <div className="size-pair">
        <NumberField
          label={`Width (${unit})`} value={show(el.width_mm)} min={show(5)} step={step}
          onChange={(v) => { const width_mm = displayToMm(v, unit); onChange(el.lockAspect ? { width_mm, height_mm: width_mm / aspect } : { width_mm }); }}
        />
        <button
          type="button" className="icon-btn" aria-pressed={el.lockAspect} aria-label="Keep proportions"
          title={el.lockAspect ? 'Keeps the proportions. Click to set both sides freely.' : 'Stretched to exactly this size. Click to keep the proportions.'}
          onClick={() => onChange({ lockAspect: !el.lockAspect })}
        >{el.lockAspect ? <Link2 size={15} /> : <Link2Off size={15} />}</button>
        <NumberField
          label={`Height (${unit})`} value={show(el.height_mm)} min={show(5)} step={step}
          onChange={(v) => { const height_mm = displayToMm(v, unit); onChange(el.lockAspect ? { height_mm, width_mm: height_mm * aspect } : { height_mm }); }}
        />
      </div>
      {dpi < LOW_DPI && <p className="size-warning">Only {dpi} dpi, prints soft. Try HD or UHD.</p>}
      <PictureTools images={[image]} actions={actions} />
      {!el.cover && <CutOutlineField value={el.cutAround} onChange={(cutAround) => onChange({ cutAround })} />}
      <details className="card-more">
        <summary>Position</summary>
        <div className="field-row">
          <NumberField label={`Left (${unit})`} value={show(el.x_mm)} step={step} onChange={(v) => onChange({ x_mm: displayToMm(v, unit) })} />
          <NumberField label={`Top (${unit})`} value={show(el.y_mm)} step={step} onChange={(v) => onChange({ y_mm: displayToMm(v, unit) })} />
          <NumberField label="Turn (°)" value={el.rotation_deg} onChange={(v) => onChange({ rotation_deg: v })} />
        </div>
        <div className="field-row">
          <button type="button" className="chip-btn" onClick={() => onRestack(1)}><ArrowUp size={13} /> Forward</button>
          <button type="button" className="chip-btn" onClick={() => onRestack(-1)}><ArrowDown size={13} /> Backward</button>
        </div>
      </details>
    </div>
  );
}
