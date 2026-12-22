# Spend Lens

Procurement spend explorer: upload invoice lines, see where the money goes,
merge duplicate suppliers, and spot savings. Work in progress.

**Stack:** React + Vite + TypeScript · Fastify · Zod (shared contract) · Postgres ·
Playwright · Vitest · GitHub Actions · pnpm workspaces

## Run it

Requires Node 22+, pnpm (`corepack enable`), Docker.

```bash
pnpm install
cp .env.example .env
docker compose up -d   # Postgres; needed by pnpm dev and pnpm test
pnpm dev            # web on http://127.0.0.1:5173, api on :3001
pnpm typecheck && pnpm test && pnpm e2e
```

## How it is built

Each feature starts as a written ticket with acceptance criteria, is built with
Claude Code on its own branch, and lands through a pull request that CI
(typecheck, Vitest, Playwright) must pass.
