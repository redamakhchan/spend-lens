import { type ApiError, SpendQuery, type SpendPage } from '@spend-lens/shared';
import type { FastifyInstance } from 'fastify';
import { findSpendPage } from './query';

export async function spendRoutes(app: FastifyInstance) {
  app.get<{ Reply: SpendPage | ApiError }>('/invoice-lines', async (req, reply) => {
    const parsed = SpendQuery.safeParse(req.query);
    if (!parsed.success) {
      const message = parsed.error.issues.map((i) => `${i.path.join('.') || 'query'}: ${i.message}`).join('; ');
      return reply.code(400).send({ message });
    }
    return findSpendPage(app.db, parsed.data);
  });
}
