import { Scissors, Trash2 } from 'lucide-react';
import { blankStrip, pieceName } from './layout';
import type { PaperPiece, PrintDocument } from './types';
import { effectivePageSize } from './units';

interface Props {
  doc: PrintDocument;
  pieces: PaperPiece[];
  onMark: (on: boolean) => void;
  onPrinted: () => void;
  onUse: (piece: PaperPiece) => void;
  onThrowAway: (piece: PaperPiece) => void;
}

/** The cutting line of this page, and the numbered paper kept from earlier ones. */
export function PiecesPanel({ doc, pieces, onMark, onPrinted, onUse, onThrowAway }: Props) {
  const { width_mm, height_mm } = effectivePageSize(doc);
  const strip = blankStrip(height_mm, doc.elements);
  const name = doc.cut && pieceName(doc.cut.piece);
  const usesUp = doc.piece !== undefined && pieces.some((piece) => piece.number === doc.piece);
  return (
    <section className="panel">
      <div className="panel-head"><h3>Leftover paper</h3></div>
      {strip ? (
        <>
          <label className="check"><input type="checkbox" checked={!!doc.cut} onChange={(e) => onMark(e.target.checked)} /> Print a dotted cutting line</label>
          {doc.cut && (
            <p className="hint">
              {doc.cut.saved ? `${name} is saved below.` : `Cut there after printing. The rest, ${Math.round(width_mm)} × ${Math.floor(strip.height)} mm, carries the number ${name}.`}
            </p>
          )}
        </>
      ) : <p className="hint">{doc.elements.length ? 'This page is full. Nothing worth keeping is left.' : 'The blank rest of a page can be cut off, numbered and used later.'}</p>}
      {((strip && doc.cut && !doc.cut.saved) || (usesUp && doc.elements.length > 0)) && (
        <button type="button" className="btn btn--block" onClick={onPrinted}>
          <Scissors size={16} /> {strip && doc.cut ? `Printed. Save ${name}` : `Printed. ${pieceName(doc.piece!)} is used up`}
        </button>
      )}
      {pieces.length > 0 && (
        <ul className="pieces" aria-label="Saved paper">
          {pieces.map((piece) => (
            <li key={piece.number}>
              <strong className="data">{pieceName(piece.number)}</strong>
              <span className="data">{Math.round(piece.width_mm)} × {Math.floor(piece.height_mm)} mm</span>
              <button type="button" className="chip-btn" disabled={doc.piece === piece.number} onClick={() => onUse(piece)}>{doc.piece === piece.number ? 'In use' : 'Use'}</button>
              <button type="button" className="icon-btn icon-btn--danger" title="Remove from the list" aria-label={`Remove ${pieceName(piece.number)} from the list`} onClick={() => onThrowAway(piece)}><Trash2 size={14} /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
