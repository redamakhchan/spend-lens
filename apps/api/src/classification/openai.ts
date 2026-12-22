import { CLASSIFY_INSTRUCTIONS, classifyPrompt, ModelReply } from '@spend-lens/shared';
import OpenAI from 'openai';
import { zodResponseFormat } from 'openai/helpers/zod';
import { type Classifier, ClassifierError, guessesFrom } from './classifier';

/** GPT-6 Luna, the cheapest GPT-6 model (ID checked on OpenAI's model page, December 2026). */
export const DEFAULT_OPENAI_MODEL = 'gpt-6-luna';

/** The part of the SDK client used here; tests pass a fake. */
export type OpenAIClient = { chat: { completions: Pick<OpenAI['chat']['completions'], 'create'> } };

/**
 * Strict JSON schema, generated from the shared Zod schema by the SDK helper. Sent through
 * chat.completions.create (parse throws on a cut-off or filtered reply); the reply is then
 * checked with the same Zod schema.
 */
const { name, schema } = zodResponseFormat(ModelReply, 'category_suggestions').json_schema;
const FORMAT = { type: 'json_schema' as const, json_schema: { name, strict: true, ...(schema ? { schema } : {}) } };

const failed = (reason: string) => new ClassifierError(`OpenAI could not classify the lines: ${reason}`);

function describe(err: unknown): string | null {
  if (err instanceof OpenAI.RateLimitError) return 'rate limited, try again later';
  if (err instanceof OpenAI.AuthenticationError) return 'the API key was refused';
  if (err instanceof OpenAI.APIConnectionError) return 'the API could not be reached';
  if (err instanceof OpenAI.APIError) return `the API answered ${err.status ?? 'with an error'}`;
  return null;
}

export function openaiClassifier(client: OpenAIClient, model: string): Classifier {
  return {
    info: { kind: 'openai', model },
    async classify(items) {
      let completion: OpenAI.ChatCompletion;
      try {
        completion = await client.chat.completions.create({
          model,
          messages: [
            { role: 'developer', content: CLASSIFY_INSTRUCTIONS },
            { role: 'user', content: classifyPrompt(items) },
          ],
          response_format: FORMAT,
          reasoning_effort: 'low',
        });
      } catch (err) {
        const reason = describe(err);
        if (reason === null) throw err;
        throw failed(reason);
      }

      const choice = completion.choices[0];
      // OpenAI reports a refusal in the message instead of the reply; no fallback (plan decision 9).
      if (choice?.message.refusal) throw failed('it declined these lines');
      if (choice?.finish_reason === 'length') throw failed('the reply was cut off');
      if (choice?.finish_reason === 'content_filter') throw failed('the reply was filtered');
      return guessesFrom('OpenAI', choice?.message.content, items.length);
    },
  };
}
