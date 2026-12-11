<script lang="ts">
	import ProblemLetter from '#lib/components/ProblemLetter.svelte';
	import Statement from '#lib/components/Statement.svelte';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import SampleList from '#lib/components/solve/SampleList.svelte';
	import SolvePanel from '#lib/components/solve/SolvePanel.svelte';
	import ProblemAbout from '#lib/components/solve/ProblemAbout.svelte';
	import ProblemFacts from '#lib/components/solve/ProblemFacts.svelte';
	import SolveSplit from '#lib/components/solve/SolveSplit.svelte';
	import ResultCard, { type LiveState } from '#lib/components/solve/ResultCard.svelte';
	import TestBoxPanel from '#lib/components/solve/TestBoxPanel.svelte';
	import { fileUrl } from '#lib/problem-urls.ts';
	import { formatHm } from '#lib/clock.ts';
	import { formatTime } from '#lib/format.ts';
	import { getFeed, mergeSubmissions } from '#lib/feed.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const p = $derived(data.problem);
	const base = $derived(`/c/${data.contest.slug}`);
	const size = (b: number) =>
		b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`;

	const feed = getFeed();
	const mine = $derived(
		mergeSubmissions(data.mine, feed?.message?.team?.submissions, (s) =>
			s.problemId === p.id ? { ...s, language: '' } : null
		)
	);
	// The submission you just sent, followed live over the feed socket.
	const submitted = $derived((form?.submitted as string | undefined) ?? null);
	const live = $derived.by((): LiveState | null => {
		if (!submitted || !feed) return null;
		const s = feed.message?.team?.submissions.find((x) => x.id === submitted);
		return {
			state: s?.state ?? 'queued',
			verdict: s?.verdict ?? null,
			progress: feed.progress[submitted] ?? null,
			connected: feed.connected
		};
	});

	/** Solved, with your first accepted run, or else your latest verdict. */
	const status = $derived.by(() => {
		const ac = mine.filter((s) => s.state === 'done' && s.verdict === 'AC').at(-1);
		if (ac) return { solved: true as const, href: `${base}/s/${ac.id}` };
		const last = mine[0];
		if (!last) return null;
		return { solved: false as const, href: `${base}/s/${last.id}`, ...last };
	});

	const when = (s: { contestTimeMs: number | null; createdAt: number }) =>
		s.contestTimeMs === null ? formatTime(s.createdAt) : formatHm(s.contestTimeMs);
</script>

<svelte:head>
	<title>{data.letter}: {p.title} · {data.contest.name} · SwiftJudge</title>
</svelte:head>

<SolveSplit>
	{#snippet problem()}
		<h1>
			<ProblemLetter letter={data.letter} index={data.index} size="lg" />
			{p.title}
		</h1>
		<ProblemFacts
			timeMs={data.limits.timeMs}
			timeMode={data.limits.timeMode}
			memoryMb={data.limits.memoryMb}
			kind={p.kind}
			{status}
		/>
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
			<h2 class="samples">Samples</h2>
			<SampleList samples={data.samples} interactive={p.kind === 'interactive'} />
		{/if}
		<ProblemAbout tags={data.tags} />
	{/snippet}

	{#snippet work()}
		{#if data.isTeam}
			<SolvePanel
				languages={data.languages}
				samples={data.samples}
				interactive={p.kind === 'interactive'}
				storageKey="contest:{data.contest.id}:{p.id}"
				limits={data.limits}
				{form}
			>
				{#snippet result()}
					{#if submitted}
						{#key submitted}
							<ResultCard
								id={submitted}
								statusUrl="{base}/s/{submitted}/status"
								href="{base}/s/{submitted}"
								{live}
								afterContest={!!form?.afterContest}
							/>
						{/key}
					{/if}
				{/snippet}
			</SolvePanel>
		{:else}
			<p class="card dim">
				{#if !data.signedIn && data.contest.visibility === 'open'}
					<a href="/signin?next=/c/{data.contest.slug}">Sign in</a> and join the contest to submit.
				{:else}
					Teams write and submit code here.
				{/if}
			</p>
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
					{#each mine.slice(0, 3) as s (s.id)}
						<li>
							<a href="{base}/s/{s.id}" class="num">{when(s)}</a>
							{#if s.language}<span class="dim">{s.language}</span>{/if}
							<VerdictTag verdict={s.verdict} state={s.state} />
							{#if s.afterContest}<span class="tag dim">After contest</span>{/if}
						</li>
					{/each}
				</ul>
				{#if mine.length > 3}
					<p><a href="{base}/submissions?problem={data.letter}">See all</a></p>
				{/if}
			</section>
		{/if}
	{/snippet}
</SolveSplit>

<style>
	h1 {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin-top: 0;
	}
	:global(.problem) h2,
	.mine h2 {
		font-size: 1.15rem;
	}
	.mine {
		margin-top: 2rem;
	}
	.samples {
		margin-top: 2.25rem;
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
