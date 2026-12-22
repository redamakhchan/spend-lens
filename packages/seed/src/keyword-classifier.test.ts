import { classifyByKeywords, confidenceLabel } from '@spend-lens/shared';
import { describe, expect, it } from 'vitest';
import { CATALOG } from './catalog';
import { generateInvoiceLines } from './generate';

/**
 * The SL-8 keyword classifier against the seed. The answer key: every catalog item belongs to
 * its catalog category, and the seed's uncategorized lines are catalog items with the category
 * removed. Lives here, not in shared, because seed depends on shared.
 *
 * The keyword list was written knowing this catalog, so these numbers overstate how it does on
 * other data. They guard against a change to the list or the scoring breaking it.
 */
describe('keyword classifier on the seed', () => {
  const ITEMS = CATALOG.flatMap((c) => c.items.map((item) => ({ description: item.description, category: c.category })));

  it('the catalog has 80 descriptions in 10 categories, each in one category', () => {
    expect(ITEMS).toHaveLength(80);
    expect(new Set(ITEMS.map((i) => i.description)).size).toBe(80);
  });

  it('suggests a category for every catalog description, and the right one for at least 90%', () => {
    const results = ITEMS.map((item) => ({ ...item, guess: classifyByKeywords(item.description) }));
    const unmatched = results.filter((r) => r.guess === null).map((r) => r.description);
    expect(unmatched).toEqual([]);

    const wrong = results.filter((r) => r.guess && r.guess.category !== r.category);
    const report = wrong.map((r) => `${r.description}: ${r.guess!.category} (expected ${r.category})`);
    console.info(`keyword classifier: ${ITEMS.length - wrong.length} of ${ITEMS.length} right${report.length ? `\n  ${report.join('\n  ')}` : ''}`);
    expect(wrong.length / ITEMS.length, report.join('; ')).toBeLessThanOrEqual(0.1);
  });

  it('on the 1,038 uncategorized lines of the 20,000-line seed', () => {
    const answer = new Map(ITEMS.map((i) => [i.description, i.category]));
    const lines = generateInvoiceLines({ seed: 42, count: 20_000 }).filter((l) => l.category === null);
    expect(lines).toHaveLength(1038);
    const right = lines.filter((l) => classifyByKeywords(l.description)?.category === answer.get(l.description)).length;
    console.info(`keyword classifier: ${right} of ${lines.length} uncategorized seed lines right`);
    expect(right / lines.length).toBeGreaterThanOrEqual(0.9);
  });

  it('the 9 uncategorized lines of the e2e fixture are all right (the Playwright test expects it)', () => {
    const answer = new Map(ITEMS.map((i) => [i.description, i.category]));
    const lines = generateInvoiceLines({ seed: 42, count: 200 }).filter((l) => l.category === null);
    expect(lines).toHaveLength(9);
    for (const l of lines) expect(classifyByKeywords(l.description)?.category, l.description).toBe(answer.get(l.description));
  });

  it('most confidences are High: the catalog descriptions are mostly unambiguous', () => {
    const labels = ITEMS.map((i) => confidenceLabel(classifyByKeywords(i.description)!.confidence));
    const high = labels.filter((l) => l === 'High').length;
    console.info(`confidence: ${high} High, ${labels.filter((l) => l === 'Medium').length} Medium, ${labels.filter((l) => l === 'Low').length} Low`);
    expect(high).toBeGreaterThanOrEqual(60);
  });
});
