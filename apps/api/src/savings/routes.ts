import { type ApiError, type PriceDifferences, PriceQuery, TailQuery, type TailSpend } from '@spend-lens/shared';
import type { FastifyInstance } from 'fastify';
import { findPriceDifferences, findTailSpend } from './query';

const badRequest = (error: { issues: { path: PropertyKey[]; message: string }[] }): ApiError => ({
  message: error.issues.map((i) => `${i.path.join('.') || 'query'}: ${i.message}`).join('; '),
});

export async function savingsRoutes(app: FastifyInstance) {
  app.get<{ Reply: TailSpend | ApiError }>('/savings/tail', async (req, reply) => {
    const parsed = TailQuery.safeParse(req.query);
    if (!parsed.success) return reply.code(400).send(badRequest(parsed.error));
    return findTailSpend(app.db, parsed.data);
  });

  app.get<{ Reply: PriceDifferences | ApiError }>('/savings/prices', async (req, reply) => {
    const parsed = PriceQuery.safeParse(req.query);
    if (!parsed.success) return reply.code(400).send(badRequest(parsed.error));
    return findPriceDifferences(app.db, parsed.data);
  });
}
