# Dev server

- Sam often runs `pnpm dev` in their own terminal. Don't kill it.
- Running `svelte-check` or `svelte-kit sync` while dev is up regenerates `.svelte-kit/types` under it, and every page then returns 500 with an `ENOENT ... proxy+layout.server.ts` error. After any svelte-check run, `touch vite.config.ts` so Vite restarts, then curl a page to confirm a 200.
- For checks on `.ts` files only, prefer `npx tsc --noEmit -p tsconfig.json`, which leaves `.svelte-kit` alone.
- Dev uses a local D1 database and local R2. Never point dev at the production database. Commands that touch production (`--remote`) need Sam's go-ahead.
- Docker Desktop builds the judge image. On this Apple Silicon Mac, test the image locally with `--build-arg PLATFORM=linux/arm64`, because Rosetta lacks the `clone3` call isolate needs. Deploys build amd64.
- Remove container images (local and in Cloudflare's registry) once they're no longer needed, so they don't pile up.
