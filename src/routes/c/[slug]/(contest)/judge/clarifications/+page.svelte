<script lang="ts">
	import { problemName } from '#lib/letters.ts';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { LiveBoard } from '#lib/live.svelte.ts';
	import { formatTime } from '#lib/format.ts';
	import { remembered } from '#lib/remember.svelte.ts';
	import type { FeedMessage } from '#lib/board.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// Reload when a team asks something or another judge answers.
	// svelte-ignore state_referenced_locally
	const feed = new LiveBoard<FeedMessage>(
		data.feed.message,
		data.feed.socket,
		`/c/${data.contest.slug}/live?feed=1`
	);
	$effect(() => feed.start());
	// svelte-ignore state_referenced_locally
	let known = data.feed.message?.staff?.clarifications ?? '';
	$effect(() => {
		const now = feed.message?.staff?.clarifications;
		if (now !== undefined && now !== known) {
			known = now;
			invalidateAll();
		}
	});

	const names = $derived(new Map(data.problems.map((p) => [p.id, problemName(p.letter, p.title)])));
	// svelte-ignore state_referenced_locally
	const which = remembered('clarifications', data.show);
	const shown = $derived(
		which.value === 'open'
			? data.clarifications.filter((c) => c.answer === null)
			: data.clarifications
	);
	const open = $derived(data.clarifications.filter((c) => c.answer === null).length);

	/** Answers being typed, by clarification. */
	let drafts = $state<Record<string, string>>({});
	let announcement = $state('');
</script>

<svelte:head><title>Clarifications · {data.contest.name} · SwiftJudge</title></svelte:head>

<div class="cols">
	<section>
		<div class="row top">
			<h1>Clarifications</h1>
			<div class="seg" role="group" aria-label="Which questions">
				<button class:on={which.value === 'open'} onclick={() => (which.value = 'open')}>
					Unanswered ({open})
				</button>
				<button class:on={which.value === 'all'} onclick={() => (which.value = 'all')}>All</button>
			</div>
		</div>
		{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
		{#if shown.length}
			<ul class="list">
				{#each shown as c (c.id)}
					<li class="card">
						<p class="meta dim">
							<strong>{c.team}</strong>
							{#if c.alias}<span class="mono">{c.alias}</span>{/if}
							· {c.problemId ? (names.get(c.problemId) ?? '?') : 'General'}
							· {formatTime(c.createdAt)}
						</p>
						<p class="q">{c.question}</p>
						{#if c.answer !== null}
							<p class="a">
								<strong>{c.public ? 'Answered to everyone:' : 'Answered to this team:'}</strong>
								{c.answer}
							</p>
						{/if}
						<form method="POST" action="?/answer" use:enhance class="stack answer">
							<input type="hidden" name="id" value={c.id} />
							<div class="row canned">
								{#each data.canned as text (text)}
									<button type="button" class="btn small" onclick={() => (drafts[c.id] = text)}>
										{text}
									</button>
								{/each}
							</div>
							<label class="field">
								<span class="sr-only">Answer</span>
								<textarea
									name="answer"
									rows="2"
									maxlength={data.max.answer}
									placeholder={c.answer === null ? 'Your answer' : 'Change the answer'}
									bind:value={drafts[c.id]}></textarea>
							</label>
							<div class="row">
								<label class="row check">
									<input type="checkbox" name="public" checked={c.public} />
									Send to every team
								</label>
								<button class="btn primary small" disabled={!drafts[c.id]?.trim()}>
									{c.answer === null ? 'Answer' : 'Change answer'}
								</button>
							</div>
						</form>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="dim">
				{which.value === 'open' ? 'Every question has an answer.' : 'No questions yet.'}
			</p>
		{/if}
	</section>

	<section>
		<h2>Announcements</h2>
		<p class="dim">Every team sees these as a banner.</p>
		{#if form?.announceError}<p class="error" role="alert">{form.announceError}</p>{/if}
		<form
			method="POST"
			action="?/announce"
			class="stack"
			use:enhance={() =>
				async ({ result, update }) => {
					await update({ reset: false });
					if (result.type === 'success') announcement = '';
				}}
		>
			<label class="field">
				<span class="sr-only">Announcement</span>
				<textarea name="body" rows="3" maxlength={data.max.announcement} bind:value={announcement}
				></textarea>
			</label>
			<button class="btn primary" disabled={!announcement.trim()}>Post</button>
		</form>
		<ul class="list">
			{#each data.announcements as a (a.id)}
				<li class="card">
					<p class="meta dim">{formatTime(a.at)}</p>
					<p class="q">{a.body}</p>
					<form method="POST" action="?/unannounce" use:enhance>
						<input type="hidden" name="id" value={a.id} />
						<button class="link-btn">Delete</button>
					</form>
				</li>
			{/each}
		</ul>
	</section>
</div>

<style>
	.cols {
		display: grid;
		grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
		gap: 2rem;
		align-items: start;
	}
	@media (max-width: 55rem) {
		.cols {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.top {
		margin-bottom: 1rem;
		justify-content: space-between;
		align-items: center;
		flex-wrap: wrap;
	}
	h1 {
		margin: 0;
	}
	.seg {
		display: inline-flex;
		border: var(--outline);
		border-radius: var(--radius);
		overflow: hidden;
	}
	.seg button {
		border: 0;
		background: var(--surface);
		color: var(--text);
		padding: 0.35rem 0.8rem;
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	.seg button.on {
		background: var(--accent-fill);
		color: var(--on-accent);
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
	.answer {
		margin-top: 0.75rem;
	}
	.canned {
		gap: 0.3rem;
		flex-wrap: wrap;
	}
	.check {
		gap: 0.4rem;
		align-items: center;
		margin-right: auto;
	}
</style>
