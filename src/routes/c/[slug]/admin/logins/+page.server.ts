import { fail } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { contestLogins, teams, type ContestRole } from '#lib/server/db/schema.ts';
import { loadContest } from '#lib/server/auth.ts';
import { activityRow } from '#lib/server/activity.ts';
import { field } from '#lib/server/forms.ts';
import {
	createLogins,
	creatableRoles,
	findLogin,
	planLogins,
	type LoginRequest
} from '#lib/server/logins.ts';
import { generatePassword, hashPassword } from '#lib/server/password.ts';
import { endLoginSessions } from '#lib/server/session.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { contest, access } = await loadContest(event, event.params.slug, 'manage');
	const rows = await event.locals.db
		.select({
			id: contestLogins.id,
			role: contestLogins.role,
			username: contestLogins.username,
			createdAt: contestLogins.createdAt,
			disabledAt: contestLogins.disabledAt,
			teamName: teams.name,
			affiliation: teams.affiliation
		})
		.from(contestLogins)
		.leftJoin(teams, eq(teams.contestLoginId, contestLogins.id))
		.where(eq(contestLogins.contestId, contest.id))
		.orderBy(asc(contestLogins.role), asc(contestLogins.username));
	const roles = creatableRoles(contest, access);
	return {
		roles,
		logins: rows,
		self: event.locals.viewer?.kind === 'login' ? event.locals.viewer.login.id : null
	};
};

function readRequest(form: FormData): LoginRequest {
	const mode = field(form, 'mode');
	return {
		role: field(form, 'role') as ContestRole,
		mode: mode === 'pattern' || mode === 'csv' ? mode : 'one',
		username: field(form, 'username', 64),
		pattern: field(form, 'pattern', 100).trim(),
		count: Number(field(form, 'count', 10)),
		start: Number(field(form, 'start', 10)) || 1,
		csv: field(form, 'csv', 200_000),
		column: field(form, 'column', 100).trim()
	};
}

/** The parts of a request to send back so the form keeps its values. */
const echo = (r: LoginRequest) => ({
	role: r.role,
	mode: r.mode,
	username: r.username,
	pattern: r.pattern,
	count: r.count || '',
	start: r.start,
	csv: r.csv,
	column: r.column
});

async function plan(event: Parameters<Actions[string]>[0]) {
	const { contest, access } = await loadContest(event, event.params.slug, 'manage');
	const req = readRequest(await event.request.formData());
	if (!creatableRoles(contest, access).includes(req.role)) {
		return { contest, req, error: "You can't create logins with that role here." };
	}
	const planned = await planLogins(event.locals.db, contest.id, req);
	if ('error' in planned) return { contest, req, error: planned.error };
	return { contest, req, planned, error: undefined };
}

export const actions: Actions = {
	preview: async (event) => {
		const p = await plan(event);
		if (p.error !== undefined) return fail(400, { request: echo(p.req), createError: p.error });
		return { request: echo(p.req), preview: p.planned.logins, columns: p.planned.columns };
	},

	create: async (event) => {
		const p = await plan(event);
		if (p.error !== undefined) return fail(400, { request: echo(p.req), createError: p.error });
		const { logins, columns } = p.planned;
		if (logins.some((l) => l.problem)) {
			return fail(400, {
				request: echo(p.req),
				preview: logins,
				columns,
				createError: 'Fix the usernames marked below first.'
			});
		}
		try {
			const made = await createLogins(
				event.locals.db,
				event.locals.viewer!,
				p.contest,
				p.req.role,
				logins
			);
			return { created: made, createdRole: p.req.role };
		} catch (e) {
			console.error('creating logins failed', e);
			return fail(409, {
				request: echo(p.req),
				createError: 'Someone else just took one of these usernames. Preview again.'
			});
		}
	},

	reset: async (event) => {
		const { contest, access } = await loadContest(event, event.params.slug, 'manage');
		const id = field(await event.request.formData(), 'id', 40);
		const db = event.locals.db;
		const login = await findLogin(db, contest.id, id);
		if (!login || !creatableRoles(contest, access).includes(login.role)) {
			return fail(403, { rowError: "You can't reset that login." });
		}
		const password = generatePassword();
		await db.batch([
			db
				.update(contestLogins)
				.set({ passwordHash: await hashPassword(password) })
				.where(eq(contestLogins.id, login.id)),
			activityRow(db, event.locals.viewer, {
				contestId: contest.id,
				action: 'login.password_reset',
				target: login.username
			})
		]);
		await endLoginSessions(db, login.id);
		return {
			created: [{ username: login.username, password }],
			createdRole: login.role,
			wasReset: true
		};
	},

	toggle: async (event) => {
		const { contest, access } = await loadContest(event, event.params.slug, 'manage');
		const id = field(await event.request.formData(), 'id', 40);
		const db = event.locals.db;
		const login = await findLogin(db, contest.id, id);
		if (!login || !creatableRoles(contest, access).includes(login.role)) {
			return fail(403, { rowError: "You can't change that login." });
		}
		const v = event.locals.viewer;
		if (v?.kind === 'login' && v.login.id === login.id) {
			return fail(400, { rowError: "You can't turn off the login you're using." });
		}
		const disable = login.disabledAt === null;
		await db.batch([
			db
				.update(contestLogins)
				.set({ disabledAt: disable ? Date.now() : null })
				.where(eq(contestLogins.id, login.id)),
			activityRow(db, v, {
				contestId: contest.id,
				action: disable ? 'login.disabled' : 'login.enabled',
				target: login.username
			})
		]);
		if (disable) await endLoginSessions(db, login.id);
		return {};
	}
};
