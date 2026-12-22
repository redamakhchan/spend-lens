import { describe, expect, it } from 'vitest';
import { HealthResponse } from '@spend-lens/shared';
import { buildApp } from './app';
import { useTestDb } from './test/db';

const db = useTestDb();

describe('GET /health', () => {
  it('returns 200 with status ok and the classifier in use', async () => {
    const app = buildApp({ db });
    const res = await app.inject({ method: 'GET', url: '/health' });

    expect(res.statusCode).toBe(200);
    expect(HealthResponse.parse(res.json())).toEqual({ status: 'ok', classifier: 'keywords' });

    await app.close();
  });
});
