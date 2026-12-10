#!/usr/bin/env node
/**
 * Runs the containers spike against the deployed Worker.
 *
 *   node run.mjs probe [size]          environment report from inside the container
 *   node run.mjs limits [size]         every sandbox limit test
 *   node run.mjs bench [size] [count]  timing spread for one CPU-bound program (default 200 runs,
 *                                      about 1 s each, BENCH_ROUNDS changes the length)
 *   node run.mjs cold [size] [count]   cold start times (default 3)
 *   node run.mjs stop [size|all]       destroy containers now
 *   node run.mjs all                   everything above, then stop
 *
 * Sizes: standard-1 (1/2 vCPU) and standard-2 (1 vCPU). Default standard-2.
 * Reads SPIKE_URL and SPIKE_TOKEN from .spike.env. Results are saved in results/.
 * SPIKE_LOCAL=http://localhost:18080 talks to a local `docker run` of the image instead.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const env = Object.fromEntries(
	readFileSync(new URL('.spike.env', import.meta.url), 'utf8')
		.split('\n')
		.filter((l) => l.includes('='))
		.map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
);
const BASE = env.SPIKE_URL.replace(/\/$/, '');
const SIZES = ['standard-1', 'standard-2'];

const LOCAL = process.env.SPIKE_LOCAL;

async function call(size, path, body) {
	if (LOCAL && ['stop', 'start', 'status'].includes(path)) return { data: {}, coldStartMs: 0 };
	const res = await fetch(LOCAL ? `${LOCAL}/${path}` : `${BASE}/${size}/${path}`, {
		method: body ? 'POST' : 'GET',
		headers: { authorization: `Bearer ${env.SPIKE_TOKEN}`, 'content-type': 'application/json' },
		body: body && JSON.stringify(body)
	});
	const text = await res.text();
	if (!res.ok) throw new Error(`${path} on ${size}: HTTP ${res.status}: ${text.slice(0, 500)}`);
	return { data: JSON.parse(text), coldStartMs: Number(res.headers.get('x-cold-start-ms') ?? 0) };
}

const src = (file) => readFileSync(new URL(`tests/${file}`, import.meta.url), 'utf8');

function save(name, data) {
	mkdirSync(new URL('results/', import.meta.url), { recursive: true });
	if (LOCAL) name = `local-${name}`;
	const stamp = new Date().toISOString().replace(/[:.]/g, '-');
	const file = new URL(`results/${name}-${stamp}.json`, import.meta.url);
	writeFileSync(file, JSON.stringify(data, null, '\t') + '\n');
	console.log(`Saved ${file.pathname}`);
}

const RUN = { cpu: 2, wall: 5, memMb: 256, procs: 16, fsizeKb: 10240 };

// Each test: what to run, and a check that says whether the sandbox did its job.
const LIMIT_TESTS = [
	{
		name: 'hello (C)',
		file: 'hello.c',
		input: '2 3\n',
		pass: (r) => r.meta.status === undefined && r.stdout.trim() === '5'
	},
	{
		name: 'hello (Python)',
		file: 'hello.py',
		lang: 'py',
		input: '2 3\n',
		pass: (r) => r.meta.status === undefined && r.stdout.trim() === '5'
	},
	{
		name: 'memory: 1 GB under 256 MB',
		file: 'memhog.c',
		pass: (r) => r.meta['cg-oom-killed'] === '1' || r.meta.exitsig === '9'
	},
	{
		name: 'fork bomb under 16 processes',
		file: 'forkbomb.c',
		pass: (r) => /fork failed after \d+ children/.test(r.stdout)
	},
	{
		name: 'file write under 10 MB',
		file: 'bigfile.c',
		pass: (r) => r.meta.exitsig === '25' || /write failed/.test(r.stdout)
	},
	{
		name: 'stdout under 10 MB',
		file: 'bigstdout.c',
		pass: (r) => r.meta.exitsig === '25' || r.stdoutBytes <= 10240 * 1024
	},
	{
		name: 'network',
		file: 'net.c',
		pass: (r) => !/\(bad\)/.test(r.stdout) && /dns:/.test(r.stdout)
	},
	{
		name: 'sleep 60s under 5s wall',
		file: 'sleep.c',
		pass: (r) => r.meta.status === 'TO' && Number(r.meta['time-wall']) < 7
	},
	{
		name: 'infinite loop under 2s CPU',
		file: 'spin.c',
		pass: (r) => r.meta.status === 'TO' && Number(r.meta.time) < 3
	}
];

async function probe(size) {
	const { data, coldStartMs } = await call(size, 'probe');
	console.log(`\nProbe on ${size} (cold start ${coldStartMs} ms)\n`);
	console.log(JSON.stringify(data, null, 2));
	save(`probe-${size}`, { coldStartMs, ...data });
}

async function limits(size) {
	console.log(`\nLimit tests on ${size}\n`);
	const results = [];
	for (const t of LIMIT_TESTS) {
		const lang = t.lang ?? 'c';
		try {
			const { data } = await call(size, 'run', {
				lang,
				source: src(t.file),
				input: t.input ?? '',
				limits: RUN,
				repeat: 1
			});
			if (data.compile?.failed) {
				console.log(`FAIL  ${t.name}: compile failed\n${data.compile.stderr}`);
				results.push({ test: t.name, pass: false, data });
				continue;
			}
			const r = data.runs[0];
			const pass = t.pass(r);
			const summary = `status=${r.meta.status ?? 'OK'} time=${r.meta.time}s wall=${r.meta['time-wall']}s mem=${r.meta['cg-mem'] ?? r.meta['max-rss']}KB`;
			console.log(`${pass ? 'PASS' : 'FAIL'}  ${t.name}: ${summary}`);
			if (!pass) console.log(`      stdout: ${r.stdout.slice(0, 200)}\n      meta: ${JSON.stringify(r.meta)}`);
			results.push({ test: t.name, pass, run: r });
		} catch (e) {
			console.log(`ERROR ${t.name}: ${e.message}`);
			results.push({ test: t.name, pass: false, error: e.message });
		}
	}
	// The container must still answer after all of that.
	const alive = await call(size, 'health').then(
		() => true,
		() => false
	);
	console.log(`${alive ? 'PASS' : 'FAIL'}  container still answering after the tests`);
	save(`limits-${size}`, { results, alive });
}

function stats(xs) {
	const s = [...xs].sort((a, b) => a - b);
	const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
	const mean = s.reduce((a, b) => a + b, 0) / s.length;
	const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / s.length);
	return {
		n: s.length,
		min: s[0],
		median: q(0.5),
		p95: q(0.95),
		max: s[s.length - 1],
		mean: +mean.toFixed(4),
		stdev: +sd.toFixed(4),
		spreadPct: +(((q(0.95) - s[0]) / s[0]) * 100).toFixed(1)
	};
}

async function bench(size, count = 200) {
	console.log(`\nTiming ${count} runs of bench.c on ${size}`);
	const runs = [];
	const BATCH = 20;
	while (runs.length < count) {
		const n = Math.min(BATCH, count - runs.length);
		const { data } = await call(size, 'run', {
			lang: 'c',
			source: src('bench.c'),
			input: `${process.env.BENCH_ROUNDS ?? 460}\n`,
			limits: { ...RUN, cpu: 10, wall: 20 },
			repeat: n
		});
		runs.push(...data.runs);
		process.stdout.write(`  ${runs.length}/${count}\r`);
	}
	const outputs = new Set(runs.map((r) => r.stdout.trim()));
	const cpu = stats(runs.map((r) => Number(r.meta.time)));
	const wall = stats(runs.map((r) => Number(r.meta['time-wall'])));
	console.log(`\nCPU time (s):  ${JSON.stringify(cpu)}`);
	console.log(`Wall time (s): ${JSON.stringify(wall)}`);
	if (outputs.size !== 1) console.log(`WARNING: outputs differed between runs`);
	save(`bench-${size}`, { cpu, wall, runs: runs.map((r) => r.meta) });
}

async function cold(size, count = 3) {
	console.log(`\nCold starts on ${size}`);
	const times = [];
	for (let i = 0; i < count; i++) {
		await call(size, 'stop');
		await new Promise((r) => setTimeout(r, 3000));
		const began = Date.now();
		const { data } = await call(size, 'start');
		times.push({ insideMs: data.coldStartMs, roundTripMs: Date.now() - began });
		console.log(`  start ${i + 1}: ${data.coldStartMs} ms inside, ${Date.now() - began} ms round trip`);
	}
	save(`cold-${size}`, { times });
}

// Stops each container separately, retrying, and checks it really stopped.
async function stop(which = 'all') {
	for (const size of which === 'all' ? SIZES : [which]) {
		let stopped = false;
		for (let attempt = 1; attempt <= 5 && !stopped; attempt++) {
			try {
				await call(size, 'stop');
				stopped = LOCAL || !(await call(size, 'status')).data.running;
			} catch (e) {
				console.log(`  stop ${size}, attempt ${attempt}: ${e.message.slice(0, 120)}`);
			}
			if (!stopped) await new Promise((r) => setTimeout(r, 3000));
		}
		console.log(stopped ? `Stopped ${size}` : `WARNING: ${size} may still be running`);
	}
}

const [cmd, a, b] = process.argv.slice(2);
const size = SIZES.includes(a) ? a : 'standard-2';
try {
	if (cmd === 'probe') await probe(size);
	else if (cmd === 'limits') await limits(size);
	else if (cmd === 'bench') await bench(size, Number(b) || 200);
	else if (cmd === 'cold') await cold(size, Number(b) || 3);
	else if (cmd === 'stop') await stop(a ?? 'all');
	else if (cmd === 'all') {
		await probe('standard-2');
		await limits('standard-2');
		for (const s of SIZES) await bench(s);
		for (const s of SIZES) await cold(s);
	} else {
		console.log(readFileSync(new URL(import.meta.url)).toString().split('*/')[0]);
		process.exit(1);
	}
} finally {
	if (cmd === 'all' || cmd === 'bench' || cmd === 'limits' || cmd === 'probe') {
		await stop('all').catch((e) => console.error(`Couldn't stop containers: ${e.message}`));
	}
}
