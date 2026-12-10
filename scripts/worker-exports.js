// Adds the Durable Object classes to the Worker that adapter-cloudflare built (PLAN.md section 3).
// Runs after `vite build`. Wrangler bundles the TypeScript sources when it deploys.
import { readFileSync, writeFileSync } from 'node:fs';

const file = '.svelte-kit/cloudflare/_worker.js';
const line = "export * from '../../src/lib/server/durable/index.ts';";
const src = readFileSync(file, 'utf8');
if (!src.includes(line)) writeFileSync(file, `${src.trimEnd()}\n${line}\n`);
console.log('Added Durable Object exports to', file);
