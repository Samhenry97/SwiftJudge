/**
 * ContestRoom: one per contest, plus one named "practice" (PLAN.md section 3).
 *
 * It holds the job queue and the leases in memory and hands jobs to JudgeSlots, which pull work.
 * D1 is the record: when the room wakes it rebuilds the queue from submissions and rejudge items,
 * so a restart loses nothing. One request runs at a time in a Durable Object, so two slots can
 * never take the same job.
 *
 * The practice room also runs staff test runs (testruns.ts). Those live only in this object's
 * storage and R2, never in D1, and are deleted after an hour.
 *
 * Contest rooms also hold the boards (board.ts) and the live sockets (PLAN.md section 9). Any
 * change to results, the clock or teams calls `changed`, which rebuilds the boards from D1 and
 * sends each socket what its viewer may see. Sockets use the hibernation API, so idle ones cost
 * almost nothing. A socket gets in with a one-use ticket from `ticket`, which the app issues
 * after checking the session (src/routes/c/[slug]/live, src/routes/a/[token]/live).
 */
import { DurableObject } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.ts';
import { contests, submissions } from '../db/schema.ts';
import { randomToken, ulid } from '../ids.ts';
import { resolveSettings, SYSTEM_DEFAULTS } from '../../settings.ts';
import type { JudgeResponse } from '../judging/protocol.ts';
import {
	isRunJob,
	JobQueue,
	PRIORITY,
	runJobKey,
	testJobKey as testRunJobKey,
	type Job
} from '../judging/queue.ts';
import type { RunResponse } from '../judging/protocol.ts';
import { runError, type RunJob, type RunOutcome } from '../judging/runs.ts';
import {
	finishRejudgeItem,
	finishSubmission,
	judgingError,
	loadQueue,
	markQueued,
	markTaken,
	storeResult,
	type Handout
} from '../judging/results.ts';
import {
	isExpired,
	MAX_OPEN_TEST_RUNS,
	summarize,
	TEST_RUN_TTL_MS,
	testRunJob,
	testRunKey,
	trimForStorage,
	type TestRun,
	type TestRunSpec,
	type TestRunSummary
} from '../judging/testruns.ts';
import {
	LEASE_MS,
	MAX_ATTEMPTS,
	PRACTICE_ROOM,
	parseSlotName,
	poolsFor,
	practicePools,
	rateLimitWait,
	shouldWarm,
	slotName,
	warmFor,
	type Lane,
	type Pools
} from '../judging/rules.ts';
import { fleetStub, slotStub } from '../judging/stubs.ts';
import {
	buildBoards,
	feedFor,
	messageFor,
	nextRevealCell,
	outgoing,
	type BoardState,
	type View
} from '../board.ts';
import { balloonSolves, solvesKey, syncBalloons } from '../balloons.ts';
import {
	asTeamSees,
	type FeedMessage,
	type LiveMessage,
	type StaffAlerts,
	type SubmissionMessage
} from '../../board.ts';
import type { ClockInput } from '../../clock.ts';
import type { JudgeProgress, ProgressMessage } from '../../progress.ts';
import { loadPauses } from '../clock.ts';

const MINUTE = 60_000;
/** Changes within this long of each other go out in one broadcast. */
const BROADCAST_MS = 1000;
const TICKET_MS = MINUTE;
/**
 * Sockets keep the view they opened with, so they're renewed every 10 to 20 minutes: a broadcast
 * closes an expired socket, and the browser asks for a fresh ticket, which checks the session
 * again. A judge removed from the contest stops getting the judge board soon after.
 */
const SOCKET_MIN_MS = 10 * MINUTE;
const SOCKET_SPREAD_MS = 10 * MINUTE;
/** Close code for "renew your ticket". The browser reconnects. */
const RENEW = 4001;
/** How long a page waits for a run before giving up. */
const RUN_WAIT_MS = 2 * MINUTE;
/** Staff hear about it once a submission has waited this long for a judge (section 8.1). */
const BACKLOG_MS = 30_000;

type PendingRun = { job: RunJob; done: (r: RunOutcome) => void };

type ContestTimes = ClockInput & { state: string };
type Ticket = { view: View; expires: number };
/** What each socket carries. Sockets from before renewals carry the bare view. */
type Attachment = { view: View; until: number };

function attachment(ws: WebSocket): Attachment | null {
	const a = ws.deserializeAttachment() as Attachment | View | null;
	if (!a) return null;
	return 'kind' in a ? { view: a, until: 0 } : a;
}

export class ContestRoom extends DurableObject<Env> {
	private queue = new JobQueue();
	private loading: Promise<void> | null = null;
	private room = '';
	private pools: Pools = { judge: 0, box: 0 };
	/** How many of each pool stay up while idle, during the warm window. */
	private warm: Pools = { judge: 0, box: 0 };
	private warmLeadMs = 5 * MINUTE;
	/** Practice reads its pool from JudgeFleet, at most this often. */
	private practiceReadAt = 0;
	private contest: ContestTimes | null = null;
	/** Slots that are pulling work now. A slot leaves when it asks and gets nothing. */
	private active = new Set<string>();
	/** Runs waiting or running, by job key. Lost if the room restarts, and the page says so. */
	private runs = new Map<string, PendingRun>();
	/** Recent run times per team or account and kind, for rate limits (PLAN.md section 13). */
	private recent = new Map<string, number[]>();
	/** The boards, built on first use and after every change. Lost on hibernation, rebuilt. */
	private boards: BoardState | null = null;
	private broadcastTimer: ReturnType<typeof setTimeout> | null = null;
	/** What each view was last sent, so unchanged boards aren't sent again. */
	private lastSent = new Map<string, string>();
	/**
	 * Live judging progress, by submission or test run ID. Memory only: after a restart, pages
	 * show plain "Judging" until the next report.
	 */
	private live = new Map<string, JudgeProgress>();
	/** When the site's judge cap last turned this contest's judge away. Memory only. */
	private refusedAt: number | null = null;
	/** The backlog staff were last told about, so the alarm only broadcasts when it changes. */
	private backlogSent: number | null = null;
	/** The solves balloons were last synced to, so unchanged boards skip the write. */
	private balloonsSynced: string | null = null;

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		// Browsers ping to keep sockets alive. This answers without waking the object.
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
	}

	private get db() {
		return getDb(this.env.DB);
	}

	/** Loads the queue from D1 the first time, and the contest's pool sizes every time. */
	private async ready(room: string) {
		if (!/^[A-Za-z0-9]+$/.test(room)) throw new Error(`Bad room name ${room}`);
		if (this.room && this.room !== room) throw new Error('A room serves one contest.');
		const fresh = !this.room;
		this.room = room;
		try {
			await this.refreshContest();
		} catch (e) {
			// No such contest. Don't leave anything behind for a made-up name.
			if (fresh) this.room = '';
			throw e;
		}
		if (fresh) await this.ctx.storage.put('room', room);
		this.loading ??= this.reload();
		await this.loading;
	}

	private async refreshContest() {
		if (this.room === PRACTICE_ROOM) {
			if (Date.now() - this.practiceReadAt < 30_000) return;
			const { practice } = await fleetStub(this.env).config();
			({ pools: this.pools, warm: this.warm } = practicePools(practice));
			this.practiceReadAt = Date.now();
			return;
		}
		const [c] = await this.db
			.select({
				settings: contests.settings,
				startsAt: contests.startsAt,
				durationMs: contests.durationMs,
				freezeAtMs: contests.freezeAtMs,
				state: contests.state
			})
			.from(contests)
			.where(eq(contests.id, this.room));
		if (!c) throw new Error(`No contest ${this.room}`);
		this.contest = { ...c, pauses: await loadPauses(this.db, this.room) };
		const settings = resolveSettings(SYSTEM_DEFAULTS, c.settings, null);
		this.pools = c.state === 'closed' ? { judge: 0, box: 0 } : poolsFor(settings);
		this.warm = warmFor(settings, this.pools);
		this.warmLeadMs = settings.warm.leadMinutes * MINUTE;
	}

	/** Adds anything in D1, and any unfinished test run, that the queue doesn't have yet. */
	private async reload() {
		for (const { job, lease } of await loadQueue(this.db, this.room)) this.queue.add(job, lease);
		if (this.room === PRACTICE_ROOM) {
			for (const run of await this.testRuns()) {
				if (run.state !== 'done' && !isExpired(run, Date.now())) this.queue.add(testRunJob(run));
			}
		}
		await this.schedule();
	}

	private async testRuns(): Promise<TestRun[]> {
		const map = await this.ctx.storage.list<TestRun>({ prefix: 'test:' });
		return [...map.values()];
	}

	private async getTestRun(id: string) {
		return (await this.ctx.storage.get<TestRun>(testRunKey(id))) ?? null;
	}

	private async putTestRun(run: TestRun) {
		await this.ctx.storage.put(testRunKey(run.id), run);
	}

	// ---------------------------------------------------------------------------------------
	// Called by the app
	// ---------------------------------------------------------------------------------------

	/** A new submission or rejudge is in D1. Picks it up and wakes judges. */
	async poke(room: string): Promise<void> {
		await this.ready(room);
		this.loading = this.reload();
		await this.loading;
		await this.wake();
		this.queueBroadcast();
	}

	// ---------------------------------------------------------------------------------------
	// Boards and live sockets
	// ---------------------------------------------------------------------------------------

	/** Results, the clock, settings or teams changed. Rebuilds the boards and tells sockets. */
	async changed(room: string): Promise<void> {
		// For practice, the site's judge settings may have changed.
		this.practiceReadAt = 0;
		await this.ready(room);
		// The clock may have moved, so warming may start at a different time.
		await this.schedule();
		this.queueBroadcast();
	}

	/** Rebuilds the boards now, giving teams aliases if masking is on, and tells sockets. */
	async refreshBoards(room: string): Promise<void> {
		await this.ready(room);
		this.boards = await buildBoards(this.db, this.room);
		this.queueBroadcast();
	}

	/**
	 * One step of the reveal (PLAN.md section 9.2). `start` begins it on the frozen board, `next`
	 * shows the next hidden cell, and `stop` goes back to the frozen board. When `next` finds
	 * nothing left, the board unfreezes and the reveal ends. The caller checks the viewer may
	 * manage the contest. Runs here so two clicks can't show the same cell twice.
	 */
	async reveal(
		room: string,
		step: 'start' | 'next' | 'stop'
	): Promise<{ ok: true; left: number; done: boolean } | { ok: false; error: string }> {
		await this.ready(room);
		const [c] = await this.db
			.select({
				freezeAtMs: contests.freezeAtMs,
				unfrozenAt: contests.unfrozenAt,
				startsAt: contests.startsAt,
				reveal: contests.reveal
			})
			.from(contests)
			.where(eq(contests.id, this.room));
		if (!c || c.freezeAtMs === null || c.startsAt === null || c.unfrozenAt !== null) {
			return { ok: false, error: "The board isn't frozen, so there's nothing to reveal." };
		}
		const set = async (reveal: { cells: string[]; last: string | null } | null) => {
			await this.db.update(contests).set({ reveal }).where(eq(contests.id, this.room));
		};
		let done = false;
		if (step === 'stop') await set(null);
		else if (step === 'start') {
			if (c.reveal) return { ok: false, error: 'The reveal is already running.' };
			await set({ cells: [], last: null });
		} else {
			if (!c.reveal) return { ok: false, error: 'Start the reveal first.' };
			const boards = await buildBoards(this.db, this.room);
			const next = boards && nextRevealCell(boards);
			if (next) await set({ cells: [...c.reveal.cells, next], last: next });
			else {
				await this.db
					.update(contests)
					.set({ reveal: null, unfrozenAt: Date.now() })
					.where(eq(contests.id, this.room));
				done = true;
			}
		}
		// Straight to the sockets: the room is waiting on this.
		await this.broadcast();
		return { ok: true, left: this.boards?.hiddenCells.size ?? 0, done };
	}

	/** The board message for a page load. The caller decides the view from the session. */
	async board(room: string, view: View): Promise<LiveMessage | null> {
		await this.ready(room);
		const boards = await this.currentBoards();
		return boards && messageFor(boards, view);
	}

	/**
	 * A team's place on the public board, in its division if it has one, for the contest list.
	 * Null while the board is frozen, since the frozen place isn't the real one, and for unofficial
	 * teams, whose place is only among themselves.
	 */
	async standing(room: string, teamId: string): Promise<number | null> {
		await this.ready(room);
		const boards = await this.currentBoards();
		if (!boards || boards.public.frozen) return null;
		const row = boards.public.rows.find((r) => r.teamId === teamId);
		if (!row || row.unofficial) return null;
		return row.divisionId ? row.divisionRank : row.rank;
	}

	/** The feed message for a team page load. The caller decides the view from the session. */
	async feed(room: string, view: View): Promise<FeedMessage | null> {
		await this.ready(room);
		const boards = await this.currentBoards();
		return boards && this.withAlerts(feedFor(boards, view));
	}

	/** A one-use ticket for a socket. The caller decides the view from the session. */
	async ticket(room: string, view: View): Promise<string> {
		await this.ready(room);
		const now = Date.now();
		// Kept in storage, so a ticket survives the room hibernating before the socket arrives.
		const old = await this.ctx.storage.list<Ticket>({ prefix: 'ticket:', limit: 200 });
		const expired = [...old].flatMap(([k, t]) => (t.expires < now ? [k] : []));
		if (expired.length) await this.ctx.storage.delete(expired);
		const token = randomToken();
		await this.ctx.storage.put<Ticket>(`ticket:${token}`, { view, expires: now + TICKET_MS });
		return token;
	}

	/** Sockets arrive here from src/lib/server/live.ts as `/live/<room>?t=<ticket>`. */
	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const room = /^\/live\/([A-Za-z0-9]+)$/.exec(url.pathname)?.[1];
		if (!room || room === PRACTICE_ROOM || request.headers.get('upgrade') !== 'websocket') {
			return new Response('Not found.', { status: 404 });
		}
		// The ticket first: a room only has tickets if the app issued them for a real contest.
		const key = `ticket:${url.searchParams.get('t') ?? ''}`;
		const ticket = await this.ctx.storage.get<Ticket>(key);
		if (ticket) await this.ctx.storage.delete(key);
		if (!ticket || ticket.expires < Date.now()) {
			return new Response('That link to the board has expired. Reload the page.', {
				status: 403
			});
		}
		await this.ready(room);
		const pair = new WebSocketPair();
		const [client, server] = Object.values(pair);
		this.ctx.acceptWebSocket(server);
		const until = Date.now() + SOCKET_MIN_MS + Math.random() * SOCKET_SPREAD_MS;
		server.serializeAttachment({ view: ticket.view, until } satisfies Attachment);
		const boards = await this.currentBoards();
		if (boards) server.send(JSON.stringify(this.withAlerts(outgoing(boards, ticket.view))));
		return new Response(null, { status: 101, webSocket: client });
	}

	async webSocketMessage() {
		// Browsers only ping, which the auto-response answers.
	}

	async webSocketClose(ws: WebSocket, code: number) {
		try {
			ws.close(code === 1005 ? 1000 : code, 'Closed');
		} catch {
			// Already closed.
		}
	}

	private async currentBoards() {
		if (this.room === PRACTICE_ROOM) return null;
		if (!this.boards) {
			this.boards = await buildBoards(this.db, this.room);
			// Balloons too, in case they changed while the room slept.
			if (this.boards) {
				const boards = this.boards;
				this.ctx.waitUntil(
					this.syncBalloons(boards).catch((e: unknown) =>
						console.error('balloon sync failed', this.room, e)
					)
				);
			}
		}
		return this.boards;
	}

	/**
	 * The fleet turned one of this contest's judges away (fleet.ts). Staff feeds say so, since
	 * submissions may queue until a seat frees up.
	 */
	async judgeRefused(room: string, at: number): Promise<void> {
		await this.ready(room);
		this.refusedAt = at;
		this.queueBroadcast();
	}

	/** When the oldest official submission still waiting for a judge was queued, if too long ago. */
	private backlogSince(now: number): number | null {
		const waiting = this.queue
			.available('judge', now)
			.filter((j) => j.submissionId && !j.rejudgeId && !j.testRunId && !isRunJob(j.key));
		const oldest = Math.min(...waiting.map((j) => j.at));
		return Number.isFinite(oldest) && now - oldest >= BACKLOG_MS ? oldest : null;
	}

	/** Adds judging alerts to staff feeds. Everything else goes out as it is. */
	private withAlerts<M extends FeedMessage | LiveMessage>(msg: M, now = Date.now()): M {
		if (msg.type !== 'feed' || !msg.staff) return msg;
		const alerts: StaffAlerts = { backlogSince: this.backlogSince(now), refusedAt: this.refusedAt };
		return { ...msg, staff: { ...msg.staff, alerts } };
	}

	/**
	 * Sends a team its submission the moment it's judged, without waiting for the boards to
	 * rebuild. The full feed follows with the next broadcast and says the same.
	 */
	private async sendSubmission(id: string) {
		const [s] = await this.db
			.select({
				id: submissions.id,
				teamId: submissions.teamId,
				problemId: submissions.problemId,
				state: submissions.state,
				verdict: submissions.verdict,
				published: submissions.published,
				afterContest: submissions.afterContest,
				contestTimeMs: submissions.contestTimeMs,
				createdAt: submissions.createdAt
			})
			.from(submissions)
			.where(eq(submissions.id, id));
		if (!s?.teamId) return;
		const { teamId, ...rest } = s;
		const text = JSON.stringify({
			type: 'submission',
			submission: asTeamSees(rest)
		} satisfies SubmissionMessage);
		for (const ws of this.ctx.getWebSockets()) {
			const view = attachment(ws)?.view;
			if (view?.kind !== 'team' || view.teamId !== teamId) continue;
			try {
				ws.send(text);
			} catch {
				// A closing socket.
			}
		}
	}

	private async syncBalloons(boards: BoardState) {
		const solves = balloonSolves(boards);
		const key = solvesKey(solves);
		if (key === this.balloonsSynced) return;
		await syncBalloons(this.db, this.room, solves);
		this.balloonsSynced = key;
	}

	private queueBroadcast() {
		if (this.room === PRACTICE_ROOM || this.broadcastTimer) return;
		this.broadcastTimer = setTimeout(() => {
			this.broadcastTimer = null;
			this.ctx.waitUntil(
				this.broadcast().catch((e: unknown) => console.error('broadcast failed', this.room, e))
			);
		}, BROADCAST_MS);
	}

	private async broadcast() {
		this.boards = await buildBoards(this.db, this.room);
		const boards = this.boards;
		if (!boards) return;
		await this.syncBalloons(boards).catch((e: unknown) =>
			console.error('balloon sync failed', this.room, e)
		);
		const now = Date.now();
		this.backlogSent = this.backlogSince(now);
		const out = new Map<string, string | null>();
		for (const ws of this.ctx.getWebSockets()) {
			const a = attachment(ws);
			if (!a) continue;
			if (a.until < now) {
				try {
					ws.close(RENEW, 'Renew');
				} catch {
					// Already closing.
				}
				continue;
			}
			const view = a.view;
			const key = JSON.stringify(view);
			if (!out.has(key)) {
				const msg = this.withAlerts(outgoing(boards, view, now), now);
				// The clock's own `now` changes every time, so compare without it.
				const same = JSON.stringify({ ...msg, clock: boards.clock });
				out.set(key, this.lastSent.get(key) === same ? null : JSON.stringify(msg));
				this.lastSent.set(key, same);
			}
			const text = out.get(key);
			if (!text) continue;
			try {
				ws.send(text);
			} catch {
				// A closing socket. The runtime tidies it up.
			}
		}
	}

	/**
	 * Queues staff test runs. The caller checks the viewer may edit the problem. Returns the new
	 * ids, or an error when the problem already has too many runs waiting.
	 */
	async startTestRuns(
		room: string,
		specs: TestRunSpec[],
		by: string
	): Promise<{ ids: string[] } | { error: string }> {
		await this.ready(room);
		if (room !== PRACTICE_ROOM) return { error: 'Test runs use the practice room.' };
		const now = Date.now();
		const runs = await this.testRuns();
		const problemIds = new Set(specs.map((s) => s.problemId));
		const open = runs.filter(
			(r) => r.state !== 'done' && problemIds.has(r.problemId) && !isExpired(r, now)
		).length;
		if (open + specs.length > MAX_OPEN_TEST_RUNS) {
			return {
				error: `This problem already has ${open} test runs waiting. Try again when some finish.`
			};
		}
		const ids: string[] = [];
		for (const spec of specs) {
			const run: TestRun = {
				...spec,
				id: ulid(now),
				by,
				createdAt: now,
				state: 'queued',
				attempts: 0,
				finishedAt: null,
				result: null
			};
			await this.putTestRun(run);
			this.queue.add(testRunJob(run));
			ids.push(run.id);
		}
		await this.schedule();
		await this.wake();
		return { ids };
	}

	/** A problem's test runs from the last hour, newest first, without their results. */
	async listTestRuns(
		room: string,
		problemId: string
	): Promise<(TestRunSummary & { progress: JudgeProgress | null })[]> {
		await this.ready(room);
		const now = Date.now();
		return (await this.testRuns())
			.filter((r) => r.problemId === problemId && !isExpired(r, now))
			.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
			.map((r) => ({ ...summarize(r), progress: this.live.get(r.id) ?? null }));
	}

	/** One test run with its result, if it belongs to this problem. */
	async testRun(room: string, problemId: string, id: string): Promise<TestRun | null> {
		await this.ready(room);
		const run = await this.getTestRun(id);
		return run && run.problemId === problemId && !isExpired(run, Date.now()) ? run : null;
	}

	/**
	 * Runs a sample run, custom input or test box query and waits for the result. `who` is the
	 * team or account, from the session. The rate limit is counted here, per `who` and kind.
	 */
	async run(
		room: string,
		job: RunJob,
		who: string,
		limit: { kind: string; count: number; seconds: number }
	): Promise<RunOutcome> {
		await this.ready(room);
		if (this.pools.box === 0) return runError("Runs aren't available here right now.");
		const now = Date.now();
		const rateKey = `${limit.kind}:${who}`;
		const times = (this.recent.get(rateKey) ?? []).filter((t) => t > now - limit.seconds * 1000);
		const wait = rateLimitWait(times, limit, now);
		if (wait) {
			this.recent.set(rateKey, times);
			return runError(`You can run again in ${wait} second${wait === 1 ? '' : 's'}.`, wait);
		}
		times.push(now);
		this.recent.set(rateKey, times);

		const key = runJobKey(randomToken());
		const outcome = new Promise<RunOutcome>((resolve) => {
			this.runs.set(key, { job, done: resolve });
		});
		this.queue.add({
			key,
			lane: 'box',
			priority: PRIORITY.submission,
			at: now,
			submissionId: '',
			rejudgeId: null,
			attempts: 0
		});
		await this.wake();
		await this.schedule();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<RunOutcome>((resolve) => {
			timer = setTimeout(
				() => resolve(runError('The judges are busy. Try again in a minute.')),
				RUN_WAIT_MS
			);
		});
		const result = await Promise.race([outcome, timeout]);
		clearTimeout(timer);
		this.runs.delete(key);
		this.queue.remove(key);
		return result;
	}

	/** A slot finished a run. False if the lease moved on. */
	async finishRun(room: string, h: Handout, response: RunResponse): Promise<boolean> {
		await this.ready(room);
		if (!this.queue.holds(h.key, h.token)) return false;
		this.runs.get(h.key)?.done({ ok: true, response });
		this.runs.delete(h.key);
		this.queue.remove(h.key);
		return true;
	}

	/** For the judge pages. */
	async status(room: string) {
		await this.ready(room);
		const now = Date.now();
		return {
			...this.queue.counts(now),
			pools: this.pools,
			warm: this.warm,
			warmNow: this.warmNow(now),
			warmLeadMinutes: this.warmLeadMs / MINUTE,
			active: [...this.active].sort()
		};
	}

	// ---------------------------------------------------------------------------------------
	// Called by JudgeSlots
	// ---------------------------------------------------------------------------------------

	/** The next job for a slot, or null when there's nothing, which also marks the slot idle. */
	async next(room: string, slot: string): Promise<Handout | null> {
		await this.ready(room);
		const p = parseSlotName(slot);
		if (!p || p.room !== room) return null;
		// A slot past the current pool size (the admin shrank it) stops taking work.
		if (p.index >= this.pools[p.lane]) {
			this.active.delete(slot);
			return null;
		}
		await this.expire();
		const now = Date.now();
		for (;;) {
			const token = randomToken();
			const job = this.queue.take(p.lane, slot, now, LEASE_MS, token);
			if (!job) {
				this.active.delete(slot);
				return null;
			}
			this.active.add(slot);
			let h = handout(job, token);
			if (isRunJob(job.key)) {
				const pending = this.runs.get(job.key);
				if (!pending) {
					// The page stopped waiting.
					this.queue.remove(job.key);
					continue;
				}
				if (job.attempts > MAX_ATTEMPTS) {
					pending.done(runError('The judge kept stopping during this run.'));
					this.runs.delete(job.key);
					this.queue.remove(job.key);
					continue;
				}
				await this.schedule();
				return { ...h, run: pending.job };
			}
			if (job.testRunId) {
				const run = await this.getTestRun(job.testRunId);
				if (!run || run.state === 'done') {
					this.queue.remove(job.key);
					continue;
				}
				await this.putTestRun({ ...run, state: 'judging', attempts: job.attempts });
				h = { ...h, test: testSpec(run) };
			} else if (!(await markTaken(this.db, job, token, now + LEASE_MS))) {
				// Finished already, for example by a slot that kept judging through a restart.
				this.queue.remove(job.key);
				continue;
			} else if (!job.rejudgeId) {
				// The team sees "Judging".
				this.queueBroadcast();
			}
			if (job.attempts > MAX_ATTEMPTS) {
				// It took down a judge every time. Don't let it loop.
				await this.record(
					h,
					judgingError(`Judges stopped while judging this ${job.attempts - 1} times.`)
				);
				continue;
			}
			await this.schedule();
			return h;
		}
	}

	/** Keeps a lease alive. False means stop: the job went to another slot. */
	async renew(room: string, h: Handout): Promise<boolean> {
		await this.ready(room);
		return this.queue.renew(h.key, h.token, Date.now(), LEASE_MS);
	}

	/**
	 * A slot's progress on a job, for live views. In a contest it goes straight to the team's
	 * sockets, without rebuilding the boards. False if the lease moved on.
	 */
	async progress(
		room: string,
		h: Handout,
		p: JudgeProgress,
		teamId: string | null
	): Promise<boolean> {
		await this.ready(room);
		if (!this.queue.holds(h.key, h.token)) return false;
		const id = this.liveId(h.key);
		if (!id) return true;
		this.live.set(id, p);
		if (teamId) this.sendProgress(id, teamId, p);
		return true;
	}

	/** Progress on one submission or test run, or null when none is running. */
	async progressOf(room: string, id: string): Promise<JudgeProgress | null> {
		await this.ready(room);
		return this.live.get(id) ?? null;
	}

	/** Which progress a job reports under: its test run or submission. Rejudges report none. */
	private liveId(key: string) {
		const job = this.queue.get(key);
		if (!job || job.rejudgeId) return null;
		return job.testRunId || job.submissionId || null;
	}

	private sendProgress(id: string, teamId: string, p: JudgeProgress | null) {
		const text = JSON.stringify({ type: 'progress', id, progress: p } satisfies ProgressMessage);
		for (const ws of this.ctx.getWebSockets()) {
			const view = attachment(ws)?.view;
			if (view?.kind !== 'team' || view.teamId !== teamId) continue;
			try {
				ws.send(text);
			} catch {
				// A closing socket.
			}
		}
	}

	/** Records a result. False if the lease moved on, so the result is dropped. */
	async finish(room: string, h: Handout, r: JudgeResponse): Promise<boolean> {
		await this.ready(room);
		if (!this.queue.holds(h.key, h.token)) return false;
		return this.record(h, r);
	}

	/** A slot couldn't judge the job (its container died). Someone else gets it. */
	async giveBack(room: string, h: Handout, undoAttempt = false): Promise<void> {
		await this.ready(room);
		const job = this.queue.get(h.key);
		if (!job || !this.queue.release(h.key, h.token, undoAttempt)) return;
		const liveId = this.liveId(h.key);
		if (liveId) this.live.delete(liveId);
		await this.markQueued(job);
		await this.wake();
	}

	/** Whether a slot's container should stay up while idle: one of the warm ones, while warm. */
	async keepWarm(room: string, slot: string): Promise<boolean> {
		await this.ready(room);
		const p = parseSlotName(slot);
		if (!p || p.index >= this.warm[p.lane]) return false;
		return this.warmNow(Date.now());
	}

	/** A contest warms from its lead time to its end. Practice stays warm if the site says so. */
	private warmNow(now: number): boolean {
		if (this.room === PRACTICE_ROOM) return this.warm.box > 0;
		if (!this.contest || this.contest.state === 'closed') return false;
		return shouldWarm(this.contest, now, this.warmLeadMs);
	}

	// ---------------------------------------------------------------------------------------

	private async record(h: Handout, r: JudgeResponse): Promise<boolean> {
		const testRunId = this.queue.get(h.key)?.testRunId;
		const liveId = this.liveId(h.key);
		if (liveId) this.live.delete(liveId);
		const ok = testRunId
			? await this.finishTestRun(testRunId, h, r)
			: h.rejudgeId
				? await finishRejudgeItem(this.db, this.env.FILES, h, r)
				: await finishSubmission(this.db, this.env.FILES, h, r);
		this.queue.remove(h.key);
		if (ok && !testRunId) {
			// Page loads before the next broadcast rebuild the boards, so they show the verdict too.
			this.boards = null;
			if (!h.rejudgeId && this.room !== PRACTICE_ROOM) {
				await this.sendSubmission(h.submissionId).catch((e: unknown) =>
					console.error('sending verdict failed', this.room, e)
				);
			}
			this.queueBroadcast();
		}
		return ok;
	}

	private async finishTestRun(id: string, h: Handout, r: JudgeResponse): Promise<boolean> {
		const run = await this.getTestRun(id);
		if (!run) return false;
		const stored = await storeResult(this.env.FILES, `testruns/${id}`, r);
		await this.putTestRun({
			...run,
			state: 'done',
			finishedAt: Date.now(),
			result: trimForStorage(stored)
		});
		return true;
	}

	/** Puts a job back in D1's queue, or marks a test run waiting again. Runs need nothing. */
	private async markQueued(job: Job) {
		// Unrecorded runs live only in memory.
		if (isRunJob(job.key)) return;
		if (!job.testRunId) return markQueued(this.db, job);
		const run = await this.getTestRun(job.testRunId);
		if (run && run.state !== 'done') await this.putTestRun({ ...run, state: 'queued' });
	}

	/** Returns jobs whose slot went quiet to the queue. */
	private async expire() {
		const expired = this.queue.expire(Date.now());
		for (const job of expired) {
			this.live.delete(job.testRunId || job.submissionId);
			await this.markQueued(job);
		}
		if (expired.length) await this.wake();
	}

	/** Deletes test runs older than TEST_RUN_TTL_MS, with their output in R2. */
	private async cleanTestRuns() {
		if (this.room !== PRACTICE_ROOM) return;
		const now = Date.now();
		for (const run of await this.testRuns()) {
			if (!isExpired(run, now)) continue;
			this.queue.remove(testRunJobKey(run.id));
			const keys = run.result?.tests.flatMap((t) => (t.outputKey ? [t.outputKey] : [])) ?? [];
			if (keys.length) await this.env.FILES.delete(keys);
			await this.ctx.storage.delete(testRunKey(run.id));
		}
	}

	/**
	 * Wakes idle slots, one per waiting job, up to the pool size. With `warming`, also starts the
	 * pool's warm slots, which come first in the pool.
	 */
	private async wake(warming = false) {
		const now = Date.now();
		for (const lane of ['judge', 'box'] as Lane[]) {
			const warmCount = warming ? this.warm[lane] : 0;
			let waiting = this.queue.available(lane, now).length;
			for (let i = 0; i < this.pools[lane] && (i < warmCount || waiting > 0); i++) {
				const name = slotName(this.room, lane, i);
				const warm = i < warmCount;
				if (this.active.has(name)) {
					waiting--;
					continue;
				}
				// A warm slot pulls waiting work too, and marks itself active when it takes some.
				if (!warm) this.active.add(name);
				waiting--;
				this.ctx.waitUntil(
					slotStub(this.env, name)
						.wake(name, warm)
						.catch((e: unknown) => {
							this.active.delete(name);
							console.error('waking slot failed', name, e);
						})
				);
			}
		}
	}

	/** The next alarm: lease expiry, warming before a start, or a check each minute while warm. */
	private async schedule() {
		const now = Date.now();
		const times: number[] = [];
		const lease = this.queue.nextExpiry();
		if (lease !== null) times.push(lease + 1000);
		if (this.warmNow(now)) times.push(now + MINUTE);
		else if (this.contest && this.contest.state !== 'closed' && this.contest.startsAt !== null) {
			const warmAt = this.contest.startsAt - this.warmLeadMs;
			if (warmAt > now) times.push(warmAt);
		}
		if (this.queue.size) times.push(now + 5 * MINUTE);
		// Check again when the oldest waiting submission will have waited too long.
		if (this.room !== PRACTICE_ROOM && this.backlogSince(now) === null) {
			const waiting = this.queue
				.available('judge', now)
				.filter((j) => j.submissionId && !j.rejudgeId && !j.testRunId && !isRunJob(j.key));
			if (waiting.length) times.push(Math.min(...waiting.map((j) => j.at)) + BACKLOG_MS);
		}
		if (this.room === PRACTICE_ROOM) {
			const oldest = Math.min(...(await this.testRuns()).map((r) => r.createdAt));
			if (Number.isFinite(oldest)) times.push(oldest + TEST_RUN_TTL_MS + 1000);
		}
		if (!times.length) return;
		const at = Math.max(now + 1000, Math.min(...times));
		const current = await this.ctx.storage.getAlarm();
		if (current === null || current > at || current < now) await this.ctx.storage.setAlarm(at);
	}

	async alarm() {
		const room = (await this.ctx.storage.get<string>('room')) ?? this.room;
		if (!room) return;
		await this.ready(room);
		await this.expire();
		await this.cleanTestRuns();
		await this.wake(this.warmNow(Date.now()));
		// Staff hear when submissions start waiting too long, and when that clears.
		const backlog = this.room === PRACTICE_ROOM ? null : this.backlogSince(Date.now());
		if (backlog !== this.backlogSent) {
			this.backlogSent = backlog;
			this.queueBroadcast();
		}
		await this.schedule();
	}
}

const testSpec = (run: TestRun): TestRunSpec => ({
	problemId: run.problemId,
	version: run.version,
	languageId: run.languageId,
	sourceHash: run.sourceHash,
	sourceSize: run.sourceSize,
	label: run.label,
	solutionId: run.solutionId,
	expected: run.expected
});

const handout = (job: Job, token: string): Handout => ({
	key: job.key,
	token,
	submissionId: job.submissionId,
	rejudgeId: job.rejudgeId
});
