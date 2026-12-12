#!/usr/bin/env node
// Crash test for `LOCAL=1 pnpm dev` (PLAN.md section 18, step 10). Sends a slow submission to
// the seed contest, kills the judge container with SIGKILL while it's judging (what an
// out-of-memory kill looks like from outside), waits for dev to start it again, and checks the
// submission went back on the queue and was judged exactly once. Then it kills the judge every
// time it takes one submission, and checks the room gives up with a judging error instead of
// looping. Local only: it reads the local database and kills the local judge container.
//
//   node scripts/seed-local.mjs && node scripts/crashtest-local.mjs
//
// Against a second copy (scripts/dev-config.js), pass the same DEV_COPY and the dev server's
// address: DEV_COPY=2 BASE=http://localhost:5175 node scripts/crashtest-local.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import { JUDGE_CONTAINER as CONTAINER } from './dev-config.js';

const BASE = process.env.BASE ?? 'http://localhost:5174';
const COOKIE = 'sj_session=local-dev-team1-token';
// About a second of CPU on each of the three tests, under the 2 s limit.
const SLOW = `import time
t = time.process_time()
while time.process_time() - t < 1.0:
    pass
print(sum(map(int, input().split())))
`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sql = (q) =>
	JSON.parse(
		execFileSync(
			'pnpm',
			['exec', 'wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', q],
			{
				stdio: ['ignore', 'pipe', 'ignore']
			}
		).toString()
	)[0].results;

async function submit(source) {
	const r = await fetch(`${BASE}/c/seed-contest/p/A?/submit`, {
		method: 'POST',
		headers: {
			cookie: COOKIE,
			origin: BASE,
			'x-sveltekit-action': 'true',
			'content-type': 'application/x-www-form-urlencoded'
		},
		body: new URLSearchParams({ language: 'python3', source })
	});
	const res = await r.json();
	if (res.type !== 'success') throw new Error(`submit failed: ${res.data}`);
	return JSON.parse(res.data)[1];
}

const state = (id) => sql(`select state, verdict, attempts from submissions where id = '${id}'`)[0];

// `pnpm dev` starts the judge again within a few seconds of it stopping (scripts/dev.mjs). The
// test leaves that to it, since starting one here too races it and kills the new container.
async function judgeBack() {
	const until = Date.now() + 30_000;
	for (;;) {
		const r = spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', CONTAINER], {
			encoding: 'utf8'
		});
		if (r.stdout.trim() === 'true') return;
		if (Date.now() > until) throw new Error('the judge container did not come back');
		await sleep(250);
	}
}

async function waitFor(id, pred, what, ms = 120_000) {
	const until = Date.now() + ms;
	for (;;) {
		const s = state(id);
		if (pred(s)) return s;
		if (Date.now() > until) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(s)}`);
		await sleep(250);
	}
}

const results = [];
const check = (name, ok, detail) => {
	results.push({ name, ok, detail });
	console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
};

// 1. Kill the judge mid-submission.
const id = await submit(SLOW);
console.log(`Submitted ${id}, waiting for a judge to take it...`);
await waitFor(id, (s) => s.state === 'judging', 'judging');
await sleep(800);
const killedAt = Date.now();
spawnSync('docker', ['kill', '-s', 'KILL', CONTAINER], { stdio: 'ignore' });
console.log('Killed the judge container mid-judging.');
await sleep(1500);
const mid = state(id);
check(
	'the submission goes back on the queue',
	mid.state === 'queued' || mid.state === 'judging',
	JSON.stringify(mid)
);
await judgeBack();
console.log('The judge container is back.');
const done = await waitFor(id, (s) => s.state === 'done', 'a verdict');
check(
	'it gets judged after the restart',
	done.verdict === 'AC',
	`${done.verdict} after ${((Date.now() - killedAt) / 1000).toFixed(1)} s`
);
check('it was taken twice', done.attempts === 2, `attempts ${done.attempts}`);
const changes = sql(`select reason from verdict_changes where submission_id = '${id}'`);
check('exactly one verdict in the audit log', changes.length === 1, JSON.stringify(changes));
const tests = sql(`select count(*) n from test_results where submission_id = '${id}'`)[0].n;
check('one result per test, none doubled', tests === 3, `${tests} rows`);

// 2. Kill an idle judge, then submit: the next submission has to bring it back.
spawnSync('docker', ['kill', '-s', 'KILL', CONTAINER], { stdio: 'ignore' });
await sleep(1000);
const id2 = await submit('import sys\nprint(sum(map(int, sys.stdin.read().split())))\n');
const t2 = Date.now();
const done2 = await waitFor(id2, (s) => s.state === 'done', 'a verdict after an idle crash');
check(
	'a judge that died while idle comes back for the next submission',
	done2.verdict === 'AC',
	`${((Date.now() - t2) / 1000).toFixed(1)} s`
);

// 3. A submission that takes down every judge that tries it, like one that runs the agent out of
// memory: after MAX_ATTEMPTS deaths the room records a judging error.
const MAX_ATTEMPTS = 3;
const id3 = await submit(SLOW);
for (let i = 1; i <= MAX_ATTEMPTS; i++) {
	await waitFor(id3, (s) => s.state === 'judging' && s.attempts === i, `attempt ${i}`);
	await sleep(800);
	spawnSync('docker', ['kill', '-s', 'KILL', CONTAINER], { stdio: 'ignore' });
	console.log(`Killed the judge on attempt ${i}.`);
	await sleep(1500);
	await judgeBack();
}
const done3 = await waitFor(id3, (s) => s.state === 'done', 'a judging error');
check(
	'a submission that kills every judge ends as a judging error',
	done3.verdict === 'JE',
	JSON.stringify(done3)
);
const changes3 = sql(`select reason from verdict_changes where submission_id = '${id3}'`);
check('one verdict in the audit log for it', changes3.length === 1, JSON.stringify(changes3));

const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `${failed} checks failed.` : 'Every check passed.');
process.exit(failed ? 1 : 0);
