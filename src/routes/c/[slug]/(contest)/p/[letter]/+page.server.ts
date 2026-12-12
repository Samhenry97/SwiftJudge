import { error, fail } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { putBlob } from '#lib/server/blobs.ts';
import { field, sourceField } from '#lib/server/forms.ts';
import { createSubmission } from '#lib/server/judging/submit.ts';
import { pokeRoom } from '#lib/server/judging/stubs.ts';
import { editHref } from '#lib/server/problems.ts';
import { boardChanged } from '#lib/server/live-views.ts';
import { messageForTeam, solveQuery, solveRun, type RunPlace } from '#lib/server/practice.ts';
import {
	closedReason,
	contestLanguages,
	contestProblem,
	contestTimeNow,
	problemPage,
	requireTeam,
	teamContext
} from '#lib/server/team.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Inputs come from forms, capped well above any limit we check later. */
const MAX_FIELD = 1024 * 1024;

export const load: PageServerLoad = async (event) => {
	const ctx = await teamContext(event, event.params.slug);
	const p = await contestProblem(event.locals.db, ctx, event.params.letter);
	if (!p) error(404, 'No problem here, or not yet.');
	return {
		letter: p.letter,
		index: p.index,
		isTeam: !!ctx.team,
		editHref: await editHref(event.locals.db, event.locals.viewer, p.problem),
		...(await problemPage(event.locals.db, ctx, p))
	};
};

/** The team, the problem and where its runs go, or a failure to send back. */
async function teamProblem(event: RequestEvent) {
	const ctx = await requireTeam(event, event.params.slug);
	const db = event.locals.db;
	const p = await contestProblem(db, ctx, event.params.letter);
	if (!p) return { fail: fail(404, { error: 'No problem here, or not yet.' }) } as const;
	const place: RunPlace = {
		room: ctx.contest.id,
		who: ctx.team.id,
		asker: { contestId: ctx.contest.id, teamId: ctx.team.id },
		languages: await contestLanguages(db, p),
		contestTimeMs: contestTimeNow(ctx.clock)
	};
	return { ctx, p, place } as const;
}

export const actions: Actions = {
	submit: async (event) => {
		const t = await teamProblem(event);
		if ('fail' in t) return t.fail;
		const form = await event.request.formData();
		const res = await createSubmission(
			event.locals.db,
			{
				putBlob: (s) => putBlob(s, 'text/plain'),
				enqueue: (room) => pokeRoom(env, room)
			},
			{
				contestId: t.ctx.contest.id,
				teamId: t.ctx.team.id,
				problemId: t.p.problem.id,
				languageId: field(form, 'language', 40),
				source: sourceField(form)
			}
		);
		if (!res.ok) return fail(400, { error: res.error, retryAfterS: res.retryAfterS });
		return { submitted: res.id, afterContest: res.afterContest, cooldownS: res.cooldownS };
	},

	run: async (event) => {
		const t = await teamProblem(event);
		if ('fail' in t) return t.fail;
		const closed = closedReason(t.ctx.contest, t.ctx.clock, Date.now());
		if (closed) return fail(400, { runError: closed });
		const form = await event.request.formData();
		const which = field(form, 'which', 20);
		const out = await solveRun(event.locals.db, env, t.p, t.place, {
			languageId: field(form, 'language', 40),
			source: sourceField(form),
			input: which === 'input' ? field(form, 'input', MAX_FIELD) : null,
			sample: which === 'all' ? null : Number(which) || null
		});
		if (!out.ok) return fail(400, { runError: out.error, retryAfterS: out.retryAfterS });
		return { run: out.view };
	},

	query: async (event) => {
		const t = await teamProblem(event);
		if ('fail' in t) return t.fail;
		const form = await event.request.formData();
		const input = field(form, 'query', MAX_FIELD);
		const closed = closedReason(t.ctx.contest, t.ctx.clock, Date.now());
		if (closed) return fail(400, { queryError: closed, query: input });
		const out = await solveQuery(event.locals.db, env, t.p, t.place, input);
		if (!out.ok) return fail(400, { queryError: out.error, query: input });
		// Queries can add penalty time, which the board counts.
		if (t.p.settings.testbox.queryPenaltyMinutes > 0) await boardChanged(env, t.ctx.contest.id);
		const r = out.response.results[0];
		return {
			answer: {
				input,
				stdout: r.stdout,
				stdoutTruncated: !!r.stdoutTruncated,
				verdict: r.verdict,
				message: messageForTeam(r.verdict, r.message ?? '', false),
				timeMs: r.timeMs
			}
		};
	}
};
