/**
 * Finds the four straight sides of a photo or a sheet of paper in a raster.
 *
 * Pure functions with no DOM access: they run in the detection worker and in unit tests.
 *
 *   gradient -> line candidates (oriented Hough transform) -> quads scored by how much of each
 *   side lies on a real edge -> sub-pixel line fit on a sharper raster.
 */

import { insetQuad, quadArea, quadContains, quadSize } from './geometry.ts';
import type { Point, Quad } from './geometry.ts';

export interface Raster {
  width: number;
  height: number;
  /** RGBA. Alpha 0 marks pixels outside the source image. */
  data: Uint8ClampedArray;
}

export interface QuadSearchOptions {
  /** How far a side may lean from vertical or horizontal, in degrees. */
  maxLean: number;
  /** How far two opposite sides may be from parallel, in degrees. */
  maxConvergence?: number;
  /** Points the quad has to enclose. */
  contains?: Point[];
  /** Area limits in square pixels. */
  minArea: number;
  maxArea: number;
  /** Likely width / height ratios. A match breaks ties; it never rules a quad out. */
  aspects?: number[];
  /**
   * Which of several nested outlines to prefer: the outermost one, or the one nearest a typical
   * area in square pixels.
   */
  prefer: 'outermost' | { area: number };
  /** Lines where the source image itself ends, usable as a side when the subject is cut off. */
  imageEdges?: Quad;
}

export interface QuadMatch {
  quad: Quad;
  /** 0..1: how completely the four sides lie on real edges. */
  score: number;
  /** Weakest single side, 0..1. */
  weakest: number;
}

// ── Gradient ──────────────────────────────────────────────────────────────────

export interface Gradient {
  width: number;
  height: number;
  gx: Float32Array;
  gy: Float32Array;
  mag: Float32Array;
  /** Blurred colour planes, kept to compare the two sides of an edge. */
  planes: Float32Array[];
  /** 1 where the pixel and its neighbourhood are inside the source image. */
  valid: Uint8Array;
  /** Magnitude above which an edge stands out from this image's own texture and noise. */
  threshold: number;
}

function blurChannel(raster: Raster, channel: number): Float32Array {
  const { width: w, height: h, data } = raster;
  const rows = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) {
      const at = (dx: number) => data[(o + Math.min(w - 1, Math.max(0, x + dx))) * 4 + channel];
      rows[o + x] = (at(-2) + at(2) + 4 * (at(-1) + at(1)) + 6 * at(0)) / 16;
    }
  }
  for (let y = 0; y < h; y++) {
    const at = (dy: number) => Math.min(h - 1, Math.max(0, y + dy)) * w;
    const a = at(-2), b = at(-1), c = at(0), d = at(1), e = at(2);
    for (let x = 0; x < w; x++) {
      out[c + x] = (rows[a + x] + rows[e + x] + 4 * (rows[b + x] + rows[d + x]) + 6 * rows[c + x]) / 16;
    }
  }
  return out;
}

/**
 * Per pixel, the gradient of whichever colour channel changes most, so that a blue backdrop on
 * grey paper of the same brightness still produces an edge.
 */
export function computeGradient(raster: Raster): Gradient {
  const { width: w, height: h, data } = raster;
  const gx = new Float32Array(w * h);
  const gy = new Float32Array(w * h);
  const mag = new Float32Array(w * h);
  const valid = new Uint8Array(w * h);

  const margin = 3;
  for (let y = margin; y < h - margin; y++) {
    for (let x = margin; x < w - margin; x++) {
      const i = y * w + x;
      valid[i] =
        data[i * 4 + 3] === 255 &&
        data[(i - margin) * 4 + 3] === 255 && data[(i + margin) * 4 + 3] === 255 &&
        data[(i - margin * w) * 4 + 3] === 255 && data[(i + margin * w) * 4 + 3] === 255
          ? 1 : 0;
    }
  }

  const planes = [0, 1, 2].map((channel) => blurChannel(raster, channel));
  for (const s of planes) {
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (!valid[i]) continue;
        const a = s[i - w - 1], b = s[i - w], c = s[i - w + 1];
        const d = s[i - 1], f = s[i + 1];
        const g = s[i + w - 1], k = s[i + w], l = s[i + w + 1];
        const dx = (3 * (c + l - a - g) + 10 * (f - d)) / 32;
        const dy = (3 * (g + l - a - c) + 10 * (k - b)) / 32;
        const m = Math.hypot(dx, dy);
        if (m > mag[i]) {
          mag[i] = m;
          gx[i] = dx;
          gy[i] = dy;
        }
      }
    }
  }
  return { width: w, height: h, gx, gy, mag, planes, valid, threshold: edgeThreshold(mag, valid) };
}

function edgeThreshold(mag: Float32Array, valid: Uint8Array): number {
  const bins = new Uint32Array(512);
  let total = 0;
  for (let i = 0; i < mag.length; i++) {
    if (!valid[i]) continue;
    bins[Math.min(511, (mag[i] * 8) | 0)]++;
    total++;
  }
  let seen = 0;
  let median = 0;
  while (median < 511 && (seen += bins[median]) < total / 2) median++;
  return Math.min(7, Math.max(1.6, (median / 8) * 2.6));
}

// ── Line candidates ───────────────────────────────────────────────────────────

/** A line as n·(p - centre) = rho with n = (cos theta, sin theta). */
interface Line {
  nx: number;
  ny: number;
  rho: number;
  theta: number;
  /** Running totals along the line, one entry per pixel. */
  hits: Float32Array;
  /** Like `hits`, but counting only edges whose two sides differ. */
  steps: Float32Array;
  known: Float32Array;
  /** Set when the line is where the source image ends rather than a detected edge. */
  imageEdge: boolean;
}

const THETA_STEP = 0.5;
/** How far opposite sides may converge when the camera was tilted, in degrees. */
const DEFAULT_CONVERGENCE = 13;
const VOTE_SPREAD = 4;
/** Credit for a side that is the end of the image: usable, never better than a seen edge. */
const IMAGE_EDGE_SUPPORT = 0.55;

/** Candidates that get the closer, slower look. */
const SHORTLIST = 400;

type Family = 'vertical' | 'horizontal';

function findLines(
  g: Gradient, family: Family, maxLean: number, keep: number,
  accept: (rho: number) => boolean, subject?: Point[],
): Line[] {
  const { width: w, height: h, gx, gy, mag, valid, threshold } = g;
  const cx = w / 2;
  const cy = h / 2;
  const reach = Math.ceil(Math.hypot(w, h) / 2);
  const rhoBins = reach * 2 + 1;
  const base = family === 'vertical' ? 0 : 90;
  const thetaBins = Math.round((2 * maxLean) / THETA_STEP) + 1;

  const cos = new Float32Array(thetaBins);
  const sin = new Float32Array(thetaBins);
  for (let t = 0; t < thetaBins; t++) {
    const rad = ((base - maxLean + t * THETA_STEP) * Math.PI) / 180;
    cos[t] = Math.cos(rad);
    sin[t] = Math.sin(rad);
  }

  const votes = new Float32Array(thetaBins * rhoBins);
  for (let y = 3; y < h - 3; y++) {
    for (let x = 3; x < w - 3; x++) {
      const i = y * w + x;
      const m = mag[i];
      if (m < threshold || !valid[i]) continue;
      // Keep only the crest of each edge.
      const horizontalStep = Math.abs(gx[i]) >= Math.abs(gy[i]);
      const before = horizontalStep ? mag[i - 1] : mag[i - w];
      const after = horizontalStep ? mag[i + 1] : mag[i + w];
      if (m < before || m <= after) continue;

      let lean = (Math.atan2(gy[i], gx[i]) * 180) / Math.PI - base;
      lean = ((lean + 90) % 180 + 180) % 180 - 90;
      if (Math.abs(lean) > maxLean + VOTE_SPREAD) continue;

      // Cap the weight: a long faint border has to be able to beat a short bold one.
      const weight = Math.min(1, m / (threshold * 3));
      const from = Math.max(0, Math.ceil((lean - VOTE_SPREAD + maxLean) / THETA_STEP));
      const to = Math.min(thetaBins - 1, Math.floor((lean + VOTE_SPREAD + maxLean) / THETA_STEP));
      for (let t = from; t <= to; t++) {
        const rho = Math.round((x - cx) * cos[t] + (y - cy) * sin[t]);
        votes[t * rhoBins + rho + reach] += weight;
      }
    }
  }

  const peaks: { t: number; rho: number; votes: number }[] = [];
  const minVotes = Math.min(w, h) * 0.05;
  for (let t = 0; t < thetaBins; t++) {
    for (let r = 1; r < rhoBins - 1; r++) {
      const i = t * rhoBins + r;
      const v = votes[i] + 0.5 * (votes[i - 1] + votes[i + 1]);
      if (v >= minVotes && votes[i] >= votes[i - 1] && votes[i] >= votes[i + 1] && accept(r - reach)) {
        peaks.push({ t, rho: r - reach, votes: v });
      }
    }
  }
  peaks.sort((a, b) => b.votes - a.votes);

  // A side of the photo has to run past the whole subject, so with a known subject collect more
  // lines than needed and keep the ones that do. Rows of text out-vote real edges otherwise.
  const pool = subject ? keep * 4 : keep;
  const lines: Line[] = [];
  const chosen: { t: number; rho: number }[] = [];
  for (const p of peaks) {
    if (lines.length >= pool) break;
    if (chosen.some((c) => Math.abs(c.rho - p.rho) <= 3 && Math.abs(c.t - p.t) * THETA_STEP <= 4)) continue;
    chosen.push(p);
    lines.push(traceLine(g, cos[p.t], sin[p.t], p.rho, base - maxLean + p.t * THETA_STEP));
  }
  if (!subject) return lines;
  const relevance = (line: Line): number => {
    const along = subject.map((p) => position(line, p, cx, cy));
    const from = Math.min(...along);
    const to = Math.max(...along);
    return share(line, line.steps, from, to, 1) + 0.5 * share(line, line.hits, from, to, 1);
  };
  return lines
    .map((line) => ({ line, value: relevance(line) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, keep)
    .map(({ line }) => line);
}

/** Distance on either side of an edge at which its two surfaces are compared. */
const FLANK = 6;

/**
 * 1 when the surfaces either side of an edge differ, 0 when they are the same: a ruled line on a
 * form has paper on both sides, the edge of a photo does not.
 */
function contrastAcross(g: Gradient, x: number, y: number, nx: number, ny: number, peak: number): number {
  const { width: w, height: h, planes, valid } = g;
  const x1 = Math.round(x + FLANK * nx), y1 = Math.round(y + FLANK * ny);
  const x2 = Math.round(x - FLANK * nx), y2 = Math.round(y - FLANK * ny);
  if (x1 < 0 || x2 < 0 || y1 < 0 || y2 < 0 || x1 >= w || x2 >= w || y1 >= h || y2 >= h) return 0.5;
  const i = y1 * w + x1;
  const j = y2 * w + x2;
  if (!valid[i] || !valid[j]) return 0.5;
  let difference = 0;
  for (const plane of planes) difference = Math.max(difference, Math.abs(plane[i] - plane[j]));
  return Math.min(1, difference / (2.2 * peak));
}

/** Walk along a line and record where it really lies on an edge pointing the right way. */
function traceLine(g: Gradient, nx: number, ny: number, rho: number, theta: number): Line {
  const { width: w, height: h, gx, gy, mag, valid, threshold } = g;
  const reach = Math.ceil(Math.hypot(w, h) / 2);
  const hits = new Float32Array(2 * reach + 2);
  const steps = new Float32Array(2 * reach + 2);
  const known = new Float32Array(2 * reach + 2);
  const ox = w / 2 + rho * nx;
  const oy = h / 2 + rho * ny;
  for (let s = -reach; s <= reach; s++) {
    let peak = 0;
    let peakX = 0;
    let peakY = 0;
    let seen = 0;
    for (let off = -2; off <= 2; off++) {
      const x = Math.round(ox - s * ny + off * nx);
      const y = Math.round(oy + s * nx + off * ny);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      const i = y * w + x;
      if (!valid[i]) continue;
      seen = 1;
      const m = mag[i];
      if (m < threshold || Math.abs(gx[i] * nx + gy[i] * ny) < 0.88 * m) continue;
      if (m > peak) {
        peak = m;
        peakX = x;
        peakY = y;
      }
    }
    const hit = peak === 0 ? 0 : 0.7 + 0.3 * Math.min(1, peak / (threshold * 3));
    const contrast = peak === 0 ? 0 : contrastAcross(g, peakX, peakY, nx, ny, peak);
    hits[s + reach + 1] = hits[s + reach] + hit;
    steps[s + reach + 1] = steps[s + reach] + hit * contrast;
    known[s + reach + 1] = known[s + reach] + seen;
  }
  return { nx, ny, rho, theta, hits, steps, known, imageEdge: false };
}

function lineThrough(g: Gradient, a: Point, b: Point, family: Family): Line {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  let nx = -(b.y - a.y) / len;
  let ny = (b.x - a.x) / len;
  if (family === 'vertical' ? nx < 0 : ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  const rho = (a.x - g.width / 2) * nx + (a.y - g.height / 2) * ny;
  const none = new Float32Array(0);
  return {
    nx, ny, rho, theta: (Math.atan2(ny, nx) * 180) / Math.PI,
    hits: none, steps: none, known: none, imageEdge: true,
  };
}

function intersect(a: Line, b: Line, cx: number, cy: number): Point | null {
  const det = a.nx * b.ny - b.nx * a.ny;
  if (Math.abs(det) < 0.3) return null;
  return {
    x: cx + (a.rho * b.ny - b.rho * a.ny) / det,
    y: cy + (a.nx * b.rho - b.nx * a.rho) / det,
  };
}

// ── Quad scoring ──────────────────────────────────────────────────────────────

const position = (line: Line, p: Point, cx: number, cy: number): number =>
  -(p.x - cx) * line.ny + (p.y - cy) * line.nx;

/** Average of a running total between two positions along a line. */
function share(line: Line, totals: Float32Array, a: number, b: number, needed: number): number {
  const last = line.known.length - 1;
  const reach = (last - 1) / 2;
  const i = Math.max(0, Math.min(last, Math.round(Math.min(a, b)) + reach));
  const j = Math.max(0, Math.min(last, Math.round(Math.max(a, b)) + reach));
  const known = line.known[j] - line.known[i];
  return known < needed ? 0 : (totals[j] - totals[i]) / known;
}

interface Side {
  /** Share of the stretch between the two corners that lies on an edge, less any run-on. */
  support: number;
  /** Share of it that separates two different surfaces. */
  contrast: number;
}

function measureSide(line: Line, a: Point, b: Point, cx: number, cy: number): Side {
  if (line.imageEdge) return { support: IMAGE_EDGE_SUPPORT, contrast: IMAGE_EDGE_SUPPORT };
  const from = Math.min(position(line, a, cx, cy), position(line, b, cx, cy));
  const to = Math.max(position(line, a, cx, cy), position(line, b, cx, cy));
  const len = to - from;
  const needed = len * 0.35;
  const inside = share(line, line.hits, from + 2, to - 2, needed);
  const contrast = share(line, line.steps, from + 2, to - 2, needed);
  // The edge of a print stops at its corners; a table rule or a sheet edge carries on.
  const tail = Math.max(6, len * 0.18);
  const runOn = (share(line, line.hits, from - tail, from - 5, 3) + share(line, line.hits, to + 5, to + tail, 3)) / 2;
  return { support: Math.max(0, inside - 0.22 * runOn), contrast };
}

/**
 * Evidence that some side was drawn too early: the two sides it joins both carry on past it, still
 * separating photo from paper. A shirt stripe or a plait can look like an edge; this tells them apart.
 */
function cutShort({ quad, lines }: Candidate, cx: number, cy: number): number {
  let worst = 0;
  for (let i = 0; i < 4; i++) {
    const before = lines[(i + 3) % 4];
    const after = lines[(i + 1) % 4];
    if (lines[i].imageEdge || before.imageEdge || after.imageEdge) continue;
    const beyond = (line: Line, corner: Point, opposite: Point): number => {
      const p = position(line, corner, cx, cy);
      const q = position(line, opposite, cx, cy);
      const away = Math.sign(p - q);
      const len = Math.abs(p - q);
      return share(line, line.steps, p + away * 5, p + away * Math.max(10, len * 0.14), 4);
    };
    const a = beyond(before, quad[i], quad[(i + 3) % 4]);
    const b = beyond(after, quad[(i + 1) % 4], quad[(i + 2) % 4]);
    worst = Math.max(worst, 0.5 * Math.min(a, b) + 0.25 * (a + b));
  }
  return worst;
}

export interface Candidate {
  quad: Quad;
  /** Top, right, bottom, left. */
  lines: [Line, Line, Line, Line];
  score: number;
  weakest: number;
  rank: number;
}

/**
 * How strongly some line inside the quad looks like the subject's real edge: it runs right across,
 * separates two surfaces, and the quad's own sides fade out beyond it. Catches outlines that
 * swallowed a caption box, a printed frame or a photo's white margin.
 */
function crossedBy({ quad, lines }: Candidate, inner: Line[], cx: number, cy: number): number {
  let worst = 0;
  for (const line of inner) {
    if (line.imageEdge || lines.includes(line)) continue;
    const upright = Math.abs(line.nx) > Math.abs(line.ny);
    // The two sides this line would have to join, and the pair it would run alongside.
    const [first, second, near, far] = upright
      ? [lines[0], lines[2], lines[3], lines[1]]
      : [lines[3], lines[1], lines[0], lines[2]];
    const a = intersect(first, line, cx, cy);
    const b = intersect(second, line, cx, cy);
    if (!a || !b) continue;
    const span = Math.abs(far.rho - near.rho);
    const depth = Math.min(line.rho - near.rho, far.rho - line.rho);
    if (depth < Math.max(3, span * 0.012) || !quadContains(quad, a, 2) || !quadContains(quad, b, 2)) continue;

    const s1 = position(line, a, cx, cy);
    const s2 = position(line, b, cx, cy);
    const across = share(line, line.steps, s1, s2, Math.abs(s2 - s1) * 0.5);
    if (across < 0.45) continue;

    // Beyond the line, towards the closer end, do the adjoining sides still separate anything?
    const closerIsNear = line.rho - near.rho < far.rho - line.rho;
    const ends = upright
      ? closerIsNear ? [quad[0], quad[3]] : [quad[1], quad[2]]
      : closerIsNear ? [quad[0], quad[1]] : [quad[3], quad[2]];
    const beyond = [first, second].map((side, k) => {
      if (side.imageEdge) return 0.5;
      const p = position(side, k === 0 ? a : b, cx, cy);
      const q = position(side, ends[k], cx, cy);
      return share(side, side.steps, p, q, 1);
    });
    // One of the two can vanish, as a white shirt does against a white margin, so trust the clearer.
    const carriesOn = 0.8 * Math.max(beyond[0], beyond[1]) + 0.2 * Math.min(beyond[0], beyond[1]);
    worst = Math.max(worst, across * (1 - Math.min(1, carriesOn)));
  }
  return worst;
}

/** Free within half to twice the usual size or so, then rising steeply. */
function unlikelySize(area: number, usual: number): number {
  const excess = Math.max(0, Math.abs(Math.log(area / usual)) - 0.45);
  return 0.1 * excess + 0.35 * excess * excess;
}

/** How far a proportion lies beyond the narrowest and widest of the known formats. */
function outsideRange(value: number, targets: number[]): number {
  return Math.max(0, Math.log(value / Math.max(...targets)) - 0.05, Math.log(Math.min(...targets) / value));
}

function closeness(value: number, targets: number[]): number {
  let best = 0;
  for (const t of targets) best = Math.max(best, 1 - Math.abs(Math.log(value / t)) / 0.12);
  return best;
}

/** The best quad in the raster, or null when nothing has four believable sides. */
export function findQuad(raster: Raster, options: QuadSearchOptions): QuadMatch | null {
  const best = rankQuads(computeGradient(raster), options)[0];
  return best ? { quad: best.quad, score: best.score, weakest: best.weakest } : null;
}

/** Every plausible quad that got a close look, best first. */
export function rankQuads(g: Gradient, options: QuadSearchOptions): Candidate[] {
  const { maxLean, maxConvergence = DEFAULT_CONVERGENCE, contains, minArea, maxArea, aspects, prefer, imageEdges } = options;
  const cx = g.width / 2;
  const cy = g.height / 2;

  // With a known subject, each side can only be on its own side of it.
  let left: Line[], right: Line[], top: Line[], bottom: Line[];
  if (contains?.length) {
    const midX = contains.reduce((s, p) => s + p.x, 0) / contains.length - cx;
    const midY = contains.reduce((s, p) => s + p.y, 0) / contains.length - cy;
    left = findLines(g, 'vertical', maxLean, 16, (r) => r < midX, contains);
    right = findLines(g, 'vertical', maxLean, 16, (r) => r > midX, contains);
    top = findLines(g, 'horizontal', maxLean, 16, (r) => r < midY, contains);
    bottom = findLines(g, 'horizontal', maxLean, 16, (r) => r > midY, contains);
  } else {
    left = right = findLines(g, 'vertical', maxLean, 26, () => true);
    top = bottom = findLines(g, 'horizontal', maxLean, 26, () => true);
  }
  if (imageEdges) {
    const [tl, tr, br, bl] = imageEdges;
    top = [...top, lineThrough(g, tl, tr, 'horizontal')];
    right = [...right, lineThrough(g, tr, br, 'vertical')];
    bottom = [...bottom, lineThrough(g, br, bl, 'horizontal')];
    left = [...left, lineThrough(g, bl, tl, 'vertical')];
  }

  const candidates: Candidate[] = [];
  for (const l of left) {
    for (const r of right) {
      if (r.rho - l.rho < 12 || Math.abs(l.theta - r.theta) > maxConvergence) continue;
      for (const t of top) {
        const tl = intersect(l, t, cx, cy);
        const tr = intersect(r, t, cx, cy);
        if (!tl || !tr) continue;
        for (const b of bottom) {
          if (b.rho - t.rho < 12 || Math.abs(t.theta - b.theta) > maxConvergence) continue;
          if ([l, r, t, b].filter((side) => side.imageEdge).length > 2) continue;
          const br = intersect(r, b, cx, cy);
          const bl = intersect(l, b, cx, cy);
          if (!br || !bl) continue;
          const quad: Quad = [tl, tr, br, bl];
          const area = quadArea(quad);
          if (area < minArea || area > maxArea) continue;
          if (contains && !contains.every((p) => quadContains(quad, p, 2))) continue;

          const lines: Candidate['lines'] = [t, r, b, l];
          const sides = lines.map((line, i) => measureSide(line, quad[i], quad[(i + 1) % 4], cx, cy));
          const weakest = Math.min(...sides.map((side) => side.support));
          const mean = sides.reduce((sum, side) => sum + side.support, 0) / 4;
          const contrast = sides.reduce((sum, side) => sum + side.contrast, 0) / 4;
          const score = 0.6 * mean + 0.4 * weakest;
          if (score < 0.3) continue;

          const square = Math.abs(90 - Math.abs(l.theta - t.theta)) + Math.abs(90 - Math.abs(r.theta - b.theta));
          const parallel = Math.abs(l.theta - r.theta) + Math.abs(t.theta - b.theta);
          const { width, height } = quadSize(quad);
          const rank =
            score
            + 0.18 * contrast
            - 0.006 * square - 0.006 * parallel
            + (aspects ? 0.07 * closeness(width / height, aspects) - 0.6 * outsideRange(width / height, aspects) : 0)
            + (prefer === 'outermost'
              ? 0.12 * Math.sqrt(area / maxArea)
              : -unlikelySize(area, prefer.area));
          candidates.push({ quad, lines, score, weakest, rank });
        }
      }
    }
  }
  candidates.sort((a, b) => b.rank - a.rank);
  const shortlist = candidates.slice(0, SHORTLIST);
  if (prefer !== 'outermost') {
    const inner = [...left, ...right, ...top, ...bottom];
    for (const c of shortlist) c.rank -= 0.35 * crossedBy(c, inner, cx, cy) + 0.3 * cutShort(c, cx, cy);
  }
  return shortlist.sort((a, b) => b.rank - a.rank);
}

// ── Sub-pixel refinement ──────────────────────────────────────────────────────

const SAMPLES = 96;
/** How much more a line at the inner end of the reach counts than one at the estimate. */
const INWARD = 0.3;

/**
 * Slide each side of an approximate quad onto the exact edge.
 * `reach` is how far, in pixels of this raster, the true edge may be from the estimate.
 */
export function refineQuad(raster: Raster, quad: Quad, reach: number): Quad {
  const g = computeGradient(raster);
  const { width: w, height: h, gx, gy, valid } = g;

  const slope = (x: number, y: number, nx: number, ny: number): number => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    if (x0 < 1 || y0 < 1 || x0 >= w - 2 || y0 >= h - 2) return 0;
    const i = y0 * w + x0;
    if (!valid[i]) return 0;
    const fx = x - x0;
    const fy = y - y0;
    const at = (j: number) => Math.abs(gx[j] * nx + gy[j] * ny);
    return (at(i) * (1 - fx) + at(i + 1) * fx) * (1 - fy) + (at(i + w) * (1 - fx) + at(i + w + 1) * fx) * fy;
  };

  const lines = quad.map((a, side) => {
    const b = quad[(side + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const dx = (b.x - a.x) / len;
    const dy = (b.y - a.y) / len;
    const nx = -dy;
    const ny = dx;

    // Keep every edge near the estimate, not just the strongest: along one side the photo's own edge
    // can be faint where its shadow or a printed line next to it is strong.
    const samples: Sample[] = [];
    const steps = Math.round(reach * 4) + 1;
    for (let k = 0; k < SAMPLES; k++) {
      const s = len * (0.05 + (0.9 * k) / (SAMPLES - 1));
      const px = a.x + dx * s;
      const py = a.y + dy * s;
      const at = Array.from({ length: steps }, (_, i) => {
        const off = i * 0.5 - reach;
        return slope(px + nx * off, py + ny * off, nx, ny);
      });
      const edges: Edge[] = [];
      for (let i = 0; i < steps; i++) {
        const [before, here, after] = [at[i - 1] ?? 0, at[i], at[i + 1] ?? 0];
        if (here < g.threshold || here < before || here <= after) continue;
        const curve = before - 2 * here + after;
        const shift = curve < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (before - after)) / curve)) * 0.5 : 0;
        edges.push({ off: i * 0.5 - reach + shift, weight: Math.min(1, here / (g.threshold * 3)) });
      }
      if (edges.length) samples.push({ s, edges: edges.sort((e, f) => f.weight - e.weight).slice(0, 4) });
    }

    const fit = fitOffsets(samples, len, reach);
    // off(s) = m*s + c, expressed again as a line through two points.
    const p = { x: a.x + nx * fit.c, y: a.y + ny * fit.c };
    const end = fit.m * len + fit.c;
    return { p, q: { x: b.x + nx * end, y: b.y + ny * end } };
  });

  const corners = lines.map((line, i) => {
    const previous = lines[(i + 3) % 4];
    return meet(previous.p, previous.q, line.p, line.q) ?? quad[i];
  });
  const limit = reach * 2.5;
  const refined = corners.map((c, i) =>
    Math.hypot(c.x - quad[i].x, c.y - quad[i].y) > limit ? quad[i] : c,
  );
  return refined as Quad;
}

interface Edge {
  off: number;
  weight: number;
}
interface Sample {
  s: number;
  edges: Edge[];
}

/** Robust straight-line fit: the line that explains most of the side, then weighted least squares on it. */
function fitOffsets(samples: Sample[], len: number, reach: number): { m: number; c: number } {
  const unchanged = { m: 0, c: 0 };
  if (samples.length < SAMPLES * 0.2) return unchanged;
  const tolerance = Math.max(0.8, reach * 0.14);

  /** The edge of this sample that suits the line best, and how well it does. */
  const support = ({ s, edges }: Sample, m: number, c: number): { edge: Edge; fit: number } | null => {
    let found: { edge: Edge; fit: number } | null = null;
    for (const edge of edges) {
      const e = (edge.off - m * s - c) / tolerance;
      const fit = 1 - e * e;
      if (fit > 0 && (!found || edge.weight * fit > found.edge.weight * found.fit)) found = { edge, fit };
    }
    return found;
  };

  let best = unchanged;
  let bestScore = 0;
  for (let i = 0; i < samples.length; i += 3) {
    for (let j = i + 12; j < samples.length; j += 4) {
      for (const from of samples[i].edges.slice(0, 2)) {
        for (const to of samples[j].edges.slice(0, 2)) {
          const m = (to.off - from.off) / (samples[j].s - samples[i].s);
          // From one end of the reach to the other is as far as a side can lean from the estimate.
          if (Math.abs(m * len) > reach * 2) continue;
          const c = from.off - m * samples[i].s;
          let score = 0;
          for (const sample of samples) {
            const hit = support(sample, m, c);
            // Mostly how much of the side is covered; strength only settles near ties.
            if (hit) score += hit.fit * (0.5 + 0.5 * hit.edge.weight);
          }
          // Printed boxes and shadows run alongside a photo on the outside, so of two good lines the
          // inner one is the photo.
          score *= 1 + (INWARD * (m * len * 0.5 + c)) / reach;
          if (score > bestScore) {
            bestScore = score;
            best = { m, c };
          }
        }
      }
    }
  }
  for (let pass = 0; pass < 4; pass++) {
    let sw = 0, ss = 0, so = 0, sss = 0, sso = 0;
    for (const sample of samples) {
      const hit = support(sample, best.m, best.c);
      if (!hit) continue;
      const { s } = sample;
      const { off, weight } = hit.edge;
      const wgt = weight * hit.fit ** 2;
      sw += wgt; ss += wgt * s; so += wgt * off; sss += wgt * s * s; sso += wgt * s * off;
    }
    const det = sw * sss - ss * ss;
    if (sw < 2 || Math.abs(det) < 1e-6) break;
    best = { m: (sw * sso - ss * so) / det, c: (sss * so - ss * sso) / det };
  }
  return best;
}

function meet(a: Point, b: Point, c: Point, d: Point): Point | null {
  const det = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (Math.abs(det) < 1e-6) return null;
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / det;
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

/** Step just inside the detected border so no sliver of the background survives the crop. */
export function trimBorder(quad: Quad, pixels: number): Quad {
  const { width, height } = quadSize(quad);
  return insetQuad(quad, Math.min(pixels, Math.min(width, height) * 0.02));
}
