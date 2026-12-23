import { useEffect, useMemo, useRef, useState } from 'react';
import { rotateAround } from '../autoCrop/geometry';
import type { Point, Quad, Size } from '../autoCrop/geometry';
import { cropResult, dragHandle } from '../core/crop';
import type { Crop, CropHandle } from '../core/crop';

/** What the stage is zoomed to. */
export type Fit =
  | { kind: 'image' }
  | { kind: 'crop'; corners: Quad }
  | { kind: 'custom'; focus: Point; scale: number };

interface View {
  /** Source point at the centre of the stage. */
  focus: Point;
  /** Screen pixels per source pixel. */
  scale: number;
}

interface Props {
  src: string;
  image: Size;
  crop: Crop;
  fit: Fit;
  onFitChange: (fit: Fit) => void;
  /** `settled` is false while a drag is still going on. */
  onCropChange: (crop: Crop, settled: boolean) => void;
  busy?: boolean;
}

const ORIGIN: Point = { x: 0, y: 0 };
const PADDING = 36;
const MAX_SCALE = 12;
const LOUPE_SIZE = 148;
const LOUPE_ZOOM = 4;

const CORNERS: { handle: CropHandle; label: string }[] = [
  { handle: 'nw', label: 'Top-left corner' },
  { handle: 'ne', label: 'Top-right corner' },
  { handle: 'se', label: 'Bottom-right corner' },
  { handle: 'sw', label: 'Bottom-left corner' },
];
const EDGES: { handle: CropHandle; label: string }[] = [
  { handle: 'n', label: 'Top edge' },
  { handle: 'e', label: 'Right edge' },
  { handle: 's', label: 'Bottom edge' },
  { handle: 'w', label: 'Left edge' },
];

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function resolveView(fit: Fit, image: Size, tilt: number, box: Size): View {
  if (fit.kind === 'custom') return { focus: fit.focus, scale: fit.scale };
  const corners: Point[] = fit.kind === 'crop' ? fit.corners : [
    ORIGIN, { x: image.width, y: 0 }, { x: image.width, y: image.height }, { x: 0, y: image.height },
  ];
  const upright = corners.map((p) => rotateAround(p, ORIGIN, -tilt));
  const [left, right] = [Math.min(...upright.map((p) => p.x)), Math.max(...upright.map((p) => p.x))];
  const [top, bottom] = [Math.min(...upright.map((p) => p.y)), Math.max(...upright.map((p) => p.y))];
  // Around a crop, leave enough of its surroundings in view to judge the edges.
  const room = fit.kind === 'crop' ? 1.22 : 1;
  const scale = Math.min(
    (box.width - PADDING * 2) / ((right - left) * room),
    (box.height - PADDING * 2) / ((bottom - top) * room),
    4,
  );
  return {
    focus: rotateAround({ x: (left + right) / 2, y: (top + bottom) / 2 }, ORIGIN, tilt),
    scale: Math.max(scale, 0.01),
  };
}

function useSize(ref: React.RefObject<HTMLElement | null>): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

interface Drag {
  handle: CropHandle;
  from: Point;
  crop: Crop;
  latest: Crop;
}

/**
 * The image, always turned so that the crop is upright, with a frame to adjust. Drag the frame or
 * its handles; drag outside it or scroll to move around; pinch or scroll with Ctrl to zoom.
 */
export function CropStage({ src, image, crop, fit, onFitChange, onCropChange, busy }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useSize(ref);
  const drag = useRef<Drag | null>(null);
  const [active, setActive] = useState<CropHandle | null>(null);
  const touches = useRef(new Map<number, Point>());

  const { corners, tilt, free } = crop;
  const view = useMemo(() => (box ? resolveView(fit, image, tilt, box) : null), [fit, image, tilt, box]);

  const local = (e: { clientX: number; clientY: number }): Point => {
    const rect = ref.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  /** Zoom by `factor` while keeping the image under `at` in place, then shift by `move`. */
  const zoomAt = (at: Point, factor: number, move: Point = ORIGIN) => {
    if (!view || !box) return;
    const scale = Math.min(MAX_SCALE, Math.max(0.02, view.scale * factor));
    const off = { x: at.x - box.width / 2, y: at.y - box.height / 2 };
    const shift = {
      x: off.x / view.scale - (off.x + move.x) / scale,
      y: off.y / view.scale - (off.y + move.y) / scale,
    };
    const turned = rotateAround(shift, ORIGIN, tilt);
    const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
    onFitChange({
      kind: 'custom',
      scale,
      focus: { x: clamp(view.focus.x + turned.x, image.width), y: clamp(view.focus.y + turned.y, image.height) },
    });
  };

  // React attaches wheel listeners as passive, which cannot stop the page itself from zooming.
  const onWheel = useRef<(e: WheelEvent) => void>(() => {});
  useEffect(() => {
    onWheel.current = (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= 50) zoomAt(local(e), Math.exp(-e.deltaY * 0.0022));
      else zoomAt(local(e), 1, { x: -e.deltaX, y: -e.deltaY });
    };
  });
  useEffect(() => {
    const el = ref.current;
    const listener = (e: WheelEvent) => onWheel.current(e);
    el?.addEventListener('wheel', listener, { passive: false });
    return () => el?.removeEventListener('wheel', listener);
  }, []);

  const startDrag = (e: React.PointerEvent, handle: CropHandle) => {
    if (e.button !== 0 || touches.current.size > 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { handle, from: local(e), crop, latest: crop };
    setActive(handle);
  };

  const moveDrag = (e: React.PointerEvent) => {
    const now = drag.current;
    if (!now || !view) return;
    const p = local(e);
    const delta = { x: (p.x - now.from.x) / view.scale, y: (p.y - now.from.y) / view.scale };
    now.latest = dragHandle(now.crop, now.handle, delta, image);
    onCropChange(now.latest, false);
  };

  const endDrag = () => {
    const now = drag.current;
    drag.current = null;
    setActive(null);
    if (now && now.latest !== now.crop) onCropChange(now.latest, true);
  };

  const nudge = (e: React.KeyboardEvent, handle: CropHandle) => {
    const step = ARROWS[e.key];
    if (!step || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    const by = e.shiftKey ? 10 : 1;
    onCropChange(dragHandle(crop, handle, { x: step.x * by, y: step.y * by }, image), true);
  };

  // Background: one finger or the mouse pans, two fingers zoom.
  const startPan = (e: React.PointerEvent) => {
    if (drag.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    touches.current.set(e.pointerId, local(e));
  };
  const movePan = (e: React.PointerEvent) => {
    const before = touches.current.get(e.pointerId);
    if (!before) return;
    const now = local(e);
    const other = [...touches.current].find(([id]) => id !== e.pointerId)?.[1];
    touches.current.set(e.pointerId, now);
    if (other) {
      const factor = Math.hypot(now.x - other.x, now.y - other.y) / (Math.hypot(before.x - other.x, before.y - other.y) || 1);
      const [m0, m1] = [middle(before, other), middle(now, other)];
      zoomAt(m0, factor, { x: m1.x - m0.x, y: m1.y - m0.y });
    } else {
      zoomAt(now, 1, { x: now.x - before.x, y: now.y - before.y });
    }
  };
  const endPan = (e: React.PointerEvent) => touches.current.delete(e.pointerId);

  const placeImage = (center: Point, focus: Point, scale: number): React.CSSProperties => ({
    width: image.width,
    height: image.height,
    transform:
      `translate(${center.x}px, ${center.y}px) rotate(${-tilt}deg) scale(${scale}) translate(${-focus.x}px, ${-focus.y}px)`,
  });

  let content = null;
  if (box && view) {
    const toScreen = (p: Point): Point => {
      const d = rotateAround({ x: p.x - view.focus.x, y: p.y - view.focus.y }, ORIGIN, -tilt);
      return { x: box.width / 2 + d.x * view.scale, y: box.height / 2 + d.y * view.scale };
    };
    const seen = corners.map(toScreen) as Quad;
    const trimmed = free && crop.ratio ? cropResult(crop, image).corners.map(toScreen) : null;
    const path = (points: Point[]) => `M${points.map((p) => `${p.x},${p.y}`).join('L')}Z`;
    const along = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const [tl, tr, br, bl] = seen;
    const thirds = [1 / 3, 2 / 3].flatMap((t) => [
      [along(tl, tr, t), along(bl, br, t)],
      [along(tl, bl, t), along(tr, br, t)],
    ]);
    const cornerIndex = CORNERS.findIndex((c) => c.handle === active);

    const grip = (handle: CropHandle, label: string, at: Point, children: React.ReactNode) => (
      <g
        key={handle}
        className={`stage-grip stage-grip--${handle}`}
        transform={`translate(${at.x} ${at.y})`}
        role="button"
        tabIndex={0}
        aria-label={`${label}. Arrow keys move it.`}
        onPointerDown={(e) => startDrag(e, handle)}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={(e) => nudge(e, handle)}
      >
        <circle r={22} className="stage-grip-area" />
        {children}
      </g>
    );

    content = (
      <>
        <img
          className="stage-image" src={src} alt="" draggable={false}
          style={placeImage({ x: box.width / 2, y: box.height / 2 }, view.focus, view.scale)}
        />
        <svg className="stage-overlay" width={box.width} height={box.height}>
          <path className="stage-shade" fillRule="evenodd" d={`M0,0H${box.width}V${box.height}H0Z${path(trimmed ?? seen)}`} />
          <path
            className="stage-frame-area" d={path(seen)}
            onPointerDown={(e) => startDrag(e, 'move')} onPointerMove={moveDrag}
            onPointerUp={endDrag} onPointerCancel={endDrag}
          />
          {active && thirds.map(([a, b], i) => (
            <line key={i} className="stage-third" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
          ))}
          <path className="stage-frame" d={path(seen)} />
          {trimmed && <path className="stage-trim" d={path(trimmed)} />}
          {EDGES.map(({ handle, label }, i) => {
            const [a, b] = [seen[i], seen[(i + 1) % 4]];
            const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
            if (Math.hypot(b.x - a.x, b.y - a.y) < 90) return null;
            return grip(handle, label, middle(a, b), (
              <rect className="stage-grip-mark" x={-11} y={-2.5} width={22} height={5} rx={2.5} transform={`rotate(${angle})`} />
            ));
          })}
          {CORNERS.map(({ handle, label }, i) => grip(handle, label, seen[i], (
            <circle className="stage-grip-mark" r={free ? 7 : 5.5} />
          )))}
        </svg>
        {cornerIndex >= 0 && (
          <div className="stage-loupe" data-side={seen[cornerIndex].x < box.width / 2 ? 'right' : 'left'} aria-hidden="true">
            <img
              className="stage-image" src={src} alt="" draggable={false}
              style={placeImage(
                { x: LOUPE_SIZE / 2, y: LOUPE_SIZE / 2 }, corners[cornerIndex], Math.max(view.scale * LOUPE_ZOOM, 1),
              )}
            />
          </div>
        )}
      </>
    );
  }

  return (
    <div
      ref={ref} className="stage" data-busy={busy || undefined}
      onPointerDown={startPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan}
    >
      {content}
    </div>
  );
}
