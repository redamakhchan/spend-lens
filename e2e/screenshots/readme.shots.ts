import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

// README screenshots (see screenshots.config.ts). Each one waits for the page's data, not a timer.
const SEED = new URL('../../data/invoice-lines.csv', import.meta.url);
const OUT = new URL('../../assets/screenshots/', import.meta.url);

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  if (!existsSync(SEED)) throw new Error('data/invoice-lines.csv is missing: run `pnpm seed` first.');
  mkdirSync(OUT, { recursive: true });
  const res = await request.post('/api/imports', {
    multipart: { file: { name: 'invoice-lines.csv', mimeType: 'text/csv', buffer: readFileSync(SEED) } },
    timeout: 120_000,
  });
  expect(res.status(), await res.text()).toBe(200);
  expect(await res.json()).toMatchObject({ imported: 20_000, rejected: 0 });
});

const heading = (page: Page, name: string) => page.getByRole('heading', { name, level: 1 });
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

async function shoot(page: Page, name: string, ready: Locator[]) {
  for (const locator of ready) await expect(locator).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: new URL(`${name}.png`, OUT).pathname, animations: 'disabled' });
}

test('overview', async ({ page }) => {
  await page.goto('/overview');
  await shoot(page, 'overview', [region(page, 'Total spend'), region(page, 'Top 10 suppliers').getByRole('listitem').first()]);
});

test('spend, filtered and sorted', async ({ page }) => {
  await page.goto('/spend?category=IT+Hardware&sort=amount&dir=desc');
  await shoot(page, 'spend', [heading(page, 'Spend'), page.getByRole('table', { name: 'Invoice lines' }).locator('tbody tr').first()]);
});

test('suppliers', async ({ page }) => {
  await page.goto('/suppliers');
  await shoot(page, 'suppliers', [heading(page, 'Suppliers'), page.getByRole('region', { name: /^Suggested group: / }).first()]);
});

test('savings', async ({ page }) => {
  await page.goto('/savings');
  await shoot(page, 'savings', [
    heading(page, 'Savings'),
    page.getByRole('table', { name: 'Tail suppliers', exact: true }).locator('tbody tr').first(),
    page.getByRole('table', { name: 'Descriptions bought at different prices', exact: true }).locator('tbody tr').first(),
  ]);
});

test('savings, price differences with the top row open', async ({ page }) => {
  await page.goto('/savings');
  const prices = region(page, 'Price differences');
  const toggle = prices.getByRole('button', { name: /^Suppliers for / }).first();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(prices.getByRole('table', { name: /^Prices for / }).locator('tbody tr').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  // The section is long: scroll its top to the top of the window and keep one screen of it.
  await prices.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: new URL('savings-prices.png', OUT).pathname, animations: 'disabled' });
});

test('categorize, after a keyword run', async ({ page }) => {
  await page.goto('/categorize');
  await expect(heading(page, 'Categorize')).toBeVisible();
  await page.getByRole('button', { name: 'Suggest categories' }).click();
  await shoot(page, 'categorize', [page.getByRole('table', { name: 'Suggested categories', exact: true }).locator('tbody tr').first()]);
});
