/**
 * Scoreboard shapes sent to browsers (PLAN.md section 9). The server builds them in
 * `src/lib/server/scoring.ts` and masks names before they leave. Safe to import in the browser.
 */
import type { ClockState } from './clock.ts';

export type BoardProblem = {
	id: string;
	letter: string;
	/** Balloon colour, #rrggbb. */
	color: string | null;
	/** Division IDs that get it, or null for all. */
	divisions: string[] | null;
};

export type Cell = {
	solved: boolean;
	/** Rejected attempts that count: before the solve, or all of them if unsolved. */
	attempts: number;
	/** Submissions with no verdict on this board yet: judging, held, or in the freeze. */
	pending: number;
	/** Contest minutes at the solve. Null if unsolved, or in a permanent contest. */
	minutes: number | null;
	first: boolean;
	firstInDivision: boolean;
};

export type BoardRow = {
	teamId: string;
	/** The alias when names are masked. */
	name: string;
	affiliation: string | null;
	divisionId: string | null;
	rank: number;
	divisionRank: number;
	solved: number;
	/** Sum of points. Equals `solved` unless problems have their own points. */
	score: number;
	/** Penalty minutes, or rejected attempts in a permanent contest. */
	penalty: number;
	/** Only cells with any submissions. */
	cells: Record<string, Cell>;
};

export type Board = {
	problems: BoardProblem[];
	divisions: { id: string; name: string }[];
	rows: BoardRow[];
	/** Whether any problem has points other than 1, so the board shows a score column. */
	points: boolean;
	permanent: boolean;
	/** True when this board hides results from the freeze on. */
	frozen: boolean;
};

/** What the live socket sends. */
export type LiveMessage = {
	type: 'board';
	board: Board;
	clock: ClockState;
	/** Only for staff: the board without the freeze, with real names. */
	judgeBoard?: Board;
	/** Only for a team: its own row's team ID and real name, which masked boards leave out. */
	self?: { teamId: string; name: string };
};

/** Rows for one division, with that division's ranks. Null shows everyone. */
export function rowsFor(board: Board, divisionId: string | null): BoardRow[] {
	if (!divisionId) return board.rows;
	return board.rows.filter((r) => r.divisionId === divisionId);
}

/** Problems a division gets. */
export const problemsFor = (board: Board, divisionId: string | null) =>
	divisionId
		? board.problems.filter((p) => !p.divisions || p.divisions.includes(divisionId))
		: board.problems;
