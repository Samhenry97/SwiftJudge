import { fail } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { and, count, eq, isNull } from 'drizzle-orm';
import { contestPauses, contests, submissions } from '#lib/server/db/schema.ts';
import { loadContest } from '#lib/server/auth.ts';
import { activityRow, type Action } from '#lib/server/activity.ts';
import { clockOf } from '#lib/server/clock.ts';
import { field } from '#lib/server/forms.ts';
import { ulid } from '#lib/server/ids.ts';
import { boardChanged } from '#lib/server/live-views.ts';
import { clockState } from '#lib/clock.ts';
import { resolveSettings, SYSTEM_DEFAULTS } from '#lib/settings.ts';
import type { RequestEvent } from '@sveltejs/kit';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Actions, PageServerLoad } from './$types';

const MIN = 60_000;
/** Contests run up to two weeks. */
const MAX_DURATION = 14 * 24 * 60 * MIN;

/** "5", "5:00" or "4:30" as hours, into milliseconds. Null if empty, NaN if junk. */
function hoursMinutes(v: string): number | null {
	const s = v.trim();
	if (!s) return null;
	const m = /^(\d{1,3})(?::([0-5]\d))?$/.exec(s);
	if (!m) return NaN;
	return (Number(m[1]) * 60 + Number(m[2] ?? 0)) * MIN;
}

export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	const clock = await clockOf(event.locals.db, contest);
	const settings = resolveSettings(SYSTEM_DEFAULTS, contest.settings, null);
	return {
		clock: clockState(clock, Date.now()),
		unfrozenAt: contest.unfrozenAt,
		revealing: contest.reveal !== null,
		namesShownAt: contest.namesShownAt,
		maskNames: settings.maskNames
	};
};

async function setup(event: RequestEvent<{ slug: string }>) {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	const db = event.locals.db;
	const now = Date.now();
	const clock = await clockOf(db, contest);
	return { contest, db, now, clock, state: clockState(clock, now), viewer: event.locals.viewer };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** Runs the writes with an activity row, then tells the room. */
async function commit(
	s: Setup,
	writes: BatchItem<'sqlite'>[],
	action: Action,
	details?: Record<string, unknown>
) {
	await s.db.batch([
		activityRow(s.db, s.viewer, { contestId: s.contest.id, action, details: details ?? null }),
		...writes
	]);
	await boardChanged(env, s.contest.id);
}

const setContest = (s: Setup, values: Partial<typeof contests.$inferInsert>) =>
	s.db.update(contests).set(values).where(eq(contests.id, s.contest.id));

export const actions: Actions = {
	schedule: async (event) => {
		const s = await setup(event);
		const form = await event.request.formData();
		const permanent = form.get('permanent') === 'on';
		if (permanent && s.contest.visibility !== 'open') {
			return fail(400, { error: 'Only open contests can run without a start time.' });
		}
		const startRaw = field(form, 'startsAt', 20).trim();
		const startsAt = permanent || !startRaw ? null : Number(startRaw);
		if (startsAt !== null && !Number.isSafeInteger(startsAt)) {
			return fail(400, { error: 'Pick a start date and time.' });
		}
		const durationMs = permanent ? null : hoursMinutes(field(form, 'duration', 10));
		if (Number.isNaN(durationMs) || (durationMs !== null && durationMs < MIN)) {
			return fail(400, { error: 'Write the length as hours and minutes, like 5:00.' });
		}
		if (durationMs !== null && durationMs > MAX_DURATION) {
			return fail(400, { error: 'Contests can run for up to two weeks.' });
		}
		if (startsAt !== null && durationMs === null) {
			return fail(400, { error: 'Set how long the contest runs.' });
		}
		const freezeBefore = permanent ? null : hoursMinutes(field(form, 'freeze', 10));
		if (Number.isNaN(freezeBefore)) {
			return fail(400, {
				error: 'Write the freeze as hours and minutes before the end, like 1:00.'
			});
		}
		if (freezeBefore !== null && durationMs !== null && freezeBefore >= durationMs) {
			return fail(400, { error: 'Freeze the board after the start, not before it.' });
		}
		const freezeAtMs =
			freezeBefore === null || durationMs === null ? null : durationMs - freezeBefore;

		// Contest times are stored on each submission, so the start can't move under them.
		if (startsAt !== s.clock.startsAt && s.state.phase !== 'before' && s.clock.startsAt !== null) {
			const [{ n }] = await s.db
				.select({ n: count() })
				.from(submissions)
				.where(eq(submissions.contestId, s.contest.id));
			if (n > 0) {
				return fail(400, {
					error: "Teams have submitted, so the start can't move. Pause or extend instead."
				});
			}
		}
		if (durationMs !== null && s.state.elapsedMs !== null && durationMs < s.state.elapsedMs) {
			return fail(400, { error: 'The contest has already run longer than that.' });
		}
		await commit(s, [setContest(s, { startsAt, durationMs, freezeAtMs })], 'clock.scheduled', {
			startsAt,
			durationMs,
			freezeAtMs
		});
		return { done: 'Saved.' };
	},

	startNow: async (event) => {
		const s = await setup(event);
		if (s.state.phase !== 'before' && s.clock.startsAt !== null) {
			return fail(400, { error: 'The contest has already started.' });
		}
		if (s.clock.durationMs === null) {
			return fail(400, { error: 'Set how long the contest runs first.' });
		}
		await commit(s, [setContest(s, { startsAt: s.now })], 'clock.started');
		return { done: 'Started.' };
	},

	pause: async (event) => {
		const s = await setup(event);
		if (s.state.phase !== 'running') return fail(400, { error: "The contest isn't running." });
		await commit(
			s,
			[
				s.db
					.insert(contestPauses)
					.values({ id: ulid(s.now), contestId: s.contest.id, pausedAt: s.now })
			],
			'clock.paused',
			{ at: s.state.elapsedMs }
		);
		return { done: 'Paused.' };
	},

	resume: async (event) => {
		const s = await setup(event);
		if (s.state.phase !== 'paused') return fail(400, { error: "The contest isn't paused." });
		await commit(
			s,
			[
				s.db
					.update(contestPauses)
					.set({ resumedAt: s.now })
					.where(and(eq(contestPauses.contestId, s.contest.id), isNull(contestPauses.resumedAt)))
			],
			'clock.resumed'
		);
		return { done: 'Resumed.' };
	},

	extend: async (event) => {
		const s = await setup(event);
		const minutes = Number(field(await event.request.formData(), 'minutes', 6));
		if (!Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60) {
			return fail(400, { error: 'Extend by 1 to 1440 minutes.' });
		}
		if (s.clock.durationMs === null) return fail(400, { error: 'This contest has no end.' });
		const durationMs = s.clock.durationMs + minutes * MIN;
		if (durationMs > MAX_DURATION)
			return fail(400, { error: 'Contests can run for up to two weeks.' });
		await commit(s, [setContest(s, { durationMs })], 'clock.extended', { minutes });
		return { done: `Added ${minutes} minute${minutes === 1 ? '' : 's'}.` };
	},

	unfreeze: async (event) => {
		const s = await setup(event);
		const on = (await event.request.formData()).get('on') === 'true';
		if (on === (s.contest.unfrozenAt !== null)) return fail(400, { error: 'Nothing to change.' });
		await commit(
			s,
			[setContest(s, { unfrozenAt: on ? s.now : null, reveal: null })],
			on ? 'board.unfrozen' : 'board.refrozen'
		);
		return { done: on ? 'Unfrozen.' : 'Frozen again.' };
	},

	names: async (event) => {
		const s = await setup(event);
		const on = (await event.request.formData()).get('on') === 'true';
		if (on === (s.contest.namesShownAt !== null)) return fail(400, { error: 'Nothing to change.' });
		await commit(
			s,
			[setContest(s, { namesShownAt: on ? s.now : null })],
			on ? 'board.names_shown' : 'board.names_hidden'
		);
		return { done: on ? 'Real names are showing.' : 'Names are hidden again.' };
	}
};
