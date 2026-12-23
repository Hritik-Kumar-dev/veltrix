import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { SHEETS } from './toppers';
import type { Sheet } from './toppers';

/** Cake toppers on a sheet of paper, in rows or as Print Studio really packed them. */
function Paper({ sheet, packed, kind }: { sheet: Sheet; packed: boolean; kind: string }) {
  const line = packed ? sheet.packed : sheet.rows;
  return (
    <div className="paper-sheet" data-kind={kind} aria-hidden="true" style={{ '--w': sheet.width, '--h': sheet.height, '--line': line } as CSSProperties}>
      <div className="paper-area">
        {sheet.items.map(({ name, w, h, rows, fit, cut }, i) => {
          const [x, y, turn] = packed ? fit : [...rows, 0];
          return (
            <div key={name} className="topper" style={{ '--tw': w, '--th': h, '--x': x, '--y': y, '--turn': `${turn}deg`, '--late': `${i * 22}ms` } as CSSProperties}>
              <img src={`/landing/toppers/${name}.webp`} alt="" loading="lazy" draggable={false} />
              <svg viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`}><path d={cut} /></svg>
            </div>
          );
        })}
        <div className="paper-saved" data-shown={packed || undefined} style={{ '--from': sheet.packed, '--to': sheet.rows } as CSSProperties}>
          <span><b className="data">{sheet.rows - sheet.packed} mm</b> of paper saved</span>
        </div>
        <div className="paper-line"><span className="data">P-014</span></div>
      </div>
    </div>
  );
}

export function PackedPaper() {
  const ref = useRef<HTMLDivElement>(null);
  const [packed, setPacked] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  // Packs itself once, when most of the paper is in view.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout>;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      timer = setTimeout(() => setPacked(true), 700);
    }, { threshold: 0.45 });
    observer.observe(el);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, []);
  const { wide, tall } = SHEETS;
  const used = (key: 'rows' | 'packed') => <><span className="only-wide data">{wide[key]} mm</span><span className="only-tall data">{tall[key]} mm</span></>;
  return (
    <section className="paper" id="print">
      <div className="paper-head">
        <div>
          <h2>The same pictures on less paper</h2>
          <p>VeltriX turns every picture and fits it by its real outline. Nothing overlaps, and the ones you choose get a line to cut along.</p>
        </div>
        <div className="paper-choice" role="group" aria-label="Placed">
          <button type="button" aria-pressed={!packed} onClick={() => setPacked(false)}>In rows {used('rows')}</button>
          <button type="button" aria-pressed={packed} onClick={() => setPacked(true)}>Packed {used('packed')}</button>
        </div>
      </div>
      <div ref={ref}>
        <Paper sheet={wide} packed={packed} kind="wide" />
        <Paper sheet={tall} packed={packed} kind="tall" />
      </div>
      <p className="paper-rest">Cut along the dots and keep the rest. It has a number, and VeltriX offers it as paper for the next job.</p>
    </section>
  );
}
