import { type ApiError, type Overview, OverviewQuery } from '@spend-lens/shared';
import type { FastifyInstance } from 'fastify';
import { findOverview } from './query';

export async function overviewRoutes(app: FastifyInstance) {
  app.get<{ Reply: Overview | ApiError }>('/overview', async (req, reply) => {
    const parsed = OverviewQuery.safeParse(req.query);
    if (!parsed.success) {
      const message = parsed.error.issues.map((i) => `${i.path.join('.') || 'query'}: ${i.message}`).join('; ');
      return reply.code(400).send({ message });
    }
    return findOverview(app.db, parsed.data);
  });
}
