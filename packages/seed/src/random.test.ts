import { describe, expect, it } from 'vitest';
import { createRng } from './random';

const take = (seed: number, n: number) => {
  const rng = createRng(seed);
  return Array.from({ length: n }, () => rng.next());
};

describe('createRng', () => {
  it('gives the same sequence for the same seed', () => {
    expect(take(42, 50)).toEqual(take(42, 50));
  });

  it('gives a different sequence for a different seed', () => {
    expect(take(42, 50)).not.toEqual(take(43, 50));
  });

  it('keeps next() in [0, 1)', () => {
    for (const x of take(7, 10_000)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('keeps int() within both inclusive bounds and reaches each end', () => {
    const rng = createRng(1);
    const seen = new Set<number>();
    for (let i = 0; i < 2_000; i++) {
      const n = rng.int(3, 7);
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(7);
      seen.add(n);
    }
    expect([...seen].sort()).toEqual([3, 4, 5, 6, 7]);
  });

  it('keeps float() in [min, max)', () => {
    const rng = createRng(2);
    for (let i = 0; i < 2_000; i++) {
      const x = rng.float(0.85, 1.25);
      expect(x).toBeGreaterThanOrEqual(0.85);
      expect(x).toBeLessThan(1.25);
    }
  });

  it('handles chance() at 0 and 1', () => {
    const rng = createRng(3);
    for (let i = 0; i < 100; i++) {
      expect(rng.chance(0)).toBe(false);
      expect(rng.chance(1)).toBe(true);
    }
  });

  it('pick() only returns items from the list', () => {
    const rng = createRng(4);
    const items = ['a', 'b', 'c'] as const;
    for (let i = 0; i < 200; i++) expect(items).toContain(rng.pick(items));
  });

  it('pick() throws on an empty list', () => {
    expect(() => createRng(4).pick([])).toThrow(/out of range/);
  });

  it('weighted() never returns a zero-weight item and follows the weights', () => {
    const rng = createRng(5);
    const items = [
      { id: 'heavy', w: 9 },
      { id: 'light', w: 1 },
      { id: 'never', w: 0 },
    ];
    const counts = { heavy: 0, light: 0, never: 0 };
    for (let i = 0; i < 10_000; i++) counts[rng.weighted(items, (x) => x.w).id as keyof typeof counts]++;
    expect(counts.never).toBe(0);
    expect(counts.heavy / 10_000).toBeGreaterThan(0.85);
    expect(counts.heavy / 10_000).toBeLessThan(0.95);
  });

  it('weighted() throws when no weight is positive', () => {
    expect(() => createRng(5).weighted([1, 2], () => 0)).toThrow(/positive weight/);
    expect(() => createRng(5).weighted([], () => 1)).toThrow(/positive weight/);
  });

  it('shuffle() returns a permutation and leaves the input alone', () => {
    const input = Array.from({ length: 20 }, (_, i) => i);
    const before = [...input];
    const out = createRng(6).shuffle(input);
    expect(input).toEqual(before);
    expect(out).not.toBe(input);
    expect([...out].sort((a, b) => a - b)).toEqual(before);
    expect(out).not.toEqual(before);
  });
});
