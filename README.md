# Spend Lens

[![ci](https://github.com/redamakhchan/spend-lens/actions/workflows/ci.yml/badge.svg)](https://github.com/redamakhchan/spend-lens/actions/workflows/ci.yml)

A procurement spend explorer: import a CSV of invoice lines and see where the money goes, which
suppliers are the same company under different spellings, where the savings are, and which lines
still need a category.

Built in TypeScript end to end (React, Node.js with Fastify, Postgres), one ticket at a time with
Claude Code, with Playwright tests in GitHub Actions on every pull request.

![Overview: total spend, spend by category and top suppliers for 20,000 invoice lines](assets/screenshots/overview.png)

| Spend table: filters, sorting and paging on the server, all state in the URL | Supplier cleanup: duplicate spellings grouped, merged in one click, undoable |
| --- | --- |
| ![Spend table filtered to IT Hardware, sorted by amount](assets/screenshots/spend.png) | ![Suppliers page with groups of duplicate names to merge](assets/screenshots/suppliers.png) |
| **Price differences: the same item bought at different prices** | **Category suggestions: accept or reject, from keyword rules, Claude or OpenAI** |
| ![Price differences with one description opened per supplier](assets/screenshots/savings-prices.png) | ![Categorize page with suggested categories and confidence](assets/screenshots/categorize.png) |

## Features

- **Import** a CSV (date, supplier, description, category, quantity, unit price, amount, currency,
  business unit). Bad rows are reported by row and column, not silently dropped; an import replaces
  the data in one transaction.
- **Overview**: total spend, invoice lines, suppliers and period; spend by category (each one
  opens its lines in the spend table) and the top 10 suppliers.
- **Spend table**: 20,000 lines with paging, sorting and filters (supplier, category, date range,
  amount) done in Postgres. Every view is a URL you can share.
- **Supplier cleanup**: names that differ only in case, punctuation or legal suffix
  ("BlueRiver Software LLC", "BlueRiver Software L.L.C.", "Blueriver Software") are grouped. Pick
  the name to keep, merge, and undo later if needed.
- **Savings**: tail spend (suppliers under a yearly amount you choose) and price differences (the
  same description bought from several suppliers at different unit prices, with the possible
  saving per supplier).
- **Categorize**: lines without a category get a suggestion with a confidence score, from keyword
  rules by default or from Claude or OpenAI when an API key is set. Accepting one sets the category
  on every matching line.

Money is formatted with `Intl.NumberFormat` and always shown with its currency.

## Run it

Requires Node 22+, pnpm (`corepack enable`) and Docker.

```bash
pnpm install
cp .env.example .env
docker compose up -d      # Postgres 16 on host port 5435
pnpm seed                 # writes data/invoice-lines.csv: 20,000 generated lines
pnpm dev                  # web on http://127.0.0.1:5173, API on :3001
```

Open the web app, import `data/invoice-lines.csv` on the home page, then explore. Docker Compose
creates the database and the API migrates it on start. The seed data is generated (fictional suppliers, deliberate
duplicate spellings, about 5% of lines without a category), so it is safe to show.

**Category suggestions with a model (optional).** With no key, keyword rules suggest categories:
free and offline. Set one key in `.env` and restart the API:

| Setting | Classifier |
| --- | --- |
| `ANTHROPIC_API_KEY` | Claude (`SUGGESTION_MODEL`, default `claude-haiku-5-5`) |
| `OPENAI_API_KEY` | OpenAI (`OPENAI_MODEL`, default `gpt-6-luna`) |
| both | Claude |
| `CLASSIFIER=keywords\|claude\|openai` | forces one |

`GET /api/health` names the classifier in use. Both models return structured output checked
against the same Zod schema; tests never call a live model.

**Tests**

```bash
pnpm typecheck
pnpm test                 # Vitest; needs Postgres (uses its own <db>_test database)
pnpm e2e                  # Playwright; starts its own API and web server on a <db>_e2e database
```

## Architecture

```mermaid
flowchart LR
  user([Browser])
  subgraph web["apps/web · React 19 + Vite"]
    pages["Pages: overview, spend,<br/>suppliers, savings, categorize"]
    rq["TanStack Query<br/>cache and refetch"]
  end
  subgraph api["apps/api · Fastify 5"]
    routes["Routes<br/>(validated with Zod)"]
    queries["SQL with Drizzle"]
    cls{{"Classifier:<br/>keywords · Claude · OpenAI"}}
  end
  shared[["packages/shared<br/>Zod schemas and types"]]
  db[("Postgres 16<br/>invoice_lines + indexes")]

  user --> pages --> rq -- "/api (Vite proxy)" --> routes
  routes --> queries --> db
  routes --> cls
  shared -.-> pages
  shared -.-> routes
```

- **One contract, two sides.** Request and response shapes live once, as Zod schemas in
  `packages/shared`. The web app parses responses with them and the API validates requests with
  them, so a change that breaks the contract fails the typecheck on both sides.
- **The server does the heavy work.** Paging, sorting, filtering and totals all run in Postgres; the
  browser never holds more than one page of lines.
- **Indexes earn their place.** Three indexes on `invoice_lines` (date, uncategorized description,
  supplier-name trigram), each measured before and after and each checked by a test that reads the
  query plan.

### Data model

```mermaid
erDiagram
  imports ||--o{ invoice_lines : "replaced as a whole"
  invoice_lines ||--o{ supplier_merge_lines : "renamed by"
  supplier_merges ||--|{ supplier_merge_lines : "remembers previous names"
  invoice_lines }o..o| category_suggestions : "same description"

  imports {
    int id PK
    text filename
    int imported
    int rejected
  }
  invoice_lines {
    int id PK
    int import_id FK
    date date
    text supplier_name
    text description
    text category "null until categorized"
    int quantity
    numeric unit_price
    numeric amount
    char currency
    text business_unit
  }
  supplier_merges {
    int id PK
    text into_name
    timestamptz created_at
  }
  supplier_merge_lines {
    int merge_id FK
    int line_id FK
    text previous_name "for undo"
  }
  category_suggestions {
    int id PK
    text description UK
    text category
    numeric confidence
    text source "keywords, claude or openai"
    text status "pending, accepted or rejected"
  }
```

### One request, end to end

A filtered spend view, such as `/spend?category=IT+Hardware&sort=amount&dir=desc`:

```mermaid
sequenceDiagram
  actor U as User
  participant W as Web app
  participant S as packages/shared
  participant A as API (Fastify)
  participant P as Postgres

  U->>W: opens or edits a filter (the URL changes)
  W->>S: parseSpendSearch(URL): forgiving, bad values fall back to defaults
  W->>A: GET /api/invoice-lines?category=IT+Hardware&sort=amount&dir=desc
  A->>S: SpendQuery.safeParse(query): strict
  alt invalid
    A-->>W: 400 with the field and the reason
  else valid
    A->>P: one page (50 rows) + total, filtered and sorted in SQL
    P-->>A: rows
    A-->>W: { rows, page, pageSize, total }
    W->>S: SpendPage.parse(body)
    W-->>U: table, "Showing 1–50 of 2,205"
  end
```

## Testing

| Layer | Tool | Tests | What it covers |
| --- | --- | ---: | --- |
| Shared schemas | Vitest | 188 | Every Zod schema: valid and invalid input, messages |
| API | Vitest + `app.inject()` | 227 | Every route against a real Postgres (`<db>_test`); index usage tests that read `EXPLAIN` plans; classifiers with fake clients |
| Seed generator | Vitest | 65 | Deterministic output, CSV format, duplicate spellings |
| Web | Vitest | 17 | Money, count, share and confidence formatting |
| End to end | Playwright | 88 | Every page in Chromium: data, filters in the URL, empty, error and loading states, merges and undo, accept and reject |

Playwright starts its own API and web server on separate ports and a separate database, with the
keyword classifier forced, so `pnpm dev` and its data are never touched. The projects run in order:
setup → read-only pages in parallel → supplier merges → categorize → imports.

One test: `pnpm --filter @spend-lens/api exec vitest run -t "health"` or `pnpm e2e -g "home page"`
(`pnpm e2e --ui` to debug).

### Performance

`pnpm --filter @spend-lens/api bench [20000,500000]` loads lines into a separate `<db>_bench`
database and times every endpoint. Medians:

| Query | 20,000 lines | 500,000 lines |
| --- | ---: | ---: |
| Spend table, default view | 6 ms | 21 ms |
| Spend table, supplier search | 17 ms | 39 ms |
| Spend table, one week | 5 ms | 9 ms |
| Overview | 34 ms | 455 ms |
| Savings: price differences | 101 ms | 2.1 s |
| Categorize: keyword run | 25 ms | 71 ms |
| CSV import | 1.3 s | 29.8 s |

At 500,000 lines the indexes cut the default spend view from 108 to 21 ms and the keyword run from
1.8 s to 71 ms. The aggregate pages (overview, savings) total every line, so indexes can't help
them; at that size they would need pre-aggregated totals.

## How it was built

Every feature started as a ticket with acceptance criteria and was built with
[Claude Code](https://code.claude.com/docs), always the same way:

```mermaid
flowchart LR
  t["Ticket with<br/>acceptance criteria"] --> p["Written plan,<br/>reviewed and approved"]
  p --> f["Tests first,<br/>seen failing"]
  f --> s["Build in steps,<br/>each one reviewed"]
  s --> pr["Pull request"]
  pr --> ci{"CI: typecheck,<br/>Vitest, Playwright"}
  ci -- red --> s
  ci -- green --> m["Merge"]
```

- **Spec first.** The agent proposes a plan against the acceptance criteria before any code; I
  approve it or change it.
- **Tests first.** Playwright tests for user-facing changes and Vitest tests for each route are
  written before the code, and seen to fail for the right reason.
- **Small steps.** Each step (schema, migration, route, page) is reviewed and committed before the
  next.
- **CI is the gate.** One branch and one pull request per ticket; GitHub Actions runs typecheck,
  Vitest and Playwright against a real Postgres (about 2 min 40 s), and nothing merges red.
- **Project rules for the agent** live in [CLAUDE.md](CLAUDE.md): commands, architecture, and rules
  such as "never weaken a test to make it pass" and "server-side paging, sorting and filtering".

| Ticket | Pull request |
| --- | --- |
| SL-1 Project skeleton: monorepo, CI | [#1](https://github.com/redamakhchan/spend-lens/pull/1) |
| SL-2 Seed data generator | [#2](https://github.com/redamakhchan/spend-lens/pull/2) |
| SL-3 CSV import | [#3](https://github.com/redamakhchan/spend-lens/pull/3) |
| SL-4 Spend table | [#4](https://github.com/redamakhchan/spend-lens/pull/4) |
| SL-5 Overview | [#5](https://github.com/redamakhchan/spend-lens/pull/5) |
| SL-6 Supplier cleanup | [#6](https://github.com/redamakhchan/spend-lens/pull/6) |
| SL-7 Savings view | [#7](https://github.com/redamakhchan/spend-lens/pull/7) |
| SL-8 AI category suggestions (keywords, Claude, OpenAI) | [#8](https://github.com/redamakhchan/spend-lens/pull/8) |
| SL-9 Indexes on invoice_lines, measured and tested | [#9](https://github.com/redamakhchan/spend-lens/pull/9) |
| SL-10 This README | [#10](https://github.com/redamakhchan/spend-lens/pull/10) |

## Stack

| Part | Choice |
| --- | --- |
| Front end | React 19, Vite, TypeScript, Tailwind CSS 4, TanStack Query, TanStack Table, Recharts, React Router |
| Back end | Node.js 22, Fastify 5, Drizzle ORM with SQL migrations, Postgres 16 (`pg_trgm`) |
| Shared contract | Zod 4 schemas in `packages/shared`, used as TypeScript source by both apps |
| AI | Anthropic SDK (Claude Haiku), OpenAI SDK, both with structured output; keyword rules as the default |
| Tests | Vitest, Playwright |
| Delivery | pnpm workspaces, GitHub Actions, Docker Compose for local Postgres |

## Project layout

```text
apps/
  api/         Fastify API: routes, SQL, migrations (drizzle/), classifiers, bench
  web/         React app: one folder per page
packages/
  shared/      Zod schemas and types for both apps
  seed/        deterministic generator for data/invoice-lines.csv
e2e/           Playwright tests, and the script that takes these screenshots
assets/        README screenshots (pnpm --filter @spend-lens/e2e screenshots)
```
