import { z } from 'zod';
import { CATEGORIES, Category, CurrencyCode } from './invoice-line';
import { MoneySum } from './overview';
import { PAGE_SIZE, SpendQueryFields } from './spend';
import { textWords } from './text';

/*
 * Keyword classifier: the default way to suggest a category for a description, with no API.
 *
 * Each category has keywords with a weight (3 only for "branded", which outweighs the product it
 * is printed on): 2 for a word that on its own says the category
 * ("laptop", "airfare"), 1 for a hint that needs company ("ticket", "delivery"). Keywords are
 * written in the form textWords() produces (lowercase, punctuation removed: "tshirt", "callout")
 * and may be phrases. A keyword also matches its plural (s / es) in the last word.
 *
 * The list is general procurement vocabulary, but it was written knowing the seed catalog,
 * so its accuracy on the seed overstates how it does on other data.
 */
export const CATEGORY_KEYWORDS: Readonly<Record<Category, Readonly<Record<string, 1 | 2 | 3>>>> = {
  'IT Hardware': {
    laptop: 2, monitor: 2, docking: 2, dock: 1, keyboard: 2, mouse: 2, 'network switch': 2, router: 2,
    server: 2, rack: 1, hdmi: 2, usb: 1, usbc: 1, cable: 1, battery: 1, printer: 2, tablet: 2, ssd: 2,
    webcam: 2, headset: 2,
  },
  'Software & SaaS': {
    software: 2, saas: 2, license: 2, licence: 2, subscription: 2, seat: 2, crm: 2, cloud: 2, hosting: 2,
    antivirus: 2, 'password manager': 2, app: 1, tool: 1, plan: 1, survey: 1,
  },
  'Office Supplies': {
    paper: 2, toner: 2, cartridge: 2, ink: 1, pen: 2, ballpoint: 2, chair: 2, desk: 2, 'sticky note': 2,
    notebook: 1, stapler: 2, whiteboard: 2, archive: 2, folder: 2, envelope: 2, stationery: 2, a4: 1,
  },
  'Facilities & Maintenance': {
    cleaning: 2, janitorial: 2, hvac: 2, maintenance: 2, guard: 2, security: 1, bulb: 2, lighting: 1,
    lock: 2, locksmith: 2, repair: 1, callout: 1, pest: 2, landscaping: 2, plumbing: 2, elevator: 2, visit: 1,
  },
  'Professional Services': {
    consulting: 2, consultant: 2, legal: 2, lawyer: 2, attorney: 2, advice: 1, audit: 2, recruitment: 2,
    recruiting: 2, hire: 1, translation: 2, notary: 2, tax: 2, accounting: 2, bookkeeping: 2, advisory: 2,
  },
  Marketing: {
    ad: 2, advertising: 2, campaign: 2, 'trade show': 2, booth: 2, brochure: 2, flyer: 2, printed: 1,
    branded: 3, promotional: 2, photography: 2, copywriting: 2, banner: 2, rollup: 1, tshirt: 1, marketing: 2,
    sponsorship: 2,
  },
  Travel: {
    airfare: 2, flight: 2, hotel: 2, 'car rental': 2, train: 2, ticket: 1, taxi: 2, fare: 1, meal: 2,
    airport: 2, parking: 1, mileage: 2, lodging: 2, 'per diem': 2,
  },
  'Logistics & Freight': {
    truckload: 2, truck: 1, freight: 2, shipment: 2, shipping: 2, pallet: 2, storage: 1, warehouse: 2,
    courier: 2, delivery: 1, container: 2, ocean: 1, customs: 2, clearance: 1, parcel: 2, 'cold storage': 2,
    moving: 2, haulage: 2,
  },
  Utilities: {
    electricity: 2, power: 1, water: 2, sewer: 2, internet: 2, fiber: 1, broadband: 2, mobile: 2, phone: 1,
    telecom: 2, 'natural gas': 2, gas: 1, waste: 2, recycling: 2, generator: 2, energy: 2, bottled: 1,
  },
  'Raw Materials': {
    steel: 2, aluminum: 2, aluminium: 2, metal: 1, plastic: 2, resin: 2, pellet: 1, plywood: 2, lumber: 2,
    timber: 2, corrugated: 2, solvent: 2, chemical: 2, drum: 1, industrial: 1, glove: 2, safety: 1,
    packaging: 2, tape: 1, sheet: 1, 'bar stock': 1,
  },
};

/** A category guess with how sure it is (0–1), from any classifier. */
export const CategoryGuess = z.object({ category: Category, confidence: z.number().min(0).max(1) });
export type CategoryGuess = z.infer<typeof CategoryGuess>;

/** Does `phrase` (already in textWords form) occur in `words`, the last word possibly plural? */
function contains(words: readonly string[], phrase: readonly string[]): boolean {
  const last = phrase.length - 1;
  for (let start = 0; start + phrase.length <= words.length; start++) {
    const matches = phrase.every((p, i) => {
      const w = words[start + i]!;
      return w === p || (i === last && (w === `${p}s` || w === `${p}es`));
    });
    if (matches) return true;
  }
  return false;
}

const PHRASES = CATEGORIES.map((category) => ({
  category,
  keywords: Object.entries(CATEGORY_KEYWORDS[category]).map(([k, weight]) => ({ words: k.split(' '), weight })),
}));

/** Each category's total keyword weight for a description, in CATEGORIES order. */
export function keywordScores(description: string): { category: Category; score: number }[] {
  const words = textWords(description);
  return PHRASES.map(({ category, keywords }) => ({
    category,
    score: keywords.reduce((sum, k) => sum + (contains(words, k.words) ? k.weight : 0), 0),
  }));
}

/**
 * The keyword classifier. Picks the category with the highest score (ties: the first in
 * CATEGORIES order). Confidence = its share of all matched weight, times a strength factor:
 * a score of 2 or more (one strong keyword, or two hints) counts fully; a single hint (score 1)
 * gives at most 0.75. Rounded to 2 places. null when no keyword matches.
 *
 *   "Train ticket"                    → Travel 1.00     (train 2 + ticket 1, nothing else)
 *   "Mobile plan (per line, monthly)" → Utilities 0.67  (mobile 2 vs Software's plan 1)
 *   "Branded pens (per 100)"          → Marketing 0.60  (branded 3 vs Office Supplies' pen 2)
 */
export function classifyByKeywords(description: string): CategoryGuess | null {
  const scores = keywordScores(description);
  const total = scores.reduce((sum, s) => sum + s.score, 0);
  if (total === 0) return null;
  const best = scores.reduce((a, b) => (b.score > a.score ? b : a));
  const strength = Math.min(1, 0.5 + best.score / 4);
  return { category: best.category, confidence: Math.round((best.score / total) * strength * 100) / 100 };
}

/** Confidence labels on the page: High from 0.8, Medium from 0.5, Low below. */
export function confidenceLabel(confidence: number): 'High' | 'Medium' | 'Low' {
  return confidence >= 0.8 ? 'High' : confidence >= 0.5 ? 'Medium' : 'Low';
}

export const CLASSIFIER_KINDS = ['keywords', 'claude', 'openai'] as const;
export const ClassifierKind = z.enum(CLASSIFIER_KINDS);
export type ClassifierKind = z.infer<typeof ClassifierKind>;

/** Which classifier the API uses, and its model (null for keywords). */
export const ClassifierInfo = z.object({ kind: ClassifierKind, model: z.string().min(1).nullable() });
export type ClassifierInfo = z.infer<typeof ClassifierInfo>;

/** Descriptions sent to a model in one request. */
export const CLASSIFY_BATCH = 50;
/** Supplier names sent with each description, as context. */
export const CLASSIFY_SUPPLIERS = 3;

/**
 * What Claude and OpenAI are asked to return: one guess per description, by its index in the
 * request. Used as the structured-output schema for both, so the category is always valid.
 */
export const ModelReply = z.object({
  suggestions: z.array(
    z.object({
      index: z.number().int().min(0),
      category: Category,
      confidence: z.number().min(0).max(1),
    }),
  ),
});
export type ModelReply = z.infer<typeof ModelReply>;

/** The instructions both models get; the descriptions follow as a numbered list. */
export const CLASSIFY_INSTRUCTIONS = [
  'You categorize procurement invoice lines.',
  `Categories: ${CATEGORIES.join('; ')}.`,
  'For each numbered item (a line description, with supplier names as context), choose the one best category',
  'and give your confidence from 0 to 1. Return exactly one suggestion per item, using its number as the index.',
].join(' ');

/** The user message for one batch: "0. Train ticket (suppliers: Railpass Express)". */
export function classifyPrompt(items: readonly { description: string; suppliers: readonly string[] }[]): string {
  return items
    .map((item, i) => {
      const suppliers = item.suppliers.slice(0, CLASSIFY_SUPPLIERS);
      return `${i}. ${item.description}${suppliers.length ? ` (suppliers: ${suppliers.join(', ')})` : ''}`;
    })
    .join('\n');
}

/**
 * Checks a model reply against the batch: exactly one suggestion for every index, nothing else.
 * Returns the guesses in item order, or a reason the reply can't be used.
 */
export function matchReply(reply: ModelReply, count: number): { guesses: CategoryGuess[] } | { error: string } {
  const byIndex = new Map<number, CategoryGuess>();
  for (const s of reply.suggestions) {
    if (s.index >= count) return { error: `suggestion for item ${s.index}, but only ${count} were sent` };
    if (byIndex.has(s.index)) return { error: `two suggestions for item ${s.index}` };
    byIndex.set(s.index, { category: s.category, confidence: s.confidence });
  }
  const missing = Array.from({ length: count }, (_, i) => i).filter((i) => !byIndex.has(i));
  if (missing.length > 0) return { error: `no suggestion for item ${missing.join(', ')}` };
  return { guesses: Array.from({ length: count }, (_, i) => byIndex.get(i)!) };
}

export const SUGGESTION_SOURCES = CLASSIFIER_KINDS;
export const SuggestionSource = ClassifierKind;
export type SuggestionSource = ClassifierKind;

const count = z.number().int().nonnegative();

/** One pending suggestion: a description's uncategorized lines and the category suggested for them. */
export const CategorySuggestion = z.object({
  id: z.number().int().positive(),
  description: z.string().min(1),
  /** Uncategorized lines with this description, and their spend per currency (largest first). */
  lines: count,
  amounts: z.array(z.object({ currency: CurrencyCode, amount: MoneySum })).min(1),
  category: Category,
  confidence: z.number().min(0).max(1),
  source: SuggestionSource,
});
export type CategorySuggestion = z.infer<typeof CategorySuggestion>;

/** GET /category-suggestions. */
export const CategorySuggestions = z.object({
  classifier: ClassifierInfo,
  /** True when there are no invoice lines at all. */
  nothingImported: z.boolean().default(false),
  /** What is still uncategorized (pending suggestions included). */
  uncategorized: z.object({ lines: count, descriptions: count }),
  /** Pending suggestions, largest spend first; ties by description. */
  total: count,
  page: z.number().int().min(1),
  rows: z.array(CategorySuggestion).max(PAGE_SIZE),
});
export type CategorySuggestions = z.infer<typeof CategorySuggestions>;

/** GET /category-suggestions query. */
export const CategorySuggestionsQuery = z.object({ page: SpendQueryFields.page });
export type CategorySuggestionsQuery = z.infer<typeof CategorySuggestionsQuery>;

/** POST /category-suggestions/run: how many new suggestions were saved. */
export const SuggestionRun = z.object({ added: count, classifier: ClassifierInfo });
export type SuggestionRun = z.infer<typeof SuggestionRun>;

/** :id of accept / reject. */
export const CategorySuggestionParams = z.object({
  id: z.coerce.number().int().positive().max(2_147_483_647),
});

/** POST /category-suggestions/:id/accept: the lines that got the category. */
export const SuggestionAccepted = z.object({ description: z.string(), category: Category, lines: count });
export type SuggestionAccepted = z.infer<typeof SuggestionAccepted>;

/** POST /category-suggestions/:id/reject. */
export const SuggestionRejected = z.object({ description: z.string(), category: Category });
export type SuggestionRejected = z.infer<typeof SuggestionRejected>;
