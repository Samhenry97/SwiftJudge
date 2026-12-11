import { describe, expect, it } from 'vitest';
import { safeNext } from './oauth.ts';

describe('safeNext', () => {
	it('keeps paths on this site', () => {
		expect(safeNext('/c/spring?x=1#top')).toBe('/c/spring?x=1#top');
		expect(safeNext('/practice')).toBe('/practice');
	});
	it('refuses anything that leaves the site', () => {
		for (const bad of [
			'//evil.com',
			'/\\evil.com',
			'/\t/evil.com',
			'/\n/evil.com',
			'/\\/evil.com',
			'https://evil.com',
			'evil.com',
			'',
			null
		]) {
			expect(safeNext(bad), String(bad)).toBe('/');
		}
	});
});
