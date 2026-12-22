import {
  ApiError,
  type CategoryGuess,
  CategorySuggestions,
  CLASSIFY_BATCH,
  HealthResponse,
  type InvoiceLine,
  SuggestionAccepted,
  SuggestionRejected,
  SuggestionRun,
} from '@spend-lens/shared';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { categorySuggestions, invoiceLines } from '../db/schema';
import { replaceImport } from '../imports/store';
import { useTestDb } from '../test/db';
import { type Classifier, ClassifierError, type ClassifyItem } from './classifier';

const db = useTestDb();
const app = buildApp({ db });
beforeAll(() => app.ready());
afterAll(() => app.close());

const load = (lines: InvoiceLine[]) => replaceImport(db, { filename: 'test.csv', lines, rejected: 0 });

const line = (description: string, amount = '10.00', over: Partial<InvoiceLine> = {}): InvoiceLine => ({
  date: '2026-01-01',
  supplierName: 'Supplier',
  description,
  category: null,
  quantity: 1,
  unitPrice: amount,
  amount,
  currency: 'USD',
  businessUnit: 'IT',
  ...over,
});

const LINES: InvoiceLine[] = [
  line('Train ticket', '120.00', { supplierName: 'Railpass Express' }),
  line('Train ticket', '80.00', { supplierName: 'Euro Rail' }),
  line('Train ticket', '50.00', { currency: 'EUR', supplierName: 'Euro Rail' }),
  // Already categorized: never suggested, never changed.
  line('Train ticket', '999.00', { category: 'Marketing' }),
  line('USB-C docking station', '239.12'),
  line('Plywood sheet 18mm', '5141.65'),
  // Similar but not the same description: a separate suggestion.
  line('Train tickets', '20.00'),
  // No keyword matches: no suggestion.
  line('Miscellaneous', '3000.00'),
  line('Laptop', '1500.00', { category: 'IT Hardware' }),
];

const get = async (url = '/category-suggestions', a = app) => {
  const res = await a.inject({ method: 'GET', url });
  return { status: res.statusCode, body: res.json() };
};
const post = async (url: string, a = app) => {
  const res = await a.inject({ method: 'POST', url });
  return { status: res.statusCode, body: res.json() };
};
const list = async (url?: string) => CategorySuggestions.parse((await get(url)).body);
const run = async (a = app) => {
  const res = await post('/category-suggestions/run', a);
  return { status: res.status, body: res.status === 200 ? SuggestionRun.parse(res.body) : ApiError.parse(res.body) };
};
const idOf = async (description: string) =>
  (await db.select().from(categorySuggestions).where(eq(categorySuggestions.description, description)))[0]!.id;

/** A classifier that records its batches and answers Travel 0.5 for everything, or fails on a batch. */
function recordingClassifier(failOnBatch?: number, error: Error = new ClassifierError('Claude could not classify the lines: rate limited')) {
  const batches: ClassifyItem[][] = [];
  const classifier: Classifier = {
    info: { kind: 'claude', model: 'claude-test' },
    classify: async (items) => {
      batches.push(items);
      if (batches.length === failOnBatch) throw error;
      return items.map((): CategoryGuess => ({ category: 'Travel', confidence: 0.5 }));
    },
  };
  return { classifier, batches };
}

describe('GET /health', () => {
  it('names the classifier in use', async () => {
    expect(HealthResponse.parse((await get('/health')).body)).toEqual({ status: 'ok', classifier: 'keywords' });
    const claude = buildApp({ db, classifier: recordingClassifier().classifier });
    expect((await get('/health', claude)).body.classifier).toBe('claude');
    await claude.close();
  });
});

describe('GET /category-suggestions', () => {
  it('with nothing imported', async () => {
    expect(await list()).toEqual({
      classifier: { kind: 'keywords', model: null },
      nothingImported: true,
      uncategorized: { lines: 0, descriptions: 0 },
      total: 0,
      page: 1,
      rows: [],
    });
  });

  it('before a run: what is uncategorized, nothing suggested', async () => {
    await load(LINES);
    expect(await list()).toMatchObject({
      nothingImported: false,
      uncategorized: { lines: 7, descriptions: 5 },
      total: 0,
      rows: [],
    });
  });

  it('rejects a bad page', async () => {
    for (const page of ['0', 'abc', '1.5']) {
      const res = await get(`/category-suggestions?page=${page}`);
      expect(res.status).toBe(400);
      expect(ApiError.parse(res.body).message).toMatch(/^page: /);
    }
  });
});

const TRAIN_TICKET_AMOUNTS = [
  { currency: 'USD', amount: '200.00' },
  { currency: 'EUR', amount: '50.00' },
];

describe('POST /category-suggestions/run (keywords)', () => {
  it('suggests per description, largest spend first, with uncategorized lines and spend per currency', async () => {
    await load(LINES);
    expect((await run()).body).toEqual({ added: 4, classifier: { kind: 'keywords', model: null } });

    const { rows, total, uncategorized } = await list();
    expect(total).toBe(4);
    // Pending suggestions don't change what is uncategorized.
    expect(uncategorized).toEqual({ lines: 7, descriptions: 5 });
    // Sorted by the largest single-currency amount: Train ticket's is $200.00. Its categorized
    // $999.00 line isn't counted; "Miscellaneous" matches no keyword, so it has no row.
    expect(rows.map((r) => [r.description, r.category, r.confidence, r.source, r.lines, r.amounts])).toEqual([
      ['Plywood sheet 18mm', 'Raw Materials', 1, 'keywords', 1, [{ currency: 'USD', amount: '5141.65' }]],
      ['USB-C docking station', 'IT Hardware', 1, 'keywords', 1, [{ currency: 'USD', amount: '239.12' }]],
      ['Train ticket', 'Travel', 1, 'keywords', 3, TRAIN_TICKET_AMOUNTS],
      ['Train tickets', 'Travel', 1, 'keywords', 1, [{ currency: 'USD', amount: '20.00' }]],
    ]);
  });

  it('a second run adds nothing: every description already has a suggestion or no match', async () => {
    await load(LINES);
    await run();
    expect((await run()).body).toMatchObject({ added: 0 });
    expect((await list()).total).toBe(4);
  });

  it('pages 50 at a time', async () => {
    await load(Array.from({ length: 60 }, (_, i) => line(`Hotel night ${String(i).padStart(2, '0')}`, `${100 + i}.00`)));
    expect((await run()).body).toMatchObject({ added: 60 });
    const first = await list();
    const second = await list('/category-suggestions?page=2');
    expect([first.total, first.rows.length, second.total, second.rows.length]).toEqual([60, 50, 60, 10]);
    expect(first.rows[0]!.description).toBe('Hotel night 59');
    expect(second.rows.at(-1)!.description).toBe('Hotel night 00');
  });
});

describe('POST /category-suggestions/run (a model)', () => {
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      line(`Item ${String(i).padStart(3, '0')}`, `${100 + i}.00`, { supplierName: `Supplier ${i % 2 ? 'B' : 'A'}` }),
    );

  // Spend grows with the number, so spend order is the reverse of name order.
  it(`sends ${CLASSIFY_BATCH} descriptions at a time, largest spend first, with their suppliers`, async () => {
    await load([...many(120), line('Item 000', '0.50', { supplierName: 'Another' })]);
    const { classifier, batches } = recordingClassifier();
    const withModel = buildApp({ db, classifier });

    expect((await run(withModel)).body).toEqual({ added: 120, classifier: { kind: 'claude', model: 'claude-test' } });
    expect(batches.map((b) => b.length)).toEqual([50, 50, 20]);
    expect(batches[0]![0]).toEqual({ description: 'Item 119', suppliers: ['Supplier B'] });
    expect(batches[2]!.at(-1)).toEqual({ description: 'Item 000', suppliers: ['Another', 'Supplier A'] });
    expect((await list()).rows[0]).toMatchObject({ category: 'Travel', confidence: 0.5, source: 'claude' });
    await withModel.close();
  });

  it('a failed batch stops the run with a 502; earlier batches are kept and the next run goes on', async () => {
    await load(many(120));
    const failing = buildApp({ db, classifier: recordingClassifier(2).classifier });
    expect(await run(failing)).toEqual({
      status: 502,
      body: { message: 'Claude could not classify the lines: rate limited (50 suggestions from earlier batches were saved)' },
    });
    expect((await list()).total).toBe(50);
    await failing.close();

    const { classifier, batches } = recordingClassifier();
    const working = buildApp({ db, classifier });
    expect((await run(working)).body).toMatchObject({ added: 70 });
    expect(batches[0]![0]!.description).toBe('Item 069');
    await working.close();
  });

  it('a first batch that fails saves nothing', async () => {
    await load(many(3));
    const failing = buildApp({ db, classifier: recordingClassifier(1).classifier });
    expect(await run(failing)).toEqual({ status: 502, body: { message: 'Claude could not classify the lines: rate limited' } });
    expect((await list()).total).toBe(0);
    await failing.close();
  });

  it('an unexpected error is a 500, not a 502', async () => {
    await load(many(3));
    const broken = buildApp({ db, classifier: recordingClassifier(1, new TypeError('boom')).classifier });
    expect((await run(broken)).status).toBe(500);
    await broken.close();
  });
});

describe('POST /category-suggestions/:id/accept', () => {
  it('sets the category on uncategorized lines with exactly that description, and only those', async () => {
    await load(LINES);
    await run();
    const id = await idOf('Train ticket');

    const res = await post(`/category-suggestions/${id}/accept`);
    expect(res.status).toBe(200);
    expect(SuggestionAccepted.parse(res.body)).toEqual({ description: 'Train ticket', category: 'Travel', lines: 3 });

    const lines = await db
      .select({ description: invoiceLines.description, category: invoiceLines.category, amount: invoiceLines.amount })
      .from(invoiceLines)
      .where(eq(invoiceLines.description, 'Train ticket'))
      .orderBy(asc(invoiceLines.amount));
    expect(lines.map((l) => [l.amount, l.category])).toEqual([
      ['50.00', 'Travel'],
      ['80.00', 'Travel'],
      ['120.00', 'Travel'],
      ['999.00', 'Marketing'],
    ]);
    const after = await list();
    expect(after.rows.map((r) => r.description)).toEqual(['Plywood sheet 18mm', 'USB-C docking station', 'Train tickets']);
    expect(after.uncategorized).toEqual({ lines: 4, descriptions: 4 });
  });

  it('refuses a second decision (409), an unknown id (404) and a bad id (400)', async () => {
    await load(LINES);
    await run();
    const id = await idOf('Plywood sheet 18mm');
    await post(`/category-suggestions/${id}/accept`);

    expect(await post(`/category-suggestions/${id}/accept`)).toEqual({ status: 409, body: { message: 'This suggestion was already accepted' } });
    expect(await post(`/category-suggestions/${id}/reject`)).toEqual({ status: 409, body: { message: 'This suggestion was already accepted' } });
    expect(await post('/category-suggestions/99999/accept')).toEqual({ status: 404, body: { message: 'No suggestion 99999' } });
    for (const bad of ['abc', '0', '2147483648']) {
      expect((await post(`/category-suggestions/${bad}/accept`)).status).toBe(400);
      expect((await post(`/category-suggestions/${bad}/reject`)).status).toBe(400);
    }
  });
});

describe('POST /category-suggestions/:id/reject', () => {
  it('hides the suggestion, changes no line, and a later run does not suggest it again', async () => {
    await load(LINES);
    await run();
    const id = await idOf('USB-C docking station');

    const res = await post(`/category-suggestions/${id}/reject`);
    expect(res.status).toBe(200);
    expect(SuggestionRejected.parse(res.body)).toEqual({ description: 'USB-C docking station', category: 'IT Hardware' });

    const after = await list();
    expect(after.rows.map((r) => r.description)).not.toContain('USB-C docking station');
    expect(after.uncategorized).toEqual({ lines: 7, descriptions: 5 });
    // Not even sent to a model again (that would cost money for nothing): a model is asked only
    // about the description keywords found nothing for.
    const { classifier, batches } = recordingClassifier();
    const withModel = buildApp({ db, classifier });
    expect((await run(withModel)).body).toMatchObject({ added: 1 });
    expect(batches.flat().map((item) => item.description)).toEqual(['Miscellaneous']);
    await withModel.close();
    expect(await post(`/category-suggestions/${id}/reject`)).toEqual({ status: 409, body: { message: 'This suggestion was already rejected' } });
  });
});
