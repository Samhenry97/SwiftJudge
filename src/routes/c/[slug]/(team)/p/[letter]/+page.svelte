<script lang="ts">
	import Statement from '#lib/components/Statement.svelte';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import SampleList from '#lib/components/solve/SampleList.svelte';
	import SolvePanel from '#lib/components/solve/SolvePanel.svelte';
	import TestBoxPanel from '#lib/components/solve/TestBoxPanel.svelte';
	import { fileUrl } from '#lib/problem-urls.ts';
	import { formatHm } from '#lib/clock.ts';
	import { formatTime } from '#lib/format.ts';
	import { getFeed, mergeSubmissions } from '#lib/feed.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const p = $derived(data.problem);
	const base = $derived(`/c/${data.contest.slug}`);
	const KIND = { standard: '', interactive: 'Interactive', testbox: 'Test box' };
	const size = (b: number) =>
		b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`;

	const feed = getFeed();
	const mine = $derived(
		mergeSubmissions(data.mine, feed?.message?.team?.submissions, (s) =>
			s.problemId === p.id ? { ...s, language: '' } : null
		)
	);
	const when = (s: { contestTimeMs: number | null; createdAt: number }) =>
		s.contestTimeMs === null ? formatTime(s.createdAt) : formatHm(s.contestTimeMs);
</script>

<svelte:head>
	<title>{data.letter}: {p.title} · {data.contest.name} · SwiftJudge</title>
</svelte:head>

<h1>
	<span class="letter" style:--balloon={data.color ?? 'var(--line)'}>{data.letter}</span>
	{p.title}
</h1>
<p class="dim meta">
	{data.limits.timeMs / 1000} s · {data.limits.memoryMb} MB
	{#if KIND[p.kind]}· {KIND[p.kind]}{/if}
	{#each data.tags as t (t)}<span class="tag">{t}</span>{/each}
</p>

<div class="layout">
	<article class="problem">
		<Statement html={data.statement} />
		{#if data.attachments.length}
			<h2>Attachments</h2>
			<ul>
				{#each data.attachments as a (a.name)}
					<li>
						<a href={fileUrl(data.slug, data.version, a.name)} download>{a.name}</a>
						<span class="dim">{size(a.size)}</span>
					</li>
				{/each}
			</ul>
		{/if}
		{#if data.samples.length}
			<h2>Samples</h2>
			<SampleList samples={data.samples} interactive={p.kind === 'interactive'} />
		{/if}
	</article>

	<aside class="work">
		{#if data.isTeam}
			{#if form?.submitted}
				<p class="notice" role="status">
					{form.afterContest
						? "Submitted. It came in after the contest, so it won't change the board."
						: 'Submitted.'}
				</p>
			{/if}
			<SolvePanel
				languages={data.languages}
				samples={data.samples}
				interactive={p.kind === 'interactive'}
				storageKey="contest:{data.contest.id}:{p.id}"
				{form}
			/>
		{:else}
			<p class="card dim">Teams write and submit code here.</p>
		{/if}

		{#if data.testbox}
			<TestBoxPanel
				cap={data.testbox.cap}
				left={data.testbox.left}
				queries={data.testbox.queries}
				canQuery={data.isTeam}
				{form}
			/>
			{#if data.testbox.penaltyMinutes}
				<p class="dim small">
					Each query adds {data.testbox.penaltyMinutes} penalty minutes if you solve this problem.
				</p>
			{/if}
		{/if}

		{#if mine.length}
			<section class="mine">
				<h2>Your submissions</h2>
				<ul>
					{#each mine as s (s.id)}
						<li>
							<a href="{base}/s/{s.id}" class="num">{when(s)}</a>
							{#if s.language}<span class="dim">{s.language}</span>{/if}
							<VerdictTag verdict={s.verdict} state={s.state} />
							{#if s.afterContest}<span class="tag dim">After contest</span>{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	</aside>
</div>

<style>
	h1 {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin-top: 0;
	}
	.letter {
		display: inline-grid;
		place-items: center;
		width: 2.4rem;
		height: 2.4rem;
		border-radius: 50%;
		border: var(--outline);
		box-shadow: inset 0 -0.4rem 0 var(--balloon);
		font-size: 1.2rem;
		flex: none;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		align-items: center;
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 2rem;
		align-items: start;
	}
	@media (max-width: 60rem) {
		.layout {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.problem h2,
	.mine h2 {
		font-size: 1.15rem;
	}
	.mine {
		margin-top: 2rem;
	}
	.mine ul {
		list-style: none;
		padding: 0;
		display: grid;
		gap: 0.4rem;
	}
	.mine li {
		display: flex;
		gap: 0.75rem;
		align-items: center;
	}
	.small {
		font-size: 0.85rem;
	}
</style>
