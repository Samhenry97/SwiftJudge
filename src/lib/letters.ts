/**
 * Pastel colours for problem letters on team pages, picked by the problem's place in the contest,
 * so A is always the first colour.
 */
export const LETTER_COLORS = [
	'#f4a09c',
	'#8ec5f0',
	'#f2d27a',
	'#c3a6ee',
	'#93d9a8',
	'#f7b98b',
	'#a9b4f5',
	'#7fd3cc',
	'#f2a5cf',
	'#c4dd85',
	'#9dd8ee',
	'#dcc0a0'
];

export const letterColor = (index: number) =>
	LETTER_COLORS[((index % LETTER_COLORS.length) + LETTER_COLORS.length) % LETTER_COLORS.length];

/** How a contest problem reads in lists and menus: "A: Two Sum", or what's known of it. */
export const problemName = (letter: string | null | undefined, title: string | null | undefined) =>
	letter && title ? `${letter}: ${title}` : (letter ?? title ?? '?');
