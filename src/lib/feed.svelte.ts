/**
 * The live feed for team pages (PLAN.md section 8): the clock, announcements, and a team's own
 * submissions and clarifications. The contest layout opens one socket and shares it here.
 */
import { getContext, setContext } from 'svelte';
import { LiveBoard } from './live.svelte.ts';
import type { FeedMessage, FeedSubmission } from './board.ts';

const KEY = Symbol('feed');

export type Feed = LiveBoard<FeedMessage>;

export const setFeed = (feed: Feed | null) => setContext(KEY, feed);
export const getFeed = () => getContext<Feed | null>(KEY);

/**
 * A page's own list of submissions, updated from the feed. The feed's rows win, since they're
 * newer, and rows the feed doesn't carry keep what the page loaded.
 */
export function mergeSubmissions<
	T extends { id: string; state: FeedSubmission['state']; verdict: string | null }
>(loaded: T[], live: FeedSubmission[] | undefined, make: (s: FeedSubmission) => T | null): T[] {
	if (!live) return loaded;
	const byId = new Map(live.map((s) => [s.id, s]));
	const known = new Set(loaded.map((s) => s.id));
	const fresh = live.filter((s) => !known.has(s.id)).flatMap((s) => make(s) ?? []);
	const updated = loaded.map((s) => {
		const l = byId.get(s.id);
		return l ? { ...s, state: l.state, verdict: l.verdict } : s;
	});
	return [...fresh, ...updated];
}
