import { fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { accounts } from '#lib/server/db/schema.ts';
import { afterSignIn } from '#lib/server/accounts.ts';
import { peekToken, useToken } from '#lib/server/email.ts';
import { setFlash } from '#lib/server/flash.ts';
import { endSession, startSession } from '#lib/server/session.ts';
import type { Actions, PageServerLoad } from './$types';

// The link opens a page with a button, so mail scanners that fetch links don't use it up.
export const load: PageServerLoad = async ({ locals, params }) => {
	const row = await peekToken(locals.db, params.token, 'confirm');
	return { valid: row !== null, email: row?.email ?? null };
};

export const actions: Actions = {
	default: async ({ locals, params, cookies, request }) => {
		const db = locals.db;
		const row = await useToken(db, params.token, 'confirm');
		if (!row) return fail(400, { message: 'This link has expired or was already used.' });
		await db
			.update(accounts)
			.set({ emailVerifiedAt: Date.now() })
			.where(and(eq(accounts.id, row.accountId), eq(accounts.email, row.email)));
		if (locals.viewer) await endSession(db, cookies, locals.viewer.sessionHash);
		await startSession(
			db,
			cookies,
			{ accountId: row.accountId },
			request.headers.get('user-agent')
		);
		await afterSignIn(db, row.accountId);
		setFlash(cookies, { kind: 'notice', text: 'Email confirmed. You’re signed in.' });
		redirect(303, '/');
	}
};
