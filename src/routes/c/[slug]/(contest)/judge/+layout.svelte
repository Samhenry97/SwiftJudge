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
	// The first tab is the area's home, so it only lights up there. The rest cover their subpages.
	const current = (href: string) =>
		href === base ? page.url.pathname === base : page.url.pathname.startsWith(href);
</script>

<nav class="subtabs" aria-label="Judging">
	{#each tabs as t (t.href)}
		<a href={t.href} aria-current={current(t.href) ? 'page' : undefined}>{t.label}</a>
	{/each}
</nav>
{@render children()}
