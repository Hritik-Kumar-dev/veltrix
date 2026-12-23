/** A page or a picture's outline as a grid of 1 mm cells, one bit each, so that overlaps are cheap to test. */

export interface BitGrid {
  width: number;
  height: number;
  /** 32-bit words per row. Bit 0 is the leftmost cell of a word. */
  stride: number;
  words: Uint32Array;
}

export function emptyGrid(width: number, height: number): BitGrid {
  const stride = Math.ceil(width / 32);
  return { width, height, stride, words: new Uint32Array(stride * height) };
}

export const getCell = (g: BitGrid, x: number, y: number): boolean =>
  (g.words[y * g.stride + (x >> 5)] >>> (x & 31) & 1) === 1;

export function setCell(g: BitGrid, x: number, y: number): void {
  g.words[y * g.stride + (x >> 5)] |= 1 << (x & 31);
}

/** Fill whole and part cells touched by a rectangle, in cells. Anything outside is ignored. */
export function fillRect(g: BitGrid, left: number, top: number, right: number, bottom: number): void {
  const x1 = Math.min(g.width, Math.ceil(right));
  const y1 = Math.min(g.height, Math.ceil(bottom));
  for (let y = Math.max(0, Math.floor(top)); y < y1; y++) {
    for (let x = Math.max(0, Math.floor(left)); x < x1; x++) setCell(g, x, y);
  }
}

export function gridFrom(width: number, height: number, isSet: (x: number, y: number) => boolean): BitGrid {
  const g = emptyGrid(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (isSet(x, y)) setCell(g, x, y);
  return g;
}

export function countCells(g: BitGrid): number {
  let n = 0;
  for (let word of g.words) for (; word; word &= word - 1) n++;
  return n;
}

/** Turned clockwise by quarter turns. */
export function turnGrid(g: BitGrid, quarters: number): BitGrid {
  const { width: w, height: h } = g;
  switch (quarters & 3) {
    case 1: return gridFrom(h, w, (x, y) => getCell(g, y, h - 1 - x));
    case 2: return gridFrom(w, h, (x, y) => getCell(g, w - 1 - x, h - 1 - y));
    case 3: return gridFrom(h, w, (x, y) => getCell(g, w - 1 - y, x));
    default: return g;
  }
}

/** Every cell within `radius` of a filled one. The result is `ceil(radius)` cells larger on every side. */
export function growGrid(g: BitGrid, radius: number): BitGrid {
  const pad = Math.ceil(radius);
  const out = emptyGrid(g.width + pad * 2, g.height + pad * 2);
  for (let dy = -pad; dy <= pad; dy++) {
    // Cells are squares: measure from edge to edge, not from centre to centre.
    const away = Math.max(0, Math.abs(dy) - 1);
    if (away >= radius && dy !== 0) continue;
    const reach = radius ? Math.min(pad, Math.ceil(Math.sqrt(radius * radius - away * away))) : 0;
    for (let dx = -reach; dx <= reach; dx++) stamp(out, g, pad + dx, pad + dy);
  }
  return out;
}

/** Add `shape` to `page` with its top-left cell at x, y. Parts outside the page are dropped. */
export function stamp(page: BitGrid, shape: BitGrid, x: number, y: number): void {
  const shift = ((x % 32) + 32) % 32;
  const first = Math.floor(x / 32);
  const spare = page.stride * 32 - page.width;
  for (let row = Math.max(0, -y); row < shape.height && row + y < page.height; row++) {
    const to = (row + y) * page.stride + first;
    for (let i = 0; i < shape.stride; i++) {
      const word = shape.words[row * shape.stride + i];
      if (!word) continue;
      const at = first + i;
      if (at >= 0 && at < page.stride) page.words[to + i] |= word << shift;
      if (shift && at + 1 >= 0 && at + 1 < page.stride) page.words[to + i + 1] |= word >>> (32 - shift);
    }
    // The last word may reach past the page.
    if (spare) page.words[(row + y + 1) * page.stride - 1] &= 0xffffffff >>> spare;
  }
}

/** Text form for storage. */
export function packGrid({ width, height, words }: BitGrid): string {
  const bytes = new Uint8Array(words.buffer, words.byteOffset, words.byteLength);
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return `${width}x${height}:${btoa(text)}`;
}

export function unpackGrid(packed: string): BitGrid {
  const [size, data] = packed.split(':');
  const [width, height] = size.split('x').map(Number);
  const g = emptyGrid(width, height);
  const text = atob(data);
  new Uint8Array(g.words.buffer).set(Uint8Array.from(text, (c) => c.charCodeAt(0)));
  return g;
}

/** Share of a stored sheet that is still blank, 0 to 1. */
export function freeShare(packed: string): number {
  const grid = unpackGrid(packed);
  return 1 - countCells(grid) / (grid.width * grid.height);
}
