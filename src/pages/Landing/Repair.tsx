import { useState } from 'react';
import { BACKDROPS } from '../../background/backdrops';
import { Compare } from './Compare';

/** Background removal and HD, on pictures that went through VeltriX itself. */
export function Repair() {
  const [backdrop, setBackdrop] = useState<string | null>('#a9d3f2');
  return (
    <div className="repair-pair">
      <div>
        <h3>Take the background away</h3>
        <p>Down to single hairs. Leave it clear for a cut-out, or put a plain colour behind.</p>
        <Compare
          label="Show the photo with or without its background"
          before={<img src="/landing/dog.webp" width={1100} height={1132} loading="lazy" draggable={false} alt="A brown dog with windblown ears in front of a blurred meadow" />}
          after={<img src="/landing/dog-cut.webp" width={1100} height={1132} loading="lazy" draggable={false} alt="The same dog, cut out" data-clear={backdrop === null || undefined} style={{ backgroundColor: backdrop ?? undefined }} />}
        >
          <div className="compare-swatches" role="group" aria-label="Background">
            {BACKDROPS.map(({ label, value }) => (
              <button
                key={label} type="button" title={label} aria-label={label} aria-pressed={backdrop === value} data-clear={value === null || undefined}
                style={{ backgroundColor: value ?? undefined }} onClick={() => setBackdrop(value)}
              />
            ))}
          </div>
        </Compare>
      </div>
      <div>
        <h3>Print small pictures sharp</h3>
        <p>HD and UHD redraw what a tiny, blocky picture has lost.</p>
        <Compare
          label="Show the picture before or after HD" start={56}
          before={<img className="compare-small" src="/landing/tiger-small.jpg" width={150} height={150} loading="lazy" draggable={false} alt="A blocky 150 pixel picture of a cartoon tiger" />}
          after={<img src="/landing/tiger-hd.webp" width={600} height={600} loading="lazy" draggable={false} alt="The same tiger with clean edges" />}
        />
      </div>
    </div>
  );
}
