#!/usr/bin/env node
// `pnpm dev`: the vite dev server, the Durable Objects in `wrangler dev`, and the judge image in
// local Docker, so judging works in dev (scripts/dev-config.js explains the split).
//
// The judge container needs the image built first, for this Mac's own platform:
//   docker build --build-arg PLATFORM=linux/arm64 -t swiftjudge-judge:dev judge
// Without it, everything else still runs and submissions wait in the queue. Dev checks the
// container every few seconds and starts it again if it stops, or once the image or Docker shows up.
import { spawn, spawnSync } from 'node:child_process';
import {
	AGENT_PORT,
	DO_PORT,
	INSPECTOR_PORT,
	JUDGE_CONTAINER,
	durableConfig
} from './dev-config.js';

const IMAGE = 'swiftjudge-judge:dev';
const CONTAINER = JUDGE_CONTAINER;
const CHECK_MS = 5000;

const run = (cmd, args, env = {}) =>
	spawn(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });

const docker = (...args) => spawnSync('docker', args, { encoding: 'utf8', timeout: 15000 });

// Each warning prints once until things change, so a missing image doesn't repeat every check.
let warned = '';
const warn = (key, msg) => {
	if (warned === key) return;
	warned = key;
	console.warn(msg);
};

function startJudge() {
	const r = docker(
		'run',
		'-d',
		'--name',
		CONTAINER,
		'--privileged',
		'--cgroupns=private',
		'-p',
		`127.0.0.1:${AGENT_PORT}:8080`,
		IMAGE
	);
	if (r.status !== 0) {
		warn('start', `\nThe judge container did not start, so nothing will judge:\n${r.stderr}`);
		return;
	}
	warned = '';
	console.log(`Judge container ${CONTAINER} on port ${AGENT_PORT}.`);
}

function checkJudge() {
	if (docker('info', '--format', '{{.ServerVersion}}').status !== 0) {
		warn(
			'docker',
			'\nDocker is not running, so nothing will judge. Dev starts the judge once it is.'
		);
		return;
	}
	if (docker('image', 'inspect', IMAGE).status !== 0) {
		warn(
			'image',
			`\nNo ${IMAGE} image, so nothing will judge. Build it with:\n` +
				`  docker build --build-arg PLATFORM=linux/arm64 -t ${IMAGE} judge\n`
		);
		return;
	}
	const state = docker('inspect', '-f', '{{.State.Running}} {{.State.ExitCode}}', CONTAINER);
	if (state.status === 0) {
		const [running, code] = state.stdout.trim().split(' ');
		if (running === 'true') return;
		// It stopped. Show why before starting a fresh one.
		const logs = docker('logs', '--tail', '20', CONTAINER);
		console.warn(
			`\nThe judge container stopped with exit code ${code}. Starting it again. Its last output:\n` +
				`${logs.stdout}${logs.stderr}`
		);
		docker('rm', '-f', CONTAINER);
	}
	startJudge();
}

// Start fresh, so a rebuilt image is the one that runs.
docker('rm', '-f', CONTAINER);
checkJudge();
const watch = setInterval(checkJudge, CHECK_MS);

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
		String(INSPECTOR_PORT)
	]),
	// Extra arguments go to vite, like `pnpm dev --port 5175`.
	run('pnpm', ['exec', 'vite', 'dev', ...process.argv.slice(2)])
];

let stopping = false;
const stop = () => {
	if (stopping) return;
	stopping = true;
	clearInterval(watch);
	for (const child of children) child.kill('SIGINT');
	docker('rm', '-f', CONTAINER);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) child.on('exit', stop);
