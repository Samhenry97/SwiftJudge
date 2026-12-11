<script lang="ts">
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { formatTime } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Your submissions · Practice · SwiftJudge</title></svelte:head>

<div class="wrap">
	<p class="crumbs">
		<a href="/practice">Practice</a>
		{#if data.problem}· <a href="/practice/{data.problem.slug}">{data.problem.title}</a>{/if}
	</p>
	<h1>Your submissions</h1>
	{#if data.problem}
		<p class="dim">On {data.problem.title} only. <a href="/practice/submissions">Show all</a></p>
	{/if}
	{#if data.rows.length}
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>When</th><th>Problem</th><th>Language</th><th>Verdict</th><th class="num">Time</th>
					</tr>
				</thead>
				<tbody>
					{#each data.rows as r (r.id)}
						<tr>
							<td><a href="/practice/s/{r.id}">{formatTime(r.createdAt)}</a></td>
							<td><a href="/practice/{r.slug}">{r.title}</a></td>
							<td>{r.language}</td>
							<td><VerdictTag verdict={r.verdict} state={r.state} /></td>
							<td class="num">{r.timeMs !== null ? `${r.timeMs} ms` : ''}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if data.more}
			<p>
				<a href="?{data.problem ? `problem=${data.problem.slug}&` : ''}before={data.more}">Older</a>
			</p>
		{/if}
	{:else}
		<p class="dim">Nothing yet. <a href="/practice">Pick a problem</a> to start.</p>
	{/if}
</div>

<style>
	.crumbs {
		margin: 0;
		font-size: 0.9rem;
	}
</style>
