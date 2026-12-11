import { page } from '$app/state';
import { FILTERS_COOKIE, parseFilters, updateFilters, type SavedFilters } from '#lib/filters.ts';

export function readSaved(): SavedFilters {
	if (typeof document === 'undefined') return {};
	const raw = document.cookie
		.split('; ')
		.find((c) => c.startsWith(`${FILTERS_COOKIE}=`))
		?.slice(FILTERS_COOKIE.length + 1);
	return parseFilters(raw ? decodeURIComponent(raw) : undefined);
}

function save(key: string, value: string) {
	const saved = readSaved();
	if ((saved[key] ?? '') === value) return;
	const next = updateFilters(saved, key, value);
	const secure = location.protocol === 'https:' ? '; Secure' : '';
	document.cookie =
		`${FILTERS_COOKIE}=${encodeURIComponent(JSON.stringify(next))}` +
		`; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

/**
 * Remembers a list's sorts and filters, which live in the URL. When the page opens with no query
 * string, the server (or the root layout, for in-app links) sends it to the saved one before it
 * loads. Params in `skip` (search text, paging) are never saved. Call from a component's script.
 */
export function rememberFilters(skip: string[] = []) {
	const ignored = new Set(['page', 'before', ...skip]);
	$effect(() => {
		const params = new URLSearchParams(page.url.search);
		for (const k of [...params.keys()]) if (ignored.has(k)) params.delete(k);
		save(page.url.pathname, params.toString());
	});
}

/**
 * A remembered value for a filter that doesn't live in the URL. Pass the saved value the page's
 * server load read with `savedValue`, so the first render already uses it.
 */
export function remembered<T extends string>(key: string, initial: T) {
	let value = $state(initial);
	return {
		get value() {
			return value;
		},
		set value(next: T) {
			value = next;
			save(key, next);
		}
	};
}
