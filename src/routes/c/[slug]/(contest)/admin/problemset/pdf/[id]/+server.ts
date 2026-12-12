import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { and, eq } from 'drizzle-orm';
import { loadContest } from '#lib/server/auth.ts';
import { divisions, problemsetLocks } from '#lib/server/db/schema.ts';
import { slugify } from '#lib/usernames.ts';
import type { RequestHandler } from './$types';

/** A locked problemset's PDF. */
export const GET: RequestHandler = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	const db = event.locals.db;
	const [lock] = await db
		.select({ key: problemsetLocks.pdfKey, division: divisions.name })
		.from(problemsetLocks)
		.leftJoin(divisions, eq(divisions.id, problemsetLocks.divisionId))
		.where(and(eq(problemsetLocks.id, event.params.id), eq(problemsetLocks.contestId, contest.id)))
		.limit(1);
	if (!lock) error(404, 'No such PDF.');
	const o = await env.FILES.get(lock.key);
	if (!o) error(404, 'No such PDF.');
	const name = [contest.slug, lock.division && slugify(lock.division), 'problems']
		.filter(Boolean)
		.join('-');
	return new Response(o.body, {
		headers: {
			'content-type': 'application/pdf',
			'content-length': String(o.size),
			'content-disposition': `inline; filename="${name}.pdf"`,
			'cache-control': 'private, no-store'
		}
	});
};
