<script lang="ts">
	import { letterColor } from '#lib/letters.ts';

	let {
		letter,
		index,
		size = 'md'
	}: { letter: string; index: number; size?: 'md' | 'lg' } = $props();
</script>

<span class="letter {size}" style:--c={letterColor(index)}>{letter}</span>

<style>
	.letter {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: 2.5rem;
		height: 2.5rem;
		border-radius: 0.7rem;
		border: 2px solid var(--c);
		background: color-mix(in srgb, var(--c) 16%, var(--surface));
		color: var(--text);
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 1.3rem;
		line-height: 1;
	}
	.lg {
		width: 3rem;
		height: 3rem;
		border-radius: 0.8rem;
		font-size: 1.55rem;
	}
</style>
