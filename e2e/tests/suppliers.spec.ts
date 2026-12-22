import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';

/*
 * These tests change data (merges rewrite supplier names), so they run in their own project,
 * after `read`, one at a time, and each starts by re-importing a small hand-written fixture:
 * e2e/fixtures/invoice-lines-suppliers.csv (26 lines, all USD).
 *
 *   supplier totals ............ Northwind Traders 4,000 · Meridian Consulting Group 3,500 · ACME Corp 3,000 (3 lines)
 *                                Globex Supplies 2,800 · Initech Software 2,600 · Acme Corporation 2,400 (2 lines)
 *                                Umbrella Facilities 2,200 · Vertex Computing Inc. 2,000 · VERTEX COMPUTING INC 1,800
 *                                Stark Logistics 1,600 | 11th and below: Meridian Consluting Group 1,500 (a typo:
 *                                not grouped) · Wayne Office 1,200 · Hooli Travel 900 · ACME corp. 150 (1 line)
 *   suggested groups ........... ACME Corp (ACME Corp, Acme Corporation, ACME corp.; 6 lines)
 *                                Vertex Computing Inc. (with VERTEX COMPUTING INC; 2 lines, tie broken by spend)
 *   ACME Corp + Acme Corporation  = 5,400.00, 5 lines: first in the top 10
 *   all three ACME names ........ = 5,550.00, 6 lines
 */

test.describe.configure({ mode: 'default' }); // in order, in one worker: the tests share the database

const FIXTURE = 'invoice-lines-suppliers.csv';

test.beforeEach(async ({ request }) => {
  const res = await request.post('/api/imports', {
    multipart: {
      file: { name: FIXTURE, mimeType: 'text/csv', buffer: readFileSync(new URL(`../fixtures/${FIXTURE}`, import.meta.url)) },
    },
  });
  expect(res.status(), await res.text()).toBe(200);
  expect(await res.json()).toMatchObject({ imported: 26, rejected: 0 });
});

/** Every line whose supplier contains "acme", before any merge (JS sort order). */
const ACME_BEFORE = ['ACME Corp', 'ACME Corp', 'ACME Corp', 'ACME corp.', 'Acme Corporation', 'Acme Corporation'].sort();

const GROUPS_API = /\/api\/supplier-groups(\?|$)/;

const group = (page: Page, suggested: string) => page.getByRole('region', { name: `Suggested group: ${suggested}`, exact: true });
const include = (page: Page, name: string) => page.getByRole('checkbox', { name: `Include ${name}`, exact: true });
const keep = (page: Page, name: string) => page.getByRole('radio', { name: `Keep ${name}`, exact: true });
const history = (page: Page) => page.getByRole('region', { name: 'Recent merges', exact: true });
const topSuppliers = (page: Page) => page.getByRole('region', { name: 'Top 10 suppliers', exact: true }).getByRole('listitem');

async function openSuppliers(page: Page) {
  await page.goto('/suppliers');
  await expect(page.getByRole('heading', { name: 'Suppliers', level: 1 })).toBeVisible();
}

/** The top 10 on the overview, as "name amount" pairs. */
async function topTen(page: Page) {
  await page.goto('/overview');
  await expect(topSuppliers(page)).toHaveCount(10);
  return (await topSuppliers(page).allInnerTexts()).map((text) => text.replace(/\s*\d+ lines?\s*/, ' ').trim());
}

/**
 * The supplier name on every table row for a supplier search, sorted in JS: these tests are
 * about which names the lines carry, not the database's collation order.
 */
async function tableSuppliers(page: Page, search: string) {
  await page.goto(`/spend?supplier=${encodeURIComponent(search)}`);
  await expect(page.getByText(/^Showing /)).toBeVisible();
  const names = await page.getByRole('table', { name: 'Invoice lines' }).locator('tbody td:nth-child(2)').allTextContents();
  return names.sort();
}

async function mergeAcmePair(page: Page) {
  await openSuppliers(page);
  await include(page, 'ACME corp.').uncheck();
  await group(page, 'ACME Corp').getByRole('button', { name: 'Merge 2 names into ACME Corp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Merged 2 names into ACME Corp (5 lines)' })).toBeVisible();
}

test.describe('supplier cleanup', () => {
  test('is reachable from the nav', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Suppliers' }).click();
    await expect(page).toHaveURL(/\/suppliers$/);
    await expect(page.getByRole('heading', { name: 'Suppliers', level: 1 })).toBeVisible();
  });

  test('suggests groups of names that differ only in case, punctuation and legal suffix', async ({ page }) => {
    await openSuppliers(page);
    await expect(page.getByRole('region', { name: /^Suggested group: / })).toHaveCount(2);

    const acme = group(page, 'ACME Corp');
    for (const name of ['ACME Corp', 'Acme Corporation', 'ACME corp.']) {
      await expect(include(page, name)).toBeChecked();
      await expect(acme).toContainText(name);
    }
    await expect(keep(page, 'ACME Corp')).toBeChecked();
    await expect(acme).toContainText('$3,000.00');
    await expect(acme).toContainText('$2,400.00');

    await expect(group(page, 'Vertex Computing Inc.')).toContainText('VERTEX COMPUTING INC');
    await expect(keep(page, 'Vertex Computing Inc.')).toBeChecked();

    // A typo is not caught by the rule: no group for it.
    await expect(page.getByRole('region', { name: /Meridian/ })).toHaveCount(0);
  });

  test('merge "ACME Corp" and "Acme Corporation": one supplier in the top 10', async ({ page }) => {
    const before = await topTen(page);
    expect(before).toContain('ACME Corp $3,000.00');
    expect(before).toContain('Acme Corporation $2,400.00');

    await mergeAcmePair(page);

    const after = await topTen(page);
    expect(after[0]).toBe('ACME Corp $5,400.00');
    expect(after.filter((s) => /acme/i.test(s))).toEqual(['ACME Corp $5,400.00']);
    expect(after).toContain('Meridian Consluting Group $1,500.00'); // moved up into 10th
  });

  test('a merge updates every line', async ({ page }) => {
    expect(await tableSuppliers(page, 'acme')).toEqual(ACME_BEFORE);

    await mergeAcmePair(page);

    expect(await tableSuppliers(page, 'acme')).toEqual(
      ['ACME Corp', 'ACME Corp', 'ACME Corp', 'ACME Corp', 'ACME Corp', 'ACME corp.'].sort(),
    );
    await page.goto('/spend?supplier=Corporation');
    await expect(page.getByText('No lines match these filters')).toBeVisible();
  });

  test('the merged group stays suggested while names are left in it', async ({ page }) => {
    await mergeAcmePair(page);
    const acme = group(page, 'ACME Corp');
    await expect(acme).toContainText('ACME corp.');
    await expect(acme).not.toContainText('Acme Corporation');
    await expect(acme).toContainText('$5,400.00');
  });

  test('Undo right after a merge puts every name back', async ({ page }) => {
    await mergeAcmePair(page);
    await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Undid the merge into ACME Corp' })).toBeVisible();
    await expect(include(page, 'Acme Corporation')).toBeVisible();

    const after = await topTen(page);
    expect(after).toContain('ACME Corp $3,000.00');
    expect(after).toContain('Acme Corporation $2,400.00');
    expect(await tableSuppliers(page, 'Corporation')).toEqual(['Acme Corporation', 'Acme Corporation']);
  });

  test('Recent merges lists each merge, and Undo there works after a reload', async ({ page }) => {
    await mergeAcmePair(page);
    await page.reload();

    const item = history(page).getByRole('listitem');
    await expect(item).toHaveCount(1);
    await expect(item).toContainText('ACME Corp');
    await expect(item).toContainText('Acme Corporation');
    await expect(item).toContainText('5 lines');

    await item.getByRole('button', { name: 'Undo' }).click();
    await expect(history(page).getByRole('listitem')).toHaveCount(0);
    await expect(include(page, 'Acme Corporation')).toBeVisible();
    expect(await topTen(page)).toContain('Acme Corporation $2,400.00');
  });

  test('another name can be kept, and all three names merged', async ({ page }) => {
    await openSuppliers(page);
    await keep(page, 'Acme Corporation').check();
    await group(page, 'ACME Corp').getByRole('button', { name: 'Merge 3 names into Acme Corporation', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Merged 3 names into Acme Corporation (6 lines)' })).toBeVisible();
    await expect(group(page, 'ACME Corp')).toHaveCount(0);

    const after = await topTen(page);
    expect(after[0]).toBe('Acme Corporation $5,550.00');
    expect(after.filter((s) => /acme/i.test(s))).toHaveLength(1);
  });

  test('needs at least two names to merge', async ({ page }) => {
    await openSuppliers(page);
    const vertex = group(page, 'Vertex Computing Inc.');
    await include(page, 'VERTEX COMPUTING INC').uncheck();
    await expect(vertex.getByRole('button', { name: /^Merge/ })).toBeDisabled();
  });

  test('the kept name is always a ticked one, even after unticking every name', async ({ page }) => {
    await openSuppliers(page);
    const acme = group(page, 'ACME Corp');
    for (const name of ['ACME Corp', 'Acme Corporation', 'ACME corp.']) await include(page, name).uncheck();
    await expect(acme.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(acme.getByRole('button', { name: /^Merge/ })).toBeDisabled();

    await include(page, 'Acme Corporation').check();
    await include(page, 'ACME Corp').check();
    await expect(keep(page, 'Acme Corporation')).toBeChecked();
    await acme.getByRole('button', { name: 'Merge 2 names into Acme Corporation', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Merged 2 names into Acme Corporation (5 lines)' })).toBeVisible();
  });

  test('a merge that a later merge built on must wait for that one to be undone', async ({ page }) => {
    await mergeAcmePair(page); // ACME Corp + Acme Corporation → ACME Corp
    await group(page, 'ACME Corp').getByRole('button', { name: 'Merge 2 names into ACME Corp', exact: true }).click(); // + ACME corp.
    await expect(page.getByRole('status').filter({ hasText: 'Merged 2 names into ACME Corp (6 lines)' })).toBeVisible();

    const items = history(page).getByRole('listitem');
    await expect(items).toHaveCount(2);
    await items.nth(1).getByRole('button', { name: 'Undo' }).click(); // the older one
    await expect(page.getByRole('alert')).toContainText('Undo the later merge first');
    await expect(items).toHaveCount(2);

    await items.nth(0).getByRole('button', { name: 'Undo' }).click();
    await expect(items).toHaveCount(1);
    await items.nth(0).getByRole('button', { name: 'Undo' }).click();
    await expect(items).toHaveCount(0);
    expect(await tableSuppliers(page, 'acme')).toEqual(ACME_BEFORE);
  });

  test.describe('states', () => {
    test('loading: a placeholder until the groups arrive', async ({ page }) => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(GROUPS_API, async (route) => {
        await held;
        await route.continue();
      });
      await page.goto('/suppliers');
      await expect(page.getByText('Loading suppliers…')).toBeVisible();
      release();
      await expect(group(page, 'ACME Corp')).toBeVisible();
      await expect(page.getByText('Loading suppliers…')).toHaveCount(0);
    });

    test('empty: no duplicate names', async ({ page }) => {
      await page.route(GROUPS_API, (route: Route) => route.fulfill({ json: { groups: [], suppliers: 12 } }));
      await openSuppliers(page);
      await expect(page.getByText('No duplicate names found')).toBeVisible();
      await expect(page.getByText('12 supplier names checked')).toBeVisible();
    });

    test('empty: nothing imported yet', async ({ page }) => {
      await page.route(GROUPS_API, (route: Route) => route.fulfill({ json: { groups: [], suppliers: 0 } }));
      await openSuppliers(page);
      await expect(page.getByText('No invoice lines yet')).toBeVisible();
      await page.getByRole('link', { name: 'Import a CSV' }).click();
      await expect(page.getByLabel('CSV file')).toBeVisible();
    });

    test('error: a message and Try again', async ({ page }) => {
      let apiDown = true; // until it "recovers" (StrictMode repeats the first request; see spend.spec)
      await page.route(GROUPS_API, (route: Route) => (apiDown ? route.fulfill({ status: 500, body: 'boom' }) : route.continue()));
      await page.goto('/suppliers');
      await expect(page.getByRole('alert')).toHaveText(/Couldn't load suppliers/);
      apiDown = false;
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(group(page, 'ACME Corp')).toBeVisible();
    });
  });
});
