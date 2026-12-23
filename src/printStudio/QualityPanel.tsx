import { Loader2, SlidersHorizontal, WandSparkles } from 'lucide-react';
import { hasQuality, settingsOf } from '../enhance/enhanceImage';
import { currentAsset, plainAsset } from '../types';
import type { ImageItem, Quality } from '../types';

const STEPS: { value: Quality; label: string; hint: string }[] = [
  { value: 'original', label: 'Original', hint: 'The pixels it came with' },
  { value: 'hd', label: 'HD', hint: 'Up to 1920 pixels, detail redrawn' },
  { value: 'uhd', label: 'UHD', hint: 'Up to 3840 pixels, detail redrawn. Slower.' },
];

interface Props {
  images: ImageItem[];
  /** Share done, or null when nothing is running. */
  progress: { done: number; total: number } | null;
  onQuality: (quality: Quality) => void;
  onAutoColor: (on: boolean) => void;
  onAdjust: () => void;
}

export function QualityPanel({ images, progress, onQuality, onAutoColor, onAdjust }: Props) {
  const [first] = images;
  const chosen = new Set(images.map((image) => settingsOf(image).quality));
  const auto = images.every((image) => settingsOf(image).auto);
  const before = plainAsset(first);
  const now = currentAsset(first);
  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Quality and colour</h3>
        {progress ? <span className="data panel-value"><Loader2 size={13} className="spin" /> {Math.round((progress.done / progress.total) * 100)}%</span>
          : images.length === 1 && <span className="data panel-value">{now.width} × {now.height} px</span>}
      </div>
      <div className="segmented" role="group" aria-label="Quality">
        {STEPS.map((s) => (
          <button key={s.value} type="button" title={s.hint} disabled={progress !== null} aria-pressed={chosen.size === 1 && chosen.has(s.value)} onClick={() => onQuality(s.value)}>{s.label}</button>
        ))}
      </div>
      {images.length === 1 && hasQuality(first, 'hd') && <p className="hint">Already {before.width} × {before.height} px{hasQuality(first, 'uhd') ? ', as sharp as UHD.' : ', as sharp as HD.'}</p>}
      <div className="field-row">
        <button type="button" className="btn btn--grow" aria-pressed={auto} disabled={progress !== null} onClick={() => onAutoColor(!auto)}><WandSparkles size={16} /> Auto colour</button>
        <button type="button" className="btn btn--grow" disabled={progress !== null} onClick={onAdjust}><SlidersHorizontal size={16} /> Adjust</button>
      </div>
    </section>
  );
}
