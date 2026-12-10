# SwiftJudge

A programming contest system for in-person and online contests: problems, automatic and manual judging, a live scoreboard with freezing, and a public audience view. It runs on Cloudflare Workers, D1, R2, Durable Objects and Containers.

- [PLAN.md](PLAN.md): the design, data model and build order.
- [spike/RESULTS.md](spike/RESULTS.md): what we learned running isolate inside Cloudflare Containers.

## Requirements

- Node and pnpm
- Docker Desktop, for building the judge image
- A Wrangler login (`npx wrangler login`)

## Running it

```sh
pnpm install
cp .dev.vars.example .dev.vars   # then fill in the OAuth keys
pnpm dev                         # http://localhost:5174
```

Dev uses the live D1 database and R2 bucket, so what you do locally is real.

| Command            | Does                                                 |
| ------------------ | ---------------------------------------------------- |
| `pnpm test`        | Unit tests                                           |
| `pnpm check`       | Type-check everything                                |
| `pnpm db:generate` | Write a migration from `src/lib/server/db/schema.ts` |
| `pnpm db:migrate`  | Apply migrations to the live database                |
| `pnpm deploy`      | Build and deploy to swiftjudge.com                   |
