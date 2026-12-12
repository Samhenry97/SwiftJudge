<script lang="ts">
	import DifficultyMeter from '#lib/components/DifficultyMeter.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import Picker from '#lib/components/Picker.svelte';
	import SuccessRate from '#lib/components/SuccessRate.svelte';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { DIFFICULTY_LEVELS, DIFFICULTY_NAMES } from '#lib/difficulty.ts';
	import { rememberFilters } from '#lib/remember.svelte.ts';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const KIND = { standard: 'Standard', interactive: 'Interactive', testbox: 'Test box' };
	const KINDS = Object.entries(KIND).map(([value, label]) => ({ value, label }));
	const LEVELS = DIFFICULTY_LEVELS.map((d) => ({ value: String(d), label: DIFFICULTY_NAMES[d] }));
	const tagOptions = $derived(data.tags.map((t) => ({ value: t.slug, label: t.name })));

	let form: HTMLFormElement;
	let searchBox: HTMLInputElement;

	// The box keeps its own text, so a search that lands mid-typing can't overwrite what came after.
	let q = $state(untrack(() => data.filters.q));
	$effect(() => {
		const next = data.filters.q;
		if (document.activeElement !== searchBox) q = next;
	});

	/** Searches once typing stops for a moment. Enter searches straight away. */
	let timer: ReturnType<typeof setTimeout> | undefined;
	function typed() {
		clearTimeout(timer);
		timer = setTimeout(apply, 300);
	}

	rememberFilters(['q']);

	/** Filters apply as soon as they change, through the URL, so a filtered list can be shared. */
	function apply() {
		clearTimeout(timer);
		const params = new URLSearchParams();
		for (const [k, v] of new FormData(form)) if (typeof v === 'string' && v) params.set(k, v);
		// The switch is on when solved problems show, but the URL only marks the unusual case.
		if (data.signedIn && !params.has('solved')) params.set('unsolved', '1');
		params.delete('solved');
		if (params.get('sort') === 'title') params.delete('sort');
		goto(`?${params}`, { replace: true, reset: false });
	}
	const filtered = $derived(
		[...page.url.searchParams.keys()].some((k) => !['sort', 'dir', 'page'].includes(k))
	);

	/** Each column's natural order: true for ascending. Clicking the sorted column flips it. */
	const NATURAL = { title: true, difficulty: true, solvers: false, rate: false } as const;
	type Col = keyof typeof NATURAL;

	function sortHref(col: Col) {
		const params = new URLSearchParams(page.url.search);
		const flip = data.filters.sort === col && !data.filters.flip;
		params.delete('page');
		params.set('sort', col);
		if (flip) params.set('dir', 'flip');
		else params.delete('dir');
		if (col === 'title' && !flip) params.delete('sort');
		const q = params.toString();
		return q ? `?${q}` : page.url.pathname;
	}
	function ascending(col: Col) {
		return NATURAL[col] !== !!data.filters.flip;
	}
	function ariaSort(col: Col) {
		if (data.filters.sort !== col) return undefined;
		return ascending(col) ? 'ascending' : 'descending';
	}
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
		Problems from past contests.
		{#if !data.signedIn}<a href="/signin?next=/practice">Sign in</a> to submit and track what you've solved.{/if}
	</p>

	<form
		method="GET"
		class="filters"
		bind:this={form}
		onsubmit={(e) => (e.preventDefault(), apply())}
	>
		<input
			name="q"
			type="search"
			bind:this={searchBox}
			bind:value={q}
			oninput={typed}
			placeholder="Search titles and statements"
			aria-label="Search titles and statements"
		/>
		<div class="opts">
			{#if data.showTags && data.tags.length}
				<Picker
					name="tag"
					label="Tag"
					anyLabel="Any tag"
					searchable
					options={tagOptions}
					value={data.filters.tag ?? ''}
					onchange={apply}
				/>
			{/if}
			<Picker
				name="difficulty"
				label="Difficulty"
				anyLabel="Any difficulty"
				options={LEVELS}
				value={String(data.filters.difficulty ?? '')}
				onchange={apply}
			>
				{#snippet item(o)}<DifficultyMeter level={Number(o.value)} showName={false} />{/snippet}
			</Picker>
			<Picker
				name="kind"
				label="Kind"
				anyLabel="Any kind"
				options={KINDS}
				value={data.filters.kind ?? ''}
				onchange={apply}
			/>
			{#if data.signedIn}
				<label class="switch" title="Show solved">
					<input
						type="checkbox"
						role="switch"
						name="solved"
						value="1"
						aria-label="Show solved"
						checked={!data.filters.hideSolved}
						onchange={apply}
					/>
					<span class="track" aria-hidden="true">
						<span class="knob">
							<svg viewBox="0 0 16 16">
								<path class="tick" d="M4 8.5 6.8 11 12 5.5" />
								<path class="slash" d="M3 3 13 13" />
							</svg>
						</span>
					</span>
				</label>
			{/if}
		</div>
		<input type="hidden" name="sort" value={data.filters.sort} />
		{#if data.filters.flip}<input type="hidden" name="dir" value="flip" />{/if}
	</form>

	{#if data.problems.length}
		<div class="table-wrap">
			<table class="table problems">
				<thead>
					<tr>
						{@render sortable('title', 'Problem')}
						{#if data.showTags}<th>Tags</th>{/if}
						<th>Kind</th>
						{@render sortable('difficulty', 'Difficulty')}
						{@render sortable('solvers', 'Solves', true)}
						{@render sortable('rate', 'Success', true)}
						{#if data.signedIn}<th>You</th>{/if}
					</tr>
				</thead>
				<tbody>
					{#each data.problems as p (p.id)}
						<tr>
							<td><a class="title" href="/practice/{p.slug}">{p.title}</a></td>
							{#if data.showTags}<td>
									<span class="tags">
										{#each p.tags as t (t)}<span class="topic">{t}</span>{/each}
									</span>
								</td>{/if}
							<!-- Most problems are standard, so only the unusual kinds get a label. -->
							<td>
								{#if p.kind !== 'standard'}<span class="kind">{KIND[p.kind]}</span>{/if}
							</td>
							<td>
								{#if p.difficulty}<DifficultyMeter level={p.difficulty} showName={false} />{/if}
							</td>
							<td class="num">{p.solvers}</td>
							<td class="num">
								<SuccessRate solved={p.solvers} tried={p.tried} who="people" />
							</td>
							{#if data.signedIn}<td>
									{#if p.status}<VerdictTag verdict={p.status} code />{/if}
								</td>{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<Pager info={data.pager} />
	{:else}
		<p class="dim">{filtered ? 'No problems match.' : 'No problems in the archive yet.'}</p>
	{/if}
</div>

{#snippet sortable(col: Col, label: string, num = false)}
	<th class:num aria-sort={ariaSort(col)}>
		<a
			class="sort"
			class:on={data.filters.sort === col}
			href={sortHref(col)}
			data-sveltekit-reset="false"
		>
			{label}<span class="arrow" aria-hidden="true">
				{data.filters.sort === col ? (ascending(col) ? '↑' : '↓') : '↕'}
			</span>
		</a>
	</th>
{/snippet}

<style>
	.problems tbody tr {
		transition: background 120ms ease;
	}
	.problems tbody tr:hover {
		background: var(--surface-sunk);
	}
	.title {
		color: var(--text);
		font-weight: 600;
		text-decoration: none;
	}
	.title:hover {
		color: var(--accent);
		text-decoration: underline;
	}
	.kind {
		padding: 0.05rem 0.45rem;
		border-radius: 999px;
		font-size: 0.8rem;
		font-weight: 600;
		white-space: nowrap;
		color: var(--sky);
		background: color-mix(in srgb, var(--sky) 14%, transparent);
	}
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
		flex-direction: column;
		gap: 0.5rem;
		margin: 1rem 0;
	}
	.opts {
		display: flex;
		flex-wrap: wrap;
		align-items: stretch;
		gap: 0.5rem;
	}
	.opts > :global(.picker) {
		flex: 1 1 10rem;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
	}
	.sort {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		color: inherit;
		text-decoration: none;
	}
	.sort:hover,
	.sort.on {
		color: var(--text);
	}
	.arrow {
		font-size: 0.85rem;
		opacity: 0.45;
	}
	.sort:hover .arrow,
	.sort.on .arrow {
		opacity: 1;
	}
	/* An icon switch: a tick that gets struck out when solved problems are hidden. */
	.switch {
		position: relative;
		display: inline-flex;
		cursor: pointer;
	}
	.switch input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}
	.track {
		display: block;
		width: 3.4rem;
		height: 100%;
		padding: 0.3rem;
		border: var(--outline);
		border-radius: var(--radius);
		background: var(--surface-sunk);
		transition: background 120ms ease;
	}
	.knob {
		display: grid;
		place-items: center;
		width: 1.6rem;
		height: 100%;
		border-radius: calc(var(--radius) - 3px);
		background: var(--surface-2);
		color: var(--text-dim);
		transition:
			transform 120ms ease,
			background 120ms ease;
	}
	.knob svg {
		width: 1rem;
		height: 1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.switch input:checked + .track {
		background: var(--accent-fill);
	}
	.switch input:checked + .track .knob {
		transform: translateX(calc(3.4rem - 0.6rem - 2 * var(--outline-w) - 1.6rem));
		background: var(--surface);
		color: var(--verdict-accepted);
	}
	.switch input:checked + .track .slash {
		opacity: 0;
	}
	.switch input:focus-visible + .track {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
</style>
