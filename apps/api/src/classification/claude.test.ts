import Anthropic from '@anthropic-ai/sdk';
import { CLASSIFY_INSTRUCTIONS } from '@spend-lens/shared';
import { describe, expect, it } from 'vitest';
import { ClassifierError } from './classifier';
import { type ClaudeClient, claudeClassifier, DEFAULT_CLAUDE_MODEL } from './claude';

/*
 * A fake client: no test reaches the Anthropic API. It records each request and answers with
 * the message (or throws the error) it was given.
 */
function fakeClient(answer: Partial<Anthropic.Message> | Error) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client = {
    messages: {
      create: async (params: Anthropic.MessageCreateParamsNonStreaming) => {
        requests.push(params);
        if (answer instanceof Error) throw answer;
        return { stop_reason: 'end_turn', content: [], ...answer };
      },
    },
  } as unknown as ClaudeClient;
  return { client, requests };
}

const text = (body: unknown): Partial<Anthropic.Message> => ({
  content: [{ type: 'text', text: typeof body === 'string' ? body : JSON.stringify(body), citations: null }],
});

const ITEMS = [
  { description: 'Train ticket', suppliers: ['Railpass Express'] },
  { description: 'USB-C docking station', suppliers: ['Dockworks', 'Byte Supply', 'Cable Co', 'Fourth Ltd'] },
];

const REPLY = {
  suggestions: [
    { index: 1, category: 'IT Hardware', confidence: 0.95 },
    { index: 0, category: 'Travel', confidence: 0.9 },
  ],
};

describe('claudeClassifier', () => {
  it('sends one request with the instructions, the numbered items, the reply schema and low effort', async () => {
    const { client, requests } = fakeClient(text(REPLY));
    await claudeClassifier(client, DEFAULT_CLAUDE_MODEL).classify(ITEMS);

    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request).toMatchObject({ model: 'claude-haiku-5-5', system: CLASSIFY_INSTRUCTIONS });
    expect(request!.messages).toEqual([
      {
        role: 'user',
        content: '0. Train ticket (suppliers: Railpass Express)\n1. USB-C docking station (suppliers: Dockworks, Byte Supply, Cable Co)',
      },
    ]);
    expect(request!.output_config?.effort).toBe('low');
    const format = request!.output_config?.format;
    expect(format?.type).toBe('json_schema');
    // The category is limited to the 10 values by the schema itself.
    expect(JSON.stringify(format?.schema)).toContain('"enum":["IT Hardware"');
    // No refusal fallback is asked for (Claude Haiku 5.5 has none).
    expect(request).not.toHaveProperty('fallbacks');
  });

  it('returns the guesses in item order, whatever order the reply uses', async () => {
    const { client } = fakeClient(text(REPLY));
    const classifier = claudeClassifier(client, 'claude-test');
    expect(classifier.info).toEqual({ kind: 'claude', model: 'claude-test' });
    expect(await classifier.classify(ITEMS)).toEqual([
      { category: 'Travel', confidence: 0.9 },
      { category: 'IT Hardware', confidence: 0.95 },
    ]);
  });

  it.each([
    ['a refusal', { ...text(''), stop_reason: 'refusal' as const }, 'Claude could not classify the lines: it declined these lines'],
    ['a cut-off reply', { ...text('{"suggestions":['), stop_reason: 'max_tokens' as const }, 'the reply was cut off'],
    ['a reply that is not JSON', text('Sure! Here are the categories'), 'the reply did not match the schema'],
    ['an unknown category', text({ suggestions: [{ index: 0, category: 'Snacks', confidence: 1 }] }), 'did not match the schema'],
    ['no text at all', { content: [] }, 'did not match the schema'],
    ['a missing item', text({ suggestions: [REPLY.suggestions[1]] }), 'no suggestion for item 1'],
  ])('stops with a message on %s', async (_name, answer, message) => {
    const { client } = fakeClient(answer);
    const run = claudeClassifier(client, 'claude-test').classify(ITEMS);
    await expect(run).rejects.toThrow(ClassifierError);
    await expect(run).rejects.toThrow(message);
  });

  it.each([
    ['rate limited', new Anthropic.RateLimitError(429, undefined, 'slow down', new Headers()), 'rate limited, try again later'],
    ['a refused key', new Anthropic.AuthenticationError(401, undefined, 'bad key', new Headers()), 'the API key was refused'],
    ['no connection', new Anthropic.APIConnectionError({ message: 'offline' }), 'the API could not be reached'],
    ['a server error', new Anthropic.InternalServerError(500, undefined, 'oops', new Headers()), 'the API answered 500'],
  ])('turns an API error (%s) into a message', async (_name, error, message) => {
    const { client } = fakeClient(error);
    await expect(claudeClassifier(client, 'claude-test').classify(ITEMS)).rejects.toThrow(
      new ClassifierError(`Claude could not classify the lines: ${message}`),
    );
  });

  it('lets an unexpected error through (a bug, not a model failure)', async () => {
    const { client } = fakeClient(new TypeError('boom'));
    await expect(claudeClassifier(client, 'claude-test').classify(ITEMS)).rejects.toThrow(TypeError);
  });
});
