import { sheetSlots } from '../../printStudio/layout';
import { IdPhoto } from './IdPhoto';
import { SITTERS } from './scene';

const slots = sheetSlots({ pageWidth: 210, pageHeight: 297, width: 35, height: 45, gap: 3, margin: 8 });

/** An A4 page of 35 × 45 mm photos, laid out by the same code as Print Studio. */
export function PhotoSheet() {
  return (
    <svg className="sheet" viewBox="0 0 210 297" role="img" aria-label="An A4 page filled with 25 passport photos">
      <defs>{SITTERS.map((sitter, i) => <symbol key={i} id={`sitter-${i}`} viewBox="0 0 350 450"><IdPhoto sitter={sitter} /></symbol>)}</defs>
      <rect width={210} height={297} fill="#fff" />
      {slots.map(({ x, y }, i) => <use key={i} href={`#sitter-${Math.floor(i / 5) % SITTERS.length}`} x={x} y={y} width={35} height={45} />)}
    </svg>
  );
}
