import { useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import type { ResizeCompressConfig } from '../types';

const KB = 1024;
const FILE_LIMITS: { label: string; bytes: number | null }[] = [
  { label: 'Any', bytes: null },
  { label: '20 KB', bytes: 20 * KB },
  { label: '50 KB', bytes: 50 * KB },
  { label: '100 KB', bytes: 100 * KB },
  { label: '200 KB', bytes: 200 * KB },
  { label: '500 KB', bytes: 500 * KB },
  { label: '1 MB', bytes: KB * KB },
];

interface Props {
  config: ResizeCompressConfig;
  onChange: (config: ResizeCompressConfig) => void;
  locked: boolean;
  onLockChange: (locked: boolean) => void;
}

/** A positive whole number, or null for anything else. */
const parse = (raw: string): number | null => {
  const n = Math.round(Number(raw));
  return n > 0 ? n : null;
};

export function OutputPanel({ config, onChange, locked, onLockChange }: Props) {
  const { maxWidth, maxHeight, maxSizeBytes, maintainAspectRatio } = config;
  const isPreset = FILE_LIMITS.some((l) => l.bytes === maxSizeBytes);
  const [custom, setCustom] = useState(!isPreset);
  const [kb, setKb] = useState(isPreset || !maxSizeBytes ? '' : String(Math.round(maxSizeBytes / KB)));
  const set = (patch: Partial<ResizeCompressConfig>) => onChange({ ...config, ...patch });

  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Output limits</h3>
        <button
          type="button" className="chip-btn" aria-pressed={locked} onClick={() => onLockChange(!locked)}
          title={locked ? 'Every image uses these. Click to set each on its own.' : 'Use these for every image'}
        >
          {locked ? <Lock size={13} /> : <LockOpen size={13} />} {locked ? 'All images' : 'This image'}
        </button>
      </div>

      <p className="panel-label" id="file-limit">File size, at most</p>
      <div className="options" role="group" aria-labelledby="file-limit">
        {FILE_LIMITS.map((l) => (
          <button
            key={l.label} type="button" className="option" aria-pressed={!custom && maxSizeBytes === l.bytes}
            onClick={() => { setCustom(false); set({ maxSizeBytes: l.bytes }); }}
          >
            {l.label}
          </button>
        ))}
        <button type="button" className="option" aria-pressed={custom} onClick={() => setCustom(true)}>Custom</button>
      </div>
      {custom && (
        <label className="field"><span>Kilobytes</span>
          <input
            type="number" min={5} inputMode="numeric" placeholder="e.g. 300" value={kb}
            onChange={(e) => {
              setKb(e.target.value);
              const n = parse(e.target.value);
              set({ maxSizeBytes: n && n * KB });
            }}
          />
        </label>
      )}

      <p className="panel-label">Dimensions, at most (px)</p>
      <div className="field-row">
        <label className="field"><span>Width</span>
          <input type="number" min={1} inputMode="numeric" placeholder="Any" value={maxWidth ?? ''} onChange={(e) => set({ maxWidth: parse(e.target.value) })} />
        </label>
        <label className="field"><span>Height</span>
          <input type="number" min={1} inputMode="numeric" placeholder="Any" value={maxHeight ?? ''} onChange={(e) => set({ maxHeight: parse(e.target.value) })} />
        </label>
      </div>
      {maxWidth !== null && maxHeight !== null && (
        <label className="check">
          <input type="checkbox" checked={maintainAspectRatio} onChange={(e) => set({ maintainAspectRatio: e.target.checked })} />
          Keep proportions
        </label>
      )}
    </section>
  );
}
