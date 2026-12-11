import { redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { archiveCount, practiceSummary } from '#lib/server/archive.ts';
import { contestList } from '#lib/server/contests.ts';
import type { PageServerLoad } from './$types';

/** Contests still worth showing on the home page: running, upcoming or always open. */
const current = (c: { state: string; phase: string }) => c.state !== 'closed' && c.phase !== 'over';

/**
 * Signed out, the home page introduces the site and shows what's on. Signed in, it's a dashboard:
 * your contests, open ones you could join, and your practice.
 */
export const load: PageServerLoad = async ({ locals }) => {
	const v = locals.viewer;
	if (v?.kind === 'login') redirect(303, `/c/${v.contest.slug}`);
	const db = locals.db;
	const now = Date.now();

	if (v?.kind !== 'account') {
		const [open, problems] = await Promise.all([
			contestList(db, null, { page: 1, perPage: 8 }, now),
			archiveCount(db, now)
		]);
		return {
			dashboard: null,
			open: open.rows.filter(current).slice(0, 4),
			problems,
			now
		};
	}

	const id = v.account.id;
	const [mine, open, practice] = await Promise.all([
		contestList(db, id, { page: 1, perPage: 6 }, now, { mine: true, env }),
		contestList(db, id, { page: 1, perPage: 12 }, now),
		practiceSummary(db, id, now)
	]);
	return {
		dashboard: {
			mine: mine.rows,
			mineTotal: mine.total,
			practice
		},
		open: open.rows.filter((c) => current(c) && !c.joined && !c.role).slice(0, 4),
		problems: practice.total,
		now
	};
};
