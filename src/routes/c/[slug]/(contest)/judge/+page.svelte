<script lang="ts">
	import { problemName } from '#lib/letters.ts';
	import { invalidateAll } from '$app/navigation';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { formatTime } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// Claims change as other judges work, so refresh every 15 seconds.
	$effect(() => {
		const t = setInterval(() => invalidateAll(), 15_000);
		return () => clearInterval(t);
	});
</script>

<svelte:head><title>Judge queue · {data.contest.name}</title></svelte:head>

{#if data.room}
	<p class="dim">
		{data.room.queued} waiting to be judged, {data.room.judging} judging now.
		{data.room.active.length} of {data.room.pools.judge} judges are running.
	</p>
{:else}
	<p class="dim">Can't reach the judging queue right now.</p>
{/if}

<h2>Held for a judge</h2>
{#if data.held.length}
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr>
					<th>Sent</th><th>Team</th><th>Problem</th><th>Language</th><th>Verdict</th><th>
						Reviewing
					</th>
				</tr>
			</thead>
			<tbody>
				{#each data.held as s (s.id)}
					{@const claimed = s.claimedBy && (s.claimExpiresAt ?? 0) > data.now}
					<tr>
						<td class="num">
							<a href="/c/{data.contest.slug}/judge/s/{s.id}">{formatTime(s.createdAt)}</a>
						</td>
						<td>{s.team}</td>
						<td>{problemName(s.letter, s.title)}</td>
						<td>{s.language}</td>
						<td><VerdictTag verdict={s.verdict} published={s.published} /></td>
						<td>{claimed ? s.claimedByName : ''}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="dim">Nothing is waiting for a judge.</p>
{/if}
