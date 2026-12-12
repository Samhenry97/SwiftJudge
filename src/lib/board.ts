/**
 * Scoreboard shapes sent to browsers (PLAN.md section 9). The server builds them in
 * `src/lib/server/scoring.ts` and masks names before they leave. Safe to import in the browser.
 */
import type { ClockState } from './clock.ts';

export type BoardProblem = {
	id: string;
	letter: string;
	/** Place among all the contest's problems, which picks its colour (`#lib/letters.ts`). */
	index: number;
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
	/** Ranked after every official team, among themselves (PLAN.md section 9.6). */
	unofficial: boolean;
	/** Place among official teams, or among unofficial ones for an unofficial team. */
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
	/** While the reveal runs (PLAN.md section 9.2): the cell it showed last, for a highlight. */
	reveal?: { last: { teamId: string; problemId: string } | null };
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

/** One of a team's own submissions. The verdict is null until the team may see it. */
export type FeedSubmission = {
	id: string;
	problemId: string;
	state: 'queued' | 'judging' | 'done';
	/** Null while held for a judge. Teams see their own verdicts during the freeze. */
	verdict: string | null;
	afterContest: boolean;
	contestTimeMs: number | null;
	createdAt: number;
};

/** A clarification a team may see: its own questions, and answers sent to everyone. */
export type FeedClarification = {
	id: string;
	problemId: string | null;
	question: string;
	answer: string | null;
	public: boolean;
	/** Whether this team asked it. Public answers never say who asked. */
	mine: boolean;
	createdAt: number;
	answeredAt: number | null;
};

export type FeedAnnouncement = { id: string; body: string; at: number };

/** How a problem is going for everyone, as the public board shows it, so the freeze holds. */
export type ProblemStats = {
	/** Teams that solved it. */
	solved: number;
	/** Teams with a solve or a rejected attempt that counts. */
	tried: number;
};

/**
 * What the socket sends team pages, which don't show the board (PLAN.md section 8). Much smaller
 * than a board message, so 300 teams with the problem page open cost little.
 */
export type FeedMessage = {
	type: 'feed';
	clock: ClockState;
	announcements: FeedAnnouncement[];
	/** By problem ID. Problems nobody has tried are left out. */
	stats: Record<string, ProblemStats>;
	team?: {
		id: string;
		/** This team's extension (section 10), which moves only its own end. */
		extensionMs: number;
		submissions: FeedSubmission[];
		clarifications: FeedClarification[];
	};
	/** Staff get a count, and `clarifications` changes whenever one is asked or answered. */
	staff?: {
		openClarifications: number;
		clarifications: string;
		/** Submissions held for a judge, newest first. */
		held: StaffItem[];
		/** Clarifications nobody has answered, newest first. */
		open: { id: string; problemId: string | null; at: number }[];
		/** Submissions that ended in Judging Error, newest first. */
		errors: StaffItem[];
		/** Trouble with judging, from the room. Missing on the first page load. */
		alerts?: StaffAlerts;
	};
};

export type StaffItem = { id: string; problemId: string; at: number };

/**
 * Judging trouble staff should hear about (PLAN.md section 8.1). `backlogSince` is when the
 * oldest submission still waiting for a judge was queued, once it has waited too long.
 * `refusedAt` is when the site's judge cap last turned one of this contest's judges away.
 */
export type StaffAlerts = { backlogSince: number | null; refusedAt: number | null };

/**
 * Sent to a team's sockets the moment one of its submissions is judged, ahead of the next full
 * feed, so the verdict never waits for the boards to rebuild.
 */
export type SubmissionMessage = { type: 'submission'; submission: FeedSubmission };

/**
 * A submission as its team sees it. A held verdict looks exactly like one still being judged,
 * since "held" alone would hint at the verdict (only Presentation Error is held by default).
 */
export function asTeamSees<
	S extends { state: FeedSubmission['state']; verdict: string | null; published: boolean }
>(s: S): Omit<S, 'published'> {
	const { published, ...rest } = s;
	if (s.state !== 'done') return { ...rest, verdict: null };
	return published ? rest : { ...rest, state: 'judging', verdict: null };
}

/** Solves and tries for each problem on a board, counting official teams only. */
export function problemStats(board: Board): Record<string, ProblemStats> {
	const out: Record<string, ProblemStats> = {};
	for (const row of board.rows) {
		if (row.unofficial) continue;
		for (const [id, cell] of Object.entries(row.cells)) {
			if (!cell.solved && !cell.attempts) continue;
			const s = (out[id] ??= { solved: 0, tried: 0 });
			s.tried++;
			if (cell.solved) s.solved++;
		}
	}
	return out;
}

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
