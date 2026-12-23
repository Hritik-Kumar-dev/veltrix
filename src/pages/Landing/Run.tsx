import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { rotateAround, solveHomography } from '../../autoCrop/geometry';
import type { Point, Quad } from '../../autoCrop/geometry';
import { gridFor } from '../../printStudio/layout';
import { AdmissionForm } from './AdmissionForm';
import { IdPhoto } from './IdPhoto';
import { A4, FORM, GLUED, SITTERS } from './scene';

/** How the camera was held. Position and size are shares of the scene. */
interface Pose {
  x: number;
  y: number;
  size: number;
  turn: number;
  leanX: number;
  leanY: number;
}

/** Each round has its own person, new backdrop and camera angle. */
const ROUNDS: { sitter: number; backdrop: string; pose: Pose }[] = [
  { sitter: 0, backdrop: '#2f6fbf', pose: { x: 0.52, y: 0.62, size: 1.25, turn: -17, leanX: 30, leanY: -14 } },
  { sitter: 2, backdrop: '#ffffff', pose: { x: 0.46, y: 0.34, size: 1.2, turn: 96, leanX: -20, leanY: 22 } },
  { sitter: 4, backdrop: '#ffffff', pose: { x: 0.36, y: 0.56, size: 1.1, turn: 24, leanX: 24, leanY: 26 } },
  { sitter: 1, backdrop: '#a9d3f2', pose: { x: 0.5, y: 0.3, size: 1.15, turn: 171, leanX: 24, leanY: 12 } },
];

const PHOTO: Quad = ([[0, 0], [350, 0], [350, 450], [0, 450]] as const).map(([x, y]) => {
  const p = rotateAround({ x: x * GLUED.scale, y: y * GLUED.scale }, { x: 0, y: 0 }, GLUED.angle);
  return { x: p.x + GLUED.x, y: p.y + GLUED.y };
}) as Quad;

/** The printed page: three rows of six, laid out by the same code as Print Studio. */
const COPIES = 18;
const grid = gridFor({ width_mm: 35, height_mm: 45, perRow: 6, gap: 1, border: true, copies: COPIES, counts: {} }, { width_mm: A4.width, height_mm: A4.height });
const SLOTS = grid.slots.slice(0, COPIES);
const CUT_AT = SLOTS[COPIES - 1].y + grid.height + 3;

interface Scene {
  left: number;
  width: number;
  height: number;
}

/** Where the photo's corners land when the form is seen from this pose. */
function seen(pose: Pose, { left, width, height }: Scene): Quad {
  const scale = (pose.size * Math.min(width * 1.25, height)) / FORM.height;
  const focal = height * 1.7;
  const [ax, ay] = [(pose.leanX * Math.PI) / 180, (pose.leanY * Math.PI) / 180];
  return PHOTO.map((p) => {
    const flat = rotateAround({ x: (p.x - FORM.width / 2) * scale, y: (p.y - FORM.height / 2) * scale }, { x: 0, y: 0 }, pose.turn);
    const y = flat.y * Math.cos(ax);
    const z = flat.y * Math.sin(ax);
    const x = flat.x * Math.cos(ay) + z * Math.sin(ay);
    const depth = focal - flat.x * Math.sin(ay) + z * Math.cos(ay);
    return { x: (x * focal) / depth + left + width * pose.x, y: (y * focal) / depth + height * pose.y };
  }) as Quad;
}

const middle = (q: Quad): Point => ({ x: q.reduce((s, p) => s + p.x, 0) / 4, y: q.reduce((s, p) => s + p.y, 0) / 4 });
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2);
const land = (t: number) => 1 - (1 - t) ** 4;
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

// The run, in milliseconds. It ends by itself within five seconds.
const FIND = [300, 850] as const;
const STRAIGHTEN = [1000, 1950] as const;
const CLEAR = [2300, 3150] as const;
const PRINT = [3500, 4900] as const;
const STAGES = [
  { name: 'Crop', from: 0, to: 2250 },
  { name: 'Background', from: 2250, to: 3400 },
  { name: 'Print', from: 3400, to: PRINT[1] },
];
const stageAt = (now: number) => Math.max(0, STAGES.findLastIndex((stage) => now > stage.from));

/** One photo going the whole way: found on a form, straightened, given a new background, printed. */
export function Run() {
  const rootRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<SVGSVGElement>(null);
  const frameRef = useRef<SVGPathElement>(null);
  const shadeRef = useRef<SVGPathElement>(null);
  const gripsRef = useRef<SVGGElement>(null);
  const oneRef = useRef<HTMLDivElement>(null);
  const clearRef = useRef<HTMLDivElement>(null);
  const scanRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const copiesRef = useRef<HTMLDivElement>(null);
  const cutRef = useRef<HTMLDivElement>(null);
  const clock = useRef(0);
  const [run, setRun] = useState({ round: 0, from: 0, picked: false });
  const [stage, setStage] = useState(0);
  const { sitter, backdrop, pose } = ROUNDS[run.round % ROUNDS.length];
  const person = SITTERS[sitter];

  /** Draw the moment `now` of the run. */
  const draw = useCallback((now: number) => {
    const [root, form, one, sheet, copies] = [rootRef.current, formRef.current, oneRef.current, sheetRef.current, copiesRef.current];
    if (!root || !form || !one || !sheet || !copies) return;
    const { clientWidth, clientHeight: height } = root;
    // Words stand on the left of a wide screen. On a narrow one the scene has its own place below them.
    const left = clientWidth > 820 ? clientWidth * 0.46 : 0;
    const scene: Scene = { left, width: clientWidth - left, height };
    const { width } = scene;

    const tall = Math.min(height * 0.62, width * 0.86);
    const wide = (tall * 35) / 45;
    const [l, t] = [left + (width - wide) / 2, (height - tall) / 2 - height * 0.02];
    const upright: Quad = [{ x: l, y: t }, { x: l + wide, y: t }, { x: l + wide, y: t + tall }, { x: l, y: t + tall }];
    const photo = between(seen(pose, scene), upright, pose.turn + GLUED.angle, ease(part(now, ...STRAIGHTEN)));
    const h = solveHomography(PHOTO, photo);
    if (h) form.style.transform = `matrix3d(${[h[0], h[3], 0, h[6], h[1], h[4], 0, h[7], 0, 0, 1, 0, h[2], h[5], 0, 1].join()})`;

    // The frame closes in on the photo while everything else goes dark.
    const found = land(part(now, ...FIND));
    const printing = part(now, ...PRINT);
    const c = middle(photo);
    const loose = mix(1.7, 1, found);
    const frame = photo.map((p) => ({ x: c.x + (p.x - c.x) * loose, y: c.y + (p.y - c.y) * loose }));
    const outline = `M${frame.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('L')}Z`;
    frameRef.current?.setAttribute('d', outline);
    shadeRef.current?.setAttribute('d', `M0 0H${clientWidth}V${height}H0Z${outline}`);
    if (shadeRef.current) shadeRef.current.style.opacity = String(mix(found * 0.8, 1, part(now, CLEAR[0] - 200, CLEAR[0] + 300)));
    if (overlayRef.current) overlayRef.current.style.setProperty('--frame', String(Math.min(1, found * 2) * (1 - part(now, CLEAR[0] - 200, CLEAR[0]))));
    frame.forEach((p, i) => gripsRef.current?.children[i].setAttribute('transform', `translate(${p.x} ${p.y})`));
    form.style.visibility = now > CLEAR[0] + 300 ? 'hidden' : 'visible';

    // The new background is wiped in.
    const cleared = ease(part(now, ...CLEAR));
    if (clearRef.current) clearRef.current.style.clipPath = `inset(0 ${(1 - cleared) * 100}% 0 0)`;
    if (scanRef.current) {
      scanRef.current.style.transform = `translateX(${cleared * wide}px)`;
      scanRef.current.style.opacity = String(cleared > 0 && cleared < 1 ? 1 : 0);
    }

    // The photo flies to its place on the page, and its copies follow.
    // Large enough to see the photos. The blank rest runs out of the picture.
    const sheetTall = Math.min(height * 1.12, width * 1.2);
    const mm = sheetTall / A4.height;
    const [sx, sy] = [left + (width - A4.width * mm) / 2, height * 0.07];
    const arrive = land(part(printing, 0, 0.45));
    sheet.style.opacity = String(Math.min(1, arrive * 1.6));
    sheet.style.width = `${A4.width * mm}px`;
    sheet.style.height = `${sheetTall}px`;
    sheet.style.transform = `translate(${sx}px, ${sy + (1 - arrive) * height * 0.12}px)`;
    const flight = ease(part(printing, 0.06, 0.55));
    // Once landed, the first copy takes over: it is drawn at its real size, so it is sharper.
    one.style.visibility = now >= STRAIGHTEN[1] && flight < 1 ? 'visible' : 'hidden';
    one.style.width = `${wide}px`;
    one.style.height = `${tall}px`;
    one.style.transform = `translate(${mix(l, sx + SLOTS[0].x * mm, flight)}px, ${mix(t, sy + SLOTS[0].y * mm, flight)}px) scale(${mix(1, (grid.width * mm) / wide, flight)})`;
    [...copies.children].forEach((copy, i) => {
      const spread = land(part(printing, 0.55 + i * 0.01, 0.8 + i * 0.01));
      const slot = SLOTS[i];
      const el = copy as HTMLElement;
      el.style.width = `${grid.width * mm}px`;
      el.style.height = `${grid.height * mm}px`;
      el.style.opacity = flight === 1 ? '1' : '0';
      el.style.transform = `translate(${mix(SLOTS[0].x, slot.x, spread) * mm}px, ${mix(SLOTS[0].y, slot.y, spread) * mm}px)`;
    });
    if (cutRef.current) {
      cutRef.current.style.top = `${CUT_AT * mm}px`;
      cutRef.current.style.clipPath = `inset(-2px ${(1 - part(printing, 0.82, 1)) * 100}% -20px 0)`;
    }
    setStage(stageAt(now));
  }, [pose]);

  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const end = PRINT[1];
    let request = 0;
    let start: number | null = null;
    const tick = (time: number) => {
      start ??= time;
      // Without motion: straight to how the chosen step ends.
      clock.current = still ? (run.picked ? STAGES[stageAt(run.from + 1)].to : end) : Math.min(end, run.from + time - start);
      draw(clock.current);
      if (!still && clock.current < end) request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    const observer = new ResizeObserver(() => draw(clock.current));
    if (rootRef.current) observer.observe(rootRef.current);
    return () => {
      cancelAnimationFrame(request);
      observer.disconnect();
    };
  }, [draw, run]);

  const cleared = { ...person, backdrop };
  return (
    <div className="run" ref={rootRef}>
      <div className="run-scene" aria-hidden="true">
        <div className="run-form" ref={formRef}><AdmissionForm sitter={person} /></div>
        <svg className="run-overlay" ref={overlayRef}>
          <path ref={shadeRef} className="run-shade" fillRule="evenodd" />
          <g className="run-found">
            <path ref={frameRef} className="run-frame" />
            <g ref={gripsRef}>{PHOTO.map((_, i) => <circle key={i} r={6} className="run-grip" />)}</g>
          </g>
        </svg>
        <div className="run-fade" />
        <div className="run-sheet" ref={sheetRef}>
          <div ref={copiesRef}>
            {SLOTS.map((_, i) => <div key={i} className="run-copy"><Portrait sitter={cleared} /></div>)}
          </div>
          <div className="run-cut" ref={cutRef}><span>P-014</span></div>
        </div>
        <div className="run-one" ref={oneRef}>
          <Portrait sitter={person} />
          <div className="run-clear" ref={clearRef}><Portrait sitter={cleared} /></div>
          <div className="run-scan" ref={scanRef} />
        </div>
      </div>
      <p className="sr-only">A passport photo is found on a tilted admission form, turned upright, given a plain background and printed 18 times on one page.</p>
      <div className="run-steps">
        <div className="segmented" role="group" aria-label="Show a step">
          {STAGES.map(({ name, from }, i) => (
            <button key={name} type="button" aria-pressed={stage === i} onClick={() => setRun(({ round }) => ({ round, from, picked: true }))}>{name}</button>
          ))}
        </div>
        <button type="button" className="icon-btn" title="Another photo" aria-label="Another photo" onClick={() => setRun(({ round }) => ({ round: round + 1, from: 0, picked: false }))}>
          <RefreshCw size={17} />
        </button>
      </div>
    </div>
  );
}

const Portrait = ({ sitter }: { sitter: (typeof SITTERS)[number] }) => <svg viewBox="0 0 350 450"><IdPhoto sitter={sitter} /></svg>;
