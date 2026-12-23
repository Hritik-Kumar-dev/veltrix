import { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, Loader2, ScanFace, Square, TriangleAlert, X } from 'lucide-react';
import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import type { BatchProgress } from '../hooks/useBatchAutoCrop';
import { useReorder } from '../hooks/useReorder';

type Filter = 'all' | 'todo' | 'review';

interface Props {
  images: ImageItem[];
  names: Map<string, string>;
  activeId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onMove: (id: string, to: number) => void;
  onImport: () => void;
  importing: BatchProgress | null;
  batch: { progress: BatchProgress | null; run: () => void; stop: () => void };
}

export function ImageQueue({ images, names, activeId, onSelect, onRemove, onMove, onImport, importing, batch }: Props) {
  const [chosen, setFilter] = useState<Filter>('all');
  const { itemProps } = useReorder(onMove);
  const listRef = useRef<HTMLUListElement>(null);

  const done = images.filter((image) => image.status === 'done').length;
  const review = images.filter((image) => image.needsReview).length;
  const todo = images.length - done;
  const filter = chosen === 'review' && !review ? 'all' : chosen;
  const shown = images
    .map((image, index) => ({ image, index }))
    .filter(({ image }) =>
      filter === 'all' || image.id === activeId || (filter === 'todo' ? image.status !== 'done' : image.needsReview));

  useEffect(() => {
    listRef.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  /** Arrow keys walk the list; with Alt they move the image itself. */
  const onKeyDown = (e: React.KeyboardEvent, at: number) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    const target = step && shown[at + step];
    if (!step || !target) return;
    e.preventDefault();
    if (e.altKey) {
      onMove(shown[at].image.id, target.index);
      return;
    }
    onSelect(target.image.id);
    listRef.current?.querySelectorAll<HTMLElement>('.queue-main')[at + step]?.focus();
  };

  const running = batch.progress;

  return (
    <aside className="queue" aria-label="Images">
      <header className="queue-head">
        <div className="queue-count">
          <p><strong className="data">{done}</strong> of <strong className="data">{images.length}</strong> done</p>
          <button type="button" className="icon-btn" title="Add images or PDFs" aria-label="Add images or PDFs" onClick={onImport} disabled={importing !== null}>
            {importing ? <Loader2 size={16} className="spin" /> : <ImagePlus size={16} />}
          </button>
        </div>
        <div className="meter" role="progressbar" aria-label="Images done" aria-valuenow={done} aria-valuemin={0} aria-valuemax={images.length}>
          <span style={{ transform: `scaleX(${images.length ? done / images.length : 0})` }} />
        </div>
        {running ? (
          <button type="button" className="btn btn--block" onClick={batch.stop}>
            <Square size={13} fill="currentColor" /> Stop <span className="data">{running.done}/{running.total}</span>
          </button>
        ) : (
          <button type="button" className="btn btn--block" onClick={batch.run} disabled={todo === 0} title="Find, straighten and save every image still to do">
            <ScanFace size={16} /> Auto-crop {todo === images.length ? 'all' : 'the rest'}
          </button>
        )}
        <div className="segmented segmented--small" role="group" aria-label="Show">
          <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button>
          <button type="button" aria-pressed={filter === 'todo'} onClick={() => setFilter('todo')}>To do <span className="data">{todo}</span></button>
          <button type="button" aria-pressed={filter === 'review'} onClick={() => setFilter('review')} disabled={!review}>Check <span className="data">{review}</span></button>
        </div>
      </header>

      <ul className="queue-list" ref={listRef}>
        {shown.map(({ image, index }, at) => (
          <li key={image.id} className="queue-item" aria-current={image.id === activeId || undefined} {...itemProps(image.id, index)}>
            <button type="button" className="queue-main" onClick={() => onSelect(image.id)} onKeyDown={(e) => onKeyDown(e, at)} title={image.name}>
              <span className="queue-thumb">
                <img src={currentAsset(image).thumbUrl} alt="" loading="lazy" draggable={false} />
              </span>
              <span className="queue-names">
                <span className="queue-name">{image.name}</span>
                <span className="queue-final data">{names.get(image.id)}</span>
              </span>
              {image.needsReview
                ? <TriangleAlert size={15} className="queue-mark" data-kind="review" aria-label="Check this one" />
                : image.status === 'done' && <Check size={15} className="queue-mark" data-kind="done" aria-label="Saved" />}
            </button>
            <button type="button" className="queue-remove" title="Remove" aria-label={`Remove ${image.name}`} onClick={() => onRemove(image.id)}><X size={14} /></button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
