import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { rotateAround, solveHomography } from '../../autoCrop/geometry';
import type { Point, Quad } from '../../autoCrop/geometry';
import { AdmissionForm } from './AdmissionForm';
import { FORM, GLUED, SITTERS } from './scene';

/** How the camera was held. Position and size are shares of the stage. */
interface Pose {
  x: number;
  y: number;
  size: number;
  turn: number;
  leanX: number;
  leanY: number;
}

const POSES: Pose[] = [
  { x: 0.5, y: 0.62, size: 1.25, turn: -17, leanX: 30, leanY: -14 },
  { x: 0.46, y: 0.42, size: 1.2, turn: 96, leanX: -20, leanY: 22 },
  { x: 0.56, y: 0.56, size: 1.3, turn: 24, leanX: 24, leanY: 26 },
  { x: 0.5, y: 0.3, size: 1.15, turn: 171, leanX: 24, leanY: 12 },
];

const PHOTO: Quad = ([[0, 0], [350, 0], [350, 450], [0, 450]] as const).map(([x, y]) => {
  const p = rotateAround({ x: x * GLUED.scale, y: y * GLUED.scale }, { x: 0, y: 0 }, GLUED.angle);
  return { x: p.x + GLUED.x, y: p.y + GLUED.y };
}) as Quad;

/** Where the photo's corners land on the stage when the form is seen from this pose. */
function seen(pose: Pose, width: number, height: number): Quad {
  const scale = (pose.size * Math.min(width * 1.25, height)) / FORM.height;
  const focal = height * 1.7;
  const [ax, ay] = [(pose.leanX * Math.PI) / 180, (pose.leanY * Math.PI) / 180];
  return PHOTO.map((p) => {
    const flat = rotateAround({ x: (p.x - FORM.width / 2) * scale, y: (p.y - FORM.height / 2) * scale }, { x: 0, y: 0 }, pose.turn);
    const y = flat.y * Math.cos(ax);
    const z = flat.y * Math.sin(ax);
    const x = flat.x * Math.cos(ay) + z * Math.sin(ay);
    const depth = focal - flat.x * Math.sin(ay) + z * Math.cos(ay);
    return { x: (x * focal) / depth + width * pose.x, y: (y * focal) / depth + height * pose.y };
  }) as Quad;
}

const middle = (q: Quad): Point => ({ x: q.reduce((s, p) => s + p.x, 0) / 4, y: q.reduce((s, p) => s + p.y, 0) / 4 });
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2);
const part = (now: number, from: number, to: number) => Math.min(1, Math.max(0, (now - from) / (to - from)));

/** Turns upright while flattening, so the photo never folds through itself on the way. */
function between(from: Quad, to: Quad, turn: number, t: number): Quad {
  const [a, b] = [middle(from), middle(to)];
  const c = { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) };
  return from.map((p, i) => {
    const start = rotateAround({ x: p.x - a.x, y: p.y - a.y }, { x: 0, y: 0 }, -turn);
    const at = { x: mix(start.x, to[i].x - b.x, t), y: mix(start.y, to[i].y - b.y, t) };
    const r = rotateAround(at, { x: 0, y: 0 }, turn * (1 - t));
    return { x: r.x + c.x, y: r.y + c.y };
  }) as Quad;
}

// The run, in milliseconds.
const FIND = [500, 1100] as const;
const STRAIGHTEN = [1450, 2650] as const;

export function CropDemo() {
  const stageRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<SVGPathElement>(null);
  const shadeRef = useRef<SVGPathElement>(null);
  const gripsRef = useRef<SVGGElement>(null);
  const clock = useRef(0);
  const [round, setRound] = useState(0);
  const [done, setDone] = useState(false);
  const pose = POSES[round % POSES.length];

  /** Draw the moment `now` of the run. */
  const draw = useCallback((now: number) => {
    const stage = stageRef.current;
    if (!stage || !formRef.current || !frameRef.current || !shadeRef.current || !gripsRef.current) return;
    const { clientWidth: width, clientHeight: height } = stage;
    const tall = Math.min(height * 0.72, width * 0.92);
    const wide = (tall * 35) / 45;
    const [l, t] = [(width - wide) / 2, (height - tall) / 2];
    const upright: Quad = [{ x: l, y: t }, { x: l + wide, y: t }, { x: l + wide, y: t + tall }, { x: l, y: t + tall }];
    const photo = between(seen(pose, width, height), upright, pose.turn + GLUED.angle, ease(part(now, ...STRAIGHTEN)));

    const h = solveHomography(PHOTO, photo);
    if (h) formRef.current.style.transform = `matrix3d(${[h[0], h[3], 0, h[6], h[1], h[4], 0, h[7], 0, 0, 1, 0, h[2], h[5], 0, 1].join()})`;

    const found = 1 - (1 - part(now, ...FIND)) ** 4;
    const c = middle(photo);
    const loose = mix(1.7, 1, found);
    const frame = photo.map((p) => ({ x: c.x + (p.x - c.x) * loose, y: c.y + (p.y - c.y) * loose }));
    const outline = `M${frame.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('L')}Z`;
    frameRef.current.setAttribute('d', outline);
    shadeRef.current.setAttribute('d', `M0 0H${width}V${height}H0Z${outline}`);
    shadeRef.current.style.opacity = String(found * 0.78);
    frameRef.current.style.opacity = gripsRef.current.style.opacity = String(Math.min(1, found * 2));
    frame.forEach((p, i) => gripsRef.current?.children[i].setAttribute('transform', `translate(${p.x} ${p.y})`));
  }, [pose]);

  useEffect(() => {
    const end = STRAIGHTEN[1];
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let request = 0;
    let start: number | null = null;
    const tick = (time: number) => {
      start ??= time;
      clock.current = still ? end : time - start;
      draw(clock.current);
      if (clock.current < end) request = requestAnimationFrame(tick);
      else setDone(true);
    };
    clock.current = 0;
    draw(0);
    request = requestAnimationFrame(tick);
    const observer = new ResizeObserver(() => draw(clock.current));
    if (stageRef.current) observer.observe(stageRef.current);
    return () => {
      cancelAnimationFrame(request);
      observer.disconnect();
    };
  }, [draw]);

  return (
    <div className="demo" ref={stageRef}>
      <div className="demo-form" ref={formRef}><AdmissionForm sitter={SITTERS[round % SITTERS.length]} /></div>
      <svg className="demo-overlay" aria-hidden="true">
        <path ref={shadeRef} className="demo-shade" fillRule="evenodd" />
        <path ref={frameRef} className="demo-frame" />
        <g ref={gripsRef}>{PHOTO.map((_, i) => <circle key={i} r={6} className="demo-grip" />)}</g>
      </svg>
      <p className="sr-only">A tilted photo of an admission form. The passport photo on it is found, turned upright and straightened.</p>
      <button
        type="button" className="btn demo-again" data-ready={done || undefined}
        onClick={() => {
          setDone(false);
          setRound((n) => n + 1);
        }}
      >
        <RefreshCw size={16} /> Try another angle
      </button>
    </div>
  );
}
