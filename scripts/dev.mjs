#!/usr/bin/env node
// `pnpm dev`: the vite dev server, the Durable Objects in `wrangler dev`, and the judge image in
// local Docker, so judging works in dev (scripts/dev-config.js explains the split).
//
// The judge container needs the image built first, for this Mac's own platform:
//   docker build --build-arg PLATFORM=linux/arm64 -t swiftjudge-judge:dev judge
// Without it, everything else still runs and submissions wait in the queue.
import { spawn, spawnSync } from 'node:child_process';
import { AGENT_PORT, DO_PORT, durableConfig } from './dev-config.js';

const IMAGE = 'swiftjudge-judge:dev';
const CONTAINER = 'sj-judge-dev';

const run = (cmd, args, env = {}) =>
	spawn(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });

function startJudge() {
	const image = spawnSync('docker', ['image', 'inspect', IMAGE], { stdio: 'ignore' });
	if (image.error || image.status !== 0) {
		console.warn(
			`\nNo ${IMAGE} image, so nothing will judge. Build it with:\n` +
				`  docker build --build-arg PLATFORM=linux/arm64 -t ${IMAGE} judge\n`
		);
		return false;
	}
	spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
	const r = spawnSync(
		'docker',
		[
			'run',
			'-d',
			'--rm',
			'--name',
			CONTAINER,
			'--privileged',
			'--cgroupns=private',
			'-p',
			`127.0.0.1:${AGENT_PORT}:8080`,
			IMAGE
		],
		{ stdio: ['ignore', 'ignore', 'inherit'] }
	);
	if (r.status !== 0) {
		console.warn('The judge container did not start, so nothing will judge.');
		return false;
	}
	console.log(`Judge container ${CONTAINER} on port ${AGENT_PORT}.`);
	return true;
}

const judge = startJudge();
const children = [
	run('pnpm', [
		'exec',
		'wrangler',
		'dev',
		'-c',
		durableConfig(),
		'--port',
		String(DO_PORT),
		'--inspector-port',
		'9239'
	]),
	// Extra arguments go to vite, like `pnpm dev --port 5175`.
	run('pnpm', ['exec', 'vite', 'dev', ...process.argv.slice(2)])
];

let stopping = false;
const stop = () => {
	if (stopping) return;
	stopping = true;
	for (const child of children) child.kill('SIGINT');
	if (judge) spawnSync('docker', ['stop', CONTAINER], { stdio: 'ignore' });
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) child.on('exit', stop);
