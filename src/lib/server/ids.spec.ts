import { describe, expect, it } from 'vitest';
import { randomToken, sha256Hex, ulid } from './ids.ts';

describe('ulid', () => {
	it('is 26 Crockford characters and sorts by time', () => {
		const a = ulid(1_000);
		const b = ulid(2_000);
		expect(a).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
		expect(a < b).toBe(true);
	});
});

describe('tokens', () => {
	it('are URL safe and different every time', () => {
		const t = randomToken();
		expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(randomToken()).not.toBe(t);
	});

	it('hash to hex', async () => {
		expect(await sha256Hex('abc')).toBe(
			'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
		);
	});
});
