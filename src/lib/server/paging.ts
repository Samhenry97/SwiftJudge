/**
 * Numbered pages for long lists. A list reads its page from a URL parameter, fetches one page
 * with `limit` and `offset`, and counts the whole list so the pager can show how many pages
 * there are. A page past the end redirects to the last one.
 */
import { redirect } from '@sveltejs/kit';

export const PER_PAGE = 50;

export type Paging = { page: number; perPage: number };
export type Paged<T> = { rows: T[]; total: number };

/** The page a URL asks for, counting from 1. */
export function pageFrom(url: URL, param = 'page', perPage = PER_PAGE): Paging {
	const n = Number(url.searchParams.get(param));
	return { page: Number.isInteger(n) && n > 1 ? Math.min(n, 100_000) : 1, perPage };
}

export const offsetOf = (p: Paging) => (p.page - 1) * p.perPage;

/** What the page needs for its pager. Redirects when the page is past the end of the list. */
export function pager(url: URL, p: Paging, total: number, param = 'page') {
	const pages = Math.max(1, Math.ceil(total / p.perPage));
	if (p.page > pages) {
		const u = new URL(url);
		if (pages > 1) u.searchParams.set(param, String(pages));
		else u.searchParams.delete(param);
		redirect(303, u.pathname + u.search);
	}
	return { page: p.page, pages, total, param };
}
