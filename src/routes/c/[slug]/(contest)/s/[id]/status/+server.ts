import { error, json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { and, eq } from 'drizzle-orm';
import { submissions } from '#lib/server/db/schema.ts';
import { submissionStatus } from '#lib/server/judging/status.ts';
import { requireTeam } from '#lib/server/team.ts';
import type { RequestHandler } from './$types';

/**
 * One of the team's own submissions, for the result card. Live progress comes over the feed
 * socket, so pages only ask here when a submission starts and when its verdict arrives.
 */
export const GET: RequestHandler = async (event) => {
	const { contest, team } = await requireTeam(event, event.params.slug);
	const db = event.locals.db;
	const [sub] = await db
		.select()
		.from(submissions)
		.where(
			and(
				eq(submissions.id, event.params.id),
				eq(submissions.contestId, contest.id),
				eq(submissions.teamId, team.id)
			)
		);
	if (!sub) error(404, 'No submission here.');
	return json(await submissionStatus(db, env, sub, contest.id), {
		headers: { 'cache-control': 'no-store' }
	});
};
