<script lang="ts">
	import { problemName } from '#lib/letters.ts';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { formatTime } from '#lib/format.ts';
	import { rememberFilters } from '#lib/remember.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	rememberFilters(['team']);
	const teamLink = (teamId: string | null) => {
		const p = new URLSearchParams();
		if (data.filter.problemId) p.set('problem', data.filter.problemId);
		if (teamId) p.set('team', teamId);
		return `?${p}`;
	};
	const clock = (ms: number) => {
		const m = Math.floor(ms / 60000);
		return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
	};
</script>

<svelte:head><title>Test box queries · {data.contest.name}</title></svelte:head>

{#if !data.problems.length}
	<p class="dim">This contest has no test box problems.</p>
{:else}
	<form method="GET" class="row filters">
		<select name="problem" value={data.filter.problemId ?? ''} aria-label="Problem">
			<option value="">Every problem</option>
			{#each data.problems as p (p.id)}<option value={p.id}>
					{problemName(p.letter, p.title)}
				</option>{/each}
		</select>
		{#if data.filter.teamId}<input type="hidden" name="team" value={data.filter.teamId} />{/if}
		<button class="btn">Filter</button>
		{#if data.filter.teamId}
			<span>Only {data.team ?? 'one team'}. <a href={teamLink(null)}>Show every team</a></span>
		{/if}
	</form>

	{#if data.rows.length}
		<ul class="queries">
			{#each data.rows as q (q.id)}
				<li>
					<p class="meta">
						<strong>{q.problem}</strong>
						<a href={teamLink(q.teamId)}>{q.team}</a>
						<span class="dim">
							{q.contestTimeMs !== null ? clock(q.contestTimeMs) : formatTime(q.createdAt)}
						</span>
						{#if q.verdict !== 'AC'}<VerdictTag verdict={q.verdict} />{/if}
					</p>
					{#if q.input === null}
						<p class="dim">Not kept. Each team keeps its last {data.kept} queries per problem.</p>
					{:else}
						<div class="io">
							<span class="label">Team sent</span>
							<span class="label">Program printed</span>
							<pre>{q.input}{q.inputCut ? '\n...' : ''}</pre>
							<pre>{q.output}{q.outputCut ? '\n...' : ''}</pre>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
		{#if data.full}<p class="dim">
				Showing the latest {data.rows.length}. Filter to see older ones.
			</p>{/if}
	{:else}
		<p class="dim">No queries yet.</p>
	{/if}
{/if}

<style>
	.filters {
		margin-bottom: 1rem;
		gap: 0.5rem;
		align-items: center;
	}
	.filters select {
		width: auto;
		max-width: 18rem;
	}
	.queries {
		list-style: none;
		padding: 0;
		display: grid;
		gap: 1rem;
	}
	.meta {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		margin: 0 0 0.25rem;
	}
	.label {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--text-dim);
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
</style>
