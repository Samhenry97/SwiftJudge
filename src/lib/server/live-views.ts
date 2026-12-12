/**
 * Which board view a viewer gets (PLAN.md section 9). Decided only from the session or an
 * audience token, never from anything the browser sends.
 */
import { and, eq } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { contests, divisions, teams } from './db/schema.ts';
import type { Contest, ContestAccess } from './auth.ts';
import type { Viewer } from './session.ts';
import type { View } from './board.ts';
import { roomStub } from './judging/stubs.ts';

export async function viewFor(
	db: Db,
	viewer: Viewer | null,
	contest: Contest,
	access: ContestAccess
): Promise<View | null> {
	const staff = access.siteAdmin || access.canManage || access.role === 'judge';
	// Staff can be on a team too: a site admin who joined an open contest to try it.
	const [team] =
		viewer && (access.role === 'team' || staff)
			? await db
					.select({ id: teams.id })
					.from(teams)
					.where(
						and(
							eq(teams.contestId, contest.id),
							viewer.kind === 'login'
								? eq(teams.contestLoginId, viewer.login.id)
								: eq(teams.accountId, viewer.account.id)
						)
					)
					.limit(1)
			: [];
	if (staff) return team ? { kind: 'staff', teamId: team.id } : { kind: 'staff' };
	if (team && access.role === 'team') return { kind: 'team', teamId: team.id };
	// Runners see aliases and seats, like the audience.
	if (access.role === 'runner' || contest.visibility === 'open') {
		return { kind: 'public', divisionId: null };
	}
	return null;
}

/** The contest and view for an audience link: the contest's own, or a division's. */
export async function audienceView(
	db: Db,
	token: string
): Promise<{ contest: Contest; view: View; division: string | null } | null> {
	if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
	const [c] = await db.select().from(contests).where(eq(contests.audienceToken, token)).limit(1);
	if (c) return { contest: c, view: { kind: 'public', divisionId: null }, division: null };
	const [d] = await db
		.select({ contest: contests, id: divisions.id, name: divisions.name })
		.from(divisions)
		.innerJoin(contests, eq(contests.id, divisions.contestId))
		.where(eq(divisions.audienceToken, token))
		.limit(1);
	if (!d) return null;
	return { contest: d.contest, view: { kind: 'public', divisionId: d.id }, division: d.name };
}

/** The first board message for a page, and a socket ticket so the page can stay live. */
export async function liveStart(env: Env, contestId: string, view: View) {
	const room = roomStub(env, contestId);
	const [message, ticket] = await Promise.all([
		room.board(contestId, view),
		room.ticket(contestId, view)
	]);
	return { message, socket: `/live/${contestId}?t=${ticket}` };
}

/** The first feed message for a team page, and a socket ticket for its updates. */
export async function feedStart(env: Env, contestId: string, view: View) {
	const feedView = { ...view, feed: true };
	const room = roomStub(env, contestId);
	const [message, ticket] = await Promise.all([
		room.feed(contestId, feedView),
		room.ticket(contestId, feedView)
	]);
	return { message, socket: `/live/${contestId}?t=${ticket}` };
}

/** A fresh socket address, for reconnects. */
export async function liveTicket(env: Env, contestId: string, view: View) {
	const ticket = await roomStub(env, contestId).ticket(contestId, view);
	return `/live/${contestId}?t=${ticket}`;
}

/** Tells the contest's room that results, the clock, settings or teams changed. */
export async function boardChanged(env: Env, contestId: string) {
	await roomStub(env, contestId)
		.changed(contestId)
		.catch((e: unknown) => console.error('board update failed', contestId, e));
}
