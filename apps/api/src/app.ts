import Fastify, { type FastifyServerOptions } from 'fastify';
import type { HealthResponse } from '@spend-lens/shared';
import { type Classifier, keywordClassifier } from './classification/classifier';
import { classificationRoutes } from './classification/routes';
import type { Db } from './db/client';
import { importRoutes } from './imports/routes';
import { overviewRoutes } from './overview/routes';
import { savingsRoutes } from './savings/routes';
import { spendRoutes } from './spend/routes';
import { supplierRoutes } from './suppliers/routes';

export interface AppOptions extends FastifyServerOptions {
  /** Database handle; tests pass one for the test database. */
  db: Db;
  /** Suggests categories; keywords unless given (tests never pass one that reaches the network). */
  classifier?: Classifier;
}

export function buildApp({ db, classifier = keywordClassifier, ...opts }: AppOptions) {
  const app = Fastify(opts);
  app.decorate('db', db);
  app.decorate('classifier', classifier);

  app.get<{ Reply: HealthResponse }>('/health', async () => ({ status: 'ok', classifier: classifier.info.kind }));
  app.register(importRoutes);
  app.register(spendRoutes);
  app.register(overviewRoutes);
  app.register(supplierRoutes);
  app.register(savingsRoutes);
  app.register(classificationRoutes);

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    classifier: Classifier;
  }
}
