import { describe, expect, it } from 'vitest';
import {
  CATEGORY_KEYWORDS,
  CategorySuggestions,
  classifyByKeywords,
  classifyPrompt,
  confidenceLabel,
  keywordScores,
  matchReply,
  ModelReply,
} from './classification';
import { CATEGORIES } from './invoice-line';
import { textWords } from './text';

describe('textWords', () => {
  it('lowercases, drops accents and punctuation (without a space), reads & as and', () => {
    expect(textWords('USB-C Docking Station')).toEqual(['usbc', 'docking', 'station']);
    expect(textWords('Café & Crème T-shirts (pack of 3)')).toEqual(['cafe', 'and', 'creme', 'tshirts', 'pack', 'of', '3']);
    expect(textWords('  ---  ')).toEqual([]);
  });
});

describe('keyword matching', () => {
  it('matches whole words only, case-insensitive', () => {
    const travel = (d: string) => keywordScores(d).find((s) => s.category === 'Travel')!.score;
    expect(travel('TRAIN ticket')).toBe(3);
    expect(travel('Trainee onboarding')).toBe(0); // "train" inside a word does not count
  });

  it('a keyword matches its plural; a phrase must appear in order', () => {
    const office = (d: string) => keywordScores(d).find((s) => s.category === 'Office Supplies')!.score;
    expect(office('Ballpoint pens')).toBe(4);
    expect(office('Sticky notes')).toBe(2);
    expect(office('Notes, sticky')).toBe(0);
    const it = (d: string) => keywordScores(d).find((s) => s.category === 'IT Hardware')!.score;
    expect(it('Network switches 48-port')).toBe(2);
    // only the last word of a phrase may be plural
    expect(it('Networks switch')).toBe(0);
  });

  it('every keyword is already in textWords form and appears in one category only', () => {
    const seen = new Map<string, string>();
    for (const category of CATEGORIES) {
      for (const keyword of Object.keys(CATEGORY_KEYWORDS[category])) {
        expect(textWords(keyword).join(' '), keyword).toBe(keyword);
        expect(seen.get(keyword), `"${keyword}" in ${category} and ${seen.get(keyword)}`).toBeUndefined();
        seen.set(keyword, category);
      }
    }
  });
});

describe('classifyByKeywords', () => {
  it.each([
    ['Train ticket', 'Travel', 1],
    ['Mobile plan (per line, monthly)', 'Utilities', 0.67],
    ['Branded pens (per 100)', 'Marketing', 0.6],
    ['Bottled water delivery (5 gal)', 'Utilities', 0.75],
  ])('%s → %s at %s (the documented examples)', (description, category, confidence) => {
    expect(classifyByKeywords(description)).toEqual({ category, confidence });
  });

  it('a single hint counts less than a strong word', () => {
    expect(classifyByKeywords('Event ticket')).toEqual({ category: 'Travel', confidence: 0.75 });
    expect(classifyByKeywords('Hotel')).toEqual({ category: 'Travel', confidence: 1 });
  });

  it('no keyword: no suggestion', () => {
    expect(classifyByKeywords('Miscellaneous')).toBeNull();
    expect(classifyByKeywords('')).toBeNull();
  });

  it('a tie goes to the first category in the list, at half confidence', () => {
    // laptop (IT Hardware, 2) and chair (Office Supplies, 2)
    expect(classifyByKeywords('Laptop chair')).toEqual({ category: 'IT Hardware', confidence: 0.5 });
  });

  /**
   * Descriptions that are not in the seed catalog, with the category a buyer would pick. Written
   * before running the classifier on them, as a rough check that the list isn't only the seed's
   * words. Misses are listed on purpose, not fixed by adding their exact words.
   */
  const UNSEEN: [string, string][] = [
    ['Dell 24" monitor', 'IT Hardware'],
    ['Replacement laptop charger', 'IT Hardware'],
    ['Adobe Creative Cloud subscription', 'Software & SaaS'],
    ['Slack Pro seats (annual)', 'Software & SaaS'],
    ['Printer paper, 10 reams', 'Office Supplies'],
    ['Gel pens, assorted colours', 'Office Supplies'],
    ['Window cleaning (quarterly)', 'Facilities & Maintenance'],
    ['Fire alarm maintenance', 'Facilities & Maintenance'],
    ['Employment lawyer retainer', 'Professional Services'],
    ['External audit 2026', 'Professional Services'],
    ['LinkedIn advertising', 'Marketing'],
    ['Conference booth rental', 'Marketing'],
    ['Flight to Casablanca', 'Travel'],
    ['Hotel, 3 nights, Paris', 'Travel'],
    ['Express courier to Rabat', 'Logistics & Freight'],
    ['Warehouse rent (monthly)', 'Logistics & Freight'],
    ['Office electricity bill', 'Utilities'],
    ['Internet line upgrade', 'Utilities'],
    ['Steel rods 12mm', 'Raw Materials'],
    ['Nitrile gloves, box of 200', 'Raw Materials'],
  ];
  /** printer (IT Hardware) and paper (Office Supplies) tie, and the tie goes to IT Hardware. */
  const UNSEEN_MISSES: string[] = ['Printer paper, 10 reams'];

  it(`descriptions not in the seed: ${UNSEEN.length - UNSEEN_MISSES.length} of ${UNSEEN.length} right`, () => {
    const missed = UNSEEN.filter(([d, category]) => classifyByKeywords(d)?.category !== category).map(([d]) => d);
    expect(missed).toEqual(UNSEEN_MISSES);
  });
});

describe('confidenceLabel', () => {
  it.each([
    [1, 'High'],
    [0.8, 'High'],
    [0.79, 'Medium'],
    [0.5, 'Medium'],
    [0.49, 'Low'],
    [0, 'Low'],
  ] as const)('%s → %s', (confidence, label) => {
    expect(confidenceLabel(confidence)).toBe(label);
  });
});

describe('model prompts and replies', () => {
  it('numbers the items and adds up to 3 supplier names', () => {
    expect(
      classifyPrompt([
        { description: 'Train ticket', suppliers: ['Railpass Express'] },
        { description: 'Toner', suppliers: ['A', 'B', 'C', 'D'] },
        { description: 'Misc', suppliers: [] },
      ]),
    ).toBe('0. Train ticket (suppliers: Railpass Express)\n1. Toner (suppliers: A, B, C)\n2. Misc');
  });

  it('the reply schema only allows the 10 categories and confidences 0–1', () => {
    expect(ModelReply.safeParse({ suggestions: [{ index: 0, category: 'Travel', confidence: 0.9 }] }).success).toBe(true);
    expect(ModelReply.safeParse({ suggestions: [{ index: 0, category: 'Food', confidence: 0.9 }] }).success).toBe(false);
    expect(ModelReply.safeParse({ suggestions: [{ index: 0, category: 'Travel', confidence: 1.5 }] }).success).toBe(false);
  });

  it('matchReply puts guesses back in item order', () => {
    const reply = {
      suggestions: [
        { index: 1, category: 'Travel' as const, confidence: 0.6 },
        { index: 0, category: 'Utilities' as const, confidence: 0.9 },
      ],
    };
    expect(matchReply(reply, 2)).toEqual({
      guesses: [
        { category: 'Utilities', confidence: 0.9 },
        { category: 'Travel', confidence: 0.6 },
      ],
    });
  });

  it('matchReply refuses a reply with a missing, extra or repeated index', () => {
    const s = (index: number) => ({ index, category: 'Travel' as const, confidence: 0.5 });
    expect(matchReply({ suggestions: [s(0)] }, 2)).toEqual({ error: 'no suggestion for item 1' });
    expect(matchReply({ suggestions: [s(0), s(1), s(2)] }, 2)).toEqual({ error: 'suggestion for item 2, but only 2 were sent' });
    expect(matchReply({ suggestions: [s(0), s(0), s(1)] }, 2)).toEqual({ error: 'two suggestions for item 0' });
  });
});

describe('CategorySuggestions', () => {
  it('accepts the response the Playwright mocks send (nothingImported defaults to false)', () => {
    const parsed = CategorySuggestions.parse({
      classifier: { kind: 'claude', model: 'claude-haiku-5-5' },
      uncategorized: { lines: 1, descriptions: 1 },
      total: 1,
      page: 1,
      rows: [
        {
          id: 1,
          description: 'USB-C docking station',
          lines: 1,
          amounts: [{ currency: 'USD', amount: '239.12' }],
          category: 'IT Hardware',
          confidence: 0.87,
          source: 'claude',
        },
      ],
    });
    expect(parsed.nothingImported).toBe(false);
  });
});
