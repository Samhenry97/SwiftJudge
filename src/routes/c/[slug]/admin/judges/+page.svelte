<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import JudgeTable from '#lib/components/JudgeTable.svelte';
	import { formatSince } from '#lib/format.ts';
	import { RECENT_REFUSAL_MS } from '#lib/judges.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const fleet = $derived(data.fleet);
	const status = $derived(fleet?.status ?? null);
	const wanted = $derived(status ? status.pools.judge + status.pools.box : 0);
	const refusedRecently = $derived(
		!!fleet?.refused && data.now - fleet.refused.at < RECENT_REFUSAL_MS
	);

	// Judges start and stop on their own, so refresh every 15 seconds.
	$effect(() => {
		const t = setInterval(() => invalidateAll(), 15_000);
		return () => clearInterval(t);
	});
</script>

<svelte:head><title>Judges · {data.contest.name}</title></svelte:head>

{#if !fleet}
	<p class="error" role="alert">Can't reach the judges right now.</p>
{:else}
	{#if fleet.cap === 0}
		<p class="error" role="alert">
			Judging is turned off across the site. Submissions wait in the queue until a site admin turns
			it back on.
		</p>
	{:else if refusedRecently && fleet.refused}
		<p class="error" role="alert">
			The site's judge limit kept one of your judges from starting
			{formatSince(fleet.refused.at, data.now)} ago, {fleet.refused.count}
			{fleet.refused.count === 1 ? 'time' : 'times'} in the last hour. Submissions wait in the queue until
			a judge is free. If this keeps happening, ask a site admin to raise the limit.
		</p>
	{/if}

	<dl class="facts">
		<dt>Across the site</dt>
		<dd>
			{fleet.running} of {fleet.cap} judges running, shared by every contest.
			{#if fleet.running >= fleet.cap && fleet.cap > 0}<span class="tag full">
					At the limit
				</span>{/if}
		</dd>
		{#if status}
			<dt>Your queue</dt>
			<dd>{status.queued} waiting, {status.judging} judging</dd>
			<dt>Your pools</dt>
			<dd>
				{status.pools.judge} for submissions, {status.pools.box} for sample runs
				{#if wanted > fleet.cap && fleet.cap > 0}
					<br /><span class="warn">
						That's {wanted} judges, more than the site's limit of {fleet.cap}. At busy times some of
						them won't start.
					</span>
				{/if}
			</dd>
			<dt>Kept warm</dt>
			<dd>
				{status.warm.judge} for submissions, {status.warm.box} for sample runs, from
				{status.warmLeadMinutes} minutes before the start to the end.
				{#if status.warmNow}<strong>Warm now.</strong>{/if}
			</dd>
		{/if}
	</dl>
	<p>
		<a href="/c/{data.contest.slug}/admin/settings">Change pools and warm judges in Settings</a>
	</p>

	<h2>Running</h2>
	{#if form && 'stopError' in form}<p class="error" role="alert">{form.stopError}</p>{/if}
	{#if fleet.judges.length}
		<JudgeTable judges={fleet.judges} now={data.now} />
		<p class="dim">
			A stopped judge starts again if work is waiting. To run fewer, lower the pools in Settings.
		</p>
	{:else}
		<p class="dim">No judges running.</p>
	{/if}
{/if}

<style>
	.facts {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.5rem 1.5rem;
		margin: 0 0 1rem;
	}
	.facts dt {
		color: var(--text-dim);
		font-weight: 600;
	}
	.facts dd {
		margin: 0;
	}
	.full {
		color: var(--coral);
		margin-left: 0.4rem;
	}
	.warn {
		color: var(--coral);
	}
</style>
