<script lang="ts">
	import { page as current } from '$app/state';

	let {
		info,
		anchor,
		label = 'Pages'
	}: {
		/** From `pager()` in `#lib/server/paging.ts`. */
		info: { page: number; pages: number; param: string };
		/** An element id to scroll to, for lists that sit lower on the page. */
		anchor?: string;
		label?: string;
	} = $props();

	function href(n: number) {
		const params = new URLSearchParams(current.url.search);
		if (n > 1) params.set(info.param, String(n));
		else params.delete(info.param);
		const q = params.toString();
		return (q ? `?${q}` : current.url.pathname) + (anchor ? `#${anchor}` : '');
	}

	/** The first and last pages, and two either side of this one, with gaps between. */
	const numbers = $derived.by(() => {
		const { page, pages } = info;
		const out: (number | null)[] = [];
		for (let n = 1; n <= pages; n++) {
			if (n === 1 || n === pages || Math.abs(n - page) <= 2) out.push(n);
			else if (out[out.length - 1] !== null) out.push(null);
		}
		return out;
	});
</script>

{#if info.pages > 1}
	<nav class="pager" aria-label={label}>
		{#if info.page > 1}
			<a class="btn small" href={href(info.page - 1)} rel="prev">Previous</a>
		{/if}
		{#each numbers as n, i (n ?? `gap${i}`)}
			{#if n === null}
				<span class="gap" aria-hidden="true">…</span>
			{:else if n === info.page}
				<span class="btn small on" aria-current="page">{n}</span>
			{:else}
				<a class="btn small" href={href(n)} aria-label="Page {n}">{n}</a>
			{/if}
		{/each}
		{#if info.page < info.pages}
			<a class="btn small" href={href(info.page + 1)} rel="next">Next</a>
		{/if}
	</nav>
{/if}

<style>
	.pager {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem;
		margin: 1rem 0;
	}
	.pager a {
		text-decoration: none;
	}
	.btn.small {
		min-width: 2.2rem;
		font-variant-numeric: tabular-nums;
	}
	.on {
		background: var(--accent-fill);
		color: var(--on-accent);
		cursor: default;
	}
	.on:active {
		transform: none;
	}
	.gap {
		padding: 0 0.2rem;
		color: var(--text-dim);
	}
</style>
