<script lang="ts">
	import { ROLE_NAMES } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>{data.contest.name} · SwiftJudge</title></svelte:head>

<div class="wrap">
	<h1>{data.contest.name}</h1>
	<p class="row">
		{#if data.role}<span class="tag">{ROLE_NAMES[data.role]}</span>{/if}
		{#if data.contest.state === 'closed'}<span class="tag dim">Closed</span>{/if}
	</p>
	{#if data.canManage || data.role === 'judge'}
		<p class="row">
			{#if data.canManage}<a class="btn" href="/c/{data.contest.slug}/admin">
					Manage this contest
				</a>{/if}
			<a class="btn" href="/c/{data.contest.slug}/judge">Judge</a>
		</p>
	{/if}
	{#if data.role || data.contest.visibility === 'open' || data.canManage}
		<p><a class="btn" href="/c/{data.contest.slug}/board">Scoreboard</a></p>
	{/if}
	<p class="dim">Problems and submissions for teams arrive with the team side.</p>
</div>
