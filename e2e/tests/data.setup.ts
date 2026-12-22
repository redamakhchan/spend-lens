import { readFileSync } from 'node:fs';
import { expect, test as setup } from '@playwright/test';

// Imports replace all data, so loading this fixture resets the database to a known state
// for the read-only tests. It lives in the e2e database, never the dev one (see playwright.config.ts).
setup('load the 200-row fixture', async ({ request }) => {
  const res = await request.post('/api/imports', {
    multipart: {
      file: {
        name: 'invoice-lines-200.csv',
        mimeType: 'text/csv',
        buffer: readFileSync(new URL('../fixtures/invoice-lines-200.csv', import.meta.url)),
      },
    },
  });
  expect(res.status(), await res.text()).toBe(200);
  expect(await res.json()).toMatchObject({ imported: 200, rejected: 0 });
});
