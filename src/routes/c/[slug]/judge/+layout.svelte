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
		margin-top: 0;
	}
</style>
