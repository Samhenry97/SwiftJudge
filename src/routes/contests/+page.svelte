<script lang="ts">
	import ContestList from '#lib/components/ContestList.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Contests · SwiftJudge</title>
</svelte:head>

<div class="wrap">
	<h1>Contests</h1>
	{#if data.contests.length}
		<ContestList contests={data.contests} now={data.now} />
		<Pager info={data.pager} label="Contest pages" />
	{:else}
		<p class="dim">No open contests right now.</p>
	{/if}
</div>
