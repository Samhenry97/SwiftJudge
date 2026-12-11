<script lang="ts">
	/** A difficulty as its name and a five-bar meter. */
	import { difficultyName } from '#lib/difficulty.ts';

	let { level, showName = true }: { level: number; showName?: boolean } = $props();

	const COLORS = ['var(--accent)', 'var(--sky)', 'var(--sun)', 'var(--orange)', 'var(--berry)'];
	const color = $derived(COLORS[Math.min(5, Math.max(1, level)) - 1]);
</script>

<span class="difficulty" style:--c={color} title="{difficultyName(level)}, {level} of 5">
	<span class="bars" aria-hidden="true">
		{#each [1, 2, 3, 4, 5] as i (i)}<span class:on={i <= level} style:height="{30 + i * 14}%"
			></span>{/each}
	</span>
	{#if showName}<span>{difficultyName(level)}</span>{:else}<span class="sr-only">
			{difficultyName(level)}
		</span>{/if}
</span>

<style>
	.difficulty {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		white-space: nowrap;
	}
	.bars {
		display: inline-flex;
		align-items: flex-end;
		gap: 2px;
		height: 0.85em;
	}
	.bars span {
		width: 3px;
		border-radius: 1px;
		background: color-mix(in srgb, var(--text-dim) 30%, transparent);
	}
	.bars span.on {
		background: var(--c);
	}
</style>
