import { describe, expect, it } from 'vitest';
import type { ImageAsset } from './core/assets.ts';
import { generateFinalName, safeFileName } from './renameUtils.ts';

const config = { prefix: '', keepOriginalName: false, startNumber: 1, padding: 3 };

describe('file names', () => {
  it('numbers from the first number, padded', () => {
    expect(generateFinalName({ name: 'x.PNG', processed: null }, 4, { ...config, startNumber: 98 })).toBe('102.png');
  });

  it('puts prefix, original name and number together', () => {
    const name = generateFinalName({ name: 'ravi.k.jpeg', processed: null }, 0, { ...config, prefix: 'class 7', keepOriginalName: true });
    expect(name).toBe('class 7_ravi.k_001.jpeg');
  });

  it('calls saved results .jpg, because that is what they are', () => {
    expect(generateFinalName({ name: 'x.png', processed: {} as ImageAsset }, 0, config)).toBe('001.jpg');
  });

  it('removes characters that break file systems and ZIP paths', () => {
    expect(safeFileName('../a:b\\c?', 'x')).toBe('_a_b_c_');
    expect(safeFileName(' .. ', 'fallback')).toBe('fallback');
  });
});
