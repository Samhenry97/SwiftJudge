import { fail } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { loadContest } from '#lib/server/auth.ts';
import { activityRow } from '#lib/server/activity.ts';
import { actorOf } from '#lib/server/judging/review.ts';
import { field } from '#lib/server/forms.ts';
import { contests } from '#lib/server/db/schema.ts';
import {
	coverHash,
	latestLocks,
	lockProblemset,
	problemsetParts,
	staleness
} from '#lib/server/problemset.ts';
import {
	addSponsor,
	listSponsors,
	logoUrl,
	moveSponsor,
	removeSponsor,
	updateSponsor
} from '#lib/server/sponsors.ts';
import { COVER_LIMITS, coverOf } from '#lib/cover.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	const db = event.locals.db;
	const [parts, locks, list] = await Promise.all([
		problemsetParts(db, contest.id),
		latestLocks(db, contest.id),
		listSponsors(db, contest.id)
	]);
	const hash = await coverHash(contest, list);
	return {
		cover: coverOf(contest.cover),
		sponsors: list.map((s) => ({
			id: s.id,
			name: s.name,
			url: s.url,
			logo: logoUrl(s.logoKey),
			large: s.large
		})),
		parts: parts.map((p) => {
			const lock = locks.get(p.divisionId);
			return {
				divisionId: p.divisionId,
				name: p.name,
				letters: p.problems.map((x) => x.letter),
				lock: lock
					? {
							id: lock.id,
							at: lock.lockedAt,
							by: lock.lockedByName,
							size: lock.pdfSize,
							stale: [
								...staleness(lock.versions, p.problems),
								...(lock.coverHash !== hash ? ['the cover changed'] : [])
							]
						}
					: null
			};
		})
	};
};

const manage = (event: RequestEvent) => loadContest(event, event.params.slug, 'manage');

const sponsorInput = (form: FormData) => ({
	name: field(form, 'name', 100),
	url: field(form, 'url', 500),
	large: form.get('large') === 'on'
});

const logoOf = (form: FormData) => {
	const f = form.get('logo');
	return f instanceof File && f.size > 0 ? f : null;
};

export const actions: Actions = {
	lock: async (event) => {
		const { contest } = await manage(event);
		const db = event.locals.db;
		const divisionId = field(await event.request.formData(), 'division', 40) || null;
		const part = (await problemsetParts(db, contest.id)).find((p) => p.divisionId === divisionId);
		if (!part) return fail(404, { error: 'No such division.' });
		const by = actorOf(event.locals.viewer!);
		const r = await lockProblemset(db, env, contest, part, by);
		if (!r.ok) return fail(502, { error: r.error });
		await activityRow(db, event.locals.viewer, {
			contestId: contest.id,
			action: 'problemset.locked',
			target: part.name,
			details: { letters: part.problems.map((p) => `${p.letter}@${p.version}`) }
		});
		return { done: `Locked${part.name ? ` the ${part.name} problemset` : ''}. The PDF is ready.` };
	},

	cover: async (event) => {
		const { contest } = await manage(event);
		const form = await event.request.formData();
		const cover = {
			show: form.get('show') === 'on',
			subtitle: field(form, 'subtitle', COVER_LIMITS.subtitle).trim(),
			instructions: field(form, 'instructions', COVER_LIMITS.instructions).trim(),
			banner: field(form, 'banner', COVER_LIMITS.banner).trim(),
			doubleSided: form.get('doubleSided') === 'on'
		};
		await event.locals.db.update(contests).set({ cover }).where(eq(contests.id, contest.id));
		await activityRow(event.locals.db, event.locals.viewer, {
			contestId: contest.id,
			action: 'problemset.cover_changed'
		});
		return { done: 'Saved the cover.' };
	},

	addSponsor: async (event) => {
		const { contest } = await manage(event);
		const form = await event.request.formData();
		const input = sponsorInput(form);
		const r = await addSponsor(event.locals.db, env.FILES, contest.id, input, logoOf(form));
		if ('error' in r) return fail(400, { error: r.error, sponsorForm: 'new' });
		await activityRow(event.locals.db, event.locals.viewer, {
			contestId: contest.id,
			action: 'sponsor.added',
			target: input.name.trim()
		});
		return { done: `Added ${input.name.trim()}.` };
	},

	updateSponsor: async (event) => {
		const { contest } = await manage(event);
		const form = await event.request.formData();
		const id = field(form, 'id', 40);
		const r = await updateSponsor(
			event.locals.db,
			env.FILES,
			contest.id,
			id,
			sponsorInput(form),
			logoOf(form)
		);
		if ('error' in r) return fail(400, { error: r.error, sponsorForm: id });
		await activityRow(event.locals.db, event.locals.viewer, {
			contestId: contest.id,
			action: 'sponsor.changed',
			target: r.name
		});
		return { done: `Saved ${r.name}.` };
	},

	removeSponsor: async (event) => {
		const { contest } = await manage(event);
		const id = field(await event.request.formData(), 'id', 40);
		const name = await removeSponsor(event.locals.db, env.FILES, contest.id, id);
		if (name === null) return fail(404, { error: 'That sponsor is already gone.' });
		await activityRow(event.locals.db, event.locals.viewer, {
			contestId: contest.id,
			action: 'sponsor.removed',
			target: name
		});
		return { done: `Removed ${name}.` };
	},

	moveSponsor: async (event) => {
		const { contest } = await manage(event);
		const form = await event.request.formData();
		const by = field(form, 'by', 2) === '-1' ? -1 : 1;
		await moveSponsor(event.locals.db, contest.id, field(form, 'id', 40), by);
		return {};
	}
};
