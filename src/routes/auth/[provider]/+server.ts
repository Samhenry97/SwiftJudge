import { error, redirect } from '@sveltejs/kit';
import { isProvider, PROVIDER_NAMES, safeNext, startOAuth } from '#lib/server/oauth.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url, cookies }) => {
	if (!isProvider(params.provider)) error(404, 'No such sign-in method.');
	const to = await startOAuth(
		cookies,
		url.origin,
		params.provider,
		safeNext(url.searchParams.get('next'))
	);
	if (!to) error(503, `${PROVIDER_NAMES[params.provider]} sign-in isn't set up yet.`);
	redirect(302, to, { external: true });
};
