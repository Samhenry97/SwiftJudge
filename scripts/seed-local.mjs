#!/usr/bin/env node
// Seeds the LOCAL database and bucket for `LOCAL=1 pnpm dev`. It never touches the live site:
// every wrangler call passes --local.
//
//   wrangler d1 migrations apply DB --local
//   node scripts/seed-local.mjs
//
// Makes a site admin with a ready session (the cookie is printed at the end) and three archived
// practice problems: a standard one, an interactive one and a test box. Run it again to reset
// them.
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

function problem({ id, slug, title, kind, statement, tests, programs = {}, difficulty }) {
	for (const t of ['problem_search', 'problem_tests', 'problem_versions', 'problem_tags']) {
		sql.push(`DELETE FROM ${t} WHERE problem_id = ${q(id)};`);
	}
	sql.push(
		`DELETE FROM test_results WHERE submission_id IN (SELECT id FROM submissions WHERE problem_id = ${q(id)});`
	);
	sql.push(`DELETE FROM submissions WHERE problem_id = ${q(id)};`);
	sql.push(`DELETE FROM testbox_queries WHERE problem_id = ${q(id)};`);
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

const file = join(tmp, 'seed.sql');
writeFileSync(file, sql.join('\n') + '\n');
wrangler(['d1', 'execute', 'DB', '--local', '--file', file]);
console.log(
	`\nSeeded. Sign in by setting this cookie on http://localhost:5174 (or your dev port):`
);
console.log(`  sj_session=${TOKEN}`);
