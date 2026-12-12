/**
 * Notifications for contest pages (PLAN.md section 8.1). Safe to import in the browser.
 *
 * The feed already carries only what a viewer may see, so notifications are worked out in the
 * browser by comparing what it last showed (a `Snapshot`) with each new feed message. The
 * snapshot is kept in localStorage, so a change that landed while the tab was closed or the
 * socket was down still shows once you're back, and a reload never shows one twice.
 */
import type { FeedMessage } from './board.ts';
import { endsAtFor, type ClockState } from './clock.ts';
import { isVerdict, VERDICT_NAMES } from './verdicts.ts';

export type NoteTone = 'good' | 'bad' | 'info' | 'warn';

export type Note = {
	/** Stable for one event, so the same event never shows twice, in this tab or another. */
	key: string;
	title: string;
	body?: string;
	/** Where clicking it goes. */
	href?: string;
	tone: NoteTone;
	/** Verdicts and alerts stay until closed. Everything else fades. */
	sticky: boolean;
};

/** What the browser last showed, kept small enough for localStorage. */
export type Snapshot = {
	/** Submission ID to its verdict, or "" while it has none. */
	subs: Record<string, string>;
	/** Clarification ID to when it was answered, or 0. */
	clars: Record<string, number>;
	announcements: string[];
	held: string[];
	open: string[];
	errors: string[];
	backlogSince: number | null;
	refusedAt: number | null;
	/** Clock moments already announced, like "left:15" or "paused:<time>". */
	clock: string[];
};

export type NoteContext = {
	/** The contest's base path, like `/c/spring`. */
	base: string;
	/** Problem ID to letter, for the problems this viewer sees. */
	letters: Record<string, string>;
	/** Whether to include alerts meant for contest managers. */
	manager: boolean;
};

/** A snapshot of one feed message. */
export function snapshotOf(msg: FeedMessage, clock: string[] = []): Snapshot {
	const s = msg.staff;
	return {
		subs: Object.fromEntries(
			(msg.team?.submissions ?? []).map((x) => [x.id, x.state === 'done' ? (x.verdict ?? '') : ''])
		),
		clars: Object.fromEntries(
			(msg.team?.clarifications ?? []).map((c) => [c.id, c.answeredAt ?? 0])
		),
		announcements: msg.announcements.map((a) => a.id),
		held: s?.held.map((h) => h.id) ?? [],
		open: s?.open.map((c) => c.id) ?? [],
		errors: s?.errors.map((e) => e.id) ?? [],
		backlogSince: s?.alerts?.backlogSince ?? null,
		refusedAt: s?.alerts?.refusedAt ?? null,
		clock
	};
}

/**
 * The next snapshot, keeping verdicts and answers already shown when a message says less. A page
 * can load a feed from just before a verdict landed, and without this the verdict would show
 * again once the next message brings it back.
 */
export function mergeSnapshot(prev: Snapshot, next: Snapshot): Snapshot {
	const subs = { ...next.subs };
	for (const [id, v] of Object.entries(subs)) if (!v && prev.subs[id]) subs[id] = prev.subs[id];
	const clars = { ...next.clars };
	for (const [id, at] of Object.entries(clars)) clars[id] = Math.max(at, prev.clars[id] ?? 0);
	return { ...next, subs, clars };
}

const on = (ctx: NoteContext, problemId: string | null) => {
	const letter = problemId ? ctx.letters[problemId] : undefined;
	return letter ? ` on ${letter}` : '';
};

const clip = (text: string, max = 140) =>
	text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/**
 * Everything in `msg` that `prev` hadn't shown yet. Things that only went away (a held
 * submission a judge published, a question someone answered) need no notification.
 */
export function diffFeed(prev: Snapshot, msg: FeedMessage, ctx: NoteContext): Note[] {
	const notes: Note[] = [];

	for (const s of msg.team?.submissions ?? []) {
		if (s.state !== 'done' || !s.verdict || !isVerdict(s.verdict)) continue;
		const before = prev.subs[s.id];
		if (before === s.verdict) continue;
		const name = VERDICT_NAMES[s.verdict];
		// A verdict that changed after the team saw it: a rejudge or a judge's override.
		const changed = !!before;
		notes.push({
			key: `sub:${s.id}:${s.verdict}`,
			title: changed ? `Verdict changed${on(ctx, s.problemId)}` : `${name}${on(ctx, s.problemId)}`,
			body: changed ? `It's now ${name}.` : undefined,
			href: `${ctx.base}/s/${s.id}`,
			tone: s.verdict === 'AC' ? 'good' : 'bad',
			sticky: true
		});
	}

	for (const c of msg.team?.clarifications ?? []) {
		if (!c.answer || !c.answeredAt || (prev.clars[c.id] ?? 0) >= c.answeredAt) continue;
		notes.push({
			key: `clar:${c.id}:${c.answeredAt}`,
			title: c.mine
				? `Your question${on(ctx, c.problemId)} was answered`
				: `New answer for everyone${on(ctx, c.problemId)}`,
			body: clip(c.answer),
			href: `${ctx.base}/clarifications`,
			tone: 'info',
			sticky: true
		});
	}

	const seenNotices = new Set(prev.announcements);
	for (const a of msg.announcements) {
		if (seenNotices.has(a.id)) continue;
		notes.push({
			key: `ann:${a.id}`,
			title: 'Announcement',
			body: clip(a.body),
			tone: 'info',
			sticky: true
		});
	}

	const staff = msg.staff;
	if (staff) {
		const errors = new Set(staff.errors.map((e) => e.id));
		const seenErrors = new Set(prev.errors);
		if (ctx.manager) {
			for (const e of staff.errors) {
				if (seenErrors.has(e.id)) continue;
				notes.push({
					key: `je:${e.id}`,
					title: `Judging Error${on(ctx, e.problemId)}`,
					body: 'The judge failed on a submission. It waits for a judge to look.',
					href: `${ctx.base}/judge/s/${e.id}`,
					tone: 'warn',
					sticky: true
				});
			}
		}
		const seenHeld = new Set(prev.held);
		for (const h of staff.held) {
			// A manager already heard about Judging Errors above.
			if (seenHeld.has(h.id) || (ctx.manager && errors.has(h.id))) continue;
			notes.push({
				key: `held:${h.id}`,
				title: `Submission to review${on(ctx, h.problemId)}`,
				href: `${ctx.base}/judge/s/${h.id}`,
				tone: 'info',
				sticky: false
			});
		}
		const seenOpen = new Set(prev.open);
		for (const c of staff.open) {
			if (seenOpen.has(c.id)) continue;
			notes.push({
				key: `ask:${c.id}`,
				title: `New clarification${on(ctx, c.problemId)}`,
				href: `${ctx.base}/judge/clarifications`,
				tone: 'info',
				sticky: false
			});
		}
		const alerts = staff.alerts;
		if (ctx.manager && alerts) {
			if (alerts.backlogSince !== null && alerts.backlogSince !== prev.backlogSince) {
				notes.push({
					key: `backlog:${alerts.backlogSince}`,
					title: 'Submissions are waiting for judges',
					body: 'One has waited over 30 seconds. Check the Judges tab.',
					href: `${ctx.base}/admin/judges`,
					tone: 'warn',
					sticky: true
				});
			}
			if (alerts.refusedAt !== null && alerts.refusedAt !== prev.refusedAt) {
				notes.push({
					key: `refused:${alerts.refusedAt}`,
					title: 'The judge cap is full',
					body: "A judge for this contest couldn't start. Ask a site admin to raise the cap.",
					href: `${ctx.base}/admin/judges`,
					tone: 'warn',
					sticky: true
				});
			}
		}
	}
	return notes;
}

/** Minutes-left marks teams hear about. */
const LEFT_MARKS = [15, 5];

/**
 * Clock moments worth a notification for a team, as of now: pauses, resumes, the freeze, and
 * how much time is left. `prev` holds the marks already announced. Returns the new notes and the
 * full set of marks to keep.
 */
export function clockNotes(
	clock: ClockState,
	extensionMs: number,
	prev: string[],
	ctx: Pick<NoteContext, 'base'>
): { notes: Note[]; marks: string[] } {
	const marks = new Set(prev);
	const notes: Note[] = [];
	const add = (mark: string, note: Omit<Note, 'key'>) => {
		if (marks.has(mark)) return;
		marks.add(mark);
		notes.push({ key: `clock:${mark}`, ...note });
	};
	const open = clock.pauses.find((p) => p.resumedAt === null);
	if (open) {
		add(`paused:${open.pausedAt}`, {
			title: 'The contest is paused',
			body: "You can't submit until it resumes.",
			tone: 'warn',
			sticky: false
		});
	}
	for (const p of clock.pauses) {
		if (p.resumedAt === null) continue;
		// Only a resume you might have been waiting on, not every pause in the contest's past.
		if (clock.now - p.resumedAt > 10 * 60_000) {
			marks.add(`resumed:${p.pausedAt}`);
			continue;
		}
		add(`resumed:${p.pausedAt}`, {
			title: 'The contest is running again',
			tone: 'info',
			sticky: false
		});
	}
	if (clock.phase === 'running') {
		if (clock.frozen) {
			add('frozen', {
				title: 'The scoreboard is frozen',
				body: 'You still see your own verdicts.',
				tone: 'info',
				sticky: false
			});
		}
		const end = endsAtFor(clock, clock.now, extensionMs);
		if (end !== null) {
			const left = end - clock.now;
			for (const m of LEFT_MARKS) {
				if (left > m * 60_000) continue;
				// Only the closest mark: arriving with 4 minutes left shouldn't also say 15.
				const closer = LEFT_MARKS.filter((x) => x < m && left <= x * 60_000);
				if (closer.length) {
					marks.add(`left:${m}`);
					continue;
				}
				add(`left:${m}`, {
					title: `${m} minutes left`,
					href: `${ctx.base}/submissions`,
					tone: 'warn',
					sticky: false
				});
			}
		}
	}
	if (extensionMs > 0) {
		add(`extension:${extensionMs}`, {
			title: 'Your team has extra time',
			body: `${Math.round(extensionMs / 60_000)} more minutes than the other teams.`,
			tone: 'info',
			sticky: true
		});
	}
	return { notes, marks: [...marks] };
}
