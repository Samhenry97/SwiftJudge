<script lang="ts">
	import { page } from '$app/state';
	import { formatTime } from '#lib/format.ts';
	import { rememberFilters } from '#lib/remember.svelte.ts';

	type Entry = {
		id: string;
		at: number;
		action: string;
		label: string;
		target: string | null;
		actor: string;
		actorIsLogin: boolean;
		contest: { slug: string; name: string } | null;
	};

	let {
		entries,
		more,
		actions,
		showContest = false,
		filter
	}: {
		entries: Entry[];
		more: boolean;
		actions: Record<string, string>;
		showContest?: boolean;
		filter: { action: string; actor: string };
	} = $props();

	rememberFilters(['actor']);

	const olderHref = $derived.by(() => {
		const u = new URL(page.url.href);
		u.searchParams.set('before', entries[entries.length - 1]?.id ?? '');
		return u.pathname + u.search;
	});
</script>

<form class="filters row" method="GET">
	<label class="field">
		<span>Action</span>
		<select name="action" value={filter.action}>
			<option value="">Any</option>
			{#each Object.entries(actions) as [key, label] (key)}
				<option value={key}>{label}</option>
			{/each}
		</select>
	</label>
	<label class="field">
		<span>Person</span>
		<input name="actor" placeholder="Username" value={filter.actor} />
	</label>
	<button class="btn">Filter</button>
	{#if filter.action || filter.actor}
		<a href={page.url.pathname}>Clear</a>
	{/if}
</form>

{#if entries.length === 0}
	<p class="dim">Nothing here yet.</p>
{:else}
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr>
					<th>When</th>
					<th>Who</th>
					<th>What</th>
					<th>Affected</th>
					{#if showContest}<th>Contest</th>{/if}
				</tr>
			</thead>
			<tbody>
				{#each entries as e (e.id)}
					<tr>
						<td class="num nowrap">{formatTime(e.at)}</td>
						<td>
							{e.actor}
							{#if e.actorIsLogin}<span class="dim">(contest login)</span>{/if}
						</td>
						<td>{e.label}</td>
						<td>{e.target ?? ''}</td>
						{#if showContest}
							<td>
								{#if e.contest}<a href="/c/{e.contest.slug}/admin">{e.contest.name}</a>{/if}
							</td>
						{/if}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if more}
		<p><a href={olderHref}>Older entries</a></p>
	{/if}
{/if}

<style>
	.filters {
		align-items: end;
		margin-bottom: 1rem;
	}
	.filters .field {
		margin: 0;
		min-width: 12rem;
	}
	.filters a {
		padding-bottom: 0.5rem;
	}
	.nowrap {
		white-space: nowrap;
	}
</style>
