/**
 * Saved list filters, kept in one cookie so the server can apply them before it renders. Keys are
 * page paths (for filters that live in the URL) or plain names (for ones that don't). Values are
 * query strings or plain values.
 */
export const FILTERS_COOKIE = 'sj_filters';

/** Old entries drop off past this, so the cookie stays small. */
const MAX_ENTRIES = 30;

export type SavedFilters = Record<string, string>;

export function parseFilters(raw: string | undefined): SavedFilters {
	if (!raw) return {};
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
		const out: SavedFilters = {};
		for (const [k, v] of Object.entries(parsed)) if (typeof v === 'string') out[k] = v;
		return out;
	} catch {
		return {};
	}
}

/** Sets or clears one entry. The newest entry goes last, and the oldest fall off. */
export function updateFilters(saved: SavedFilters, key: string, value: string): SavedFilters {
	const next = { ...saved };
	delete next[key];
	if (value) next[key] = value;
	const keys = Object.keys(next);
	for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) delete next[k];
	return next;
}

/** Where a page with saved URL filters should go when it opens with none, or null. */
export function savedLocation(saved: SavedFilters, url: URL): string | null {
	if (url.search) return null;
	const query = saved[url.pathname];
	if (!query) return null;
	// Round-trip through URLSearchParams so a hand-edited cookie can only ever add a query string.
	const clean = new URLSearchParams(query).toString();
	return clean ? `${url.pathname}?${clean}` : null;
}

/** A saved plain value, if it's one of `allowed`. */
export function savedValue<T extends string>(
	saved: SavedFilters,
	key: string,
	initial: T,
	allowed: readonly T[]
): T {
	const value = saved[key] as T | undefined;
	return value && allowed.includes(value) ? value : initial;
}
