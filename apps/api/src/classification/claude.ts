import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { CLASSIFY_INSTRUCTIONS, classifyPrompt, ModelReply } from '@spend-lens/shared';
import { type Classifier, ClassifierError, guessesFrom } from './classifier';

export const DEFAULT_CLAUDE_MODEL = 'claude-haiku-5-5';

/** The part of the SDK client used here; tests pass a fake. */
export type ClaudeClient = Pick<Anthropic, 'messages'>;

/**
 * The reply schema, generated from the shared Zod schema by the SDK helper. Sent through
 * messages.create (not messages.parse, which throws on a refusal or a cut-off reply before
 * stop_reason can be read); the reply is then checked with the same Zod schema.
 */
const FORMAT = { type: 'json_schema' as const, schema: zodOutputFormat(ModelReply).schema };

/** 50 short descriptions need about 2,000 output tokens; the rest leaves room for thinking. */
const MAX_TOKENS = 16_000;

const failed = (reason: string) => new ClassifierError(`Claude could not classify the lines: ${reason}`);

function describe(err: unknown): string | null {
  if (err instanceof Anthropic.RateLimitError) return 'rate limited, try again later';
  if (err instanceof Anthropic.AuthenticationError) return 'the API key was refused';
  if (err instanceof Anthropic.APIConnectionError) return 'the API could not be reached';
  if (err instanceof Anthropic.APIError) return `the API answered ${err.status ?? 'with an error'}`;
  return null;
}

export function claudeClassifier(client: ClaudeClient, model: string): Classifier {
  return {
    info: { kind: 'claude', model },
    async classify(items) {
      let message: Anthropic.Message;
      try {
        message = await client.messages.create({
          model,
          max_tokens: MAX_TOKENS,
          system: CLASSIFY_INSTRUCTIONS,
          messages: [{ role: 'user', content: classifyPrompt(items) }],
          // Classification is a simple task: low effort is the guidance for it.
          output_config: { format: FORMAT, effort: 'low' },
        });
      } catch (err) {
        const reason = describe(err);
        if (reason === null) throw err;
        throw failed(reason);
      }

      // No refusal fallback: Claude Haiku 5.5 has none, and a refusal stops the run (plan decision 9).
      if (message.stop_reason === 'refusal') throw failed('it declined these lines');
      if (message.stop_reason === 'max_tokens') throw failed('the reply was cut off');
      const text = message.content.find((block) => block.type === 'text')?.text;
      return guessesFrom('Claude', text, items.length);
    },
  };
}

