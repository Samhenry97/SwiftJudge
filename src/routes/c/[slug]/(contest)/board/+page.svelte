<script lang="ts">
	import LiveScoreboard from '#lib/components/LiveScoreboard.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Board · {data.contest.name}</title></svelte:head>

<div class="board-page">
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
	/* Here the board lines up with the tabs above it, rather than shrinking to its columns. */
	.board-page :global(.scroll) {
		width: auto;
	}
	.board-page :global(.scroll table) {
		width: 100%;
	}
	.links {
		display: flex;
		gap: 1rem;
		margin-top: 1rem;
	}
</style>
