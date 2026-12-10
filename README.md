# SwiftJudge

A programming contest system for in-person and online contests: problems, automatic and manual judging, a live scoreboard with freezing, and a public audience view. It runs on Cloudflare Workers, D1, R2, Durable Objects and Containers.

- [PLAN.md](PLAN.md): the design, data model and build order.
- [spike/RESULTS.md](spike/RESULTS.md): what we learned running isolate inside Cloudflare Containers.

## Requirements

- Node and pnpm
- Docker Desktop, for building the judge image
- A Wrangler login (`npx wrangler login`)

There's no app to run yet. See PLAN.md section 18 for what comes next.
