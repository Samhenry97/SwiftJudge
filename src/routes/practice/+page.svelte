<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const KIND = { standard: 'Standard', interactive: 'Interactive', testbox: 'Test box' };
	const STATUS: Record<string, string> = { solved: 'Solved', attempted: 'Tried' };

	/** Filters apply as soon as they change, through the URL, so a filtered list can be shared. */
	function apply(e: Event) {
		const form = (e.currentTarget as HTMLElement).closest('form')!;
		const params = new URLSearchParams();
		for (const [k, v] of new FormData(form)) if (typeof v === 'string' && v) params.set(k, v);
		if (params.get('sort') === 'title') params.delete('sort');
		goto(`?${params}`, { replace: true, reset: false });
	}
	const filtered = $derived([...page.url.searchParams.keys()].some((k) => k !== 'sort'));
</script>

<svelte:head>
	<title>Practice · SwiftJudge</title>
	<meta
		name="description"
		content="Solve programming problems from past contests, at your own pace."
	/>
</svelte:head>

<div class="wrap">
	<div class="head">
		<h1>Practice</h1>
		<div class="row end">
			{#if data.signedIn}<a href="/practice/submissions">Your submissions</a>{/if}
			<form method="POST" action="?/tags" use:enhance>
				<input type="hidden" name="on" value={data.showTags ? '0' : '1'} />
				<button class="btn small" aria-pressed={data.showTags}>
					{data.showTags ? 'Hide tags' : 'Show tags'}
				</button>
			</form>
		</div>
	</div>
	<p class="dim">
		Problems from past contests. Your submissions here don't count toward any contest.
		{#if !data.signedIn}<a href="/signin?next=/practice">Sign in</a> to submit and track what you've solved.{/if}
	</p>

	<form method="GET" class="filters" onsubmit={(e) => (e.preventDefault(), apply(e))}>
		<input
			name="q"
			type="search"
			value={data.filters.q}
			placeholder="Search titles and statements"
			aria-label="Search titles and statements"
			class="q"
		/>
		{#if data.showTags && data.tags.length}
			<select name="tag" value={data.filters.tag ?? ''} onchange={apply} aria-label="Tag">
				<option value="">Any tag</option>
				{#each data.tags as t (t.slug)}<option value={t.slug}>{t.name}</option>{/each}
			</select>
		{/if}
		<select
			name="difficulty"
			value={String(data.filters.difficulty ?? '')}
			onchange={apply}
			aria-label="Difficulty"
		>
			<option value="">Any difficulty</option>
			{#each [1, 2, 3, 4, 5] as d (d)}<option value={String(d)}>Difficulty {d}</option>{/each}
		</select>
		<select name="kind" value={data.filters.kind ?? ''} onchange={apply} aria-label="Kind">
			<option value="">Any kind</option>
			<option value="standard">Standard</option>
			<option value="interactive">Interactive</option>
			<option value="testbox">Test box</option>
		</select>
		{#if data.contests.length}
			<select
				name="contest"
				value={data.filters.contest ?? ''}
				onchange={apply}
				aria-label="Contest"
			>
				<option value="">Any contest</option>
				{#each data.contests as c (c.slug)}<option value={c.slug}>{c.name}</option>{/each}
			</select>
		{/if}
		{#if data.signedIn}
			<select
				name="status"
				value={data.filters.status ?? ''}
				onchange={apply}
				aria-label="Progress"
			>
				<option value="">Solved or not</option>
				<option value="solved">Solved</option>
				<option value="attempted">Tried, not solved</option>
				<option value="untried">Not tried</option>
			</select>
		{/if}
		<select name="sort" value={data.filters.sort} onchange={apply} aria-label="Sort by">
			<option value="title">By title</option>
			<option value="difficulty">By difficulty</option>
			<option value="solvers">Most solved</option>
			<option value="newest">Newest</option>
		</select>
		<button class="btn">Search</button>
	</form>

	{#if data.problems.length}
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>Problem</th>
						{#if data.showTags}<th>Tags</th>{/if}
						<th>Kind</th>
						<th class="num">Difficulty</th>
						<th class="num">Solved by</th>
						{#if data.signedIn}<th>You</th>{/if}
					</tr>
				</thead>
				<tbody>
					{#each data.problems as p (p.id)}
						<tr>
							<td><a href="/practice/{p.slug}">{p.title}</a></td>
							{#if data.showTags}<td>
									<span class="tags">
										{#each p.tags as t (t)}<span class="tag">{t}</span>{/each}
									</span>
								</td>{/if}
							<td>{KIND[p.kind]}</td>
							<td class="num">{p.difficulty ?? ''}</td>
							<td class="num">{p.solvers}</td>
							{#if data.signedIn}<td>
									{#if p.status}<span class="status {p.status}">{STATUS[p.status]}</span>{/if}
								</td>{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="dim">{filtered ? 'No problems match.' : 'No problems in the archive yet.'}</p>
	{/if}
</div>

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.end {
		gap: 1rem;
		align-items: center;
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 1rem 0;
	}
	.filters select {
		width: auto;
	}
	.q {
		flex: 1 1 100%;
		width: auto;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
	}
	.status {
		font-weight: 600;
	}
	.status.solved {
		color: var(--verdict-accepted);
	}
	.status.attempted {
		color: var(--verdict-time);
	}
</style>
