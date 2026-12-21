import Fastify, { type FastifyServerOptions } from 'fastify';
import type { HealthResponse } from '@spend-lens/shared';

export function buildApp(opts: FastifyServerOptions = {}) {
  const app = Fastify(opts);

  app.get<{ Reply: HealthResponse }>('/health', async () => ({ status: 'ok' }));

  return app;
}
