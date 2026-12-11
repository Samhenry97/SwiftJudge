import { fail } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { and, asc, count, eq, ne } from 'drizzle-orm';
import { contestLogins, contestProblems, divisions, teams } from '#lib/server/db/schema.ts';
import { loadContest } from '#lib/server/auth.ts';
import { activityRow } from '#lib/server/activity.ts';
import { field } from '#lib/server/forms.ts';
import { randomToken, ulid } from '#lib/server/ids.ts';
import { boardChanged } from '#lib/server/live-views.ts';
import { roomStub } from '#lib/server/judging/stubs.ts';
import { resolveSettings, SYSTEM_DEFAULTS } from '#lib/settings.ts';
import type { Actions, PageServerLoad } from './$types';

const isPrefix = (p: string) => /^[A-Z]{1,3}$/.test(p);
const isAlias = (a: string) => /^[A-Za-z0-9-]{1,12}$/.test(a);

export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	const db = event.locals.db;
	const settings = resolveSettings(SYSTEM_DEFAULTS, contest.settings, null);
	// The room gives every team an alias when masking is on, one change at a time.
	if (settings.maskNames) await roomStub(env, contest.id).refreshBoards(contest.id);
	const [divs, list] = await Promise.all([
		db
			.select()
			.from(divisions)
			.where(eq(divisions.contestId, contest.id))
			.orderBy(asc(divisions.name)),
		db
			.select({
				id: teams.id,
				name: teams.name,
				affiliation: teams.affiliation,
				alias: teams.alias,
				seat: teams.seat,
				divisionId: teams.divisionId,
				extensionMs: teams.extensionMs,
				unofficial: teams.unofficial,
				username: contestLogins.username
			})
			.from(teams)
			.leftJoin(contestLogins, eq(contestLogins.id, teams.contestLoginId))
			.where(eq(teams.contestId, contest.id))
			.orderBy(asc(teams.name))
	]);
	return {
		divisions: divs.map((d) => ({
			id: d.id,
			name: d.name,
			aliasPrefix: d.aliasPrefix,
			audienceToken: d.audienceToken
		})),
		teams: list,
		audienceToken: contest.audienceToken,
		maskNames: settings.maskNames
	};
};

function divisionFields(form: FormData) {
	const name = field(form, 'name', 60).trim();
	const prefix = field(form, 'prefix', 3).trim().toUpperCase();
	if (!name) return { error: 'Name the division.' };
	if (prefix && !isPrefix(prefix))
		return { error: 'Use one to three letters for the alias prefix.' };
	return { name, prefix: prefix || null };
}

export const actions: Actions = {
	addDivision: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const db = event.locals.db;
		const f = divisionFields(await event.request.formData());
		if ('error' in f) return fail(400, { error: f.error });
		await db.batch([
			db.insert(divisions).values({
				id: ulid(),
				contestId: contest.id,
				name: f.name,
				aliasPrefix: f.prefix,
				audienceToken: randomToken()
			}),
			activityRow(db, event.locals.viewer, {
				contestId: contest.id,
				action: 'division.created',
				target: f.name
			})
		]);
		await boardChanged(env, contest.id);
		return { done: 'Added.' };
	},

	saveDivision: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const db = event.locals.db;
		const form = await event.request.formData();
		const f = divisionFields(form);
		if ('error' in f) return fail(400, { error: f.error });
		const r = await db
			.update(divisions)
			.set({ name: f.name, aliasPrefix: f.prefix })
			.where(and(eq(divisions.id, field(form, 'id', 40)), eq(divisions.contestId, contest.id)))
			.run();
		if (!r.meta.changes) return fail(404, { error: 'No division here.' });
		await activityRow(db, event.locals.viewer, {
			contestId: contest.id,
			action: 'division.changed',
			target: f.name
		});
		await boardChanged(env, contest.id);
		return { done: 'Saved.' };
	},

	deleteDivision: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const db = event.locals.db;
		const id = field(await event.request.formData(), 'id', 40);
		const [div] = await db
			.select()
			.from(divisions)
			.where(and(eq(divisions.id, id), eq(divisions.contestId, contest.id)));
		if (!div) return fail(404, { error: 'No division here.' });
		const [{ n }] = await db.select({ n: count() }).from(teams).where(eq(teams.divisionId, id));
		if (n > 0) return fail(400, { error: 'Move its teams to another division first.' });
		// Problems limited to this division drop it from their list.
		const probs = await db
			.select({ problemId: contestProblems.problemId, divisions: contestProblems.divisions })
			.from(contestProblems)
			.where(eq(contestProblems.contestId, contest.id));
		const updates = probs
			.filter((p) => p.divisions?.includes(id))
			.map((p) => {
				const rest = p.divisions!.filter((d) => d !== id);
				return db
					.update(contestProblems)
					.set({ divisions: rest.length ? rest : null })
					.where(
						and(
							eq(contestProblems.contestId, contest.id),
							eq(contestProblems.problemId, p.problemId)
						)
					);
			});
		await db.batch([
			activityRow(db, event.locals.viewer, {
				contestId: contest.id,
				action: 'division.deleted',
				target: div.name
			}),
			...updates,
			db.delete(divisions).where(eq(divisions.id, id))
		]);
		await boardChanged(env, contest.id);
		return { done: 'Deleted.' };
	},

	saveTeam: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const db = event.locals.db;
		const form = await event.request.formData();
		const id = field(form, 'id', 40);
		const name = field(form, 'name', 100).trim();
		const affiliation = field(form, 'affiliation', 100).trim() || null;
		const seat = field(form, 'seat', 30).trim() || null;
		const alias = field(form, 'alias', 12).trim().toUpperCase() || null;
		const divisionId = field(form, 'division', 40) || null;
		const extension = Number(field(form, 'extension', 6) || '0');
		const unofficial = form.get('unofficial') === 'on';
		if (!name) return fail(400, { error: 'Teams need a name.' });
		if (alias && !isAlias(alias)) {
			return fail(400, { error: 'Use up to 12 letters, digits and dashes for an alias.' });
		}
		if (!Number.isInteger(extension) || extension < 0 || extension > 24 * 60) {
			return fail(400, { error: 'Set the extension from 0 to 1440 minutes.' });
		}
		if (divisionId) {
			const [d] = await db
				.select({ id: divisions.id })
				.from(divisions)
				.where(and(eq(divisions.id, divisionId), eq(divisions.contestId, contest.id)));
			if (!d) return fail(400, { error: 'Pick a division from this contest.' });
		}
		if (alias) {
			const [clash] = await db
				.select({ id: teams.id })
				.from(teams)
				.where(and(eq(teams.contestId, contest.id), eq(teams.alias, alias), ne(teams.id, id)))
				.limit(1);
			if (clash) return fail(400, { error: `Another team already has the alias ${alias}.` });
		}
		const r = await db
			.update(teams)
			.set({
				name,
				affiliation,
				seat,
				alias,
				divisionId,
				extensionMs: extension * 60_000,
				unofficial
			})
			.where(and(eq(teams.id, id), eq(teams.contestId, contest.id)))
			.run();
		if (!r.meta.changes) return fail(404, { error: 'No team here.' });
		await activityRow(db, event.locals.viewer, {
			contestId: contest.id,
			action: 'team.changed',
			target: name,
			details: { divisionId, alias, seat, extensionMinutes: extension, unofficial }
		});
		await boardChanged(env, contest.id);
		return { done: `Saved ${name}.` };
	}
};
