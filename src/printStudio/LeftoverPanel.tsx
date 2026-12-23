import { useMemo } from 'react';
import { PackageOpen } from 'lucide-react';
import { freeShare } from './bitGrid';
import type { PrintDocument } from './types';

interface Props {
  doc: PrintDocument;
  onPrinted: () => void;
  onFresh: () => void;
}

/** Keeps a part-printed sheet for later, so that its blank part gets used. */
export function LeftoverPanel({ doc, onPrinted, onFresh }: Props) {
  const free = useMemo(() => (doc.used ? Math.round(freeShare(doc.used) * 100) : 100), [doc.used]);
  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Leftover paper</h3>
        {doc.used && <span className="data panel-value">{free}% free</span>}
      </div>
      <p className="hint">
        {doc.used
          ? 'The striped part is printed already and stays out of the next file. Put the same sheet back in the printer, the same way round.'
          : 'Printed this page? Mark it, keep the sheet, and later pictures will fill its blank part.'}
      </p>
      <div className="field-row">
        <button type="button" className="btn btn--grow" disabled={!doc.elements.length} onClick={onPrinted}><PackageOpen size={16} /> Mark as printed</button>
        {doc.used && <button type="button" className="btn" onClick={onFresh}>New sheet</button>}
      </div>
    </section>
  );
}
