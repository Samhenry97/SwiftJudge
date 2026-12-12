import { fail } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { loadContest } from '#lib/server/auth.ts';
import { rejudgeItems, submissions, teams } from '#lib/server/db/schema.ts';
import {
	applyRejudge,
	createRejudge,
	discardRejudge,
	listRejudges
} from '#lib/server/judging/review.ts';
import { pokeRoom } from '#lib/server/judging/stubs.ts';
import { contestProblemList } from '#lib/server/problems.ts';
import { problemName } from '#lib/letters.ts';
import { boardChanged } from '#lib/server/live-views.ts';
import { field } from '#lib/server/forms.ts';
import { rejudgeBoardChanges } from '#lib/server/rejudge-board.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, ['judge', 'contest_admin']);
	const db = event.locals.db;
	const [list, rows] = await Promise.all([
		listRejudges(db, contest.id),
		contestProblemList(db, contest.id)
	]);
	const problems = rows.map((p) => ({ id: p.problemId, name: problemName(p.letter, p.title) }));
	// For previews that finished: which verdicts would change.
	const ready = list.filter((r) => r.state === 'ready').map((r) => r.id);
	const changes = ready.length
		? await db
				.select({
					rejudgeId: rejudgeItems.rejudgeId,
					submissionId: rejudgeItems.submissionId,
					from: rejudgeItems.oldVerdict,
					to: rejudgeItems.newVerdict,
					team: teams.name,
					problemId: submissions.problemId
				})
				.from(rejudgeItems)
				.innerJoin(submissions, eq(submissions.id, rejudgeItems.submissionId))
				.innerJoin(teams, eq(teams.id, submissions.teamId))
				.where(
					and(
						inArray(rejudgeItems.rejudgeId, ready),
						ne(rejudgeItems.oldVerdict, rejudgeItems.newVerdict)
					)
				)
		: [];
	const names = new Map(problems.map((p) => [p.id, p.name]));
	// Previews with verdict changes also show how the board would move.
	const withChanges = ready.filter((id) => changes.some((c) => c.rejudgeId === id));
	const moves = new Map(
		await Promise.all(
			withChanges.map(async (id) => [id, await rejudgeBoardChanges(db, contest.id, id)] as const)
		)
	);
	return {
		rejudges: list.map((r) => ({
			id: r.id,
			scope: r.scope,
			problem: r.problemId ? (names.get(r.problemId) ?? '?') : null,
			submissionId: r.submissionId,
			preview: r.preview,
			state: r.state,
			total: r.total,
			done: r.done,
			by: r.createdByName,
			createdAt: r.createdAt,
			changes: changes
				.filter((c) => c.rejudgeId === r.id)
				.map((c) => ({ ...c, problem: names.get(c.problemId) ?? '?' })),
			moves: moves.get(r.id) ?? []
		})),
		problems
	};
};

export const actions: Actions = {
	start: async (event) => {
		const { contest, access } = await loadContest(event, event.params.slug, [
			'judge',
			'contest_admin'
		]);
		const form = await event.request.formData();
		const target = field(form, 'target', 40);
		const preview = form.get('preview') === 'on';
		// A whole-contest rejudge can move every team, so only admins start one.
		if (target === 'contest' && !access.canManage)
			return fail(403, { error: 'Only contest admins can rejudge the whole contest.' });
		const r = await createRejudge(event.locals.db, event.locals.viewer!, {
			contestId: contest.id,
			scope: target === 'contest' ? 'contest' : 'problem',
			problemId: target === 'contest' ? undefined : target,
			preview
		});
		if (!r.ok) return fail(400, { error: r.error });
		await pokeRoom(env, contest.id).catch((e) => console.error('poke failed', e));
		return { done: `Rejudging ${r.total} submission${r.total === 1 ? '' : 's'}.` };
	},

	apply: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const id = field(await event.request.formData(), 'id', 40);
		const r = await applyRejudge(event.locals.db, event.locals.viewer!, contest.id, id);
		if (!r.ok) return fail(400, { error: r.error });
		await boardChanged(env, contest.id);
		return { done: 'Applied.' };
	},

	discard: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const id = field(await event.request.formData(), 'id', 40);
		const r = await discardRejudge(event.locals.db, event.locals.viewer!, contest.id, id);
		return r.ok ? { done: 'Discarded.' } : fail(400, { error: r.error });
	}
};
