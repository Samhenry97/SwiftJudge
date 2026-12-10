<script lang="ts">
	/** A problem statement rendered on the server by `renderStatement`, which makes it safe. */
	import 'katex/dist/katex.min.css';

	let { html }: { html: string } = $props();
</script>

<div class="statement">
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html html}
</div>

<style>
	.statement {
		line-height: 1.6;
		overflow-wrap: break-word;
	}
	.statement :global(h2) {
		font-size: 1.2rem;
		margin: 1.5rem 0 0.5rem;
	}
	.statement :global(h3) {
		font-size: 1.05rem;
	}
	.statement :global(img) {
		max-width: 100%;
		height: auto;
		display: block;
		margin: 1rem auto;
	}
	.statement :global(pre) {
		background: var(--surface-sunk);
		border-radius: var(--radius);
		padding: 0.75rem;
		overflow-x: auto;
	}
	.statement :global(code) {
		font-family: var(--font-mono);
		font-size: 0.9em;
	}
	.statement :global(table) {
		border-collapse: collapse;
		margin: 1rem 0;
	}
	.statement :global(td),
	.statement :global(th) {
		border: 1px solid var(--line);
		padding: 0.3rem 0.6rem;
	}
	.statement :global(.math-block),
	.statement :global(p .katex-display) {
		overflow-x: auto;
		overflow-y: hidden;
		margin: 1rem 0;
	}
	.statement :global(.missing-image) {
		color: var(--danger);
	}
</style>
