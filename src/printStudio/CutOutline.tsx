import { useEffect, useState } from 'react';
import type { ImageAsset } from '../core/assets';
import { CUT_AROUND, cutLinesOf, svgPath } from './cutLines';
import type { PrintElement } from './types';

/** The line to cut along, drawn over a picture on the screen. */
export function CutOutline({ el, asset, pxPerMm }: { el: PrintElement; asset: ImageAsset; pxPerMm: number }) {
  const [path, setPath] = useState('');
  const { width_mm, height_mm, cutAround, cover } = el;
  useEffect(() => {
    let current = true;
    cutLinesOf(asset, { width_mm, height_mm, cutAround, cover }).then(
      (lines) => { if (current) setPath(svgPath(lines)); },
      (err) => console.error('No cutting outline', err),
    );
    return () => { current = false; };
  }, [asset, width_mm, height_mm, cutAround, cover]);
  return (
    <svg className="cut-outline" aria-hidden="true">
      <path
        d={path} transform={`scale(${pxPerMm})`} fill="none" vectorEffect="non-scaling-stroke"
        stroke={`rgb(${Array(3).fill(CUT_AROUND.grey * 255).join(' ')})`} strokeWidth={Math.max(1, CUT_AROUND.width * pxPerMm)}
      />
    </svg>
  );
}
