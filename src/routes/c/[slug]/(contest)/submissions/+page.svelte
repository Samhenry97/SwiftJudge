<script lang="ts">
	import { problemName } from '#lib/letters.ts';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { formatHm } from '#lib/clock.ts';
	import { formatTime } from '#lib/format.ts';
	import { getFeed, mergeSubmissions } from '#lib/feed.svelte.ts';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const base = $derived(`/c/${data.contest.slug}`);
	const feed = getFeed();
	const byId = $derived(new Map(data.problems.map((p) => [p.id, p])));
	/** `?problem=A` keeps one problem's submissions. */
	const only = $derived(
		data.problems.find((p) => p.letter === page.url.searchParams.get('problem'))
	);
	const all = $derived(
		mergeSubmissions(data.submissions, feed?.message?.team?.submissions, (s) => ({
			...s,
			letter: byId.get(s.problemId)?.letter ?? null,
			language: ''
		}))
	);
	const list = $derived(only ? all.filter((s) => s.problemId === only.id) : all);
</script>

<svelte:head><title>Submissions · {data.contest.name} · SwiftJudge</title></svelte:head>

<h1>Your submissions</h1>
{#if only}
	<p class="dim">
		On {problemName(only.letter, only.title)} only. <a href="{base}/submissions">Show all</a>
	</p>
{/if}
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
							{#if s.letter}<a href="{base}/p/{s.letter}">
									{problemName(s.letter, byId.get(s.problemId)?.title)}
								</a>{/if}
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
