<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { formatSize, formatTime } from '#lib/format.ts';
	import { VERDICT_NAMES, isVerdict } from '#lib/verdicts.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const s = $derived(data.sub);

	// Check again until the verdict is in. Live updates over a socket come with the team pages.
	$effect(() => {
		if (s.state === 'done') return;
		const t = setInterval(() => invalidateAll(), 1500);
		return () => clearInterval(t);
	});
</script>

<svelte:head><title>Submission · {data.problem.title} · SwiftJudge</title></svelte:head>

<div class="wrap">
	<p class="crumbs">
		<a href="/practice">Practice</a> /
		<a href="/practice/{data.problem.slug}">{data.problem.title}</a>
	</p>
	<div class="head">
		<h1>Submission</h1>
		<VerdictTag verdict={s.verdict} state={s.state} />
	</div>
	<p class="dim">
		{data.language} · {formatTime(s.createdAt)}
		{#if s.timeMs !== null}· {s.timeMs} ms · {Math.round((s.memoryKb ?? 0) / 1024)} MB{/if}
	</p>
	<p role="status">
		{#if s.state !== 'done'}
			Waiting for a judge. This page updates by itself.
		{:else if s.verdict && isVerdict(s.verdict)}
			{VERDICT_NAMES[s.verdict]}.
		{/if}
	</p>

	{#if s.compileOutput}
		<h2>Compiler output</h2>
		<pre class="block">{s.compileOutput}</pre>
	{/if}

	{#if data.samples.length}
		<h2>Samples</h2>
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>Sample</th><th>Verdict</th><th class="num">Time</th><th class="num">Memory</th>
					</tr>
				</thead>
				<tbody>
					{#each data.samples as t, i (t.ord)}
						<tr>
							<td>{i + 1}</td>
							<td><VerdictTag verdict={t.verdict} /></td>
							<td class="num">{t.skipped ? '' : `${t.timeMs} ms`}</td>
							<td class="num">{t.skipped ? '' : `${Math.round(t.memoryKb / 1024)} MB`}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}

	<h2>Your code</h2>
	<pre class="block code">{data.source.text}</pre>
	{#if data.source.cut}
		<p class="dim">This shows the start. The whole file is {formatSize(data.source.size)}.</p>
	{/if}
</div>

<style>
	.crumbs {
		margin: 0;
		font-size: 0.9rem;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 1rem;
	}
	.block {
		padding: 0.6rem 0.8rem;
		background: var(--surface-sunk);
		border-radius: var(--radius);
		font-family: var(--font-mono);
		font-size: 0.85rem;
		overflow: auto;
		max-height: 36rem;
	}
</style>
