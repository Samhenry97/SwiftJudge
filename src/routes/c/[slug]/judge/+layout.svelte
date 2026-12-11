<script lang="ts">
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const base = $derived(`/c/${data.contest.slug}/judge`);
	const tabs = $derived([
		{ href: base, label: 'Queue' },
		{ href: `${base}/submissions`, label: 'Submissions' },
		{ href: `${base}/clarifications`, label: 'Clarifications' },
		{ href: `${base}/rejudges`, label: 'Rejudges' },
		...(data.hasTestbox ? [{ href: `${base}/queries`, label: 'Test box queries' }] : [])
	]);
</script>

<div class="wrap">
	<p class="crumb"><a href="/c/{data.contest.slug}">{data.contest.name}</a></p>
	<nav class="tabs" aria-label="Judging">
		{#each tabs as t (t.href)}
			<a href={t.href} aria-current={page.url.pathname === t.href ? 'page' : undefined}>
				{t.label}
			</a>
		{/each}
	</nav>
	{@render children()}
</div>

<style>
	.crumb {
		margin-bottom: 0.5rem;
		font-weight: 600;
	}
	.tabs {
		display: flex;
		gap: 0.25rem;
		border-bottom: var(--outline);
		margin-bottom: 1.5rem;
		overflow-x: auto;
		/* The current tab overlaps the line by its outline, which would show a scrollbar. */
		scrollbar-width: none;
	}
	.tabs a {
		padding: 0.5rem 0.9rem;
		color: var(--text-dim);
		text-decoration: none;
		font-weight: 600;
		border: var(--outline);
		border-bottom: 0;
		border-color: transparent;
		border-radius: var(--radius) var(--radius) 0 0;
		margin-bottom: -1.5px;
	}
	.tabs a[aria-current='page'] {
		color: var(--text);
		background: var(--bg);
		border-color: var(--ink);
		border-bottom: 1.5px solid var(--bg);
	}
</style>
