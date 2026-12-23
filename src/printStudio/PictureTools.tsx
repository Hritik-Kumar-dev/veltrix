import { Eraser, Loader2, SlidersHorizontal, Undo2, WandSparkles } from 'lucide-react';
import { BACKDROPS } from '../background/backdrops';
import { hasQuality, settingsOf } from '../enhance/enhanceImage';
import { currentAsset, plainAsset } from '../types';
import type { ImageItem, Quality } from '../types';

const STEPS: { value: Quality; label: string; hint: string }[] = [
  { value: 'original', label: 'Original', hint: 'The pixels it came with' },
  { value: 'hd', label: 'HD', hint: 'Up to 1920 pixels, detail redrawn' },
  { value: 'uhd', label: 'UHD', hint: 'Up to 3840 pixels, detail redrawn. Slower.' },
];

export interface PictureActions {
  /** What is being worked on, or null. */
  working: { label: string; share: number } | null;
  onQuality: (images: ImageItem[], quality: Quality) => void;
  onAutoColor: (images: ImageItem[], on: boolean) => void;
  onAdjust: (images: ImageItem[]) => void;
  onRemoveBackground: (images: ImageItem[]) => void;
  /** A colour behind the subject, or null for none. */
  onBackdrop: (images: ImageItem[], backdrop: string | null) => void;
  onRestoreBackground: (images: ImageItem[]) => void;
  onFixEdges: (image: ImageItem) => void;
}

/** Quality, colour and background of the chosen pictures. */
export function PictureTools({ images, actions }: { images: ImageItem[]; actions: PictureActions }) {
  const { working } = actions;
  const busy = working !== null;
  const [first] = images;
  const single = images.length === 1;
  const chosen = new Set(images.map((image) => settingsOf(image).quality));
  const auto = images.every((image) => settingsOf(image).auto);
  const cut = images.every((image) => image.cutout);
  const backdrops = new Set(images.map((image) => image.cutout?.backdrop));
  const now = currentAsset(first);
  const enough = single && settingsOf(first).quality === 'original' && (hasQuality(first, 'uhd') ? 'UHD' : hasQuality(first, 'hd') ? 'HD' : null);

  return (
    <div className="picture-tools">
      <div className="tool-head">
        <span>Quality</span>
        {working ? <span className="data tool-busy" role="status"><Loader2 size={13} className="spin" /> {working.label} {Math.round(working.share * 100)}%</span>
          : single && <span className="data">{now.width} × {now.height} px{enough && `, ${enough}`}</span>}
      </div>
      <div className="segmented" role="group" aria-label="Quality">
        {STEPS.map((s) => (
          <button
            key={s.value} type="button" title={s.hint} aria-pressed={chosen.size === 1 && chosen.has(s.value)}
            disabled={busy || (single && s.value !== 'original' && plainAsset(first) === now && hasQuality(first, s.value))} onClick={() => actions.onQuality(images, s.value)}
          >{s.label}</button>
        ))}
      </div>
      <div className="field-row">
        <button type="button" className="btn btn--grow" aria-pressed={auto} disabled={busy} onClick={() => actions.onAutoColor(images, !auto)}><WandSparkles size={15} /> Auto colour</button>
        <button type="button" className="btn btn--grow" disabled={busy} onClick={() => actions.onAdjust(images)}><SlidersHorizontal size={15} /> Adjust</button>
      </div>
      {cut ? (
        <div className="tool-backdrop">
          <div className="swatches" role="group" aria-label="Background">
            {BACKDROPS.map(({ label, value }) => (
              <button
                key={label} type="button" className="swatch" title={value ? `${label} background` : 'No background'} aria-label={value ? `${label} background` : 'No background'}
                aria-pressed={backdrops.size === 1 && backdrops.has(value)} data-clear={value === null || undefined} style={{ background: value ?? undefined }}
                disabled={busy} onClick={() => actions.onBackdrop(images, value)}
              />
            ))}
          </div>
          <div className="field-row">
            {single && <button type="button" className="chip-btn" disabled={busy} title="Erase or bring back parts with a brush" onClick={() => actions.onFixEdges(first)}><Eraser size={13} /> Fix edges</button>}
            <button type="button" className="chip-btn" disabled={busy} onClick={() => actions.onRestoreBackground(images)}><Undo2 size={13} /> Background back</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn--block" disabled={busy} onClick={() => actions.onRemoveBackground(images)}><Eraser size={15} /> Remove background</button>
      )}
    </div>
  );
}
