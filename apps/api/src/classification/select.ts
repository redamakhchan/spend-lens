import Anthropic from '@anthropic-ai/sdk';
import { CLASSIFIER_KINDS, type ClassifierKind } from '@spend-lens/shared';
import OpenAI from 'openai';
import { type Classifier, keywordClassifier } from './classifier';
import { claudeClassifier, DEFAULT_CLAUDE_MODEL } from './claude';
import { DEFAULT_OPENAI_MODEL, openaiClassifier } from './openai';

type Env = Record<string, string | undefined>;

/** Start-up configuration that can't work: the API refuses to start with this message. */
export class ClassifierConfigError extends Error {}

const set = (value: string | undefined) => (value?.trim() ? value.trim() : undefined);

/**
 * Which classifier to use. CLASSIFIER picks one (its key must be set). Without it: Claude when
 * ANTHROPIC_API_KEY is set, else OpenAI when OPENAI_API_KEY is set, else keywords.
 * Keys are read from these variables only: the Anthropic SDK would otherwise also use an
 * `ant auth login` profile, and a run that costs money should never start by surprise.
 */
export function chooseClassifier(env: Env): ClassifierKind {
  const wanted = set(env.CLASSIFIER);
  if (wanted !== undefined) {
    if (!(CLASSIFIER_KINDS as readonly string[]).includes(wanted)) {
      throw new ClassifierConfigError(`CLASSIFIER must be one of ${CLASSIFIER_KINDS.join(', ')}; got "${wanted}"`);
    }
    const kind = wanted as ClassifierKind;
    if (kind === 'claude' && !set(env.ANTHROPIC_API_KEY)) {
      throw new ClassifierConfigError('CLASSIFIER=claude needs ANTHROPIC_API_KEY');
    }
    if (kind === 'openai' && !set(env.OPENAI_API_KEY)) {
      throw new ClassifierConfigError('CLASSIFIER=openai needs OPENAI_API_KEY');
    }
    return kind;
  }
  if (set(env.ANTHROPIC_API_KEY)) return 'claude';
  if (set(env.OPENAI_API_KEY)) return 'openai';
  return 'keywords';
}

/** Builds the classifier chosen by `env`. Only reaches the network when classify() runs. */
export function classifierFromEnv(env: Env): Classifier {
  switch (chooseClassifier(env)) {
    case 'claude':
      return claudeClassifier(
        new Anthropic({ apiKey: set(env.ANTHROPIC_API_KEY)!, timeout: 120_000 }),
        set(env.SUGGESTION_MODEL) ?? DEFAULT_CLAUDE_MODEL,
      );
    case 'openai':
      return openaiClassifier(
        new OpenAI({ apiKey: set(env.OPENAI_API_KEY)!, timeout: 120_000 }),
        set(env.OPENAI_MODEL) ?? DEFAULT_OPENAI_MODEL,
      );
    case 'keywords':
      return keywordClassifier;
  }
}
