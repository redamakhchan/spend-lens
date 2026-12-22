import { supplierKey } from '@spend-lens/shared';
import { describe, expect, it } from 'vitest';
import { CATALOG, DUPLICATE_VARIANTS } from './catalog';

/**
 * The SL-6 grouping rule against the seed's deliberate duplicate spellings. Lives here, not in
 * shared, because seed depends on shared (not the other way round).
 */
describe('supplierKey on the seed duplicates', () => {
  /** Typos and word changes no exact rule catches. If the rule changes, update this on purpose. */
  const KNOWN_MISSES = [
    'Greenleaf Cleaning Services',
    'Meridian Consluting Group',
    'Meridian Consulting Grp',
    'Harbour Hotels Group',
  ];

  it(`groups ${DUPLICATE_VARIANTS.length - KNOWN_MISSES.length} of the ${DUPLICATE_VARIANTS.length} variants with their supplier`, () => {
    const missed = DUPLICATE_VARIANTS.filter(({ name, of }) => supplierKey(name) !== supplierKey(of)).map((v) => v.name);
    expect(missed).toEqual(KNOWN_MISSES);
    expect(DUPLICATE_VARIANTS).toHaveLength(31);
  });

  it('never groups two different catalog suppliers', () => {
    const names = CATALOG.flatMap((c) => [...c.major, ...c.mid, ...c.tail]);
    const keys = new Map<string, string>();
    for (const name of names) {
      const key = supplierKey(name);
      expect(keys.get(key), `"${name}" collides with "${keys.get(key)}"`).toBeUndefined();
      keys.set(key, name);
    }
    expect(keys.size).toBe(names.length);
  });
});
