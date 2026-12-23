import { useRef, useState } from 'react';
import type { ImageItem } from '../types';
import { currentAsset } from '../types';
import { CutOutline } from './CutOutline';
import { COVER_TOP, angleTo, resizeCursor, resizeElement } from './layout';
import type { ResizeHandle } from './layout';
import { CUT, cutLine, placedElements } from './renderPage';
import type { PrintDocument, PrintElement } from './types';
import { PX_PER_MM, effectivePageSize } from './units';

const HANDLES: ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
export const TRAY_TYPE = 'application/x-veltrix-image';

/** Dragging this close to the edge of the view scrolls it, as other pages may be out of sight. */
const SCROLL_EDGE = 56;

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
  /** A picture was moved, turned or resized by hand and let go, perhaps over another page. */
  onSettle: (id: string, over: { pageId: string; x_mm: number; y_mm: number } | null) => void;
  /** Dragging began or ended. */
  onPlacing: (on: boolean) => void;
  onDropImage: (imageId: string, x_mm: number, y_mm: number) => void;
}

export function PrintCanvas({ doc, zoom, images, selectedId, onSelect, onUpdate, onDelete, onSettle, onPlacing, onDropImage }: Props) {
  const pageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const moved = useRef(false);
  const pointer = useRef({ clientX: 0, clientY: 0, shiftKey: false });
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
    moved.current = false;
    onSelect(el.id);
  };

  /** Runs with every frame of a drag. */
  const scrollAtEdge = () => {
    const page = pageRef.current;
    const area = page?.closest('.print-area');
    if (!drag.current || !page || !area) return;
    const view = area.getBoundingClientRect();
    const { clientY } = pointer.current;
    const above = Math.max(0, view.top + SCROLL_EDGE - clientY);
    const below = Math.max(0, clientY - (Math.min(view.bottom, window.innerHeight) - SCROLL_EDGE));
    // Stops at the last page: the picture itself, dragged past it, would make the area ever longer.
    const more = page.closest('.pages')!.getBoundingClientRect().bottom - view.bottom;
    const by = above ? -above : Math.min(below, Math.max(0, more));
    if (by) {
      const before = area.scrollTop;
      area.scrollBy(0, Math.max(-18, Math.min(18, by / 3)));
      if (area.scrollTop !== before) follow();
    }
    requestAnimationFrame(scrollAtEdge);
  };

  const move = (e: React.PointerEvent) => {
    if (!drag.current) return;
    e.stopPropagation();
    pointer.current = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey };
    follow();
  };

  /** Bring the picture to where the pointer is now. */
  const follow = () => {
    const now = drag.current;
    if (!now) return;
    const { x, y } = at(pointer.current);
    const { kind, el } = now;
    // A click with a shaky hand is still a click.
    if (!moved.current && Math.hypot(x - now.x, y - now.y) * pxPerMm < 3) return;
    if (!moved.current) {
      onPlacing(true);
      if (kind === 'move') requestAnimationFrame(scrollAtEdge);
    }
    moved.current = true;
    if (kind === 'move') onUpdate(el.id, { x_mm: el.x_mm + x - now.x, y_mm: el.y_mm + y - now.y });
    else if (kind === 'rotate') {
      let angle = el.rotation_deg + angleTo(el, x, y) - angleTo(el, now.x, now.y);
      if (pointer.current.shiftKey) angle = Math.round(angle / 15) * 15;
      onUpdate(el.id, { rotation_deg: ((((angle + 180) % 360) + 360) % 360) - 180 });
    } else onUpdate(el.id, resizeElement(el, kind, x - now.x, y - now.y));
  };

  const drop = (e: React.PointerEvent) => {
    const now = drag.current;
    drag.current = null;
    onPlacing(false);
    if (!now || !moved.current) return;
    if (now.kind !== 'move') {
      onSettle(now.el.id, null);
      return;
    }
    const over = document.elementsFromPoint(e.clientX, e.clientY).find((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.page);
    if (!over || over === pageRef.current) {
      onSettle(now.el.id, null);
      return;
    }
    const rect = over.getBoundingClientRect();
    onSettle(now.el.id, {
      pageId: over.dataset.page!,
      x_mm: (e.clientX - rect.left) / pxPerMm - (now.x - now.el.x_mm), y_mm: (e.clientY - rect.top) / pxPerMm - (now.y - now.el.y_mm),
    });
  };

  const dragProps = (kind: DragKind, el: PrintElement) => ({
    onPointerDown: (e: React.PointerEvent) => start(e, kind, el),
    onPointerMove: move,
    onPointerUp: drop,
    onPointerCancel: drop,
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

  const placed = placedElements(doc, images);
  const cut = cutLine(doc, placed.map(({ el }) => el));

  return (
    <div
      ref={pageRef} className="page" data-page={doc.id} data-dropping={dropping || undefined}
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
      {cut && (
        <div className="page-cut" style={{ top: cut.y * pxPerMm, height: cut.height * pxPerMm }}>
          <span className="page-cut-number" style={{ left: CUT.left * pxPerMm, top: (CUT.below - CUT.text) * pxPerMm, fontSize: CUT.text * pxPerMm }}>{cut.label}</span>
        </div>
      )}
      {placed.map(({ el, image }) => {
        const selected = el.id === selectedId;
        return (
          <div
            key={el.id} className="placed" data-selected={selected || undefined}
            role="button" tabIndex={0} aria-pressed={selected} aria-label={`${image.name}. Arrow keys move it, Delete removes it.`}
            style={{
              left: el.x_mm * pxPerMm, top: el.y_mm * pxPerMm,
              width: el.width_mm * pxPerMm, height: el.height_mm * pxPerMm,
              transform: `rotate(${el.rotation_deg}deg)`, zIndex: selected ? 9999 : el.zIndex,
            }}
            onFocus={() => onSelect(el.id)} onKeyDown={(e) => onKeyDown(e, el)}
            onKeyUp={(e) => { if (e.key.startsWith('Arrow')) onSettle(el.id, null); }}
            {...dragProps('move', el)}
          >
            <img
              src={currentAsset(image).url} alt="" draggable={false} data-border={el.border || undefined}
              style={el.cover ? { objectFit: 'cover', objectPosition: `50% ${COVER_TOP * 100}%` } : undefined}
            />
            {el.cutAround !== undefined && <CutOutline el={el} asset={currentAsset(image)} pxPerMm={pxPerMm} />}
            {selected && (
              <>
                {HANDLES.map((h) => <span key={h} className={`placed-handle placed-handle--${h}`} style={{ cursor: resizeCursor(h, el.rotation_deg) }} {...dragProps(h, el)} />)}
                <span className="placed-handle placed-handle--rotate" title="Turn. Hold Shift for steps of 15°" {...dragProps('rotate', el)} />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
