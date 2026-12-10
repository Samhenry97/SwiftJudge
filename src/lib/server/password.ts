/**
 * Password hashing (PBKDF2-SHA256 through WebCrypto), the site account password rules, and
 * generated contest login passwords.
 */
import commonList from './data/common-passwords.txt?raw';
import { WORDS } from './data/words.ts';

/** The most Workers allow for PBKDF2. */
const ITERATIONS = 100_000;
const enc = new TextEncoder();

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string): Uint8Array<ArrayBuffer> =>
	Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
	const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
		'deriveBits'
	]);
	const bits = await crypto.subtle.deriveBits(
		{ name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
		key,
		256
	);
	return new Uint8Array(bits);
}

/** Stored as `pbkdf2$<iterations>$<salt>$<hash>`, both base64. */
export async function hashPassword(password: string): Promise<string> {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const hash = await derive(password, salt, ITERATIONS);
	return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
	const [scheme, iter, salt, hash] = stored.split('$');
	if (scheme !== 'pbkdf2' || !iter || !salt || !hash) return false;
	const expected = unb64(hash);
	const actual = await derive(password, unb64(salt), Number(iter));
	if (actual.length !== expected.length) return false;
	let diff = 0;
	for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
	return diff === 0;
}

/**
 * A hash of a password nobody has, so a sign-in for a username that doesn't exist takes as long
 * as one that does.
 */
let dummy: Promise<string> | undefined;
export const dummyHash = () => (dummy ??= hashPassword(crypto.randomUUID()));

let common: Set<string> | undefined;

/** The site account password rules. Returns what's wrong, or null. */
export function passwordProblem(password: string, username = '', email = ''): string | null {
	if (password.length < 10) return 'Use at least 10 characters.';
	if (password.length > 200) return 'Use at most 200 characters.';
	const lower = password.toLowerCase();
	common ??= new Set(commonList.split('\n'));
	if (common.has(lower)) return 'That password is too common. Pick another.';
	if ((username && lower === username.toLowerCase()) || (email && lower === email.toLowerCase())) {
		return "Don't use your username or email as your password.";
	}
	return null;
}

/** Three random words joined by dashes, for example `maple-river-stone`. */
export function generatePassword(): string {
	const picks = crypto.getRandomValues(new Uint32Array(3));
	return [...picks].map((n) => WORDS[n % WORDS.length]).join('-');
}
