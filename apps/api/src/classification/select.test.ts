import { describe, expect, it } from 'vitest';
import { chooseClassifier, ClassifierConfigError, classifierFromEnv } from './select';

describe('chooseClassifier', () => {
  it.each([
    [{}, 'keywords'],
    [{ ANTHROPIC_API_KEY: 'sk-ant-test' }, 'claude'],
    [{ OPENAI_API_KEY: 'sk-test' }, 'openai'],
    // Both keys: Claude, as the ticket names it.
    [{ ANTHROPIC_API_KEY: 'sk-ant-test', OPENAI_API_KEY: 'sk-test' }, 'claude'],
    // CLASSIFIER wins over the keys that are set.
    [{ ANTHROPIC_API_KEY: 'sk-ant-test', OPENAI_API_KEY: 'sk-test', CLASSIFIER: 'openai' }, 'openai'],
    [{ ANTHROPIC_API_KEY: 'sk-ant-test', CLASSIFIER: 'keywords' }, 'keywords'],
    // Empty or blank values count as unset (a .env line like ANTHROPIC_API_KEY=).
    [{ ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '  ', CLASSIFIER: '' }, 'keywords'],
  ])('%o → %s', (env, kind) => {
    expect(chooseClassifier(env)).toBe(kind);
  });

  it.each([
    [{ CLASSIFIER: 'claude' }, 'CLASSIFIER=claude needs ANTHROPIC_API_KEY'],
    [{ CLASSIFIER: 'openai', ANTHROPIC_API_KEY: 'sk-ant-test' }, 'CLASSIFIER=openai needs OPENAI_API_KEY'],
    [{ CLASSIFIER: 'gemini' }, 'CLASSIFIER must be one of keywords, claude, openai; got "gemini"'],
  ])('refuses to start with %o', (env, message) => {
    expect(() => chooseClassifier(env)).toThrow(new ClassifierConfigError(message));
  });
});

describe('classifierFromEnv (builds clients, makes no request)', () => {
  it('uses the default models, or the ones set', () => {
    expect(classifierFromEnv({}).info).toEqual({ kind: 'keywords', model: null });
    expect(classifierFromEnv({ ANTHROPIC_API_KEY: 'sk-ant-test' }).info).toEqual({ kind: 'claude', model: 'claude-haiku-5-5' });
    expect(classifierFromEnv({ OPENAI_API_KEY: 'sk-test' }).info).toEqual({ kind: 'openai', model: 'gpt-6-luna' });
    expect(classifierFromEnv({ ANTHROPIC_API_KEY: 'sk-ant-test', SUGGESTION_MODEL: 'claude-sonnet-5-5' }).info.model).toBe(
      'claude-sonnet-5-5',
    );
    expect(classifierFromEnv({ OPENAI_API_KEY: 'sk-test', OPENAI_MODEL: 'gpt-6.1-terra' }).info.model).toBe('gpt-6.1-terra');
  });
});
