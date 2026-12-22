import { defineConfig } from 'drizzle-kit';

// `pnpm db:generate` only diffs the schema against the committed migrations;
// it never connects to a database. Migrations run when the API starts.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  casing: 'snake_case',
});
