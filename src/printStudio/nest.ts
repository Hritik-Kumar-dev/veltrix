/**
 * Packs picture outlines onto as little paper as possible.
 *
 * Each try places the pictures one by one in the first free spot from the top of the page. Which
 * order is best cannot be known beforehand, so many orders are tried in the time given and the one
 * that uses the fewest pages, then the shortest stretch of the last page, wins. What is left over is
 * then one clean strip.
 */

import { countCells, emptyGrid, growGrid, stamp, turnGrid } from './bitGrid.ts';
import type { BitGrid } from './bitGrid.ts';
import { makePose, shiftedShape } from './pose.ts';
import type { Pose } from './pose.ts';
import { squeeze } from './squeeze.ts';
import type { Spot } from './squeeze.ts';

export interface NestItem {
  id: string;
  /** True size in mm, before turning. */
  width: number;
  height: number;
  /** Cells of ceil(width) × ceil(height) that the picture covers. Items of one look share one grid. */
  outline: BitGrid;
  /**
   * The outline at angles between 0 and 90 degrees, each with the picture's centre in the middle of
   * its cells. Used, with their quarter turns, when pictures may be turned.
   */
  angled?: { rotation: number; outline: BitGrid }[];
}

export interface NestSheet {
  width: number;
  height: number;
  /** Paper already used, the size of the page. */
  used?: BitGrid;
}

export interface NestOptions {
  /** Least distance between pictures in mm. */
  gap: number;
  /** Strip along the page edge that stays empty, in mm. */
  margin: number;
  /** Pictures may be turned. */
  turn: boolean;
  /** How long to look for something better. */
  budgetMs: number;
  /** Another seed tries other orders, for searching in several workers at once. */
  seed?: number;
}

export interface Placement {
  id: string;
  /** Index into the given sheets, or beyond them for new pages. */
  sheet: number;
  /** Centre of the picture on the page, in mm. */
  cx: number;
  cy: number;
  rotation: number;
}

export interface NestResult {
  placements: Placement[];
  /** Pictures too large for an empty page. */
  tooLarge: string[];
  /** Orders tried. */
  tries: number;
  /** What to compare results by, most important first. Less is better. */
  score: [pages: number, used: number, rest: number];
}

interface Kind {
  area: number;
  long: number;
  poses: Pose[];
}

function overlaps(page: BitGrid, pose: Pose, x: number, y: number): boolean {
  const { words, stride } = shiftedShape(pose, x & 31);
  const first = x >> 5;
  for (const row of pose.rows) {
    const at = (y + row) * page.stride + first;
    const from = row * stride;
    for (let i = 0; i < stride; i++) if (page.words[at + i] & words[from + i]) return true;
  }
  return false;
}

class Page {
  readonly grid: BitGrid;
  /** Lowest row in use by this run. */
  bottom = 0;
  /** Everything before this position is known to be taken, per pose: paper only ever fills up. */
  private readonly from = new Map<number, number>();
  private readonly margin: number;

  constructor(start: BitGrid, margin: number) {
    this.grid = { ...start, words: start.words.slice() };
    this.margin = margin;
  }

  find(pose: Pose): { x: number; y: number } | null {
    const { shape, key } = pose;
    const { margin } = this;
    const lastX = this.grid.width - margin - shape.width;
    const lastY = this.grid.height - margin - shape.height;
    if (lastX < margin || lastY < margin) return null;
    const span = lastX - margin + 1;
    const end = span * (lastY - margin + 1);
    for (let at = this.from.get(key) ?? 0; at < end; at++) {
      const x = margin + (at % span);
      const y = margin + Math.floor(at / span);
      if (!overlaps(this.grid, pose, x, y)) {
        this.from.set(key, at);
        return { x, y };
      }
    }
    this.from.set(key, end);
    return null;
  }

  place(pose: Pose, x: number, y: number): void {
    stamp(this.grid, pose.grown, x - pose.pad, y - pose.pad);
    this.bottom = Math.max(this.bottom, y + pose.shape.height);
  }
}

/** A picture's turn in line, and the one pose it must take, or null to take whichever fits best. */
interface Turn {
  item: NestItem;
  pose: number | null;
}

/** Small repeatable random source, so that the same pictures always give the same page. */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeKinds(items: NestItem[], { gap, turn }: NestOptions): Map<string, Kind> {
  const kinds = new Map<BitGrid, Map<string, Kind>>();
  const byItem = new Map<string, Kind>();
  let key = 0;
  const poseOf = (shape: BitGrid, rotation: number, cx: number, cy: number) => makePose(key++, shape, rotation, cx, cy, gap);
  for (const { id, width, height, outline, angled = [] } of items) {
    const sizes = kinds.get(outline) ?? new Map<string, Kind>();
    kinds.set(outline, sizes);
    const size = `${width}x${height}`;
    let kind = sizes.get(size);
    if (!kind) {
      const { width: w, height: h } = outline;
      const centres = [[width / 2, height / 2], [h - height / 2, width / 2], [w - width / 2, h - height / 2], [height / 2, w - width / 2]];
      const quarters = turn ? [0, 1, 2, 3] : [0];
      const poses = quarters.map((q) => poseOf(turnGrid(outline, q), q * 90, centres[q][0], centres[q][1]));
      if (turn) {
        for (const tilt of angled) for (const q of quarters) {
          const shape = turnGrid(tilt.outline, q);
          poses.push(poseOf(shape, tilt.rotation + q * 90, shape.width / 2, shape.height / 2));
        }
      }
      kind = { area: countCells(outline), long: Math.max(w, h), poses };
      sizes.set(size, kind);
    }
    byItem.set(id, kind);
  }
  return byItem;
}

interface Best {
  spots: Spot[];
  pages: number;
  used: number;
  bottom: number;
  /** Finer than `bottom`: tells apart layouts of the same length. */
  rest: number;
}

export function nest(items: NestItem[], sheets: NestSheet[], blank: NestSheet, options: NestOptions): NestResult {
  // Finding a good start takes a third of the time, squeezing it the rest.
  const began = performance.now();
  const deadline = began + options.budgetMs / 3;
  const margin = Math.ceil(options.margin);
  const kinds = makeKinds(items, options);
  const start = (sheet: NestSheet): BitGrid => {
    // Part of a cell at the far edge is not paper.
    const grid = emptyGrid(Math.floor(sheet.width + 1e-6), Math.floor(sheet.height + 1e-6));
    if (sheet.used) stamp(grid, growGrid(sheet.used, options.gap), -Math.ceil(options.gap), -Math.ceil(options.gap));
    return grid;
  };
  const given = sheets.map(start);
  const empty = start(blank);

  /** Poses that an empty page can hold. */
  const fitting = new Set([...new Set(kinds.values())].flatMap((kind) =>
    kind.poses.filter((pose) => new Page(empty, margin).find(pose) !== null)));
  const canPlace = (item: NestItem) => kinds.get(item.id)!.poses.some((pose) => fitting.has(pose));
  const tooLarge = items.filter((item) => !canPlace(item)).map((item) => item.id);
  const wanted = items.filter(canPlace);

  const next = random(items.length + (options.seed ?? 0) * 7919);
  let best: Best | null = null;
  let tries = 0;

  /** One full layout. Gives up as soon as it is worse than the best so far. */
  const attempt = (order: Turn[], byBottom: boolean, straight = false) => {
    const pages = given.map((grid) => new Page(grid, margin));
    const spots: Spot[] = [];
    for (const { item, pose: only } of order) {
      const all = kinds.get(item.id)!.poses;
      // Weighing up every angle for every picture is slow: a few at a time find as good a page sooner.
      const poses = only !== null ? [all[only]] : straight || all.length <= 4 ? all.slice(0, 4)
        : [...all.slice(0, 4), ...Array.from({ length: 4 }, () => all[4 + Math.floor(next() * (all.length - 4))])];
      for (let sheet = 0; ; sheet++) {
        if (sheet === pages.length) {
          if (best && sheet + 1 > best.pages) return;
          pages.push(new Page(empty, margin));
        }
        const page = pages[sheet];
        let found: { pose: Pose; x: number; y: number; score: number } | null = null;
        for (const pose of poses) {
          const spot = page.find(pose);
          if (!spot) continue;
          const score = (byBottom ? spot.y + pose.shape.height : spot.y + pose.cy) + spot.x / 1000;
          if (!found || score < found.score) found = { pose, ...spot, score };
        }
        if (!found) continue;
        page.place(found.pose, found.x, found.y);
        // Already as long as the best, with pictures still to come.
        if (best && pages.length === best.pages && sheet === pages.length - 1 && page.bottom > best.bottom) return;
        spots.push({ id: item.id, sheet, pose: found.pose, x: found.x, y: found.y });
        break;
      }
    }
    // Sheets handed in may stay empty.
    const filled = pages.filter((page) => page.bottom > 0);
    const used = filled.length;
    const bottom = filled.at(-1)?.bottom ?? 0;
    // Between equally long pages, the one with its pictures further up is closer to getting shorter.
    const last = pages.lastIndexOf(filled.at(-1)!);
    const heights = spots.filter((p) => p.sheet === last).map((p) => p.y + p.pose.cy);
    const rest = bottom + (heights.reduce((sum, y) => sum + y, 0) / Math.max(1, heights.length)) * 0.05;
    if (!best || pages.length < best.pages || (pages.length === best.pages && (used < best.used || (used === best.used && rest < best.rest)))) {
      best = { spots, pages: pages.length, used, bottom, rest };
      bestOrder = order;
    }
  };

  const size = (item: NestItem) => kinds.get(item.id)!;
  const fits = (item: NestItem, pose: number) => fitting.has(size(item).poses[pose]);
  const inLine = (compare: (a: NestItem, b: NestItem) => number, pose: number | null = null): Turn[] =>
    [...wanted].sort(compare).map((item) => ({ item, pose: pose !== null && fits(item, pose) ? pose : null }));
  const byArea = (a: NestItem, b: NestItem) => size(b).area - size(a).area;
  let bestOrder = inLine(byArea);
  if (wanted.length) {
    const orders = [bestOrder, inLine((a, b) => size(b).long - size(a).long)];
    // Whole rows of upright or lying pictures often beat choosing for each one alone.
    if (options.turn) orders.push(inLine(byArea, 0), inLine(byArea, 1));
    for (const order of orders) for (const byBottom of [true, false]) {
      // The first layout must be finished however long it takes: there is nothing to fall back on.
      if (best && performance.now() > deadline) break;
      attempt(order, byBottom, true);
      tries++;
    }
    while (wanted.length > 1 && performance.now() < deadline) {
      // Mostly small changes to the best order so far, now and then a fresh start.
      let order: Turn[];
      if (next() < 0.25) {
        const keys = new Map(wanted.map((item) => [item, size(item).area * (0.6 + next() * 0.8)]));
        order = inLine((a, b) => keys.get(b)! - keys.get(a)!);
      } else {
        order = [...bestOrder];
        for (let n = 1 + Math.floor(next() * 3); n > 0; n--) {
          const [moved] = order.splice(Math.floor(next() * order.length), 1);
          let { pose } = moved;
          if (options.turn && next() < 0.4) {
            const wish = Math.floor(next() * (size(moved.item).poses.length + 1));
            pose = wish < size(moved.item).poses.length && fits(moved.item, wish) ? wish : null;
          }
          order.splice(Math.floor(next() * (order.length + 1)), 0, { item: moved.item, pose });
        }
      }
      attempt(order, next() < 0.6);
      tries++;
    }
  }
  const found = best as Best | null;
  if (!found) return { placements: [], tooLarge, tries, score: [0, 0, 0] };
  const filled = found.pages > given.length || !given.length;
  const spots = filled && wanted.length > 1 ? squeeze({
    spots: found.spots, sheets: Array.from({ length: found.pages }, (_, i) => given[i] ?? empty), margin,
    posesOf: (id) => kinds.get(id)!.poses.filter((pose) => fitting.has(pose)), random: next, deadline: began + options.budgetMs, fixed: given.length,
  }) : found.spots;
  const pages = Math.max(...spots.map((p) => p.sheet)) + 1;
  const last = spots.filter((p) => p.sheet === pages - 1);
  return {
    tooLarge, tries,
    placements: spots.map(({ id, sheet, pose, x, y }) => ({ id, sheet, rotation: pose.rotation, cx: x + pose.cx, cy: y + pose.cy })),
    score: [pages, new Set(spots.map((p) => p.sheet)).size, Math.max(...last.map((p) => p.y + p.pose.shape.height))],
  };
}
