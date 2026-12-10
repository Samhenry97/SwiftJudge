import { env } from 'cloudflare:workers';
import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { accounts } from '#lib/server/db/schema.ts';
import { isEmail, normalizeEmail } from '#lib/server/accounts.ts';
import { sendResetEmail } from '#lib/server/email.ts';
import { field } from '#lib/server/forms.ts';
import { allowed, clientIp } from '#lib/server/limits.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	/** Says the same thing whether or not an account uses the email. */
	default: async (event) => {
		const { request, locals, url } = event;
		const email = normalizeEmail(field(await request.formData(), 'email', 254));
		if (!isEmail(email)) return fail(400, { email, message: 'Enter a valid email address.' });
		if (!(await allowed(env.EMAIL_LIMIT, clientIp(event)))) {
			return fail(429, {
				email,
				message: 'Too many emails from here. Wait a minute and try again.'
			});
		}
		const [account] = await locals.db
			.select({ id: accounts.id })
			.from(accounts)
			.where(eq(accounts.email, email))
			.limit(1);
		if (account) await sendResetEmail(locals.db, url.origin, account.id, email);
		return { sent: email };
	}
};
