import { expect, test, type Page, type Route } from '@playwright/test';

/*
 * Expected values come from e2e/fixtures/invoice-lines-200.csv (seed 42, 200 rows, all USD),
 * loaded by data.setup.ts. They were read once from Postgres (sum/count/group by on that file).
 *
 *   totals ........ $120,958.32 · 200 lines · 89 suppliers · 2026-01-09 to 2026-12-25
 *   by category (amount desc):
 *     Professional Services $53,752.38 (12) · Uncategorized $9,074.47 (9) · Raw Materials $8,882.55 (21)
 *     Utilities $8,821.52 (25) · Software & SaaS $8,065.30 (16) · Logistics & Freight $7,451.80 (18)
 *     IT Hardware $6,407.60 (23) · Facilities & Maintenance $6,334.43 (19) · Office Supplies $4,570.02 (22)
 *     Marketing $4,280.26 (15) · Travel $3,317.99 (20)
 *   top 10 suppliers (amount desc):
 *     Harrow & Finch LLP $27,011.49 · Lexmont Legal Advisors $16,794.10 · Quantia Advisory $8,454.18
 *     Polymera Plastics Incorporated $5,141.65 · BlueRiver Software LLC $3,759.06 · Corrugo Packaging $3,547.56
 *     SwiftShip Logistics Inc $3,235.95 · Wavecall Mobile $3,005.80 · Clearwater Utilities $2,819.60
 *     Atlas Facility Services $2,529.68   (11th, not shown: Gridpower Energy Inc. $2,332.66)
 */

const API = /\/api\/overview(\?|$)/;

const CATEGORIES: [string, string][] = [
  ['Professional Services', '$53,752.38'],
  ['Uncategorized', '$9,074.47'],
  ['Raw Materials', '$8,882.55'],
  ['Utilities', '$8,821.52'],
  ['Software & SaaS', '$8,065.30'],
  ['Logistics & Freight', '$7,451.80'],
  ['IT Hardware', '$6,407.60'],
  ['Facilities & Maintenance', '$6,334.43'],
  ['Office Supplies', '$4,570.02'],
  ['Marketing', '$4,280.26'],
  ['Travel', '$3,317.99'],
];

const SUPPLIERS: [string, string][] = [
  ['Harrow & Finch LLP', '$27,011.49'],
  ['Lexmont Legal Advisors', '$16,794.10'],
  ['Quantia Advisory', '$8,454.18'],
  ['Polymera Plastics Incorporated', '$5,141.65'],
  ['BlueRiver Software LLC', '$3,759.06'],
  ['Corrugo Packaging', '$3,547.56'],
  ['SwiftShip Logistics Inc', '$3,235.95'],
  ['Wavecall Mobile', '$3,005.80'],
  ['Clearwater Utilities', '$2,819.60'],
  ['Atlas Facility Services', '$2,529.68'],
];

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const categories = (page: Page) => region(page, 'Spend by category');
const suppliers = (page: Page) => region(page, 'Top 10 suppliers');
const showing = (page: Page, text: string) => expect(page.getByText(text, { exact: true })).toBeVisible();

async function open(page: Page, query = '') {
  await page.goto(`/overview${query}`);
  await expect(region(page, 'Total spend')).toBeVisible();
}

async function expectList(list: ReturnType<typeof categories>, expected: [string, string][]) {
  const items = list.getByRole('listitem');
  await expect(items).toHaveCount(expected.length);
  for (const [i, [name, amount]] of expected.entries()) {
    await expect(items.nth(i)).toContainText(name);
    await expect(items.nth(i)).toContainText(amount);
  }
}

// A minimal valid response, for the mocked states.
const overview = (over: Record<string, unknown> = {}) => ({
  currency: 'USD',
  currencies: [{ currency: 'USD', amount: '100.00', lines: 1 }],
  totals: { amount: '100.00', lines: 1, suppliers: 1, from: '2026-01-01', to: '2026-01-01' },
  byCategory: [{ category: 'Travel', amount: '100.00', lines: 1 }],
  topSuppliers: [{ supplier: 'Only Supplier', amount: '100.00', lines: 1 }],
  ...over,
});

test.describe('overview', () => {
  test('is reachable from the nav', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Overview' }).click();
    await expect(page).toHaveURL(/\/overview$/);
    await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
  });

  test('shows the totals as cards', async ({ page }) => {
    await open(page);
    await expect(region(page, 'Total spend')).toContainText('$120,958.32');
    await expect(region(page, 'Invoice lines')).toContainText('200');
    await expect(region(page, 'Suppliers')).toContainText('89');
    await expect(region(page, 'Period')).toContainText(/2026-01-09.+2026-12-25/);
  });

  test('shows spend by category, largest first, with Uncategorized as its own row', async ({ page }) => {
    await open(page);
    await expectList(categories(page), CATEGORIES);
  });

  test('shows the top 10 suppliers, largest first', async ({ page }) => {
    await open(page);
    await expectList(suppliers(page), SUPPLIERS);
    await expect(suppliers(page)).not.toContainText('Gridpower Energy Inc.');
  });

  test('each section has a chart', async ({ page }) => {
    await open(page);
    await expect(categories(page).locator('.recharts-bar-rectangle')).toHaveCount(CATEGORIES.length);
    await expect(suppliers(page).locator('.recharts-bar-rectangle')).toHaveCount(SUPPLIERS.length);
  });

  test('clicking a category opens the table filtered by it', async ({ page }) => {
    await open(page);
    await categories(page).getByRole('link', { name: 'IT Hardware', exact: true }).click();
    await expect(page).toHaveURL(/\/spend\?category=IT\+Hardware$/);
    // By role, not getByLabel('Category'): that also matches the overview's "Spend by category"
    // section, which can still be mounted for a moment after the URL changes.
    await expect(page.getByRole('combobox', { name: 'Category', exact: true })).toHaveValue('IT Hardware');
    await showing(page, 'Showing 1–23 of 23');
  });

  test('clicking a category bar opens the table filtered by it', async ({ page }) => {
    await open(page);
    await categories(page).locator('[data-category="IT Hardware"]').click();
    await expect(page).toHaveURL(/\/spend\?category=IT\+Hardware$/);
    await showing(page, 'Showing 1–23 of 23');
  });

  test('clicking Uncategorized opens the table filtered to lines with no category', async ({ page }) => {
    await open(page);
    await categories(page).getByRole('link', { name: 'Uncategorized', exact: true }).click();
    await expect(page).toHaveURL(/\/spend\?category=none$/);
    await showing(page, 'Showing 1–9 of 9');
  });

  test('suppliers are not links (exact names; the table filter is "contains")', async ({ page }) => {
    await open(page);
    await expect(suppliers(page).getByRole('link')).toHaveCount(0);
  });

  test('hides the currency picker when the data has one currency', async ({ page }) => {
    await open(page);
    await expect(page.getByLabel('Currency')).toHaveCount(0);
  });

  test('with several currencies: a picker, kept in the URL, never mixing amounts', async ({ page }) => {
    const requested: (string | null)[] = [];
    await page.route(API, (route: Route) => {
      const currency = new URL(route.request().url()).searchParams.get('currency');
      requested.push(currency);
      const currencies = [
        { currency: 'USD', amount: '900.00', lines: 9 },
        { currency: 'EUR', amount: '50.00', lines: 1 },
      ];
      return route.fulfill({
        json:
          currency === 'EUR'
            ? overview({
                currency: 'EUR',
                currencies,
                totals: { amount: '50.00', lines: 1, suppliers: 1, from: '2026-02-01', to: '2026-02-01' },
                byCategory: [{ category: 'Travel', amount: '50.00', lines: 1 }],
                topSuppliers: [{ supplier: 'Euro Supplier', amount: '50.00', lines: 1 }],
              })
            : overview({
                currencies,
                totals: { amount: '900.00', lines: 9, suppliers: 1, from: '2026-01-01', to: '2026-01-09' },
              }),
      });
    });

    await open(page);
    await expect(region(page, 'Total spend')).toContainText('$900.00');
    await expect(page.getByLabel('Currency')).toHaveValue('USD');

    await page.getByLabel('Currency').selectOption('EUR');
    await expect(page).toHaveURL(/\/overview\?currency=EUR$/);
    await expect(region(page, 'Total spend')).toContainText('€50.00');
    await expect(suppliers(page)).toContainText('Euro Supplier');
    expect(requested).toContain('EUR');

    await page.reload();
    await expect(page.getByLabel('Currency')).toHaveValue('EUR');
    await expect(region(page, 'Total spend')).toContainText('€50.00');
  });

  test('ignores a bad currency in the URL', async ({ page }) => {
    await open(page, '?currency=not-a-code');
    await expect(region(page, 'Total spend')).toContainText('$120,958.32');
  });

  test.describe('states', () => {
    test('loading: a placeholder until the numbers arrive', async ({ page }) => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(API, async (route) => {
        await held;
        await route.continue();
      });

      await page.goto('/overview');
      await expect(page.getByText('Loading overview…')).toBeVisible();

      release();
      await expect(region(page, 'Total spend')).toContainText('$120,958.32');
      await expect(page.getByText('Loading overview…')).toHaveCount(0);
    });

    test('empty: nothing imported yet', async ({ page }) => {
      await page.route(API, (route: Route) =>
        route.fulfill({
          json: overview({
            currency: null,
            currencies: [],
            totals: { amount: '0.00', lines: 0, suppliers: 0, from: null, to: null },
            byCategory: [],
            topSuppliers: [],
          }),
        }),
      );
      await page.goto('/overview');
      await expect(page.getByText('No invoice lines yet')).toBeVisible();
      await expect(region(page, 'Total spend')).toHaveCount(0);
      await page.getByRole('link', { name: 'Import a CSV' }).click();
      await expect(page.getByLabel('CSV file')).toBeVisible();
    });

    test('error: a message and Try again', async ({ page }) => {
      // Fails until it "recovers" (StrictMode repeats the first request in development; see spend.spec).
      let apiDown = true;
      await page.route(API, (route: Route) => (apiDown ? route.fulfill({ status: 500, body: 'boom' }) : route.continue()));

      await page.goto('/overview');
      await expect(page.getByRole('alert')).toHaveText(/Couldn't load the overview/);

      apiDown = false;
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(region(page, 'Total spend')).toContainText('$120,958.32');
      await expect(page.getByRole('alert')).toHaveCount(0);
    });
  });
});
