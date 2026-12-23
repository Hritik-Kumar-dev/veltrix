import { useEffect, useRef, useState } from 'react';
import { Eye, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { Dialog } from '../components/Dialog';
import { NumberInput } from '../components/NumberField';
import { pixelsToCanvas, readPixels, sizeWithin } from '../imaging/pixels';
import { plainAsset } from '../types';
import type { EnhanceSettings, ImageItem } from '../types';
import { NO_COLOR, correct, isNeutral, measureLevels } from './color';
import type { ColorSettings, Levels, Pixels } from './color';
import { AUTO_ENHANCE } from './enhanceImage';

const SLIDERS: { key: Exclude<keyof ColorSettings, 'auto'>; label: string; min: number }[] = [
  { key: 'brightness', label: 'Brightness', min: -100 },
  { key: 'contrast', label: 'Contrast', min: -100 },
  { key: 'color', label: 'Colour', min: -100 },
  { key: 'warmth', label: 'Warmth', min: -100 },
  { key: 'sharpen', label: 'Sharpness', min: 0 },
];
const PREVIEW_SIDE = 760;

interface Props {
  image: ImageItem;
  /** Share done while saving, or null. */
  progress: number | null;
  /** How many other pictures the same settings can go to. */
  others: number;
  onApply: (settings: EnhanceSettings, toAll: boolean) => void;
  onRemove: () => void;
  onClose: () => void;
}

export function EnhanceDialog({ image, progress, others, onApply, onRemove, onClose }: Props) {
  const asset = plainAsset(image);
  const [settings, setSettings] = useState<EnhanceSettings>(
    image.enhanced?.settings ?? { ...AUTO_ENHANCE, enlarge: Math.max(asset.width, asset.height) < 1000 },
  );
  const [toAll, setToAll] = useState(false);
  const [original, setOriginal] = useState(false);
  const [source, setSource] = useState<{ pixels: Pixels; levels: Levels } | null>(null);
  const view = useRef<HTMLCanvasElement>(null);
  const busy = progress !== null;

  useEffect(() => {
    let current = true;
    const { width, height } = sizeWithin(asset, PREVIEW_SIDE);
    void readPixels(asset, width, height).then((pixels) => {
      if (current) setSource({ pixels, levels: measureLevels(pixels) });
    });
    return () => { current = false; };
  }, [asset]);

  useEffect(() => {
    if (!source || !view.current) return;
    const { width, height, data } = source.pixels;
    const shown = { width, height, data: data.slice() };
    if (!original) correct(shown, settings, source.levels, Math.max(1, Math.max(width, height) / 1200));
    view.current.width = width;
    view.current.height = height;
    view.current.getContext('2d')!.drawImage(pixelsToCanvas(shown), 0, 0);
  }, [source, settings, original]);

  const set = (patch: Partial<EnhanceSettings>) => setSettings((now) => ({ ...now, ...patch }));
  const nothing = isNeutral(settings) && !settings.enlarge;

  return (
    <Dialog
      title="Improve the picture" wide onClose={() => { if (!busy) onClose(); }}
      footer={(
        <>
          {others > 0 && (
            <label className="check dialog-note"><input type="checkbox" checked={toAll} disabled={busy} onChange={(e) => setToAll(e.target.checked)} /> Same for all {others + 1} pictures</label>
          )}
          {image.enhanced && <button type="button" className="btn" disabled={busy} onClick={onRemove}>Back to the original</button>}
          <button type="button" className="btn btn--primary" disabled={busy || nothing} onClick={() => onApply(settings, toAll)}>
            {busy ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />} {busy ? `Working ${Math.round(progress * 100)}%` : 'Apply'}
          </button>
        </>
      )}
    >
      <div className="enhance">
        <div className="enhance-view">
          <canvas ref={view} role="img" aria-label={original ? 'Before' : 'After'} />
          <button
            type="button" className="chip-btn" aria-pressed={original}
            onPointerDown={() => setOriginal(true)} onPointerUp={() => setOriginal(false)} onPointerLeave={() => setOriginal(false)}
            onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') setOriginal(true); }} onKeyUp={() => setOriginal(false)}
          ><Eye size={15} /> Hold for original</button>
        </div>
        <fieldset className="enhance-controls" disabled={busy}>
          <label className="check"><input type="checkbox" checked={settings.auto} onChange={(e) => set({ auto: e.target.checked })} /> Correct light and colour</label>
          <label className="check"><input type="checkbox" checked={settings.enlarge} onChange={(e) => set({ enlarge: e.target.checked })} /> Redraw fine detail</label>
          <p className="hint">Redrawing gives small or blurry pictures four times the pixels. It shows after you apply it.</p>
          {SLIDERS.map(({ key, label, min }) => (
            <div key={key} className="slider">
              <span>{label}</span>
              <NumberInput aria-label={`${label}, exact`} value={settings[key]} min={min} max={100} whole live onChange={(v) => set({ [key]: v })} />
              <input type="range" aria-label={label} min={min} max={100} value={settings[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} />
            </div>
          ))}
          <button type="button" className="chip-btn" onClick={() => setSettings((now) => ({ ...NO_COLOR, enlarge: now.enlarge }))}><RotateCcw size={13} /> Reset sliders</button>
        </fieldset>
      </div>
    </Dialog>
  );
}
