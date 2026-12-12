# Dev server

- Sam often runs `pnpm dev` in their own terminal. Don't kill it. SwiftJudge dev runs on http://localhost:5174, because personal-site's dev server holds 5173.
- `pnpm dev` also runs the Durable Objects with `wrangler dev` on port 8788, and the judge image as the `sj-judge-dev` Docker container on port 18080. To run a second copy while Sam's is up, use another worktree and `DEV_COPY=2 pnpm dev --port 5175`. `DEV_COPY` gives the copy its own Durable Object Worker name, ports (8790, 18082) and `sj-judge-dev-2` container, so the two don't cross (`scripts/dev-config.js`). Copy any uncommitted changes into the worktree first if the test needs them.
- `LOCAL=1 pnpm dev` uses local D1 and R2 and writes email to files, so nothing live changes and no Cloudflare login is needed. Set up its database with `wrangler d1 migrations apply DB --local`.
- Running `svelte-check` or `svelte-kit sync` while dev is up regenerates `.svelte-kit/types` under it, and every page then returns 500 with an `ENOENT ... proxy+layout.server.ts` error. After any svelte-check run, `touch vite.config.ts` so Vite restarts, then curl a page to confirm a 200.
- For checks on `.ts` files only, prefer `npx tsc --noEmit -p tsconfig.json`, which leaves `.svelte-kit` alone.
- Dev uses the live D1 and R2 (`remote: true` in `wrangler.jsonc`), like personal-site. Anything you create while testing is real: delete test rows when you're done. Dev also sends real email, so only send test mail to Sam's own addresses.
- Docker Desktop builds the judge image. On this Apple Silicon Mac, test the image locally with `--build-arg PLATFORM=linux/arm64`, because Rosetta lacks the `clone3` call isolate needs. Deploys build amd64.
- Remove container images (local and in Cloudflare's registry) once they're no longer needed, so they don't pile up.
