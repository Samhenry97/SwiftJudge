import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { audienceView, liveStart } from '#lib/server/live-views.ts';
import { resolveSettings, SYSTEM_DEFAULTS } from '#lib/settings.ts';
import { listSponsors, sponsorView } from '#lib/server/sponsors.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const found = await audienceView(event.locals.db, event.params.token);
	if (!found) error(404, 'This audience link no longer works.');
	const { contest, view, division } = found;
	const projector = event.url.searchParams.has('projector');
	const [live, sponsors] = await Promise.all([
		liveStart(env, contest.id, view),
		projector ? listSponsors(event.locals.db, contest.id) : []
	]);
	return {
		title: division ? `${contest.name}: ${division}` : contest.name,
		projector,
		sponsors: sponsors.map(sponsorView),
		theme: resolveSettings(SYSTEM_DEFAULTS, contest.settings, null).projectorTheme,
		...live
	};
};
