/** Random IDs and tokens. */

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A ULID: 48 bits of time, then 80 random bits, in Crockford base 32. Sorts by creation time. */
export function ulid(time = Date.now()): string {
	let out = '';
	let t = time;
	for (let i = 0; i < 10; i++) {
		out = CROCKFORD[t % 32] + out;
		t = Math.floor(t / 32);
	}
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	for (let i = 0; i < 16; i++) out += CROCKFORD[bytes[i] % 32];
	return out;
}

const toBase64Url = (bytes: Uint8Array) =>
	btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '');

/** A random URL-safe token with 256 bits of entropy. */
export const randomToken = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)));

/** SHA-256 as hex. Tokens are stored only as this hash. */
export async function sha256Hex(data: string | Uint8Array<ArrayBuffer>): Promise<string> {
	const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
