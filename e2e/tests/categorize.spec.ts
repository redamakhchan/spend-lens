import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';

/*
 * Accepting a suggestion changes categories, so these tests run in their own project, one at a
 * time, and each starts by re-importing the 200-line fixture (seed 42, all USD).
 *
 * Its 9 uncategorized lines (one each) and their right category, taken from the categorized
 * lines with the same description, largest spend first:
 *   Plywood sheet 18mm ............... Raw Materials ............ $5,141.65
 *   Mobile plan (per line, monthly) .. Utilities ................ $2,819.60
 *   USB-C docking station ............ IT Hardware .............. $239.12
 *   Train ticket ..................... Travel ................... $220.18
 *   Tax preparation .................. Professional Services .... $195.13
 *   Light bulbs (box of 20) .......... Facilities & Maintenance . $179.68
 *   Business meal .................... Travel ................... $139.06
 *   Packaging tape (case of 36) ...... Raw Materials ............ $114.12
 *   Airport parking (per day) ........ Travel ................... $25.93
 * Overview before: Uncategorized $9,074.47 (9 lines), IT Hardware $6,407.60.
 * After accepting USB-C docking station: Uncategorized $8,835.35, IT Hardware $6,646.72.
 *
 * Never against a live model: the API must be using the keyword classifier (checked first),
 * and the Claude and OpenAI paths below are mocked with page.route.
 */

test.describe.configure({ mode: 'default' }); // in order, in one worker: the tests share the database

const FIXTURE = 'invoice-lines-200.csv';
const SUGGESTIONS_API = /\/api\/category-suggestions(\?|$)/;
const RUN_API = /\/api\/category-suggestions\/run$/;

const EXPECTED: [description: string, category: string, spend: string][] = [
  ['Plywood sheet 18mm', 'Raw Materials', '$5,141.65'],
  ['Mobile plan (per line, monthly)', 'Utilities', '$2,819.60'],
  ['USB-C docking station', 'IT Hardware', '$239.12'],
  ['Train ticket', 'Travel', '$220.18'],
  ['Tax preparation', 'Professional Services', '$195.13'],
  ['Light bulbs (box of 20)', 'Facilities & Maintenance', '$179.68'],
  ['Business meal', 'Travel', '$139.06'],
  ['Packaging tape (case of 36)', 'Raw Materials', '$114.12'],
  ['Airport parking (per day)', 'Travel', '$25.93'],
];

test.beforeAll(async ({ request }) => {
  const res = await request.get('/api/health');
  const health = await res.json();
  expect(
    health.classifier,
    'The e2e API must use the keyword classifier: playwright.config.ts forces it (E2E_API_ENV) and starts its own API, never the dev one.',
  ).toBe('keywords');
});

test.beforeEach(async ({ request }) => {
  const res = await request.post('/api/imports', {
    multipart: {
      file: { name: FIXTURE, mimeType: 'text/csv', buffer: readFileSync(new URL(`../fixtures/${FIXTURE}`, import.meta.url)) },
    },
  });
  expect(res.status(), await res.text()).toBe(200);
  expect(await res.json()).toMatchObject({ imported: 200, rejected: 0 });
});

const table = (page: Page) => page.getByRole('table', { name: 'Suggested categories', exact: true });
const rows = (page: Page) => table(page).locator('tbody > tr');
const row = (page: Page, description: string) => rows(page).filter({ hasText: description });
const status = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text });

async function open(page: Page) {
  await page.goto('/categorize');
  await expect(page.getByRole('heading', { name: 'Categorize', level: 1 })).toBeVisible();
}

async function suggest(page: Page) {
  await open(page);
  await page.getByRole('button', { name: 'Suggest categories' }).click();
  await expect(status(page, 'Added 9 suggestions')).toBeVisible();
}

// A minimal valid list response, for the mocked tests.
const list = (over: Record<string, unknown> = {}) => ({
  classifier: { kind: 'keywords', model: null },
  uncategorized: { lines: 1, descriptions: 1 },
  total: 0,
  page: 1,
  rows: [],
  ...over,
});
const suggestion = (over: Record<string, unknown> = {}) => ({
  id: 1,
  description: 'USB-C docking station',
  lines: 1,
  amounts: [{ currency: 'USD', amount: '239.12' }],
  category: 'IT Hardware',
  confidence: 0.87,
  source: 'claude',
  ...over,
});

test.describe('categorize', () => {
  test('is reachable from the nav', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Categorize' }).click();
    await expect(page).toHaveURL(/\/categorize$/);
    await expect(page.getByRole('heading', { name: 'Categorize', level: 1 })).toBeVisible();
  });

  test('before a run: how much is uncategorized, which classifier, nothing suggested yet', async ({ page }) => {
    await open(page);
    await expect(page.getByText('9 uncategorized lines, 9 descriptions')).toBeVisible();
    await expect(page.getByText('Suggestions from keyword rules')).toBeVisible();
    await expect(page.getByText('Nothing suggested yet')).toBeVisible();
    await expect(table(page)).toHaveCount(0);
  });

  test('suggests a category for each uncategorized description, largest spend first, with a confidence', async ({ page }) => {
    await suggest(page);
    await expect(rows(page)).toHaveCount(EXPECTED.length);
    for (const [i, [description, category, spend]] of EXPECTED.entries()) {
      const r = rows(page).nth(i);
      await expect(r).toContainText(description);
      await expect(r.getByRole('cell', { name: category, exact: true })).toBeVisible();
      await expect(r).toContainText(spend);
      await expect(r).toContainText(/\d+%/);
      await expect(r).toContainText(/High|Medium|Low/);
      await expect(r).toContainText('Keywords');
    }
  });

  test('suggestions are kept: a reload shows them, and a second run adds none', async ({ page }) => {
    await suggest(page);
    await page.reload();
    await expect(rows(page)).toHaveCount(EXPECTED.length);
    await page.getByRole('button', { name: 'Suggest categories' }).click();
    await expect(status(page, 'No new suggestions')).toBeVisible();
    await expect(rows(page)).toHaveCount(EXPECTED.length);
  });

  test('Accept sets the category on the line: the overview and the spend table show it', async ({ page }) => {
    await suggest(page);
    await row(page, 'USB-C docking station').getByRole('button', { name: 'Accept' }).click();
    await expect(status(page, 'Set IT Hardware on 1 line')).toBeVisible();
    await expect(row(page, 'USB-C docking station')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(EXPECTED.length - 1);
    await expect(page.getByText('8 uncategorized lines, 8 descriptions')).toBeVisible();

    await page.goto('/spend?category=none');
    await expect(page.getByText('Showing 1–8 of 8', { exact: true })).toBeVisible();

    await page.goto('/overview');
    const categories = page.getByRole('region', { name: 'Spend by category', exact: true }).getByRole('listitem');
    await expect(categories.filter({ hasText: 'Uncategorized' })).toContainText('$8,835.35');
    await expect(categories.filter({ hasText: 'IT Hardware' })).toContainText('$6,646.72');
  });

  test('after Accept, a link opens the spend table filtered to that category', async ({ page }) => {
    await suggest(page);
    await row(page, 'Train ticket').getByRole('button', { name: 'Accept' }).click();
    await status(page, 'Set Travel on 1 line').getByRole('link', { name: 'See Travel in the spend table' }).click();
    await expect(page).toHaveURL(/\/spend\?category=Travel$/);
    await expect(page.getByLabel('Category')).toHaveValue('Travel');
  });

  test('Reject hides the suggestion; the line stays uncategorized and is not suggested again', async ({ page }) => {
    await suggest(page);
    await row(page, 'Train ticket').getByRole('button', { name: 'Reject' }).click();
    await expect(status(page, 'Rejected Travel for Train ticket')).toBeVisible();
    await expect(row(page, 'Train ticket')).toHaveCount(0);
    await expect(page.getByText('9 uncategorized lines, 9 descriptions')).toBeVisible();

    await page.getByRole('button', { name: 'Suggest categories' }).click();
    await expect(status(page, 'No new suggestions')).toBeVisible();
    await expect(row(page, 'Train ticket')).toHaveCount(0);

    await page.goto('/spend?category=none');
    await expect(page.getByText('Showing 1–9 of 9', { exact: true })).toBeVisible();
  });

  test('when every line has a category: nothing left to do', async ({ page }) => {
    await suggest(page);
    for (const [description] of EXPECTED) {
      await row(page, description).getByRole('button', { name: 'Accept' }).click();
      await expect(row(page, description)).toHaveCount(0);
    }
    await expect(page.getByText('No uncategorized lines')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Suggest categories' })).toBeDisabled();
  });

  test.describe('with an AI classifier (mocked, never the live API)', () => {
    test('Claude: the model is named and its own confidence shown', async ({ page }) => {
      await page.route(SUGGESTIONS_API, (route: Route) =>
        route.fulfill({
          json: list({ classifier: { kind: 'claude', model: 'claude-haiku-5-5' }, total: 1, rows: [suggestion()] }),
        }),
      );
      await open(page);
      await expect(page.getByText('Suggestions from Claude (claude-haiku-5-5)')).toBeVisible();
      await expect(rows(page)).toHaveCount(1);
      await expect(rows(page).first()).toContainText('87%');
      await expect(rows(page).first()).toContainText('High');
      await expect(rows(page).first()).toContainText('Claude');
    });

    test('OpenAI: the model is named and a low confidence labelled Low', async ({ page }) => {
      await page.route(SUGGESTIONS_API, (route: Route) =>
        route.fulfill({
          json: list({
            classifier: { kind: 'openai', model: 'test-model' },
            total: 1,
            rows: [suggestion({ source: 'openai', confidence: 0.42 })],
          }),
        }),
      );
      await open(page);
      await expect(page.getByText('Suggestions from OpenAI (test-model)')).toBeVisible();
      await expect(rows(page).first()).toContainText('42%');
      await expect(rows(page).first()).toContainText('Low');
      await expect(rows(page).first()).toContainText('OpenAI');
    });

    test('a failed run shows the reason and saves nothing', async ({ page }) => {
      await page.route(SUGGESTIONS_API, (route: Route) =>
        route.fulfill({ json: list({ classifier: { kind: 'claude', model: 'claude-haiku-5-5' } }) }),
      );
      await page.route(RUN_API, (route: Route) =>
        route.fulfill({ status: 502, json: { message: 'Claude could not classify the lines: rate limited' } }),
      );
      await open(page);
      await page.getByRole('button', { name: 'Suggest categories' }).click();
      await expect(page.getByRole('alert')).toContainText('Claude could not classify the lines: rate limited');
      await expect(page.getByText('Nothing suggested yet')).toBeVisible();
    });

    test('while a run is in progress the button says so and is disabled', async ({ page }) => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(RUN_API, async (route) => {
        await held;
        await route.continue();
      });
      await open(page);
      await page.getByRole('button', { name: 'Suggest categories' }).click();
      await expect(page.getByRole('button', { name: 'Classifying…' })).toBeDisabled();
      release();
      await expect(status(page, 'Added 9 suggestions')).toBeVisible();
    });
  });

  test.describe('states', () => {
    test('loading: a placeholder until the list arrives', async ({ page }) => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(SUGGESTIONS_API, async (route) => {
        await held;
        await route.continue();
      });
      await page.goto('/categorize');
      await expect(page.getByText('Loading suggestions…')).toBeVisible();
      release();
      await expect(page.getByText('Nothing suggested yet')).toBeVisible();
      await expect(page.getByText('Loading suggestions…')).toHaveCount(0);
    });

    test('error: a message and Try again', async ({ page }) => {
      // Fails until it "recovers" (StrictMode repeats the first request in development; see spend.spec).
      let apiDown = true;
      await page.route(SUGGESTIONS_API, (route: Route) =>
        apiDown ? route.fulfill({ status: 500, body: 'boom' }) : route.continue(),
      );
      await page.goto('/categorize');
      await expect(page.getByRole('alert')).toHaveText(/Couldn't load suggestions/);
      apiDown = false;
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(page.getByText('Nothing suggested yet')).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
    });

    test('empty: nothing imported yet', async ({ page }) => {
      await page.route(SUGGESTIONS_API, (route: Route) =>
        route.fulfill({ json: list({ uncategorized: { lines: 0, descriptions: 0 }, nothingImported: true }) }),
      );
      await page.goto('/categorize');
      await expect(page.getByText('No invoice lines yet')).toBeVisible();
      await page.getByRole('link', { name: 'Import a CSV' }).click();
      await expect(page.getByLabel('CSV file')).toBeVisible();
    });
  });
});
