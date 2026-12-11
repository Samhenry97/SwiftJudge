#!/usr/bin/env node
// Seeds the LOCAL database with a contest for scripts/loadtest.mjs: TEAMS teams (300 by default)
// in two divisions, ten copies of the seed "Add Two Numbers" problem, masking on, and the clock
// set so the contest is in its last ten minutes with the board frozen. Every wrangler call passes
// --local, so the live site is never touched. Run scripts/seed-local.mjs once first for the
// problem's tests.
//
//   node scripts/loadtest-seed-local.mjs [teams] > /tmp/sj-load.json
//
// Prints JSON for loadtest.mjs: the contest slug, audience token and one session cookie per team.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TEAMS = Number(process.argv[2] ?? 300);
const PROBLEMS = 10;
const CONTEST = 'loadcontest0000000000000';
const SOURCE = 'seedsum00000000000000000';
const ACCOUNT = 'seedadmin0000000000000000';
const DIVS = ['loaddivhigh0000000000000', 'loaddivcollege00000000000'];
const AUDIENCE = 'loadaudiencetoken000000000000000';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const pad = (n, w = 4) => String(n).padStart(w, '0');
const now = Date.now();
const HOUR = 3_600_000;
const sql = [];

const where = `contest_id = ${q(CONTEST)}`;
for (const t of ['clarifications', 'announcements', 'contest_pauses', 'contest_problems']) {
	sql.push(`DELETE FROM ${t} WHERE ${where};`);
}
sql.push(
	`DELETE FROM test_results WHERE submission_id IN (SELECT id FROM submissions WHERE ${where});`
);
sql.push(`DELETE FROM verdict_changes WHERE ${where};`);
sql.push(`DELETE FROM submissions WHERE ${where};`);
sql.push(
	`DELETE FROM sessions WHERE contest_login_id IN (SELECT id FROM contest_logins WHERE ${where});`
);
sql.push(`DELETE FROM teams WHERE ${where};`);
sql.push(`DELETE FROM contest_logins WHERE ${where};`);
sql.push(`DELETE FROM divisions WHERE ${where};`);
sql.push(`DELETE FROM contests WHERE id = ${q(CONTEST)};`);

// Five hours, ten minutes left, frozen for the last hour.
const settings = { maskNames: true, pools: { judge: 8, box: 2 } };
sql.push(
	`INSERT INTO contests (id, slug, name, visibility, starts_at, duration_ms, freeze_at_ms, settings, audience_token, state, created_by) VALUES (${q(CONTEST)}, 'load-test', 'Load Test', 'private', ${now - 5 * HOUR + 10 * 60_000}, ${5 * HOUR}, ${4 * HOUR}, ${q(JSON.stringify(settings))}, ${q(AUDIENCE)}, 'ready', ${q(ACCOUNT)});`
);
sql.push(
	`INSERT INTO divisions (id, contest_id, name, alias_prefix, audience_token) VALUES (${q(DIVS[0])}, ${q(CONTEST)}, 'High School', 'H', 'loadaudiencehigh0000000000000000'), (${q(DIVS[1])}, ${q(CONTEST)}, 'College', 'C', 'loadaudiencecollege0000000000000');`
);

// Ten problems that share the seed problem's tests.
const problems = [];
for (let i = 0; i < PROBLEMS; i++) {
	const id = `loadprob${pad(i, 16)}`;
	const letter = String.fromCharCode(65 + i);
	problems.push({ id, letter });
	for (const t of ['problem_tests', 'problem_versions']) {
		sql.push(`DELETE FROM ${t} WHERE problem_id = ${q(id)};`);
	}
	sql.push(`DELETE FROM problems WHERE id = ${q(id)};`);
	sql.push(
		`INSERT INTO problems (id, slug, visibility, created_by, current_version) VALUES (${q(id)}, ${q(`load-${letter.toLowerCase()}`)}, 'contest', ${q(ACCOUNT)}, 1);`
	);
	sql.push(
		`INSERT INTO problem_versions (problem_id, version, title, statement_md, kind, settings, programs, created_by, frozen_at) SELECT ${q(id)}, 1, ${q(`Sum ${letter}`)}, statement_md, kind, settings, programs, created_by, ${now} FROM problem_versions WHERE problem_id = ${q(SOURCE)} AND version = 1;`
	);
	sql.push(
		`INSERT INTO problem_tests (problem_id, version, ord, name, is_sample, input_hash, answer_hash, input_size, answer_size, interaction_hash) SELECT ${q(id)}, 1, ord, name, is_sample, input_hash, answer_hash, input_size, answer_size, interaction_hash FROM problem_tests WHERE problem_id = ${q(SOURCE)} AND version = 1;`
	);
	sql.push(
		`INSERT INTO contest_problems (contest_id, problem_id, version, letter, color) VALUES (${q(CONTEST)}, ${q(id)}, 1, ${q(letter)}, '#43a047');`
	);
}

const teams = [];
for (let i = 1; i <= TEAMS; i++) {
	const id = `loadteam${pad(i, 16)}`;
	const login = `loadlogin${pad(i, 15)}`;
	const token = `local-load-team-${pad(i)}`;
	teams.push(token);
	sql.push(
		`INSERT INTO contest_logins (id, contest_id, role, username, password_hash, created_by) VALUES (${q(login)}, ${q(CONTEST)}, 'team', ${q(`team${i}`)}, 'none', ${q(ACCOUNT)});`
	);
	sql.push(
		`INSERT INTO teams (id, contest_id, division_id, contest_login_id, name, affiliation) VALUES (${q(id)}, ${q(CONTEST)}, ${q(DIVS[i % 2])}, ${q(login)}, ${q(`Load Team ${i}`)}, ${q(`School ${i % 40}`)});`
	);
	sql.push(
		`INSERT INTO sessions (token_hash, contest_login_id, last_seen_at, expires_at) VALUES (${q(sha(token))}, ${q(login)}, ${now}, ${now + 86_400_000});`
	);
}

const tmp = mkdtempSync(join(tmpdir(), 'sj-load-'));
const file = join(tmp, 'load.sql');
writeFileSync(file, sql.join('\n') + '\n');
execFileSync('pnpm', ['exec', 'wrangler', 'd1', 'execute', 'DB', '--local', '--file', file], {
	stdio: ['ignore', 'ignore', 'inherit']
});
console.log(
	JSON.stringify({
		base: 'http://localhost:5174',
		slug: 'load-test',
		audience: AUDIENCE,
		problems: problems.map((p) => p.letter),
		teams
	})
);
