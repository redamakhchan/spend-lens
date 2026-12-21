import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

async function upload(page: Page, file: string) {
  await page.goto('/');
  await page.getByLabel('CSV file').setInputFiles(fixture(file));
  await page.getByRole('button', { name: 'Import' }).click();
}

const rejectedTable = (page: Page) => page.getByRole('table', { name: 'Rejected rows' });

test('import a file with 2 bad rows and see what was rejected and why', async ({ page }) => {
  await upload(page, 'invoice-lines-100-2-bad.csv');

  await expect(page.getByRole('status').filter({ hasText: 'imported' })).toHaveText('98 imported, 2 rejected');

  const table = rejectedTable(page);
  await expect(table.getByRole('columnheader')).toHaveText(['Row', 'Column', 'Reason']);
  const rows = table.getByRole('row').filter({ has: page.getByRole('cell') });
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).getByRole('cell')).toHaveText(['5', 'date', /valid date/i]);
  await expect(rows.nth(1).getByRole('cell')).toHaveText(['37', 'quantity', /greater than 0/i]);
});

test('import a valid file', async ({ page }) => {
  await upload(page, 'invoice-lines-100.csv');

  await expect(page.getByRole('status').filter({ hasText: 'imported' })).toHaveText('100 imported, 0 rejected');
  await expect(rejectedTable(page)).toHaveCount(0);
});

test('reject a file that is not a CSV', async ({ page }) => {
  await upload(page, 'not-a-csv.txt');

  await expect(page.getByRole('alert')).toContainText('Only CSV files are accepted');
  await expect(page.getByRole('status').filter({ hasText: 'imported' })).toHaveCount(0);
});

test('disable the button while the file uploads', async ({ page }) => {
  // Hold the request so the in-progress state can be seen.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/imports', async (route) => {
    await held;
    await route.continue();
  });

  await upload(page, 'invoice-lines-100.csv');

  await expect(page.getByRole('button', { name: 'Importing…' })).toBeDisabled();
  release();
  await expect(page.getByRole('status').filter({ hasText: 'imported' })).toHaveText('100 imported, 0 rejected');
});

test('show an error when the server fails', async ({ page }) => {
  await page.route('**/api/imports', (route) => route.fulfill({ status: 500, body: 'boom' }));

  await upload(page, 'invoice-lines-100.csv');

  await expect(page.getByRole('alert')).toHaveText('Import failed, try again');
});
