import { describe, expect, it } from 'vitest';
import { HealthResponse } from '@spend-lens/shared';
import { buildApp } from './app';

describe('GET /health', () => {
  it('returns 200 with status ok', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/health' });

    expect(res.statusCode).toBe(200);
    expect(HealthResponse.parse(res.json())).toEqual({ status: 'ok' });

    await app.close();
  });
});
