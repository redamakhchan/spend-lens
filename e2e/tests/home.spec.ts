import { expect, test } from '@playwright/test';

test('home page loads and shows the API is healthy', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Spend Lens', level: 1 })).toBeVisible();
  await expect(page.getByText('API: ok')).toBeVisible();
});
