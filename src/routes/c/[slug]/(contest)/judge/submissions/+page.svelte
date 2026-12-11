<script lang="ts">
	import { problemName } from '#lib/letters.ts';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { formatTime } from '#lib/format.ts';
	import { rememberFilters } from '#lib/remember.svelte.ts';
	import { VERDICTS, VERDICT_NAMES } from '#lib/verdicts.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	rememberFilters();
	const next = $derived.by(() => {
		const p = new URLSearchParams();
		if (data.filter.problemId) p.set('problem', data.filter.problemId);
		if (data.filter.verdict) p.set('verdict', data.filter.verdict);
		p.set('before', data.rows.at(-1)?.id ?? '');
		return `?${p}`;
	});
</script>

<svelte:head><title>Submissions · {data.contest.name}</title></svelte:head>

<form method="GET" class="row filters">
	<select name="problem" value={data.filter.problemId ?? ''} aria-label="Problem">
		<option value="">Every problem</option>
		{#each data.problems as p (p.id)}<option value={p.id}>
				{problemName(p.letter, p.title)}
			</option>{/each}
	</select>
	<select name="verdict" value={data.filter.verdict ?? ''} aria-label="Verdict">
		<option value="">Every verdict</option>
		<option value="pending">Pending or held</option>
		{#each VERDICTS as v (v)}<option value={v}>{VERDICT_NAMES[v]}</option>{/each}
	</select>
	<button class="btn">Filter</button>
</form>

{#if data.rows.length}
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr>
					<th>Sent</th><th>Team</th><th>Problem</th><th>Language</th><th>Verdict</th><th>
						Time
					</th><th>Memory</th>
				</tr>
			</thead>
			<tbody>
				{#each data.rows as s (s.id)}
					<tr>
						<td class="num">
							<a href="/c/{data.contest.slug}/judge/s/{s.id}">{formatTime(s.createdAt)}</a>
							{#if s.afterContest}<span class="tag">After contest</span>{/if}
						</td>
						<td>{s.team}</td>
						<td>{problemName(s.letter, s.title)}</td>
						<td>{s.language}</td>
						<td><VerdictTag verdict={s.verdict} published={s.published} state={s.state} /></td>
						<td class="num">{s.timeMs !== null ? `${s.timeMs} ms` : ''}</td>
						<td class="num">{s.memoryKb !== null ? `${Math.round(s.memoryKb / 1024)} MB` : ''}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if data.more}<p><a href={next}>Older submissions</a></p>{/if}
{:else}
	<p class="dim">No submissions match.</p>
{/if}

<style>
	.filters {
		margin-bottom: 1rem;
		gap: 0.5rem;
	}
	.filters select {
		width: auto;
		max-width: 18rem;
	}
</style>
