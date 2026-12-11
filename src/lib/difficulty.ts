/**
 * Problem difficulty, stored as 1 to 5 and shown as a name with a five-bar meter, so it reads
 * without a legend and without relying on colour. Safe to import in the browser.
 */
export const DIFFICULTY_NAMES: Record<number, string> = {
	1: 'Warm-up',
	2: 'Easy',
	3: 'Medium',
	4: 'Hard',
	5: 'Expert'
};

export const DIFFICULTY_LEVELS = [1, 2, 3, 4, 5] as const;

export const difficultyName = (d: number | null | undefined) =>
	d ? (DIFFICULTY_NAMES[d] ?? String(d)) : '';
