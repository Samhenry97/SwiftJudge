<script lang="ts">
	import { problemName } from '#lib/letters.ts';
	import { enhance } from '$app/forms';
	import { formatTime } from '#lib/format.ts';
	import { getFeed } from '#lib/feed.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const feed = getFeed();
	const list = $derived(feed?.message?.team?.clarifications ?? []);
	const announcements = $derived(feed?.message?.announcements ?? []);
	const names = $derived(new Map(data.problems.map((p) => [p.id, problemName(p.letter, p.title)])));

	let question = $state('');
	let busy = $state(false);
	$effect.pre(() => {
		if (typeof form?.question === 'string') question = form.question;
	});

	// Opening this page counts as reading every answer so far.
	$effect(() => {
		const newest = Math.max(0, ...list.map((c) => c.answeredAt ?? 0));
		const key = `sj:clar-seen:${data.contest.id}`;
		if (newest > Number(localStorage.getItem(key) ?? 0)) {
			localStorage.setItem(key, String(newest));
			dispatchEvent(new Event('sj:clar-seen'));
		}
	});
</script>

<svelte:head><title>Clarifications · {data.contest.name} · SwiftJudge</title></svelte:head>

<div class="cols">
	<section>
		<h1>Clarifications</h1>
		{#if list.length}
			<ul class="list">
				{#each list as c (c.id)}
					<li class="card">
						<p class="meta dim">
							{c.problemId ? (names.get(c.problemId) ?? '') : 'General'}
							· {formatTime(c.createdAt)}
							{#if c.public}<span class="tag">To everyone</span>{/if}
							{#if c.mine}<span class="tag">Yours</span>{/if}
						</p>
						<p class="q">{c.question}</p>
						{#if c.answer}
							<p class="a"><strong>Answer:</strong> {c.answer}</p>
						{:else}
							<p class="dim">Waiting for an answer.</p>
						{/if}
					</li>
				{/each}
			</ul>
		{:else}
			<p class="dim">No questions yet.</p>
		{/if}

		{#if announcements.length}
			<h2>Announcements</h2>
			<ul class="list">
				{#each announcements as a (a.id)}
					<li class="card">
						<p class="meta dim">{formatTime(a.at)}</p>
						<p class="q">{a.body}</p>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section>
		<h2>Ask the judges</h2>
		{#if form?.asked}<p class="notice" role="status">Sent.</p>{/if}
		{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
		<form
			method="POST"
			action="?/ask"
			class="stack"
			use:enhance={() => {
				busy = true;
				return async ({ result, update }) => {
					await update({ reset: false });
					if (result.type === 'success') question = '';
					busy = false;
				};
			}}
		>
			<label class="field">
				<span>About</span>
				<select name="problem">
					<option value="">The contest in general</option>
					{#each data.problems as p (p.id)}
						<option value={p.id}>{p.letter}: {p.title}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				<span>Question</span>
				<textarea name="question" rows="5" maxlength={data.max} bind:value={question} required
				></textarea>
			</label>
			<button class="btn primary" disabled={busy || !question.trim()}>
				{busy ? 'Sending...' : 'Send'}
			</button>
		</form>
	</section>
</div>

<style>
	.cols {
		display: grid;
		grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
		gap: 2rem;
		align-items: start;
	}
	@media (max-width: 50rem) {
		.cols {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	h1 {
		margin-top: 0;
	}
	.list {
		list-style: none;
		padding: 0;
		display: grid;
		gap: 0.75rem;
	}
	.meta {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		flex-wrap: wrap;
		margin: 0 0 0.4rem;
		font-size: 0.85rem;
	}
	.q,
	.a {
		white-space: pre-wrap;
		margin: 0.3rem 0;
	}
</style>
