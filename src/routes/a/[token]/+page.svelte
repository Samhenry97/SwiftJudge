<script lang="ts">
	import { page } from '$app/state';
	import LiveScoreboard from '#lib/components/LiveScoreboard.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.title} · SwiftJudge</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="wrap wide">
	<LiveScoreboard
		title={data.title}
		initial={data.message}
		socket={data.socket}
		ticketUrl="/a/{page.params.token}/live"
		projector={data.projector}
		theme={data.theme}
		sponsors={data.sponsors}
	/>
	{#if !data.projector}
		<p class="dim more"><a href="?projector">Projector mode</a></p>
	{/if}
</div>

<style>
	.wide {
		max-width: none;
	}
	.more {
		margin-top: 1rem;
	}
</style>
