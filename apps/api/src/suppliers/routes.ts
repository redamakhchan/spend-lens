import {
  type ApiError,
  type SupplierGroups,
  type SupplierMerge,
  SupplierMergeParams,
  SupplierMergeRequest,
  type SupplierMerges,
} from '@spend-lens/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { findSupplierGroups, findSupplierMerges, mergeSuppliers, SupplierError, undoSupplierMerge } from './store';

const issues = (error: { issues: { path: PropertyKey[]; message: string }[] }) =>
  error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');

/** Known refusals become their status; anything else is a real error (500). */
async function refusalsAsStatus<T>(reply: FastifyReply, run: () => Promise<T>) {
  try {
    return await run();
  } catch (err) {
    if (err instanceof SupplierError) return reply.code(err.status).send({ message: err.message });
    throw err;
  }
}

export async function supplierRoutes(app: FastifyInstance) {
  app.get<{ Reply: SupplierGroups }>('/supplier-groups', async () => findSupplierGroups(app.db));

  app.get<{ Reply: SupplierMerges }>('/supplier-merges', async () => ({ merges: await findSupplierMerges(app.db) }));

  app.post<{ Reply: SupplierMerge | ApiError }>('/supplier-merges', async (req, reply) => {
    const parsed = SupplierMergeRequest.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ message: issues(parsed.error) });
    return refusalsAsStatus(reply, async () => reply.code(201).send(await mergeSuppliers(app.db, parsed.data)));
  });

  app.post<{ Reply: SupplierMerge | ApiError }>('/supplier-merges/:id/undo', async (req, reply) => {
    const parsed = SupplierMergeParams.safeParse(req.params);
    if (!parsed.success) return reply.code(400).send({ message: issues(parsed.error) });
    return refusalsAsStatus(reply, () => undoSupplierMerge(app.db, parsed.data.id));
  });
}
