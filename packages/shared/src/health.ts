import { z } from 'zod';
import { ClassifierKind } from './classification';

export const HealthResponse = z.object({
  status: z.literal('ok'),
  /** Which classifier suggests categories (the e2e tests refuse to run against a live model). */
  classifier: ClassifierKind,
});

export type HealthResponse = z.infer<typeof HealthResponse>;
