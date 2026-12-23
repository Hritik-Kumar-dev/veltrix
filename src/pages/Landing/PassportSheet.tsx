import { useState } from 'react';
import { gridFor } from '../../printStudio/layout';
import { IdPhoto } from './IdPhoto';
import { A4, SITTERS } from './scene';

const SIZES = [
  { name: 'Passport', width: 35, height: 45 },
  { name: '2 × 2 inch', width: 51, height: 51 },
  { name: 'PAN card', width: 25, height: 35 },
];
const PEOPLE = 5;
const mm = (n: number) => Number(n.toFixed(1));

/** An A4 page of ID photos to play with, laid out by the same code as Print Studio. */
export function PassportSheet() {
  const [size, setSize] = useState(SIZES[0]);
  const [perRow, setPerRow] = useState(6);
  const grid = gridFor({ width_mm: size.width, height_mm: size.height, perRow, gap: 1, border: true, copies: perRow, counts: {} }, { width_mm: A4.width, height_mm: A4.height });
  const slots = grid.slots.slice(0, PEOPLE * perRow);
  const line = slots[slots.length - 1].y + grid.height + 3;
  const choose = (next: typeof size) => {
    setSize(next);
    setPerRow(Math.floor((A4.width - 8 + 1) / (next.width + 1)));
  };
  return (
    <>
      <div>
        <h2>Passport photos, as many in a row as you like</h2>
        <p>Pick a size and how many each person needs. Fit one more in the row, and VeltriX tells you the size it prints at.</p>
        <div className="passport-controls">
          <div className="segmented" role="group" aria-label="Photo size">
            {SIZES.map((s) => <button key={s.name} type="button" aria-pressed={s === size} onClick={() => choose(s)}>{s.name}</button>)}
          </div>
          <div className="segmented" role="group" aria-label="Photos in a row">
            {[3, 4, 5, 6, 7, 8].map((n) => <button key={n} type="button" aria-pressed={n === perRow} onClick={() => setPerRow(n)}>{n}</button>)}
          </div>
          <p className="data" role="status">{perRow} in a row, {mm(grid.width)} × {mm(grid.height)} mm each</p>
        </div>
      </div>
      <svg className="passport-sheet" viewBox={`0 0 ${A4.width} ${A4.height}`} role="img" aria-label={`An A4 page with ${slots.length} photos of five people`}>
        <defs>{SITTERS.map((sitter, i) => <symbol key={i} id={`sitter-${i}`} viewBox="0 0 350 450" preserveAspectRatio="xMidYMin slice"><IdPhoto sitter={sitter} /></symbol>)}</defs>
        <rect width={A4.width} height={A4.height} fill="#fff" />
        {slots.map(({ x, y }, i) => (
          <g key={`${Math.floor(i / perRow)}-${i % perRow}`} className="passport-photo" style={{ transform: `translate(${x}px, ${y}px)` }}>
            <use href={`#sitter-${Math.floor(i / perRow)}`} width={grid.width} height={grid.height} />
          </g>
        ))}
        {A4.height - line > 40 && (
          <g className="passport-line" style={{ transform: `translateY(${line}px)` }}>
            <path d={`M0 0H${A4.width}`} />
            <text x={6} y={5}>P-015</text>
          </g>
        )}
      </svg>
    </>
  );
}
