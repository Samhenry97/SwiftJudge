/**
 * Permission checks. Everything here reads the session (locals.viewer) and the database.
 * Nothing the browser sends decides a role.
 */
import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { contestStaff, contests, teams, type ContestRole } from './db/schema.ts';
import type { AccountViewer, Viewer } from './session.ts';

export type Contest = typeof contests.$inferSelect;

export type ContestAccess = {
	/** The viewer's role in this contest, from contest_staff, teams or their contest login. */
	role: ContestRole | null;
	siteAdmin: boolean;
	/** Site admins and contest admins. */
	canManage: boolean;
};

const signInUrl = (url: URL) => `/signin?next=${encodeURIComponent(url.pathname + url.search)}`;

/** A signed-in site account, or a redirect to sign in. */
export function requireAccount(event: RequestEvent): AccountViewer {
	const v = event.locals.viewer;
	if (v?.kind === 'account') return v;
	redirect(303, signInUrl(event.url));
}

export function requireSiteAdmin(event: RequestEvent): AccountViewer {
	const v = requireAccount(event);
	if (!v.account.isAdmin) error(403, 'Only site admins can see this page.');
	return v;
}

export async function contestAccess(
	db: Db,
	viewer: Viewer | null,
	contestId: string
): Promise<ContestAccess> {
	let role: ContestRole | null = null;
	let siteAdmin = false;
	if (viewer?.kind === 'login') {
		if (viewer.login.contestId === contestId) role = viewer.login.role;
	} else if (viewer?.kind === 'account') {
		siteAdmin = viewer.account.isAdmin;
		const [staff] = await db
			.select({ role: contestStaff.role })
			.from(contestStaff)
			.where(
				and(eq(contestStaff.contestId, contestId), eq(contestStaff.accountId, viewer.account.id))
			)
			.limit(1);
		if (staff) role = staff.role;
		else {
			const [team] = await db
				.select({ id: teams.id })
				.from(teams)
				.where(and(eq(teams.contestId, contestId), eq(teams.accountId, viewer.account.id)))
				.limit(1);
			if (team) role = 'team';
		}
	}
	return { role, siteAdmin, canManage: siteAdmin || role === 'contest_admin' };
}

/**
 * Load a contest by slug with the viewer's access. Private contests are invisible to anyone
 * without a role in them. `need` lists the roles allowed in (site admins always are).
 */
export async function loadContest(
	event: RequestEvent,
	slug: string,
	need?: 'manage' | ContestRole[]
): Promise<{ contest: Contest; access: ContestAccess }> {
	const db = event.locals.db;
	const [contest] = await db.select().from(contests).where(eq(contests.slug, slug)).limit(1);
	if (!contest) error(404, 'No contest here.');
	const access = await contestAccess(db, event.locals.viewer, contest.id);
	const visible = contest.visibility === 'open' || access.role !== null || access.siteAdmin;
	if (!visible) {
		// The login page already shows the contest's name, so this doesn't give anything away.
		if (!event.locals.viewer) redirect(303, `/c/${contest.slug}/login`);
		error(404, 'No contest here.');
	}
	if (need) {
		const allowed =
			access.siteAdmin ||
			(need === 'manage' ? access.canManage : access.role !== null && need.includes(access.role));
		if (!allowed) {
			if (!event.locals.viewer) redirect(303, `/c/${contest.slug}/login`);
			error(403, "You don't have access to this page.");
		}
	}
	return { contest, access };
}
