# Spend Lens

Procurement spend explorer. TypeScript monorepo (pnpm workspaces).

- `apps/web`: React + Vite front end; routes `/` (health, CSV import), `/overview` (totals, charts; Recharts), `/spend` (table; all state in the URL, parsed with the shared `SpendQuery`), `/suppliers` (duplicate-name groups, merge and undo) and `/savings` (tail spend, price differences)
- `apps/api`: Fastify API (`buildApp()` in `src/app.ts`, listener in `src/server.ts`)
- `packages/shared`: Zod schemas and types used by web and api (exported as TS source, no build)
- `e2e`: Playwright tests; its config starts both apps

## Commands
- `cp .env.example .env` once. On WSL with `networkingMode=mirrored` set `DEV_HOST=::1`
  (a closed 127.0.0.1 port hangs there, which stalls Playwright's server check).
- `docker compose up -d`: start Postgres (host port 5435)
- `pnpm dev`: start web (5173, proxies `/api` to the API) and api (3001)
- `pnpm typecheck`, `pnpm test` (Vitest), `pnpm e2e` (Playwright)
- `pnpm test` needs Postgres up: API tests use a separate `<db>_test` database, created and migrated automatically
- DB schema: `apps/api/src/db/schema.ts` (Drizzle). After changing it, `pnpm --filter @spend-lens/api db:generate` and commit the SQL in `apps/api/drizzle/`; the API runs migrations on start
- `pnpm seed`: write `data/invoice-lines.csv` (20,000 deterministic lines)
- One unit test: `pnpm --filter @spend-lens/api exec vitest run -t "health"`
- One e2e test: `pnpm e2e -g "home page"`; debug with `pnpm e2e --ui` or `--trace on`
- e2e projects run in order: `setup` (imports `e2e/fixtures/invoice-lines-200.csv`) → `read` (home, spend, overview, savings) → `cleanup` (supplier merges; re-imports its own fixture per test, one worker) → `import` (replaces data). Locally e2e reuses the dev servers, so it **replaces your dev data**; restore with `pnpm seed` and re-import `data/invoice-lines.csv`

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
