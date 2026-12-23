import { useState } from 'react';
import { LayoutGrid, Loader2, Shrink } from 'lucide-react';
import { NumberField } from '../components/NumberField';

export interface PackChoice {
  gap: number;
  turn: boolean;
  usePieces: boolean;
}

interface Props {
  pictures: number;
  pages: number;
  /** Saved pieces of paper that could be filled. */
  pieces: number;
  busy: 'pack' | 'shrink' | null;
  onPack: (choice: PackChoice) => void;
  onShrink: (choice: PackChoice) => void;
}

/** Packs what is on the pages, only when asked to. */
export function SavePaperPanel({ pictures, pages, pieces, busy, onPack, onShrink }: Props) {
  const [choice, setChoice] = useState<PackChoice>({ gap: 2, turn: true, usePieces: false });
  const set = (patch: Partial<PackChoice>) => setChoice((now) => ({ ...now, ...patch }));
  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Save paper</h3>
        <span className="data panel-value">{pictures} on {pages} {pages === 1 ? 'page' : 'pages'}</span>
      </div>
      <NumberField label="Gap for cutting (mm)" value={choice.gap} min={0} max={50} step={0.5} live onChange={(gap) => set({ gap })} />
      <label className="check"><input type="checkbox" checked={choice.turn} onChange={(e) => set({ turn: e.target.checked })} /> Turn pictures to fit more</label>
      {pieces > 0 && (
        <label className="check"><input type="checkbox" checked={choice.usePieces} onChange={(e) => set({ usePieces: e.target.checked })} /> Fill saved paper first ({pieces})</label>
      )}
      <button type="button" className="btn btn--block" disabled={busy !== null} onClick={() => onPack(choice)}>
        {busy === 'pack' ? <Loader2 size={16} className="spin" /> : <LayoutGrid size={16} />} Pack tightly
      </button>
      {pages > 1 && (
        <button type="button" className="btn btn--block" disabled={busy !== null} title="Makes all pictures smaller by the same amount" onClick={() => onShrink(choice)}>
          {busy === 'shrink' ? <Loader2 size={16} className="spin" /> : <Shrink size={16} />} Shrink all to fit one page
        </button>
      )}
    </section>
  );
}
