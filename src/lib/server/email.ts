/** Email through Cloudflare Email Sending (the EMAIL binding), from swiftjudge.com. */
import { env } from 'cloudflare:workers';
import { and, count, eq, gt, isNull } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { emailTokens } from './db/schema.ts';
import { randomToken, sha256Hex } from './ids.ts';

const HOUR = 3_600_000;
const LIFETIMES = { confirm: 48 * HOUR, reset: HOUR };
type Purpose = keyof typeof LIFETIMES;

/**
 * Links sent to one account per hour, whatever IP asks. EMAIL_LIMIT counts per IP, so without
 * this, someone with many IPs could flood one person's inbox with resets.
 */
const PER_ACCOUNT_HOURLY = 3;

async function underAccountCap(db: Db, accountId: string) {
	const [row] = await db
		.select({ n: count() })
		.from(emailTokens)
		.where(and(eq(emailTokens.accountId, accountId), gt(emailTokens.createdAt, Date.now() - HOUR)));
	return (row?.n ?? 0) < PER_ACCOUNT_HOURLY;
}

export async function sendEmail(to: string, subject: string, text: string): Promise<boolean> {
	try {
		await env.EMAIL.send({ from: { name: 'SwiftJudge', email: env.MAIL_FROM }, to, subject, text });
		return true;
	} catch (e) {
		console.error('email failed', e);
		return false;
	}
}

async function createToken(db: Db, accountId: string, purpose: Purpose, email: string) {
	const token = randomToken();
	await db.insert(emailTokens).values({
		tokenHash: await sha256Hex(token),
		accountId,
		purpose,
		email,
		expiresAt: Date.now() + LIFETIMES[purpose]
	});
	return token;
}

/** Use a token once. Returns its row, or null if it's unknown, used or expired. */
export async function useToken(db: Db, token: string, purpose: Purpose) {
	const [row] = await db
		.update(emailTokens)
		.set({ usedAt: Date.now() })
		.where(
			and(
				eq(emailTokens.tokenHash, await sha256Hex(token)),
				eq(emailTokens.purpose, purpose),
				isNull(emailTokens.usedAt),
				gt(emailTokens.expiresAt, Date.now())
			)
		)
		.returning();
	return row ?? null;
}

/** Look at a token without using it, so a page can say whether the link still works. */
export async function peekToken(db: Db, token: string, purpose: Purpose) {
	const [row] = await db
		.select()
		.from(emailTokens)
		.where(
			and(
				eq(emailTokens.tokenHash, await sha256Hex(token)),
				eq(emailTokens.purpose, purpose),
				isNull(emailTokens.usedAt),
				gt(emailTokens.expiresAt, Date.now())
			)
		)
		.limit(1);
	return row ?? null;
}

/**
 * The send functions return false, without sending, once the account hits its hourly cap. The
 * pages say the same thing either way, so the cap doesn't show which emails have accounts.
 */
export async function sendConfirmEmail(db: Db, origin: string, accountId: string, email: string) {
	if (!(await underAccountCap(db, accountId))) return false;
	const token = await createToken(db, accountId, 'confirm', email);
	return sendEmail(
		email,
		'Confirm your SwiftJudge email',
		`Open this link to confirm your email and finish setting up your SwiftJudge account:

${origin}/confirm/${token}

The link works for 48 hours. If you didn't sign up, ignore this email.
`
	);
}

export async function sendResetEmail(db: Db, origin: string, accountId: string, email: string) {
	if (!(await underAccountCap(db, accountId))) return false;
	const token = await createToken(db, accountId, 'reset', email);
	return sendEmail(
		email,
		'Reset your SwiftJudge password',
		`Open this link to choose a new password:

${origin}/reset/${token}

The link works for one hour. If you didn't ask for this, ignore this email. Your password stays the same.
`
	);
}
