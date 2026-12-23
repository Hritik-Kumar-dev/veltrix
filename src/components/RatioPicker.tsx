import { useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';

const PRESETS: { label: string; hint: string; ratio: number }[] = [
  { label: '35×45', hint: 'Passport and visa', ratio: 35 / 45 },
  { label: '25×35', hint: 'Stamp size', ratio: 25 / 35 },
  { label: '1:1', hint: 'Square', ratio: 1 },
  { label: '3:4', hint: 'Portrait', ratio: 3 / 4 },
  { label: '4:3', hint: 'Landscape', ratio: 4 / 3 },
  { label: '3:2', hint: 'Photo print', ratio: 3 / 2 },
];

const same = (a: number | null, b: number) => a !== null && Math.abs(a - b) < 0.001;

interface Props {
  ratio: number | null;
  onChange: (ratio: number | null) => void;
  locked: boolean;
  onLockChange: (locked: boolean) => void;
}

export function RatioPicker({ ratio, onChange, locked, onLockChange }: Props) {
  const isPreset = ratio === null || PRESETS.some((p) => same(ratio, p.ratio));
  const [custom, setCustom] = useState(!isPreset);
  const [width, setWidth] = useState(isPreset ? '' : String(Math.round(ratio * 1000)));
  const [height, setHeight] = useState(isPreset ? '' : '1000');

  const applyCustom = (w: string, h: string) => {
    setWidth(w);
    setHeight(h);
    if (Number(w) > 0 && Number(h) > 0) onChange(Number(w) / Number(h));
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Proportions</h3>
        <button
          type="button" className="chip-btn" aria-pressed={locked} onClick={() => onLockChange(!locked)}
          title={locked ? 'Every image uses this. Click to set each on its own.' : 'Use this for every image'}
        >
          {locked ? <Lock size={13} /> : <LockOpen size={13} />} {locked ? 'All images' : 'This image'}
        </button>
      </div>
      <div className="options" role="group" aria-label="Proportions">
        <button type="button" className="option" aria-pressed={!custom && ratio === null} onClick={() => { setCustom(false); onChange(null); }}>
          Any
        </button>
        {PRESETS.map((p) => (
          <button
            key={p.label} type="button" className="option" title={p.hint}
            aria-pressed={!custom && same(ratio, p.ratio)}
            onClick={() => { setCustom(false); onChange(p.ratio); }}
          >
            {p.label}
          </button>
        ))}
        <button type="button" className="option" aria-pressed={custom} onClick={() => setCustom(true)}>Custom</button>
      </div>
      {custom && (
        <div className="field-row">
          <label className="field"><span>Width</span>
            <input type="number" min={1} inputMode="decimal" value={width} onChange={(e) => applyCustom(e.target.value, height)} />
          </label>
          <label className="field"><span>Height</span>
            <input type="number" min={1} inputMode="decimal" value={height} onChange={(e) => applyCustom(width, e.target.value)} />
          </label>
        </div>
      )}
    </section>
  );
}
