<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatTime } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const STATE: Record<string, string> = {
		running: 'Running',
		ready: 'Ready to review',
		applied: 'Applied',
		discarded: 'Discarded'
	};
</script>

<svelte:head><title>Rejudges · {data.contest.name}</title></svelte:head>

{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
{#if form?.done}<p class="notice" role="status">{form.done}</p>{/if}

<section class="card start">
	<h2>Start a rejudge</h2>
	<p class="dim">
		Submissions are judged again against the problem version the contest uses now. New submissions
		always go first.
	</p>
	<form method="POST" action="?/start" use:enhance class="row">
		<select name="target" aria-label="What to rejudge">
			{#each data.problems as p (p.id)}<option value={p.id}>Problem {p.letter}</option>{/each}
			{#if data.canManage}<option value="contest">The whole contest</option>{/if}
		</select>
		<label class="check">
			<input type="checkbox" name="preview" checked /> Preview before applying
		</label>
		<button class="btn primary">Rejudge</button>
	</form>
</section>

{#if data.rejudges.length}
	{#each data.rejudges as r (r.id)}
		<section class="card item">
			<div class="row top">
				<strong>
					{r.scope === 'contest'
						? 'Whole contest'
						: r.scope === 'problem'
							? `Problem ${r.letter}`
							: 'One submission'}
				</strong>
				<span>{STATE[r.state] ?? r.state}</span>
				<span class="dim">{r.done} of {r.total} judged · {r.by} · {formatTime(r.createdAt)}</span>
			</div>
			{#if r.state === 'ready'}
				{#if r.changes.length}
					<p>{r.changes.length} verdict{r.changes.length === 1 ? '' : 's'} would change:</p>
					<ul>
						{#each r.changes as c (c.submissionId)}
							<li>
								<a href="/c/{data.contest.slug}/judge/s/{c.submissionId}">{c.team}, {c.letter}</a>:
								{c.from} to {c.to}
							</li>
						{/each}
					</ul>
				{:else}
					<p>No verdicts would change.</p>
				{/if}
				{#if data.canManage}
					<div class="row">
						<form method="POST" action="?/apply" use:enhance>
							<input type="hidden" name="id" value={r.id} />
							<button class="btn primary small">Apply</button>
						</form>
						<form method="POST" action="?/discard" use:enhance>
							<input type="hidden" name="id" value={r.id} />
							<button class="btn small">Discard</button>
						</form>
					</div>
				{:else}
					<p class="dim">A contest admin applies or discards it.</p>
				{/if}
			{/if}
		</section>
	{/each}
{:else}
	<p class="dim">No rejudges yet.</p>
{/if}

<style>
	.start {
		margin-bottom: 1.5rem;
	}
	.start h2 {
		margin-top: 0;
	}
	.start .row {
		gap: 0.75rem;
		flex-wrap: wrap;
		align-items: center;
	}
	.check {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
	}
	.item {
		margin-bottom: 0.75rem;
	}
	.top {
		gap: 1rem;
		flex-wrap: wrap;
		align-items: baseline;
	}
	.item .row {
		gap: 0.5rem;
	}
</style>
