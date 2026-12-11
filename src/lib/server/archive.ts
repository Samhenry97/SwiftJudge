/**
 * The practice archive (PLAN.md section 6.2): the public list of published problems, its search,
 * and each account's progress. Only problems a site admin published appear, at the version the
 * archive pins, and never while a contest using them is still going.
 */
import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import {
	contestProblems,
	contests,
	problemTags,
	problemVersions,
	problems,
	submissions,
	tags,
	type ProblemKind
} from './db/schema.ts';
import { inUnfinishedContest } from './problems.ts';

export const SORTS = ['title', 'difficulty', 'solvers', 'newest'] as const;
export type Sort = (typeof SORTS)[number];
export const STATUSES = ['solved', 'attempted', 'untried'] as const;
export type Status = (typeof STATUSES)[number];

export type ArchiveFilters = {
	q?: string;
	tag?: string;
	difficulty?: number;
	kind?: ProblemKind;
	/** Slug of an open contest that used the problem. */
	contest?: string;
	status?: Status;
	sort?: Sort;
};

export type ArchiveRow = {
	id: string;
	slug: string;
	title: string;
	kind: ProblemKind;
	difficulty: number | null;
	solvers: number;
	/** For the signed-in account. Null when signed out. */
	status: Status | null;
	tags: string[];
};

/** Text for full-text search: the statement without Markdown, math markup or image links. */
export function searchText(md: string): string {
	return md
		.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/\\[a-zA-Z]+/g, ' ')
		.replace(/[#*_`>$|{}~\\^]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 100_000);
}

/**
 * An FTS5 query from what someone typed: each word must appear, as a prefix, so "dijk path"
 * finds "Dijkstra" and "paths". Quotes keep FTS syntax out. Null when nothing is left.
 */
export function ftsQuery(q: string): string | null {
	const words = q
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean)
		.slice(0, 8);
	return words.length ? words.map((w) => `"${w}"*`).join(' ') : null;
}

/**
 * Puts a problem's archived version in the search table, or takes it out. Run it whenever a
 * problem is published, unpublished or moves to a new archive version.
 */
export async function syncSearch(db: Db, problemId: string) {
	await db.run(sql`delete from problem_search where problem_id = ${problemId}`);
	const [row] = await db
		.select({ title: problemVersions.title, statementMd: problemVersions.statementMd })
		.from(problems)
		.innerJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, problems.id),
				eq(problemVersions.version, problems.archiveVersion)
			)
		)
		.where(and(eq(problems.id, problemId), eq(problems.visibility, 'archive')));
	if (!row) return;
	await db.run(
		sql`insert into problem_search (problem_id, title, body) values (${problemId}, ${row.title}, ${searchText(row.statementMd)})`
	);
}

/** Problems the archive shows right now, with the version each one pins. */
const visible = (now: number) =>
	and(
		eq(problems.visibility, 'archive'),
		sql`${problems.archiveVersion} is not null`,
		sql`not ${inUnfinishedContest(problems.id, now)}`
	);

const solversSql = sql<number>`(select count(distinct s.account_id) from ${submissions} s
	where s.problem_id = ${problems.id} and s.contest_id is null and s.verdict = 'AC')`;

/** 2 solved, 1 tried, null not tried, for one account's practice submissions. */
const statusSql = (accountId: string) => sql<
	number | null
>`(select max(case when s.verdict = 'AC' then 2 else 1 end)
	from ${submissions} s where s.problem_id = ${problems.id} and s.contest_id is null and s.account_id = ${accountId})`;

const statusOf = (n: number | null): Status | null =>
	n === null ? null : n === 2 ? 'solved' : 'attempted';

export async function listArchive(
	db: Db,
	accountId: string | null,
	f: ArchiveFilters,
	withTags: boolean,
	now = Date.now()
): Promise<ArchiveRow[]> {
	const where: (SQL | undefined)[] = [visible(now)];
	const fts = f.q ? ftsQuery(f.q) : null;
	if (fts) {
		where.push(
			sql`${problems.id} in (select problem_id from problem_search where problem_search match ${fts})`
		);
	}
	if (f.tag && withTags) {
		where.push(sql`exists (select 1 from ${problemTags} pt join ${tags} t on t.id = pt.tag_id
			where pt.problem_id = ${problems.id} and t.slug = ${f.tag})`);
	}
	if (f.difficulty) where.push(eq(problems.difficulty, f.difficulty));
	if (f.kind) where.push(eq(problemVersions.kind, f.kind));
	if (f.contest) {
		where.push(sql`exists (select 1 from ${contestProblems} cp join ${contests} c on c.id = cp.contest_id
			where cp.problem_id = ${problems.id} and c.slug = ${f.contest} and c.visibility = 'open')`);
	}
	const status = accountId ? statusSql(accountId) : sql<null>`null`;
	if (accountId && f.status === 'solved') where.push(sql`${status} = 2`);
	if (accountId && f.status === 'attempted') where.push(sql`${status} = 1`);
	if (accountId && f.status === 'untried') where.push(sql`${status} is null`);

	const order =
		f.sort === 'difficulty'
			? [sql`${problems.difficulty} is null`, asc(problems.difficulty), asc(problemVersions.title)]
			: f.sort === 'solvers'
				? [desc(solversSql), asc(problemVersions.title)]
				: f.sort === 'newest'
					? [desc(problems.archivedAt)]
					: [asc(problemVersions.title)];

	const rows = await db
		.select({
			id: problems.id,
			slug: problems.slug,
			title: problemVersions.title,
			kind: problemVersions.kind,
			difficulty: problems.difficulty,
			solvers: solversSql,
			status
		})
		.from(problems)
		.innerJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, problems.id),
				eq(problemVersions.version, problems.archiveVersion)
			)
		)
		.where(and(...where))
		.orderBy(...order)
		.limit(500);

	const tagMap = new Map<string, string[]>();
	if (withTags && rows.length) {
		const all = await db
			.select({ problemId: problemTags.problemId, name: tags.name })
			.from(problemTags)
			.innerJoin(tags, eq(tags.id, problemTags.tagId))
			.orderBy(asc(tags.name));
		for (const t of all) tagMap.set(t.problemId, [...(tagMap.get(t.problemId) ?? []), t.name]);
	}
	return rows.map((r) => ({
		...r,
		solvers: Number(r.solvers),
		status: statusOf(r.status === null ? null : Number(r.status)),
		tags: tagMap.get(r.id) ?? []
	}));
}

/** Open contests that used an archived problem, for the source filter. Private ones never show. */
export async function archiveContests(db: Db, now = Date.now()) {
	return db
		.selectDistinct({ slug: contests.slug, name: contests.name })
		.from(contests)
		.innerJoin(contestProblems, eq(contestProblems.contestId, contests.id))
		.innerJoin(problems, eq(problems.id, contestProblems.problemId))
		.where(and(eq(contests.visibility, 'open'), visible(now)))
		.orderBy(asc(contests.name));
}

/** One archived problem by slug, with its pinned version. Null if the archive doesn't show it. */
export async function archivedProblem(db: Db, slug: string, now = Date.now()) {
	const [row] = await db
		.select({ problem: problems, version: problemVersions })
		.from(problems)
		.innerJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, problems.id),
				eq(problemVersions.version, problems.archiveVersion)
			)
		)
		.where(and(eq(problems.slug, slug), visible(now)))
		.limit(1);
	return row ?? null;
}

/** How many accounts solved a problem in practice. */
export async function solverCount(db: Db, problemId: string): Promise<number> {
	const [r] = await db
		.select({ n: sql<number>`count(distinct ${submissions.accountId})` })
		.from(submissions)
		.where(
			and(
				eq(submissions.problemId, problemId),
				sql`${submissions.contestId} is null`,
				eq(submissions.verdict, 'AC')
			)
		);
	return Number(r?.n ?? 0);
}
