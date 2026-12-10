/** Contest lists and creation. */
import { desc, eq, inArray } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { contestStaff, contests, teams } from './db/schema.ts';
import { activityRow } from './activity.ts';
import { randomToken, ulid } from './ids.ts';
import type { AccountViewer } from './session.ts';
import { slugify } from '../usernames.ts';

export const contestSummary = {
	id: contests.id,
	slug: contests.slug,
	name: contests.name,
	visibility: contests.visibility,
	state: contests.state,
	startsAt: contests.startsAt,
	durationMs: contests.durationMs
};

export const openContests = (db: Db) =>
	db
		.select(contestSummary)
		.from(contests)
		.where(eq(contests.visibility, 'open'))
		.orderBy(desc(contests.createdAt))
		.limit(100);

/** Contests where this account has a role, with the role. */
export async function myContests(db: Db, accountId: string) {
	const [staff, joined] = await Promise.all([
		db
			.select({ contestId: contestStaff.contestId, role: contestStaff.role })
			.from(contestStaff)
			.where(eq(contestStaff.accountId, accountId)),
		db.select({ contestId: teams.contestId }).from(teams).where(eq(teams.accountId, accountId))
	]);
	const roles = new Map<string, string>(joined.map((j) => [j.contestId, 'team']));
	for (const s of staff) roles.set(s.contestId, s.role);
	if (!roles.size) return [];
	const rows = await db
		.select(contestSummary)
		.from(contests)
		.where(inArray(contests.id, [...roles.keys()]))
		.orderBy(desc(contests.createdAt));
	return rows.map((c) => ({ ...c, role: roles.get(c.id)! }));
}

export function slugProblem(slug: string): string | null {
	if (slug.length < 2 || slug.length > 48) return 'Use 2 to 48 characters for the address.';
	if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(slug)) {
		return 'Use lowercase letters, numbers and dashes in the address.';
	}
	return null;
}

export const suggestSlug = (name: string) => slugify(name).replace(/\./g, '-').slice(0, 48);

export async function createContest(
	db: Db,
	viewer: AccountViewer,
	input: { name: string; slug: string; visibility: 'open' | 'private' }
) {
	const id = ulid();
	await db.batch([
		db.insert(contests).values({
			id,
			slug: input.slug,
			name: input.name,
			visibility: input.visibility,
			audienceToken: randomToken(),
			createdBy: viewer.account.id
		}),
		activityRow(db, viewer, { contestId: id, action: 'contest.created', target: input.name })
	]);
	return id;
}
