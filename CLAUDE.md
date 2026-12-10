# SwiftJudge

A programming contest system at swiftjudge.com: problems, judging, live scoreboard. See [PLAN.md](PLAN.md) for the design and build order. Read the relevant section before building a feature, and update the plan when a decision changes.

## Where things stand

- Step 1 of the build order, the containers spike, is done. `spike/RESULTS.md` has the findings, and `spike/` holds the throwaway Worker, image and judge agent it used. Nothing from it is deployed.
- Step 2, the app skeleton, is next. There's no app code yet.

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
- Formatting: Prettier with tabs, single quotes and 100-character lines (`prettier.config.js`).
