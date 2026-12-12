#!/usr/bin/env node
// Seeds the LOCAL database and bucket for `LOCAL=1 pnpm dev`. It never touches the live site:
// every wrangler call passes --local.
//
//   wrangler d1 migrations apply DB --local
//   node scripts/seed-local.mjs
//
// Makes a site admin with a ready session (the cookie is printed at the end), three archived
// practice problems (a standard one, an interactive one and a test box), and a running private
// contest using them with two team logins. Run it again to reset them.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BUCKET = 'swiftjudge';
const tmp = mkdtempSync(join(tmpdir(), 'sj-seed-'));
const sha = (s) => createHash('sha256').update(s).digest('hex');
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

function wrangler(args) {
	return execFileSync('pnpm', ['exec', 'wrangler', ...args], {
		stdio: ['ignore', 'pipe', 'inherit']
	});
}

/** Puts text in the local bucket under its hash and returns the hash. */
function blob(text) {
	const hash = sha(text);
	const file = join(tmp, hash);
	writeFileSync(file, text);
	wrangler(['r2', 'object', 'put', `${BUCKET}/blobs/${hash}`, '--file', file, '--local']);
	return hash;
}

const ACCOUNT = 'seedadmin0000000000000000';
const TOKEN = 'local-dev-session-token';
const now = Date.now();
const sql = [];

sql.push(`DELETE FROM sessions WHERE account_id = ${q(ACCOUNT)};`);
sql.push(
	`INSERT OR IGNORE INTO accounts (id, username, display_name, email, email_verified_at, is_admin) VALUES (${q(ACCOUNT)}, 'seedadmin', 'Seed Admin', 'seed@example.com', ${now}, 1);`
);
sql.push(
	`INSERT INTO sessions (token_hash, account_id, last_seen_at, expires_at) VALUES (${q(sha(TOKEN))}, ${q(ACCOUNT)}, ${now}, ${now + 30 * 86_400_000});`
);

// A private contest that started a minute ago and runs for two hours, with the three problems,
// two divisions and two team logins with ready sessions. Each run resets it.
const CONTEST = 'seedcontest0000000000000';
const DIVS = ['seeddivhigh000000000000', 'seeddivcollege0000000000'];
const TEAMS = [
	{ id: 'seedteam1000000000000000', login: 'seedlogin100000000000000', name: 'Byte Me', div: 0 },
	{
		id: 'seedteam2000000000000000',
		login: 'seedlogin200000000000000',
		name: 'Null Pointers',
		div: 1
	}
];
// The seed contest goes first, since its rows point at the problems.
const contestWhere = `contest_id = ${q(CONTEST)}`;
for (const t of ['clarifications', 'announcements', 'contest_pauses', 'contest_problems']) {
	sql.push(`DELETE FROM ${t} WHERE ${contestWhere};`);
}
sql.push(
	`DELETE FROM test_results WHERE submission_id IN (SELECT id FROM submissions WHERE ${contestWhere});`
);
sql.push(`DELETE FROM verdict_changes WHERE ${contestWhere};`);
sql.push(`DELETE FROM submissions WHERE ${contestWhere};`);
sql.push(`DELETE FROM testbox_queries WHERE ${contestWhere};`);
sql.push(
	`DELETE FROM testbox_counts WHERE asker IN (SELECT 'team:' || id FROM teams WHERE ${contestWhere});`
);
sql.push(
	`DELETE FROM sessions WHERE contest_login_id IN (SELECT id FROM contest_logins WHERE ${contestWhere});`
);
sql.push(`DELETE FROM teams WHERE ${contestWhere};`);
sql.push(`DELETE FROM contest_logins WHERE ${contestWhere};`);
sql.push(`DELETE FROM divisions WHERE ${contestWhere};`);
sql.push(`DELETE FROM contests WHERE id = ${q(CONTEST)};`);

function problem({ id, slug, title, kind, statement, tests, programs = {}, difficulty }) {
	for (const t of ['problem_search', 'problem_tests', 'problem_versions', 'problem_tags']) {
		sql.push(`DELETE FROM ${t} WHERE problem_id = ${q(id)};`);
	}
	sql.push(
		`DELETE FROM test_results WHERE submission_id IN (SELECT id FROM submissions WHERE problem_id = ${q(id)});`
	);
	sql.push(
		`DELETE FROM verdict_changes WHERE submission_id IN (SELECT id FROM submissions WHERE problem_id = ${q(id)});`
	);
	sql.push(`DELETE FROM submissions WHERE problem_id = ${q(id)};`);
	// Other local contests may use the seed problems too.
	sql.push(`DELETE FROM contest_problems WHERE problem_id = ${q(id)};`);
	sql.push(`DELETE FROM testbox_queries WHERE problem_id = ${q(id)};`);
	sql.push(`DELETE FROM testbox_counts WHERE problem_id = ${q(id)};`);
	sql.push(`DELETE FROM problems WHERE id = ${q(id)};`);
	sql.push(
		`INSERT INTO problems (id, slug, visibility, created_by, current_version, difficulty, archive_version, archived_at) VALUES (${q(id)}, ${q(slug)}, 'archive', ${q(ACCOUNT)}, 1, ${difficulty}, 1, ${now});`
	);
	sql.push(
		`INSERT INTO problem_versions (problem_id, version, title, statement_md, kind, settings, programs, created_by, frozen_at) VALUES (${q(id)}, 1, ${q(title)}, ${q(statement)}, ${q(kind)}, '{}', ${q(JSON.stringify(programs))}, ${q(ACCOUNT)}, ${now});`
	);
	tests.forEach((t, i) => {
		const input = blob(t.input);
		const answer = blob(t.answer);
		const interaction = t.interaction ? q(blob(t.interaction)) : 'NULL';
		sql.push(
			`INSERT INTO problem_tests (problem_id, version, ord, name, is_sample, input_hash, answer_hash, input_size, answer_size, interaction_hash) VALUES (${q(id)}, 1, ${i + 1}, ${q(t.name)}, ${t.sample ? 1 : 0}, ${q(input)}, ${q(answer)}, ${Buffer.byteLength(t.input)}, ${Buffer.byteLength(t.answer)}, ${interaction});`
		);
	});
	sql.push(
		`INSERT INTO problem_search (problem_id, title, body) VALUES (${q(id)}, ${q(title)}, ${q(statement)});`
	);
}

problem({
	id: 'seedsum00000000000000000',
	slug: 'seed-sum',
	title: 'Add Two Numbers',
	kind: 'standard',
	difficulty: 1,
	statement:
		'Read two integers $a$ and $b$ and print $a + b$.\n\n## Input\n\nOne line with $a$ and $b$ ($|a|, |b| \\le 10^9$).\n\n## Output\n\nTheir sum.',
	tests: [
		{ name: 'sample/1', sample: true, input: '1 2\n', answer: '3\n' },
		{ name: 'sample/2', sample: true, input: '-5 5\n', answer: '0\n' },
		{ name: 'secret/1', input: '1000000000 1000000000\n', answer: '2000000000\n' }
	]
});

const interactor = blob(`import sys
secret = int(open(sys.argv[1]).read())
for guesses in range(1, 31):
    line = sys.stdin.readline()
    if not line:
        open(sys.argv[3] + "judgemessage.txt", "w").write("no guess")
        sys.exit(43)
    g = int(line)
    if g == secret:
        print("correct", flush=True)
        sys.exit(42)
    print("higher" if g < secret else "lower", flush=True)
open(sys.argv[3] + "judgemessage.txt", "w").write("too many guesses")
sys.exit(43)
`);
problem({
	id: 'seedguess000000000000000',
	slug: 'seed-guess',
	title: 'Guess the Number',
	kind: 'interactive',
	difficulty: 2,
	statement:
		'I picked a number from 1 to 1000. Print a guess on its own line and flush. I answer `higher`, `lower` or `correct`. You have 30 guesses.',
	programs: { interactor: { hash: interactor, languageId: 'python3', fileName: 'interactor.py' } },
	tests: [
		{
			name: 'sample/1',
			sample: true,
			input: '700\n',
			answer: '700\n',
			interaction:
				'>500\n<higher\n>750\n<lower\n>625\n<higher\n>687\n<higher\n>718\n<lower\n>702\n<lower\n>694\n<higher\n>698\n<higher\n>700\n<correct\n'
		},
		{ name: 'secret/1', input: '1\n', answer: '1\n' },
		{ name: 'secret/2', input: '1000\n', answer: '1000\n' }
	]
});

const hidden = blob('import sys\nfor line in sys.stdin:\n    print(line.rstrip("\\n")[::-1])\n');
problem({
	id: 'seedbox0000000000000000',
	slug: 'seed-box',
	title: 'Mystery Box',
	kind: 'testbox',
	difficulty: 3,
	statement:
		'The box reads lines of text and prints a line for each. Work out what it does, then do the same.',
	programs: { testbox: { hash: hidden, languageId: 'python3', fileName: 'box.py' } },
	tests: [
		{ name: 'sample/1', sample: true, input: 'abc\n', answer: 'cba\n' },
		{ name: 'secret/1', input: 'hello world\nracecar\n', answer: 'dlrow olleh\nracecar\n' }
	]
});

sql.push(
	`INSERT INTO contests (id, slug, name, visibility, starts_at, duration_ms, freeze_at_ms, settings, audience_token, state, created_by) VALUES (${q(CONTEST)}, 'seed-contest', 'Seed Contest', 'private', ${now - 60_000}, ${2 * 3_600_000}, ${90 * 60_000}, '{"maskNames":true,"rateLimits":{"submissions":{"count":5,"seconds":10}}}', 'seedaudiencetoken00000000000000', 'ready', ${q(ACCOUNT)});`
);
sql.push(
	`INSERT INTO divisions (id, contest_id, name, alias_prefix, audience_token) VALUES (${q(DIVS[0])}, ${q(CONTEST)}, 'High School', 'H', 'seedaudiencehigh000000000000000'), (${q(DIVS[1])}, ${q(CONTEST)}, 'College', 'C', 'seedaudiencecollege000000000000');`
);
[
	['seedsum00000000000000000', 'A', null],
	['seedguess000000000000000', 'B', null],
	['seedbox0000000000000000', 'C', [DIVS[1]]]
].forEach(([id, letter, divs]) =>
	sql.push(
		`INSERT INTO contest_problems (contest_id, problem_id, version, letter, divisions) VALUES (${q(CONTEST)}, ${q(id)}, 1, ${q(letter)}, ${divs ? q(JSON.stringify(divs)) : 'NULL'});`
	)
);
const teamTokens = [];
for (const [i, t] of TEAMS.entries()) {
	const token = `local-dev-team${i + 1}-token`;
	teamTokens.push(token);
	sql.push(
		`INSERT INTO contest_logins (id, contest_id, role, username, password_hash, created_by) VALUES (${q(t.login)}, ${q(CONTEST)}, 'team', 'team${i + 1}', 'none', ${q(ACCOUNT)});`
	);
	sql.push(
		`INSERT INTO teams (id, contest_id, division_id, contest_login_id, name) VALUES (${q(t.id)}, ${q(CONTEST)}, ${q(DIVS[t.div])}, ${q(t.login)}, ${q(t.name)});`
	);
	sql.push(
		`INSERT INTO sessions (token_hash, contest_login_id, last_seen_at, expires_at) VALUES (${q(sha(token))}, ${q(t.login)}, ${now}, ${now + 86_400_000});`
	);
}

const file = join(tmp, 'seed.sql');
writeFileSync(file, sql.join('\n') + '\n');
wrangler(['d1', 'execute', 'DB', '--local', '--file', file]);
console.log(
	`\nSeeded. Sign in by setting this cookie on http://localhost:5174 (or your dev port):`
);
console.log(`  sj_session=${TOKEN}`);
console.log(`\nSeed Contest (/c/seed-contest) teams, high school and college:`);
for (const t of teamTokens) console.log(`  sj_session=${t}`);
