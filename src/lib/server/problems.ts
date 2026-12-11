/**
 * Problems (PLAN.md section 6): who can see and edit them, versions, tests, files and contest
 * problem sets.
 *
 * Versions: the editor always works on `problems.current_version`. That version is edited in place
 * until something depends on it: a judged submission or published archive copy freezes it, and so
 * does a contest using it that has started, or a second contest using it. Then the next edit copies
 * it to a new version first (`writableVersion`), and contests keep the version they pinned until
 * an admin moves them.
 */
import { error } from '@sveltejs/kit';
import {
	and,
	asc,
	desc,
	eq,
	getTableColumns,
	inArray,
	notInArray,
	or,
	sql,
	type SQLWrapper,
	type Table
} from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from './db/index.ts';
import { offsetOf, type Paged, type Paging } from './paging.ts';
import {
	contestProblems,
	contestStaff,
	contests,
	problemFiles,
	problemTags,
	problemTests,
	problemVersions,
	problems,
	tags,
	teams,
	type ContestRole,
	type ProblemKind,
	type ProblemPrograms,
	type ProblemVisibility
} from './db/schema.ts';
import { ulid } from './ids.ts';
import { contestAccess } from './auth.ts';
import { loadPauses } from './clock.ts';
import { problemsOpen } from '../clock.ts';
import type { Viewer } from './session.ts';

export type Problem = typeof problems.$inferSelect;
export type ProblemVersion = typeof problemVersions.$inferSelect;
export type ProblemTest = typeof problemTests.$inferSelect;

/**
 * D1 allows 100 bound parameters per statement, so multi-row inserts go in chunks. Drizzle binds
 * a value for every column of the table, so the chunk size comes from the table itself.
 */
export function chunks<T>(table: Table, rows: T[]): T[][] {
	const size = Math.max(1, Math.floor(100 / Object.keys(getTableColumns(table)).length));
	const out: T[][] = [];
	for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
	return out;
}

/** Runs statements in one D1 batch, which is a transaction. */
export const runBatch = (db: Db, items: BatchItem<'sqlite'>[]) =>
	items.length
		? db.batch(items as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]])
		: Promise.resolve([]);

// ---------------------------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------------------------

const EDITOR_ROLES: ContestRole[] = ['contest_admin', 'judge'];

/** Contests where the viewer is a contest admin or judge, with the role. */
export async function editorContests(
	db: Db,
	viewer: Viewer | null
): Promise<Map<string, ContestRole>> {
	const out = new Map<string, ContestRole>();
	if (viewer?.kind === 'login') {
		if (EDITOR_ROLES.includes(viewer.login.role))
			out.set(viewer.login.contestId, viewer.login.role);
	} else if (viewer?.kind === 'account') {
		const rows = await db
			.select({ contestId: contestStaff.contestId, role: contestStaff.role })
			.from(contestStaff)
			.where(
				and(
					eq(contestStaff.accountId, viewer.account.id),
					inArray(contestStaff.role, ['contest_admin', 'judge'])
				)
			);
		for (const r of rows) out.set(r.contestId, r.role);
	}
	return out;
}

export const isSiteAdmin = (viewer: Viewer | null) =>
	viewer?.kind === 'account' && viewer.account.isAdmin;

export type ProblemAccess = {
	siteAdmin: boolean;
	/** Site admins, plus contest admins and judges of a contest that uses the problem. */
	canEdit: boolean;
	/** Can move it from contest only to shared: site admins and admins of a contest using it. */
	canShare: boolean;
	/** Can publish to the archive or move it back down: site admins only. */
	canPublish: boolean;
	/** Can find it in the library and open it. */
	canSee: boolean;
	/**
	 * Can add it to a contest they manage. A contest-only problem needs an admin of a contest it's
	 * already in, the same people who could share it, so a judge can't carry it elsewhere.
	 */
	canAdd: boolean;
};

export async function problemAccess(
	db: Db,
	viewer: Viewer | null,
	problem: Pick<Problem, 'id' | 'visibility'>
): Promise<ProblemAccess> {
	const siteAdmin = isSiteAdmin(viewer);
	const [roles, usedIn] = await Promise.all([
		editorContests(db, viewer),
		db
			.select({ contestId: contestProblems.contestId })
			.from(contestProblems)
			.where(eq(contestProblems.problemId, problem.id))
	]);
	const myRoles = usedIn.map((u) => roles.get(u.contestId)).filter((r) => r !== undefined);
	const canEdit = siteAdmin || myRoles.length > 0;
	const adminSomewhere = [...roles.values()].includes('contest_admin');
	return {
		siteAdmin,
		canEdit,
		canShare: siteAdmin || myRoles.includes('contest_admin'),
		canPublish: siteAdmin,
		canSee: canEdit || (problem.visibility !== 'contest' && adminSomewhere),
		canAdd:
			siteAdmin ||
			myRoles.includes('contest_admin') ||
			(problem.visibility !== 'contest' && adminSomewhere)
	};
}

/** A problem by slug, or a 404 if the viewer can't see it. */
export async function loadProblem(
	db: Db,
	viewer: Viewer | null,
	slug: string,
	need: 'see' | 'edit' = 'edit'
) {
	const [problem] = await db.select().from(problems).where(eq(problems.slug, slug)).limit(1);
	if (!problem) error(404, 'No problem here.');
	const access = await problemAccess(db, viewer, problem);
	if (!(need === 'see' ? access.canSee : access.canEdit)) error(404, 'No problem here.');
	return { problem, access };
}

// ---------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------

export async function getVersion(db: Db, problemId: string, version: number) {
	const [row] = await db
		.select()
		.from(problemVersions)
		.where(and(eq(problemVersions.problemId, problemId), eq(problemVersions.version, version)))
		.limit(1);
	return row ?? null;
}

export const getTests = (db: Db, problemId: string, version: number) =>
	db
		.select()
		.from(problemTests)
		.where(and(eq(problemTests.problemId, problemId), eq(problemTests.version, version)))
		.orderBy(asc(problemTests.ord));

export const getFiles = (db: Db, problemId: string, version: number) =>
	db
		.select()
		.from(problemFiles)
		.where(and(eq(problemFiles.problemId, problemId), eq(problemFiles.version, version)))
		.orderBy(asc(problemFiles.name));

export async function getProblemTags(db: Db, problemId: string) {
	return db
		.select({ id: tags.id, slug: tags.slug, name: tags.name })
		.from(problemTags)
		.innerJoin(tags, eq(tags.id, problemTags.tagId))
		.where(eq(problemTags.problemId, problemId))
		.orderBy(asc(tags.name));
}

/** Contests using the problem, with the version each one pins. */
export async function problemPins(db: Db, problemId: string) {
	return db
		.select({
			contestId: contests.id,
			slug: contests.slug,
			name: contests.name,
			startsAt: contests.startsAt,
			durationMs: contests.durationMs,
			freezeAtMs: contests.freezeAtMs,
			visibility: contests.visibility,
			state: contests.state,
			version: contestProblems.version,
			letter: contestProblems.letter,
			divisions: contestProblems.divisions
		})
		.from(contestProblems)
		.innerJoin(contests, eq(contests.id, contestProblems.contestId))
		.where(eq(contestProblems.problemId, problemId))
		.orderBy(desc(contests.createdAt));
}

const hasStarted = (c: { startsAt: number | null; state: string }, now: number) =>
	c.startsAt !== null ? c.startsAt <= now : c.state !== 'setup';

/** Why a version can't be edited in place, or null if it can. */
export async function lockReason(
	db: Db,
	problem: Pick<Problem, 'id' | 'archiveVersion'>,
	version: Pick<ProblemVersion, 'version' | 'frozenAt'>
): Promise<string | null> {
	if (version.frozenAt) return 'Submissions have been judged against it.';
	if (problem.archiveVersion === version.version) return 'The practice archive shows it.';
	const pins = (await problemPins(db, problem.id)).filter((p) => p.version === version.version);
	if (pins.length > 1) return 'More than one contest uses it.';
	const now = Date.now();
	if (pins.some((p) => hasStarted(p, now))) return 'A contest using it has started.';
	return null;
}

export type LibraryRow = {
	id: string;
	slug: string;
	title: string;
	visibility: ProblemVisibility;
	kind: ProblemKind;
	difficulty: number | null;
	currentVersion: number;
};

/**
 * Problems the viewer can find: shared and archived ones for contest admins, plus problems from
 * contests they edit. Site admins see everything. One page at a time, by title.
 */
export async function listLibrary(
	db: Db,
	viewer: Viewer | null,
	opts: {
		q?: string;
		paging: Paging;
		/** Only problems the viewer may add to this contest (see `canAdd`), minus its own. */
		addingTo?: string;
	}
): Promise<Paged<LibraryRow>> {
	const forAdding = !!opts.addingTo;
	const siteAdmin = isSiteAdmin(viewer);
	const roles = await editorContests(db, viewer);
	const contestIds = [...roles]
		.filter(([, role]) => !forAdding || role === 'contest_admin')
		.map(([id]) => id);
	const adminSomewhere = [...roles.values()].includes('contest_admin');
	if (!siteAdmin && !contestIds.length) return { rows: [], total: 0 };

	const mine = contestIds.length
		? db
				.select({ id: contestProblems.problemId })
				.from(contestProblems)
				.where(inArray(contestProblems.contestId, contestIds))
		: null;
	const visible = siteAdmin
		? undefined
		: or(
				adminSomewhere ? inArray(problems.visibility, ['shared', 'archive']) : undefined,
				mine ? inArray(problems.id, mine) : undefined
			);
	const term = (opts.q ?? '').trim().toLowerCase();
	const where = and(
		visible,
		term
			? or(
					sql`lower(${problemVersions.title}) like ${'%' + term + '%'}`,
					sql`${problems.slug} like ${'%' + term + '%'}`
				)
			: undefined,
		opts.addingTo
			? notInArray(
					problems.id,
					db
						.select({ id: contestProblems.problemId })
						.from(contestProblems)
						.where(eq(contestProblems.contestId, opts.addingTo))
				)
			: undefined
	);
	const current = and(
		eq(problemVersions.problemId, problems.id),
		eq(problemVersions.version, problems.currentVersion)
	);
	const [rows, [count]] = await Promise.all([
		db
			.select({
				id: problems.id,
				slug: problems.slug,
				title: problemVersions.title,
				visibility: problems.visibility,
				kind: problemVersions.kind,
				difficulty: problems.difficulty,
				currentVersion: problems.currentVersion
			})
			.from(problems)
			.innerJoin(problemVersions, current)
			.where(where)
			.orderBy(asc(problemVersions.title), asc(problems.id))
			.limit(opts.paging.perPage)
			.offset(offsetOf(opts.paging)),
		db
			.select({ n: sql<number>`count(*)` })
			.from(problems)
			.innerJoin(problemVersions, current)
			.where(where)
	]);
	return { rows, total: Number(count?.n ?? 0) };
}

// ---------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------

export function slugError(slug: string): string | null {
	if (slug.length < 2 || slug.length > 48) return 'Use 2 to 48 characters for the address.';
	if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(slug)) {
		return 'Use lowercase letters, numbers and dashes in the address.';
	}
	return null;
}

export const actorId = (viewer: Viewer) =>
	viewer.kind === 'account' ? viewer.account.id : viewer.login.id;

/** A free problem slug based on `base`, adding -2, -3 and so on if it's taken. */
export async function freeProblemSlug(db: Db, base: string): Promise<string> {
	const root = base.slice(0, 44).replace(/-+$/, '') || 'problem';
	const taken = new Set(
		(
			await db
				.select({ slug: problems.slug })
				.from(problems)
				.where(or(eq(problems.slug, root), sql`${problems.slug} like ${root + '-%'}`))
		).map((r) => r.slug)
	);
	if (!taken.has(root)) return root;
	for (let i = 2; ; i++) if (!taken.has(`${root}-${i}`)) return `${root}-${i}`;
}

export type NewTest = {
	name: string;
	isSample: boolean;
	inputHash: string;
	answerHash: string;
	inputSize: number;
	answerSize: number;
	interactionHash?: string | null;
};
export type NewFile = {
	name: string;
	kind: 'image' | 'attachment';
	hash: string;
	size: number;
	contentType: string;
};

/** Statements for a new problem: version 1 with its tests and files. */
export function insertProblem(
	db: Db,
	p: {
		id: string;
		slug: string;
		createdBy: string;
		title: string;
		statementMd?: string;
		kind?: ProblemKind;
		settings?: object;
		programs?: ProblemPrograms;
		tests?: NewTest[];
		files?: NewFile[];
	}
) {
	return [
		db.insert(problems).values({ id: p.id, slug: p.slug, createdBy: p.createdBy }),
		db.insert(problemVersions).values({
			problemId: p.id,
			version: 1,
			title: p.title,
			statementMd: p.statementMd ?? '',
			kind: p.kind ?? 'standard',
			settings: p.settings ?? {},
			programs: p.programs ?? {},
			createdBy: p.createdBy
		}),
		...testInserts(db, p.id, 1, p.tests ?? []),
		...fileInserts(db, p.id, 1, p.files ?? [])
	];
}

function testInserts(db: Db, problemId: string, version: number, tests: NewTest[]) {
	const rows = tests.map((t, i) => ({ ...t, problemId, version, ord: i + 1 }));
	return chunks(problemTests, rows).map((c) => db.insert(problemTests).values(c));
}

function fileInserts(db: Db, problemId: string, version: number, files: NewFile[]) {
	const rows = files.map((f) => ({ ...f, problemId, version }));
	return chunks(problemFiles, rows).map((c) => db.insert(problemFiles).values(c));
}

/**
 * The version to apply an edit to. Returns the current version if it can be edited in place,
 * otherwise copies it (row, tests and files) to a new version and makes that current.
 */
export async function writableVersion(
	db: Db,
	viewer: Viewer,
	problem: Problem
): Promise<{ version: number; created: boolean }> {
	const v = problem.currentVersion;
	const row = await getVersion(db, problem.id, v);
	if (!row) error(500, 'This problem has lost its current version.');
	if (!(await lockReason(db, problem, row))) return { version: v, created: false };

	const next = v + 1;
	const [tests, files] = await Promise.all([
		getTests(db, problem.id, v),
		getFiles(db, problem.id, v)
	]);
	try {
		await runBatch(db, [
			db.insert(problemVersions).values({
				...row,
				version: next,
				createdBy: actorId(viewer),
				createdAt: Date.now(),
				updatedAt: null,
				frozenAt: null
			}),
			...testInserts(db, problem.id, next, tests),
			...fileInserts(db, problem.id, next, files),
			db
				.update(problems)
				.set({ currentVersion: next })
				.where(and(eq(problems.id, problem.id), eq(problems.currentVersion, v)))
		]);
	} catch {
		error(409, 'Someone else changed this problem just now. Reload and try again.');
	}
	problem.currentVersion = next;
	return { version: next, created: true };
}

export const touchVersion = (db: Db, problemId: string, version: number) =>
	db
		.update(problemVersions)
		.set({ updatedAt: Date.now() })
		.where(and(eq(problemVersions.problemId, problemId), eq(problemVersions.version, version)));

/** Replaces a version's whole test list, renumbering from 1. */
export function replaceTests(db: Db, problemId: string, version: number, tests: NewTest[]) {
	return [
		db
			.delete(problemTests)
			.where(and(eq(problemTests.problemId, problemId), eq(problemTests.version, version))),
		...testInserts(db, problemId, version, tests),
		touchVersion(db, problemId, version)
	];
}

export const testToNew = (t: ProblemTest): NewTest => ({
	name: t.name,
	isSample: t.isSample,
	inputHash: t.inputHash,
	answerHash: t.answerHash,
	inputSize: t.inputSize,
	answerSize: t.answerSize,
	interactionHash: t.interactionHash
});

/** Samples first, keeping order otherwise, as the judge and the problem page expect. */
export const samplesFirst = <T extends { isSample: boolean }>(tests: T[]) => [
	...tests.filter((t) => t.isSample),
	...tests.filter((t) => !t.isSample)
];

// ---------------------------------------------------------------------------------------------
// Contest problem sets
// ---------------------------------------------------------------------------------------------

/** Balloon colours offered by default, in order. */
export const BALLOON_COLORS = [
	'#e53935',
	'#1e88e5',
	'#43a047',
	'#fdd835',
	'#8e24aa',
	'#fb8c00',
	'#ec407a',
	'#00acc1',
	'#6d4c41',
	'#ffffff',
	'#212121',
	'#c0ca33'
];

export const isLetter = (s: string) => /^[A-Z][A-Z0-9]{0,2}$/.test(s);
export const isColor = (s: string) => /^#[0-9a-f]{6}$/.test(s);

export async function contestProblemList(db: Db, contestId: string) {
	return db
		.select({
			problemId: problems.id,
			slug: problems.slug,
			visibility: problems.visibility,
			currentVersion: problems.currentVersion,
			version: contestProblems.version,
			letter: contestProblems.letter,
			color: contestProblems.color,
			divisions: contestProblems.divisions,
			title: problemVersions.title,
			kind: problemVersions.kind,
			settings: problemVersions.settings
		})
		.from(contestProblems)
		.innerJoin(problems, eq(problems.id, contestProblems.problemId))
		.innerJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, contestProblems.problemId),
				eq(problemVersions.version, contestProblems.version)
			)
		)
		.where(eq(contestProblems.contestId, contestId))
		.orderBy(sql`length(${contestProblems.letter})`, asc(contestProblems.letter));
}

/** The next letter and colour not used in a contest. */
export function nextSlot(used: { letter: string; color: string | null }[]) {
	const letters = new Set(used.map((u) => u.letter));
	let letter = '';
	for (let i = 0; !letter; i++) {
		const l =
			i < 26
				? String.fromCharCode(65 + i)
				: String.fromCharCode(65 + Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26));
		if (!letters.has(l)) letter = l;
	}
	const colors = new Set(used.map((u) => u.color));
	const color = BALLOON_COLORS.find((c) => !colors.has(c)) ?? BALLOON_COLORS[used.length % 12];
	return { letter, color };
}

export function addToContestRow(
	db: Db,
	contestId: string,
	problemId: string,
	version: number,
	slot: { letter: string; color: string }
) {
	return db.insert(contestProblems).values({
		contestId,
		problemId,
		version,
		letter: slot.letter,
		color: slot.color,
		divisions: null
	});
}

export const newProblemId = () => ulid();

/**
 * Whether the viewer may read a version's statement and its files: editors, anyone for the
 * archived version, judges and admins of a contest that uses this version, and its teams and
 * runners once the problems open. A team also needs a division that gets the problem.
 */
export async function canReadVersion(
	db: Db,
	viewer: Viewer | null,
	problem: Problem,
	version: number
): Promise<boolean> {
	if (problem.visibility === 'archive' && problem.archiveVersion === version) {
		if (!(await hiddenByContest(db, problem.id))) return true;
	}
	if (!viewer) return false;
	if ((await problemAccess(db, viewer, problem)).canEdit) return true;
	const pins = (await problemPins(db, problem.id)).filter((p) => p.version === version);
	const now = Date.now();
	for (const p of pins) {
		const access = await contestAccess(db, viewer, p.contestId);
		if (access.siteAdmin || access.canManage || access.role === 'judge') return true;
		if (access.role !== 'team' && access.role !== 'runner') continue;
		if (p.state === 'closed') continue;
		const clock = { ...p, pauses: await loadPauses(db, p.contestId) };
		if (!problemsOpen(p, clock, now)) continue;
		if (access.role === 'runner' || !p.divisions) return true;
		const [team] = await db
			.select({ divisionId: teams.divisionId })
			.from(teams)
			.where(
				and(
					eq(teams.contestId, p.contestId),
					viewer.kind === 'login'
						? eq(teams.contestLoginId, viewer.login.id)
						: eq(teams.accountId, viewer.account.id)
				)
			)
			.limit(1);
		if (team?.divisionId && p.divisions.includes(team.divisionId)) return true;
	}
	return false;
}

/**
 * SQL that's true while a problem is in a contest that isn't over, which keeps it out of the
 * practice archive (PLAN.md section 6.2): a contest that hasn't ended, or a private contest with
 * no start time. Closed contests are over. `problemId` is a column or a value.
 */
export const inUnfinishedContest = (
	problemId: SQLWrapper | string,
	now = Date.now()
) => sql`exists (
	select 1 from ${contestProblems} cp join ${contests} c on c.id = cp.contest_id
	where cp.problem_id = ${problemId} and c.state != 'closed' and (
		(c.starts_at is not null and (c.duration_ms is null or c.starts_at + c.duration_ms > ${now}))
		or (c.starts_at is null and c.visibility = 'private')
	)
)`;

/** Whether an archived problem is hidden for now because a contest using it isn't over. */
export async function hiddenByContest(db: Db, problemId: string): Promise<boolean> {
	const [r] = await db
		.select({ hidden: inUnfinishedContest(problemId) })
		.from(problems)
		.limit(1);
	return !!r && Number(r.hidden) === 1;
}
