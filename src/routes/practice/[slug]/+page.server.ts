import { error, fail } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { accounts } from '#lib/server/db/schema.ts';
import { putBlob } from '#lib/server/blobs.ts';
import { field, sourceField } from '#lib/server/forms.ts';
import { createPracticeSubmission } from '#lib/server/judging/submit.ts';
import { pokeRoom } from '#lib/server/judging/stubs.ts';
import { editHref } from '#lib/server/problems.ts';
import {
	loadPracticeProblem,
	practicePage,
	practiceQuery,
	practiceRun,
	messageForTeam
} from '#lib/server/practice.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Inputs come from forms, capped well above any limit we check later. */
const MAX_FIELD = 1024 * 1024;

export const load: PageServerLoad = async (event) => {
	const db = event.locals.db;
	const p = await loadPracticeProblem(db, event.params.slug);
	if (!p) error(404, "That problem isn't in the practice archive.");
	const v = event.locals.viewer;
	const accountId = v?.kind === 'account' ? v.account.id : null;
	let showTags = event.cookies.get('sj_tags') === '1';
	if (accountId) {
		const [a] = await db
			.select({ showTags: accounts.showTags })
			.from(accounts)
			.where(eq(accounts.id, accountId));
		showTags = !!a?.showTags;
	}
	return {
		...(await practicePage(db, p, accountId, showTags)),
		editHref: await editHref(db, v, p.problem),
		signedIn: !!accountId,
		contestLogin: v?.kind === 'login'
	};
};

/** Practice needs a site account. Contest logins and signed-out visitors can only read. */
async function practiceContext(event: RequestEvent) {
	const v = event.locals.viewer;
	if (v?.kind !== 'account') {
		return { error: fail(403, { error: 'Sign in with a site account to do that.' }) } as const;
	}
	const p = await loadPracticeProblem(event.locals.db, event.params.slug);
	if (!p) return { error: fail(404, { error: "That problem isn't in the practice archive." }) };
	return { p, accountId: v.account.id } as const;
}

export const actions: Actions = {
	submit: async (event) => {
		const ctx = await practiceContext(event);
		if ('error' in ctx) return ctx.error;
		const form = await event.request.formData();
		const languageId = field(form, 'language', 40);
		const source = sourceField(form);
		const res = await createPracticeSubmission(
			event.locals.db,
			{
				putBlob: (s) => putBlob(s, 'text/plain'),
				enqueue: (_room, _id) => pokeRoom(env, null)
			},
			{ accountId: ctx.accountId, problemId: ctx.p.problem.id, languageId, source }
		);
		if (!res.ok) return fail(400, { error: res.error, retryAfterS: res.retryAfterS });
		return { submitted: res.id, cooldownS: res.cooldownS };
	},

	run: async (event) => {
		const ctx = await practiceContext(event);
		if ('error' in ctx) return ctx.error;
		const form = await event.request.formData();
		const which = field(form, 'which', 20);
		const out = await practiceRun(event.locals.db, env, ctx.p, ctx.accountId, {
			languageId: field(form, 'language', 40),
			source: sourceField(form),
			input: which === 'input' ? field(form, 'input', MAX_FIELD) : null,
			sample: which === 'all' ? null : Number(which) || null
		});
		if (!out.ok) return fail(400, { runError: out.error, retryAfterS: out.retryAfterS });
		return { run: out.view };
	},

	query: async (event) => {
		const ctx = await practiceContext(event);
		if ('error' in ctx) return ctx.error;
		const form = await event.request.formData();
		const input = field(form, 'query', MAX_FIELD);
		const out = await practiceQuery(event.locals.db, env, ctx.p, ctx.accountId, input);
		if (!out.ok) return fail(400, { queryError: out.error, query: input });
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
