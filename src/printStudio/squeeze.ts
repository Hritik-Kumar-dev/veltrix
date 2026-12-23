/**
 * Makes a finished layout shorter. The last page is cut a little lower than its pictures reach, which
 * pushes some of them into others, and those are then moved about until nothing overlaps. Pairs that
 * keep getting in each other's way count for more and more, which gets the search out of dead ends.
 */

import type { BitGrid } from './bitGrid.ts';
import { sharedCells } from './pose.ts';
import type { Pose } from './pose.ts';

export interface Spot {
  id: string;
  sheet: number;
  pose: Pose;
  /** Top-left cell. */
  x: number;
  y: number;
}

interface Job {
  spots: Spot[];
  /** Paper that is taken from the start, per page, with the gap around it. */
  sheets: BitGrid[];
  margin: number;
  posesOf: (id: string) => Pose[];
  random: () => number;
  deadline: number;
  /** The first pages are saved paper: they never get dropped or shortened. */
  fixed: number;
}

interface Tried {
  spot: Spot;
  sum: number;
}

/** Rounds without progress before giving up on a length. */
const MISSES = 100;
/** Places looked at per move: all over the paper, and close to where the picture is. */
const ANYWHERE = 24;
const NEAR_BY = 10;
/** How many of them get refined. */
const KEEP = 3;
/** Share of tries at an angle that is not a quarter turn. */
const TILTED = 0.2;
const STEPS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]];

export function squeeze({ spots: start, sheets, margin, posesOf, random, deadline, fixed }: Job): Spot[] {
  const count = start.length;
  const poses = start.map(({ id }) => posesOf(id));
  const weights = new Float64Array(count * count);
  let best = start;
  let now: Spot[] = [];
  /** Lowest cell that may be used, per page. */
  let floors: number[] = [];
  const pick = (n: number) => Math.floor(random() * n);
  const bottomOf = (spots: Spot[], sheet: number) =>
    spots.reduce((low, p) => (p.sheet === sheet ? Math.max(low, p.y + p.pose.shape.height) : low), 0);

  /** Weighted overlap of picture `i` if it lay there. Stops counting once it is worse than `limit`. */
  const cost = (i: number, sheet: number, pose: Pose, x: number, y: number, limit = Infinity): number => {
    let sum = sharedCells(sheets[sheet], 0, 0, pose, x, y) * 4;
    for (let j = 0; j < count && sum < limit; j++) {
      const other = now[j];
      if (j === i || other.sheet !== sheet) continue;
      const cells = sharedCells(other.pose.grown, other.x - other.pose.pad, other.y - other.pose.pad, pose, x, y);
      if (cells) sum += (2 + Math.sqrt(cells)) * weights[i * count + j];
    }
    return sum;
  };
  const room = (sheet: number, pose: Pose) => ({
    x: sheets[sheet].width - margin * 2 - pose.shape.width, y: floors[sheet] - margin - pose.shape.height,
  });

  /** Mostly a quarter turn: tilting only pays off now and then. */
  const pickPose = (i: number): Pose => {
    const all = poses[i];
    return all.length > 4 && random() < TILTED ? all[4 + pick(all.length - 4)] : all[pick(Math.min(4, all.length))];
  };

  /** Move one picture to the best place found: the best few of many random ones, each then slid to its best spot near by. */
  const relocate = (i: number): number => {
    const from = now[i];
    let found = { spot: from, sum: cost(i, from.sheet, from.pose, from.x, from.y) };
    const at = (sheet: number, pose: Pose, x: number, y: number, limit: number): Tried | null => {
      const free = room(sheet, pose);
      if (free.x < 0 || free.y < 0) return null;
      const px = Math.min(margin + free.x, Math.max(margin, Math.round(x)));
      const py = Math.min(margin + free.y, Math.max(margin, Math.round(y)));
      return { spot: { ...from, sheet, pose, x: px, y: py }, sum: cost(i, sheet, pose, px, py, limit) };
    };
    const top: Tried[] = [found];
    const keep = (tried: Tried | null) => {
      if (!tried || (top.length === KEEP && tried.sum >= top[KEEP - 1].sum)) return;
      top.push(tried);
      top.sort((p, q) => p.sum - q.sum);
      if (top.length > KEEP) top.pop();
    };
    for (let n = 0; n < ANYWHERE; n++) {
      const sheet = pick(floors.length);
      const pose = pickPose(i);
      const free = room(sheet, pose);
      keep(at(sheet, pose, margin + random() * free.x, margin + random() * free.y, top[top.length - 1].sum + (top.length < KEEP ? Infinity : 0)));
    }
    for (let n = 0; n < NEAR_BY; n++) {
      // Around the same middle, perhaps at another angle.
      const pose = random() < 0.5 ? from.pose : pickPose(i);
      keep(at(from.sheet, pose, from.x + from.pose.cx - pose.cx + (random() - 0.5) * 24, from.y + from.pose.cy - pose.cy + (random() - 0.5) * 24, top[top.length - 1].sum + (top.length < KEEP ? Infinity : 0)));
    }
    for (let candidate of top) {
      for (let step = 8; step >= 1 && candidate.sum > 0;) {
        const { sheet, pose, x, y } = candidate.spot;
        const before = candidate.sum;
        for (const [dx, dy] of STEPS) {
          const next = at(sheet, pose, x + dx * step, y + dy * step, candidate.sum);
          if (next && next.sum < candidate.sum) candidate = next;
        }
        if (candidate.sum >= before) step >>= 1;
      }
      if (candidate.sum < found.sum || (candidate.sum === found.sum && random() < 0.3)) found = candidate;
      if (found.sum === 0) break;
    }
    now[i] = found.spot;
    return found.sum;
  };

  const overlapping = (): number[] => {
    const all: number[] = [];
    for (let i = 0; i < count; i++) if (cost(i, now[i].sheet, now[i].pose, now[i].x, now[i].y, 1e-9) > 0) all.push(i);
    return all;
  };

  /** Try to get everything into the pages and heights given by `floors`. */
  const settle = (until: number): boolean => {
    weights.fill(1);
    for (let i = 0; i < count; i++) {
      const { sheet, pose, y } = now[i];
      if (sheet < floors.length && y + pose.shape.height <= floors[sheet]) continue;
      // It sticks out a little: push it back in. Only when that cannot work does it start over somewhere else.
      if (sheet < floors.length && room(sheet, pose).y >= 0) {
        now[i] = { ...now[i], y: floors[sheet] - pose.shape.height };
        continue;
      }
      for (let n = 0; n < 60; n++) {
        const at = pick(floors.length);
        const turned = poses[i][pick(poses[i].length)];
        const free = room(at, turned);
        if (free.x < 0 || free.y < 0) continue;
        now[i] = { ...now[i], sheet: at, pose: turned, x: margin + pick(free.x + 1), y: margin + pick(free.y + 1) };
        break;
      }
      if (now[i].sheet >= floors.length || now[i].y + now[i].pose.shape.height > floors[now[i].sheet]) return false;
    }
    let fewest = Infinity;
    for (let missed = 0; missed < MISSES;) {
      const clashes = overlapping();
      if (!clashes.length) return true;
      if (performance.now() > until) return false;
      if (clashes.length < fewest) { fewest = clashes.length; missed = 0; } else missed++;
      for (let n = clashes.length - 1; n > 0; n--) {
        const k = pick(n + 1);
        [clashes[n], clashes[k]] = [clashes[k], clashes[n]];
      }
      for (const i of clashes) if (relocate(i) > 0) {
        const a = now[i];
        for (let j = 0; j < count; j++) {
          const b = now[j];
          if (j === i || b.sheet !== a.sheet) continue;
          if (sharedCells(b.pose.grown, b.x - b.pose.pad, b.y - b.pose.pad, a.pose, a.x, a.y)) {
            weights[i * count + j] *= 1.25;
            weights[j * count + i] = weights[i * count + j];
          }
        }
      }
    }
    return false;
  };

  const full = sheets.map((sheet) => sheet.height - margin);
  let step = 8;
  let triedPages = 0;
  let failed = 0;
  while (performance.now() < deadline) {
    const pages = Math.max(...best.map((p) => p.sheet)) + 1;
    now = best.map((p) => ({ ...p }));
    const bottom = bottomOf(best, pages - 1);
    const smallest = Math.min(...poses.map((all) => Math.min(...all.map((pose) => pose.shape.height))));
    const target = bottom - step;
    // One page fewer saves the most: try that first, and again when the last page is nearly empty.
    const drop = pages - 1 > fixed && pages > 1 && (triedPages !== pages || target - margin < smallest);
    if (pages <= fixed) break;
    if (drop) {
      triedPages = pages;
      floors = full.slice(0, pages - 1);
    } else {
      if (target - margin < smallest) break;
      floors = full.slice(0, pages);
      floors[pages - 1] = target;
    }
    if (failed > 1 && !drop && count > 2) {
      // Stuck: let two pictures change places.
      const i = pick(count);
      const j = pick(count);
      const [a, b] = [now[i], now[j]];
      const swap = (p: Spot, q: Spot): Spot => {
        const x = Math.round(q.x + q.pose.cx - p.pose.cx);
        const free = room(q.sheet, p.pose);
        return free.x < 0 || free.y < 0 ? p : {
          ...p, sheet: q.sheet, x: Math.min(margin + free.x, Math.max(margin, x)),
          y: Math.min(margin + free.y, Math.max(margin, Math.round(q.y + q.pose.cy - p.pose.cy))),
        };
      };
      now[i] = swap(a, b);
      now[j] = swap(b, a);
    }
    const left = deadline - performance.now();
    if (settle(drop ? performance.now() + left * 0.35 : deadline)) {
      best = now;
      failed = 0;
      if (!drop) step = Math.min(16, step * 2);
    } else if (!drop) {
      failed = step === 1 ? failed + 1 : 0;
      step = Math.max(1, step >> 1);
    }
  }
  return best;
}
