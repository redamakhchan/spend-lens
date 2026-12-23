# Spend Lens

Procurement spend explorer. TypeScript monorepo (pnpm workspaces).

- `apps/web`: React + Vite front end; routes `/` (health, CSV import), `/overview` (totals, charts; Recharts), `/spend` (table; all state in the URL, parsed with the shared `SpendQuery`), `/suppliers` (duplicate-name groups, merge and undo), `/savings` (tail spend, price differences) and `/categorize` (category suggestions, accept and reject)
- `apps/api`: Fastify API (`buildApp({ db, classifier? })` in `src/app.ts`, listener in `src/server.ts`)
- `packages/shared`: Zod schemas and types used by web and api (exported as TS source, no build)
- `e2e`: Playwright tests; its config starts its own API (3101) and web (5174) on a `<db>_e2e` database, never the dev servers

## Commands
- `cp .env.example .env` once. `DEV_HOST` is the dev servers' host (127.0.0.1 to browse from Windows).
  The e2e servers use `E2E_HOST` (default `::1`): under WSL `networkingMode=mirrored`, a closed
  127.0.0.1 port hangs ~140 s instead of refusing, which stalls Playwright's port check.
- `docker compose up -d`: start Postgres (host port 5435)
- `pnpm dev`: start web (5173, proxies `/api` to the API) and api (3001)
- `pnpm typecheck`, `pnpm test` (Vitest), `pnpm e2e` (Playwright)
- `pnpm test` needs Postgres up: API tests use a separate `<db>_test` database, created and migrated automatically
- DB schema: `apps/api/src/db/schema.ts` (Drizzle). After changing it, `pnpm --filter @spend-lens/api db:generate` and commit the SQL in `apps/api/drizzle/`; the API runs migrations on start
- Indexes on `invoice_lines` are checked in `apps/api/src/db/indexes.test.ts` (each must be usable by its query). `pnpm --filter @spend-lens/api bench [20000,500000]` times every endpoint on a separate `<db>_bench` database (not in `pnpm test` or CI)
- Category suggestions (`apps/api/src/classification/`): keyword rules unless a key is set. `ANTHROPIC_API_KEY` → Claude (`SUGGESTION_MODEL`, default `claude-haiku-5-5`); `OPENAI_API_KEY` → OpenAI (`OPENAI_MODEL`, default `gpt-6-luna`); both → Claude; `CLASSIFIER=keywords|claude|openai` overrides. Restart the API after changing them; `/health` names the one in use. Tests never call a live model: fake clients, mocked routes, and e2e forces keywords
- `pnpm seed`: write `data/invoice-lines.csv` (20,000 deterministic lines)
- One unit test: `pnpm --filter @spend-lens/api exec vitest run -t "health"`
- One e2e test: `pnpm e2e -g "home page"`; debug with `pnpm e2e --ui` or `--trace on`
- e2e projects run in order: `setup` (imports `e2e/fixtures/invoice-lines-200.csv`) → `read` (home, spend, overview, savings) → `cleanup` (supplier merges; re-imports its own fixture per test, one worker) → `classify` (category suggestions; re-imports the fixture per test, one worker) → `import` (replaces data). They change only the e2e database, so `pnpm dev` and its data are untouched (host, ports and database: `E2E_HOST`, `E2E_API_PORT`, `E2E_WEB_PORT`, `E2E_DATABASE_URL`)

## Rules
- Work from the ticket's acceptance criteria. Propose a plan before writing code.
- Write or update the Playwright test for every user-facing change.
- Every API route has a Vitest test using `app.inject()`.
- Shared types and validation live in packages/shared as Zod schemas; never duplicate them.
- Never weaken, skip or delete a test to make it pass; ask instead.
- Server-side paging, sorting and filtering; never load all rows into the browser.
- Format money with Intl.NumberFormat and keep the currency code with every amount.
- Never commit secrets; `.env` is gitignored, `.env.example` holds placeholders.
- One branch and pull request per ticket (`sl-N-short-name`); CI must be green to merge.
