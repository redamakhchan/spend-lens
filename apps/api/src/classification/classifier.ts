import { type CategoryGuess, type ClassifierInfo, classifyByKeywords, matchReply, ModelReply } from '@spend-lens/shared';

/** A description to classify, with a few of its supplier names as context. */
export interface ClassifyItem {
  description: string;
  suppliers: string[];
}

/**
 * Suggests a category per item, in item order; null where it has no suggestion (keywords that
 * match nothing). Called with at most CLASSIFY_BATCH items. Throws ClassifierError when the
 * whole batch can't be classified.
 */
export interface Classifier {
  info: ClassifierInfo;
  classify(items: ClassifyItem[]): Promise<(CategoryGuess | null)[]>;
}

/** The model could not classify a batch: the route answers 502 with this message. */
export class ClassifierError extends Error {}

export const keywordClassifier: Classifier = {
  info: { kind: 'keywords', model: null },
  classify: async (items) => items.map((item) => classifyByKeywords(item.description)),
};

/**
 * A model's reply text, checked with the shared ModelReply schema and against the batch:
 * one valid guess per item, in item order. Throws ClassifierError otherwise.
 */
export function guessesFrom(provider: string, text: string | null | undefined, count: number): CategoryGuess[] {
  const reply = parseReply(text);
  if (reply === null) throw new ClassifierError(`${provider} could not classify the lines: the reply did not match the schema`);
  const matched = matchReply(reply, count);
  if ('error' in matched) throw new ClassifierError(`${provider} could not classify the lines: ${matched.error}`);
  return matched.guesses;
}

function parseReply(text: string | null | undefined): ModelReply | null {
  if (!text) return null;
  try {
    const parsed = ModelReply.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
