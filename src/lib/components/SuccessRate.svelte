<script lang="ts">
	/** Share of people or teams who tried a problem and solved it, as a small bar and a percentage. */
	let { solved, tried, who }: { solved: number; tried: number; who: string } = $props();

	/** Below this many tries, the bar fades, so a rate from a handful of tries doesn't look solid. */
	const FEW_TRIED = 5;
	const rate = $derived(tried ? Math.round((100 * solved) / tried) : null);
</script>

{#if rate !== null}
	<span
		class="rate"
		class:few={tried < FEW_TRIED}
		title="{solved} of {tried} {who} who tried solved it"
	>
		<span class="bar" aria-hidden="true" style:--r="{rate}%"></span>
		{rate}%
	</span>
{/if}

<style>
	.rate {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
	}
	.bar {
		width: 3rem;
		height: 0.3rem;
		border-radius: 999px;
		background:
			linear-gradient(var(--text-dim), var(--text-dim)) left / var(--r) 100% no-repeat,
			color-mix(in srgb, var(--text-dim) 18%, transparent);
	}
	.few .bar {
		opacity: 0.4;
	}
</style>
