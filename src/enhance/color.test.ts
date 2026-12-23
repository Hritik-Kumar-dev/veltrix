import { describe, expect, it } from 'vitest';
import { AUTO_COLOR, NO_COLOR, blur, correct, isNeutral, measureLevels } from './color';
import type { Pixels } from './color';

const make = (width: number, height: number, at: (x: number, y: number) => number[]): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...at(x, y), 255], (y * width + x) * 4);
  return { width, height, data };
};
const copy = (p: Pixels): Pixels => ({ ...p, data: p.data.slice() });

describe('colour correction', () => {
  it('changes nothing when nothing is set', () => {
    const p = make(64, 64, (x, y) => [x * 4, y * 4, 128]);
    const before = p.data.slice();
    correct(p, NO_COLOR);
    expect(p.data).toEqual(before);
    expect(isNeutral(NO_COLOR) && !isNeutral(AUTO_COLOR)).toBe(true);
  });

  it('stretches a dull picture and leaves a good one nearly alone', () => {
    const dull = make(100, 100, (x, y) => Array(3).fill(80 + ((x + y) / 198) * 70));
    correct(dull, { ...NO_COLOR, auto: true });
    const greens = dull.data.filter((_, i) => i % 4 === 1);
    expect(Math.min(...greens)).toBeLessThan(40);
    expect(Math.max(...greens)).toBeGreaterThan(200);
    const good = make(100, 100, (x, y) => Array(3).fill(((x + y) / 198) * 255));
    const before = copy(good);
    correct(good, { ...NO_COLOR, auto: true });
    expect(Math.max(...good.data.map((v, i) => Math.abs(v - before.data[i])))).toBeLessThan(14);
  });

  it('reduces a yellow cast', () => {
    const p = make(100, 100, (x, y) => { const v = 20 + ((x + y) / 198) * 225; return [v, v * 0.97, v * 0.88]; });
    correct(p, { ...NO_COLOR, auto: true });
    const i = (95 * 100 + 95) * 4;
    expect(p.data[i] - p.data[i + 2]).toBeLessThan(18);
  });

  it('does not blow up a picture of one flat colour', () => {
    const p = make(40, 40, () => [180, 60, 60]);
    correct(p, AUTO_COLOR);
    expect(p.data[0]).toBeGreaterThan(p.data[1] + 60);
    expect(measureLevels(make(4, 4, () => [0, 0, 0])).gamma).toBeGreaterThan(0.5);
  });

  it('sharpens an edge without touching flat areas', () => {
    const p = make(60, 60, (x) => Array(3).fill(Math.max(60, Math.min(180, 60 + (x - 26) * 20))));
    correct(p, { ...NO_COLOR, sharpen: 60 }, undefined, 2);
    const row = (x: number) => p.data[(30 * 60 + x) * 4];
    expect(row(28)).toBeLessThan(100);
    expect(row(5)).toBe(60);
    expect(row(55)).toBe(180);
  });

  it('blurs without shifting brightness', () => {
    const out = blur(Float32Array.from({ length: 400 }, () => 7), 20, 20, 3);
    expect(Math.min(...out)).toBeCloseTo(7, 4);
    expect(Math.max(...out)).toBeCloseTo(7, 4);
  });
});
