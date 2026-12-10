/** Usernames for site accounts and contest logins, and the patterns that generate them. */

export const USERNAME_MAX = 32;

/** Lowercase, accents removed, spaces become dashes, anything else odd dropped. */
export function slugify(text: string): string {
	return text
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[\s_]+/g, '-')
		.replace(/[^a-z0-9.-]/g, '')
		.replace(/-{2,}/g, '-')
		.replace(/^[-.]+|[-.]+$/g, '');
}

/** Returns what's wrong with a username, or null. */
export function usernameProblem(name: string): string | null {
	if (name.length < 2) return 'Usernames need at least 2 characters.';
	if (name.length > USERNAME_MAX) return `Usernames can be at most ${USERNAME_MAX} characters.`;
	if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(name)) {
		return 'Use lowercase letters, numbers, dots and dashes, starting and ending with a letter or number.';
	}
	return null;
}

const PLACEHOLDER = /\{([a-z0-9_]+)\}/gi;

/** The placeholders a pattern uses, lowercased. */
export function placeholders(pattern: string): string[] {
	return [...pattern.matchAll(PLACEHOLDER)].map((m) => m[1].toLowerCase());
}

export type Row = Record<string, string>;

/**
 * Fill a pattern such as `{school}-{n}` once per row. `{n}` counts from `start`. Other
 * placeholders read the row's column of that name (case-insensitive). The result is slugified.
 */
export function fillPattern(pattern: string, rows: Row[], start = 1): string[] {
	return rows.map((row, i) => {
		const lower = Object.fromEntries(Object.entries(row).map(([k, v]) => [k.toLowerCase(), v]));
		const filled = pattern.replace(PLACEHOLDER, (_, key: string) => {
			const k = key.toLowerCase();
			return k === 'n' ? String(start + i) : slugify(lower[k] ?? '');
		});
		return slugify(filled);
	});
}

export type Checked = { username: string; problem: string | null };

/** Flags bad usernames, ones used twice in the list, and ones already taken. */
export function checkUsernames(names: string[], taken: Iterable<string>): Checked[] {
	const existing = new Set(taken);
	const counts = new Map<string, number>();
	for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
	return names.map((username) => ({
		username,
		problem:
			usernameProblem(username) ??
			(existing.has(username)
				? 'Already taken in this contest.'
				: (counts.get(username) ?? 0) > 1
					? 'Appears more than once.'
					: null)
	}));
}
