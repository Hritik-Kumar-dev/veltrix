import { useState } from 'react';
import { Grid2x2Plus } from 'lucide-react';
import { NumberField } from '../components/NumberField';

const SIZES = [
  { label: '35 × 45 mm', width: 35, height: 45 },
  { label: '25 × 35 mm', width: 25, height: 35 },
  { label: '30 × 40 mm', width: 30, height: 40 },
  { label: '51 × 51 mm', width: 51, height: 51 },
];

export interface SheetRequest {
  width: number;
  height: number;
  gap: number;
  copies: number;
}

interface Props {
  /** Images the sheet is made from. */
  count: number;
  onFill: (request: SheetRequest) => void;
}

/** Lays out copies of ID photos at true size, ready to print and cut. */
export function SheetPanel({ count, onFill }: Props) {
  const [size, setSize] = useState(0);
  const [copies, setCopies] = useState(8);
  const [gap, setGap] = useState(3);
  const { width, height } = SIZES[size];

  return (
    <section className="panel">
      <div className="panel-head"><h3>Photo sheet</h3></div>
      <label className="field"><span>Photo size</span>
        <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
          {SIZES.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}
        </select>
      </label>
      <div className="field-row">
        <NumberField label="Copies of each" value={copies} min={1} whole live onChange={setCopies} />
        <NumberField label="Gap (mm)" value={gap} min={0} live onChange={setGap} />
      </div>
      <button type="button" className="btn btn--block" disabled={!count} onClick={() => onFill({ width, height, gap, copies })}>
        <Grid2x2Plus size={16} />
        <span>Fill page{count > 0 && ` from ${count} ${count === 1 ? 'photo' : 'photos'}`}</span>
      </button>
    </section>
  );
}
