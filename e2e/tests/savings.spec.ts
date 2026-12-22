import { expect, test, type Locator, type Page, type Route } from '@playwright/test';

/*
 * Expected values come from e2e/fixtures/invoice-lines-200.csv (seed 42, 200 rows, all USD, all 2026),
 * loaded by data.setup.ts. They were computed once from the CSV with exact decimals, separately
 * from the app's SQL. No two amounts or savings tie, so every order below is unambiguous.
 *
 *   all spend ..... $120,958.32 · 89 suppliers
 *   tail, under $10,000 (default): 87 suppliers · $77,152.73 · 63.8% of spend
 *     smallest first: Railpass Express $25.93 · Aqua Pure Water Delivery $58.28 · Signalpath Analytics $71.40
 *     50th Swift Notary $520.34 · 51st Signal Boost Repeaters $531.58 · 87th Quantia Advisory $8,454.18
 *     not tail: Lexmont Legal Advisors $16,794.10 · Harrow & Finch LLP $27,011.49
 *   tail, under $1,000: 65 suppliers · $22,976.66 · 19.0% (65th Nextday Parcel $980.00)
 *   price differences: 33 descriptions · possible saving $4,059.49 · 3.4% of spend
 *     largest saving first:
 *       Mobile plan (per line, monthly)  4 suppliers · lowest $37.10 (Clearwater Utilities) · highest $45.11 · saving $710.54
 *       Plywood sheet 18mm               4 suppliers · lowest $44.71 (Polymera Plastics Incorporated) · highest $56.35 · $546.60
 *       Antivirus license (annual)       3 suppliers · lowest $40.42 (BlueRiver Software LLC) · highest $53.84 · $375.68
 *       ... last: Ballpoint pens (box of 50) $2.38
 *     Mobile plan by supplier, cheapest first (price · lines · quantity · spend · saving):
 *       Clearwater Utilities $37.10 · 1 · 76 · $2,819.60 · $0.00
 *       Wavecall Mobile      $42.94 · 1 · 70 · $3,005.80 · $408.80
 *       Coolwater Dispensers $44.99 · 4 · 22 · $989.78   · $173.58
 *       Recycle Right        $45.11 · 3 · 16 · $721.76   · $128.16
 */

const TAIL_API = /\/api\/savings\/tail(\?|$)/;
const PRICES_API = /\/api\/savings\/prices(\?|$)/;

const region = (within: Page | Locator, name: string) => within.getByRole('region', { name, exact: true });
const tail = (page: Page) => region(page, 'Tail spend');
const prices = (page: Page) => region(page, 'Price differences');
const bodyRows = (page: Page, table: string) => page.getByRole('table', { name: table, exact: true }).locator('tbody > tr');
const tailRows = (page: Page) => bodyRows(page, 'Tail suppliers');
const priceRows = (page: Page) => bodyRows(page, 'Descriptions bought at different prices');

async function open(page: Page, query = '') {
  await page.goto(`/savings${query}`);
  await expect(page.getByRole('heading', { name: 'Savings', level: 1 })).toBeVisible();
  await expect(region(tail(page), 'Tail suppliers')).toBeVisible();
  await expect(region(prices(page), 'Possible saving')).toBeVisible();
}

async function setUnder(page: Page, amount: string) {
  await tail(page).getByLabel('Yearly spend under').fill(amount);
  await tail(page).getByRole('button', { name: 'Apply' }).click();
}

// Minimal valid responses, for the mocked states.
const tailResponse = (over: Record<string, unknown> = {}) => ({
  year: 2026,
  currency: 'USD',
  years: [2026],
  currencies: ['USD'],
  under: '10000.00',
  suppliers: 1,
  amount: '100.00',
  spend: '200.00',
  allSuppliers: 2,
  page: 1,
  rows: [{ supplier: 'Small Supplier', amount: '100.00', lines: 1 }],
  ...over,
});

const pricesResponse = (over: Record<string, unknown> = {}) => ({
  year: 2026,
  currency: 'USD',
  years: [2026],
  currencies: ['USD'],
  descriptions: 0,
  saving: '0.00',
  spend: '200.00',
  page: 1,
  rows: [],
  ...over,
});

test.describe('savings', () => {
  test('is reachable from the nav', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Savings' }).click();
    await expect(page).toHaveURL(/\/savings$/);
    await expect(page.getByRole('heading', { name: 'Savings', level: 1 })).toBeVisible();
  });

  test.describe('tail spend', () => {
    test('counts the suppliers under $10,000 a year by default, with their total and share', async ({ page }) => {
      await open(page);
      await expect(tail(page).getByLabel('Yearly spend under')).toHaveValue('10000');
      await expect(region(tail(page), 'Tail suppliers')).toContainText('87');
      await expect(region(tail(page), 'Tail suppliers')).toContainText('of 89');
      await expect(region(tail(page), 'Tail spend total')).toContainText('$77,152.73');
      await expect(region(tail(page), 'Share of spend')).toContainText('63.8%');
    });

    test('lists the tail suppliers, smallest first, 50 a page', async ({ page }) => {
      await open(page);
      const rows = tailRows(page);
      await expect(rows).toHaveCount(50);
      await expect(rows.nth(0)).toContainText('Railpass Express');
      await expect(rows.nth(0)).toContainText('$25.93');
      await expect(rows.nth(1)).toContainText('Aqua Pure Water Delivery');
      await expect(rows.nth(2)).toContainText('Signalpath Analytics');
      await expect(rows.nth(49)).toContainText('Swift Notary');
      await expect(rows.nth(49)).toContainText('$520.34');
      await expect(tail(page).getByText('Showing 1–50 of 87', { exact: true })).toBeVisible();
      await expect(tail(page).getByRole('button', { name: 'Previous' })).toBeDisabled();

      await tail(page).getByRole('button', { name: 'Next' }).click();
      await expect(tail(page).getByText('Showing 51–87 of 87', { exact: true })).toBeVisible();
      await expect(rows).toHaveCount(37);
      await expect(rows.nth(0)).toContainText('Signal Boost Repeaters');
      await expect(rows.nth(36)).toContainText('Quantia Advisory');
      await expect(rows.nth(36)).toContainText('$8,454.18');
      await expect(tail(page)).not.toContainText('Lexmont Legal Advisors');
      await expect(tail(page).getByRole('button', { name: 'Next' })).toBeDisabled();
    });

    test('a new amount updates the numbers and the URL, and survives a reload', async ({ page }) => {
      await open(page);
      await setUnder(page, '1000');
      await expect(page).toHaveURL(/\/savings\?under=1000\.00$/);
      await expect(region(tail(page), 'Tail suppliers')).toContainText('65');
      await expect(region(tail(page), 'Tail spend total')).toContainText('$22,976.66');
      await expect(region(tail(page), 'Share of spend')).toContainText('19.0%');

      await page.reload();
      await expect(tail(page).getByLabel('Yearly spend under')).toHaveValue('1000');
      await expect(region(tail(page), 'Tail spend total')).toContainText('$22,976.66');
      await tail(page).getByRole('button', { name: 'Next' }).click();
      await expect(tailRows(page).last()).toContainText('Nextday Parcel');
    });

    test('a new amount goes back to the first page', async ({ page }) => {
      await open(page);
      await tail(page).getByRole('button', { name: 'Next' }).click();
      await expect(tail(page).getByText('Showing 51–87 of 87', { exact: true })).toBeVisible();
      await setUnder(page, '1000');
      await expect(tail(page).getByText('Showing 1–50 of 65', { exact: true })).toBeVisible();
    });

    test('an amount that is not a positive money value is refused on the page', async ({ page }) => {
      await open(page);
      await setUnder(page, '0');
      await expect(tail(page).getByRole('alert')).toContainText('more than 0');
      await expect(page).toHaveURL(/\/savings$/);
      await expect(region(tail(page), 'Tail spend total')).toContainText('$77,152.73');
    });

    test('ignores a bad amount in the URL', async ({ page }) => {
      await open(page, '?under=lots');
      await expect(tail(page).getByLabel('Yearly spend under')).toHaveValue('10000');
      await expect(region(tail(page), 'Tail spend total')).toContainText('$77,152.73');
    });

    test('nothing under the amount', async ({ page }) => {
      await open(page, '?under=10.00');
      await expect(region(tail(page), 'Tail suppliers')).toContainText('0');
      await expect(tail(page).getByText('No supplier spent under $10.00 in 2026')).toBeVisible();
      await expect(page.getByRole('table', { name: 'Tail suppliers' })).toHaveCount(0);
    });
  });

  test.describe('price differences', () => {
    test('counts the descriptions bought at different prices, with the possible saving', async ({ page }) => {
      await open(page);
      await expect(region(prices(page), 'Descriptions with different prices')).toContainText('33');
      await expect(region(prices(page), 'Possible saving')).toContainText('$4,059.49');
      await expect(region(prices(page), 'Possible saving')).toContainText('3.4% of spend');
      await expect(prices(page)).toContainText('lowest unit price');
    });

    test('lists them, largest saving first', async ({ page }) => {
      await open(page);
      const rows = priceRows(page);
      await expect(rows).toHaveCount(33);
      const expected = [
        ['Mobile plan (per line, monthly)', '4', '$37.10', 'Clearwater Utilities', '$45.11', '$710.54'],
        ['Plywood sheet 18mm', '4', '$44.71', 'Polymera Plastics Incorporated', '$56.35', '$546.60'],
        ['Antivirus license (annual)', '3', '$40.42', 'BlueRiver Software LLC', '$53.84', '$375.68'],
      ];
      for (const [i, texts] of expected.entries()) {
        for (const text of texts) await expect(rows.nth(i)).toContainText(text);
      }
      await expect(rows.last()).toContainText('Ballpoint pens (box of 50)');
      await expect(rows.last()).toContainText('$2.38');
      await expect(prices(page).getByText(/^Showing /)).toHaveText('Showing 1–33 of 33');
    });

    test('a row opens to each supplier\'s price, cheapest first', async ({ page }) => {
      await open(page);
      const toggle = prices(page).getByRole('button', { name: 'Suppliers for Mobile plan (per line, monthly)', exact: true });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');

      const detail = bodyRows(page, 'Prices for Mobile plan (per line, monthly)');
      await expect(detail).toHaveCount(4);
      const expected = [
        ['Clearwater Utilities', '$37.10', '76', '$2,819.60', '$0.00'],
        ['Wavecall Mobile', '$42.94', '70', '$3,005.80', '$408.80'],
        ['Coolwater Dispensers', '$44.99', '22', '$989.78', '$173.58'],
        ['Recycle Right', '$45.11', '16', '$721.76', '$128.16'],
      ];
      for (const [i, texts] of expected.entries()) {
        for (const text of texts) await expect(detail.nth(i)).toContainText(text);
      }

      await toggle.click();
      await expect(page.getByRole('table', { name: 'Prices for Mobile plan (per line, monthly)' })).toHaveCount(0);
    });

    test('nothing bought at different prices', async ({ page }) => {
      await page.route(PRICES_API, (route: Route) => route.fulfill({ json: pricesResponse() }));
      await open(page);
      await expect(prices(page).getByText('No description was bought from several suppliers at different prices in 2026')).toBeVisible();
      await expect(page.getByRole('table', { name: 'Descriptions bought at different prices' })).toHaveCount(0);
    });
  });

  test('hides the year and currency pickers when the data has one of each', async ({ page }) => {
    await open(page);
    await expect(page.getByLabel('Year', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Currency', { exact: true })).toHaveCount(0);
  });

  test('with several years: a picker, kept in the URL, sent to both sections', async ({ page }) => {
    const requested: string[] = [];
    const yearOf = (route: Route) => new URL(route.request().url()).searchParams.get('year');
    await page.route(TAIL_API, (route: Route) => {
      requested.push(`tail:${yearOf(route)}`);
      const year = yearOf(route) === '2025' ? 2025 : 2026;
      return route.fulfill({
        json: tailResponse({ year, years: [2026, 2025], amount: year === 2025 ? '25.00' : '100.00' }),
      });
    });
    await page.route(PRICES_API, (route: Route) => {
      requested.push(`prices:${yearOf(route)}`);
      const year = yearOf(route) === '2025' ? 2025 : 2026;
      return route.fulfill({ json: pricesResponse({ year, years: [2026, 2025] }) });
    });

    await open(page);
    await expect(page.getByLabel('Year', { exact: true })).toHaveValue('2026');
    await expect(region(tail(page), 'Tail spend total')).toContainText('$100.00');

    await page.getByLabel('Year', { exact: true }).selectOption('2025');
    await expect(page).toHaveURL(/\/savings\?year=2025$/);
    await expect(region(tail(page), 'Tail spend total')).toContainText('$25.00');
    expect(requested).toEqual(expect.arrayContaining(['tail:2025', 'prices:2025']));

    await page.reload();
    await expect(page.getByLabel('Year', { exact: true })).toHaveValue('2025');
    await expect(region(tail(page), 'Tail spend total')).toContainText('$25.00');
  });

  test.describe('states', () => {
    test('loading: a placeholder until the numbers arrive', async ({ page }) => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(TAIL_API, async (route) => {
        await held;
        await route.continue();
      });

      await page.goto('/savings');
      await expect(tail(page).getByText('Loading tail spend…')).toBeVisible();

      release();
      await expect(region(tail(page), 'Tail spend total')).toContainText('$77,152.73');
      await expect(page.getByText('Loading tail spend…')).toHaveCount(0);
    });

    test('empty: nothing imported yet', async ({ page }) => {
      const empty = { year: null, currency: null, years: [], currencies: [], spend: '0.00' };
      await page.route(TAIL_API, (route: Route) =>
        route.fulfill({ json: tailResponse({ ...empty, suppliers: 0, amount: '0.00', allSuppliers: 0, rows: [] }) }),
      );
      await page.route(PRICES_API, (route: Route) => route.fulfill({ json: pricesResponse(empty) }));

      await page.goto('/savings');
      await expect(page.getByText('No invoice lines yet')).toBeVisible();
      await expect(tail(page)).toHaveCount(0);
      await page.getByRole('link', { name: 'Import a CSV' }).click();
      await expect(page.getByLabel('CSV file')).toBeVisible();
    });

    test('error: a message and Try again, per section', async ({ page }) => {
      // Fails until it "recovers" (StrictMode repeats the first request in development; see spend.spec).
      let apiDown = true;
      await page.route(PRICES_API, (route: Route) => (apiDown ? route.fulfill({ status: 500, body: 'boom' }) : route.continue()));

      await page.goto('/savings');
      await expect(prices(page).getByRole('alert')).toHaveText(/Couldn't load price differences/);
      await expect(region(tail(page), 'Tail spend total')).toContainText('$77,152.73');

      apiDown = false;
      await prices(page).getByRole('button', { name: 'Try again' }).click();
      await expect(region(prices(page), 'Possible saving')).toContainText('$4,059.49');
      await expect(page.getByRole('alert')).toHaveCount(0);
    });
  });
});
