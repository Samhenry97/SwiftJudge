import { error, json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { and, eq, isNull } from 'drizzle-orm';
import { requireAccount } from '#lib/server/auth.ts';
import { submissions } from '#lib/server/db/schema.ts';
import { PRACTICE_ROOM } from '#lib/server/judging/rules.ts';
import { submissionStatus } from '#lib/server/judging/status.ts';
import type { RequestHandler } from './$types';

/** A practice submission's state and live progress, for the result card. Owner and admins only. */
export const GET: RequestHandler = async (event) => {
	const viewer = requireAccount(event);
	const db = event.locals.db;
	const [sub] = await db
		.select()
		.from(submissions)
		.where(and(eq(submissions.id, event.params.id), isNull(submissions.contestId)));
	if (!sub || (sub.accountId !== viewer.account.id && !viewer.account.isAdmin)) {
		error(404, 'No submission here.');
	}
	return json(await submissionStatus(db, env, sub, PRACTICE_ROOM), {
		headers: { 'cache-control': 'no-store' }
	});
};
