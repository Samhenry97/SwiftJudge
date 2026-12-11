import { error, fail } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { loadContest } from '#lib/server/auth.ts';
import { submissionDetail } from '#lib/server/judging/pages.ts';
import {
	actorOf,
	claim,
	createRejudge,
	decide,
	release,
	touchClaim
} from '#lib/server/judging/review.ts';
import { pokeRoom } from '#lib/server/judging/stubs.ts';
import { boardChanged } from '#lib/server/live-views.ts';
import { field } from '#lib/server/forms.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, ['judge', 'contest_admin']);
	const db = event.locals.db;
	const actor = actorOf(event.locals.viewer!);
	await touchClaim(db, event.params.id, actor);
	const d = await submissionDetail(db, contest.id, event.params.id);
	if (!d) error(404, 'No submission here.');
	const s = d.sub;
	const now = Date.now();
	return {
		sub: {
			id: s.id,
			state: s.state,
			verdict: s.verdict,
			published: s.published,
			timeMs: s.timeMs,
			memoryKb: s.memoryKb,
			createdAt: s.createdAt,
			afterContest: s.afterContest,
			version: s.version,
			compileOutput: s.compileOutput,
			judgeMessage: s.judgeMessage,
			note: s.note,
			rowVersion: s.rowVersion,
			sourceSize: s.sourceSize,
			claimedByName: s.claimedBy && (s.claimExpiresAt ?? 0) > now ? s.claimedByName : null,
			mine: s.claimedBy === actor.id && (s.claimExpiresAt ?? 0) > now
		},
		letter: d.letter,
		title: d.title,
		kind: d.kind,
		team: d.team,
		language: d.language,
		sourceName: d.sourceName,
		tests: d.tests,
		history: d.history
	};
};

async function setup(event: Parameters<Actions[string]>[0]) {
	const { contest } = await loadContest(event, event.params.slug, ['judge', 'contest_admin']);
	return {
		contest,
		db: event.locals.db,
		viewer: event.locals.viewer!,
		form: await event.request.formData()
	};
}

export const actions: Actions = {
	claim: async (event) => {
		const { contest, db, viewer, form } = await setup(event);
		const r = await claim(db, contest.id, event.params.id, actorOf(viewer), {
			takeOver: form.get('takeOver') === 'yes'
		});
		return r.ok ? { done: 'You are reviewing this one.' } : fail(409, { error: r.error });
	},

	release: async (event) => {
		const { contest, db, viewer } = await setup(event);
		await release(db, contest.id, event.params.id, actorOf(viewer));
		return { done: 'Released.' };
	},

	decide: async (event) => {
		const { contest, db, viewer, form } = await setup(event);
		const r = await decide(db, viewer, contest.id, event.params.id, {
			verdict: field(form, 'verdict', 5),
			note: field(form, 'note', 2000),
			rowVersion: Number(field(form, 'rowVersion', 12))
		});
		if (!r.ok) return fail(409, { error: r.error });
		await boardChanged(env, contest.id);
		return { done: 'Published.' };
	},

	rejudge: async (event) => {
		const { contest, db, viewer } = await setup(event);
		const r = await createRejudge(db, viewer, {
			contestId: contest.id,
			scope: 'submission',
			submissionId: event.params.id,
			preview: false
		});
		if (!r.ok) return fail(400, { error: r.error });
		await pokeRoom(env, contest.id).catch((e) => console.error('poke failed', e));
		return { done: 'Rejudging.' };
	}
};
