<script lang="ts">
	import LiveScoreboard from '#lib/components/LiveScoreboard.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Board · {data.contest.name}</title></svelte:head>

<div class="wrap wide">
	<p class="crumb"><a href="/c/{data.contest.slug}">{data.contest.name}</a></p>
	<LiveScoreboard
		title="Scoreboard"
		initial={data.message}
		socket={data.socket}
		ticketUrl="/c/{data.contest.slug}/live"
	/>
	{#if data.audienceToken}
		<p class="dim links">
			<a href="/a/{data.audienceToken}">Audience link</a>
			<a href="/a/{data.audienceToken}?projector">Projector</a>
		</p>
	{/if}
</div>

<style>
	.wide {
		max-width: none;
	}
	.crumb {
		font-weight: 600;
		margin-bottom: 0.5rem;
	}
	.links {
		display: flex;
		gap: 1rem;
		margin-top: 1rem;
	}
</style>
