<script lang="ts">
	/**
	 * Test box queries (PLAN.md section 7.2): send the hidden program an input and see what it
	 * prints. Every query is kept, and the newest show here. The page provides `?/query`.
	 */
	import { enhance } from '$app/forms';
	import { formatTime } from '#lib/format.ts';

	type Query = {
		id: string;
		createdAt: number;
		verdict: string;
		timeMs: number;
		input: string;
		inputCut: boolean;
		output: string;
		outputCut: boolean;
	};
	type Props = {
		cap: number | null;
		left: number | null;
		queries: Query[];
		form: Record<string, unknown> | null | undefined;
		canQuery: boolean;
	};
	let { cap, left, queries, form, canQuery }: Props = $props();

	let query = $state('');
	let busy = $state(false);
	$effect.pre(() => {
		if (typeof form?.query === 'string') query = form.query;
	});

	const PROBLEM: Record<string, string> = {
		TLE: 'The program ran out of time on that input.',
		MLE: 'The program ran out of memory on that input.',
		RE: 'The program crashed on that input.',
		OLE: 'The program wrote too much on that input.'
	};
	const error = $derived((form?.queryError ?? '') as string);
</script>

<section class="testbox">
	<h2>Test box</h2>
	<p class="dim">
		Send the hidden program an input to see what it prints. When you've worked out what it does,
		solve the problem with a normal submission.
		{#if cap !== null}You have {left} of {cap} queries left.{/if}
	</p>
	{#if canQuery}
		<form
			method="POST"
			action="?/query"
			use:enhance={() => {
				busy = true;
				return async ({ update }) => {
					await update({ reset: false });
					busy = false;
				};
			}}
		>
			<label class="field">
				<span>Query</span>
				<textarea name="query" rows="4" spellcheck="false" bind:value={query}></textarea>
			</label>
			<button class="btn primary" disabled={busy || left === 0}>
				{busy ? 'Sending...' : 'Send query'}
			</button>
			{#if error}<p class="error" role="alert">{error}</p>{/if}
		</form>
	{/if}

	{#if queries.length}
		<h3>Your queries</h3>
		<ol class="queries">
			{#each queries as q (q.id)}
				<li>
					<span class="dim when">{formatTime(q.createdAt)}</span>
					<div class="io">
						<span class="label">You sent</span>
						<span class="label">It printed</span>
						<pre>{q.input}{#if q.inputCut}<span class="dim">…</span>{/if}</pre>
						<pre>{q.output || '(nothing)'}{#if q.outputCut}<span class="dim">…</span>{/if}</pre>
					</div>
					{#if PROBLEM[q.verdict]}<p class="dim">{PROBLEM[q.verdict]}</p>{/if}
				</li>
			{/each}
		</ol>
	{/if}
</section>

<style>
	.testbox {
		margin-top: 2rem;
	}
	.testbox h2 {
		font-size: 1.15rem;
	}
	h3 {
		font-size: 1rem;
		margin-top: 1.25rem;
	}
	.queries {
		list-style: none;
		padding: 0;
		display: grid;
		gap: 0.75rem;
	}
	.label {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--text-dim);
	}
	.when {
		font-size: 0.8rem;
	}
	.io {
		display: grid;
		grid-template-columns: 1fr 1fr;
		column-gap: 0.5rem;
	}
	pre {
		margin: 0.1rem 0 0;
		padding: 0.4rem 0.6rem;
		background: var(--surface-sunk);
		border-radius: var(--radius);
		font-family: var(--font-mono);
		font-size: 0.8rem;
		max-height: 12rem;
		overflow: auto;
	}
	textarea {
		font-family: var(--font-mono);
		font-size: 0.85rem;
	}
</style>
