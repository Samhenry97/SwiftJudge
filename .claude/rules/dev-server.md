# Dev server

- Sam often runs `pnpm dev` in their own terminal. Don't kill it. SwiftJudge dev runs on http://localhost:5174, because personal-site's dev server holds 5173.
- Running `svelte-check` or `svelte-kit sync` while dev is up regenerates `.svelte-kit/types` under it, and every page then returns 500 with an `ENOENT ... proxy+layout.server.ts` error. After any svelte-check run, `touch vite.config.ts` so Vite restarts, then curl a page to confirm a 200.
- For checks on `.ts` files only, prefer `npx tsc --noEmit -p tsconfig.json`, which leaves `.svelte-kit` alone.
- Dev uses the live D1 and R2 (`remote: true` in `wrangler.jsonc`), like personal-site. Anything you create while testing is real: delete test rows when you're done. Dev also sends real email, so only send test mail to Sam's own addresses.
- Docker Desktop builds the judge image. On this Apple Silicon Mac, test the image locally with `--build-arg PLATFORM=linux/arm64`, because Rosetta lacks the `clone3` call isolate needs. Deploys build amd64.
- Remove container images (local and in Cloudflare's registry) once they're no longer needed, so they don't pile up.
