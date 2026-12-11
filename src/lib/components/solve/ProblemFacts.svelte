<script lang="ts">
	/** The line under a problem's title: its limits and other facts, each with a label. */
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
	const solved = $derived(
		solvers === null
			? ''
			: solvers === 0
				? 'Nobody has solved it yet'
				: `Solved by ${solvers} ${solvers === 1 ? 'person' : 'people'}`
	);
</script>

<ul class="facts">
	<li><span class="dim">Time limit</span> <strong class="num">{seconds(timeMs)}</strong></li>
	<li><span class="dim">Memory limit</span> <strong class="num">{memoryMb} MB</strong></li>
	{#if difficulty}<li>
			<span class="dim">Difficulty</span> <strong class="num">{difficulty} of 5</strong>
		</li>{/if}
	{#if KIND[kind]}<li><strong>{KIND[kind]}</strong></li>{/if}
	{#if solved}<li class="dim">{solved}</li>{/if}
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
		padding: 0.15rem 0.6rem;
		border: var(--outline-w) solid var(--line);
		border-radius: 999px;
		background: var(--surface);
	}
	strong {
		font-weight: 650;
	}
</style>
