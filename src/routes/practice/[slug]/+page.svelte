<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Statement from '#lib/components/Statement.svelte';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import ProblemAbout from '#lib/components/solve/ProblemAbout.svelte';
	import EditLink from '#lib/components/solve/EditLink.svelte';
	import ProblemFacts from '#lib/components/solve/ProblemFacts.svelte';
	import SolveSplit from '#lib/components/solve/SolveSplit.svelte';
	import ResultCard from '#lib/components/solve/ResultCard.svelte';
	import SampleList from '#lib/components/solve/SampleList.svelte';
	import SolvePanel from '#lib/components/solve/SolvePanel.svelte';
	import TestBoxPanel from '#lib/components/solve/TestBoxPanel.svelte';
	import { fileUrl } from '#lib/problem-urls.ts';
	import { formatTime } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const p = $derived(data.problem);
	const submitted = $derived(form && 'submitted' in form ? (form.submitted as string) : null);
	const status = $derived.by(() => {
		if (data.solvedId) return { solved: true as const, href: `/practice/s/${data.solvedId}` };
		const last = data.mine[0];
		if (!last) return null;
		return { solved: false as const, href: `/practice/s/${last.id}`, ...last };
	});
	const size = (b: number) =>
		b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`;
</script>

<svelte:head><title>{p.title} · Practice · SwiftJudge</title></svelte:head>

<div class="wrap">
	<SolveSplit>
		{#snippet problem()}
			<p class="crumbs"><a href="/practice">Practice</a></p>
			<h1>
				{p.title}
				{#if data.editHref}<EditLink href={data.editHref} />{/if}
			</h1>
			<ProblemFacts
				timeMs={data.limits.timeMs}
				timeMode={data.limits.timeMode}
				memoryMb={data.limits.memoryMb}
				kind={p.kind}
				difficulty={p.difficulty}
				{status}
			/>
			<Statement html={data.statement} />
			{#if data.attachments.length}
				<h2>Attachments</h2>
				<ul>
					{#each data.attachments as a (a.name)}
						<li>
							<a href={fileUrl(p.slug, data.version, a.name)} download>{a.name}</a>
							<span class="dim">{size(a.size)}</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if data.samples.length}
				<h2 class="samples">Samples</h2>
				<SampleList samples={data.samples} interactive={p.kind === 'interactive'} />
			{/if}
			{#if data.testbox}
				<TestBoxPanel {...data.testbox} canQuery={data.signedIn} {form} />
			{/if}
			<ProblemAbout tags={data.tags} solvers={data.solvers} />
		{/snippet}

		{#snippet work()}
			{#if data.signedIn}
				<SolvePanel
					languages={data.languages}
					samples={data.samples}
					interactive={p.kind === 'interactive'}
					storageKey="practice:{p.slug}"
					limits={data.limits}
					{form}
				>
					{#snippet result()}
						{#if submitted}
							{#key submitted}
								<ResultCard
									id={submitted}
									statusUrl="/practice/s/{submitted}/status"
									href="/practice/s/{submitted}"
									ondone={() => invalidateAll()}
								/>
							{/key}
						{/if}
					{/snippet}
				</SolvePanel>
			{:else if data.contestLogin}
				<p class="card">
					Practice needs a site account. Contest logins can only read problems here.
				</p>
			{:else}
				<p class="card">
					<a href="/signin?next=/practice/{p.slug}">Sign in</a> to run your code and submit.
				</p>
			{/if}

			{#if data.mine.length}
				<section class="mine">
					<h2>Your submissions</h2>
					<ul>
						{#each data.mine.slice(0, 3) as s (s.id)}
							<li>
								<a href="/practice/s/{s.id}">{formatTime(s.createdAt)}</a>
								<span class="dim">{s.language}</span>
								<VerdictTag verdict={s.verdict} state={s.state} />
							</li>
						{/each}
					</ul>
					{#if data.mine.length > 3}
						<p><a href="/practice/submissions?problem={p.slug}">See all</a></p>
					{/if}
				</section>
			{/if}
		{/snippet}
	</SolveSplit>
</div>

<style>
	.crumbs {
		margin: 0;
		font-size: 0.9rem;
	}
	h1 {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin-top: 0.25rem;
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
</style>
