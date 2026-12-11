import { eq } from 'drizzle-orm';
import { fail } from '@sveltejs/kit';
import { dev } from '$app/env';
import { listArchive, SORTS, type ArchiveFilters, type Sort } from '#lib/server/archive.ts';
import { accounts, PROBLEM_KINDS, tags, type ProblemKind } from '#lib/server/db/schema.ts';
import { asc } from 'drizzle-orm';
import { pageFrom, pager } from '#lib/server/paging.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Signed-out visitors keep the tags switch in a cookie. */
const TAGS_COOKIE = 'sj_tags';

async function showTags(event: RequestEvent | Parameters<PageServerLoad>[0]): Promise<boolean> {
	const v = event.locals.viewer;
	if (v?.kind === 'account') {
		const [a] = await event.locals.db
			.select({ showTags: accounts.showTags })
			.from(accounts)
			.where(eq(accounts.id, v.account.id));
		return !!a?.showTags;
	}
	return event.cookies.get(TAGS_COOKIE) === '1';
}

const pick = <T extends string>(list: readonly T[], v: string | null) =>
	list.includes(v as T) ? (v as T) : undefined;

export const load: PageServerLoad = async (event) => {
	const db = event.locals.db;
	const v = event.locals.viewer;
	const accountId = v?.kind === 'account' ? v.account.id : null;
	const p = event.url.searchParams;
	const difficulty = Number(p.get('difficulty'));
	const filters: ArchiveFilters = {
		q: p.get('q')?.slice(0, 200) ?? '',
		tag: p.get('tag')?.slice(0, 100) || undefined,
		difficulty:
			Number.isInteger(difficulty) && difficulty >= 1 && difficulty <= 5 ? difficulty : undefined,
		kind: pick(PROBLEM_KINDS, p.get('kind')) as ProblemKind | undefined,
		hideSolved: !!accountId && p.get('unsolved') === '1',
		sort: (pick(SORTS, p.get('sort')) as Sort | undefined) ?? 'title',
		flip: p.get('dir') === 'flip'
	};
	const withTags = await showTags(event);
	const paging = pageFrom(event.url);
	const [list, tagList] = await Promise.all([
		listArchive(db, accountId, filters, withTags, paging),
		withTags
			? db.select({ slug: tags.slug, name: tags.name }).from(tags).orderBy(asc(tags.name))
			: Promise.resolve([])
	]);
	return {
		problems: list.rows,
		pager: pager(event.url, paging, list.total),
		filters,
		showTags: withTags,
		signedIn: !!accountId,
		tags: tagList
	};
};

export const actions: Actions = {
	tags: async (event) => {
		const on = (await event.request.formData()).get('on') === '1';
		const v = event.locals.viewer;
		if (v?.kind === 'account') {
			await event.locals.db
				.update(accounts)
				.set({ showTags: on })
				.where(eq(accounts.id, v.account.id));
		} else if (v) {
			return fail(403, { error: 'Contest logins have no practice archive.' });
		} else {
			event.cookies.set(TAGS_COOKIE, on ? '1' : '0', {
				path: '/practice',
				httpOnly: true,
				secure: !dev,
				sameSite: 'lax',
				maxAge: 365 * 86_400
			});
		}
		return {};
	}
};
