import { useRef, useState } from 'react';
import type { ImageItem } from '../types';
import { currentAsset } from '../types';
import { angleTo, resizeElement } from './layout';
import type { ResizeHandle } from './layout';
import { placedElements } from './renderPage';
import type { PrintDocument, PrintElement } from './types';
import { PX_PER_MM, effectivePageSize } from './units';
import { UsedPaper } from './UsedPaper';

const HANDLES: ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
export const TRAY_TYPE = 'application/x-veltrix-image';

type DragKind = 'move' | 'rotate' | ResizeHandle;

interface Drag {
  kind: DragKind;
  /** The element as it was when the drag began. */
  el: PrintElement;
  x: number;
  y: number;
}

interface Props {
  doc: PrintDocument;
  zoom: number;
  images: ImageItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onUpdate: (id: string, patch: Partial<Omit<PrintElement, 'id'>>) => void;
  onDelete: (id: string) => void;
  onDropImage: (imageId: string, x_mm: number, y_mm: number) => void;
}

export function PrintCanvas({ doc, zoom, images, selectedId, onSelect, onUpdate, onDelete, onDropImage }: Props) {
  const pageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dropping, setDropping] = useState(false);
  const { width_mm, height_mm } = effectivePageSize(doc);
  const pxPerMm = PX_PER_MM * zoom;

  /** Pointer position on the page in mm. */
  const at = (e: { clientX: number; clientY: number }) => {
    const rect = pageRef.current!.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / pxPerMm, y: (e.clientY - rect.top) / pxPerMm };
  };

  const start = (e: React.PointerEvent, kind: DragKind, el: PrintElement) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind, el, ...at(e) };
    onSelect(el.id);
  };

  const move = (e: React.PointerEvent) => {
    const now = drag.current;
    if (!now) return;
    e.stopPropagation();
    const { x, y } = at(e);
    const { kind, el } = now;
    if (kind === 'move') onUpdate(el.id, { x_mm: el.x_mm + x - now.x, y_mm: el.y_mm + y - now.y });
    else if (kind === 'rotate') {
      let angle = el.rotation_deg + angleTo(el, x, y) - angleTo(el, now.x, now.y);
      if (e.shiftKey) angle = Math.round(angle / 15) * 15;
      onUpdate(el.id, { rotation_deg: ((((angle + 180) % 360) + 360) % 360) - 180 });
    } else onUpdate(el.id, resizeElement(el, kind, x - now.x, y - now.y));
  };

  const dragProps = (kind: DragKind, el: PrintElement) => ({
    onPointerDown: (e: React.PointerEvent) => start(e, kind, el),
    onPointerMove: move,
    onPointerUp: () => { drag.current = null; },
    onPointerCancel: () => { drag.current = null; },
  });

  const onKeyDown = (e: React.KeyboardEvent, el: PrintElement) => {
    const step = e.shiftKey ? 5 : 0.5;
    const moves: Record<string, Partial<PrintElement>> = {
      ArrowLeft: { x_mm: el.x_mm - step },
      ArrowRight: { x_mm: el.x_mm + step },
      ArrowUp: { y_mm: el.y_mm - step },
      ArrowDown: { y_mm: el.y_mm + step },
    };
    if (moves[e.key]) onUpdate(el.id, moves[e.key]);
    else if (e.key === 'Delete' || e.key === 'Backspace') onDelete(el.id);
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={pageRef} className="page" data-dropping={dropping || undefined}
      style={{ width: width_mm * pxPerMm, height: height_mm * pxPerMm }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onSelect(null); }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(TRAY_TYPE)) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => {
        const imageId = e.dataTransfer.getData(TRAY_TYPE);
        setDropping(false);
        if (!imageId) return;
        e.preventDefault();
        const { x, y } = at(e);
        onDropImage(imageId, x, y);
      }}
    >
      {doc.used && <UsedPaper used={doc.used} />}
      {placedElements(doc, images).map(({ el, image }) => {
        const selected = el.id === selectedId;
        return (
          <div
            key={el.id} className="placed" data-selected={selected || undefined}
            role="button" tabIndex={0} aria-pressed={selected} aria-label={`${image.name}. Arrow keys move it, Delete removes it.`}
            style={{
              left: el.x_mm * pxPerMm, top: el.y_mm * pxPerMm,
              width: el.width_mm * pxPerMm, height: el.height_mm * pxPerMm,
              transform: `rotate(${el.rotation_deg}deg)`, zIndex: el.zIndex,
            }}
            onFocus={() => onSelect(el.id)} onKeyDown={(e) => onKeyDown(e, el)}
            {...dragProps('move', el)}
          >
            <img src={currentAsset(image).url} alt="" draggable={false} />
            {selected && (
              <>
                {HANDLES.map((h) => <span key={h} className={`placed-handle placed-handle--${h}`} {...dragProps(h, el)} />)}
                <span className="placed-handle placed-handle--rotate" title="Turn. Hold Shift for steps of 15°" {...dragProps('rotate', el)} />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
