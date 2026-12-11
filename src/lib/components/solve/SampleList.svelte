<script lang="ts">
	/** A problem's samples: input and output side by side, or the exchange for interactive ones. */
	import Transcript from '../Transcript.svelte';
	import { parseInteraction } from './interaction.ts';

	type Sample = {
		ord: number;
		input: string | null;
		answer: string | null;
		interaction: string | null;
	};
	let { samples, interactive = false }: { samples: Sample[]; interactive?: boolean } = $props();
</script>

{#each samples as s, i (s.ord)}
	<section class="sample">
		<h3>Sample {i + 1}</h3>
		{#if interactive && s.interaction}
			<Transcript chunks={parseInteraction(s.interaction)} who="Your program" />
		{:else if interactive}
			<p class="dim">The interactor reads this file:</p>
			<pre>{s.input ?? 'Too big to show.'}</pre>
		{:else}
			<div class="io">
				<div>
					<span class="label">Input</span>
					<pre>{s.input ?? 'Too big to show.'}</pre>
				</div>
				<div>
					<span class="label">Output</span>
					<pre>{s.answer ?? 'Too big to show.'}</pre>
				</div>
			</div>
		{/if}
	</section>
{/each}

<style>
	.sample h3 {
		font-size: 1rem;
		margin: 1.25rem 0 0.4rem;
	}
	.io {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 0.75rem;
	}
	.label {
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--text-dim);
	}
	pre {
		margin: 0.2rem 0 0;
		padding: 0.5rem 0.75rem;
		background: var(--surface-sunk);
		border-radius: var(--radius);
		font-family: var(--font-mono);
		font-size: 0.85rem;
		max-height: 20rem;
		overflow: auto;
	}
</style>
