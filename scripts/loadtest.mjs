#!/usr/bin/env node
// Load test for contest day (PLAN.md section 18, step 10): every team has its problem page open
// (one feed socket each), the audience watches the board, and teams submit at random moments in
// the last minutes of the contest. Reports how long submissions take to send and to get a
// verdict back over the socket, any errors, and how big the socket messages are.
//
//   node scripts/loadtest.mjs <config.json> [--window 600] [--per-team 2] [--audience 50]
//
// The config comes from scripts/loadtest-seed-local.mjs for a local run:
//   { "base", "slug", "audience", "problems": ["A", ...], "teams": ["<session cookie>", ...] }
//
// Against the live site this starts judge containers, which cost money. Check with Sam first.
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (name, def) => {
	const i = args.indexOf(`--${name}`);
	return i === -1 ? def : Number(args[i + 1]);
};
const cfg = JSON.parse(readFileSync(args[0], 'utf8'));
const WINDOW_S = opt('window', 600);
const PER_TEAM = opt('per-team', 2);
const AUDIENCE = opt('audience', 50);
const AC_SHARE = 0.6;
const base = cfg.base.replace(/\/$/, '');
const wsBase = base.replace(/^http/, 'ws');
const origin = new URL(base).origin;

const SOURCES = {
	ac: 'import sys\nprint(sum(map(int, sys.stdin.read().split())))\n',
	wa: 'print(0)\n'
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, p) => {
	if (!xs.length) return null;
	const s = [...xs].sort((a, b) => a - b);
	return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]);
};
const summary = (xs) => ({ n: xs.length, p50: pct(xs, 50), p95: pct(xs, 95), max: pct(xs, 100) });

const stats = {
	submitMs: [],
	verdictMs: [],
	pageMs: [],
	errors: new Map(),
	feedMsgs: 0,
	feedBytes: [],
	boardMsgs: 0,
	boardBytes: [],
	socketsOpen: 0,
	socketFailures: 0,
	reconnects: 0,
	verdicts: new Map()
};
const err = (what) => stats.errors.set(what, (stats.errors.get(what) ?? 0) + 1);

/** Submissions waiting for a verdict: id -> sent time. */
const waiting = new Map();

let stopping = false;

/** Opens a socket and, like the browser, reopens it with a fresh ticket whenever it closes. */
async function openSocket(ticketPath, cookie, onMessage) {
	const r = await fetch(base + ticketPath, {
		headers: { accept: 'application/json', ...(cookie ? { cookie: `sj_session=${cookie}` } : {}) }
	});
	if (!r.ok) throw new Error(`ticket ${r.status}`);
	const { socket } = await r.json();
	const ws = new WebSocket(wsBase + socket);
	await new Promise((resolve, reject) => {
		ws.onopen = resolve;
		ws.onerror = () => reject(new Error('socket error'));
	});
	stats.socketsOpen++;
	ws.onmessage = (e) => onMessage(String(e.data));
	ws.onclose = async () => {
		stats.socketsOpen--;
		if (stopping) return;
		for (let wait = 500; !stopping; wait = Math.min(wait * 2, 30_000)) {
			await sleep(wait * (0.5 + Math.random()));
			try {
				sockets.push(await openSocket(ticketPath, cookie, onMessage));
				stats.reconnects++;
				return;
			} catch {
				// Try again.
			}
		}
	};
	return ws;
}

function onFeed(text) {
	stats.feedMsgs++;
	stats.feedBytes.push(text.length);
	const msg = JSON.parse(text);
	for (const s of msg.team?.submissions ?? []) {
		const sent = waiting.get(s.id);
		if (sent === undefined || s.state !== 'done') continue;
		waiting.delete(s.id);
		stats.verdictMs.push(Date.now() - sent);
		stats.verdicts.set(s.verdict ?? 'held', (stats.verdicts.get(s.verdict ?? 'held') ?? 0) + 1);
	}
}

async function submit(cookie, letter) {
	const ac = Math.random() < AC_SHARE;
	const body = new URLSearchParams({ language: 'python3', source: ac ? SOURCES.ac : SOURCES.wa });
	const t0 = Date.now();
	try {
		const r = await fetch(`${base}/c/${cfg.slug}/p/${letter}?/submit`, {
			method: 'POST',
			headers: {
				cookie: `sj_session=${cookie}`,
				origin,
				'x-sveltekit-action': 'true',
				'content-type': 'application/x-www-form-urlencoded'
			},
			body
		});
		const text = await r.text();
		stats.submitMs.push(Date.now() - t0);
		const res = JSON.parse(text);
		if (res.type !== 'success') {
			// SvelteKit's devalue format: the message is the second string in the array.
			const data = JSON.parse(res.data ?? '[]');
			err(`submit ${res.status}: ${data.find((x) => typeof x === 'string') ?? res.type}`);
			return;
		}
		const data = JSON.parse(res.data);
		waiting.set(data[1], t0);
	} catch (e) {
		err(`submit failed: ${e.message}`);
	}
}

async function pageLoad(cookie, letter) {
	const t0 = Date.now();
	try {
		const r = await fetch(`${base}/c/${cfg.slug}/p/${letter}`, {
			headers: { cookie: `sj_session=${cookie}` }
		});
		await r.text();
		if (!r.ok) err(`page ${r.status}`);
		stats.pageMs.push(Date.now() - t0);
	} catch (e) {
		err(`page failed: ${e.message}`);
	}
}

const sockets = [];
console.log(`Opening ${cfg.teams.length} team feeds and ${AUDIENCE} audience boards...`);
const t0 = Date.now();
await Promise.all(
	cfg.teams.map(async (cookie, i) => {
		await sleep((i / cfg.teams.length) * 5000);
		try {
			sockets.push(await openSocket(`/c/${cfg.slug}/live?feed=1`, cookie, onFeed));
		} catch (e) {
			stats.socketFailures++;
			err(`team socket: ${e.message}`);
		}
	})
);
await Promise.all(
	Array.from({ length: AUDIENCE }, async (_, i) => {
		await sleep((i / Math.max(1, AUDIENCE)) * 2000);
		try {
			sockets.push(
				await openSocket(`/a/${cfg.audience}/live`, null, (text) => {
					stats.boardMsgs++;
					stats.boardBytes.push(text.length);
				})
			);
		} catch (e) {
			stats.socketFailures++;
			err(`audience socket: ${e.message}`);
		}
	})
);
console.log(`${stats.socketsOpen} sockets open after ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// Each team submits PER_TEAM times at random moments, each to a different problem so the
// per-problem rate limit doesn't refuse them. A page load goes with every submission.
console.log(`Sending ${cfg.teams.length * PER_TEAM} submissions over ${WINDOW_S} s...`);
const jobs = [];
for (const cookie of cfg.teams) {
	const letters = [...cfg.problems].sort(() => Math.random() - 0.5).slice(0, PER_TEAM);
	for (const letter of letters) {
		const at = Math.random() * WINDOW_S * 1000;
		jobs.push(
			sleep(at).then(() => Promise.all([submit(cookie, letter), pageLoad(cookie, letter)]))
		);
	}
}
const progress = setInterval(() => {
	console.log(
		`  ${((Date.now() - t0) / 1000).toFixed(0)} s: ${stats.submitMs.length} sent, ` +
			`${stats.verdictMs.length} verdicts, ${waiting.size} waiting, ${stats.socketsOpen} sockets`
	);
}, 15_000);
await Promise.all(jobs);

// Wait for the queue to drain, up to five minutes.
const drainUntil = Date.now() + 5 * 60_000;
while (waiting.size && Date.now() < drainUntil) await sleep(1000);
clearInterval(progress);
stopping = true;
for (const ws of sockets) ws.close();

const kb = (xs) => ({ ...summary(xs.map((x) => x / 1024)), unit: 'KB' });
const report = {
	teams: cfg.teams.length,
	audience: AUDIENCE,
	windowS: WINDOW_S,
	submissions: cfg.teams.length * PER_TEAM,
	submitMs: summary(stats.submitMs),
	verdictMs: summary(stats.verdictMs),
	pageMs: summary(stats.pageMs),
	noVerdict: waiting.size,
	verdicts: Object.fromEntries(stats.verdicts),
	feed: { messages: stats.feedMsgs, size: kb(stats.feedBytes) },
	board: { messages: stats.boardMsgs, size: kb(stats.boardBytes) },
	socketFailures: stats.socketFailures,
	reconnects: stats.reconnects,
	errors: Object.fromEntries(stats.errors)
};
console.log(JSON.stringify(report, null, 2));
process.exit(0);
