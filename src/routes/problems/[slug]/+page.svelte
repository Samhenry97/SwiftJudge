<script lang="ts">
	import { DIFFICULTY_LEVELS, DIFFICULTY_NAMES } from '#lib/difficulty.ts';
	import { enhance } from '$app/forms';
	import Statement from '#lib/components/Statement.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let md = $state('');
	let html = $state('');
	$effect.pre(() => {
		md = data.statementMd;
		html = data.html;
	});

	// Re-render the preview a moment after typing stops.
	let timer: ReturnType<typeof setTimeout> | undefined;
	function onInput() {
		clearTimeout(timer);
		timer = setTimeout(async () => {
			const res = await fetch(`/problems/${data.problem.slug}/preview`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ md })
			});
			if (res.ok) html = ((await res.json()) as { html: string }).html;
		}, 400);
	}
</script>

{#if data.warnings.length}
	<div class="notice">
		<p><strong>Imported.</strong> A few things to check:</p>
		<ul>
			{#each data.warnings as w, i (i)}<li>{w}</li>{/each}
		</ul>
	</div>
{/if}

<form
	method="POST"
	action="?/statement"
	use:enhance={() =>
		async ({ update }) =>
			update({ reset: false })}
>
	{#if form?.statementError}<p class="error" role="alert">{form.statementError}</p>{/if}
	{#if form?.saved}<p class="notice" role="status">{form.saved}</p>{/if}
	<div class="top">
		<label class="field grow">
			<span>Title</span>
			<input name="title" required maxlength="200" value={data.title} />
		</label>
		<label class="field">
			<span>Kind</span>
			<select name="kind" value={data.kind}>
				<option value="standard">Standard</option>
				<option value="interactive">Interactive</option>
				<option value="testbox">Test box</option>
			</select>
		</label>
	</div>
	<div class="split">
		<label class="field">
			<span>Statement</span>
			<textarea name="statementMd" bind:value={md} oninput={onInput} rows="28" spellcheck="true"
			></textarea>
			<small>
				Markdown. Math goes in $...$ or $$...$$. Show an image with ![description](file.png) after
				uploading it under Files.
				{#if data.images.length}Images: {data.images.join(', ')}.{/if}
			</small>
		</label>
		<section class="preview card" aria-label="Preview">
			<Statement {html} />
		</section>
	</div>
	<button class="btn primary">Save statement</button>
</form>

<section class="card details">
	<h2>Difficulty and tags</h2>
	<p class="dim">These belong to the problem, not a version.</p>
	{#if form?.detailsError}<p class="error" role="alert">{form.detailsError}</p>{/if}
	{#if form?.detailsSaved}<p class="notice" role="status">Saved.</p>{/if}
	<form
		method="POST"
		action="?/details"
		use:enhance={() =>
			async ({ update }) =>
				update({ reset: false })}
	>
		<label class="field diff">
			<span>Difficulty</span>
			<select
				name="difficulty"
				value={data.problem.difficulty ? String(data.problem.difficulty) : ''}
			>
				<option value="">Not set</option>
				{#each DIFFICULTY_LEVELS as d (d)}<option value={String(d)}>
						{DIFFICULTY_NAMES[d]}
					</option>{/each}
			</select>
		</label>
		{#if data.tags.length}
			<div class="tags">
				{#each data.tags as t (t.id)}
					<label class="check">
						<input type="checkbox" name="tag" value={t.id} checked={data.myTags.includes(t.id)} />
						{t.name}
					</label>
				{/each}
			</div>
		{:else}
			<p class="dim">No tags yet. Site admins add them under Admin.</p>
		{/if}
		<button class="btn">Save</button>
	</form>
</section>

<style>
	.top {
		display: flex;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.grow {
		flex: 1;
		min-width: 16rem;
	}
	.split {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 1rem;
		align-items: start;
	}
	@media (max-width: 60rem) {
		.split {
			grid-template-columns: 1fr;
		}
	}
	textarea {
		font-family: var(--font-mono);
		font-size: 0.875rem;
	}
	.preview {
		max-height: 44rem;
		overflow: auto;
		margin-top: 1.6rem;
	}
	.details {
		margin-top: 2rem;
	}
	.details h2 {
		margin-top: 0;
	}
	.diff {
		max-width: 12rem;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		margin-bottom: 1rem;
	}
	.check {
		display: inline-flex;
		gap: 0.4rem;
		align-items: center;
		margin: 0 1rem 0.5rem 0;
	}
</style>
