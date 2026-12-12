<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { formatHm } from '#lib/clock.ts';
	import { formatSize, formatTime } from '#lib/format.ts';
	import { getFeed } from '#lib/feed.svelte.ts';
	import { VERDICT_NAMES, isVerdict } from '#lib/verdicts.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const s = $derived(data.sub);
	const base = $derived(`/c/${data.contest.slug}`);

	// When the feed says the verdict changed, load the details that come with it.
	const feed = getFeed();
	const live = $derived(feed?.message?.team?.submissions.find((x) => x.id === s.id));
	$effect(() => {
		if (live && (live.state !== s.state || live.verdict !== s.verdict)) invalidateAll();
	});
</script>

<svelte:head><title>Submission · {data.contest.name} · SwiftJudge</title></svelte:head>

<p class="crumbs">
	<a href="{base}/submissions">Your submissions</a>
	{#if data.problem.letter}/ <a href="{base}/p/{data.problem.letter}">
			{data.problem.letter}: {data.problem.title}
		</a>{/if}
</p>
<div class="head">
	<h1>Submission</h1>
	<VerdictTag verdict={s.verdict} state={s.state} />
	{#if s.afterContest}<span class="tag dim">After contest</span>{/if}
</div>
<p class="dim">
	{data.language} ·
	{s.contestTimeMs === null ? formatTime(s.createdAt) : `at ${formatHm(s.contestTimeMs)}`}
	{#if s.timeMs !== null}· {s.timeMs} ms · {Math.round((s.memoryKb ?? 0) / 1024)} MB{/if}
</p>
<p role="status">
	{#if s.state !== 'done' || !s.verdict}
		Waiting for a judge. The verdict shows here when it's ready.
	{:else if isVerdict(s.verdict)}
		{VERDICT_NAMES[s.verdict]}.
	{/if}
	{#if s.afterContest}This came in after the contest, so it doesn't change the board.{/if}
</p>

{#if s.note}
	<h2>Note from the judges</h2>
	<p class="card note">{s.note}</p>
{/if}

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
	.note {
		white-space: pre-wrap;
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
