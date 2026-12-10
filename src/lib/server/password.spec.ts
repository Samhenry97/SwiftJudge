import { describe, expect, it } from 'vitest';
import { generatePassword, hashPassword, passwordProblem, verifyPassword } from './password.ts';
import { WORDS } from './data/words.ts';

describe('hashing', () => {
	it('verifies the right password and rejects others', async () => {
		const stored = await hashPassword('maple-river-stone');
		expect(stored).toMatch(/^pbkdf2\$100000\$/);
		expect(await verifyPassword('maple-river-stone', stored)).toBe(true);
		expect(await verifyPassword('maple-river-stones', stored)).toBe(false);
		expect(await verifyPassword('x', 'garbage')).toBe(false);
	});

	it('salts every hash', async () => {
		expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
	});
});

describe('password rules', () => {
	it('wants 10 characters', () => {
		expect(passwordProblem('short')).toMatch(/10 characters/);
	});
	it('rejects common passwords in any case', () => {
		expect(passwordProblem('Password123')).toMatch(/too common/);
		expect(passwordProblem('qwertyuiop')).toMatch(/too common/);
	});
	it('rejects the username', () => {
		expect(passwordProblem('ada-lovelace', 'Ada-Lovelace')).toMatch(/username/);
	});
	it('accepts a decent one', () => {
		expect(passwordProblem('orbit-walnut-quiet-7')).toBeNull();
	});
});

describe('generated passwords', () => {
	it('are three known words', () => {
		const parts = generatePassword().split('-');
		expect(parts).toHaveLength(3);
		for (const p of parts) expect(WORDS).toContain(p);
	});
	it('come from a clean list', () => {
		expect(new Set(WORDS).size).toBe(WORDS.length);
		for (const w of WORDS) expect(w).toMatch(/^[a-z]{2,7}$/);
	});
});
