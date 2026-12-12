import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/d1';
import { describe, expect, it } from 'vitest';
import * as schema from '../db/schema.ts';
import type { Db } from '../db/index.ts';
import type { RunResult } from './protocol.ts';
import { clip, KEPT, logQuery, PREVIEW_BYTES, queryCount, recentQueries } from './testbox.ts';

/** Just enough of D1 for drizzle, on Node's SQLite, with every migration applied. */
function fakeD1() {
	const sqlite = new DatabaseSync(':memory:');
	sqlite.exec('PRAGMA foreign_keys = OFF');
	for (const f of readdirSync('migrations')
		.filter((n) => n.endsWith('.sql'))
		.sort()) {
		for (const part of readFileSync(`migrations/${f}`, 'utf8').split('--> statement-breakpoint')) {
			if (part.trim()) sqlite.exec(part);
		}
	}
	const statement = (query: string, args: SQLInputValue[] = []) => ({
		bind: (...a: SQLInputValue[]) => statement(query, a),
		all: async () => ({ results: sqlite.prepare(query).all(...args), success: true, meta: {} }),
		raw: async () => {
			const s = sqlite.prepare(query);
			s.setReturnArrays(true);
			return s.all(...args);
		},
		first: async () => sqlite.prepare(query).get(...args) ?? null,
		run: async () => ({ ...sqlite.prepare(query).run(...args), success: true, meta: {} })
	});
	type Stmt = ReturnType<typeof statement>;
	const d1 = {
		prepare: (q: string) => statement(q),
		batch: async (stmts: Stmt[]) => {
			sqlite.exec('BEGIN');
			try {
				const out = [];
				for (const s of stmts) out.push(await s.all());
				sqlite.exec('COMMIT');
				return out;
			} catch (e) {
				sqlite.exec('ROLLBACK');
				throw e;
			}
		}
	};
	return {
		db: drizzle(d1 as unknown as D1Database, { schema, casing: 'snake_case' }) as unknown as Db,
		sqlite
	};
}

const result = (stdout: string): RunResult =>
	({
		stdout,
		stdoutBytes: new TextEncoder().encode(stdout).byteLength,
		verdict: '',
		timeMs: 5
	}) as RunResult;

async function send(db: Db, who: Parameters<typeof logQuery>[1]['who'], n: number) {
	for (let i = 0; i < n; i++) {
		await logQuery(db, {
			who,
			problemId: 'p1',
			version: 1,
			input: `in ${i}`,
			result: result(`out ${i}`)
		});
		// ULIDs sort by millisecond, so keep each query in its own one.
		await new Promise((r) => setTimeout(r, 2));
	}
}

describe('clip', () => {
	it('keeps short text whole and cuts long text between characters', () => {
		expect(clip('hello')).toBe('hello');
		const long = 'é'.repeat(PREVIEW_BYTES);
		const cut = clip(long);
		expect(new TextEncoder().encode(cut).byteLength).toBeLessThanOrEqual(PREVIEW_BYTES);
		expect(cut).toBe('é'.repeat(PREVIEW_BYTES / 2));
		expect(clip('a' + 'é'.repeat(PREVIEW_BYTES))).not.toContain('�');
	});
});

describe('logQuery', () => {
	it('deletes practice queries past the newest ones and keeps counting', async () => {
		const { db, sqlite } = fakeD1();
		const who = { accountId: 'acc1' };
		await send(db, who, KEPT + 3);
		const rows = sqlite.prepare('SELECT count(*) n FROM testbox_queries').get() as { n: number };
		expect(rows.n).toBe(KEPT);
		expect(await queryCount(db, who, 'p1')).toBe(KEPT + 3);
		const recent = await recentQueries(db, { who, problemId: 'p1' });
		expect(recent[0].input).toBe(`in ${KEPT + 2}`);
		expect(recent.at(-1)!.output).toBe('out 3');
	});

	it('keeps every contest query row for penalties but drops old contents', async () => {
		const { db, sqlite } = fakeD1();
		const who = { contestId: 'c1', teamId: 't1' };
		await send(db, who, KEPT + 2);
		const n = (q: string) => (sqlite.prepare(q).get() as { n: number }).n;
		expect(n('SELECT count(*) n FROM testbox_queries')).toBe(KEPT + 2);
		expect(n('SELECT count(*) n FROM testbox_queries WHERE input IS NOT NULL')).toBe(KEPT);
		expect(await queryCount(db, who, 'p1')).toBe(KEPT + 2);
		const all = await recentQueries(db, { contestId: 'c1' }, 50);
		expect(all.at(-1)!.input).toBeNull();
		expect(all[0].input).toBe(`in ${KEPT + 1}`);
	});

	it('counts each asker on its own', async () => {
		const { db } = fakeD1();
		await send(db, { accountId: 'a' }, 2);
		await send(db, { contestId: 'c1', teamId: 'a' }, 1);
		expect(await queryCount(db, { accountId: 'a' }, 'p1')).toBe(2);
		expect(await queryCount(db, { contestId: 'c1', teamId: 'a' }, 'p1')).toBe(1);
		expect(await queryCount(db, { accountId: 'b' }, 'p1')).toBe(0);
	});
});
