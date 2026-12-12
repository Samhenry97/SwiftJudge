import { error, type RequestEvent } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { loadContest } from '#lib/server/auth.ts';
import { loadStandings } from '#lib/server/exports.ts';

/** The contest, its standings, and the division and masking picked in the query string. */
export async function exportOptions(event: RequestEvent<{ slug: string }>) {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	const standings = await loadStandings(event.locals.db, env, contest);
	if (!standings) error(503, "Can't reach the contest's board right now. Try again.");
	const d = event.url.searchParams.get('division') || null;
	if (d && !standings.divisions.some((x) => x.id === d)) error(404, 'No such division.');
	const masked = event.url.searchParams.get('masked') === '1';
	const division = d ? standings.divisions.find((x) => x.id === d)!.name : null;
	return { contest, standings, divisionId: d, division, masked };
}
