// Adds the Durable Object classes and the live socket route to the Worker that adapter-cloudflare
// built (PLAN.md section 3). Runs after `vite build`. Wrangler bundles the TypeScript sources when
// it deploys.
//
// SvelteKit can't pass a WebSocket through, so `/live/<room>` goes straight to the contest room
// (src/lib/server/live.ts) and everything else to SvelteKit.
import { readFileSync, writeFileSync } from 'node:fs';

const file = '.svelte-kit/cloudflare/_worker.js';
const marker = '// swiftjudge: live sockets and Durable Objects';
let src = readFileSync(file, 'utf8');
if (!src.includes(marker)) {
	const from = 'export default {';
	if (src.split(from).length !== 2) throw new Error(`Expected one "${from}" in ${file}`);
	src = src.replace(from, 'const sveltekit = {');
	src = `${src.trimEnd()}
${marker}
import { liveSocket } from '../../src/lib/server/live.ts';
export * from '../../src/lib/server/durable/index.ts';
export default {
	...sveltekit,
	fetch: (request, env, ctx) => liveSocket(request, env) ?? sveltekit.fetch(request, env, ctx)
};
`;
	writeFileSync(file, src);
}
console.log('Added live sockets and Durable Object exports to', file);
