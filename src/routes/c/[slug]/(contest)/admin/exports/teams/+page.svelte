<script lang="ts">
	import { formatClock } from '#lib/clock.ts';
	import { formatTime } from '#lib/format.ts';
	import { isVerdict, VERDICT_NAMES } from '#lib/verdicts.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const verdictName = (v: string | null) =>
		v === null ? 'Pending' : isVerdict(v) ? VERDICT_NAMES[v] : v;
</script>

<svelte:head><title>Results for coaches · {data.contest.name}</title></svelte:head>

<div class="row no-print bar">
	<a href="../exports">Back to exports</a>
	<button class="btn primary small" type="button" onclick={() => print()}>Print</button>
	<span class="dim">Each team prints on its own page.</span>
</div>

{#each data.teams as t, i (t.id)}
	<section class="team" class:page-break={i > 0}>
		<p class="dim contest">{data.contest.name}{data.division ? `: ${data.division}` : ''}</p>
		<h2>{t.name}</h2>
		{#if t.affiliation || t.seat}
			<p class="dim">{[t.affiliation, t.seat && `Seat ${t.seat}`].filter(Boolean).join(' · ')}</p>
		{/if}
		<p class="summary">
			{#if t.unofficial}
				Unofficial, placed {t.rank} among unofficial teams.
			{:else}
				Placed {t.rank} of {t.of}.
			{/if}
			{data.points ? `${t.score} points` : `${t.solved} solved`},
			{data.permanent ? `${t.penalty} rejected tries` : `${t.penalty} penalty minutes`}.
		</p>

		<table class="table problems keep-together">
			<thead>
				<tr>
					<th>Problem</th>
					{#each t.problems as p (p.letter)}<th>{p.letter}</th>{/each}
				</tr>
			</thead>
			<tbody>
				<tr>
					<th scope="row">Result</th>
					{#each t.problems as p (p.letter)}
						<td>
							{#if p.solved}
								Solved{p.minutes !== null ? ` at ${p.minutes}` : ''}{p.first ? ', first' : ''}
							{:else if p.tries}
								Not solved
							{:else}
								<span class="dim">Not tried</span>
							{/if}
						</td>
					{/each}
				</tr>
				<tr>
					<th scope="row">Tries</th>
					{#each t.problems as p (p.letter)}<td class="num">{p.tries || ''}</td>{/each}
				</tr>
			</tbody>
		</table>

		{#if t.submissions.length}
			<table class="table subs">
				<thead>
					<tr><th>Time</th><th>Problem</th><th>Language</th><th>Verdict</th></tr>
				</thead>
				<tbody>
					{#each t.submissions as s (s.id)}
						<tr>
							<td class="num">
								{s.contestTimeMs !== null && !s.afterContest
									? formatClock(s.contestTimeMs)
									: formatTime(s.createdAt)}{s.afterContest ? ' (after the end)' : ''}
							</td>
							<td>{s.letter}</td>
							<td>{s.language}</td>
							<td>{verdictName(s.verdict)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else}
			<p class="dim">No submissions.</p>
		{/if}
	</section>
{:else}
	<p class="dim">No teams yet.</p>
{/each}

<style>
	.bar {
		gap: 1rem;
		align-items: center;
		margin-bottom: 1rem;
	}
	.team {
		margin-bottom: 3rem;
	}
	.contest {
		margin: 0;
	}
	h2 {
		margin: 0.25rem 0;
	}
	.summary {
		font-weight: 600;
	}
	.problems,
	.subs {
		margin: 1rem 0;
		width: auto;
	}
	.problems td {
		min-width: 4.5rem;
	}
</style>
