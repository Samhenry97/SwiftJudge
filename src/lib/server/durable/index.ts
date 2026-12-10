/**
 * The Durable Object classes. adapter-cloudflare builds `_worker.js` without them, so
 * `scripts/worker-exports.js` adds `export * from` this file after `vite build`, and wrangler
 * bundles them in on deploy.
 */
export { ContestRoom } from './room.ts';
export { JudgeSlot } from './slot.ts';
export { JudgeFleet } from './fleet.ts';
