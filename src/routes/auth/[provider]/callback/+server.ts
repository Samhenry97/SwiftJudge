import { error, redirect } from '@sveltejs/kit';
import { setFlash } from '#lib/server/flash.ts';
import { finishOAuth, isProvider, OAuthError, PROVIDER_NAMES } from '#lib/server/oauth.ts';
import { completeOAuth } from '#lib/server/signin.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const { params, url, cookies, locals } = event;
	if (!isProvider(params.provider)) error(404, 'No such sign-in method.');
	const back = locals.viewer?.kind === 'account' ? '/account' : '/signin';
	let next: string;
	let outcome;
	try {
		const done = await finishOAuth(cookies, url, params.provider);
		next = done.next;
		outcome = await completeOAuth(event, done.profile);
	} catch (e) {
		if (!(e instanceof OAuthError)) console.error('oauth failed', e);
		const text = e instanceof OAuthError ? e.message : 'Sign-in failed. Try again.';
		setFlash(cookies, { kind: 'error', text });
		redirect(303, back);
	}
	if (!outcome.ok) {
		setFlash(cookies, { kind: 'error', text: outcome.message });
		redirect(303, back);
	}
	if (outcome.linked) {
		setFlash(cookies, {
			kind: 'notice',
			text: `${PROVIDER_NAMES[params.provider]} is linked. You can sign in with it now.`
		});
		redirect(303, '/account');
	}
	redirect(303, next);
};
