import { fail } from '@sveltejs/kit';
import { asc, eq, sql } from 'drizzle-orm';
import { loadContest } from '#lib/server/auth.ts';
import {
	claimBalloon,
	deliverBalloon,
	listBalloons,
	releaseBalloon,
	returnBalloon,
	type BalloonRow
} from '#lib/server/balloons.ts';
import { actorOf } from '#lib/server/judging/review.ts';
import { contestProblems } from '#lib/server/db/schema.ts';
import { field } from '#lib/server/forms.ts';
import { resolveSettings, SYSTEM_DEFAULTS } from '#lib/settings.ts';
import type { RequestEvent } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

const ROLES = ['runner', 'judge', 'contest_admin'] as const;

/**
 * Balloons for runners (PLAN.md section 11). Runners see aliases and seats only when names are
 * masked. Judges and admins also see the real name.
 */
export const load: PageServerLoad = async (event) => {
	const { contest, access } = await loadContest(event, event.params.slug, [...ROLES]);
	const db = event.locals.db;
	const [{ open, done }, letters] = await Promise.all([
		listBalloons(db, contest.id),
		db
			.select({ problemId: contestProblems.problemId })
			.from(contestProblems)
			.where(eq(contestProblems.contestId, contest.id))
			.orderBy(sql`length(${contestProblems.letter})`, asc(contestProblems.letter))
	]);
	const index = new Map(letters.map((l, i) => [l.problemId, i]));
	const settings = resolveSettings(SYSTEM_DEFAULTS, contest.settings, null);
	const masked = settings.maskNames && contest.namesShownAt === null;
	const realNames = !masked || access.siteAdmin || access.role !== 'runner';
	const me = actorOf(event.locals.viewer!).id;
	const shape = (b: BalloonRow) => ({
		id: b.id,
		team: masked ? (b.alias ?? 'Team') : b.teamName,
		realName: masked && realNames ? b.teamName : null,
		seat: b.seat,
		letter: b.letter,
		index: index.get(b.problemId) ?? 0,
		firstSolve: b.firstSolve,
		claimedByName: b.claimedByName,
		mine: b.claimedBy === me,
		claimed: b.claimedBy !== null,
		deliveredAt: b.deliveredAt,
		revoked: b.revokedAt !== null,
		createdAt: b.createdAt
	});
	return {
		toTakeBack: open.filter((b) => b.revokedAt !== null).map(shape),
		waiting: open.filter((b) => b.revokedAt === null).map(shape),
		delivered: done.map(shape),
		duringFreeze: settings.balloonsDuringFreeze
	};
};

async function act(
	event: RequestEvent<{ slug: string }>,
	run: (
		db: App.Locals['db'],
		contestId: string,
		id: string
	) => Promise<{ ok: boolean; error?: string }>
) {
	const { contest } = await loadContest(event, event.params.slug, [...ROLES]);
	const id = field(await event.request.formData(), 'id', 40);
	const r = await run(event.locals.db, contest.id, id);
	return r.ok ? { error: '' } : fail(409, { error: r.error ?? '' });
}

export const actions: Actions = {
	claim: (event) => act(event, (db, c, id) => claimBalloon(db, c, id, event.locals.viewer!)),
	release: (event) => act(event, (db, c, id) => releaseBalloon(db, c, id, event.locals.viewer!)),
	deliver: (event) => act(event, (db, c, id) => deliverBalloon(db, c, id, event.locals.viewer!)),
	takenBack: (event) => act(event, (db, c, id) => returnBalloon(db, c, id))
};
