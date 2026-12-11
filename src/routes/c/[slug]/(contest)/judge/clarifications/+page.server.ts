import { fail } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { desc, eq } from 'drizzle-orm';
import { announcements } from '#lib/server/db/schema.ts';
import { loadContest } from '#lib/server/auth.ts';
import { FILTERS_COOKIE, parseFilters, savedValue } from '#lib/filters.ts';
import { field } from '#lib/server/forms.ts';
import { boardChanged, feedStart } from '#lib/server/live-views.ts';
import { contestProblemList } from '#lib/server/problems.ts';
import {
	answerClarification,
	CANNED_ANSWERS,
	deleteAnnouncement,
	MAX_ANNOUNCEMENT,
	MAX_CLARIFICATION,
	postAnnouncement,
	staffClarifications
} from '#lib/server/team.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

const judges = (event: RequestEvent) =>
	loadContest(event, event.params.slug, ['judge', 'contest_admin']);

export const load: PageServerLoad = async (event) => {
	const { contest } = await judges(event);
	const db = event.locals.db;
	const [clars, notices, problems, feed] = await Promise.all([
		staffClarifications(db, contest.id),
		db
			.select({ id: announcements.id, body: announcements.body, at: announcements.at })
			.from(announcements)
			.where(eq(announcements.contestId, contest.id))
			.orderBy(desc(announcements.at)),
		contestProblemList(db, contest.id),
		feedStart(env, contest.id, { kind: 'staff' })
	]);
	return {
		clarifications: clars,
		announcements: notices,
		problems: problems.map((p) => ({ id: p.problemId, letter: p.letter, title: p.title })),
		canned: CANNED_ANSWERS,
		max: { answer: MAX_CLARIFICATION, announcement: MAX_ANNOUNCEMENT },
		feed,
		show: savedValue(parseFilters(event.cookies.get(FILTERS_COOKIE)), 'clarifications', 'open', [
			'open',
			'all'
		] as const)
	};
};

export const actions: Actions = {
	answer: async (event) => {
		const { contest } = await judges(event);
		const form = await event.request.formData();
		const id = field(form, 'id', 40);
		const problem = await answerClarification(event.locals.db, event.locals.viewer!, contest.id, {
			id,
			answer: field(form, 'answer', MAX_CLARIFICATION + 100),
			public: form.get('public') === 'on'
		});
		if (problem) return fail(400, { error: problem, id });
		await boardChanged(env, contest.id);
		return { answered: id };
	},

	announce: async (event) => {
		const { contest } = await judges(event);
		const form = await event.request.formData();
		const body = field(form, 'body', MAX_ANNOUNCEMENT + 100);
		const problem = await postAnnouncement(event.locals.db, event.locals.viewer!, contest.id, body);
		if (problem) return fail(400, { announceError: problem, body });
		await boardChanged(env, contest.id);
		return { announced: true };
	},

	unannounce: async (event) => {
		const { contest } = await judges(event);
		const form = await event.request.formData();
		await deleteAnnouncement(
			event.locals.db,
			event.locals.viewer!,
			contest.id,
			field(form, 'id', 40)
		);
		await boardChanged(env, contest.id);
		return { removed: true };
	}
};
