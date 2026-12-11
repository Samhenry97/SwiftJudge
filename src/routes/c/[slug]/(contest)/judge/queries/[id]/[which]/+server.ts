import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { loadContest } from '#lib/server/auth.ts';
import { queryKey } from '#lib/server/judging/testbox.ts';
import { testboxQueries } from '#lib/server/db/schema.ts';
import { and, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';

/** The whole input or output of one test box query, for judges. */
export const GET: RequestHandler = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, ['judge', 'contest_admin']);
	const which = event.params.which;
	if (which !== 'input' && which !== 'output') error(404, 'No file here.');
	const [q] = await event.locals.db
		.select({ id: testboxQueries.id })
		.from(testboxQueries)
		.where(and(eq(testboxQueries.id, event.params.id), eq(testboxQueries.contestId, contest.id)));
	const object = q ? await env.FILES.get(queryKey(q.id, which)) : null;
	if (!object) error(404, 'No file here.');
	return new Response(object.body, {
		headers: {
			'content-type': 'text/plain; charset=utf-8',
			'cache-control': 'private, no-store',
			'x-content-type-options': 'nosniff'
		}
	});
};
