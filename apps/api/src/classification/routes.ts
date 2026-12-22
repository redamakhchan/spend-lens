import {
  type ApiError,
  CategorySuggestionParams,
  type CategorySuggestions,
  CategorySuggestionsQuery,
  CLASSIFY_BATCH,
  type SuggestionAccepted,
  type SuggestionRejected,
  type SuggestionRun,
} from '@spend-lens/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { ClassifierError } from './classifier';
import {
  acceptSuggestion,
  findSuggestions,
  findUnsuggested,
  rejectSuggestion,
  saveSuggestions,
  SuggestionError,
} from './store';

const issues = (error: { issues: { path: PropertyKey[]; message: string }[] }) =>
  error.issues.map((i) => `${i.path.join('.') || 'query'}: ${i.message}`).join('; ');

/** Known refusals become their status; anything else is a real error (500). */
async function refusalsAsStatus<T>(reply: FastifyReply, run: () => Promise<T>) {
  try {
    return await run();
  } catch (err) {
    if (err instanceof SuggestionError) return reply.code(err.status).send({ message: err.message });
    throw err;
  }
}

export async function classificationRoutes(app: FastifyInstance) {
  const { classifier } = app;

  /**
   * Classifies every uncategorized description without a suggestion, CLASSIFY_BATCH at a time,
   * saving each batch as it comes back. A batch the model can't classify stops the run with a
   * 502; batches saved before it are kept, and the message says how many.
   */
  app.post<{ Reply: SuggestionRun | ApiError }>('/category-suggestions/run', async (_req, reply) => {
    const todo = await findUnsuggested(app.db);
    let added = 0;
    for (let start = 0; start < todo.length; start += CLASSIFY_BATCH) {
      const batch = todo.slice(start, start + CLASSIFY_BATCH);
      try {
        const guesses = await classifier.classify(batch);
        added += await saveSuggestions(app.db, classifier.info.kind, batch, guesses);
      } catch (err) {
        if (!(err instanceof ClassifierError)) throw err;
        const kept = added > 0 ? ` (${added} suggestion${added === 1 ? '' : 's'} from earlier batches were saved)` : '';
        return reply.code(502).send({ message: `${err.message}${kept}` });
      }
    }
    return { added, classifier: classifier.info };
  });

  app.get<{ Reply: CategorySuggestions | ApiError }>('/category-suggestions', async (req, reply) => {
    const parsed = CategorySuggestionsQuery.safeParse(req.query);
    if (!parsed.success) return reply.code(400).send({ message: issues(parsed.error) });
    return findSuggestions(app.db, parsed.data.page, classifier.info);
  });

  app.post<{ Reply: SuggestionAccepted | ApiError }>('/category-suggestions/:id/accept', async (req, reply) => {
    const parsed = CategorySuggestionParams.safeParse(req.params);
    if (!parsed.success) return reply.code(400).send({ message: issues(parsed.error) });
    return refusalsAsStatus(reply, () => acceptSuggestion(app.db, parsed.data.id));
  });

  app.post<{ Reply: SuggestionRejected | ApiError }>('/category-suggestions/:id/reject', async (req, reply) => {
    const parsed = CategorySuggestionParams.safeParse(req.params);
    if (!parsed.success) return reply.code(400).send({ message: issues(parsed.error) });
    return refusalsAsStatus(reply, () => rejectSuggestion(app.db, parsed.data.id));
  });
}
