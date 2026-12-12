# SwiftJudge

A programming contest system at swiftjudge.com: problems, judging, live scoreboard. See [PLAN.md](PLAN.md) for the design and build order. Read the relevant section before building a feature, and update the plan when a decision changes.

## Where things stand

- Step 1, the containers spike, is done. `spike/RESULTS.md` has the findings, and `spike/` holds the throwaway Worker, image and judge agent it used. Nothing from it is deployed.
- Step 2, the app skeleton, is done and deployed to swiftjudge.com: sign-in (password, Google, GitHub), email confirmation and resets, sessions, roles, contest logins, staff, the activity log, profile pictures with an account menu, and light and dark mode. Google and GitHub sign-in are set up for both production and dev (PLAN.md section 20).
- Steps 3 to 6 (problems and languages, judging, interactive and test box problems, the practice archive) are deployed, and judging works in Cloudflare containers.
- Step 7 (live contest: clock, scoring, boards, freeze, divisions, masking, audience and projector) is merged and deployed, with migration 0008 applied. Live boards use WebSockets through `src/lib/server/live.ts`, in front of SvelteKit.
- Step 8 (team side: problem pages, submissions, clarifications, announcements, team feeds) is deployed, with migration 0009 applied. Step 10 is nearly done: the local load test (`scripts/loadtest.mjs`), crash test (`scripts/crashtest-local.mjs`), out-of-memory test and security review passed. The only thing left is a load test on production with containers, and that comes last, after more design and feature work.
- Step 9 (problemset PDF, login sheets, balloons, reveal, rejudge board preview, exports) is built but not deployed. Migrations 0012 and 0013 are already applied to the live database. Problemset PDFs use the `BROWSER` binding (Browser Rendering), which only works on the live site, not under `pnpm dev`.
- Notifications (PLAN.md section 8.1) are built but not deployed: verdicts sent straight to the team, toasts, browser notifications through `src/service-worker.ts`, and staff alerts.
- `LOCAL=1 pnpm dev` with `scripts/seed-local.mjs` gives a running contest with team logins for testing.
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
