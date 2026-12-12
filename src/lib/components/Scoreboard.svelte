<script lang="ts">
	import { problemsFor, rowsFor, type Board, type BoardRow, type Cell } from '#lib/board.ts';
	import { formatHm, type ClockState } from '#lib/clock.ts';
	import { letterColor } from '#lib/letters.ts';

	let {
		board,
		clock,
		divisionId = null,
		selfTeamId = null,
		selfName = null,
		large = false
	}: {
		board: Board;
		clock: ClockState;
		divisionId?: string | null;
		selfTeamId?: string | null;
		/** The team's real name, shown next to its alias on a masked board. */
		selfName?: string | null;
		large?: boolean;
	} = $props();

	const problems = $derived(problemsFor(board, divisionId));
	const rows = $derived(rowsFor(board, divisionId));
	const rankOf = (r: BoardRow) => (divisionId ? r.divisionRank : r.rank);
	const showFreeze = $derived(
		board.frozen &&
			clock.freezeAtMs !== null &&
			(clock.phase === 'over' || (clock.elapsedMs ?? 0) >= clock.freezeAtMs)
	);

	const last = $derived(board.reveal?.last ?? null);

	// Rows slide to their new places when the order changes, which matters most in the reveal.
	let body = $state<HTMLElement>();
	let tops = new Map<string, number>();
	const rowEls = () => [...(body?.querySelectorAll<HTMLElement>('tr[data-team]') ?? [])];
	$effect.pre(() => {
		void rows;
		tops = new Map(rowEls().map((el) => [el.dataset.team!, el.getBoundingClientRect().top]));
	});
	$effect(() => {
		void rows;
		if (!tops.size || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		for (const el of rowEls()) {
			const before = tops.get(el.dataset.team!);
			if (before === undefined) continue;
			const dy = before - el.getBoundingClientRect().top;
			if (Math.abs(dy) < 2) continue;
			el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], {
				duration: 800,
				easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)'
			});
		}
	});

	function cellText(c: Cell | undefined) {
		if (!c) return { mark: '', sub: '', label: 'No submissions', kind: 'none' };
		const tries = (n: number) => `${n} ${n === 1 ? 'try' : 'tries'}`;
		if (c.solved) {
			const first = (divisionId ? c.firstInDivision : c.first) ? ', first to solve' : '';
			return {
				mark: c.attempts ? `+${c.attempts}` : '+',
				sub: c.minutes === null ? '' : String(c.minutes),
				label: `Solved${c.minutes === null ? '' : ` at ${c.minutes} minutes`} after ${tries(c.attempts + 1)}${first}`,
				kind: (divisionId ? c.firstInDivision : c.first) ? 'first' : 'solved'
			};
		}
		if (c.pending) {
			return {
				mark: `?${c.pending}`,
				sub: c.attempts ? `-${c.attempts}` : '',
				label: `${c.pending} pending, ${tries(c.attempts)} rejected`,
				kind: 'pending'
			};
		}
		if (c.attempts) {
			return {
				mark: `-${c.attempts}`,
				sub: '',
				label: `Not solved, ${tries(c.attempts)}`,
				kind: 'failed'
			};
		}
		return { mark: '', sub: '', label: 'No counted submissions', kind: 'none' };
	}
</script>

<div class="board" class:large class:frozen={showFreeze}>
	{#if showFreeze}
		<p class="freeze" role="status">
			Frozen at {formatHm(clock.freezeAtMs!)}. Results after that show as pending.
		</p>
	{/if}
	<div class="scroll">
		<table>
			<thead>
				<tr>
					<th class="rank" scope="col">#</th>
					<th class="team" scope="col">Team</th>
					<th class="num-col" scope="col">{board.points ? 'Score' : 'Solved'}</th>
					<th class="num-col" scope="col">{board.permanent ? 'Tries' : 'Time'}</th>
					{#each problems as p (p.id)}
						<th class="prob" scope="col">
							<span class="dot" style:background={letterColor(p.index)}></span>{p.letter}
						</th>
					{/each}
				</tr>
			</thead>
			<tbody bind:this={body}>
				{#each rows as r, i (r.teamId)}
					{#if r.unofficial && !rows[i - 1]?.unofficial}
						<tr class="divider">
							<th colspan={4 + problems.length} scope="rowgroup">Unofficial</th>
						</tr>
					{/if}
					<tr
						class:self={r.teamId === selfTeamId}
						class:unofficial={r.unofficial}
						class:focus={last?.teamId === r.teamId}
						data-team={r.teamId}
					>
						<td class="rank num">{rankOf(r)}</td>
						<th class="team" scope="row">
							<span class="name">{r.name}</span>
							{#if r.teamId === selfTeamId && selfName && selfName !== r.name}
								<span class="aff">{selfName} (you)</span>
							{:else if r.affiliation}
								<span class="aff">{r.affiliation}</span>
							{/if}
						</th>
						<td class="num num-col strong">{board.points ? r.score : r.solved}</td>
						<td class="num num-col">{r.penalty}</td>
						{#each problems as p (p.id)}
							{@const t = cellText(r.cells[p.id])}
							<td
								class="cell {t.kind}"
								class:revealed={last?.teamId === r.teamId && last.problemId === p.id}
								aria-label="{p.letter}: {t.label}"
								title={t.label}
							>
								{#if t.mark}
									<span class="mark num">{t.mark}</span>
									{#if t.sub}<span class="sub num">{t.sub}</span>{/if}
								{/if}
							</td>
						{/each}
					</tr>
				{:else}
					<tr><td colspan={4 + problems.length} class="empty">No teams yet.</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>

<style>
	.board {
		--cell: 3.4rem;
	}
	.board.large {
		--cell: 4.6rem;
		font-size: 1.35rem;
	}
	.freeze {
		margin: 0 0 0.75rem;
		padding: 0.6rem 0.9rem;
		border: var(--outline);
		border-radius: var(--radius);
		background: color-mix(in srgb, var(--sky) 18%, var(--surface));
		font-weight: 600;
	}
	/* As wide as the teams and problems need, so the numbers sit next to the names. The projector
	view fills the screen. */
	.scroll {
		width: fit-content;
		max-width: 100%;
		overflow-x: auto;
		border: var(--outline);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		background: var(--surface);
	}
	.frozen .scroll {
		background: color-mix(in srgb, var(--sky) 8%, var(--surface));
	}
	table {
		border-collapse: collapse;
	}
	.large .scroll {
		width: auto;
	}
	.large table {
		width: 100%;
	}
	th,
	td {
		padding: 0.35rem 0.5rem;
		border-bottom: 1px solid var(--line);
		text-align: left;
	}
	thead th {
		font-size: 0.85em;
		color: var(--text-dim);
		background: var(--surface-2);
		position: sticky;
		top: 0;
		white-space: nowrap;
	}
	tbody tr:last-child > * {
		border-bottom: 0;
	}
	.rank {
		width: 2.5rem;
		text-align: right;
		color: var(--text-dim);
	}
	.team {
		font-weight: 600;
		min-width: 12rem;
	}
	.divider th {
		padding: 0.5rem 0.75rem 0.4rem;
		border-top: 2px solid var(--edge);
		background: var(--surface-2);
		color: var(--text-dim);
		font-size: 0.8em;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}
	.unofficial .rank {
		font-style: italic;
		opacity: 0.7;
	}
	.team .name,
	.aff {
		display: block;
		max-width: 22rem;
		overflow-wrap: anywhere;
	}
	.large .team .name,
	.large .aff {
		max-width: none;
	}
	.aff {
		font-weight: 400;
		font-size: 0.85em;
		color: var(--text-dim);
	}
	.num-col {
		text-align: right;
		width: 4rem;
	}
	.strong {
		font-weight: 700;
	}
	.prob {
		text-align: center;
		width: var(--cell);
	}
	.dot {
		display: inline-block;
		width: 0.7em;
		height: 0.7em;
		border-radius: 50%;
		border: 1px solid var(--edge);
		margin-right: 0.3em;
		vertical-align: -0.05em;
	}
	.cell {
		text-align: center;
		width: var(--cell);
		height: calc(var(--cell) * 0.8);
		padding: 0.15rem;
		line-height: 1.1;
	}
	.mark {
		display: block;
		font-weight: 700;
	}
	.sub {
		display: block;
		font-size: 0.8em;
		opacity: 0.85;
	}
	.solved {
		background: color-mix(in srgb, var(--verdict-accepted) 22%, transparent);
		color: var(--text);
	}
	.first {
		background: color-mix(in srgb, var(--verdict-accepted) 45%, transparent);
		box-shadow: inset 0 0 0 2px var(--verdict-accepted);
	}
	.failed {
		background: color-mix(in srgb, var(--verdict-wrong) 18%, transparent);
	}
	.pending {
		background: color-mix(in srgb, var(--verdict-pending) 22%, transparent);
		animation: pulse 2s ease-in-out infinite;
	}
	@media (prefers-reduced-motion: reduce) {
		.pending {
			animation: none;
		}
	}
	@keyframes pulse {
		50% {
			background: color-mix(in srgb, var(--verdict-pending) 38%, transparent);
		}
	}
	tr.self > * {
		background-image: linear-gradient(
			color-mix(in srgb, var(--accent) 14%, transparent),
			color-mix(in srgb, var(--accent) 14%, transparent)
		);
	}
	/* The reveal: the team being revealed, and the cell it just showed. */
	tr.focus > * {
		background-image: linear-gradient(
			color-mix(in srgb, var(--sun) 16%, transparent),
			color-mix(in srgb, var(--sun) 16%, transparent)
		);
	}
	.cell.revealed {
		box-shadow: inset 0 0 0 3px var(--sun);
	}
	.empty {
		text-align: center;
		color: var(--text-dim);
		padding: 1.5rem;
	}
</style>
