// Wrangler configs for `pnpm dev`, made from wrangler.jsonc so the two never drift apart.
//
// `vite dev` can't host Durable Objects, so `wrangler dev` runs them in a second Worker
// (src/lib/server/durable/dev-worker.ts) and the dev server's bindings point at it by name.
// Judge containers don't run under `wrangler dev`, because isolate needs a privileged container.
// Instead JudgeSlot talks to the judge image in local Docker at JUDGE_AGENT_URL (scripts/dev.mjs).
import { writeFileSync } from 'node:fs';
import { experimental_readRawConfig } from 'wrangler';

/**
 * `DEV_COPY=2 pnpm dev --port 5175` runs a second copy beside the usual one, from another
 * worktree. It gets its own Durable Object Worker name (the dev server binds to that by name),
 * ports, judge container and config files, so the two never cross.
 */
const COPY = Number(process.env.DEV_COPY || 0);
const suffix = COPY ? `-${COPY}` : '';
export const DO_WORKER = `swiftjudge-durable-dev${suffix}`;
export const DO_PORT = 8788 + COPY;
export const DO_INSPECTOR_PORT = 9239 + COPY;
export const AGENT_PORT = 18080 + COPY;
export const JUDGE_IMAGE = 'swiftjudge-judge:dev';
export const JUDGE_CONTAINER = `sj-judge-dev${suffix}`;

/**
 * Local Docker costs nothing, but one judge at a time is plenty on a laptop. Both Workers get it,
 * so the admin Judges form checks against the same ceiling the fleet enforces.
 */
const DEV_MAX_JUDGES = '1';

const read = () => experimental_readRawConfig({ config: 'wrangler.jsonc' }).rawConfig;

/**
 * `LOCAL=1 pnpm dev` uses local copies of D1 and R2 and writes email to files, so nothing touches
 * the live site and no Cloudflare login is needed. Set up the local database with
 * `wrangler d1 migrations apply DB --local`.
 */
const local = (config) =>
	process.env.LOCAL
		? {
				d1_databases: config.d1_databases?.map((d) => ({ ...d, remote: false })),
				r2_buckets: config.r2_buckets?.map((b) => ({ ...b, remote: false })),
				send_email: config.send_email?.map((e) => ({ ...e, remote: false }))
			}
		: {};

/** The config the dev server's platform proxy reads. In the project root so .dev.vars loads. */
export function viteConfig() {
	const config = read();
	const out = {
		...config,
		...local(config),
		durable_objects: {
			bindings: config.durable_objects.bindings.map((b) => ({ ...b, script_name: DO_WORKER }))
		},
		vars: { ...config.vars, MAX_JUDGES: DEV_MAX_JUDGES },
		exports: undefined,
		containers: undefined
	};
	const path = `.wrangler.vite${suffix}.json`;
	writeFileSync(path, JSON.stringify(out, null, '\t') + '\n');
	return path;
}

/** The config for the Durable Object Worker. */
export function durableConfig() {
	const config = read();
	const out = {
		...config,
		name: DO_WORKER,
		main: 'src/lib/server/durable/dev-worker.ts',
		assets: undefined,
		routes: undefined,
		containers: undefined,
		...local(config),
		vars: {
			...config.vars,
			JUDGE_AGENT_URL: `http://localhost:${AGENT_PORT}`,
			MAX_JUDGES: DEV_MAX_JUDGES
		}
	};
	const path = `.wrangler.durable${suffix}.json`;
	writeFileSync(path, JSON.stringify(out, null, '\t') + '\n');
	return path;
}
