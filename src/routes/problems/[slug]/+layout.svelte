<script lang="ts">
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const base = $derived(`/problems/${data.problem.slug}`);
	const tabs = $derived([
		{ href: base, label: 'Statement' },
		{ href: `${base}/tests`, label: 'Tests' },
		{ href: `${base}/files`, label: 'Files and checker' },
		{ href: `${base}/settings`, label: 'Settings' },
		{ href: `${base}/test`, label: 'Test' },
		{ href: `${base}/versions`, label: 'Versions and sharing' }
	]);
</script>

<svelte:head><title>{data.title} · SwiftJudge</title></svelte:head>

<div class="wrap">
	<p class="crumb"><a href="/problems">Problems</a></p>
	<h1>{data.title}</h1>
	<p class="dim meta">
		<span class="mono">{data.problem.slug}</span> · Version {data.problem.currentVersion}
	</p>
	{#if data.locked}
		<p class="notice">
			Version {data.problem.currentVersion} is locked. {data.locked} Your next change starts version
			{data.problem.currentVersion + 1}, and contests keep the version they use until you move them.
		</p>
	{/if}
	<nav class="tabs" aria-label="Problem">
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
		margin-bottom: 0.25rem;
		font-weight: 600;
	}
	h1 {
		margin-bottom: 0.25rem;
	}
	.meta {
		margin-top: 0;
	}
	.tabs {
		display: flex;
		gap: 0.25rem;
		border-bottom: var(--outline);
		margin: 1rem 0 1.5rem;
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
		white-space: nowrap;
	}
	.tabs a[aria-current='page'] {
		color: var(--text);
		background: var(--bg);
		border-color: var(--ink);
		border-bottom: 1.5px solid var(--bg);
	}
</style>
