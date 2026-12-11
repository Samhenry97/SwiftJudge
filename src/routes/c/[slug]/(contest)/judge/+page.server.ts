import { env } from 'cloudflare:workers';
import { loadContest } from '#lib/server/auth.ts';
import { heldQueue } from '#lib/server/judging/pages.ts';
import { roomStub } from '#lib/server/judging/stubs.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, ['judge', 'contest_admin']);
	const [held, room] = await Promise.all([
		heldQueue(event.locals.db, contest.id),
		// Missing when the room can't be reached, like `vite dev` run without scripts/dev.mjs.
		roomStub(env, contest.id)
			.status(contest.id)
			.catch(() => null)
	]);
	return { held, room, now: Date.now() };
};
