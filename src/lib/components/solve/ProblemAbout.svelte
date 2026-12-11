<script lang="ts">
	/** The end of a statement: its topics, and in practice how many people solved it. */
	type Props = {
		tags?: string[];
		/** Practice only. */
		solvers?: number | null;
	};
	let { tags = [], solvers = null }: Props = $props();

	const solves = $derived(
		solvers === null
			? ''
			: solvers === 0
				? 'Nobody has solved this yet.'
				: `Solved by ${solvers} ${solvers === 1 ? 'person' : 'people'}.`
	);
</script>

{#if tags.length || solves}
	<footer class="about">
		{#if tags.length}
			<span class="topics">
				{#each tags as t (t)}<span class="topic">{t}</span>{/each}
			</span>
		{/if}
		{#if solves}<span class="dim">{solves}</span>{/if}
	</footer>
{/if}

<style>
	.about {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
		margin-top: 2rem;
		padding-top: 1rem;
		border-top: var(--outline-w) solid var(--line);
		font-size: 0.9rem;
	}
	.topics {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
	}
</style>
