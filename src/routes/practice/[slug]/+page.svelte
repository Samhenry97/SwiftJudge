<script lang="ts">
	import Statement from '#lib/components/Statement.svelte';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import SampleList from '#lib/components/solve/SampleList.svelte';
	import SolvePanel from '#lib/components/solve/SolvePanel.svelte';
	import TestBoxPanel from '#lib/components/solve/TestBoxPanel.svelte';
	import { fileUrl } from '#lib/problem-urls.ts';
	import { formatTime } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const p = $derived(data.problem);
	const KIND = { standard: '', interactive: 'Interactive', testbox: 'Test box' };
	const size = (b: number) =>
		b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`;
</script>

<svelte:head><title>{p.title} · Practice · SwiftJudge</title></svelte:head>

<div class="wrap">
	<p class="crumbs"><a href="/practice">Practice</a></p>
	<h1>{p.title}</h1>
	<p class="dim meta">
		{data.limits.timeMs / 1000} s · {data.limits.memoryMb} MB
		{#if KIND[p.kind]}· {KIND[p.kind]}{/if}
		{#if p.difficulty}· Difficulty {p.difficulty}{/if}
		· Solved by {data.solvers}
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
							<a href={fileUrl(p.slug, data.version, a.name)} download>{a.name}</a>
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
			{#if data.signedIn}
				<SolvePanel
					languages={data.languages}
					samples={data.samples}
					interactive={p.kind === 'interactive'}
					storageKey="practice:{p.slug}"
					{form}
				/>
			{:else if data.contestLogin}
				<p class="card">
					Practice needs a site account. Contest logins can only read problems here.
				</p>
			{:else}
				<p class="card">
					<a href="/signin?next=/practice/{p.slug}">Sign in</a> to run your code and submit.
				</p>
			{/if}

			{#if data.testbox}
				<TestBoxPanel
					cap={data.testbox.cap}
					left={data.testbox.left}
					queries={data.testbox.queries}
					canQuery={data.signedIn}
					{form}
				/>
			{/if}

			{#if data.mine.length}
				<section class="mine">
					<h2>Your submissions</h2>
					<ul>
						{#each data.mine as s (s.id)}
							<li>
								<a href="/practice/s/{s.id}">{formatTime(s.createdAt)}</a>
								<span class="dim">{s.language}</span>
								<VerdictTag verdict={s.verdict} state={s.state} />
							</li>
						{/each}
					</ul>
				</section>
			{/if}
		</aside>
	</div>
</div>

<style>
	.crumbs {
		margin: 0;
		font-size: 0.9rem;
	}
	h1 {
		margin-top: 0.25rem;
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
</style>
