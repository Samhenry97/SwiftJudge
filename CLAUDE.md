# SwiftJudge

A programming contest system at swiftjudge.com: problems, judging, live scoreboard. See [PLAN.md](PLAN.md) for the design and build order. Read the relevant section before building a feature, and update the plan when a decision changes.

## Where things stand

- Step 1, the containers spike, is done. `spike/RESULTS.md` has the findings, and `spike/` holds the throwaway Worker, image and judge agent it used. Nothing from it is deployed.
- Step 2, the app skeleton, is done and deployed to swiftjudge.com: sign-in (password, Google, GitHub), email confirmation and resets, sessions, roles, contest logins, staff, the activity log, profile pictures with an account menu, and light and dark mode. Google and GitHub sign-in are set up for both production and dev (PLAN.md section 20).
- Steps 3 (problems and languages) and 4 (judging) are built and merged to main but not deployed. Migration 0003 is applied to the live D1. 0004 (judging) and 0005 (problem solutions, for the Test tab) may not be, so check with `wrangler d1 migrations list DB --remote`. Judging hasn't run in Cloudflare yet: the first deploy starts containers, so it waits for Sam.
- Steps 5 (interactive and test box problems) and 6 (practice archive) are built on branch `step-7-9` (named before the build order changed), not merged or deployed. Their migrations, 0006 and 0007, are applied to local D1 only.
- `pnpm dev` runs the Durable Objects in a second Worker and judges with the judge image in local Docker (`scripts/dev.mjs`), so judging works in dev once the image is built. `judge/test/smoke.mjs` tests the image on its own.

## Stack

SvelteKit with Svelte 5 runes on Cloudflare Workers. D1 for records, R2 for files, one Durable Object per contest for live state, Cloudflare Containers with isolate for judging. Same Cloudflare account as samhenry.me, with its own Worker, database and bucket.

## Rules

- `.claude/rules/` holds the copy and dev server rules. Follow them.
- Every permission check runs on the server against the session. Never trust a role, team or name sent by the browser.
- When name masking is on, real team names must never reach teams or the audience, in pages, JSON or WebSocket messages.
- Code reads contest and problem settings only through `resolveSettings`.
- Only official submissions go in the audit log. Sample runs are never stored.
- Time limits are judged on CPU time, never wall time.
- Containers cost money while running. Cap how many can exist in code, stop them when idle, and confirm with Sam before deploying anything that starts containers.
- Deploy with `pnpm deploy`. Apply migrations to the live database with `pnpm db:migrate`.
- Formatting: Prettier with tabs, single quotes and 100-character lines (`prettier.config.js`).
