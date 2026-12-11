<script lang="ts">
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { formatHm } from '#lib/clock.ts';
	import { formatTime } from '#lib/format.ts';
	import { getFeed, mergeSubmissions } from '#lib/feed.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const base = $derived(`/c/${data.contest.slug}`);
	const feed = getFeed();
	const letters = $derived(new Map(data.problems.map((p) => [p.id, p.letter])));
	const list = $derived(
		mergeSubmissions(data.submissions, feed?.message?.team?.submissions, (s) => ({
			...s,
			letter: letters.get(s.problemId) ?? null,
			language: ''
		}))
	);
</script>

<svelte:head><title>Submissions · {data.contest.name} · SwiftJudge</title></svelte:head>

<h1>Your submissions</h1>
{#if list.length}
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr>
					<th>Time</th><th>Problem</th><th>Language</th><th>Verdict</th>
				</tr>
			</thead>
			<tbody>
				{#each list as s (s.id)}
					<tr>
						<td class="num">
							<a href="{base}/s/{s.id}">
								{s.contestTimeMs === null ? formatTime(s.createdAt) : formatHm(s.contestTimeMs)}
							</a>
						</td>
						<td>
							{#if s.letter}<a href="{base}/p/{s.letter}">{s.letter}</a>{/if}
						</td>
						<td>{s.language}</td>
						<td>
							<VerdictTag verdict={s.verdict} state={s.state} />
							{#if s.afterContest}<span class="tag dim">After contest</span>{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="dim">Nothing yet. Pick a problem to submit your first solution.</p>
{/if}
