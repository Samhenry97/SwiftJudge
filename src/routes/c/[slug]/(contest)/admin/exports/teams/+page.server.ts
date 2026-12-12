import { standingsBoard, teamSubmissions, triesOf } from '#lib/server/exports.ts';
import { exportOptions } from '../options.ts';
import type { PageServerLoad } from './$types';

/**
 * Results for coaches (PLAN.md section 14): one page per team with its place, each problem, and
 * every submission it sent. Real names, since coaches get their own team's page.
 */
export const load: PageServerLoad = async (event) => {
	const o = await exportOptions(event);
	const board = standingsBoard(o.standings, o.divisionId, false);
	const subs = await teamSubmissions(event.locals.db, o.contest.id);
	const letters = new Map(board.problems.map((p) => [p.id, p.letter]));
	const byTeam = new Map<string, typeof subs>();
	for (const s of subs) byTeam.set(s.teamId, [...(byTeam.get(s.teamId) ?? []), s]);
	const official = board.rows.filter((r) => !r.unofficial).length;
	return {
		division: o.division,
		points: board.points,
		permanent: board.permanent,
		teams: board.rows.map((r) => {
			const t = o.standings.teams.get(r.teamId);
			return {
				id: r.teamId,
				name: r.name,
				affiliation: r.affiliation,
				seat: t?.seat ?? null,
				unofficial: r.unofficial,
				rank: r.rank,
				of: official,
				solved: r.solved,
				score: r.score,
				penalty: r.penalty,
				problems: board.problems.map((p) => {
					const c = r.cells[p.id];
					return {
						letter: p.letter,
						solved: !!c?.solved,
						minutes: c?.minutes ?? null,
						tries: triesOf(c),
						first: !!c?.first
					};
				}),
				submissions: (byTeam.get(r.teamId) ?? [])
					.filter((s) => letters.has(s.problemId))
					.map((s) => ({
						id: s.id,
						letter: letters.get(s.problemId)!,
						language: s.language,
						verdict: s.verdict,
						contestTimeMs: s.contestTimeMs,
						afterContest: s.afterContest,
						createdAt: s.createdAt
					}))
			};
		})
	};
};
