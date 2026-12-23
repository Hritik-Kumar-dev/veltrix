import { LayoutGrid, Loader2, Shrink } from 'lucide-react';
import { NumberField } from '../components/NumberField';
import type { PackSettings } from './types';

interface Props {
  pictures: number;
  pages: number;
  /** Saved pieces of paper that could be filled. */
  pieces: number;
  settings: PackSettings;
  /** Pictures were placed by hand and stay where they are. */
  manual: boolean;
  busy: 'place' | 'pack' | 'shrink' | null;
  onChange: (patch: Partial<PackSettings>) => void;
  onPack: () => void;
  onShrink: () => void;
}

export function SavePaperPanel({ pictures, pages, pieces, settings, manual, busy, onChange, onPack, onShrink }: Props) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Save paper</h3>
        <span className="data panel-value">{pictures} on {pages} {pages === 1 ? 'page' : 'pages'}</span>
      </div>
      <p className="hint">{manual ? 'You moved pictures by hand, so they stay put. Packing arranges all of them again.' : 'New pictures are packed in as tightly as possible. Drag one and it stays where you put it.'}</p>
      <div className="field-row">
        <NumberField label="Gap (mm)" value={settings.gap} min={0} max={50} step={0.5} onChange={(gap) => onChange({ gap })} />
        <NumberField label="Page edge (mm)" value={settings.margin} min={0} max={50} step={0.5} onChange={(margin) => onChange({ margin })} />
      </div>
      <label className="check"><input type="checkbox" checked={settings.turn} onChange={(e) => onChange({ turn: e.target.checked })} /> Turn pictures any way to fit more</label>
      {pieces > 0 && (
        <label className="check"><input type="checkbox" checked={settings.usePieces} onChange={(e) => onChange({ usePieces: e.target.checked })} /> Fill saved paper first ({pieces})</label>
      )}
      <button type="button" className="btn btn--block" disabled={busy !== null} onClick={onPack}>
        {busy === 'pack' ? <Loader2 size={16} className="spin" /> : <LayoutGrid size={16} />} Pack tightly
      </button>
      {pages > 1 && (
        <button type="button" className="btn btn--block" disabled={busy !== null} title="Makes all pictures smaller by the same amount" onClick={onShrink}>
          {busy === 'shrink' ? <Loader2 size={16} className="spin" /> : <Shrink size={16} />} Shrink all to fit one page
        </button>
      )}
    </section>
  );
}
