import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, inject } from 'vitest';
import { createDb, type Db } from '../db/client';

/**
 * Connects to the test database for this file and empties every table before each test.
 * Test files run one at a time (vitest.config.ts), so truncating can't race.
 */
export function useTestDb(): Db {
  const { db, close } = createDb(inject('testDatabaseUrl'));
  beforeEach(() => db.execute(sql`truncate table category_suggestions, supplier_merge_lines, supplier_merges, invoice_lines, imports restart identity cascade`));
  afterAll(close);
  return db;
}
