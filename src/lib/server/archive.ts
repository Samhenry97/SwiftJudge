/**
 * The practice archive (PLAN.md section 6.2): the public list of published problems, its search,
 * and each account's progress. Only problems a site admin published appear, at the version the
 * archive pins, and never while a contest using them is still going.
 */
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import {
	problemTags,
	problemVersions,
	problems,
	submissions,
	tags,
	type ProblemKind
} from './db/schema.ts';
import { inUnfinishedContest } from './problems.ts';
import { isVerdict, type Verdict } from '../verdicts.ts';
import { offsetOf, type Paged, type Paging } from './paging.ts';

/** Columns the list sorts by. Each has its own natural direction, and `desc` flips it. */
export const SORTS = ['title', 'difficulty', 'solvers', 'rate'] as const;
export type Sort = (typeof SORTS)[number];

export type ArchiveFilters = {
	q?: string;
	tag?: string;
	difficulty?: number;
	kind?: ProblemKind;
	/** Leave out problems the signed-in account has solved. */
	hideSolved?: boolean;
	sort?: Sort;
	/** Reverse the column's natural order. */
	flip?: boolean;
};

export type ArchiveRow = {
	id: string;
	slug: string;
	title: string;
	kind: ProblemKind;
	difficulty: number | null;
	solvers: number;
	/** Accounts with at least one judged practice submission. */
	tried: number;
	/**
	 * The signed-in account's standing: AC once solved, otherwise the verdict of their latest
	 * judged submission. Null when signed out or not yet judged.
	 */
	status: Verdict | null;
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

const triedSql = sql<number>`(select count(distinct s.account_id) from ${submissions} s
	where s.problem_id = ${problems.id} and s.contest_id is null and s.verdict is not null)`;

/** Share of people who tried and solved it. Null when nobody has tried. */
const rateSql = sql`(${solversSql} * 1.0 / nullif(${triedSql}, 0))`;

/** AC if the account ever solved it, otherwise its latest judged practice verdict. */
const statusSql = (accountId: string) => sql<string | null>`(select s.verdict from ${submissions} s
	where s.problem_id = ${problems.id} and s.contest_id is null and s.account_id = ${accountId}
		and s.verdict is not null and s.published = 1
	order by s.verdict = 'AC' desc, s.created_at desc, s.id desc limit 1)`;

export async function listArchive(
	db: Db,
	accountId: string | null,
	f: ArchiveFilters,
	withTags: boolean,
	paging: Paging,
	now = Date.now()
): Promise<Paged<ArchiveRow>> {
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
	const status = accountId ? statusSql(accountId) : sql<null>`null`;
	if (accountId && f.hideSolved) where.push(sql`${status} is not 'AC'`);

	// Easiest, most solved and highest rate come first, and blanks always sort last.
	const dir = (up: boolean) => (up !== !!f.flip ? asc : desc);
	const title = asc(problemVersions.title);
	const order =
		f.sort === 'difficulty'
			? [sql`${problems.difficulty} is null`, dir(true)(problems.difficulty), title]
			: f.sort === 'solvers'
				? [dir(false)(solversSql), title]
				: f.sort === 'rate'
					? [sql`${rateSql} is null`, dir(false)(rateSql), desc(triedSql), title]
					: [dir(true)(problemVersions.title)];

	const pinned = and(
		eq(problemVersions.problemId, problems.id),
		eq(problemVersions.version, problems.archiveVersion)
	);
	const [rows, [count]] = await Promise.all([
		db
			.select({
				id: problems.id,
				slug: problems.slug,
				title: problemVersions.title,
				kind: problemVersions.kind,
				difficulty: problems.difficulty,
				solvers: solversSql,
				tried: triedSql,
				status
			})
			.from(problems)
			.innerJoin(problemVersions, pinned)
			.where(and(...where))
			.orderBy(...order, asc(problems.id))
			.limit(paging.perPage)
			.offset(offsetOf(paging)),
		db
			.select({ n: sql<number>`count(*)` })
			.from(problems)
			.innerJoin(problemVersions, pinned)
			.where(and(...where))
	]);

	const tagMap = new Map<string, string[]>();
	if (withTags && rows.length) {
		const all = await db
			.select({ problemId: problemTags.problemId, name: tags.name })
			.from(problemTags)
			.innerJoin(tags, eq(tags.id, problemTags.tagId))
			.where(
				inArray(
					problemTags.problemId,
					rows.map((r) => r.id)
				)
			)
			.orderBy(asc(tags.name));
		for (const t of all) tagMap.set(t.problemId, [...(tagMap.get(t.problemId) ?? []), t.name]);
	}
	return {
		rows: rows.map((r) => ({
			...r,
			solvers: Number(r.solvers),
			tried: Number(r.tried),
			status: isVerdict(r.status) ? r.status : null,
			tags: tagMap.get(r.id) ?? []
		})),
		total: Number(count?.n ?? 0)
	};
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

/**
 * An account's practice at a glance, for the home page: how many problems it solved and tried,
 * its latest submissions, problems it tried and hasn't solved, and a few popular ones to try next.
 */
export async function practiceSummary(db: Db, accountId: string, now = Date.now()) {
	const pinned = and(
		eq(problemVersions.problemId, problems.id),
		eq(problemVersions.version, problems.archiveVersion)
	);
	const mine = and(
		eq(submissions.accountId, accountId),
		sql`${submissions.contestId} is null`,
		eq(submissions.published, true),
		sql`${submissions.verdict} is not null`
	);
	const [[counts], total, recent, open, popular] = await Promise.all([
		// Solved and tried count only problems the archive shows now, so "solved" never runs past
		// the total. Submissions count everything.
		db
			.select({
				solved: sql<number>`count(distinct case when ${submissions.verdict} = 'AC' and ${visible(now)} then ${submissions.problemId} end)`,
				tried: sql<number>`count(distinct case when ${visible(now)} then ${submissions.problemId} end)`,
				sent: sql<number>`count(*)`
			})
			.from(submissions)
			.innerJoin(problems, eq(problems.id, submissions.problemId))
			.where(mine),
		archiveCount(db, now),
		db
			.select({
				id: submissions.id,
				createdAt: submissions.createdAt,
				state: submissions.state,
				verdict: submissions.verdict,
				published: submissions.published,
				slug: problems.slug,
				title: problemVersions.title
			})
			.from(submissions)
			.innerJoin(problems, eq(problems.id, submissions.problemId))
			.innerJoin(
				problemVersions,
				and(
					eq(problemVersions.problemId, submissions.problemId),
					eq(problemVersions.version, submissions.version)
				)
			)
			.where(and(eq(submissions.accountId, accountId), sql`${submissions.contestId} is null`))
			.orderBy(desc(submissions.id))
			.limit(5),
		// Tried and not solved, most recently tried first.
		db
			.select({
				slug: problems.slug,
				title: problemVersions.title,
				difficulty: problems.difficulty,
				status: statusSql(accountId)
			})
			.from(problems)
			.innerJoin(problemVersions, pinned)
			.where(
				and(
					visible(now),
					sql`exists (select 1 from ${submissions} s where s.problem_id = ${problems.id}
						and s.account_id = ${accountId} and s.contest_id is null)`,
					sql`${statusSql(accountId)} is not 'AC'`
				)
			)
			.orderBy(
				sql`(select max(s.created_at) from ${submissions} s where s.problem_id = ${problems.id}
					and s.account_id = ${accountId} and s.contest_id is null) desc`
			)
			.limit(4),
		listArchive(db, accountId, { hideSolved: true, sort: 'solvers' }, false, {
			page: 1,
			perPage: 12
		})
	]);
	return {
		solved: Number(counts?.solved ?? 0),
		tried: Number(counts?.tried ?? 0),
		sent: Number(counts?.sent ?? 0),
		total,
		recent,
		unsolved: open.map((r) => ({ ...r, status: isVerdict(r.status) ? r.status : null })),
		next: popular.rows
			.filter((r) => !r.status)
			.slice(0, 3)
			.map(({ slug, title, difficulty, solvers }) => ({ slug, title, difficulty, solvers }))
	};
}

export type PracticeSummary = Awaited<ReturnType<typeof practiceSummary>>;

/** How many problems the archive shows now. */
export async function archiveCount(db: Db, now = Date.now()) {
	const [r] = await db
		.select({ n: sql<number>`count(*)` })
		.from(problems)
		.innerJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, problems.id),
				eq(problemVersions.version, problems.archiveVersion)
			)
		)
		.where(visible(now));
	return Number(r?.n ?? 0);
}
