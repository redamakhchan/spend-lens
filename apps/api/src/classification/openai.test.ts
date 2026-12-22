import { CLASSIFY_INSTRUCTIONS } from '@spend-lens/shared';
import OpenAI from 'openai';
import { describe, expect, it } from 'vitest';
import { ClassifierError } from './classifier';
import { DEFAULT_OPENAI_MODEL, type OpenAIClient, openaiClassifier } from './openai';

type Choice = Partial<Omit<OpenAI.ChatCompletion.Choice, 'message'>> & { message?: Partial<OpenAI.ChatCompletionMessage> };

/* A fake client: no test reaches the OpenAI API. */
function fakeClient(answer: Choice | Error) {
  const requests: OpenAI.ChatCompletionCreateParamsNonStreaming[] = [];
  const client = {
    chat: {
      completions: {
        create: async (params: OpenAI.ChatCompletionCreateParamsNonStreaming) => {
          requests.push(params);
          if (answer instanceof Error) throw answer;
          return {
            choices: [
              { index: 0, finish_reason: 'stop', ...answer, message: { role: 'assistant', content: null, refusal: null, ...answer.message } },
            ],
          };
        },
      },
    },
  } as unknown as OpenAIClient;
  return { client, requests };
}

const content = (body: unknown): Choice => ({ message: { content: typeof body === 'string' ? body : JSON.stringify(body) } });

const ITEMS = [
  { description: 'Train ticket', suppliers: ['Railpass Express'] },
  { description: 'Business meal', suppliers: [] },
];
const REPLY = {
  suggestions: [
    { index: 0, category: 'Travel', confidence: 0.9 },
    { index: 1, category: 'Travel', confidence: 0.4 },
  ],
};

describe('openaiClassifier', () => {
  it('sends the instructions, the numbered items and a strict schema limited to the 10 categories', async () => {
    const { client, requests } = fakeClient(content(REPLY));
    await openaiClassifier(client, DEFAULT_OPENAI_MODEL).classify(ITEMS);

    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request).toMatchObject({ model: 'gpt-6-luna', reasoning_effort: 'low' });
    expect(request!.messages).toEqual([
      { role: 'developer', content: CLASSIFY_INSTRUCTIONS },
      { role: 'user', content: '0. Train ticket (suppliers: Railpass Express)\n1. Business meal' },
    ]);
    const format = request!.response_format;
    expect(format?.type).toBe('json_schema');
    if (format?.type !== 'json_schema') return;
    expect(format.json_schema).toMatchObject({ name: 'category_suggestions', strict: true });
    expect(JSON.stringify(format.json_schema.schema)).toContain('"enum":["IT Hardware"');
  });

  it('returns the guesses in item order', async () => {
    const { client } = fakeClient(content(REPLY));
    const classifier = openaiClassifier(client, 'test-model');
    expect(classifier.info).toEqual({ kind: 'openai', model: 'test-model' });
    expect(await classifier.classify(ITEMS)).toEqual([
      { category: 'Travel', confidence: 0.9 },
      { category: 'Travel', confidence: 0.4 },
    ]);
  });

  it.each([
    ['a refusal', { message: { refusal: "I can't help with that" } }, 'OpenAI could not classify the lines: it declined these lines'],
    ['a cut-off reply', { ...content('{"suggestions":['), finish_reason: 'length' as const }, 'the reply was cut off'],
    ['a filtered reply', { finish_reason: 'content_filter' as const }, 'the reply was filtered'],
    ['a reply that is not JSON', content('Travel, Travel'), 'the reply did not match the schema'],
    ['two answers for one item', content({ suggestions: [...REPLY.suggestions, REPLY.suggestions[0]] }), 'two suggestions for item 0'],
  ])('stops with a message on %s', async (_name, answer, message) => {
    const { client } = fakeClient(answer);
    const run = openaiClassifier(client, 'test-model').classify(ITEMS);
    await expect(run).rejects.toThrow(ClassifierError);
    await expect(run).rejects.toThrow(message);
  });

  it.each([
    ['rate limited', new OpenAI.RateLimitError(429, undefined, 'slow down', new Headers()), 'rate limited, try again later'],
    ['a refused key', new OpenAI.AuthenticationError(401, undefined, 'bad key', new Headers()), 'the API key was refused'],
    ['no connection', new OpenAI.APIConnectionError({ message: 'offline' }), 'the API could not be reached'],
    ['a server error', new OpenAI.InternalServerError(503, undefined, 'oops', new Headers()), 'the API answered 503'],
  ])('turns an API error (%s) into a message', async (_name, error, message) => {
    const { client } = fakeClient(error);
    await expect(openaiClassifier(client, 'test-model').classify(ITEMS)).rejects.toThrow(
      new ClassifierError(`OpenAI could not classify the lines: ${message}`),
    );
  });

  it('lets an unexpected error through', async () => {
    const { client } = fakeClient(new TypeError('boom'));
    await expect(openaiClassifier(client, 'test-model').classify(ITEMS)).rejects.toThrow(TypeError);
  });
});
