/** Names for judge containers on the Judges pages. */

/** Practice judges everything in its sample run lane, so it gets a plainer name. */
export function judgeName(j: { lane: 'judge' | 'box'; index: number }, practice = false): string {
	const n = j.index + 1;
	if (practice) return `Practice judge ${n}`;
	return j.lane === 'judge' ? `Submission judge ${n}` : `Sample run judge ${n}`;
}

/** A refusal this recent means the site limit is holding a contest back now. */
export const RECENT_REFUSAL_MS = 15 * 60_000;
