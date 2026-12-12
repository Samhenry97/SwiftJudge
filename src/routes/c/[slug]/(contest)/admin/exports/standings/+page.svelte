<script lang="ts">
	import Scoreboard from '#lib/components/Scoreboard.svelte';
	import SponsorStrip from '#lib/components/SponsorStrip.svelte';
	import { formatTime } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Standings · {data.contest.name}</title>
</svelte:head>

<div class="row no-print bar">
	<a href="../exports">Back to exports</a>
	<button class="btn primary small" type="button" onclick={() => print()}>Print</button>
</div>

<h1>{data.contest.name}{data.division ? `: ${data.division}` : ''}</h1>
<p class="dim">
	{data.final ? 'Final standings' : `Standings at ${formatTime(data.printedAt)}, before the end`}
</p>
<Scoreboard board={data.board} clock={data.clock} />
{#if data.sponsors.length}<SponsorStrip sponsors={data.sponsors} />{/if}

<style>
	.bar {
		gap: 1rem;
		align-items: center;
		margin-bottom: 1rem;
	}
	h1 {
		margin-bottom: 0.25rem;
	}
</style>
