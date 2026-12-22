import { expect, test, type Page, type Route } from '@playwright/test';

/*
 * Expected values come from e2e/fixtures/invoice-lines-200.csv (seed 42, 200 rows), loaded by
 * data.setup.ts. They were read once from Postgres after importing that file, so text order
 * follows the database collation (en_US.utf8). The fixture never changes: the seed is fixed.
 *
 *   total 200 rows · 4 pages · default sort date, newest first
 *   supplier contains "vertex" ........ 2 rows (Vertex Computing Inc, VERTEX COMPUTING INC.)
 *   category IT Hardware ............. 23 rows; by amount desc first: VERTEX COMPUTING INC. $1,450.26
 *   no category ....................... 9 rows
 *   2026-03-01 to 2026-03-31 ......... 19 rows
 *   amount 1,000 to 5,000 ............ 12 rows
 *   amount asc first .................. Daily Desk Store $15.61
 *   amount desc first ................. Harrow & Finch LLP $27,011.49; page 2 first: Resin Corner $304.32
 *   supplier asc first ................ ACME Corp
 *   date desc first ................... 2026-12-25 Folder Factory $18.88
 */

const API = /\/api\/invoice-lines(\?|$)/;
const COL = { date: 0, supplier: 1, category: 3, unitPrice: 5, amount: 6 } as const;

const table = (page: Page) => page.getByRole('table', { name: 'Invoice lines' });
const dataRows = (page: Page) => table(page).getByRole('row').filter({ has: page.getByRole('cell') });
const cell = (page: Page, row: number, col: number) => dataRows(page).nth(row).getByRole('cell').nth(col);
const header = (page: Page, name: string) => table(page).getByRole('columnheader', { name });
const sortBy = (page: Page, name: string) => header(page, name).getByRole('button').click();
const showing = (page: Page, text: string) => expect(page.getByText(text, { exact: true })).toBeVisible();
const searchParam = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);

async function open(page: Page, query = '') {
  await page.goto(`/spend${query}`);
  await expect(table(page)).toBeVisible();
}

test.describe('spend table', () => {
  test('is reachable from the home page and back', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Spend table' }).click();
    await expect(page).toHaveURL(/\/spend$/);
    await expect(page.getByRole('heading', { name: 'Spend', level: 1 })).toBeVisible();
    await page.getByRole('link', { name: 'Import' }).click();
    await expect(page.getByLabel('CSV file')).toBeVisible();
  });

  test('shows 50 rows a page, newest first, and pages forward and back', async ({ page }) => {
    await open(page);

    await showing(page, 'Showing 1–50 of 200');
    await expect(page.getByText('Page 1 of 4')).toBeVisible();
    await expect(dataRows(page)).toHaveCount(50);
    await expect(header(page, 'Date')).toHaveAttribute('aria-sort', 'descending');
    await expect(cell(page, 0, COL.date)).toHaveText('2026-12-25');
    await expect(cell(page, 0, COL.supplier)).toHaveText('Folder Factory');
    await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();

    await page.getByRole('button', { name: 'Next' }).click();
    await showing(page, 'Showing 51–100 of 200');
    await expect(page.getByText('Page 2 of 4')).toBeVisible();
    expect(searchParam(page, 'page')).toBe('2');

    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await showing(page, 'Showing 151–200 of 200');
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();

    await page.getByRole('button', { name: 'Previous' }).click();
    await showing(page, 'Showing 101–150 of 200');
  });

  test('sorts by a column, flips on the second click, and goes back to page 1', async ({ page }) => {
    await open(page, '?page=3');

    await sortBy(page, 'Amount');
    await expect(header(page, 'Amount')).toHaveAttribute('aria-sort', 'ascending');
    await expect(header(page, 'Date')).not.toHaveAttribute('aria-sort', /ascending|descending/);
    await showing(page, 'Showing 1–50 of 200');
    await expect(cell(page, 0, COL.supplier)).toHaveText('Daily Desk Store');
    await expect(cell(page, 0, COL.amount)).toHaveText('$15.61');

    await sortBy(page, 'Amount');
    await expect(header(page, 'Amount')).toHaveAttribute('aria-sort', 'descending');
    await expect(cell(page, 0, COL.supplier)).toHaveText('Harrow & Finch LLP');
    expect(searchParam(page, 'sort')).toBe('amount');
    expect(searchParam(page, 'dir')).toBe('desc');

    await sortBy(page, 'Supplier');
    await expect(header(page, 'Supplier')).toHaveAttribute('aria-sort', 'ascending');
    await expect(cell(page, 0, COL.supplier)).toHaveText('ACME Corp');
  });

  test('formats money with Intl.NumberFormat and the currency', async ({ page }) => {
    await open(page, '?sort=amount&dir=desc');
    await expect(cell(page, 0, COL.amount)).toHaveText('$27,011.49');
    await expect(cell(page, 0, COL.unitPrice)).toHaveText(/^\$[\d,]+\.\d{2}$/);
  });

  test.describe('filters', () => {
    test('supplier: contains, ignoring case', async ({ page }) => {
      await open(page);
      await page.getByLabel('Supplier').fill('vertex');
      await showing(page, 'Showing 1–2 of 2');
      await expect(dataRows(page).getByRole('cell').nth(COL.supplier)).toHaveText(/vertex/i);
      const suppliers = await dataRows(page).locator('td:nth-child(2)').allTextContents();
      expect(suppliers.sort()).toEqual(['VERTEX COMPUTING INC.', 'Vertex Computing Inc']);
      expect(searchParam(page, 'supplier')).toBe('vertex');
    });

    test('category', async ({ page }) => {
      await open(page);
      await page.getByLabel('Category').selectOption('IT Hardware');
      await showing(page, 'Showing 1–23 of 23');
      expect(searchParam(page, 'category')).toBe('IT Hardware');
    });

    test('uncategorized', async ({ page }) => {
      await open(page);
      await page.getByLabel('Category').selectOption({ label: 'Uncategorized' });
      await showing(page, 'Showing 1–9 of 9');
      await expect(cell(page, 0, COL.category)).toHaveText('Uncategorized');
    });

    test('date range', async ({ page }) => {
      await open(page);
      await page.getByLabel('From').fill('2026-03-01');
      await page.getByLabel('To').fill('2026-03-31');
      await showing(page, 'Showing 1–19 of 19');
      expect(searchParam(page, 'from')).toBe('2026-03-01');
      expect(searchParam(page, 'to')).toBe('2026-03-31');
    });

    test('amount range', async ({ page }) => {
      await open(page);
      await page.getByLabel('Min amount').fill('1000');
      await page.getByLabel('Max amount').fill('5000');
      await showing(page, 'Showing 1–12 of 12');
    });

    test('a filter change goes back to page 1, and Reset filters clears them all', async ({ page }) => {
      await open(page, '?page=2');
      await page.getByLabel('Category').selectOption('IT Hardware');
      await showing(page, 'Showing 1–23 of 23');
      expect(searchParam(page, 'page')).toBeNull();

      await page.getByRole('button', { name: 'Reset filters' }).click();
      await showing(page, 'Showing 1–50 of 200');
      await expect(page.getByLabel('Category')).toHaveValue('');
      await expect(page.getByRole('button', { name: 'Reset filters' })).toHaveCount(0);
    });
  });

  test('keeps filters, sort and page in the URL across a reload', async ({ page }) => {
    await open(page);
    await page.getByLabel('Category').selectOption('IT Hardware');
    await sortBy(page, 'Amount');
    await sortBy(page, 'Amount');
    await expect(cell(page, 0, COL.supplier)).toHaveText('VERTEX COMPUTING INC.');
    const url = page.url();

    await page.reload();

    expect(page.url()).toBe(url);
    await expect(page.getByLabel('Category')).toHaveValue('IT Hardware');
    await expect(header(page, 'Amount')).toHaveAttribute('aria-sort', 'descending');
    await showing(page, 'Showing 1–23 of 23');
    await expect(cell(page, 0, COL.supplier)).toHaveText('VERTEX COMPUTING INC.');
    await expect(cell(page, 0, COL.amount)).toHaveText('$1,450.26');
  });

  test('opens a shared link on the right page and sort', async ({ page }) => {
    await open(page, '?sort=amount&dir=desc&page=2');
    await showing(page, 'Showing 51–100 of 200');
    await expect(cell(page, 0, COL.supplier)).toHaveText('Resin Corner');
    await expect(cell(page, 0, COL.amount)).toHaveText('$304.32');
  });

  test('ignores bad URL parameters and keeps the good ones', async ({ page }) => {
    await open(page, '?page=abc&sort=nope&dir=sideways&category=IT%20Hardware');
    await showing(page, 'Showing 1–23 of 23');
    await expect(header(page, 'Date')).toHaveAttribute('aria-sort', 'descending');
  });

  test.describe('states', () => {
    test('loading: a skeleton table until the first page arrives', async ({ page }) => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(API, async (route) => {
        await held;
        await route.continue();
      });

      await page.goto('/spend');
      await expect(table(page)).toHaveAttribute('aria-busy', 'true');
      await expect(page.getByText('Loading invoice lines…')).toBeVisible();

      release();
      await showing(page, 'Showing 1–50 of 200');
      await expect(table(page)).toHaveAttribute('aria-busy', 'false');
    });

    test('updating: the previous rows stay while the next page loads', async ({ page }) => {
      await open(page);
      await showing(page, 'Showing 1–50 of 200');

      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(API, async (route) => {
        await held;
        await route.continue();
      });
      await page.getByRole('button', { name: 'Next' }).click();

      await expect(page.getByText('Updating…')).toBeVisible();
      await expect(cell(page, 0, COL.supplier)).toHaveText('Folder Factory');

      release();
      await showing(page, 'Showing 51–100 of 200');
      await expect(page.getByText('Updating…')).toHaveCount(0);
    });

    test('empty: no line matches the filters', async ({ page }) => {
      await open(page, '?supplier=zzz-no-such-supplier');
      await expect(page.getByText('No lines match these filters')).toBeVisible();
      await expect(dataRows(page)).toHaveCount(0);

      await page.getByRole('main').getByRole('button', { name: 'Reset filters' }).last().click();
      await showing(page, 'Showing 1–50 of 200');
    });

    test('empty: nothing imported yet', async ({ page }) => {
      await page.route(API, (route: Route) =>
        route.fulfill({ json: { rows: [], page: 1, pageSize: 50, total: 0 } }),
      );
      await page.goto('/spend');
      await expect(page.getByText('No invoice lines yet')).toBeVisible();
      await page.getByRole('link', { name: 'Import a CSV' }).click();
      await expect(page.getByLabel('CSV file')).toBeVisible();
    });

    test('page past the end', async ({ page }) => {
      await page.goto('/spend?page=99');
      await expect(page.getByText('This page is past the end')).toBeVisible();
      await page.getByRole('link', { name: 'Go to page 1' }).click();
      await showing(page, 'Showing 1–50 of 200');
    });

    test('error: a message and Try again', async ({ page }) => {
      // The API fails until it "recovers". (Not "only the first request": in development,
      // React StrictMode mounts twice and Query cancels and repeats the first request.)
      let apiDown = true;
      await page.route(API, (route: Route) => (apiDown ? route.fulfill({ status: 500, body: 'boom' }) : route.continue()));

      await page.goto('/spend');
      await expect(page.getByRole('alert')).toHaveText(/Couldn't load invoice lines/);

      apiDown = false;
      await page.getByRole('button', { name: 'Try again' }).click();
      await showing(page, 'Showing 1–50 of 200');
      await expect(page.getByRole('alert')).toHaveCount(0);
    });
  });
});
