<script lang="ts">
	import { dev } from '$app/environment';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import JudgeTable from '#lib/components/JudgeTable.svelte';
	import { formatSince } from '#lib/format.ts';
	import { RECENT_REFUSAL_MS } from '#lib/judges.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const fleet = $derived(data.fleet);

	// Judges start and stop on their own, so refresh every 15 seconds.
	$effect(() => {
		const t = setInterval(() => invalidateAll(), 15_000);
		return () => clearInterval(t);
	});

	const keep =
		() =>
		async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) =>
			update({ reset: false });
</script>

<svelte:head><title>Judges · Admin · SwiftJudge</title></svelte:head>

{#if !fleet}
	<p class="error" role="alert">Can't reach the judge fleet right now.</p>
{:else}
	<p class="summary">
		<strong>{fleet.running} of {fleet.cap}</strong> judges running across the site.
		{#if fleet.running >= fleet.cap}<span class="tag full">At the limit</span>{/if}
	</p>

	<section class="card">
		<h2>Limits</h2>
		{#if form && 'limitsError' in form}<p class="error" role="alert">{form.limitsError}</p>{/if}
		{#if form && 'saved' in form}<p class="notice" role="status">{form.saved}</p>{/if}
		<form method="POST" action="?/limits" use:enhance={keep}>
			<div class="cols">
				<label class="field">
					<span>Most judges at once</span>
					<input name="cap" inputmode="numeric" required value={fleet.cap} />
					<small>
						{#if dev}
							Up to {fleet.ceiling}. Dev mode runs one judge in local Docker, whatever
							<span class="mono">wrangler.jsonc</span> says.
						{:else}
							Up to {fleet.ceiling}, the hard limit in <span class="mono">wrangler.jsonc</span>.
						{/if}
						0 stops all judging.
					</small>
				</label>
				<label class="field">
					<span>Practice judges</span>
					<input
						name="practiceBox"
						inputmode="numeric"
						required
						value={fleet.config.practice.box}
					/>
					<small>Up to {data.maxPractice}. They judge practice submissions and sample runs.</small>
				</label>
				<label class="field">
					<span>Practice judges kept warm</span>
					<input
						name="practiceWarm"
						inputmode="numeric"
						required
						value={fleet.config.practice.warm}
					/>
					<small>Warm judges run all day and night, roughly $0.60 a day each.</small>
				</label>
			</div>
			<p class="dim">
				A lower limit stops idle judges first, then busy ones, whose jobs go back on the queue.
				Contests set their own pool sizes and warm judges in their settings.
			</p>
			<button class="btn primary">Save limits</button>
		</form>
	</section>

	{#if form && 'stopError' in form}<p class="error" role="alert">{form.stopError}</p>{/if}

	{#each fleet.rooms as r (r.id)}
		<section class="room">
			<h2>
				{#if r.slug}<a href="/c/{r.slug}/admin/judges">{r.name}</a>{:else}{r.name}{/if}
			</h2>
			{#if r.status}
				<p class="dim">
					{r.status.queued} waiting, {r.status.judging} judging.
					{#if r.id === 'practice'}
						Pool of {r.status.pools.box}, {r.status.warm.box} kept warm.
					{:else}
						Pools of {r.status.pools.judge} for submissions and {r.status.pools.box} for sample runs.
						{#if r.status.warmNow}Warm now.{/if}
					{/if}
				</p>
			{/if}
			{#if r.refused && data.now - r.refused.at < RECENT_REFUSAL_MS}
				<p class="error">
					The site limit kept a judge from starting {formatSince(r.refused.at, data.now)} ago ({r
						.refused.count} in the last hour).
				</p>
			{/if}
			{#if r.judges.length}
				<JudgeTable judges={r.judges} now={data.now} practice={r.id === 'practice'} />
			{:else}
				<p class="dim">No judges running.</p>
			{/if}
		</section>
	{/each}
	<p class="dim">
		A stopped judge starts again if work is waiting. To stop judging altogether, set the limit to 0.
	</p>
{/if}

<style>
	.summary {
		font-size: 1.05rem;
	}
	.full {
		color: var(--coral);
		margin-left: 0.4rem;
	}
	.card h2 {
		margin-top: 0;
	}
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 0 1rem;
	}
	.room {
		margin-top: 2rem;
	}
	.room h2 {
		margin-bottom: 0.25rem;
	}
</style>
