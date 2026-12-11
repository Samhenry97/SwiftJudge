<script lang="ts">
	import { letterColor } from '#lib/letters.ts';

	let {
		letter,
		index,
		size = 'md',
		solved = false
	}: { letter: string; index: number; size?: 'sm' | 'md' | 'lg'; solved?: boolean } = $props();
</script>

<span class="letter {size}" class:solved style:--c={letterColor(index)}>
	{letter}{#if solved}<span class="tick" aria-hidden="true">
			<svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.6l4.5-5" /></svg>
		</span>{/if}
</span>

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
	.solved {
		position: relative;
	}
	.tick {
		position: absolute;
		right: -0.4rem;
		bottom: -0.4rem;
		display: grid;
		place-items: center;
		width: 1.05rem;
		height: 1.05rem;
		border-radius: 999px;
		border: 2px solid var(--surface);
		background: var(--verdict-accepted);
	}
	.tick svg {
		width: 0.7rem;
		height: 0.7rem;
		fill: none;
		stroke: var(--surface);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.sm {
		width: 2rem;
		height: 2rem;
		border-radius: 0.55rem;
		font-size: 1.05rem;
	}
	.lg {
		width: 3rem;
		height: 3rem;
		border-radius: 0.8rem;
		font-size: 1.55rem;
	}
</style>
