import Fastify, { type FastifyServerOptions } from 'fastify';
import type { HealthResponse } from '@spend-lens/shared';
import type { Db } from './db/client';
import { importRoutes } from './imports/routes';
import { overviewRoutes } from './overview/routes';
import { spendRoutes } from './spend/routes';

export interface AppOptions extends FastifyServerOptions {
  /** Database handle; tests pass one for the test database. */
  db: Db;
}

export function buildApp({ db, ...opts }: AppOptions) {
  const app = Fastify(opts);
  app.decorate('db', db);

  app.get<{ Reply: HealthResponse }>('/health', async () => ({ status: 'ok' }));
  app.register(importRoutes);
  app.register(spendRoutes);
  app.register(overviewRoutes);

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
  }
}
