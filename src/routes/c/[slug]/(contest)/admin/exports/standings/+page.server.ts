import { clockOf } from '#lib/server/clock.ts';
import { standingsBoard } from '#lib/server/exports.ts';
import { clockState } from '#lib/clock.ts';
import { listSponsors, sponsorView } from '#lib/server/sponsors.ts';
import { exportOptions } from '../options.ts';
import type { PageServerLoad } from './$types';

/** Standings to print (PLAN.md section 14). */
export const load: PageServerLoad = async (event) => {
	const o = await exportOptions(event);
	const [c, sponsors] = await Promise.all([
		clockOf(event.locals.db, o.contest),
		listSponsors(event.locals.db, o.contest.id)
	]);
	const clock = clockState(c, Date.now());
	return {
		board: standingsBoard(o.standings, o.divisionId, o.masked),
		clock,
		division: o.division,
		final: clock.phase === 'over',
		printedAt: Date.now(),
		sponsors: sponsors.map(sponsorView)
	};
};
