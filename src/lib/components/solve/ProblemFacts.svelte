<script lang="ts">
	/** The line under a problem's title: its limits and other facts, each with an icon and label. */
	import DifficultyMeter from '../DifficultyMeter.svelte';

	type Props = {
		timeMs: number;
		memoryMb: number;
		kind: 'standard' | 'interactive' | 'testbox';
		difficulty?: number | null;
		/** Practice only: how many people solved it. */
		solvers?: number | null;
		tags?: string[];
	};
	let { timeMs, memoryMb, kind, difficulty = null, solvers = null, tags = [] }: Props = $props();

	const KIND = { standard: '', interactive: 'Interactive', testbox: 'Test box' };
	const seconds = (ms: number) => `${+(ms / 1000).toFixed(2)} s`;
	const solves = $derived(
		solvers === null
			? ''
			: solvers === 0
				? 'No solves yet'
				: `${solvers} solve${solvers === 1 ? '' : 's'}`
	);
</script>

<ul class="facts">
	<li title="Time limit">
		<svg viewBox="0 0 16 16" aria-hidden="true">
			<circle cx="8" cy="9" r="5.5" /><path d="M8 6v3l2 1.5M6.5 1.5h3" />
		</svg>
		<span class="dim">Time limit</span>
		<strong class="num">{seconds(timeMs)}</strong>
	</li>
	<li title="Memory limit">
		<svg viewBox="0 0 16 16" aria-hidden="true">
			<rect x="3.5" y="3.5" width="9" height="9" rx="1.5" /><path
				d="M6 1.5v2M10 1.5v2M6 12.5v2M10 12.5v2M1.5 6h2M1.5 10h2M12.5 6h2M12.5 10h2"
			/>
		</svg>
		<span class="dim">Memory</span>
		<strong class="num">{memoryMb} MB</strong>
	</li>
	{#if difficulty}<li><DifficultyMeter level={difficulty} /></li>{/if}
	{#if KIND[kind]}<li>{KIND[kind]}</li>{/if}
	{#if solves}<li class="dim">
			<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" /></svg>
			{solves}
		</li>{/if}
	{#each tags as t (t)}<li class="tag">{t}</li>{/each}
</ul>

<style>
	.facts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.5rem;
		list-style: none;
		padding: 0;
		margin: 0 0 1.25rem;
		font-size: 0.92rem;
	}
	.facts li:not(.tag) {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.15rem 0.65rem;
		border: var(--outline-w) solid var(--line);
		border-radius: 999px;
		background: var(--surface);
	}
	svg {
		width: 0.95em;
		height: 0.95em;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.6;
		stroke-linecap: round;
		stroke-linejoin: round;
		color: var(--text-dim);
	}
	strong {
		font-weight: 650;
	}
</style>
