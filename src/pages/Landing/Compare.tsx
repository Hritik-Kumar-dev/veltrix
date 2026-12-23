import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ChevronsLeftRight } from 'lucide-react';

interface Props {
  /** What the slider reveals, for screen readers. */
  label: string;
  before: ReactNode;
  after: ReactNode;
  start?: number;
  children?: ReactNode;
}

/** Two versions of a picture on top of each other, with a line between them to drag. */
export function Compare({ label, before, after, start = 50, children }: Props) {
  const [at, setAt] = useState(start);
  const follow = (e: React.PointerEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    setAt(Math.min(100, Math.max(0, ((e.clientX - left) / width) * 100)));
  };
  return (
    <div className="compare" style={{ '--at': `${at}%` } as CSSProperties}>
      <div
        className="compare-view"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); follow(e); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) follow(e); }}
      >
        <div className="compare-after">{after}</div>
        <div className="compare-before">{before}</div>
        <input type="range" className="sr-only" min={0} max={100} value={Math.round(at)} aria-label={label} onChange={(e) => setAt(Number(e.target.value))} />
        <span className="compare-line" aria-hidden="true"><i><ChevronsLeftRight size={18} /></i></span>
      </div>
      {children}
    </div>
  );
}
