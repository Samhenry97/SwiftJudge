import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { accounts } from '#lib/server/db/schema.ts';
import { afterSignIn } from '#lib/server/accounts.ts';
import { peekToken, useToken } from '#lib/server/email.ts';
import { setFlash } from '#lib/server/flash.ts';
import { field } from '#lib/server/forms.ts';
import { hashPassword, passwordProblem } from '#lib/server/password.ts';
import { endAccountSessions, endSession, startSession } from '#lib/server/session.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const row = await peekToken(locals.db, params.token, 'reset');
	return { valid: row !== null };
};

export const actions: Actions = {
	default: async ({ locals, params, cookies, request }) => {
		const db = locals.db;
		const form = await request.formData();
		const password = field(form, 'password', 200);
		const row = await peekToken(db, params.token, 'reset');
		if (!row) return fail(400, { message: 'This link has expired or was already used.' });
		const [account] = await db
			.select()
			.from(accounts)
			.where(eq(accounts.id, row.accountId))
			.limit(1);
		if (!account) return fail(400, { message: 'This link has expired or was already used.' });
		const problem = passwordProblem(password, account.username, account.email ?? '');
		if (problem) return fail(400, { message: problem });

		if (!(await useToken(db, params.token, 'reset'))) {
			return fail(400, { message: 'This link has expired or was already used.' });
		}
		await db
			.update(accounts)
			.set({
				passwordHash: await hashPassword(password),
				// The link reached this address, so it's confirmed.
				...(account.email === row.email && !account.emailVerifiedAt
					? { emailVerifiedAt: Date.now() }
					: {})
			})
			.where(eq(accounts.id, account.id));
		await endAccountSessions(db, account.id);
		if (locals.viewer) await endSession(db, cookies, locals.viewer.sessionHash);
		await startSession(db, cookies, { accountId: account.id }, request.headers.get('user-agent'));
		await afterSignIn(db, account.id);
		setFlash(cookies, {
			kind: 'notice',
			text: 'Password changed. Every other device was signed out.'
		});
		redirect(303, '/');
	}
};
