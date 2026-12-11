/** Kattis `.interaction` files: `<` lines come from the interactor, `>` lines from the program. */
export type Chunk = { from: 's' | 'i'; text: string };

export function parseInteraction(text: string): Chunk[] {
	const out: Chunk[] = [];
	for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
		const from = line.startsWith('<') ? 'i' : line.startsWith('>') ? 's' : null;
		if (!from) continue;
		out.push({ from, text: line.slice(1) + '\n' });
	}
	return out;
}
