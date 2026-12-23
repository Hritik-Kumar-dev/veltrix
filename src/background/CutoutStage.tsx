import { useEffect, useRef, useState } from 'react';
import { Eye, Minus, Plus } from 'lucide-react';
import { loadImage } from '../autoCrop/imageView';
import type { ImageAsset } from '../core/assets';
import { clearCanvas, readPixels } from '../imaging/pixels';
import type { Cutout } from '../types';
import { cutSize, openCutout } from './cutout';
import { eraseArea } from './matte';
import type { Matte } from './matte';

export type TouchTool = 'erase' | 'restore' | 'area';
const ZOOMS = [1, 1.5, 2, 3, 4, 6, 8];

interface Props {
  asset: ImageAsset;
  cutout: Cutout | null;
  tool: TouchTool | null;
  /** Brush width on screen, so zooming in makes for finer work. */
  brush: number;
  /** How strongly the removed part shows through, 0 to 1, so that it can be seen while correcting. */
  ghost: number;
  /** Resolves once the change is saved. */
  onTouchUp: (matte: Matte) => Promise<void>;
  children?: React.ReactNode;
}

interface Layers {
  /** The picture as it was. */
  base: HTMLCanvasElement;
  /** What is shown: the subject with clean edges. */
  cut: HTMLCanvasElement;
  /** What is kept, as the alpha of a white canvas, so that strokes draw straight into it. */
  keep: HTMLCanvasElement;
}

/** The picture with its background gone, and brushes to correct it. */
export function CutoutStage({ asset, cutout, tool, brush, ghost, onTouchUp, children }: Props) {
  const { width, height } = cutSize(asset);
  const view = useRef<HTMLCanvasElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLSpanElement>(null);
  const layers = useRef<Layers | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  /** Strokes not saved yet. Until they are, what is on screen is newer than `cutout`. */
  const unsaved = useRef(0);
  const ghosted = useRef(ghost);
  const [settled, setSettled] = useState(0);
  const [original, setOriginal] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [room, setRoom] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect));
    observer.observe(area.current!);
    return () => observer.disconnect();
  }, []);

  const paint = (source: HTMLCanvasElement) => {
    const ctx = view.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    if (ghosted.current && layers.current && source === layers.current.cut) {
      ctx.globalAlpha = ghosted.current;
      ctx.drawImage(layers.current.base, 0, 0);
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(source, 0, 0);
  };

  useEffect(() => {
    ghosted.current = ghost;
    if (layers.current) paint(layers.current.cut);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `paint` only reads refs and the size
  }, [ghost]);

  useEffect(() => {
    if (unsaved.current) return;
    let current = true;
    (async () => {
      const [base, baseCtx] = clearCanvas(width, height);
      baseCtx.drawImage(await loadImage(asset.url), 0, 0, width, height);
      if (!cutout) {
        if (!current) return;
        layers.current = null;
        paint(base);
        return;
      }
      const { matte, canvas } = await openCutout(asset, cutout);
      if (!current || unsaved.current) return;
      const [cut, cutCtx] = clearCanvas(width, height);
      cutCtx.drawImage(canvas, 0, 0);
      const [keep, keepCtx] = clearCanvas(width, height);
      const alpha = keepCtx.createImageData(width, height);
      for (let i = 0; i < matte.length; i++) {
        alpha.data.fill(255, i * 4, i * 4 + 3);
        alpha.data[i * 4 + 3] = Math.round(matte[i] * 255);
      }
      keepCtx.putImageData(alpha, 0, 0);
      layers.current = { base, cut, keep };
      paint(cut);
    })().catch((err) => console.error('Could not show the cut-out', err));
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- width and height come from `asset`
  }, [asset, cutout, settled]);

  const showOriginal = (on: boolean) => {
    if (!layers.current) return;
    setOriginal(on);
    paint(on ? layers.current.base : layers.current.cut);
  };

  const fit = Math.min(1, (room.width - 40) / width, (room.height - 40) / height);
  const scale = Math.max(0.02, fit * zoom);

  const at = (e: React.PointerEvent) => {
    const box = view.current!.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * width, y: ((e.clientY - box.top) / box.height) * height };
  };

  const stroke = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const { base, cut, keep } = layers.current!;
    const shape = (ctx: CanvasRenderingContext2D) => {
      ctx.lineCap = 'round';
      ctx.lineWidth = brush / scale;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x + 0.01, to.y);
      ctx.stroke();
    };
    const keepCtx = keep.getContext('2d')!;
    const cutCtx = cut.getContext('2d')!;
    keepCtx.save();
    cutCtx.save();
    if (tool === 'restore') {
      keepCtx.strokeStyle = '#fff';
      cutCtx.strokeStyle = cutCtx.createPattern(base, 'no-repeat')!;
    } else {
      keepCtx.globalCompositeOperation = 'destination-out';
      cutCtx.globalCompositeOperation = 'destination-out';
    }
    shape(keepCtx);
    shape(cutCtx);
    keepCtx.restore();
    cutCtx.restore();
    paint(cut);
  };

  const save = async (change?: Matte) => {
    const { data } = layers.current!.keep.getContext('2d')!.getImageData(0, 0, width, height);
    const matte = Float32Array.from({ length: width * height }, (_, i) => (data[i * 4 + 3] / 255) * (change ? change[i] : 1));
    unsaved.current++;
    await onTouchUp(matte);
    if (--unsaved.current === 0) setSettled((n) => n + 1);
  };

  const down = (e: React.PointerEvent) => {
    if (!tool || !layers.current || e.button !== 0) return;
    e.preventDefault();
    const point = at(e);
    if (tool === 'area') {
      if (point.x < 0 || point.y < 0 || point.x > width - 1 || point.y > height - 1) return;
      void readPixels(asset, width, height).then((pixels) => save(eraseArea(pixels, point.x, point.y)));
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    last.current = point;
    stroke(point, point);
  };

  const move = (e: React.PointerEvent) => {
    if (cursor.current) {
      const box = area.current!.getBoundingClientRect();
      cursor.current.style.translate = `${e.clientX - box.left + area.current!.scrollLeft - brush / 2}px ${e.clientY - box.top + area.current!.scrollTop - brush / 2}px`;
    }
    if (!last.current) return;
    const point = at(e);
    stroke(last.current, point);
    last.current = point;
  };

  const up = () => {
    if (!last.current) return;
    last.current = null;
    void save();
  };

  const painting = cutout && (tool === 'erase' || tool === 'restore');
  return (
    <div className="stage-wrap">
      <div className="cut-area" ref={area} data-tool={(cutout && tool) || undefined} onPointerMove={move}>
        <canvas
          ref={view} className="cut-canvas" width={width} height={height} role="img"
          aria-label={cutout ? 'The picture without its background' : 'The picture'}
          style={{ width: width * scale, height: height * scale, background: cutout && !original ? cutout.backdrop ?? undefined : 'none' }}
          onPointerDown={down} onPointerUp={up} onPointerCancel={up}
        />
        {painting && <span ref={cursor} className="cut-cursor" style={{ width: brush, height: brush }} aria-hidden="true" />}
      </div>
      {children}
      <div className="stage-zoom">
        {cutout && (
          <button
            type="button" className="chip-btn" aria-pressed={original}
            onPointerDown={() => showOriginal(true)} onPointerUp={() => showOriginal(false)} onPointerLeave={() => original && showOriginal(false)}
            onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') showOriginal(true); }} onKeyUp={() => showOriginal(false)}
          ><Eye size={15} /> Hold for original</button>
        )}
        <button type="button" className="icon-btn" title="Zoom out" aria-label="Zoom out" disabled={zoom === 1} onClick={() => setZoom(ZOOMS.findLast((z) => z < zoom) ?? 1)}><Minus size={16} /></button>
        <button type="button" className="chip-btn data" title="Fit the picture" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
        <button type="button" className="icon-btn" title="Zoom in" aria-label="Zoom in" disabled={zoom === ZOOMS.at(-1)} onClick={() => setZoom(ZOOMS.find((z) => z > zoom) ?? zoom)}><Plus size={16} /></button>
      </div>
    </div>
  );
}
